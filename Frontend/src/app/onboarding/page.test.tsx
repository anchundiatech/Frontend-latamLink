import { render } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import OnboardingPage from "./page"

const mocks = vi.hoisted(() => ({
  router: { replace: vi.fn() },
  sesion: { ready: false, authenticated: false },
}))
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router }))
vi.mock("@/lib/wallet/useSession", () => ({ useSession: () => mocks.sesion }))
vi.mock("@/components/onboarding/OnboardingWizard", () => ({ OnboardingWizard: () => null }))

describe("OnboardingPage", () => {
  beforeEach(() => mocks.router.replace.mockReset())

  it("no expulsa al login mientras la sesión está cargando", () => {
    mocks.sesion = { ready: false, authenticated: false }
    render(<OnboardingPage />)
    expect(mocks.router.replace).not.toHaveBeenCalled()
  })

  it("manda al login cuando ya se sabe que no hay sesión", () => {
    mocks.sesion = { ready: true, authenticated: false }
    render(<OnboardingPage />)
    expect(mocks.router.replace).toHaveBeenCalledWith("/login")
  })
})
