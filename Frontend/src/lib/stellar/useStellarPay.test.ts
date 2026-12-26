import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useMerchantStore } from "@/lib/store/useMerchantStore"
import { useStellarPay } from "./useStellarPay"

const api = vi.hoisted(() => ({ crearCobro: vi.fn(), cobro: vi.fn() }))
vi.mock("./api", () => ({ stellarApi: api }))

const cobro = (extra: object) => ({
  id: "c1",
  status: "PENDING",
  amount: "2.0000000",
  received: "0.0000000",
  uri: "web+stellar:pay?amount=2",
  payments: [],
  ...extra,
})

async function cobrando() {
  api.crearCobro.mockResolvedValue(cobro({}))
  const { result } = renderHook(() => useStellarPay())
  await act(async () => {
    const r = await result.current.generateUrl(2, "usdc", "Café")
    result.current.startWatching(r.reference!)
  })
  return result
}
const avanzar = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

describe("useStellarPay", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.useFakeTimers()
    useMerchantStore.setState({ walletAddress: "G1" })
  })
  afterEach(() => vi.useRealTimers())

  it("no genera un QR si la cuenta no está activada", async () => {
    useMerchantStore.setState({ walletAddress: "" })
    const { result } = renderHook(() => useStellarPay())
    expect((await result.current.generateUrl(2, "usdc")).error).toBe("merchant_not_created")
    expect(api.crearCobro).not.toHaveBeenCalled()
  })

  it("con un pago incompleto pide el resto y no vence", async () => {
    const result = await cobrando()
    expect(api.crearCobro).toHaveBeenCalledWith("2.00", "Café")
    expect(result.current.linkUrl).toBe(`${window.location.origin}/pay/c1`)
    api.cobro.mockResolvedValue(
      cobro({ status: "UNDERPAID", received: "0.5000000", uri: "web+stellar:pay?amount=1.5" })
    )
    await avanzar(6 * 60_000)
    expect(result.current.paymentStatus).toBe("pending")
    expect(result.current.missingAmount).toBe(1.5)
    expect(result.current.paymentUrl).toBe("web+stellar:pay?amount=1.5")

    api.cobro.mockResolvedValue(
      cobro({ status: "PAID", received: "2.0000000", payments: [{ explorerUrl: "https://x/tx" }] })
    )
    await avanzar(3000)
    expect(result.current.paymentStatus).toBe("confirmed")
    expect(result.current.missingAmount).toBeNull()
    expect(result.current.explorerUrl).toBe("https://x/tx")
  })

  it("con reparto, el QR lleva a la página de cobro", async () => {
    api.crearCobro.mockResolvedValue(
      cobro({ uri: null, splits: [{ label: "Negocio", amount: "1.9900000" }], fee: "0.0100000" })
    )
    const { result } = renderHook(() => useStellarPay())
    await act(async () => void (await result.current.generateUrl(2, "usdc")))
    expect(result.current.paymentUrl).toBe(`${window.location.origin}/pay/c1`)
    expect(result.current.split).toEqual([
      { label: "Negocio", amount: 1.99 },
      { label: "LatamLink fee", amount: 0.01 },
    ])
  })

  it("un corte de red no marca el cobro como fallido ni vencido", async () => {
    const result = await cobrando()
    api.cobro.mockRejectedValue(new Error("sin red"))
    await avanzar(6 * 60_000)
    expect(result.current.paymentStatus).toBe("pending")
  })

  it("vence si nadie pagó y deja de consultar", async () => {
    const result = await cobrando()
    api.cobro.mockResolvedValue(cobro({}))
    await avanzar(5 * 60_000 + 3000)
    expect(result.current.paymentStatus).toBe("expired")
    const consultas = api.cobro.mock.calls.length
    await avanzar(30_000)
    expect(api.cobro).toHaveBeenCalledTimes(consultas)
  })

  it("cancelar descarta una respuesta que llega tarde", async () => {
    const result = await cobrando()
    let responder!: (c: object) => void
    api.cobro.mockReturnValue(new Promise((r) => (responder = r)))
    await avanzar(3000)
    act(() => result.current.reset())
    await act(async () => responder(cobro({ status: "PAID", received: "2" })))
    expect(result.current.paymentStatus).toBe("idle")
  })
})
