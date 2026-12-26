"use client"

import { useCallback, useEffect } from "react"
import { useMerchantStore } from "@/lib/store/useMerchantStore"
import { useTxStore, type PaymentTx } from "@/lib/store/useTxStore"
import { stellarApi, type StellarCharge } from "./api"

const UN_DIA_MS = 86_400_000
const MAX_A_RELEER = 5

export function aTransaccion(cobro: StellarCharge, terminal: string): PaymentTx {
  const pago = cobro.payments.at(-1)
  return {
    id: cobro.id,
    amount: Number(cobro.received),
    token: "USDC",
    status: cobro.status === "PAID" ? "confirmed" : "pending",
    date: new Date(cobro.paidAt ?? cobro.createdAt),
    terminal,
    payer: pago?.payer ?? "",
    signature: pago ? `${pago.txHash.slice(0, 4)}...${pago.txHash.slice(-4)}` : "",
    explorerUrl: pago?.explorerUrl,
  }
}

async function leer(terminal: string): Promise<PaymentTx[]> {
  const cobros = await stellarApi.cobros()

  // Un cliente puede pagar después de que el POS dejó de esperar. Se releen los
  // últimos pendientes para que ese pago aparezca igual.
  const releidos = new Map<string, StellarCharge>()
  await Promise.all(
    cobros
      .filter((c) => c.status !== "PAID" && Date.now() - Date.parse(c.createdAt) < UN_DIA_MS)
      .slice(0, MAX_A_RELEER)
      .map(async (c) => {
        const actual = await stellarApi.cobro(c.id).catch(() => null)
        if (actual) releidos.set(c.id, actual)
      })
  )

  // Un QR que nadie pagó no es una venta: no va al historial.
  return cobros
    .map((c) => releidos.get(c.id) ?? c)
    .filter((c) => c.payments.length > 0)
    .map((c) => aTransaccion(c, terminal))
}

/** Versión Stellar de useTransactions. */
export function useStellarTransactions() {
  const { walletAddress, terminalId } = useMerchantStore()
  const transactions = useTxStore((s) => s.transactions)
  const loading = useTxStore((s) => s.loading)
  const cargar = useTxStore((s) => s.cargar)

  useEffect(() => {
    if (walletAddress) void cargar(() => leer(terminalId))
  }, [walletAddress, terminalId, cargar])

  const refresh = useCallback(() => {
    useTxStore.setState({ lastFetched: 0 })
    if (walletAddress) void cargar(() => leer(terminalId))
  }, [walletAddress, terminalId, cargar])

  return { transactions, loading, refresh }
}
