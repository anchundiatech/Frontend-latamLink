"use client"

import { useCallback, useEffect, useRef } from "react"
import { useUser } from "@privy-io/react-auth"
import { useCreateWallet, useSignRawHash } from "@privy-io/react-auth/extended-chains"
import { cuentasDeRed, elegirCuenta, type CuentaVinculada } from "../cuentas"
import { useSession } from "../useSession"

const ESPERA_MS = 100
const MAX_ESPERAS = 100

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Wallet Stellar del comerciante. La clave la custodia Privy, que en Stellar no
 * firma transacciones: firma un hash y devuelve solo la firma.
 */
export function useStellarWallet() {
  const { cuentas } = useSession()
  const { refreshUser } = useUser()
  const { createWallet } = useCreateWallet()
  const { signRawHash } = useSignRawHash()

  // `signRawHash` busca la wallet en la sesión del render en que se creó. Quien
  // crea la cuenta y firma en el mismo paso tiene la función de antes de que la
  // cuenta existiera, y Privy responde "Wallet not found".
  const actual = useRef({ cuentas, signRawHash })
  useEffect(() => {
    actual.current = { cuentas, signRawHash }
  }, [cuentas, signRawHash])

  // La sesión tarda en reflejar una cuenta recién creada. Sin esto, reintentar
  // una activación que falló crearía una segunda cuenta.
  const conocida = useRef<string | null>(null)
  const enCurso = useRef<Promise<string> | null>(null)

  /** Cuenta que ya existe según Privy, no según la sesión guardada. */
  const buscarEnPrivy = useCallback(async (): Promise<string | null> => {
    const user = await refreshUser()
    if (!user) throw new Error("Privy did not return the session")
    return elegirCuenta(user.linkedAccounts as CuentaVinculada[], "stellar")
  }, [refreshUser])

  const crear = useCallback(async (): Promise<string> => {
    try {
      const existente = await buscarEnPrivy()
      if (existente) return existente
      try {
        return (await createWallet({ chainType: "stellar" })).wallet.address
      } catch (err) {
        // Pudo crearse y fallar después, al actualizar la sesión.
        const creada = await buscarEnPrivy()
        if (creada) return creada
        throw err
      }
    } catch (err) {
      console.error("Could not create the Stellar wallet", err)
      throw new Error("We couldn't set up your payment account. Please try again.")
    }
  }, [buscarEnPrivy, createWallet])

  /** Devuelve la dirección; crea la wallet si todavía no existe. */
  const asegurarCuenta = useCallback(async (): Promise<string> => {
    const existente = elegirCuenta(actual.current.cuentas, "stellar") ?? conocida.current
    if (existente) return existente
    enCurso.current ??= crear().finally(() => {
      enCurso.current = null
    })
    conocida.current = await enCurso.current
    return conocida.current
  }, [crear])

  const firmarHash = useCallback(
    async (address: string, hash: `0x${string}`): Promise<`0x${string}`> => {
      const enSesion = () =>
        cuentasDeRed(actual.current.cuentas, "stellar").some((c) => c.address === address)
      for (let i = 0; !enSesion() && i < MAX_ESPERAS; i++) await esperar(ESPERA_MS)
      if (!enSesion()) {
        throw new Error("Your payment account is not in this session. Please sign in again.")
      }
      try {
        const { signature } = await actual.current.signRawHash({
          address,
          chainType: "stellar",
          hash,
        })
        return signature
      } catch (err) {
        console.error("Could not sign with the Stellar wallet", err)
        throw new Error("The signature was canceled or not completed. Nothing was sent. Please try again.")
      }
    },
    []
  )

  return { asegurarCuenta, firmarHash }
}
