import { getSessionToken } from "@/lib/wallet/useSession"
import { config } from "@/lib/config"

// Cliente del servicio de Stellar (backend/src/stellarServer.ts). Los montos
// viajan como texto decimal: pasarlos a número acá podría perder precisión.

export type IntentStatus = "BUILT" | "SUBMITTED" | "CONFIRMED" | "FAILED"

export interface StellarIntent {
  id: string
  status: IntentStatus
  explorerUrl: string | null
  destination: string | null
  amount: string | null
  fee: string | null
  error: string | null
  createdAt: string
}

/** Operación ya armada por el servidor: falta la firma del comerciante. */
export interface IntentParaFirmar extends StellarIntent {
  hashToSign: `0x${string}`
  expiresAt: string
}

export type ChargeState = "PENDING" | "PROCESSING" | "PAID" | "CANCELED" | "EXPIRED"

export interface StellarCharge {
  id: string
  status: "PENDING" | "UNDERPAID" | "PAID"
  state: ChargeState
  /** Time left to pay. Null when it is no longer running. */
  expiresInMs: number | null
  amount: string
  received: string
  splits: { label: string; amount: string }[] | null
  /** Comisión de la plataforma incluida en el reparto. */
  fee: string
  createdAt: string
  paidAt: string | null
  payments: { txHash: string; explorerUrl: string; payer: string; amount: string }[]
}

export interface StellarMe {
  status: "NEW" | "INACTIVE" | "READY"
  name: string | null
  address: string | null
  balance: string | null
  /** Saldo menos lo que falta repartir: lo que se puede retirar. */
  available: string | null
}

export interface StellarSplit {
  label: string
  address: string
  percentage: number
}

/** AUTOMATIC reparte en el pago del cliente; MANUAL, cuando firma el comerciante. */
export type SplitMode = "MANUAL" | "AUTOMATIC"

export interface RepartoPendiente {
  charges: number
  /** Lo que sale de la cuenta: envíos más comisión. */
  total: string
  fee: string
  recipients: { label: string; address: string; amount: string }[]
}

export interface Repartos {
  mode: SplitMode
  /** Hay un envío que la red todavía no confirmó. */
  inProgress: boolean
  pending: RepartoPendiente
  history: StellarIntent[]
}

/** Lo que ve el cliente en la página de cobro. */
export interface Checkout {
  id: string
  merchant: string
  amount: string
  concept: string | null
  accounts: number
  status: ChargeState
  expiresInMs: number | null
  explorerUrl: string | null
}

export interface PagoArmado {
  xdr: string
  networkPassphrase: string
  expiresAt: string
}

async function llamar<T>(ruta: string, body?: unknown): Promise<T> {
  const token = await getSessionToken()
  if (!token) throw new Error("Your session has expired. Please sign in again.")
  return pedir<T>(ruta, body, { Authorization: `Bearer ${token}` })
}

async function pedir<T>(
  ruta: string,
  body?: unknown,
  headers: Record<string, string> = {}
): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${config.stellarApiUrl}/stellar${ruta}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...headers,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Error("We couldn't reach the payment service. Please try again.")
  }
  const datos = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(datos.error ?? "We couldn't complete the operation. Please try again.")
  return datos as T
}

export const stellarApi = {
  me: () => llamar<StellarMe>("/me"),
  activar: (address: string, name: string) =>
    llamar<IntentParaFirmar>("/activation", { address, name }),
  crearCobro: (amount: string, concept?: string) =>
    llamar<StellarCharge>("/charges", { amount, concept: concept || undefined }),
  cobro: (id: string) => llamar<StellarCharge>(`/charges/${id}`),
  cancelarCobro: (id: string) => llamar<StellarCharge>(`/charges/${id}/cancel`, {}),
  cobros: () => llamar<StellarCharge[]>("/charges"),
  crearRetiro: (destination: string, amount: string, memo?: string) =>
    llamar<IntentParaFirmar>("/payouts", { destination, amount, memo: memo || undefined }),
  splits: () => llamar<StellarSplit[]>("/splits"),
  guardarSplits: (splits: StellarSplit[], mode: SplitMode) =>
    llamar<StellarSplit[]>("/splits", { splits, mode }),
  repartos: () => llamar<Repartos>("/distributions"),
  crearReparto: () => llamar<IntentParaFirmar & RepartoPendiente>("/distributions", {}),
  descartarPendiente: () => llamar<Repartos>("/distributions/discard", {}),
  retiros: () => llamar<StellarIntent[]>("/payouts"),
  enviar: (id: string, signature: string) =>
    llamar<StellarIntent>(`/intents/${id}/submit`, { signature }),
  intent: (id: string) => llamar<StellarIntent>(`/intents/${id}`),
}

/** Página de cobro: la usa el cliente, sin sesión. */
export const checkoutApi = {
  ver: (id: string) => pedir<Checkout>(`/checkout/${encodeURIComponent(id)}`),
  armar: (id: string, address: string) =>
    pedir<PagoArmado>(`/checkout/${encodeURIComponent(id)}/transaction`, { address }),
  enviar: (id: string, signedXdr: string) =>
    pedir<Checkout>(`/checkout/${encodeURIComponent(id)}/submit`, { signedXdr }),
}

/** Paying with an email: the customer signs in, and the server builds the payment. */
export const emailPayApi = {
  start: (id: string, address: string) =>
    llamar<{
      id: string
      hashToSign: `0x${string}`
      expiresAt: string
      /** SETUP only leaves a new account ready: the payment is the next one. */
      step?: "SETUP" | "PAY"
    }>(
      `/checkout/${encodeURIComponent(id)}/email-payment`,
      { address }
    ),
  submit: (id: string, paymentId: string, signature: string) =>
    llamar<Checkout>(
      `/checkout/${encodeURIComponent(id)}/email-payment/${encodeURIComponent(paymentId)}/submit`,
      { signature }
    ),
}
