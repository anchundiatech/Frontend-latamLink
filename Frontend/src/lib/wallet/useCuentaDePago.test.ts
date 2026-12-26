import { renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { useMerchantStore } from "@/lib/store/useMerchantStore"
import type { CuentaVinculada } from "./cuentas"
import { useCuentaDePago } from "./useCuentaDePago"

const mocks = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_PRIVY_APP_ID = "app-test"
  return { cuentas: [] as CuentaVinculada[] }
})
vi.mock("./useSession", () => ({ useSession: () => ({ cuentas: mocks.cuentas }) }))
vi.mock("@privy-io/react-auth/solana", () => ({ useWallets: () => ({ wallets: [] }) }))

describe("useCuentaDePago", () => {
  beforeEach(() => {
    mocks.cuentas = []
    useMerchantStore.setState({ walletAddress: "" })
  })

  it("la dirección de la sesión manda sobre la guardada en el navegador", () => {
    useMerchantStore.setState({ walletAddress: "Vieja" })
    mocks.cuentas = [
      { type: "wallet", chainType: "stellar", address: "G1", walletClientType: "privy" },
      { type: "wallet", chainType: "solana", address: "Actual", walletClientType: "privy" },
    ]
    expect(renderHook(() => useCuentaDePago()).result.current).toBe("Actual")
  })

  it("usa la guardada solo si la sesión no la trae, y null si no hay ninguna", () => {
    expect(renderHook(() => useCuentaDePago()).result.current).toBeNull()
    useMerchantStore.setState({ walletAddress: "Vieja" })
    expect(renderHook(() => useCuentaDePago()).result.current).toBe("Vieja")
  })
})
