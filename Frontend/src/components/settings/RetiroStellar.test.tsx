import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { RetiroStellar, montoLegible } from "./RetiroStellar"

const m = vi.hoisted(() => ({
  me: vi.fn(),
  retiros: vi.fn(),
  crearRetiro: vi.fn(),
  firmarYEnviar: vi.fn(),
}))
vi.mock("@/lib/stellar/api", () => ({ stellarApi: m }))
vi.mock("@/lib/stellar/useStellarSigner", () => ({
  useStellarSigner: () => ({ firmarYEnviar: m.firmarYEnviar }),
}))

describe("RetiroStellar", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    m.me.mockResolvedValue({ available: "10.0000000" })
    m.retiros.mockResolvedValue([])
    m.crearRetiro.mockResolvedValue({
      id: "i1",
      destination: "GDESTINO",
      amount: "1.9840000",
      fee: "0.0160000",
    })
    m.firmarYEnviar.mockResolvedValue({ status: "CONFIRMED" })
  })

  it("muestra la comisión antes de pedir la firma", async () => {
    const user = userEvent.setup()
    render(<RetiroStellar />)
    await user.type(screen.getByLabelText("Destination account"), "GDESTINO")
    await user.type(screen.getByLabelText("Amount in USDC"), "2,5")
    await user.click(screen.getByRole("button", { name: /review withdrawal/i }))

    expect(await screen.findByText("0.016 USDC")).toBeInTheDocument()
    expect(screen.getByText("1.984 USDC")).toBeInTheDocument()
    expect(m.crearRetiro).toHaveBeenCalledWith("GDESTINO", "2.5", "")
    expect(m.firmarYEnviar).not.toHaveBeenCalled()

    await user.click(screen.getByRole("button", { name: /confirm withdrawal/i }))
    await waitFor(() => expect(m.firmarYEnviar).toHaveBeenCalledTimes(1))
    // Vuelve al formulario: la misma operación no se puede firmar otra vez.
    expect(await screen.findByRole("button", { name: /review withdrawal/i })).toBeInTheDocument()
  })

  it("no redondea montos con más de dos decimales", () => {
    expect(montoLegible("12.5000000")).toBe("12.50")
    expect(montoLegible("0.0160000")).toBe("0.016")
    expect(montoLegible("3.0000000")).toBe("3.00")
  })
})
