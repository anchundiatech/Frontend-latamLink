import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { useStellarWallet } from "./useStellarWallet"

type Cuenta = { type: string; chainType: string; address: string; walletClientType: string }
const cuenta = (address: string): Cuenta => ({
  type: "wallet",
  chainType: "stellar",
  address,
  walletClientType: "privy",
})

const m = vi.hoisted(() => ({
  sesion: { linkedAccounts: [] as unknown[] },
  createWallet: vi.fn(),
  refreshUser: vi.fn(),
  firmar: vi.fn(),
}))
vi.mock("@privy-io/react-auth", () => ({
  usePrivy: () => ({ user: m.sesion }),
  useUser: () => ({ refreshUser: m.refreshUser }),
  useLogin: vi.fn(),
  getAccessToken: vi.fn(),
}))
vi.mock("@privy-io/react-auth/extended-chains", () => ({
  useCreateWallet: () => ({ createWallet: m.createWallet }),
  // Como el SDK real: cada render firma con las cuentas de la sesión de ese render.
  useSignRawHash: () => {
    const { linkedAccounts } = m.sesion
    return {
      signRawHash: async (input: { address: string }) => {
        if (!linkedAccounts.some((c) => (c as Cuenta).address === input.address)) {
          throw new Error("Wallet not found")
        }
        return m.firmar(input)
      },
    }
  },
}))

describe("useStellarWallet", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.useRealTimers()
    vi.spyOn(console, "error").mockImplementation(() => {})
    m.sesion = { linkedAccounts: [] }
    m.refreshUser.mockImplementation(async () => m.sesion)
    m.createWallet.mockResolvedValue({ wallet: { address: "GNUEVA" } })
    m.firmar.mockResolvedValue({ signature: "0xf1" })
  })

  it("firma con una wallet recién creada aunque la función venga de un render anterior", async () => {
    const { result, rerender } = renderHook(() => useStellarWallet())
    const { asegurarCuenta, firmarHash } = result.current
    const address = await asegurarCuenta()

    const firma = firmarHash(address, "0xabc")
    m.sesion = { linkedAccounts: [cuenta("GNUEVA")] }
    rerender()

    await expect(firma).resolves.toBe("0xf1")
  })

  it("si la wallet se creó pero falló la respuesta, usa esa y no crea otra", async () => {
    m.createWallet.mockImplementation(async () => {
      m.sesion = { linkedAccounts: [cuenta("GMEDIAS")] }
      throw new Error("corte")
    })
    const { result } = renderHook(() => useStellarWallet())
    expect(await result.current.asegurarCuenta()).toBe("GMEDIAS")
    expect(await result.current.asegurarCuenta()).toBe("GMEDIAS")
    expect(m.createWallet).toHaveBeenCalledTimes(1)
  })

  it("no crea otra si la cuenta ya existe en Privy y la sesión no lo sabía", async () => {
    m.refreshUser.mockResolvedValue({ linkedAccounts: [cuenta("GOTRODISPOSITIVO")] })
    const { result } = renderHook(() => useStellarWallet())
    expect(await result.current.asegurarCuenta()).toBe("GOTRODISPOSITIVO")
    expect(m.createWallet).not.toHaveBeenCalled()
  })

  it("si no puede comprobar qué cuentas hay, no crea ninguna", async () => {
    m.refreshUser.mockRejectedValue(new Error("sin red"))
    const { result } = renderHook(() => useStellarWallet())
    await expect(result.current.asegurarCuenta()).rejects.toThrow("Please try again")
    expect(m.createWallet).not.toHaveBeenCalled()
  })

  it("dos pedidos a la vez crean una sola wallet", async () => {
    const { result } = renderHook(() => useStellarWallet())
    const { asegurarCuenta } = result.current
    expect(await Promise.all([asegurarCuenta(), asegurarCuenta()])).toEqual(["GNUEVA", "GNUEVA"])
    expect(m.createWallet).toHaveBeenCalledTimes(1)
  })

  it("si la firma se cancela, avisa que no se envió nada", async () => {
    m.sesion = { linkedAccounts: [cuenta("G1")] }
    m.firmar.mockRejectedValue(new Error("MFA canceled"))
    const { result } = renderHook(() => useStellarWallet())
    await expect(result.current.firmarHash("G1", "0xabc")).rejects.toThrow("Nothing was sent")
  })

  it("si la cuenta nunca aparece en la sesión, no espera para siempre", async () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useStellarWallet())
    const firma = expect(result.current.firmarHash("GAJENA", "0xabc")).rejects.toThrow("not in this session")
    await act(() => vi.advanceTimersByTimeAsync(11_000))
    await firma
    expect(m.firmar).not.toHaveBeenCalled()
  })
})
