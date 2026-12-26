import type { StellarCharge } from "../../generated/prisma/index.js";
import { prisma } from "../lib/prisma.js";
import { matchPayment } from "./charges.js";
import { paymentsSince } from "./network.js";

/**
 * Reads the network for payments to a charge without a split and updates its
 * total. This is the only place that records them, whether the customer paid
 * from our page or sent the money straight from a wallet: recording them twice
 * would count the same money twice. Returns whether the charge is fully paid.
 */
export async function syncDirectCharge(cobro: StellarCharge): Promise<boolean> {
  const { pagos, cursor } = await paymentsSince(cobro.address, cobro.cursor);
  if (cursor === cobro.cursor) return cobro.status === "PAID";

  const nuevos = pagos.flatMap((op) => {
    const amount = matchPayment(op, cobro);
    return amount === null
      ? []
      : [
          {
            operationId: op.id,
            chargeId: cobro.id,
            txHash: op.transaction_hash,
            payer: op.from!,
            amount,
          },
        ];
  });

  return prisma.$transaction(async (db) => {
    // Locks the charge: two reads at once cannot overwrite each other's total.
    await db.$queryRaw`SELECT id FROM stellar_charge WHERE id = ${cobro.id} FOR UPDATE`;
    await db.stellarPayment.createMany({ data: nuevos, skipDuplicates: true });
    const { _sum } = await db.stellarPayment.aggregate({
      where: { chargeId: cobro.id },
      _sum: { amount: true },
    });
    const received = _sum.amount ?? 0n;
    const pagado = received >= cobro.amount;
    await db.stellarCharge.update({
      where: { id: cobro.id },
      data: {
        cursor,
        received,
        status: pagado ? "PAID" : received > 0n ? "UNDERPAID" : "PENDING",
        paidAt: pagado ? new Date() : null,
      },
    });
    return pagado;
  });
}
