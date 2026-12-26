/* eslint-disable react-hooks/set-state-in-effect -- saldo leído de la red al montar */
"use client"

import { useEffect, useState } from "react"
import { Connection, PublicKey } from "@solana/web3.js"
import { getAssociatedTokenAddress } from "@solana/spl-token"
import { config, esStellar } from "@/lib/config"
import { stellarApi } from "@/lib/stellar/api"
import { useMerchantStore } from "@/lib/store/useMerchantStore"
import { useBackendConfig } from "./useBackendConfig"

const connection = new Connection(config.rpcEndpoint, "confirmed")

function useSaldoSolana() {
  const { walletAddress, paymentToken } = useMerchantStore()
  const { config: backendConfig } = useBackendConfig()
  const [balance, setBalance] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    // El mint de USDC en uso es el que configuró el backend (en devnet es uno
    // propio, no el de lib/config.ts) — sin esto se consultaba el balance de
    // un token que la wallet del comercio nunca tuvo.
    if (!walletAddress || (paymentToken === "usdc" && !backendConfig?.paymentTokenMint)) {
      setBalance(null)
      return
    }

    setLoading(true)

    const fetchBalance = async () => {
      try {
        const pubkey = new PublicKey(walletAddress)
        if (paymentToken === "sol") {
          const lamports = await connection.getBalance(pubkey)
          setBalance(lamports / 1_000_000_000)
        } else {
          const mint = new PublicKey(backendConfig!.paymentTokenMint!)
          const ata = await getAssociatedTokenAddress(mint, pubkey)
          const accountInfo = await connection.getTokenAccountBalance(ata)
          setBalance(accountInfo.value.uiAmount)
        }
      } catch {
        setBalance(null)
      } finally {
        setLoading(false)
      }
    }

    fetchBalance()
  }, [walletAddress, paymentToken, backendConfig])

  return { balance, loading }
}

function useSaldoStellar() {
  const walletAddress = useMerchantStore((s) => s.walletAddress)
  const [balance, setBalance] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!walletAddress) return
    let activo = true
    setLoading(true)
    stellarApi
      .me()
      .then((me) => activo && setBalance(me.available === null ? null : Number(me.available)))
      .catch(() => activo && setBalance(null))
      .finally(() => activo && setLoading(false))
    return () => {
      activo = false
    }
  }, [walletAddress])

  return { balance, loading }
}

/** Saldo disponible del comercio, en la moneda en la que cobra. */
export const useSaldo = esStellar ? useSaldoStellar : useSaldoSolana
