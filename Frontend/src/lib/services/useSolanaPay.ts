"use client"

import { useState, useCallback, useRef, useEffect } from "react"
import { PublicKey, Connection } from "@solana/web3.js"
import { encodeURL } from "@solana/pay"
import type { Address } from "@solana/kit"
import { generateReferenceKey, watchForPayment } from "./solanaPay"
import { fetchConSesion } from "@/lib/api/fetchConSesion"
import { fetchBackendConfig } from "./useBackendConfig"
import { convertUsdToToken, getSolUsdPrice, roundDownToLamports } from "./priceFeed"
import { useMerchantStore } from "@/lib/store/useMerchantStore"
import { useTxStore } from "@/lib/store/useTxStore"
import { config } from "@/lib/config"
import { useCuentaDePago } from "@/lib/wallet/useCuentaDePago"
import type { Cobro } from "@/lib/payments/cobro"
import { PAYMENT_WATCH_TIMEOUT_MS, type PaymentStatus } from "@/lib/payments/paymentStatus"

const connection = new Connection(config.rpcEndpoint, "confirmed")

export function useSolanaPay(): Cobro {
  const { name, merchantPda } = useMerchantStore()
  const cuentaDePago = useCuentaDePago()
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>("idle")
  const [paymentUrl, setPaymentUrl] = useState<string | null>(null)
  const [cryptoAmount, setCryptoAmount] = useState<number | null>(null)
  const watcherRef = useRef<{ stop: () => void } | null>(null)
  const currentAmountRef = useRef(0)
  const currentMintRef = useRef<string | null>(null)
  // Dueño con el que se armó el QR: el registro del cobro tiene que coincidir.
  const currentRecipientRef = useRef<string | null>(null)

  const stopWatching = useCallback(() => {
    watcherRef.current?.stop()
    watcherRef.current = null
  }, [])

  useEffect(() => {
    return () => stopWatching()
  }, [stopWatching])

  const generateUrl = useCallback(
    async (usdAmount: number, token: "usdc" | "sol", concept?: string) => {
      currentAmountRef.current = usdAmount
      stopWatching()
      setPaymentStatus("idle")
      setCryptoAmount(null)

      // El cobro se arma contra el comercio on-chain: sin él no hay reparto
      // posible, así que no se genera un QR que cobraría de más y repartiría
      // de menos.
      if (!merchantPda || !cuentaDePago) {
        return {
          reference: null,
          paymentUrl: null,
          error: "merchant_not_created" as const,
        }
      }

      let backendConfig
      try {
        backendConfig = await fetchBackendConfig()
      } catch {
        return {
          reference: null,
          paymentUrl: null,
          error: "config_unavailable" as const,
        }
      }

      if (token === "usdc" && !backendConfig.paymentTokenMint) {
        return {
          reference: null,
          paymentUrl: null,
          error: "config_unavailable" as const,
        }
      }

      const ref = generateReferenceKey()

      // El comercio elige de verdad qué moneda cobra: USDC mueve el
      // stablecoin configurado en el backend, SOL mueve SOL nativo. Acá solo
      // se calcula a cuánto equivale el monto en moneda local en la moneda
      // elegida.
      let cryptoEquivalent = usdAmount
      if (token === "sol") {
        try {
          const solPrice = await getSolUsdPrice()
          cryptoEquivalent = roundDownToLamports(convertUsdToToken(usdAmount, solPrice))
        } catch {
          // Sin cotización no se bloquea el cobro: se sigue mostrando el
          // monto en moneda local nada más.
        }
      }

      // QR de transferencia directa (Solana Pay "transfer request"), armado
      // con el SDK oficial: las wallets móviles no reconocen de forma
      // confiable el patrón "transaction request" (el link a /api/pay) al
      // escanear con la cámara, así que el cliente paga directo a la wallet
      // del comercio. Esto sacrifica el reparto automático entre varios
      // destinos — solo alcanza a la wallet del comercio, no a un split de
      // varias cuentas — hasta que se arme una página de checkout con
      // wallet-adapter que sí soporte ese flujo.
      currentMintRef.current = token === "usdc" ? backendConfig.paymentTokenMint : config.solMint

      currentRecipientRef.current = cuentaDePago

      const url = encodeURL({
        recipient: cuentaDePago as Address,
        amount: cryptoEquivalent,
        splToken: token === "usdc" ? (backendConfig.paymentTokenMint as Address) : undefined,
        reference: ref.publicKey.toBase58() as Address,
        label: name || "LatamLink Pay",
        message: concept ? `${name || "LatamLink Pay"} — ${concept}` : `${name || "LatamLink Pay"} — payment`,
      }).toString()

      setPaymentUrl(url)
      setCryptoAmount(cryptoEquivalent)
      return {
        reference: ref.publicKey.toBase58(),
        paymentUrl: url,
        error: null,
      }
    },
    [merchantPda, cuentaDePago, name, stopWatching]
  )

  const startWatching = useCallback(
    (reference: string) => {
      stopWatching()
      setPaymentStatus("pending")

      watcherRef.current = watchForPayment(connection, new PublicKey(reference), (status) => {
        if (status === "confirmed") {
          // Only flag the confirmation here — the POS page owns the success
          // modal and calls reset() when the merchant dismisses it. Resetting
          // state on a timer from inside this hook unmounted the modal
          // mid-animation.
          useMerchantStore.getState().incrementPayments(currentAmountRef.current)
          useTxStore.setState({ lastFetched: 0 })

          // Como el cobro llega por transferencia directa (sin pasar por el
          // relayer), nadie más avisa que pasó: se lo contamos al backend para
          // que quede en el historial. No bloquea la UI si falla — el pago ya
          // se confirmó on-chain, esto es solo para que aparezca en la lista.
          const { merchantPda: pda } = useMerchantStore.getState()
          const owner = currentRecipientRef.current
          const mint = currentMintRef.current
          if (pda && owner && mint) {
            fetchConSesion("/api/payments/confirm", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                reference,
                merchantPda: pda,
                ownerPubkey: owner,
                mint,
              }),
            }).catch((err) => console.error("Could not save the charge to the history:", err))
          }
        }
        setPaymentStatus(status)
      })
    },
    [stopWatching]
  )

  const reset = useCallback(() => {
    stopWatching()
    setPaymentStatus("idle")
    setPaymentUrl(null)
    setCryptoAmount(null)
  }, [stopWatching])

  // A Solana QR has no server-side charge to cancel: closing it is all there is.
  const cancel = useCallback(async () => {
    reset()
    return true
  }, [reset])

  return {
    paymentUrl,
    paymentStatus,
    cryptoAmount,
    missingAmount: null,
    customerPaying: false,
    explorerUrl: null,
    split: null,
    watchTimeoutMs: PAYMENT_WATCH_TIMEOUT_MS,
    generateUrl,
    startWatching,
    cancel,
    reset,
  }
}
