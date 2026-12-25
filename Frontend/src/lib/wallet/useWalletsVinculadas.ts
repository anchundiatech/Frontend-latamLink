"use client"

import { useCallback } from "react"
import { useLinkAccount } from "@privy-io/react-auth"
import { cuentasDeRed, esEmbebida } from "./cuentas"
import { useSession } from "./useSession"

export interface WalletVinculada {
  address: string
  /** true si la creó Privy con el login; false si el comerciante la vinculó. */
  esDeLaCuenta: boolean
  cliente: string
}

/**
 * Wallets de Solana asociadas al comerciante, y la acción para sumar una propia.
 *
 * Vincular una wallet es **opcional**: el comercio funciona con la cuenta que
 * Privy crea al entrar con Google. Sirve para cobrar directo a una billetera
 * que el comerciante ya usa, sin tener que copiar direcciones a mano.
 *
 * Lo que se vincula se usa solo para **recibir**: el comerciante nunca firma
 * nada, ni siquiera con su propia wallet.
 */
export function useWalletsVinculadas() {
  const { cuentas, ready } = useSession()
  const { linkWallet } = useLinkAccount()

  const wallets: WalletVinculada[] = cuentasDeRed(cuentas, "solana").map((c) => ({
    address: c.address!,
    esDeLaCuenta: esEmbebida(c),
    cliente: c.walletClientType ?? "desconocido",
  }))

  const vincular = useCallback(() => {
    linkWallet({ walletChainType: "solana-only" })
  }, [linkWallet])

  return { wallets, vincular, listo: ready }
}
