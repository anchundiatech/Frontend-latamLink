// Stellar usa 7 decimales (Solana, 6). Internamente todo monto es un BigInt en
// unidades mínimas; el texto decimal solo existe en la API y en la red.
const DECIMALES = 7;
const UNIDAD = 10n ** BigInt(DECIMALES);
const MAX_INT64 = 9_223_372_036_854_775_807n;

export function parseAmount(texto: string): bigint {
  const partes = /^(\d{1,12})(?:\.(\d{1,7}))?$/.exec(texto);
  if (!partes) throw new Error("Invalid amount: expected a number with up to 7 decimals");
  const valor = BigInt(partes[1]!) * UNIDAD + BigInt((partes[2] ?? "").padEnd(DECIMALES, "0"));
  if (valor <= 0n) throw new Error("The amount must be greater than zero");
  if (valor > MAX_INT64) throw new Error("The amount is too large");
  return valor;
}

export function formatAmount(valor: bigint): string {
  return `${valor / UNIDAD}.${(valor % UNIDAD).toString().padStart(DECIMALES, "0")}`;
}

/** El redondeo queda a favor de la plataforma, igual que en los retiros de Solana. */
export function splitFee(monto: bigint, bps: number): { neto: bigint; comision: bigint } {
  const comision = (monto * BigInt(bps) + 9_999n) / 10_000n;
  return { neto: monto - comision, comision };
}
