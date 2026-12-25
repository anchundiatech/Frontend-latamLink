"use client"

import { useCallback } from "react"
import { useStellarWallet } from "@/lib/wallet/stellar/useStellarWallet"
import { stellarApi, type IntentParaFirmar, type StellarIntent } from "./api"

const CONSULTA_MS = 3000
const MAX_CONSULTAS = 20

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Firma y envía las operaciones que arma el servicio de Stellar. La wallet la
 * aporta useStellarWallet; acá solo está el ida y vuelta con el servicio.
 */
export function useStellarSigner() {
  const { asegurarCuenta, firmarHash } = useStellarWallet()

  /** Firma, envía y espera el resultado. Si la red tarda, vuelve en SUBMITTED. */
  const firmarYEnviar = useCallback(
    async (intent: IntentParaFirmar, address: string): Promise<StellarIntent> => {
      const signature = await firmarHash(address, intent.hashToSign)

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
        throw new Error(actual.error ?? "The network rejected the operation. Please try again.")
      }
      return actual
    },
    [firmarHash]
  )

  return { asegurarCuenta, firmarYEnviar }
}
