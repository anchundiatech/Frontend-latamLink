import { getAccessToken } from "@privy-io/react-auth"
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

export interface StellarCharge {
  id: string
  status: "PENDING" | "UNDERPAID" | "PAID"
  amount: string
  received: string
  uri: string
  createdAt: string
  paidAt: string | null
  payments: { txHash: string; explorerUrl: string; payer: string; amount: string }[]
}

export interface StellarMe {
  status: "NEW" | "INACTIVE" | "READY"
  name: string | null
  address: string | null
  balance: string | null
}

async function llamar<T>(ruta: string, body?: unknown): Promise<T> {
  const token = await getAccessToken()
  if (!token) throw new Error("Tu sesión expiró. Volvé a iniciar sesión.")

  let res: Response
  try {
    res = await fetch(`${config.stellarApiUrl}/stellar${ruta}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Error("No se pudo contactar con el servicio de pagos. Probá de nuevo.")
  }
  const datos = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(datos.error ?? "No pudimos completar la operación. Probá de nuevo.")
  return datos as T
}

export const stellarApi = {
  me: () => llamar<StellarMe>("/me"),
  activar: (address: string, name: string) =>
    llamar<IntentParaFirmar>("/activation", { address, name }),
  crearCobro: (amount: string, concept?: string) =>
    llamar<StellarCharge>("/charges", { amount, concept: concept || undefined }),
  cobro: (id: string) => llamar<StellarCharge>(`/charges/${id}`),
  cobros: () => llamar<StellarCharge[]>("/charges"),
  crearRetiro: (destination: string, amount: string, memo?: string) =>
    llamar<IntentParaFirmar>("/payouts", { destination, amount, memo: memo || undefined }),
  retiros: () => llamar<StellarIntent[]>("/payouts"),
  enviar: (id: string, signature: string) =>
    llamar<StellarIntent>(`/intents/${id}/submit`, { signature }),
  intent: (id: string) => llamar<StellarIntent>(`/intents/${id}`),
}
