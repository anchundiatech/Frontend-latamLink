import type {
  StellarCharge,
  StellarIntent,
  StellarMerchant,
  StellarPayment,
} from "../../generated/prisma/index.js";
import { prisma } from "../lib/prisma.js";
import { formatAmount, splitFee } from "./amounts.js";
import { buildPayUri, matchPayment, newMemo } from "./charges.js";
import {
  DAILY_ACTIVATIONS_CAP,
  DAILY_PAYOUTS_PER_MERCHANT,
  EXPLORER_URL,
  PLATFORM_FEE_BPS,
  platformKeypair,
} from "./config.js";
import { exigirDestinosListos, guardarEnvios, leerEnvios, resolverPagoEnviado } from "./checkout.js";
import { StellarError, mensajeDeRechazo } from "./errors.js";
import {
  type SubmitResult,
  findTransaction,
  getAccount,
  latestCursor,
  paymentsSince,
  submit,
} from "./network.js";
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

async function comercioActivo(userId: string): Promise<StellarMerchant & { address: string }> {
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
function vistaParaFirmar(intent: StellarIntent) {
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
    amount: formatAmount(cobro.amount),
    received: formatAmount(cobro.received),
    concept: cobro.concept,
    memo: cobro.memo,
    address: cobro.address,
    // El QR estándar admite un solo destino: con reparto se paga en la página
    // de cobro (/checkout/:id).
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
  if (!merchant) return { status: "NEW" as const, name: null, address: null, balance: null };
  if (!merchant.address) {
    return { status: "INACTIVE" as const, name: merchant.name, address: null, balance: null };
  }
  const cuenta = await getAccount(merchant.address);
  return {
    status: "READY" as const,
    name: merchant.name,
    address: merchant.address,
    balance: formatAmount(cuenta?.usdc ?? 0n),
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

export async function startPayout(
  userId: string,
  input: { destination: string; amount: bigint; memo?: string },
) {
  const merchant = await comercioActivo(userId);
  if (input.destination === merchant.address) {
    throw new StellarError(422, "The destination cannot be your own account");
  }

  const retiros = await prisma.stellarIntent.count({
    where: {
      merchantId: merchant.id,
      kind: "PAYOUT",
      status: { in: ["SUBMITTED", "CONFIRMED"] },
      createdAt: { gte: haceUnDia() },
    },
  });
  if (retiros >= DAILY_PAYOUTS_PER_MERCHANT) {
    throw new StellarError(429, "You've reached today's withdrawal limit");
  }

  const [origen, destino] = await Promise.all([
    getAccount(merchant.address),
    getAccount(input.destination),
  ]);
  const saldo = origen?.usdc ?? 0n;
  if (!origen || saldo < input.amount) {
    throw new StellarError(422, `Insufficient balance: you have ${formatAmount(saldo)} USDC`);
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

// ── Firma y envío (activación y retiro) ──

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
      if (intent.kind !== "PAYOUT") {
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
  if (intent.kind === "PAYOUT") {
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
    return vistaIntent(await fallar(intent, "That withdrawal was already sent"));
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

/** Reemplaza el reparto completo. Una lista vacía lo desactiva. */
export async function setSplits(userId: string, destinos: Destino[]) {
  const merchant = await comercioActivo(userId);
  await exigirDestinosListos(destinos);
  // Todo a la cuenta propia es lo mismo que no repartir: se cobra con QR común.
  const soloPropia = destinos.length === 1 && destinos[0]!.address === merchant.address;
  await prisma.$transaction([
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
  if (conReparto) await exigirDestinosListos(destinos);

  const cobro = await prisma.stellarCharge.create({
    data: {
      merchantId: merchant.id,
      address: merchant.address,
      amount: input.amount,
      concept: input.concept,
      memo: newMemo(),
      cursor: conReparto ? "0" : await latestCursor(merchant.address),
      splits: conReparto ? guardarEnvios(envios) : undefined,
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
  if (cobro.splits) {
    await resolverPagoEnviado(cobro);
    return vistaCobro(
      await prisma.stellarCharge.findUniqueOrThrow({ where: { id }, include: { payments: true } }),
    );
  }

  const { pagos, cursor } = await paymentsSince(cobro.address, cobro.cursor);
  if (cursor === cobro.cursor) return vistaCobro(cobro);

  const nuevos = pagos.flatMap((op) => {
    const amount = matchPayment(op, cobro);
    return amount === null
      ? []
      : [{ operationId: op.id, chargeId: id, txHash: op.transaction_hash, payer: op.from!, amount }];
  });

  const actualizado = await prisma.$transaction(async (db) => {
    // Bloquea el cobro: dos consultas a la vez no pueden pisarse el total.
    await db.$queryRaw`SELECT id FROM stellar_charge WHERE id = ${id} FOR UPDATE`;
    await db.stellarPayment.createMany({ data: nuevos, skipDuplicates: true });
    const { _sum } = await db.stellarPayment.aggregate({
      where: { chargeId: id },
      _sum: { amount: true },
    });
    const received = _sum.amount ?? 0n;
    const pagado = received >= cobro.amount;
    return db.stellarCharge.update({
      where: { id },
      data: {
        cursor,
        received,
        status: pagado ? "PAID" : received > 0n ? "UNDERPAID" : "PENDING",
        paidAt: pagado ? new Date() : null,
      },
      include: { payments: true },
    });
  });
  return vistaCobro(actualizado);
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
