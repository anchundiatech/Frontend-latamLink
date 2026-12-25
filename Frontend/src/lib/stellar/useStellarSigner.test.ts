import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { IntentParaFirmar } from "./api"
import { elegirCuentaStellar, useStellarSigner } from "./useStellarSigner"

const mocks = vi.hoisted(() => ({
  linkedAccounts: [] as { type: string; chainType: string; address: string }[],
  createWallet: vi.fn(),
  signRawHash: vi.fn(),
  enviar: vi.fn(),
  intent: vi.fn(),
}))
vi.mock("@privy-io/react-auth", () => ({
  usePrivy: () => ({ user: { linkedAccounts: mocks.linkedAccounts } }),
}))
vi.mock("@privy-io/react-auth/extended-chains", () => ({
  useCreateWallet: () => ({ createWallet: mocks.createWallet }),
  useSignRawHash: () => ({ signRawHash: mocks.signRawHash }),
}))
vi.mock("./api", () => ({ stellarApi: { enviar: mocks.enviar, intent: mocks.intent } }))

const intent: IntentParaFirmar = {
  id: "i1",
  status: "BUILT",
  hashToSign: "0xabc",
  explorerUrl: null,
  destination: null,
  amount: null,
  fee: null,
  error: null,
  createdAt: "",
  expiresAt: "",
}

describe("useStellarSigner", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.useRealTimers()
    mocks.linkedAccounts = []
    mocks.signRawHash.mockResolvedValue({ signature: "0xf1" })
    mocks.createWallet.mockResolvedValue({ wallet: { address: "GNUEVA" } })
  })

  it("no confunde la cuenta de otra red con la de Stellar", () => {
    const solana = { type: "wallet", chainType: "solana", address: "So1" }
    expect(elegirCuentaStellar([solana])).toBeNull()
    expect(
      elegirCuentaStellar([solana, { type: "wallet", chainType: "stellar", address: "G1" }])
    ).toBe("G1")
  })

  it("al reintentar no crea una segunda cuenta", async () => {
    const { result } = renderHook(() => useStellarSigner())
    expect(await result.current.asegurarCuenta()).toBe("GNUEVA")
    expect(await result.current.asegurarCuenta()).toBe("GNUEVA")
    expect(mocks.createWallet).toHaveBeenCalledTimes(1)
  })

  it("si se corta la respuesta del envío, averigua cómo terminó", async () => {
    mocks.enviar.mockRejectedValue(new Error("corte"))
    mocks.intent.mockResolvedValue({ ...intent, status: "CONFIRMED" })
    const { result } = renderHook(() => useStellarSigner())
    expect((await result.current.firmarYEnviar(intent, "G1")).status).toBe("CONFIRMED")
  })

  it("si el servidor rechazó la firma, muestra ese error", async () => {
    mocks.enviar.mockRejectedValue(new Error("La firma no corresponde a tu cuenta"))
    mocks.intent.mockResolvedValue({ ...intent, status: "BUILT" })
    const { result } = renderHook(() => useStellarSigner())
    await expect(result.current.firmarYEnviar(intent, "G1")).rejects.toThrow("La firma no corresponde")
  })

  it("espera a que la red confirme y no da por hecho un envío incierto", async () => {
    vi.useFakeTimers()
    mocks.enviar.mockResolvedValue({ ...intent, status: "SUBMITTED" })
    mocks.intent.mockResolvedValue({ ...intent, status: "SUBMITTED" })
    const { result } = renderHook(() => useStellarSigner())
    const envio = result.current.firmarYEnviar(intent, "G1")
    await act(() => vi.advanceTimersByTimeAsync(61_000))
    expect((await envio).status).toBe("SUBMITTED")
    expect(mocks.enviar).toHaveBeenCalledTimes(1)
  })
})
