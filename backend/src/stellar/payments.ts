import type { StellarCharge, StellarPayment } from "../../generated/prisma/index.js";
import { prisma } from "../lib/prisma.js";
import { matchPayment } from "./charges.js";
import { paymentsSince } from "./network.js";

export type CobroConPagos = StellarCharge & { payments: StellarPayment[] };

/**
 * Busca en la red los pagos de un cobro sin reparto automático, que se reconocen
 * por el memo. Es lo único que los anota, sea cual sea la wallet o la página
 * desde la que pagó el cliente: así ninguno se cuenta dos veces.
 */
export async function leerPagos(cobro: CobroConPagos): Promise<CobroConPagos> {
  const { pagos, cursor } = await paymentsSince(cobro.address, cobro.cursor);
  if (cursor === cobro.cursor) return cobro;

  const nuevos = pagos.flatMap((op) => {
    const amount = matchPayment(op, cobro);
    return amount === null
      ? []
      : [{ operationId: op.id, chargeId: cobro.id, txHash: op.transaction_hash, payer: op.from!, amount }];
  });

  return prisma.$transaction(async (db) => {
    // Bloquea el cobro: dos consultas a la vez no pueden pisarse el total.
    await db.$queryRaw`SELECT id FROM stellar_charge WHERE id = ${cobro.id} FOR UPDATE`;
    await db.stellarPayment.createMany({ data: nuevos, skipDuplicates: true });
    const { _sum } = await db.stellarPayment.aggregate({
      where: { chargeId: cobro.id },
      _sum: { amount: true },
    });
    const received = _sum.amount ?? 0n;
    const pagado = received >= cobro.amount;
    return db.stellarCharge.update({
      where: { id: cobro.id },
      data: {
        cursor,
        received,
        status: pagado ? "PAID" : received > 0n ? "UNDERPAID" : "PENDING",
        paidAt: pagado ? new Date() : null,
      },
      include: { payments: true },
    });
  });
}
