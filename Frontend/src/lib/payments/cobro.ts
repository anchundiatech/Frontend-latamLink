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
  paymentUrl: string | null
  /** Equivalente en la moneda elegida, cuando no coincide con el monto en USD. */
  cryptoAmount: number | null
  paymentStatus: PaymentStatus
  /** Lo que falta si el cliente pagó de menos. */
  missingAmount: number | null
  /** The customer already sent the payment and the network is confirming it. */
  customerPaying: boolean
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
  /**
   * Stops the QR from being paid. Throws if the customer is paying right now;
   * returns false if they had already paid.
   */
  cancel: () => Promise<boolean>
  reset: () => void
}
