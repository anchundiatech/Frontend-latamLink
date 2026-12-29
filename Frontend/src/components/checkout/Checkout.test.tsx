import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { LanguageProvider } from "@/lib/i18n/LanguageProvider"
import { Checkout } from "./Checkout"

const m = vi.hoisted(() => {
  class Cancelado extends Error {}
  return {
    ver: vi.fn(),
    armar: vi.fn(),
    enviar: vi.fn(),
    conectar: vi.fn(),
    firmar: vi.fn(),
    cargarWallets: vi.fn(),
    Cancelado,
  }
})
vi.mock("@/lib/stellar/api", () => ({ checkoutApi: m }))
vi.mock("@/lib/stellar/wallets", () => ({
  CanceladoPorCliente: m.Cancelado,
  cargarWallets: m.cargarWallets,
}))
const albedo = { id: "albedo", name: "Albedo", conectar: m.conectar, firmar: m.firmar }

const cobro = {
  id: "c1",
  merchant: "Café Ana",
  amount: "10.0000000",
  concept: null,
  accounts: 3,
  status: "PENDING",
  expiresInMs: 600_000,
  explorerUrl: null,
}
const pagado = { ...cobro, status: "PAID", explorerUrl: "https://x/tx" }

async function conectado() {
  const user = userEvent.setup()
  render(<LanguageProvider><Checkout id="c1" /></LanguageProvider>)
  await user.click(await screen.findByRole("button", { name: /pay with albedo/i }))
  return { user, pagar: await screen.findByRole("button", { name: /pay 10.00 usdc/i }) }
}

describe("Checkout", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    localStorage.setItem("locale", "en")
    m.ver.mockResolvedValue(cobro)
    m.cargarWallets.mockResolvedValue([albedo])
    m.conectar.mockResolvedValue("GCLIENTE")
    m.armar.mockResolvedValue({
      xdr: "XDR",
      networkPassphrase: "Test",
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
    })
    m.firmar.mockResolvedValue("FIRMADO")
    m.enviar.mockResolvedValue(pagado)
  })

  it("conecta, firma lo que armó el servidor y muestra el comprobante", async () => {
    const { user, pagar } = await conectado()
    expect(m.armar).toHaveBeenCalledWith("c1", "GCLIENTE")
    await user.click(pagar)
    expect(await screen.findByText(/payment complete/i)).toBeInTheDocument()
    expect(m.firmar).toHaveBeenCalledWith("XDR", "GCLIENTE", "Test")
    expect(m.enviar).toHaveBeenCalledWith("c1", "FIRMADO")
    expect(screen.getByRole("link", { name: /receipt/i })).toHaveAttribute("href", "https://x/tx")
  })

  it("rechazar en la wallet no muestra un error ni envía nada", async () => {
    m.firmar.mockRejectedValue(new m.Cancelado())
    const { user, pagar } = await conectado()
    await user.click(pagar)
    expect(await screen.findByRole("button", { name: /pay 10.00 usdc/i })).toBeInTheDocument()
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    expect(m.enviar).not.toHaveBeenCalled()
  })

  it("si canceló y la firma llega tarde, no se envía", async () => {
    let firmar!: (xdr: string) => void
    m.firmar.mockReturnValue(new Promise((r) => (firmar = r)))
    const { user, pagar } = await conectado()
    await user.click(pagar)
    await user.click(await screen.findByRole("button", { name: /cancel/i }))
    await act(async () => firmar("FIRMADO"))
    expect(m.enviar).not.toHaveBeenCalled()
  })

  it("si se corta la respuesta pero el pago entró, no lo muestra como fallido", async () => {
    m.enviar.mockRejectedValue(new Error("corte"))
    const { user, pagar } = await conectado()
    m.ver.mockResolvedValue(pagado)
    await user.click(pagar)
    expect(await screen.findByText(/payment complete/i)).toBeInTheDocument()
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it.each([
    ["CANCELED", /merchant canceled/i],
    ["EXPIRED", /has expired/i],
  ])("does not let the customer pay a charge that is %s", async (status, text) => {
    m.ver.mockResolvedValue({ ...cobro, status, expiresInMs: null })
    render(<LanguageProvider><Checkout id="c1" /></LanguageProvider>)
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /pay/i })).not.toBeInTheDocument()
  })

  it("explica por qué no se puede pagar con esa cuenta", async () => {
    m.armar.mockRejectedValue(new Error("Insufficient balance"))
    const user = userEvent.setup()
    render(<LanguageProvider><Checkout id="c1" /></LanguageProvider>)
    await user.click(await screen.findByRole("button", { name: /pay with albedo/i }))
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Insufficient balance"))
  })

  it("puts the installed wallet first and Albedo behind a tap", async () => {
    m.cargarWallets.mockResolvedValue([{ ...albedo, id: "freighter", name: "Freighter" }, albedo])
    const user = userEvent.setup()
    render(<LanguageProvider><Checkout id="c1" /></LanguageProvider>)
    expect(await screen.findByRole("button", { name: /pay with freighter/i })).toBeInTheDocument()
    expect(screen.queryByText(/didn't find a stellar wallet/i)).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /albedo/i })).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /other wallets/i }))
    expect(screen.getByRole("button", { name: /pay with albedo/i })).toBeInTheDocument()
  })

  it("says so when there is no wallet, and offers ways to pay", async () => {
    render(<LanguageProvider><Checkout id="c1" /></LanguageProvider>)
    expect(await screen.findByText(/didn't find a stellar wallet/i)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /email/i })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: /pay with albedo/i })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /get freighter/i })).toHaveAttribute("href", "https://www.freighter.app/")
  })
})
