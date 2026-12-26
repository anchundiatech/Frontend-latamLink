"use client"

import { useCallback } from "react"
import { useStellarWallet } from "@/lib/wallet/stellar/useStellarWallet"
import { emailPayApi, type Checkout } from "./api"

/**
 * Pays a charge with the customer's email account. Their Stellar account is
 * created on the way, so there is nothing to install or fund beforehand.
 */
export function useEmailPay(chargeId: string) {
  const { asegurarCuenta, firmarHash } = useStellarWallet()

  return useCallback(async (): Promise<Checkout> => {
    const address = await asegurarCuenta()
    const payment = await emailPayApi.start(chargeId, address)
    const signature = await firmarHash(address, payment.hashToSign)
    return emailPayApi.submit(chargeId, payment.id, signature)
  }, [asegurarCuenta, firmarHash, chargeId])
}
