"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { Cobro } from "@/lib/payments/cobro"
import type { PaymentStatus } from "@/lib/payments/paymentStatus"
import { useMerchantStore } from "@/lib/store/useMerchantStore"
import { useTxStore } from "@/lib/store/useTxStore"
import { stellarApi } from "./api"

const INTERVALO_MS = 3000
const ESPERA_MS = 5 * 60_000

/**
 * Cobro en USDC sobre Stellar. El pago lo confirma el servidor leyendo la red;
 * el navegador solo pregunta.
 */
export function useStellarPay(): Cobro {
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>("idle")
  const [paymentUrl, setPaymentUrl] = useState<string | null>(null)
  const [missingAmount, setMissingAmount] = useState<number | null>(null)
  const [explorerUrl, setExplorerUrl] = useState<string | null>(null)
  const detener = useRef<(() => void) | null>(null)

  const reset = useCallback(() => {
    detener.current?.()
    detener.current = null
    setPaymentStatus("idle")
    setPaymentUrl(null)
    setMissingAmount(null)
    setExplorerUrl(null)
  }, [])

  useEffect(() => () => detener.current?.(), [])

  const generateUrl = useCallback<Cobro["generateUrl"]>(
    async (usdAmount, _token, concept) => {
      reset()
      if (!useMerchantStore.getState().walletAddress) {
        return { reference: null, paymentUrl: null, error: "merchant_not_created" }
      }
      try {
        const cobro = await stellarApi.crearCobro(usdAmount.toFixed(2), concept)
        setPaymentUrl(cobro.uri)
        return { reference: cobro.id, paymentUrl: cobro.uri, error: null }
      } catch (err) {
        console.error("No se pudo crear el cobro:", err)
        return { reference: null, paymentUrl: null, error: "config_unavailable" }
      }
    },
    [reset]
  )

  const startWatching = useCallback((id: string) => {
    detener.current?.()
    setPaymentStatus("pending")
    const limite = Date.now() + ESPERA_MS
    let activo = true
    let timer: ReturnType<typeof setTimeout>

    const consultar = async () => {
      // Un corte de red no cambia el estado: se vuelve a preguntar.
      const cobro = await stellarApi.cobro(id).catch(() => null)
      if (!activo) return

      if (cobro?.status === "PAID") {
        setMissingAmount(null)
        setExplorerUrl(cobro.payments.at(-1)?.explorerUrl ?? null)
        useMerchantStore.getState().incrementPayments(Number(cobro.received))
        useTxStore.setState({ lastFetched: 0 })
        setPaymentStatus("confirmed")
        return
      }
      const incompleto = cobro?.status === "UNDERPAID"
      if (incompleto) {
        setMissingAmount(Number(cobro.amount) - Number(cobro.received))
        // El QR pasa a pedir solo lo que falta.
        setPaymentUrl(cobro.uri)
      }
      // Con un pago a medias no se corta la espera: ya hay dinero del cliente.
      if (cobro && !incompleto && Date.now() >= limite) {
        setPaymentStatus("expired")
        return
      }
      timer = setTimeout(consultar, INTERVALO_MS)
    }

    timer = setTimeout(consultar, INTERVALO_MS)
    detener.current = () => {
      activo = false
      clearTimeout(timer)
    }
  }, [])

  return {
    paymentUrl,
    cryptoAmount: null,
    paymentStatus,
    missingAmount,
    explorerUrl,
    watchTimeoutMs: ESPERA_MS,
    generateUrl,
    startWatching,
    reset,
  }
}
