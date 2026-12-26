import type { FeeBumpTransaction, Transaction } from "@stellar/stellar-sdk";
import type { StellarCharge, StellarMerchant, StellarPayment } from "../../generated/prisma/index.js";
import { prisma } from "../lib/prisma.js";
import { formatAmount } from "./amounts.js";
import { EXPLORER_URL, NETWORK_PASSPHRASE, platformKeypair } from "./config.js";
import {
  buildContractPayment,
  isContractCall,
  isContractPayment,
  paysWithContract,
  recordContractPayment,
  syncContractCharge,
} from "./contract.js";
import { syncDirectCharge } from "./directPayments.js";
import { StellarError, mensajeDeRechazo } from "./errors.js";
import { findTransaction, getAccount, submit } from "./network.js";
import type { Envio } from "./splits.js";
import {
  CHECKOUT_TIMEOUT_S,
  type PagoRepartido,
  buildSplitPayment,
  esPagoRepartido,
  hashHex,
  parseTransaction,
  sponsorFee,
} from "./transactions.js";

// The page every QR opens. A phone camera can open a web link but not a SEP-7
// one, and a SEP-7 link has room for a single destination. Here the customer
// signs one transaction that pays every destination or none: a call to our
// contract or, without it, one payment per destination plus the memo. These
// functions are public (the customer has no LatamLink account) and trust nothing
// they receive.

/** How long a QR can be paid. The POS and the page both show this same limit. */
export const CHARGE_LIFETIME_MS = 15 * 60_000;
/** Margen para que la red publique una transacción que entró sobre la hora. */
const GRACIA_MS = 60_000;

export const guardarEnvios = (envios: Envio[]) =>
  envios.map((e) => ({ ...e, amount: e.amount.toString() }));

export function leerEnvios(cobro: StellarCharge): Envio[] {
  const guardados = (cobro.splits ?? []) as { label: string; address: string; amount: string }[];
  return guardados.map((e) => ({ ...e, amount: BigInt(e.amount) }));
}

export const amountOwed = (cobro: StellarCharge): bigint => cobro.amount - cobro.received;

/** Without a split, everything that is still owed goes to the merchant. */
const payouts = (cobro: StellarCharge): Envio[] =>
  cobro.splits
    ? leerEnvios(cobro)
    : [{ label: "", address: cobro.address, amount: amountOwed(cobro) }];

export const paymentOf = (cobro: StellarCharge): PagoRepartido => ({
  envios: payouts(cobro),
  // With a manual split the merchant pays the fee later, not the customer.
  comision: cobro.splits ? cobro.splitFee : 0n,
  platform: platformKeypair().publicKey(),
  memo: cobro.memo,
});

/**
 * Todos los destinos tienen que poder recibir: si uno falla, la red rechaza el
 * pago entero, con el cliente ya frente al mostrador.
 */
export async function exigirDestinosListos(destinos: { label: string; address: string }[]) {
  const cuentas = await Promise.all(destinos.map((d) => getAccount(d.address)));
  cuentas.forEach((cuenta, i) => {
    const { label } = destinos[i]!;
    if (!cuenta || cuenta.usdc === null) {
      throw new StellarError(422, `The "${label}" account cannot receive USDC on Stellar`);
    }
    if (cuenta.memoRequired) {
      throw new StellarError(
        422,
        `The "${label}" account requires its own memo (usually an exchange account) and cannot be used in a split`,
      );
    }
  });
}

type CobroConComercio = StellarCharge & {
  merchant: StellarMerchant;
  payments: StellarPayment[];
};

export async function findCharge(id: string): Promise<CobroConComercio> {
  const cobro = await prisma.stellarCharge.findUnique({
    where: { id },
    include: { merchant: true, payments: { orderBy: { createdAt: "asc" } } },
  });
  if (!cobro) throw new StellarError(404, "We couldn't find that charge");
  return cobro;
}

const timeLeft = (cobro: StellarCharge): number =>
  Math.max(0, cobro.createdAt.getTime() + CHARGE_LIFETIME_MS - Date.now());

export type ChargeState = "PENDING" | "PROCESSING" | "PAID" | "CANCELED" | "EXPIRED";

/** Single source of truth for the POS and the customer's page. */
export function chargeState(cobro: StellarCharge): ChargeState {
  if (cobro.status === "PAID") return "PAID";
  if (cobro.payTxHash) return "PROCESSING";
  if (cobro.canceledAt) return "CANCELED";
  // With part of the money already in, the customer can still pay the rest.
  return timeLeft(cobro) === 0 && cobro.received === 0n ? "EXPIRED" : "PENDING";
}

/**
 * Remaining time, not a date: the clock of the phone may be wrong. Null when
 * time is no longer running.
 */
export const expiresInMs = (cobro: StellarCharge): number | null =>
  chargeState(cobro) === "PENDING" && cobro.received === 0n ? timeLeft(cobro) : null;

/** Lo que ve el cliente. Los nombres y porcentajes del reparto son del comercio. */
function vista(cobro: CobroConComercio) {
  const paid = cobro.status === "PAID";
  const lastPayment = cobro.payments.at(-1);
  return {
    id: cobro.id,
    merchant: cobro.merchant.name,
    // After a partial payment, the page asks only for the rest.
    amount: formatAmount(paid ? cobro.amount : amountOwed(cobro)),
    concept: cobro.concept,
    accounts: payouts(cobro).length,
    status: chargeState(cobro),
    expiresInMs: expiresInMs(cobro),
    explorerUrl: paid && lastPayment ? `${EXPLORER_URL}/tx/${lastPayment.txHash}` : null,
  };
}

async function marcarPagado(cobro: StellarCharge): Promise<void> {
  const txHash = cobro.payTxHash!;
  if (paysWithContract(cobro)) {
    return recordContractPayment(cobro, { txHash, payer: cobro.payer! });
  }
  if (!cobro.splits) return void (await syncDirectCharge(cobro));
  await prisma.$transaction(async (db) => {
    const { count } = await db.stellarCharge.updateMany({
      where: { id: cobro.id, payTxHash: txHash, status: { not: "PAID" } },
      data: { status: "PAID", received: cobro.amount, paidAt: new Date() },
    });
    if (count === 0) return;
    await db.stellarPayment.create({
      data: {
        operationId: `tx:${txHash}`,
        chargeId: cobro.id,
        txHash,
        payer: cobro.payer!,
        amount: cobro.amount,
      },
    });
  });
}

/** Vuelve a dejar el cobro disponible. El filtro por hash evita pisar otro pago. */
async function liberar(cobro: StellarCharge): Promise<void> {
  await prisma.stellarCharge.updateMany({
    where: { id: cobro.id, payTxHash: cobro.payTxHash, status: { not: "PAID" } },
    data: { payTxHash: null, payer: null, payExpires: null },
  });
}

/** Brings an unpaid charge up to date with what happened on the network. */
export async function refreshCharge(cobro: StellarCharge): Promise<void> {
  if (cobro.status === "PAID" || (await syncContractCharge(cobro))) return;
  if (!cobro.splits && (await syncDirectCharge(cobro))) return;
  if (!cobro.payTxHash) return;
  const enRed = await findTransaction(cobro.payTxHash);
  if (enRed === "exitosa") return marcarPagado(cobro);
  const vencido = Date.now() > (cobro.payExpires?.getTime() ?? 0) + GRACIA_MS;
  if (enRed === "fallida" || vencido) return liberar(cobro);
}

/**
 * What the customer's page asks every few seconds. While nobody is paying it
 * does not read the network: the POS already does, and Horizon limits requests.
 */
export async function getCheckout(id: string) {
  const cobro = await findCharge(id);
  if (chargeState(cobro) !== "PROCESSING") return vista(cobro);
  await refreshCharge(cobro);
  return vista(await findCharge(id));
}

/** Charge about to be paid, after checking on the network how much is still owed. */
export async function findPayable(id: string, payer: string): Promise<CobroConComercio> {
  const cobro = await findCharge(id);
  requirePayable(cobro, payer);
  if (cobro.splits) return cobro;
  await syncDirectCharge(cobro);
  const current = await findCharge(id);
  requirePayable(current, payer);
  return current;
}

export function requirePayable(cobro: StellarCharge, payer: string): void {
  if (payer === cobro.address) {
    throw new StellarError(422, "That account receives this charge. Pay with a different one.");
  }
  const state = chargeState(cobro);
  if (state === "PAID") throw new StellarError(409, "This charge has already been paid");
  if (state === "PROCESSING") {
    throw new StellarError(409, "A payment for this charge is already in progress");
  }
  if (state === "CANCELED") {
    throw new StellarError(410, "The merchant canceled this charge. Ask for a new QR code.");
  }
  if (state === "EXPIRED") {
    throw new StellarError(410, "This charge has expired. Ask for a new QR code.");
  }
}

/** Arma el pago para la cuenta del cliente. No guarda nada: al volver firmado se verifica. */
export async function buildCheckoutPayment(id: string, address: string) {
  const cobro = await findPayable(id, address);

  const cliente = await getAccount(address);
  if (!cliente || cliente.usdc === null) {
    throw new StellarError(422, "That account has no USDC on Stellar");
  }
  if (cliente.usdc < amountOwed(cobro)) {
    throw new StellarError(
      422,
      `Insufficient balance: that account has ${formatAmount(cliente.usdc)} USDC`,
    );
  }
  const tx = paysWithContract(cobro)
    ? await buildContractPayment(cliente.account, cobro, CHECKOUT_TIMEOUT_S)
    : buildSplitPayment(cliente.account, paymentOf(cobro));
  return {
    xdr: tx.toXDR(),
    networkPassphrase: NETWORK_PASSPHRASE,
    expiresAt: new Date(Number(tx.timeBounds!.maxTime) * 1000),
  };
}

export async function submitCheckout(id: string, signedXdr: string) {
  const cobro = await findCharge(id);

  let tx, envelope;
  try {
    tx = parseTransaction(signedXdr);
    // The platform pays the network fee of a contract call, so the customer only
    // needs USDC. It is sent after checking the payment, below.
    envelope = isContractCall(tx) ? sponsorFee(tx, platformKeypair()) : tx;
  } catch {
    throw new StellarError(422, "The signed transaction is not valid");
  }
  const txHash = hashHex(envelope);
  // Reenviar el mismo pago no lo repite: se devuelve cómo va.
  if (cobro.payTxHash === txHash) return getCheckout(id);

  requirePayable(cobro, tx.source);
  const matches = paysWithContract(cobro)
    ? isContractPayment(tx, cobro)
    : esPagoRepartido(tx, paymentOf(cobro));
  if (tx.signatures.length === 0 || !matches) {
    throw new StellarError(422, "The signed transaction does not match this charge");
  }

  return settle(cobro, envelope, {
    payer: tx.source,
    expires: new Date(Number(tx.timeBounds!.maxTime) * 1000),
  });
}

/**
 * Sends a verified payment and records it. A StellarError means the money did
 * not move and the charge is still available, or was taken by another payment.
 */
export async function settle(
  cobro: StellarCharge,
  tx: Transaction | FeeBumpTransaction,
  { payer, expires }: { payer: string; expires: Date },
) {
  const { id } = cobro;
  const txHash = hashHex(tx);
  // Reserva el cobro antes de enviar: de dos pagos simultáneos pasa uno solo.
  const reserva = { payTxHash: txHash, payer, payExpires: expires };
  const { count } = await prisma.stellarCharge.updateMany({
    where: { id, status: { not: "PAID" }, received: cobro.received, payTxHash: null, canceledAt: null },
    data: reserva,
  });
  if (count === 0) {
    // The same payment sent twice at once: the other request is taking care of it.
    if ((await findCharge(id)).payTxHash === txHash) return getCheckout(id);
    throw new StellarError(409, "A payment for this charge is already in progress");
  }
  const reservado = { ...cobro, ...reserva };

  const r = await submit(tx);
  if (r.estado === "confirmada") await marcarPagado(reservado);
  if (r.estado === "rechazada") {
    // La wallet pudo haberla enviado por su cuenta: en ese caso ya está pagado.
    if ((await findTransaction(txHash)) === "exitosa") await marcarPagado(reservado);
    else {
      console.error(`[stellar] payment for charge ${id} rejected:`, r.codigos.join(", "));
      await liberar(reservado);
      throw new StellarError(422, mensajeDeRechazo(r.codigos));
    }
  }
  return vista(await findCharge(id));
}
