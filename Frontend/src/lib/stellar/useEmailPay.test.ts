import { renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { useEmailPay } from "./useEmailPay"

const api = vi.hoisted(() => ({ start: vi.fn(), submit: vi.fn() }))
const wallet = vi.hoisted(() => ({ asegurarCuenta: vi.fn(), firmarHash: vi.fn() }))
vi.mock("./api", () => ({ emailPayApi: api }))
vi.mock("@/lib/wallet/stellar/useStellarWallet", () => ({ useStellarWallet: () => wallet }))

const pay = () => renderHook(() => useEmailPay("c1")).result.current()

describe("useEmailPay", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    wallet.asegurarCuenta.mockResolvedValue("G1")
    wallet.firmarHash.mockImplementation(async (_address, hash) => `signed-${hash}`)
  })

  it("a customer with an account signs once", async () => {
    api.start.mockResolvedValue({ id: "p1", hashToSign: "0x1", step: "PAY" })
    api.submit.mockResolvedValue({ status: "PAID" })
    expect(await pay()).toEqual({ status: "PAID" })
    expect(api.submit.mock.calls).toEqual([["c1", "p1", "signed-0x1"]])
  })

  it("the first purchase opens the account and then pays", async () => {
    api.start
      .mockResolvedValueOnce({ id: "p1", hashToSign: "0x1", step: "SETUP" })
      .mockResolvedValueOnce({ id: "p2", hashToSign: "0x2", step: "PAY" })
    api.submit
      .mockResolvedValueOnce({ status: "PENDING" })
      .mockResolvedValueOnce({ status: "PAID" })
    expect(await pay()).toEqual({ status: "PAID" })
    expect(api.submit.mock.calls).toEqual([
      ["c1", "p1", "signed-0x1"],
      ["c1", "p2", "signed-0x2"],
    ])
    expect(wallet.asegurarCuenta).toHaveBeenCalledTimes(1)
  })

  it("does not ask for the payment if the account could not be opened", async () => {
    api.start.mockResolvedValue({ id: "p1", hashToSign: "0x1", step: "SETUP" })
    api.submit.mockRejectedValue(new Error("rejected"))
    await expect(pay()).rejects.toThrow("rejected")
    expect(api.start).toHaveBeenCalledTimes(1)
  })
})
