import { afterEach, describe, expect, it, vi } from "vitest"

async function stellarApiUrl(value: string) {
  vi.resetModules()
  vi.stubEnv("NEXT_PUBLIC_STELLAR_API_URL", value)
  return (await import("./config")).config.stellarApiUrl
}

describe("config.stellarApiUrl", () => {
  afterEach(() => vi.unstubAllEnvs())

  it("drops trailing slashes so routes are not doubled", async () => {
    expect(await stellarApiUrl("https://api.example.com/")).toBe("https://api.example.com")
    expect(await stellarApiUrl("https://api.example.com//")).toBe("https://api.example.com")
  })

  it("keeps a clean URL as it is", async () => {
    expect(await stellarApiUrl("https://api.example.com")).toBe("https://api.example.com")
  })
})
