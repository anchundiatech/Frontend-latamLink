import { splitFee } from "./amounts.js";

export const MAX_DESTINOS = 10;

export interface Destino {
  label: string;
  address: string;
  percentage: number;
}

export interface Envio {
  label: string;
  address: string;
  amount: bigint;
}

/**
 * Cuánto va a cada cuenta. La suma de los envíos más la comisión es siempre el
 * monto exacto: lo que sobra al redondear queda en el primer destino.
 *
 * La comisión de la plataforma se descuenta solo de lo que va a terceros. Lo
 * que recibe la cuenta del comercio la paga después, al retirar: así cada
 * dólar la paga una sola vez.
 */
export function repartir(
  monto: bigint,
  destinos: Destino[],
  comercio: string,
  bps: number,
): { envios: Envio[]; comision: bigint } {
  const partes = destinos.map((d) => (monto * BigInt(d.percentage)) / 100n);
  partes[0]! += monto - partes.reduce((total, p) => total + p, 0n);

  let comision = 0n;
  const envios = destinos.map((d, i) => {
    const parte = partes[i]!;
    if (d.address === comercio) return { label: d.label, address: d.address, amount: parte };
    const r = splitFee(parte, bps);
    comision += r.comision;
    return { label: d.label, address: d.address, amount: r.neto };
  });
  return { envios, comision };
}
