import type {
  StellarCharge,
  StellarIntent,
  StellarMerchant,
  StellarPayment,
  StellarSplitMode,
} from "../../generated/prisma/index.js";
import { prisma } from "../lib/prisma.js";
import { formatAmount, splitFee } from "./amounts.js";
import { buildPayUri, newMemo } from "./charges.js";
import {
  DAILY_ACTIVATIONS_CAP,
  DAILY_PAYOUTS_PER_MERCHANT,
  EXPLORER_URL,
  PLATFORM_FEE_BPS,
  platformKeypair,
} from "./config.js";
import {
  CHARGE_LIFETIME_MS,
  chargeState,
  exigirDestinosListos,
  expiresInMs,
  guardarEnvios,
  leerEnvios,
  refreshCharge,
} from "./checkout.js";
import { chargeIdOf, newContractCharge } from "./contract.js";
import { StellarError, mensajeDeRechazo } from "./errors.js";
import {
  type SubmitResult,
  findTransaction,
  getAccount,
  latestCursor,
  submit,
} from "./network.js";
import { reservado } from "./pending.js";
import { type Destino, repartir } from "./splits.js";
import {
  TX_TIMEOUT_S,
  attachSignature,
  buildActivation,
  buildOwnershipProof,
  buildPayout,
  hashHex,
  parseTransaction,
  sponsorFee,
} from "./transactions.js";

const haceUnDia = () => new Date(Date.now() - 86_400_000);
const esDuplicado = (err: unknown) => (err as { code?: string }).code === "P2002";

export async function comercioActivo(userId: string): Promise<StellarMerchant & { address: string }> {
  const merchant = await prisma.stellarMerchant.findUnique({ where: { privyUserId: userId } });
  if (!merchant?.address) throw new StellarError(409, "Your account is not active yet");
  return { ...merchant, address: merchant.address };
}

// ── Vistas: lo que sale por la API ──

export function vistaIntent(intent: StellarIntent) {
  return {
    id: intent.id,
    kind: intent.kind,
    status: intent.status,
    txHash: intent.txHash,
    explorerUrl: intent.txHash ? `${EXPLORER_URL}/tx/${intent.txHash}` : null,
    destination: intent.destination,
    amount: intent.amount === null ? null : formatAmount(intent.amount),
    fee: intent.fee === null ? null : formatAmount(intent.fee),
    error: intent.error,
    createdAt: intent.createdAt,
  };
}

/** Lo que el cliente necesita para firmar: el hash, y el XDR para revisarlo. */
export function vistaParaFirmar(intent: StellarIntent) {
  return {
    ...vistaIntent(intent),
    xdr: intent.xdr,
    hashToSign: `0x${hashHex(parseTransaction(intent.xdr))}`,
    expiresAt: intent.expiresAt,
  };
}

function vistaCobro(cobro: StellarCharge & { payments: StellarPayment[] }) {
  return {
    id: cobro.id,
    status: cobro.status,
    /** The status plus what only matters while the QR is on screen. */
    state: chargeState(cobro),
    expiresInMs: expiresInMs(cobro),
    amount: formatAmount(cobro.amount),
    received: formatAmount(cobro.received),
    concept: cobro.concept,
    memo: cobro.memo,
    address: cobro.address,
    // SEP-7 link for integrations that talk to a wallet directly. Our QR opens
    // the payment page (/checkout/:id) instead. SEP-7 allows one destination.
    uri: cobro.splits
      ? null
      : buildPayUri({
          destination: cobro.address,
          // Con un pago incompleto, el QR pide solo lo que falta.
          amount: cobro.status === "UNDERPAID" ? cobro.amount - cobro.received : cobro.amount,
          memo: cobro.memo,
          message: cobro.concept ?? undefined,
        }),
    splits: cobro.splits
      ? leerEnvios(cobro).map((e) => ({ label: e.label, amount: formatAmount(e.amount) }))
      : null,
    fee: formatAmount(cobro.splitFee),
    /** Where to verify the payment on the network without trusting us. */
    contract: cobro.contract,
    contractChargeId: cobro.contractCharge && chargeIdOf(cobro.contractCharge),
    createdAt: cobro.createdAt,
    paidAt: cobro.paidAt,
    payments: cobro.payments.map((p) => ({
      txHash: p.txHash,
      explorerUrl: `${EXPLORER_URL}/tx/${p.txHash}`,
      payer: p.payer,
      amount: formatAmount(p.amount),
    })),
  };
}

// ── Cuenta ──

export async function getMe(userId: string) {
  const merchant = await prisma.stellarMerchant.findUnique({ where: { privyUserId: userId } });
  const sinCuenta = { address: null, balance: null, available: null };
  if (!merchant) return { status: "NEW" as const, name: null, ...sinCuenta };
  if (!merchant.address) {
    return { status: "INACTIVE" as const, name: merchant.name, ...sinCuenta };
  }
  const [cuenta, apartado] = await Promise.all([
    getAccount(merchant.address),
    reservado(merchant.id),
  ]);
  const saldo = cuenta?.usdc ?? 0n;
  return {
    status: "READY" as const,
    name: merchant.name,
    address: merchant.address,
    balance: formatAmount(saldo),
    /** Sin lo que falta repartir: es lo que se puede retirar. */
    available: formatAmount(saldo > apartado ? saldo - apartado : 0n),
  };
}

export async function startActivation(userId: string, input: { address: string; name: string }) {
  const merchant = await prisma.stellarMerchant.upsert({
    where: { privyUserId: userId },
    create: { privyUserId: userId, name: input.name },
    update: {},
  });
  if (merchant.address) throw new StellarError(409, "Your account is already active");

  const platform = platformKeypair();
  if (input.address === platform.publicKey()) {
    throw new StellarError(422, "That account cannot be used");
  }

  const cuenta = await getAccount(input.address);
  const yaCobraUsdc = cuenta !== null && cuenta.usdc !== null;

  let tx;
  if (yaCobraUsdc) {
    tx = buildOwnershipProof(input.address);
  } else {
    const usadas = await prisma.stellarIntent.count({
      where: {
        kind: "ACTIVATION",
        status: { in: ["SUBMITTED", "CONFIRMED"] },
        createdAt: { gte: haceUnDia() },
      },
    });
    if (usadas >= DAILY_ACTIVATIONS_CAP) {
      throw new StellarError(503, "We've reached today's activation limit. Please try again tomorrow.");
    }
    const origen = await getAccount(platform.publicKey());
    if (!origen) throw new Error("The platform account does not exist on the network");
    tx = buildActivation(origen.account, input.address, { createAccount: cuenta === null });
  }

  const intent = await prisma.stellarIntent.create({
    data: {
      merchantId: merchant.id,
      kind: yaCobraUsdc ? "OWNERSHIP" : "ACTIVATION",
      address: input.address,
      xdr: tx.toXDR(),
      expiresAt: new Date(Date.now() + TX_TIMEOUT_S * 1000),
    },
  });
  return vistaParaFirmar(intent);
}

// ── Retiros ──

/** La plataforma paga la red de cada envío: sin techo, se la podría vaciar. */
export async function exigirCupo(merchantId: string, kind: "PAYOUT" | "DISTRIBUTION") {
  const enviados = await prisma.stellarIntent.count({
    where: {
      merchantId,
      kind,
      status: { in: ["SUBMITTED", "CONFIRMED"] },
      createdAt: { gte: haceUnDia() },
    },
  });
  if (enviados >= DAILY_PAYOUTS_PER_MERCHANT) {
    const que = kind === "PAYOUT" ? "withdrawal" : "split";
    throw new StellarError(429, `You've reached today's ${que} limit`);
  }
}

export async function startPayout(
  userId: string,
  input: { destination: string; amount: bigint; memo?: string },
) {
  const merchant = await comercioActivo(userId);
  if (input.destination === merchant.address) {
    throw new StellarError(422, "The destination cannot be your own account");
  }

  await exigirCupo(merchant.id, "PAYOUT");

  const [origen, destino, apartado] = await Promise.all([
    getAccount(merchant.address),
    getAccount(input.destination),
    reservado(merchant.id),
  ]);
  const saldo = origen?.usdc ?? 0n;
  if (!origen || saldo < input.amount) {
    throw new StellarError(422, `Insufficient balance: you have ${formatAmount(saldo)} USDC`);
  }
  if (saldo - apartado < input.amount) {
    throw new StellarError(
      422,
      `${formatAmount(apartado)} USDC of your balance is waiting to be split. Split it first, or withdraw less.`,
    );
  }
  if (!destino || destino.usdc === null) {
    throw new StellarError(422, "The destination account cannot receive USDC on Stellar");
  }
  if (destino.memoRequired && !input.memo) {
    throw new StellarError(422, "That destination requires a memo: without it, the money could be lost");
  }

  const { neto, comision } = splitFee(input.amount, PLATFORM_FEE_BPS);
  if (neto <= 0n) throw new StellarError(422, "The amount is too small to withdraw");

  const tx = buildPayout(origen.account, {
    destination: input.destination,
    platform: platformKeypair().publicKey(),
    neto,
    comision,
    memo: input.memo,
  });
  const intent = await prisma.stellarIntent.create({
    data: {
      merchantId: merchant.id,
      kind: "PAYOUT",
      address: merchant.address,
      xdr: tx.toXDR(),
      destination: input.destination,
      amount: neto,
      fee: comision,
      expiresAt: new Date(Date.now() + TX_TIMEOUT_S * 1000),
    },
  });
  return vistaParaFirmar(intent);
}

// ── Firma y envío (activación, retiro y reparto manual) ──

async function buscarIntent(userId: string, id: string): Promise<StellarIntent> {
  const intent = await prisma.stellarIntent.findFirst({
    where: { id, merchant: { privyUserId: userId } },
  });
  if (!intent) throw new StellarError(404, "We couldn't find that operation");
  return intent;
}

async function confirmar(intent: StellarIntent): Promise<StellarIntent> {
  try {
    return await prisma.$transaction(async (db) => {
      if (intent.kind === "ACTIVATION" || intent.kind === "OWNERSHIP") {
        await db.stellarMerchant.update({
          where: { id: intent.merchantId },
          data: { address: intent.address },
        });
      }
      return db.stellarIntent.update({ where: { id: intent.id }, data: { status: "CONFIRMED" } });
    });
  } catch (err) {
    if (!esDuplicado(err)) throw err;
    return fallar(intent, "That account already belongs to another business");
  }
}

function fallar(intent: StellarIntent, error: string): Promise<StellarIntent> {
  return prisma.stellarIntent.update({
    where: { id: intent.id },
    data: { status: "FAILED", error },
  });
}

async function aplicarResultado(intent: StellarIntent, r: SubmitResult): Promise<StellarIntent> {
  if (r.estado === "confirmada") return confirmar(intent);
  if (r.estado === "incierta") return intent;
  console.error(`[stellar] intent ${intent.id} rechazado:`, r.codigos.join(", "));
  return fallar(intent, mensajeDeRechazo(r.codigos));
}

export async function submitIntent(userId: string, id: string, signature: string) {
  const intent = await buscarIntent(userId, id);
  // Repetir el envío no repite la operación: se devuelve cómo terminó.
  if (intent.status !== "BUILT") return refreshIntent(userId, id);
  if (intent.expiresAt <= new Date()) {
    throw new StellarError(409, "The operation expired. Please try again.");
  }

  const tx = parseTransaction(intent.xdr);
  try {
    attachSignature(tx, intent.address, signature);
  } catch {
    throw new StellarError(422, "The signature does not match your account");
  }

  const platform = platformKeypair();
  let envio;
  if (intent.kind === "PAYOUT" || intent.kind === "DISTRIBUTION") {
    envio = sponsorFee(tx, platform);
  } else {
    if (intent.kind === "ACTIVATION") tx.sign(platform);
    envio = tx;
  }

  // Se guarda antes de enviar: si el proceso muere en el medio, el hash permite
  // averiguar si entró. El filtro por BUILT deja pasar a un solo request.
  const enRed = intent.kind !== "OWNERSHIP";
  const txHash = enRed ? hashHex(envio) : null;
  try {
    const { count } = await prisma.stellarIntent.updateMany({
      where: { id, status: "BUILT" },
      data: { status: "SUBMITTED", txHash },
    });
    if (count === 0) return refreshIntent(userId, id);
  } catch (err) {
    if (!esDuplicado(err)) throw err;
    return vistaIntent(await fallar(intent, "That operation was already sent"));
  }

  const enviado: StellarIntent = { ...intent, status: "SUBMITTED", txHash };
  return vistaIntent(
    await (enRed ? aplicarResultado(enviado, await submit(envio)) : confirmar(enviado)),
  );
}

export async function refreshIntent(userId: string, id: string) {
  const intent = await buscarIntent(userId, id);
  if (intent.status !== "SUBMITTED") return vistaIntent(intent);
  if (!intent.txHash) return vistaIntent(await confirmar(intent));

  const enRed = await findTransaction(intent.txHash);
  if (enRed === "exitosa") return vistaIntent(await confirmar(intent));
  if (enRed === "fallida") return vistaIntent(await fallar(intent, "The network rejected the operation"));
  // Solo se da por perdida cuando ya venció y la red no puede aceptarla.
  if (Date.now() > intent.expiresAt.getTime() + 60_000) {
    return vistaIntent(await fallar(intent, "The operation did not reach the network. Please try again."));
  }
  return vistaIntent(intent);
}

// ── Reparto ──

function leerDestinos(merchantId: string): Promise<Destino[]> {
  return prisma.stellarSplit.findMany({
    where: { merchantId },
    orderBy: { position: "asc" },
    select: { label: true, address: true, percentage: true },
  });
}

export async function getSplits(userId: string) {
  return leerDestinos((await comercioActivo(userId)).id);
}

/**
 * Reemplaza el reparto completo. Una lista vacía lo desactiva. Los cobros ya
 * creados conservan el reparto y el modo que tenían.
 */
export async function setSplits(userId: string, destinos: Destino[], splitMode?: StellarSplitMode) {
  const merchant = await comercioActivo(userId);
  await exigirDestinosListos(destinos);
  // Todo a la cuenta propia es lo mismo que no repartir: se cobra con QR común.
  const soloPropia = destinos.length === 1 && destinos[0]!.address === merchant.address;
  await prisma.$transaction([
    prisma.stellarMerchant.update({ where: { id: merchant.id }, data: { splitMode } }),
    prisma.stellarSplit.deleteMany({ where: { merchantId: merchant.id } }),
    prisma.stellarSplit.createMany({
      data: soloPropia ? [] : destinos.map((d, position) => ({ ...d, position, merchantId: merchant.id })),
    }),
  ]);
  return leerDestinos(merchant.id);
}

// ── Cobros ──

export async function createCharge(userId: string, input: { amount: bigint; concept?: string }) {
  const merchant = await comercioActivo(userId);
  const destinos = await leerDestinos(merchant.id);
  const conReparto = destinos.length > 0;
  const { envios, comision } = conReparto
    ? repartir(input.amount, destinos, merchant.address, PLATFORM_FEE_BPS)
    : { envios: [], comision: 0n };
  if (envios.some((e) => e.amount <= 0n)) {
    throw new StellarError(422, "The amount is too small to split");
  }
  // En manual los destinos se comprueban al repartir: un problema con la cuenta
  // de un proveedor no puede impedir cobrar.
  const enElPago = conReparto && merchant.splitMode === "AUTOMATIC";
  if (enElPago) await exigirDestinosListos(destinos);
  const aTerceros = envios.filter((e) => e.address !== merchant.address);

  const createdAt = new Date();
  const [cursor, onContract] = await Promise.all([
    enElPago ? "0" : latestCursor(merchant.address),
    newContractCharge({
      merchant: merchant.address,
      amount: input.amount,
      shares: enElPago ? destinos : [],
      expiresAt: new Date(createdAt.getTime() + CHARGE_LIFETIME_MS),
    }),
  ]);
  const cobro = await prisma.stellarCharge.create({
    data: {
      ...onContract,
      createdAt,
      merchantId: merchant.id,
      address: merchant.address,
      amount: input.amount,
      concept: input.concept,
      memo: newMemo(),
      cursor,
      splits: enElPago ? guardarEnvios(envios) : undefined,
      manualSplits: conReparto && !enElPago ? guardarEnvios(aTerceros) : undefined,
      splitFee: comision,
    },
    include: { payments: true },
  });
  return vistaCobro(cobro);
}

/**
 * Estado del cobro. Mientras no esté pagado se relee la red: el navegador nunca
 * informa un pago, solo pregunta. No vence, así que un pago tardío también se
 * reconoce.
 */
export async function getCharge(userId: string, id: string) {
  const cobro = await prisma.stellarCharge.findFirst({
    where: { id, merchant: { privyUserId: userId } },
    include: { payments: true },
  });
  if (!cobro) throw new StellarError(404, "We couldn't find that charge");
  if (cobro.status === "PAID") return vistaCobro(cobro);
  await refreshCharge(cobro);
  return vistaCobro(
    await prisma.stellarCharge.findUniqueOrThrow({ where: { id }, include: { payments: true } }),
  );
}

/**
 * Cancels a charge so its QR stops working. If the customer got there first, it
 * returns the charge as paid, or refuses while their payment is on its way.
 */
export async function cancelCharge(userId: string, id: string) {
  const charge = await getCharge(userId, id);
  if (charge.state === "PAID" || charge.state === "CANCELED") return charge;
  const { count } = await prisma.stellarCharge.updateMany({
    where: { id, status: { not: "PAID" }, payTxHash: null, canceledAt: null },
    data: { canceledAt: new Date() },
  });
  const current = await getCharge(userId, id);
  if (count === 0 && current.state === "PROCESSING") {
    throw new StellarError(409, "The customer is paying right now. Wait a few seconds.");
  }
  return current;
}

export async function listCharges(userId: string, limit: number) {
  const cobros = await prisma.stellarCharge.findMany({
    where: { merchant: { privyUserId: userId } },
    orderBy: { createdAt: "desc" },
    take: limit,
    include: { payments: true },
  });
  return cobros.map(vistaCobro);
}

export async function listPayouts(userId: string, limit: number) {
  const retiros = await prisma.stellarIntent.findMany({
    where: { merchant: { privyUserId: userId }, kind: "PAYOUT", status: { not: "BUILT" } },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return retiros.map(vistaIntent);
}
