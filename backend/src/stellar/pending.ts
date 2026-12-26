import { Prisma, type StellarIntentStatus } from "../../generated/prisma/index.js";
import { prisma } from "../lib/prisma.js";
import type { Envio } from "./splits.js";

// Lo que un comercio con reparto manual ya cobró y todavía no envió a terceros.

/** Una transacción admite 100 operaciones; se deja lugar para la comisión. */
export const MAX_CUENTAS = 90;

export interface CobroPendiente {
  id: string;
  envios: Envio[];
  comision: bigint;
}

export interface Reparto {
  cobros: string[];
  envios: Envio[];
  comision: bigint;
  /** Lo que sale de la cuenta del comercio: envíos más comisión. */
  total: bigint;
}

/**
 * Junta varios cobros en un solo envío por cuenta. Si no entran todas las
 * cuentas en una transacción, los cobros que sobran quedan para la próxima.
 */
export function agrupar(pendientes: CobroPendiente[], maxCuentas = MAX_CUENTAS): Reparto {
  const porCuenta = new Map<string, Envio>();
  const cobros: string[] = [];
  let comision = 0n;
  for (const cobro of pendientes) {
    const nuevas = cobro.envios.filter((e) => !porCuenta.has(e.address)).length;
    if (porCuenta.size + nuevas > maxCuentas) break;
    for (const e of cobro.envios) {
      const previo = porCuenta.get(e.address)?.amount ?? 0n;
      porCuenta.set(e.address, { ...e, amount: previo + e.amount });
    }
    cobros.push(cobro.id);
    comision += cobro.comision;
  }
  const envios = [...porCuenta.values()];
  return { cobros, envios, comision, total: envios.reduce((t, e) => t + e.amount, comision) };
}

/** Cobros pagados con reparto manual que siguen debiendo su envío. */
export function filtroPendiente(
  merchantId: string,
  estados: StellarIntentStatus[],
): Prisma.StellarChargeWhereInput {
  return {
    merchantId,
    status: "PAID",
    manualSplits: { not: Prisma.DbNull },
    splitDiscardedAt: null,
    OR: [{ distributionId: null }, { distribution: { status: { in: estados } } }],
  };
}

/** Los que se pueden repartir ahora: no están en un envío a medio confirmar. */
export const repartibles = (merchantId: string) =>
  filtroPendiente(merchantId, ["BUILT", "FAILED"]);

export async function leerPendientes(where: Prisma.StellarChargeWhereInput) {
  const cobros = await prisma.stellarCharge.findMany({
    where,
    orderBy: { createdAt: "asc" },
    select: { id: true, manualSplits: true, splitFee: true },
  });
  return cobros.map((c): CobroPendiente => {
    const guardados = c.manualSplits as { label: string; address: string; amount: string }[];
    return {
      id: c.id,
      envios: guardados.map((e) => ({ ...e, amount: BigInt(e.amount) })),
      comision: c.splitFee,
    };
  });
}

/**
 * Parte del saldo que no es del comercio. Incluye lo enviado y sin confirmar:
 * hasta saber cómo terminó, ese dinero no se puede contar como disponible.
 */
export async function reservado(merchantId: string): Promise<bigint> {
  const pendientes = await leerPendientes(
    filtroPendiente(merchantId, ["BUILT", "SUBMITTED", "FAILED"]),
  );
  return agrupar(pendientes, Infinity).total;
}
