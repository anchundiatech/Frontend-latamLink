"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { ArrowUpRight, ExternalLink, Loader2 } from "lucide-react"
import { formatDate, shortenAddress } from "@/lib/utils"
import { useMerchantStore } from "@/lib/store/useMerchantStore"
import { stellarApi, type IntentParaFirmar, type StellarIntent } from "@/lib/stellar/api"
import { useStellarSigner } from "@/lib/stellar/useStellarSigner"

const campo =
  "w-full bg-surface-container-low border border-white/10 rounded-default px-3 py-2 text-xs text-on-surface placeholder-on-surface-variant/50 focus:outline-none focus:border-electric-teal/50 disabled:opacity-60"

const estados: Record<StellarIntent["status"], { label: string; color: string }> = {
  BUILT: { label: "Not sent", color: "text-on-surface-variant" },
  SUBMITTED: { label: "Processing", color: "text-warning" },
  CONFIRMED: { label: "Sent", color: "text-success" },
  FAILED: { label: "Failed", color: "text-error" },
}

/** 12.5000000 → 12.50, sin perder decimales que sí importan. */
export function montoLegible(texto: string): string {
  const [entero, decimales = ""] = texto.split(".")
  return `${entero}.${decimales.replace(/0+$/, "").padEnd(2, "0")}`
}

/**
 * Retiro en dos pasos: el servidor arma la operación y se muestra exactamente
 * cuánto llega y cuánto se cobra; recién después se firma.
 */
export function RetiroStellar() {
  const walletAddress = useMerchantStore((s) => s.walletAddress)
  const { firmarYEnviar } = useStellarSigner()
  const [destino, setDestino] = useState("")
  const [monto, setMonto] = useState("")
  const [memo, setMemo] = useState("")
  const [revision, setRevision] = useState<IntentParaFirmar | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [saldo, setSaldo] = useState<string | null>(null)
  const [retiros, setRetiros] = useState<StellarIntent[]>([])

  const actualizar = useCallback(async () => {
    const [me, lista] = await Promise.all([
      stellarApi.me().catch(() => null),
      stellarApi.retiros().catch(() => null),
    ])
    if (me) setSaldo(me.available)
    if (lista) setRetiros(lista)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial desde el servicio
    void actualizar()
  }, [actualizar])

  const revisar = async (e: React.FormEvent) => {
    e.preventDefault()
    setOcupado(true)
    try {
      setRevision(
        await stellarApi.crearRetiro(destino.trim(), monto.trim().replace(",", "."), memo.trim())
      )
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setOcupado(false)
    }
  }

  const confirmar = async () => {
    if (!revision) return
    setOcupado(true)
    try {
      const resultado = await firmarYEnviar(revision, walletAddress)
      if (resultado.status === "CONFIRMED") toast.success("Withdrawal sent")
      else toast.info("The network is taking longer than usual. Check the status below before retrying.")
      setMonto("")
      setMemo("")
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      // Una operación se firma una sola vez: para reintentar se arma otra.
      setRevision(null)
      setOcupado(false)
      void actualizar()
    }
  }

  return (
    <div className="glass rounded-lg p-4 space-y-4">
      <div>
        <h3 className="text-sm font-heading text-on-surface mb-1">Withdraw money</h3>
        <p className="text-xs text-on-surface-variant">
          Send what you earned to another Stellar account. LatamLink covers the network fee.
        </p>
        {saldo !== null && (
          <p className="text-xs text-on-surface mt-2">Available: {montoLegible(saldo)} USDC</p>
        )}
      </div>

      {revision ? (
        <div className="space-y-3">
          <dl className="glass rounded-lg p-3 text-xs space-y-2">
            {[
              ["To", shortenAddress(revision.destination ?? "", 6)],
              ["They receive", `${montoLegible(revision.amount ?? "0")} USDC`],
              ["LatamLink fee", `${montoLegible(revision.fee ?? "0")} USDC`],
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between">
                <dt className="text-on-surface-variant">{k}</dt>
                <dd className="text-on-surface font-heading">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setRevision(null)}
              disabled={ocupado}
              className="px-4 py-2.5 text-sm font-heading text-on-surface-variant hover:text-on-surface disabled:opacity-50"
            >
              Back
            </button>
            <button
              type="button"
              onClick={confirmar}
              disabled={ocupado}
              className="flex-1 flex items-center justify-center gap-2 bg-electric-teal hover:bg-electric-teal/90 disabled:opacity-50 disabled:cursor-not-allowed text-on-secondary font-heading font-medium px-4 py-2.5 rounded-default transition-all text-sm"
            >
              {ocupado ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowUpRight className="w-4 h-4" />}
              {ocupado ? "Sending..." : "Confirm withdrawal"}
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={revisar} className="space-y-2">
          <input
            value={destino}
            onChange={(e) => setDestino(e.target.value)}
            placeholder="Destination account (G...)"
            aria-label="Destination account"
            required
            disabled={ocupado}
            className={`${campo} font-mono`}
          />
          <input
            value={monto}
            onChange={(e) => setMonto(e.target.value)}
            placeholder="Amount in USDC"
            aria-label="Amount in USDC"
            inputMode="decimal"
            required
            disabled={ocupado}
            className={campo}
          />
          <input
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            placeholder="Memo (exchanges usually require it)"
            aria-label="Memo"
            disabled={ocupado}
            className={campo}
          />
          <button
            type="submit"
            disabled={ocupado}
            className="w-full flex items-center justify-center gap-2 bg-electric-teal hover:bg-electric-teal/90 disabled:opacity-50 disabled:cursor-not-allowed text-on-secondary font-heading font-medium px-4 py-2.5 rounded-default transition-all text-sm"
          >
            {ocupado && <Loader2 className="w-4 h-4 animate-spin" />}
            Review withdrawal
          </button>
        </form>
      )}

      {retiros.length > 0 && (
        <ul className="space-y-2 pt-3 border-t border-white/5" aria-label="Withdrawal history">
          {retiros.slice(0, 5).map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 text-xs">
              <span className="text-on-surface">{montoLegible(r.amount ?? "0")} USDC</span>
              <span className="text-on-surface-variant">{formatDate(new Date(r.createdAt))}</span>
              <span className={estados[r.status].color}>{estados[r.status].label}</span>
              {r.explorerUrl && r.status === "CONFIRMED" ? (
                <a
                  href={r.explorerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="View receipt"
                  className="text-electric-purple"
                >
                  <ExternalLink className="w-3 h-3" />
                </a>
              ) : (
                <span className="w-3" />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
