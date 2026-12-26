"use client"

import { useCallback, useState } from "react"
import { Transaction } from "@solana/web3.js"
import { fetchConSesion } from "@/lib/api/fetchConSesion"
import { fetchBackendConfig, toMinimalUnits } from "./useBackendConfig"
import { useCuentaDePago } from "@/lib/wallet/useCuentaDePago"
import { useSolanaWallet } from "@/lib/wallet/solana/useSolanaWallet"
import { useMerchantStore } from "@/lib/store/useMerchantStore"

type Estado = "idle" | "firmando" | "enviando"

/**
 * Retira dinero de la cuenta de pago del comerciante.
 *
 * Los cobros caen en la cuenta que Privy le creó al entrar con Google, y esa
 * cuenta no tiene SOL: sin alguien que pague la red, el comerciante no podría
 * mover su propio dinero. La red la paga la plataforma; la firma la pone él,
 * porque es su plata y la autorización tiene que ser suya.
 */
export function useRetiro() {
  const cuentaDePago = useCuentaDePago()
  const wallet = useSolanaWallet()
  const merchantPda = useMerchantStore((s) => s.merchantPda)
  const [estado, setEstado] = useState<Estado>("idle")

  const retirar = useCallback(
    async (params: { destino: string; monto: number }): Promise<{ signature: string }> => {
      if (!cuentaDePago) throw new Error("We're still preparing your payment account")
      if (!wallet) throw new Error("We couldn't access your account to sign the withdrawal")
      if (!merchantPda) throw new Error("You haven't created a business yet")
      if (params.monto <= 0) throw new Error("Enter an amount greater than zero")

      const config = await fetchBackendConfig()
      if (!config.paymentTokenMint) throw new Error("The payment service is not configured")

      const build = await fetchConSesion("/api/payouts/build", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ownerPubkey: cuentaDePago,
          merchantPda,
          mint: config.paymentTokenMint,
          destination: params.destino.trim(),
          amount: toMinimalUnits(params.monto, config.tokenDecimals),
          decimals: config.tokenDecimals,
        }),
      })
      const armada = await build.json().catch(() => ({}))
      if (!build.ok) throw new Error(armada.error ?? "Could not prepare the withdrawal")

      setEstado("firmando")
      let firmada: Transaction
      try {
        const tx = Transaction.from(Buffer.from(armada.transaction as string, "base64"))
        firmada = await wallet.signTransaction(tx)
      } finally {
        setEstado("idle")
      }

      setEstado("enviando")
      try {
        const res = await fetchConSesion("/api/payouts/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            transaction: firmada
              .serialize({ requireAllSignatures: false, verifySignatures: false })
              .toString("base64"),
          }),
        })
        const enviado = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(enviado.error ?? "Could not send the withdrawal")
        return enviado as { signature: string }
      } finally {
        setEstado("idle")
      }
    },
    [cuentaDePago, wallet, merchantPda]
  )

  return { retirar, estado }
}
