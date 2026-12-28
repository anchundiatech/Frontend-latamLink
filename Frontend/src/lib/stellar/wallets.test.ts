import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { CanceladoPorCliente, cargarWallets } from "./wallets"

const m = vi.hoisted(() => ({ isConnected: vi.fn(), canUseApp: vi.fn(), loadApp: vi.fn() }))
vi.mock("@stellar/freighter-api", () => ({ isConnected: m.isConnected }))
vi.mock("@albedo-link/intent", () => ({ default: {} }))
vi.mock("./freighterApp", () => ({ canUseFreighterApp: m.canUseApp, loadFreighterApp: m.loadApp }))

const ids = async () => (await cargarWallets()).map((w) => w.id)

describe("cargarWallets", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(console, "error").mockImplementation(() => {})
    m.isConnected.mockResolvedValue({ isConnected: false })
    m.canUseApp.mockReturnValue(false)
  })
  afterEach(() => vi.unstubAllGlobals())

  it("offers only Albedo when nothing is installed", async () => {
    expect(await ids()).toEqual(["albedo"])
  })

  it("finds every installed extension and lists it before Albedo", async () => {
    m.isConnected.mockResolvedValue({ isConnected: true })
    vi.stubGlobal("rabet", {})
    vi.stubGlobal("hanaWallet", { stellar: {} })
    expect(await ids()).toEqual(["freighter", "rabet", "hana", "albedo"])
  })

  it("offers the Freighter app on a phone", async () => {
    m.canUseApp.mockReturnValue(true)
    m.loadApp.mockResolvedValue({ id: "freighter-app" })
    expect(await ids()).toEqual(["freighter-app", "albedo"])
  })

  it("keeps the other wallets when one fails to load", async () => {
    m.isConnected.mockRejectedValue(new Error("broken"))
    vi.stubGlobal("rabet", {})
    expect(await ids()).toEqual(["rabet", "albedo"])
  })

  it("signs with Rabet and Hana on testnet", async () => {
    const sign = vi.fn().mockResolvedValue({ xdr: "RABET" })
    const signTransaction = vi.fn().mockResolvedValue("HANA")
    vi.stubGlobal("rabet", { sign })
    vi.stubGlobal("hanaWallet", { stellar: { signTransaction } })
    const [rabet, hana] = await cargarWallets()
    const testnet = "Test SDF Network ; September 2015"
    expect(await rabet!.firmar("XDR", "G1", testnet)).toBe("RABET")
    expect(sign).toHaveBeenCalledWith("XDR", "testnet")
    expect(await hana!.firmar("XDR", "G1", testnet)).toBe("HANA")
    expect(signTransaction).toHaveBeenCalledWith({ xdr: "XDR", accountToSign: "G1", networkPassphrase: testnet })
  })

  it("treats a declined request as a cancellation", async () => {
    vi.stubGlobal("rabet", { connect: vi.fn().mockRejectedValue(new Error("User rejected")) })
    const [rabet] = await cargarWallets()
    await expect(rabet!.conectar()).rejects.toBeInstanceOf(CanceladoPorCliente)
  })
})
