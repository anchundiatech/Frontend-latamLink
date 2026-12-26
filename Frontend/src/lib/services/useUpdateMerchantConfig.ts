"use client"

import { useCallback } from "react"
import { useMerchantStore } from "@/lib/store/useMerchantStore"
import { fetchConSesion } from "@/lib/api/fetchConSesion"
import { fetchBackendConfig, toMinimalUnits } from "./useBackendConfig"

/**
 * Guarda cambios de reparto del comercio.
 *
 * Lo aplica el backend firmando con la wallet de la plataforma, que es el owner
 * on-chain. El comerciante no firma ni necesita SOL.
 */
export function useUpdateMerchantConfig() {
  const store = useMerchantStore()

  const update = useCallback(async (): Promise<{ signature: string }> => {
    if (!store.merchantPda) {
      throw new Error("The business does not exist on-chain yet")
    }

    const active = store.destinations.filter((d) => d.percentage > 0 && d.address.trim())
    if (active.length === 0) {
      throw new Error("Set at least one destination with its percentage")
    }

    const config = await fetchBackendConfig()

    const res = await fetchConSesion(`/api/merchants/${store.merchantPda}/config`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        destinations: active.map((d) => d.address.trim()),
        percentages: active.map((d) => d.percentage),
        minPaymentAmount: toMinimalUnits(store.minPaymentAmount || 0, config.tokenDecimals),
      }),
    })

    const payload = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new Error(payload.error ?? "Could not save the configuration")
    }

    return payload as { signature: string }
  }, [store])

  return { update }
}
