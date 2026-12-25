import { renderHook } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { useFetchConSesion } from "./useFetchConSesion"

const privy = vi.hoisted(() => ({ getIdentityToken: vi.fn(), refreshUser: vi.fn() }))
vi.mock("@privy-io/react-auth", () => ({
  getIdentityToken: privy.getIdentityToken,
  useUser: () => ({ refreshUser: privy.refreshUser }),
}))

const red = vi.fn()
const tokenDe = (n: number) => (red.mock.calls[n][1].headers as Headers).get("privy-id-token")

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal("fetch", red)
  privy.getIdentityToken.mockResolvedValueOnce("viejo").mockResolvedValue("nuevo")
})
afterEach(() => vi.unstubAllGlobals())

it("manda el token y no renueva si todo va bien", async () => {
  red.mockResolvedValue(new Response("{}"))
  const { result } = renderHook(() => useFetchConSesion())
  await result.current("/api/x")
  expect(tokenDe(0)).toBe("viejo")
  expect(privy.refreshUser).not.toHaveBeenCalled()
})

it("si la cuenta es muy nueva, renueva la sesión y reintenta una sola vez", async () => {
  red.mockImplementation(async () => new Response("{}", { status: 403 }))
  const { result } = renderHook(() => useFetchConSesion())
  expect((await result.current("/api/x")).status).toBe(403)
  expect(red).toHaveBeenCalledTimes(2)
  expect(tokenDe(1)).toBe("nuevo")
})
