import type { PaymentTx } from "@/lib/store/useTxStore"

export interface Filters {
  /** Days back from now; 0 means the full history. */
  days: number
  token: PaymentTx["token"] | "all"
  status: PaymentTx["status"] | "all"
}

export const NO_FILTERS: Filters = { days: 0, token: "all", status: "all" }

const DAY_MS = 24 * 60 * 60 * 1000

export function filterTransactions(
  transactions: PaymentTx[],
  f: Filters,
  now = Date.now()
): PaymentTx[] {
  return transactions.filter(
    (tx) =>
      (f.days === 0 || tx.date.getTime() >= now - f.days * DAY_MS) &&
      (f.token === "all" || tx.token === f.token) &&
      (f.status === "all" || tx.status === f.status)
  )
}
