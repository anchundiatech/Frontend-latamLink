import type { PaymentTx } from "@/lib/store/useTxStore"

export interface Filtros {
  /** Días hacia atrás; 0 es todo el historial. */
  dias: number
  token: PaymentTx["token"] | "todos"
  estado: PaymentTx["status"] | "todos"
}

export const SIN_FILTROS: Filtros = { dias: 0, token: "todos", estado: "todos" }

const DIA_MS = 24 * 60 * 60 * 1000

export function filtrar(transacciones: PaymentTx[], f: Filtros, ahora = Date.now()): PaymentTx[] {
  return transacciones.filter(
    (tx) =>
      (f.dias === 0 || tx.date.getTime() >= ahora - f.dias * DIA_MS) &&
      (f.token === "todos" || tx.token === f.token) &&
      (f.estado === "todos" || tx.status === f.estado)
  )
}
