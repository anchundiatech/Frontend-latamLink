"use client"

import { useCallback, useEffect, useState } from "react"
import { useMerchantStore } from "@/lib/store/useMerchantStore"
import { useCuentaDePago } from "@/lib/wallet/useCuentaDePago"
import { useFetchConSesion } from "./useFetchConSesion"
import { esStellar } from "@/lib/config"
import { useStellarMerchantSync } from "@/lib/stellar/useStellarMerchant"

interface ApiDestination {
  id: string
  destinationPubkey: string
  percentage: number
  positionIndex: number
  description: string | null
}

interface ApiTerminal {
  id: string
  posTerminalId: string
}

interface ApiMerchant {
  id: string
  merchantIdOnchain: string
  pdaAddress: string
  pdaPaymentVault: string
  pdaGasVault: string
  name: string
  feeBps: number
  posFeeBps: number
  minPaymentAmount: string
  isActive: boolean
  totalVolume: string
  destinations?: ApiDestination[]
  terminals?: ApiTerminal[]
}

interface ApiOwner {
  id: string
  merchants: ApiMerchant[]
}

const TOKEN_DECIMALS = 6

/**
 * Carga el comercio desde PostgreSQL y llena el estado local.
 *
 * Antes la configuración vivía solo en el navegador, así que un comerciante que
 * limpiaba el navegador o entraba desde el teléfono se encontraba sin su
 * comercio. Ahora el navegador es una copia: la fuente de verdad es la base.
 */
function useSolanaMerchantSync() {
  const walletAddress = useCuentaDePago()
  const fetchConSesion = useFetchConSesion()
  const setMerchant = useMerchantStore((s) => s.setMerchant)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [found, setFound] = useState<boolean | null>(null)

  const sync = useCallback(async () => {
    if (!walletAddress) return
    setLoading(true)
    setError(null)

    try {
      const res = await fetchConSesion(`/api/merchants?owner=${walletAddress}`)

      if (res.status === 404) {
        // Todavía no dio de alta su comercio: no es un error.
        setFound(false)
        return
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error ?? "Could not load the business")
      }

      const owner = (await res.json()) as ApiOwner
      const merchant = owner.merchants?.[0]
      if (!merchant) {
        setFound(false)
        return
      }

      const destinations = (merchant.destinations ?? [])
        .slice()
        .sort((a, b) => a.positionIndex - b.positionIndex)
        .map((d) => ({
          id: d.id,
          address: d.destinationPubkey,
          label: d.description ?? `Destination ${d.positionIndex + 1}`,
          percentage: d.percentage,
        }))

      const terminal = merchant.terminals?.[0]

      setMerchant({
        name: merchant.name,
        merchantId: Number(merchant.merchantIdOnchain),
        merchantPda: merchant.pdaAddress,
        vaultPda: merchant.pdaPaymentVault,
        gasVaultPda: merchant.pdaGasVault,
        merchantDbId: merchant.id,
        terminalDbId: terminal?.id ?? null,
        terminalId: terminal?.posTerminalId ?? "",
        feeBps: merchant.feeBps,
        posFeeBps: merchant.posFeeBps,
        // On-chain los montos son enteros en unidades mínimas; la interfaz
        // trabaja con la cifra que escribe una persona.
        minPaymentAmount: Number(merchant.minPaymentAmount) / 10 ** TOKEN_DECIMALS,
        isActive: merchant.isActive,
        totalVolume: Number(merchant.totalVolume) / 10 ** TOKEN_DECIMALS,
        walletAddress,
        ...(destinations.length > 0 ? { destinations } : {}),
      })
      setFound(true)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [walletAddress, setMerchant, fetchConSesion])

  useEffect(() => {
    void sync()
  }, [sync])

  return { loading, error, found, resync: sync }
}

export const useMerchantSync = esStellar ? useStellarMerchantSync : useSolanaMerchantSync
