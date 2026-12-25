"use client"

import { useCallback, useRef } from "react"
import { useCreateWallet, useSignRawHash } from "@privy-io/react-auth/extended-chains"
import { elegirCuenta } from "../cuentas"
import { useSession } from "../useSession"

/**
 * Wallet Stellar del comerciante. La clave la custodia Privy, que en Stellar no
 * firma transacciones: firma un hash y devuelve solo la firma.
 */
export function useStellarWallet() {
  const { cuentas } = useSession()
  const { createWallet } = useCreateWallet()
  const { signRawHash } = useSignRawHash()
  // La sesión tarda en reflejar una cuenta recién creada. Sin esto, reintentar
  // una activación que falló crearía una segunda cuenta.
  const creada = useRef<string | null>(null)

  /** Devuelve la dirección; crea la wallet si todavía no existe. */
  const asegurarCuenta = useCallback(async (): Promise<string> => {
    const existente = elegirCuenta(cuentas, "stellar") ?? creada.current
    if (existente) return existente
    const { wallet } = await createWallet({ chainType: "stellar" })
    creada.current = wallet.address
    return wallet.address
  }, [cuentas, createWallet])

  const firmarHash = useCallback(
    async (address: string, hash: `0x${string}`): Promise<`0x${string}`> => {
      const { signature } = await signRawHash({ address, chainType: "stellar", hash })
      return signature
    },
    [signRawHash]
  )

  return { asegurarCuenta, firmarHash }
}
