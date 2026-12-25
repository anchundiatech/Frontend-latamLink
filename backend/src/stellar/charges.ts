import { randomBytes } from "node:crypto";
import { NETWORK_PASSPHRASE, USDC } from "./config.js";
import { formatAmount, parseAmount } from "./amounts.js";

/** Identifica el cobro en la red. MEMO_TEXT admite 28 bytes; este usa 19. */
export function newMemo(): string {
  return `LL-${randomBytes(8).toString("hex").toUpperCase()}`;
}

/** Contenido del QR según SEP-7: la wallet del cliente arma y envía el pago. */
export function buildPayUri(params: {
  destination: string;
  amount: bigint;
  memo: string;
  message?: string;
}): string {
  const campos: [string, string][] = [
    ["destination", params.destination],
    ["amount", formatAmount(params.amount)],
    ["asset_code", USDC.getCode()],
    ["asset_issuer", USDC.getIssuer()!],
    ["memo", params.memo],
    ["memo_type", "MEMO_TEXT"],
  ];
  if (params.message) campos.push(["msg", params.message]);
  campos.push(["network_passphrase", NETWORK_PASSPHRASE]);
  // encodeURIComponent y no URLSearchParams: este último escribe los espacios
  // como "+", que SEP-7 no contempla.
  return `web+stellar:pay?${campos.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
}

/** Campos de una operación de Horizon que importan para reconocer un cobro. */
export interface HorizonPayment {
  id: string;
  paging_token: string;
  type: string;
  transaction_hash: string;
  transaction_successful?: boolean;
  from?: string;
  to?: string;
  amount?: string;
  asset_code?: string;
  asset_issuer?: string;
  transaction_attr?: { memo?: string; memo_type?: string };
}

const TIPOS_DE_PAGO = new Set([
  "payment",
  "path_payment_strict_receive",
  "path_payment_strict_send",
]);

/**
 * Monto recibido si la operación paga este cobro, o null. El emisor se compara
 * siempre: cualquiera puede emitir un activo falso que también se llame USDC.
 */
export function matchPayment(
  op: HorizonPayment,
  cobro: { address: string; memo: string },
): bigint | null {
  if (!TIPOS_DE_PAGO.has(op.type) || op.transaction_successful === false) return null;
  if (op.to !== cobro.address || op.from === cobro.address || !op.amount) return null;
  if (op.asset_code !== USDC.getCode() || op.asset_issuer !== USDC.getIssuer()) return null;
  if (op.transaction_attr?.memo_type !== "text" || op.transaction_attr.memo !== cobro.memo) {
    return null;
  }
  return parseAmount(op.amount);
}
