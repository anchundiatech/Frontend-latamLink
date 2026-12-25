import { describe, expect, it } from "vitest"
import { rebalancear } from "./rebalancear"

const d = (...p: number[]) => p.map((percentage, i) => ({ id: String(i), percentage }))
const pct = (l: { percentage: number }[]) => l.map((x) => x.percentage)

describe("rebalancear", () => {
  it("mantiene el total en 100 con cualquier valor", () => {
    for (let v = 0; v <= 100; v++) {
      const r = pct(rebalancear(d(50, 30, 20), "1", v))
      expect(r[1]).toBe(v)
      expect(r.reduce((a, b) => a + b, 0)).toBe(100)
      expect(Math.min(...r)).toBeGreaterThanOrEqual(0)
    }
  })

  it("con un solo destino, siempre es el 100 %", () => {
    expect(pct(rebalancear(d(100), "0", 40))).toEqual([100])
  })
})
