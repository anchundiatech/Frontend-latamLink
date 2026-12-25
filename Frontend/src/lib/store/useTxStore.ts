import { create } from "zustand"
import { fetchConSesion } from "@/lib/api/fetchConSesion"
import type { PersistedPaymentStatus } from "@/lib/payments/paymentStatus"

export interface PaymentTx {
  id: string
  amount: number
  token: "USDC" | "SOL"
  status: PersistedPaymentStatus
  date: Date
  terminal: string
  payer: string
  signature: string
  /** Comprobante público, si la red tiene uno. */
  explorerUrl?: string
}

interface ApiPayment {
  id: string
  txSignature: string
  payerPubkey: string
  amountGross: string
  token: "USDC" | "SOL"
  timestamp: string
  status: "PENDING" | "CONFIRMED" | "FAILED"
  terminal?: { posTerminalId: string }
}

interface TxStore {
  transactions: PaymentTx[]
  loading: boolean
  lastFetched: number
  /** Actualiza el historial con `leer`; `null` conserva lo que ya había. */
  cargar: (leer: () => Promise<PaymentTx[] | null>) => Promise<void>
  fetch: (merchantDbId: string, terminalId: string) => Promise<void>
}

// USDC (6 decimales) y SOL (9, lamports) se guardan en su propia unidad
// mínima — sin esto, un pago en SOL se leería con el monto mil veces más
// grande de lo real.
const DECIMALS: Record<PaymentTx["token"], number> = { USDC: 6, SOL: 9 }
const CACHE_MS = 30_000

let inFlight: Promise<void> | null = null

const estadoLegible = {
  CONFIRMED: "confirmed",
  PENDING: "pending",
  FAILED: "failed",
} as const

/**
 * Historial de cobros leído de PostgreSQL.
 *
 * Antes se reconstruía escaneando la wallet del comercio en la cadena, algo que
 * dejó de funcionar cuando los cobros pasaron a repartirse entre cuentas de
 * token: esa wallet ya no recibe nada. La base guarda el importe, las
 * comisiones y la terminal exactos de cada cobro.
 */
export const useTxStore = create<TxStore>((set, get) => ({
  transactions: [],
  loading: false,
  lastFetched: 0,
  cargar: async (leer) => {
    const now = Date.now()
    const state = get()
    if (state.lastFetched > now - CACHE_MS || inFlight) {
      await inFlight
      return
    }

    set({ loading: true })

    inFlight = (async () => {
      try {
        const transactions = await leer()
        if (transactions) set({ transactions, lastFetched: now })
      } catch (err) {
        // Un fallo de red no debe romper el panel: se conserva lo último leído.
        console.error("No se pudo actualizar el historial de pagos:", err)
      } finally {
        set({ loading: false })
        inFlight = null
      }
    })()

    await inFlight
  },
  fetch: (merchantDbId, terminalId) =>
    get().cargar(async () => {
      const res = await fetchConSesion(`/api/payments?merchantId=${merchantDbId}&limit=50`)
      if (!res.ok) return null

      const { payments } = (await res.json()) as { payments: ApiPayment[] }
      return payments.map((p) => ({
        id: p.id,
        amount: Number(p.amountGross) / 10 ** DECIMALS[p.token],
        token: p.token,
        status: estadoLegible[p.status],
        date: new Date(p.timestamp),
        terminal: p.terminal?.posTerminalId ?? terminalId,
        payer: p.payerPubkey,
        signature: `${p.txSignature.slice(0, 4)}...${p.txSignature.slice(-4)}`,
      }))
    }),
}))
