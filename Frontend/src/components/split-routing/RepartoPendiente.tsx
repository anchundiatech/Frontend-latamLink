"use client"

import { useCallback, useEffect, useState } from "react"
import { ExternalLink, GitBranch, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { montoLegible } from "@/components/settings/RetiroStellar"
import {
  stellarApi,
  type IntentParaFirmar,
  type RepartoPendiente as Pendiente,
  type Repartos,
} from "@/lib/stellar/api"
import { useStellarSigner } from "@/lib/stellar/useStellarSigner"
import { useMerchantStore } from "@/lib/store/useMerchantStore"
import { formatDate, shortenAddress } from "@/lib/utils"

const secundario =
  "px-4 py-2.5 text-xs font-heading text-on-surface-variant hover:text-on-surface disabled:opacity-50"
const primario =
  "flex-1 flex items-center justify-center gap-2 bg-electric-teal hover:bg-electric-teal/90 disabled:opacity-50 disabled:cursor-not-allowed text-on-secondary font-heading font-medium px-4 py-2.5 rounded-default transition-all text-sm"

const ventas = (n: number) => `${n} ${n === 1 ? "sale" : "sales"}`

/**
 * Lo cobrado que falta enviar a los demás. Igual que un retiro: el servidor arma
 * la operación, se muestra el detalle exacto y recién después se firma.
 */
export function RepartoPendiente() {
  const walletAddress = useMerchantStore((s) => s.walletAddress)
  const { firmarYEnviar } = useStellarSigner()
  const [repartos, setRepartos] = useState<Repartos | null>(null)
  const [revision, setRevision] = useState<(IntentParaFirmar & Pendiente) | null>(null)
  const [descartando, setDescartando] = useState(false)
  const [ocupado, setOcupado] = useState(false)

  const actualizar = useCallback(async () => {
    const r = await stellarApi.repartos().catch(() => null)
    if (r) setRepartos(r)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial desde el servicio
    void actualizar()
  }, [actualizar])

  const ejecutar = async (accion: () => Promise<void>) => {
    setOcupado(true)
    try {
      await accion()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setOcupado(false)
    }
  }

  const revisar = () => ejecutar(async () => setRevision(await stellarApi.crearReparto()))

  const confirmar = () =>
    ejecutar(async () => {
      try {
        const resultado = await firmarYEnviar(revision!, walletAddress)
        if (resultado.status === "CONFIRMED") toast.success("Everyone received their share")
        else toast.info("The network is taking longer than usual. We'll keep checking this split.")
      } finally {
        // Una operación se firma una sola vez: para reintentar se arma otra.
        setRevision(null)
        await actualizar()
      }
    })

  const descartar = () =>
    ejecutar(async () => {
      setRepartos(await stellarApi.descartarPendiente())
      setDescartando(false)
      toast.success("That money stays in your account")
    })

  if (!repartos) return null
  const { pending, history, inProgress, mode } = repartos
  const hayPendiente = pending.charges > 0
  if (!hayPendiente && !inProgress && history.length === 0 && mode === "AUTOMATIC") return null

  const detalle = revision ?? pending

  return (
    <section className="glass rounded-lg p-4 space-y-3" aria-label="Waiting to be split">
      <div>
        <h2 className="text-sm font-heading text-on-surface">Waiting to be split</h2>
        <p className="text-xs text-on-surface-variant mt-1">
          {hayPendiente || revision
            ? `${montoLegible(detalle.total)} USDC from ${ventas(detalle.charges)}. You can't withdraw it until you split it.`
            : "Nothing pending. New sales will show up here once they are paid."}
        </p>
        {inProgress && (
          <p role="status" className="text-xs text-warning mt-1">
            Your last split is still being confirmed by the network.
          </p>
        )}
      </div>

      {(hayPendiente || revision) && (
        <>
          <dl className="text-xs space-y-2">
            {detalle.recipients.map((r) => (
              <div key={r.address} className="flex items-center justify-between gap-2">
                <dt className="text-on-surface-variant truncate">
                  {r.label} <span className="font-mono">{shortenAddress(r.address)}</span>
                </dt>
                <dd className="text-on-surface font-heading">{montoLegible(r.amount)} USDC</dd>
              </div>
            ))}
            <div className="flex items-center justify-between gap-2">
              <dt className="text-on-surface-variant">LatamLink fee</dt>
              <dd className="text-on-surface font-heading">{montoLegible(detalle.fee)} USDC</dd>
            </div>
          </dl>

          {descartando ? (
            <div role="alert" className="space-y-2">
              <p className="text-xs text-warning">
                Keep this money? These sales won&apos;t be split later, and your recipients won&apos;t
                receive their share from here.
              </p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setDescartando(false)} disabled={ocupado} className={secundario}>
                  Back
                </button>
                <button type="button" onClick={descartar} disabled={ocupado} className={primario}>
                  {ocupado && <Loader2 className="w-4 h-4 animate-spin" />}
                  Yes, keep it
                </button>
              </div>
            </div>
          ) : revision ? (
            <div className="flex gap-2">
              <button type="button" onClick={() => setRevision(null)} disabled={ocupado} className={secundario}>
                Back
              </button>
              <button type="button" onClick={confirmar} disabled={ocupado} className={primario}>
                {ocupado ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitBranch className="w-4 h-4" />}
                {ocupado ? "Sending..." : "Confirm and send"}
              </button>
            </div>
          ) : (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDescartando(true)}
                disabled={ocupado || inProgress}
                className={secundario}
              >
                Don&apos;t split
              </button>
              <button type="button" onClick={revisar} disabled={ocupado || inProgress} className={primario}>
                {ocupado ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitBranch className="w-4 h-4" />}
                Review split
              </button>
            </div>
          )}
        </>
      )}

      {history.length > 0 && (
        <ul className="space-y-2 pt-3 border-t border-white/5" aria-label="Split history">
          {history.map((h) => (
            <li key={h.id} className="flex items-center justify-between gap-2 text-xs">
              <span className="text-on-surface">{montoLegible(h.amount ?? "0")} USDC</span>
              <span className="text-on-surface-variant">{formatDate(new Date(h.createdAt))}</span>
              {h.status === "CONFIRMED" && h.explorerUrl ? (
                <a
                  href={h.explorerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-success"
                >
                  Sent <ExternalLink className="w-3 h-3" aria-hidden />
                </a>
              ) : (
                <span className={h.status === "FAILED" ? "text-error" : "text-warning"}>
                  {h.status === "FAILED" ? "Failed" : "Processing"}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
