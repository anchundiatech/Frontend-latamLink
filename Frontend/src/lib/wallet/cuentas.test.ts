import { describe, it, expect } from "vitest"
import { elegirCuenta } from "./cuentas"

const EMBEBIDA = "EmbebidaDePrivy1111111111111111111111111111"
const EXTERNA = "ExternaDePhantom111111111111111111111111111"

describe("elegirCuenta", () => {
  it("toma la wallet que Privy crea al entrar con Google", () => {
    const cuentas = [
      { type: "google_oauth" },
      { type: "wallet", chainType: "solana", address: EMBEBIDA, walletClientType: "privy" },
    ]

    expect(elegirCuenta(cuentas, "solana")).toBe(EMBEBIDA)
  })

  it("prefiere la embebida aunque haya una wallet externa vinculada antes", () => {
    const cuentas = [
      { type: "wallet", chainType: "solana", address: EXTERNA, walletClientType: "phantom" },
      { type: "wallet", chainType: "solana", address: EMBEBIDA, walletClientType: "privy" },
    ]

    // Si tomara la primera, el comerciante cambiaría de identidad y se quedaría
    // sin su comercio.
    expect(elegirCuenta(cuentas, "solana")).toBe(EMBEBIDA)
  })

  it("ignora las wallets que no son de Solana", () => {
    const cuentas = [
      { type: "wallet", chainType: "ethereum", address: "0xabc", walletClientType: "privy" },
    ]

    expect(elegirCuenta(cuentas, "solana")).toBeNull()
  })

  it("devuelve null mientras la cuenta todavía se está creando", () => {
    expect(elegirCuenta([{ type: "google_oauth" }], "solana")).toBeNull()
    expect(elegirCuenta([], "solana")).toBeNull()
  })

  it("no confunde la cuenta de una red con la de otra", () => {
    const solana = { type: "wallet", chainType: "solana", address: EMBEBIDA, walletClientType: "privy" }
    const stellar = { type: "wallet", chainType: "stellar", address: "G1", walletClientType: "privy" }

    expect(elegirCuenta([solana], "stellar")).toBeNull()
    expect(elegirCuenta([stellar], "solana")).toBeNull()
    // El orden de creación no importa.
    expect(elegirCuenta([stellar, solana], "solana")).toBe(EMBEBIDA)
    expect(elegirCuenta([solana, stellar], "stellar")).toBe("G1")
  })
})
