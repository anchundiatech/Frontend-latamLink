"use client"

import { useCallback, useEffect, useState } from "react"
import { usePrivy } from "@privy-io/react-auth"
import { useMerchantStore } from "@/lib/store/useMerchantStore"
import { useTxStore } from "@/lib/store/useTxStore"
import { stellarApi } from "./api"
import { useStellarSigner } from "./useStellarSigner"

/** Versión Stellar de useMerchantSync: trae el comercio desde el servicio. */
export function useStellarMerchantSync() {
  const { user } = usePrivy()
  const userId = user?.id
  // Arranca cargando: el portal no debe decidir nada antes de la respuesta.
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [found, setFound] = useState<boolean | null>(null)

  const sync = useCallback(async () => {
    if (!userId) return
    const store = useMerchantStore.getState()
    if (store.userId !== userId) {
      // Otra persona usó este navegador: no puede quedar nada suyo a la vista.
      if (store.userId) {
        store.reset()
        useTxStore.setState({ transactions: [], lastFetched: 0 })
      }
      store.setMerchant({ userId })
    }

    setLoading(true)
    setError(null)
    try {
      const me = await stellarApi.me()
      if (me.status === "READY") {
        store.setMerchant({
          name: me.name ?? "",
          walletAddress: me.address ?? "",
          paymentToken: "usdc",
          isActive: true,
        })
      }
      setFound(me.status === "READY")
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial desde el servicio
    void sync()
  }, [sync])

  return { loading, error, found, resync: sync }
}

/**
 * Versión Stellar de useCreateMerchant: crea la cuenta y la activa. La red y la
 * reserva las paga la plataforma; el comerciante no necesita tener XLM.
 */
export function useStellarCreateMerchant() {
  const { asegurarCuenta, firmarYEnviar } = useStellarSigner()

  const create = useCallback(async () => {
    const { name, setMerchant } = useMerchantStore.getState()

    // Pudo haberse activado antes, desde otro dispositivo.
    let { address } = await stellarApi.me()
    if (!address) {
      address = await asegurarCuenta()
      const intent = await stellarApi.activar(address, name)
      const resultado = await firmarYEnviar(intent, address)
      if (resultado.status !== "CONFIRMED") {
        throw new Error("Tu cuenta se está activando. Probá de nuevo en un minuto.")
      }
    }
    setMerchant({ walletAddress: address, isActive: true })
  }, [asegurarCuenta, firmarYEnviar])

  return { create }
}
