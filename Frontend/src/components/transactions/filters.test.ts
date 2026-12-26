import { describe, expect, it } from "vitest"
import type { PaymentTx } from "@/lib/store/useTxStore"
import { NO_FILTERS, filterTransactions } from "./filters"

const NOW = new Date("2026-12-25T12:00:00Z").getTime()
const tx = (id: string, daysAgo: number, extra: Partial<PaymentTx> = {}): PaymentTx => ({
  id,
  amount: 1,
  token: "USDC",
  status: "confirmed",
  date: new Date(NOW - daysAgo * 86_400_000),
  terminal: "T1",
  payer: "G",
  signature: "x",
  ...extra,
})
const list = [
  tx("today", 0),
  tx("pending", 3, { status: "pending" }),
  tx("sol", 10, { token: "SOL" }),
  tx("old", 200),
]
const ids = (f: Partial<typeof NO_FILTERS>) =>
  filterTransactions(list, { ...NO_FILTERS, ...f }, NOW).map((t) => t.id)

describe("filterTransactions", () => {
  it("shows everything without filters", () => {
    expect(ids({})).toEqual(["today", "pending", "sol", "old"])
  })

  it("filters by date, token and status, and combines them", () => {
    expect(ids({ days: 7 })).toEqual(["today", "pending"])
    expect(ids({ days: 30 })).toEqual(["today", "pending", "sol"])
    expect(ids({ token: "SOL" })).toEqual(["sol"])
    expect(ids({ days: 7, status: "confirmed" })).toEqual(["today"])
    expect(ids({ status: "failed" })).toEqual([])
  })
})
