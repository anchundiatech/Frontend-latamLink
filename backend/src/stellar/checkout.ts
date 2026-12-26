import type { StellarCharge, StellarMerchant } from "../../generated/prisma/index.js";
import { prisma } from "../lib/prisma.js";
import { formatAmount } from "./amounts.js";
import { EXPLORER_URL, NETWORK_PASSPHRASE, platformKeypair } from "./config.js";
import { StellarError, mensajeDeRechazo } from "./errors.js";
import { findTransaction, getAccount, submit } from "./network.js";
import type { Envio } from "./splits.js";
import {
  type PagoRepartido,
  buildSplitPayment,
  esPagoRepartido,
  hashHex,
  parseTransaction,
} from "./transactions.js";

// Cobro con reparto. El QR estándar admite un solo destino, así que el cliente
// paga desde una página propia: firma una transacción con un envío por destino,
// y la red ejecuta todos o ninguno. Estas funciones son públicas (el cliente no
// tiene cuenta en LatamLink) y no confían en nada de lo que reciben.

/** Después de esto la página deja de aceptar el pago. */
const VIGENCIA_MS = 60 * 60_000;
/** Margen para que la red publique una transacción que entró sobre la hora. */
const GRACIA_MS = 60_000;

export const guardarEnvios = (envios: Envio[]) =>
  envios.map((e) => ({ ...e, amount: e.amount.toString() }));

export function leerEnvios(cobro: StellarCharge): Envio[] {
  const guardados = (cobro.splits ?? []) as { label: string; address: string; amount: string }[];
  return guardados.map((e) => ({ ...e, amount: BigInt(e.amount) }));
}

const pagoDe = (cobro: StellarCharge): PagoRepartido => ({
  envios: leerEnvios(cobro),
  comision: cobro.splitFee,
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

type CobroConComercio = StellarCharge & { merchant: StellarMerchant };

async function buscar(id: string): Promise<CobroConComercio> {
  const cobro = await prisma.stellarCharge.findUnique({
    where: { id },
    include: { merchant: true },
  });
  if (!cobro?.splits) throw new StellarError(404, "We couldn't find that charge");
  return cobro;
}

/** Lo que ve el cliente. Los nombres y porcentajes del reparto son del comercio. */
function vista(cobro: CobroConComercio) {
  return {
    id: cobro.id,
    merchant: cobro.merchant.name,
    amount: formatAmount(cobro.amount),
    concept: cobro.concept,
    accounts: leerEnvios(cobro).length,
    status: cobro.status === "PAID" ? "PAID" : cobro.payTxHash ? "PROCESSING" : "PENDING",
    explorerUrl: cobro.status === "PAID" ? `${EXPLORER_URL}/tx/${cobro.payTxHash}` : null,
  };
}

async function marcarPagado(cobro: StellarCharge): Promise<void> {
  const txHash = cobro.payTxHash!;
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

/** Averigua en la red cómo terminó un pago enviado. No hace nada si no hay uno. */
export async function resolverPagoEnviado(cobro: StellarCharge): Promise<void> {
  if (cobro.status === "PAID" || !cobro.payTxHash) return;
  const enRed = await findTransaction(cobro.payTxHash);
  if (enRed === "exitosa") return marcarPagado(cobro);
  const vencido = Date.now() > (cobro.payExpires?.getTime() ?? 0) + GRACIA_MS;
  if (enRed === "fallida" || vencido) return liberar(cobro);
}

export async function getCheckout(id: string) {
  const cobro = await buscar(id);
  if (cobro.status === "PAID" || !cobro.payTxHash) return vista(cobro);
  await resolverPagoEnviado(cobro);
  return vista(await buscar(id));
}

function exigirDisponible(cobro: StellarCharge): void {
  if (cobro.status === "PAID") throw new StellarError(409, "This charge has already been paid");
  if (cobro.payTxHash) throw new StellarError(409, "A payment for this charge is already in progress");
  if (Date.now() > cobro.createdAt.getTime() + VIGENCIA_MS) {
    throw new StellarError(410, "This charge has expired. Ask for a new QR code.");
  }
}

/** Arma el pago para la cuenta del cliente. No guarda nada: al volver firmado se verifica. */
export async function buildCheckoutPayment(id: string, address: string) {
  const cobro = await buscar(id);
  exigirDisponible(cobro);

  const cliente = await getAccount(address);
  if (!cliente || cliente.usdc === null) {
    throw new StellarError(422, "That account has no USDC on Stellar");
  }
  if (cliente.usdc < cobro.amount) {
    throw new StellarError(
      422,
      `Insufficient balance: that account has ${formatAmount(cliente.usdc)} USDC`,
    );
  }
  const tx = buildSplitPayment(cliente.account, pagoDe(cobro));
  return {
    xdr: tx.toXDR(),
    networkPassphrase: NETWORK_PASSPHRASE,
    expiresAt: new Date(Number(tx.timeBounds!.maxTime) * 1000),
  };
}

export async function submitCheckout(id: string, signedXdr: string) {
  const cobro = await buscar(id);

  let tx;
  try {
    tx = parseTransaction(signedXdr);
  } catch {
    throw new StellarError(422, "The signed transaction is not valid");
  }
  const txHash = hashHex(tx);
  // Reenviar el mismo pago no lo repite: se devuelve cómo va.
  if (cobro.payTxHash === txHash) return getCheckout(id);

  exigirDisponible(cobro);
  if (tx.signatures.length === 0 || !esPagoRepartido(tx, pagoDe(cobro))) {
    throw new StellarError(422, "The signed transaction does not match this charge");
  }

  // Reserva el cobro antes de enviar: de dos pagos simultáneos pasa uno solo.
  const reserva = {
    payTxHash: txHash,
    payer: tx.source,
    payExpires: new Date(Number(tx.timeBounds!.maxTime) * 1000),
  };
  const { count } = await prisma.stellarCharge.updateMany({
    where: { id, status: "PENDING", payTxHash: null },
    data: reserva,
  });
  if (count === 0) throw new StellarError(409, "A payment for this charge is already in progress");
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
  return vista(await buscar(id));
}
