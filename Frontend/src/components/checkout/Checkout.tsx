"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Check, CircleSlash, ExternalLink, GitBranch, Loader2, ShieldCheck, Wallet } from "lucide-react"
import { Logo } from "@/components/Logo"
import { useLanguage } from "@/lib/i18n/LanguageProvider"
import { checkoutApi, type Checkout as DatosCobro, type PagoArmado } from "@/lib/stellar/api"
import { CanceladoPorCliente, cargarWallets, type WalletCliente } from "@/lib/stellar/wallets"
import { shortenAddress } from "@/lib/utils"
import { payButton, walletButton } from "./styles"
import { TimeLeft } from "./TimeLeft"

const FREIGHTER_URL = "https://www.freighter.app/"
const PROCESSING_POLL_MS = 3000
/** Slower while nobody is paying: only to notice a cancellation or another payer. */
const PENDING_POLL_MS = 6000
/** Se rearma con margen: el cliente todavía tiene que leer y firmar. */
const MARGEN_MS = 90_000

interface Conexion {
  wallet: WalletCliente
  address: string
  pago: PagoArmado
}

/**
 * The page every QR opens. The customer signs once; the server checks that the
 * signed transaction is exactly the expected payment and sends it.
 */
export function Checkout({ id }: { id: string }) {
  const { t: textos } = useLanguage()
  const t = textos.checkout
  const [cobro, setCobro] = useState<DatosCobro | null>(null)
  const [wallets, setWallets] = useState<WalletCliente[] | null>(null)
  const [conexion, setConexion] = useState<Conexion | null>(null)
  const [paso, setPaso] = useState<"libre" | "wallet" | "enviando">("libre")
  const [error, setError] = useState<string | null>(null)
  // The customer has no LatamLink account: they pay from their own wallet. The
  // ones they have installed come first; Albedo needs no install.
  const [showOthers, setShowOthers] = useState(false)
  const installed = (wallets ?? []).filter((w) => w.id !== "albedo")
  const albedo = wallets?.find((w) => w.id === "albedo")
  const noneInstalled = wallets !== null && installed.length === 0
  // Albedo no avisa si el cliente cierra su ventana. "Cancelar" cambia el turno
  // y una respuesta de un turno anterior se descarta.
  const turno = useRef(0)

  const enCurso = cobro?.status === "PROCESSING"

  useEffect(() => {
    let activo = true
    checkoutApi
      .ver(id)
      .then((c) => activo && setCobro(c))
      .catch((e: Error) => activo && setError(e.message))
    cargarWallets()
      .then((w) => activo && setWallets(w))
      .catch(() => activo && setWallets([]))
    return () => {
      activo = false
    }
  }, [id])

  // Until the charge is over, the merchant can cancel it or someone else can pay.
  const open = enCurso || cobro?.status === "PENDING"
  useEffect(() => {
    if (!open) return
    const timer = setInterval(() => {
      checkoutApi
        .ver(id)
        .then((c) => {
          setCobro(c)
          if (enCurso && c.status === "PENDING") setError(t.notConfirmed)
        })
        .catch(() => {})
    }, enCurso ? PROCESSING_POLL_MS : PENDING_POLL_MS)
    return () => clearInterval(timer)
  }, [open, enCurso, id, t.notConfirmed])

  // Lo armado vence a los minutos; se renueva mientras el cliente no firma.
  useEffect(() => {
    if (!conexion || paso !== "libre") return
    const espera = Date.parse(conexion.pago.expiresAt) - Date.now() - MARGEN_MS
    const timer = setTimeout(() => {
      checkoutApi
        .armar(id, conexion.address)
        .then((pago) => setConexion((c) => c && { ...c, pago }))
        .catch(() => setConexion(null))
    }, Math.max(espera, 1000))
    return () => clearTimeout(timer)
  }, [conexion, paso, id])

  const cancelar = useCallback(() => {
    turno.current++
    setPaso("libre")
  }, [])

  const conectar = async (wallet: WalletCliente) => {
    const mio = ++turno.current
    setError(null)
    setPaso("wallet")
    try {
      const address = await wallet.conectar()
      const pago = await checkoutApi.armar(id, address)
      if (mio === turno.current) setConexion({ wallet, address, pago })
    } catch (e) {
      if (mio === turno.current && !(e instanceof CanceladoPorCliente)) setError((e as Error).message)
    } finally {
      if (mio === turno.current) setPaso("libre")
    }
  }

  const pagar = async () => {
    if (!conexion) return
    const { wallet, address, pago } = conexion
    const mio = ++turno.current
    setError(null)
    setPaso("wallet")
    try {
      const firmado = await wallet.firmar(pago.xdr, address, pago.networkPassphrase)
      if (mio !== turno.current) return
      setPaso("enviando")
      setCobro(await checkoutApi.enviar(id, firmado))
    } catch (e) {
      if (mio !== turno.current) return
      if (!(e instanceof CanceladoPorCliente)) {
        setError((e as Error).message)
        // Pudo cortarse solo la respuesta: el estado real lo tiene el servidor.
        const real = await checkoutApi.ver(id).catch(() => null)
        if (real) {
          setCobro(real)
          if (real.status !== "PENDING") setError(null)
        }
        // La cuenta pudo cambiar (saldo, secuencia): se vuelve a conectar.
        setConexion(null)
      }
    } finally {
      if (mio === turno.current) setPaso("libre")
    }
  }

  return (
    <main className="min-h-dvh bg-surface-container flex flex-col items-center justify-center p-4 gap-6">
      <Logo size={44} />
      <div className="glass-strong receipt-edge rounded-t-xl p-6 sm:p-8 w-full max-w-sm text-center space-y-6">
        {!cobro ? (
          error ? (
            <p role="alert" className="text-sm text-on-surface">{error}</p>
          ) : (
            <Loader2 className="w-6 h-6 animate-spin text-electric-purple mx-auto" aria-label={t.loading} />
          )
        ) : (
          <>
            <div>
              <p className="text-sm text-on-surface-variant">{t.payTo}</p>
              <h1 className="text-lg font-heading text-on-surface">{cobro.merchant}</h1>
              <p className="text-5xl font-medium text-on-surface mt-4">
                {Number(cobro.amount).toFixed(2)}{" "}
                <span className="text-base text-on-surface-variant">USDC</span>
              </p>
              {cobro.concept && <p className="text-sm text-on-surface-variant mt-1">{cobro.concept}</p>}
            </div>

            {cobro.status === "PAID" ? (
              <div className="space-y-4">
                <div className="w-16 h-16 rounded-full bg-success/20 flex items-center justify-center mx-auto">
                  <Check className="w-8 h-8 text-success" />
                </div>
                <p className="text-base font-heading text-on-surface">{t.paid}</p>
                {cobro.explorerUrl && (
                  <a
                    href={cobro.explorerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-electric-purple"
                  >
                    <ExternalLink className="w-3 h-3" />
                    {t.receipt}
                  </a>
                )}
              </div>
            ) : cobro.status === "CANCELED" || cobro.status === "EXPIRED" ? (
              <div className="space-y-2">
                <CircleSlash className="w-10 h-10 text-on-surface-variant mx-auto" />
                <p className="text-base font-heading text-on-surface">
                  {cobro.status === "CANCELED" ? t.canceled : t.expired}
                </p>
                <p className="text-xs text-on-surface-variant">{t.askForNew}</p>
              </div>
            ) : enCurso || paso === "enviando" ? (
              <div className="space-y-3" role="status">
                <Loader2 className="w-6 h-6 animate-spin text-electric-purple mx-auto" />
                <p className="text-sm text-on-surface-variant">{t.sending}</p>
              </div>
            ) : (
              <div className="space-y-3">
                {paso === "wallet" ? (
                  <>
                    <p className="flex items-center justify-center gap-2 text-sm text-on-surface-variant" role="status">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {t.waitingWallet}
                    </p>
                    <button onClick={cancelar} className="text-xs text-on-surface-variant hover:text-on-surface p-2">
                      {t.cancel}
                    </button>
                  </>
                ) : conexion ? (
                  <>
                    <button onClick={pagar} className={payButton}>
                      {t.pay} {Number(cobro.amount).toFixed(2)} USDC
                    </button>
                    <button
                      onClick={() => setConexion(null)}
                      className="text-xs text-on-surface-variant hover:text-on-surface p-2"
                    >
                      {conexion.wallet.name} · {shortenAddress(conexion.address)} · {t.change}
                    </button>
                  </>
                ) : wallets === null ? (
                  <p className="flex items-center justify-center gap-2 text-sm text-on-surface-variant" role="status">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {t.findingWallet}
                  </p>
                ) : (
                  <>
                    {installed.map((w, i) => (
                      <button key={w.id} onClick={() => conectar(w)} className={i === 0 ? payButton : walletButton}>
                        <Wallet className="w-4 h-4" />
                        {t.connect} {w.name}
                      </button>
                    ))}
                    {noneInstalled && (
                      <>
                        <p className="text-sm text-on-surface-variant">{t.noWallet}</p>
                        {albedo && (
                          <div className="space-y-2">
                            <button onClick={() => conectar(albedo)} className={payButton}>
                              {t.connect} {albedo.name}
                            </button>
                            <p className="text-xs text-on-surface-variant">{t.albedoHint}</p>
                          </div>
                        )}
                        <a href={FREIGHTER_URL} target="_blank" rel="noopener noreferrer" className={walletButton}>
                          {t.installWallet}
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      </>
                    )}
                    {!noneInstalled && albedo && !showOthers && (
                      <button
                        onClick={() => setShowOthers(true)}
                        className="text-xs text-on-surface-variant hover:text-on-surface p-2"
                      >
                        {t.otherWallets}
                      </button>
                    )}
                    {showOthers && !noneInstalled && albedo && (
                      <button onClick={() => conectar(albedo)} className={walletButton}>
                        {t.connect} {albedo.name}
                      </button>
                    )}
                  </>
                )}
                {error && <p role="alert" className="text-xs text-error">{error}</p>}
              </div>
            )}

            {cobro.expiresInMs !== null && paso !== "enviando" && (
              <TimeLeft key={cobro.expiresInMs} ms={cobro.expiresInMs} label={t.expiresIn} />
            )}

            {cobro.accounts > 1 && (
              <p className="flex items-center justify-center gap-1.5 text-xs text-on-surface-variant">
                <GitBranch className="w-3.5 h-3.5 shrink-0" />
                {t.split.replace("{n}", String(cobro.accounts))}
              </p>
            )}
          </>
        )}
      </div>
      <p className="flex items-center gap-1.5 text-xs text-on-surface-variant">
        <ShieldCheck className="w-3.5 h-3.5" />
        LatamLink Pay · Stellar testnet
      </p>
    </main>
  )
}
