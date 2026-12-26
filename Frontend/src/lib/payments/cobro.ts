import type { PaymentStatus } from "./paymentStatus"

export interface CobroGenerado {
  /** Identifica el cobro ante el observador de pagos. */
  reference: string | null
  paymentUrl: string | null
  error: "merchant_not_created" | "config_unavailable" | null
}

/**
 * Lo que el POS necesita de una red. useSolanaPay y useStellarPay lo cumplen,
 * así que usePOSController no sabe sobre cuál está cobrando.
 */
export interface Cobro {
  /** Contenido del QR. */
  paymentUrl: string | null
  /** Página para pagar desde un navegador, si la red la tiene. */
  linkUrl?: string | null
  /** Equivalente en la moneda elegida, cuando no coincide con el monto en USD. */
  cryptoAmount: number | null
  paymentStatus: PaymentStatus
  /** Lo que falta si el cliente pagó de menos. */
  missingAmount: number | null
  /** Comprobante público del pago. */
  explorerUrl: string | null
  /** Cómo se repartió el cobro, si el comercio tiene reparto automático. */
  split: { label: string; amount: number }[] | null
  watchTimeoutMs: number
  generateUrl: (
    usdAmount: number,
    token: "usdc" | "sol",
    concept?: string
  ) => Promise<CobroGenerado>
  startWatching: (reference: string) => void
  reset: () => void
}
