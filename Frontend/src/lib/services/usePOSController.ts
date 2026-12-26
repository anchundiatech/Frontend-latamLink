/* eslint-disable react-hooks/set-state-in-effect -- countdown timer synced to step/paymentStatus, not derivable at render */
"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { useCuentaDePago } from "@/lib/wallet/useCuentaDePago"
import { useMerchantStore } from "@/lib/store/useMerchantStore"
import { useSolanaPay } from "@/lib/services/useSolanaPay"
import { useStellarPay } from "@/lib/stellar/useStellarPay"
import { esStellar } from "@/lib/config"
import type { Cobro } from "@/lib/payments/cobro"
import { useOnlineStatus } from "@/lib/hooks/useOnlineStatus"

const useCobro = esStellar ? useStellarPay : useSolanaPay

export type POSStep = "input" | "qr"

/**
 * Orquestador único del POS: monto, token, flujo de pago, timer y estado de
 * wallet/terminal. Device-agnostic a propósito — AdaptivePOSLayout y sus
 * variantes solo deciden cómo se presenta este mismo estado, nunca lo
 * duplican.
 */
export function usePOSController() {
  const [amount, setAmount] = useState("")
  const [concept, setConcept] = useState("")
  const [token, setToken] = useState<"usdc" | "sol">("usdc")
  const [step, setStep] = useState<POSStep>("input")
  const [converting, setConverting] = useState(false)
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)

  const { walletAddress, setWalletAddress, name, isActive, minPaymentAmount } = useMerchantStore()
  const cuentaDePago = useCuentaDePago()
  const cobro: Cobro = useCobro()
  const {
    paymentUrl,
    cryptoAmount,
    paymentStatus,
    missingAmount,
    explorerUrl,
    split,
    watchTimeoutMs,
    generateUrl,
    startWatching,
    reset,
  } = cobro
  const online = useOnlineStatus()

  const noWallet = !cuentaDePago
  const recipientAddress = cuentaDePago ?? ""

  const handleGenerateQR = useCallback(async () => {
    if (!amount || parseFloat(amount) <= 0) return

    // Sin conexión no hay forma de verificar un pago en la red: no tiene
    // sentido generar un QR que el POS no podría confirmar igual.
    if (!online) {
      toast.error("No internet connection. Reconnect to create the charge.")
      return
    }

    if (cuentaDePago && cuentaDePago !== walletAddress) {
      setWalletAddress(cuentaDePago)
    }
    setConverting(true)
    const result = await generateUrl(parseFloat(amount), token, concept.trim())
    setConverting(false)

    if (result.error === "merchant_not_created") {
      toast.error(
        esStellar
          ? "Your account is not active yet."
          : "Set up your business split first: the charge runs against the contract."
      )
      return
    }
    if (result.error === "config_unavailable") {
      toast.error("We couldn't reach the payment service. Please try again.")
      return
    }
    if (!result.paymentUrl || !result.reference) return

    setStep("qr")
    startWatching(result.reference)
  }, [amount, concept, token, online, cuentaDePago, walletAddress, setWalletAddress, generateUrl, startWatching])

  const handleSuccessDone = useCallback(() => {
    setStep("input")
    setAmount("")
    setConcept("")
    reset()
  }, [reset])

  const handleCancel = useCallback(() => {
    reset()
    setStep("input")
  }, [reset])

  // This countdown mirrors the payment watcher's timeout window so the
  // merchant can see it (watchTimeoutMs comes from the watcher itself). A partial
  // payment stops it: there is already customer money to complete.
  useEffect(() => {
    if (step !== "qr" || paymentStatus !== "pending" || missingAmount !== null) {
      setSecondsLeft(null)
      return
    }
    setSecondsLeft(watchTimeoutMs / 1000)
    const interval = setInterval(() => {
      setSecondsLeft((s) => (s !== null && s > 0 ? s - 1 : 0))
    }, 1000)
    return () => clearInterval(interval)
  }, [step, paymentStatus, missingAmount, watchTimeoutMs])

  return {
    // amount
    amount,
    setAmount,
    concept,
    setConcept,
    minPaymentAmount,
    // token
    token,
    setToken,
    // flow
    step,
    converting,
    secondsLeft,
    paymentUrl,
    linkUrl: cobro.linkUrl ?? paymentUrl,
    cryptoAmount,
    paymentStatus,
    missingAmount,
    explorerUrl,
    split,
    recipientAddress,
    handleGenerateQR,
    handleSuccessDone,
    handleCancel,
    online,
    // terminal / wallet
    terminalName: name,
    terminalActive: isActive,
    noWallet,
  }
}

export type POSController = ReturnType<typeof usePOSController>
