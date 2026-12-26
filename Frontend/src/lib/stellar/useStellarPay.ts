"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { Cobro } from "@/lib/payments/cobro"
import type { PaymentStatus } from "@/lib/payments/paymentStatus"
import { useMerchantStore } from "@/lib/store/useMerchantStore"
import { useTxStore } from "@/lib/store/useTxStore"
import { stellarApi, type StellarCharge } from "./api"

const INTERVALO_MS = 3000

/**
 * The QR is always a web link: any phone camera can open it, while a SEP-7 link
 * only works inside the few wallets that support it.
 */
const paymentPageUrl = (id: string) => `${window.location.origin}/pay/${id}`

/** Incluye la comisión: lo que ve el comerciante tiene que sumar el total. */
function detalleDelReparto({ splits, fee }: StellarCharge): Cobro["split"] {
  if (!splits) return null
  const detalle = splits.map((s) => ({ label: s.label, amount: Number(s.amount) }))
  return Number(fee) > 0 ? [...detalle, { label: "LatamLink fee", amount: Number(fee) }] : detalle
}

/**
 * Cobro en USDC sobre Stellar. El pago lo confirma el servidor leyendo la red;
 * el navegador solo pregunta.
 */
export function useStellarPay(): Cobro {
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>("idle")
  const [paymentUrl, setPaymentUrl] = useState<string | null>(null)
  const [missingAmount, setMissingAmount] = useState<number | null>(null)
  const [explorerUrl, setExplorerUrl] = useState<string | null>(null)
  const [split, setSplit] = useState<Cobro["split"]>(null)
  const [customerPaying, setCustomerPaying] = useState(false)
  const [timeToPay, setTimeToPay] = useState(0)
  const chargeId = useRef<string | null>(null)
  const detener = useRef<(() => void) | null>(null)

  const reset = useCallback(() => {
    detener.current?.()
    detener.current = null
    setPaymentStatus("idle")
    setPaymentUrl(null)
    setMissingAmount(null)
    setExplorerUrl(null)
    setSplit(null)
    setCustomerPaying(false)
    chargeId.current = null
  }, [])

  const markPaid = useCallback((charge: StellarCharge) => {
    detener.current?.()
    detener.current = null
    setMissingAmount(null)
    setCustomerPaying(false)
    setExplorerUrl(charge.payments.at(-1)?.explorerUrl ?? null)
    useMerchantStore.getState().incrementPayments(Number(charge.received))
    useTxStore.setState({ lastFetched: 0 })
    setPaymentStatus("confirmed")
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
        const paymentUrl = paymentPageUrl(cobro.id)
        setPaymentUrl(paymentUrl)
        setSplit(detalleDelReparto(cobro))
        setTimeToPay(cobro.expiresInMs ?? 0)
        chargeId.current = cobro.id
        return { reference: cobro.id, paymentUrl, error: null }
      } catch (err) {
        console.error("Could not create the charge:", err)
        return { reference: null, paymentUrl: null, error: "config_unavailable" }
      }
    },
    [reset]
  )

  const startWatching = useCallback((id: string) => {
    detener.current?.()
    setPaymentStatus("pending")
    let activo = true
    let timer: ReturnType<typeof setTimeout>

    const consultar = async () => {
      // Un corte de red no cambia el estado: se vuelve a preguntar.
      const cobro = await stellarApi.cobro(id).catch(() => null)
      if (!activo) return

      if (cobro?.status === "PAID") {
        markPaid(cobro)
        return
      }
      if (cobro) {
        setCustomerPaying(cobro.state === "PROCESSING")
        if (cobro.status === "UNDERPAID") {
          setMissingAmount(Number(cobro.amount) - Number(cobro.received))
        }
        // The server decides: with a payment on its way, the charge has not expired.
        if (cobro.state === "EXPIRED" || cobro.state === "CANCELED") {
          setPaymentStatus("expired")
          return
        }
      }
      timer = setTimeout(consultar, INTERVALO_MS)
    }

    timer = setTimeout(consultar, INTERVALO_MS)
    detener.current = () => {
      activo = false
      clearTimeout(timer)
    }
  }, [markPaid])

  const cancel = useCallback(async () => {
    if (chargeId.current) {
      const charge = await stellarApi.cancelarCobro(chargeId.current)
      if (charge.state === "PAID") {
        markPaid(charge)
        return false
      }
    }
    reset()
    return true
  }, [markPaid, reset])

  return {
    paymentUrl,
    cryptoAmount: null,
    paymentStatus,
    missingAmount,
    customerPaying,
    explorerUrl,
    split,
    watchTimeoutMs: timeToPay,
    generateUrl,
    startWatching,
    cancel,
    reset,
  }
}
