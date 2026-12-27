import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { canUseFreighterApp, loadFreighterApp } from "./freighterApp"
import { CanceladoPorCliente } from "./walletTypes"

const m = vi.hoisted(() => ({
  config: { walletConnectProjectId: "project" },
  connect: vi.fn(),
  request: vi.fn(),
  approval: vi.fn(),
}))
vi.mock("@/lib/config", () => ({ config: m.config }))
vi.mock("@walletconnect/sign-client", () => ({
  SignClient: { init: async () => ({ connect: m.connect, request: m.request }) },
}))

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)"
const session = (account: string) => ({ topic: "t1", namespaces: { stellar: { accounts: [account] } } })

describe("Freighter app", () => {
  const location = { origin: "https://pay.example", href: "" }
  beforeEach(() => {
    vi.resetAllMocks()
    location.href = ""
    vi.stubGlobal("location", location)
    m.config.walletConnectProjectId = "project"
    m.connect.mockResolvedValue({ uri: "wc:abc@2?relay-protocol=irn&symKey=1", approval: m.approval })
    m.approval.mockResolvedValue(session("stellar:testnet:GCUSTOMER"))
  })
  afterEach(() => vi.unstubAllGlobals())

  it("is offered only on a phone and with a project ID", () => {
    expect(canUseFreighterApp()).toBe(false)
    vi.stubGlobal("navigator", { userAgent: IPHONE })
    expect(canUseFreighterApp()).toBe(true)
    m.config.walletConnectProjectId = ""
    expect(canUseFreighterApp()).toBe(false)
  })

  it("opens the app to connect and again to sign", async () => {
    const wallet = await loadFreighterApp()
    expect(await wallet.conectar()).toBe("GCUSTOMER")
    expect(location.href).toBe(
      "freighterwallet://wc?uri=wc%3Aabc%402%3Frelay-protocol%3Dirn%26symKey%3D1"
    )
    m.request.mockResolvedValue({ signedXDR: "SIGNED" })
    expect(await wallet.firmar("XDR", "GCUSTOMER", "Test")).toBe("SIGNED")
    expect(m.request).toHaveBeenCalledWith({
      topic: "t1",
      chainId: "stellar:testnet",
      request: { method: "stellar_signXDR", params: { xdr: "XDR" } },
    })
    expect(location.href).toBe("freighterwallet://")
  })

  it("asks to switch network when the wallet is on mainnet", async () => {
    m.approval.mockResolvedValue(session("stellar:pubnet:GCUSTOMER"))
    await expect((await loadFreighterApp()).conectar()).rejects.toThrow("Switch Freighter to Testnet")
  })

  it("treats a declined request as a cancellation, not an error", async () => {
    m.approval.mockRejectedValue({ code: 5000, message: "User rejected." })
    await expect((await loadFreighterApp()).conectar()).rejects.toBeInstanceOf(CanceladoPorCliente)
  })
})
