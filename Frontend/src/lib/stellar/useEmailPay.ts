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
    const next = async () => {
      const payment = await emailPayApi.start(chargeId, address)
      const signature = await firmarHash(address, payment.hashToSign)
      const checkout = await emailPayApi.submit(chargeId, payment.id, signature)
      return { step: payment.step, checkout }
    }
    const first = await next()
    // The first purchase takes two signatures: one opens the account, one pays.
    return first.step === "SETUP" ? (await next()).checkout : first.checkout
  }, [asegurarCuenta, firmarHash, chargeId])
}
