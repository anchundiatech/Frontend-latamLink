import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { LanguageProvider } from "@/lib/i18n/LanguageProvider"
import { Checkout } from "./Checkout"

const m = vi.hoisted(() => ({
  session: { ready: true, authenticated: false, email: "", logout: vi.fn() },
  login: vi.fn(),
  ver: vi.fn(),
  start: vi.fn(),
  submit: vi.fn(),
  ensureAccount: vi.fn(),
  signHash: vi.fn(),
}))
vi.mock("@/lib/config", () => ({ config: { privyAppId: "app" } }))
vi.mock("@/lib/wallet/useSession", () => ({
  useSession: () => m.session,
  useSessionLogin: () => ({ login: m.login, loggingIn: false }),
}))
vi.mock("@/lib/wallet/stellar/useStellarWallet", () => ({
  useStellarWallet: () => ({ asegurarCuenta: m.ensureAccount, firmarHash: m.signHash }),
}))
vi.mock("@/lib/stellar/api", () => ({
  checkoutApi: { ver: m.ver },
  emailPayApi: { start: m.start, submit: m.submit },
}))
vi.mock("@/lib/stellar/wallets", () => ({
  CanceladoPorCliente: class extends Error {},
  cargarWallets: async () => [{ id: "albedo", name: "Albedo" }],
}))

const charge = {
  id: "c1",
  merchant: "Café Ana",
  amount: "10.0000000",
  concept: null,
  accounts: 1,
  status: "PENDING",
  expiresInMs: 600_000,
  explorerUrl: null,
}
const paid = { ...charge, status: "PAID", explorerUrl: "https://x/tx" }

function open() {
  render(<LanguageProvider><Checkout id="c1" /></LanguageProvider>)
  return userEvent.setup()
}
const payButton = () => screen.findByRole("button", { name: /pay 10.00 usdc/i })

describe("Checkout with an email", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    localStorage.setItem("locale", "en")
    m.session = { ready: true, authenticated: true, email: "ana@example.com", logout: vi.fn() }
    m.ver.mockResolvedValue(charge)
    m.ensureAccount.mockResolvedValue("GCUSTOMER")
    m.start.mockResolvedValue({ id: "p1", hashToSign: "0xhash" })
    m.signHash.mockResolvedValue("0xsignature")
    m.submit.mockResolvedValue(paid)
  })

  it("offers the email first and keeps wallets one tap away", async () => {
    m.session = { ...m.session, authenticated: false }
    const user = open()
    await user.click(await screen.findByRole("button", { name: /pay with email/i }))
    expect(m.login).toHaveBeenCalled()
    expect(screen.queryByRole("button", { name: /albedo/i })).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /already have a wallet/i }))
    expect(await screen.findByRole("button", { name: /albedo/i })).toBeInTheDocument()
  })

  it("creates the account, signs what the server built and shows the receipt", async () => {
    const user = open()
    await user.click(await payButton())
    expect(await screen.findByText(/payment complete/i)).toBeInTheDocument()
    expect(m.start).toHaveBeenCalledWith("c1", "GCUSTOMER")
    expect(m.signHash).toHaveBeenCalledWith("GCUSTOMER", "0xhash")
    expect(m.submit).toHaveBeenCalledWith("c1", "p1", "0xsignature")
  })

  it("does not show a payment that went through as failed", async () => {
    m.submit.mockRejectedValue(new Error("connection lost"))
    const user = open()
    const button = await payButton()
    m.ver.mockResolvedValue(paid)
    await user.click(button)
    expect(await screen.findByText(/payment complete/i)).toBeInTheDocument()
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("explains the problem and lets the customer try again", async () => {
    m.start.mockRejectedValue(new Error("Insufficient balance"))
    const user = open()
    await user.click(await payButton())
    expect(await screen.findByRole("alert")).toHaveTextContent("Insufficient balance")
    expect(await payButton()).toBeEnabled()
  })
})
