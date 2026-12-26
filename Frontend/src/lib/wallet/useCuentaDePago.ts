"use client"

import { useWallets } from "@privy-io/react-auth/solana"
import { useMerchantStore } from "@/lib/store/useMerchantStore"
import { config, esStellar } from "@/lib/config"
import { elegirCuenta } from "./cuentas"
import { useSession } from "./useSession"

/**
 * Cuenta de pago del comerciante, tomada de la sesión.
 *
 * El comerciante entra con Google y Privy le crea la cuenta de pago sola, como
 * parte del alta: nunca conecta ni elige una wallet. Por eso la dirección se
 * lee de la sesión autenticada y no de un conector externo — pedirle "conectá
 * tu wallet" sería exponerle una parte del producto que justamente le estamos
 * evitando.
 *
 * Devuelve `null` mientras la sesión todavía se está montando o la cuenta se
 * está creando; eso no es un error del comerciante, solo hay que esperar.
 */
function useCuentaSolana(): string | null {
  const { cuentas } = useSession()
  const { wallets } = useWallets()
  const guardada = useMerchantStore((s) => s.walletAddress)

  // En Privy v3 la wallet de Solana (incluida la embebida) aparece acá, no
  // en user.linkedAccounts — ese solo la refleja bastante después de creada
  // y a veces nunca, dejando al comercio esperando para siempre en el
  // onboarding aunque la wallet ya exista. Mismo criterio que useSolanaWallet.
  const solanaWallets = wallets as unknown as { address: string; standardWallet?: { name?: string } }[]
  const embebidaDelHookDeWallets = solanaWallets.find((w) =>
    w.standardWallet?.name?.toLowerCase().includes("privy")
  )

  const deLaSesion = elegirCuenta(cuentas, "solana")

  return embebidaDelHookDeWallets?.address ?? deLaSesion ?? (guardada || null)
}

/** En Stellar la cuenta existe recién cuando se activa, y la informa el servicio. */
function useStoredAccount(): string | null {
  return useMerchantStore((s) => s.walletAddress) || null
}

// Without an App ID there is no Privy provider and its Solana hooks throw.
export const useCuentaDePago = esStellar || !config.privyAppId ? useStoredAccount : useCuentaSolana
