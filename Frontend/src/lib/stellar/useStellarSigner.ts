"use client"

import { useCallback, useRef } from "react"
import { usePrivy } from "@privy-io/react-auth"
import { useCreateWallet, useSignRawHash } from "@privy-io/react-auth/extended-chains"
import { stellarApi, type IntentParaFirmar, type StellarIntent } from "./api"

const CONSULTA_MS = 3000
const MAX_CONSULTAS = 20

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Dirección de la cuenta Stellar entre las cuentas vinculadas de la sesión. */
export function elegirCuentaStellar(
  cuentas: { type?: string; chainType?: string; address?: string }[]
): string | null {
  return cuentas.find((c) => c.type === "wallet" && c.chainType === "stellar")?.address ?? null
}

/**
 * Cuenta Stellar del comerciante y firma con ella. La clave la custodia Privy:
 * acá solo se le pide firmar el hash de una operación que armó el servidor.
 */
export function useStellarSigner() {
  const { user } = usePrivy()
  const { createWallet } = useCreateWallet()
  const { signRawHash } = useSignRawHash()
  // La sesión tarda en reflejar una cuenta recién creada. Sin esto, reintentar
  // una activación que falló crearía una segunda cuenta.
  const creada = useRef<string | null>(null)

  const asegurarCuenta = useCallback(async (): Promise<string> => {
    const existente = elegirCuentaStellar(user?.linkedAccounts ?? []) ?? creada.current
    if (existente) return existente
    const { wallet } = await createWallet({ chainType: "stellar" })
    creada.current = wallet.address
    return wallet.address
  }, [user, createWallet])

  /** Firma, envía y espera el resultado. Si la red tarda, vuelve en SUBMITTED. */
  const firmarYEnviar = useCallback(
    async (intent: IntentParaFirmar, address: string): Promise<StellarIntent> => {
      const { signature } = await signRawHash({
        address,
        chainType: "stellar",
        hash: intent.hashToSign,
      })

      let actual: StellarIntent = { ...intent, status: "SUBMITTED" }
      try {
        actual = await stellarApi.enviar(intent.id, signature)
      } catch (err) {
        // Si se cortó la respuesta, la operación pudo haber entrado igual:
        // decide el servidor. BUILT significa que nunca llegó a enviarse.
        const real = await stellarApi.intent(intent.id).catch(() => null)
        if (real?.status === "BUILT") throw err
        if (real) actual = real
      }

      for (let i = 0; actual.status === "SUBMITTED" && i < MAX_CONSULTAS; i++) {
        await esperar(CONSULTA_MS)
        actual = await stellarApi.intent(intent.id).catch(() => actual)
      }
      if (actual.status === "FAILED") {
        throw new Error(actual.error ?? "La red rechazó la operación. Probá de nuevo.")
      }
      return actual
    },
    [signRawHash]
  )

  return { asegurarCuenta, firmarYEnviar }
}
