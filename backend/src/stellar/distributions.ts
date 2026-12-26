import type { Prisma } from "../../generated/prisma/index.js";
import { prisma } from "../lib/prisma.js";
import { formatAmount } from "./amounts.js";
import { newMemo } from "./charges.js";
import { exigirDestinosListos } from "./checkout.js";
import { platformKeypair } from "./config.js";
import { StellarError } from "./errors.js";
import { getAccount } from "./network.js";
import { type Reparto, agrupar, leerPendientes, repartibles } from "./pending.js";
import {
  comercioActivo,
  exigirCupo,
  refreshIntent,
  vistaIntent,
  vistaParaFirmar,
} from "./service.js";
import { TX_TIMEOUT_S, buildDistribution } from "./transactions.js";

// Reparto manual: el cliente paga todo al comercio y el comerciante firma
// después un único envío con lo que les toca a los demás por varios cobros.

const HISTORIAL = 5;

const vistaReparto = (r: Reparto) => ({
  charges: r.cobros.length,
  total: formatAmount(r.total),
  fee: formatAmount(r.comision),
  recipients: r.envios.map((e) => ({ ...e, amount: formatAmount(e.amount) })),
});

/** Averigua cómo terminaron los envíos sin confirmar. Devuelve si queda alguno. */
async function resolverEnviados(userId: string, merchantId: string): Promise<boolean> {
  const enviados = await prisma.stellarIntent.findMany({
    where: { merchantId, kind: "DISTRIBUTION", status: "SUBMITTED" },
    select: { id: true },
  });
  const vistas = await Promise.all(enviados.map((i) => refreshIntent(userId, i.id)));
  return vistas.some((v) => v.status === "SUBMITTED");
}

/**
 * Bloquea el comercio y anula lo armado sin enviar, para que un cobro no pueda
 * quedar en dos repartos. Si otro request ya lo envió, no está en BUILT y sus
 * cobros dejan de figurar como repartibles.
 */
async function anularArmados(db: Prisma.TransactionClient, merchantId: string): Promise<void> {
  await db.$queryRaw`SELECT id FROM stellar_merchant WHERE id = ${merchantId} FOR UPDATE`;
  await db.stellarIntent.updateMany({
    where: { merchantId, kind: "DISTRIBUTION", status: "BUILT" },
    data: { status: "FAILED", error: "This split was replaced by a newer one. Please try again." },
  });
}

export async function getDistributions(userId: string) {
  const merchant = await comercioActivo(userId);
  const inProgress = await resolverEnviados(userId, merchant.id);
  const [pendientes, historial] = await Promise.all([
    leerPendientes(repartibles(merchant.id)),
    prisma.stellarIntent.findMany({
      // Sin hash nunca se envió: no es parte del historial.
      where: { merchantId: merchant.id, kind: "DISTRIBUTION", txHash: { not: null } },
      orderBy: { createdAt: "desc" },
      take: HISTORIAL,
    }),
  ]);
  return {
    mode: merchant.splitMode,
    inProgress,
    pending: vistaReparto(agrupar(pendientes)),
    history: historial.map(vistaIntent),
  };
}

export async function startDistribution(userId: string) {
  const merchant = await comercioActivo(userId);
  if (await resolverEnviados(userId, merchant.id)) {
    throw new StellarError(409, "Your last split is still being confirmed. Please wait a minute.");
  }
  await exigirCupo(merchant.id, "DISTRIBUTION");

  const reparto = agrupar(await leerPendientes(repartibles(merchant.id)));
  if (reparto.cobros.length === 0) throw new StellarError(409, "There is nothing to split");

  const [origen] = await Promise.all([
    getAccount(merchant.address),
    exigirDestinosListos(reparto.envios),
  ]);
  const saldo = origen?.usdc ?? 0n;
  if (!origen || saldo < reparto.total) {
    throw new StellarError(
      422,
      `Insufficient balance: you need ${formatAmount(reparto.total)} USDC and have ${formatAmount(saldo)}`,
    );
  }

  const tx = buildDistribution(origen.account, {
    envios: reparto.envios,
    comision: reparto.comision,
    platform: platformKeypair().publicKey(),
    memo: newMemo(),
  });
  const intent = await prisma.$transaction(async (db) => {
    await anularArmados(db, merchant.id);
    const creado = await db.stellarIntent.create({
      data: {
        merchantId: merchant.id,
        kind: "DISTRIBUTION",
        address: merchant.address,
        xdr: tx.toXDR(),
        amount: reparto.total - reparto.comision,
        fee: reparto.comision,
        expiresAt: new Date(Date.now() + TX_TIMEOUT_S * 1000),
      },
    });
    const { count } = await db.stellarCharge.updateMany({
      where: { AND: [repartibles(merchant.id), { id: { in: reparto.cobros } }] },
      data: { distributionId: creado.id },
    });
    // Entre la lectura y el bloqueo, otro request pudo enviar estos cobros.
    if (count !== reparto.cobros.length) {
      throw new StellarError(409, "Your pending sales changed. Please review them again.");
    }
    return creado;
  });
  return { ...vistaParaFirmar(intent), ...vistaReparto(reparto) };
}

/**
 * El comerciante se queda con lo pendiente. Es la salida cuando un destino ya
 * no puede recibir: sin ella, ese dinero quedaría apartado para siempre.
 */
export async function discardPending(userId: string) {
  const merchant = await comercioActivo(userId);
  await prisma.$transaction(async (db) => {
    await anularArmados(db, merchant.id);
    await db.stellarCharge.updateMany({
      where: repartibles(merchant.id),
      data: { splitDiscardedAt: new Date() },
    });
  });
  return getDistributions(userId);
}
