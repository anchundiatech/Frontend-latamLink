import { describe, expect, it } from "vitest"
import type { PaymentTx } from "@/lib/store/useTxStore"
import { SIN_FILTROS, filtrar } from "./filtros"

const AHORA = new Date("2026-12-25T12:00:00Z").getTime()
const tx = (id: string, haceDias: number, extra: Partial<PaymentTx> = {}): PaymentTx => ({
  id,
  amount: 1,
  token: "USDC",
  status: "confirmed",
  date: new Date(AHORA - haceDias * 86_400_000),
  terminal: "T1",
  payer: "G",
  signature: "x",
  ...extra,
})
const lista = [
  tx("hoy", 0),
  tx("pendiente", 3, { status: "pending" }),
  tx("sol", 10, { token: "SOL" }),
  tx("viejo", 200),
]
const ids = (f: Partial<typeof SIN_FILTROS>) =>
  filtrar(lista, { ...SIN_FILTROS, ...f }, AHORA).map((t) => t.id)

describe("filtrar", () => {
  it("sin filtros muestra todo", () => {
    expect(ids({})).toEqual(["hoy", "pendiente", "sol", "viejo"])
  })

  it("filtra por fecha, token y estado, y los combina", () => {
    expect(ids({ dias: 7 })).toEqual(["hoy", "pendiente"])
    expect(ids({ dias: 30 })).toEqual(["hoy", "pendiente", "sol"])
    expect(ids({ token: "SOL" })).toEqual(["sol"])
    expect(ids({ dias: 7, estado: "confirmed" })).toEqual(["hoy"])
    expect(ids({ estado: "failed" })).toEqual([])
  })
})
