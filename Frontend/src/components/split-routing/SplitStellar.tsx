"use client"

import { useEffect, useState } from "react"
import { Loader2, Plus, Save } from "lucide-react"
import { toast } from "sonner"
import { rebalancear } from "@/lib/payments/rebalancear"
import { stellarApi, type SplitMode, type StellarSplit } from "@/lib/stellar/api"
import { useMerchantStore } from "@/lib/store/useMerchantStore"
import { RepartoPendiente } from "./RepartoPendiente"
import { RoutingFlowDiagram } from "./RoutingFlowDiagram"
import { WalletDestinationCard } from "./WalletDestinationCard"

const MAX_DESTINOS = 10
const colores = ["#9945ff", "#00c2ff", "#14f195", "#ff9f43"]
const campo =
  "bg-surface-container-low border border-white/10 rounded-default px-3 py-2 text-xs text-on-surface placeholder-on-surface-variant/50 focus:outline-none focus:border-electric-purple/50"

const modos: { id: SplitMode; titulo: string; detalle: string }[] = [
  {
    id: "MANUAL",
    titulo: "Manual",
    detalle:
      "You receive the whole sale and send everyone their share later, with one signature for many sales. Customers scan with their Stellar wallet.",
  },
  {
    id: "AUTOMATIC",
    titulo: "Automatic",
    detalle:
      "Each sale is split the moment the customer pays. The QR opens a payment page: customers scan it with the phone camera, not with a wallet.",
  },
]

interface Destino extends StellarSplit {
  id: string
}

const conId = (splits: StellarSplit[]): Destino[] => splits.map((s) => ({ ...s, id: s.address }))

/**
 * Reparto en Stellar, manual o en el mismo pago. El servicio comprueba que cada
 * cuenta pueda recibir USDC al guardar, y otra vez antes de enviarle dinero.
 */
export function SplitStellar() {
  const { walletAddress } = useMerchantStore()
  const [destinos, setDestinos] = useState<Destino[] | null>(null)
  const [modo, setModo] = useState<SplitMode>("MANUAL")
  const [activo, setActivo] = useState(false)
  const [label, setLabel] = useState("")
  const [address, setAddress] = useState("")
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    let montado = true
    Promise.all([stellarApi.splits(), stellarApi.repartos()])
      .then(([s, { mode }]) => {
        if (!montado) return
        setModo(mode)
        setActivo(s.length > 0)
        setDestinos(
          conId(s.length ? s : [{ label: "My account", address: walletAddress, percentage: 100 }])
        )
      })
      .catch((e: Error) => montado && toast.error(e.message))
    return () => {
      montado = false
    }
  }, [walletAddress])

  if (!destinos) {
    return <Loader2 className="w-6 h-6 animate-spin text-electric-purple mx-auto my-16" aria-label="Loading" />
  }

  const agregar = (e: React.FormEvent) => {
    e.preventDefault()
    const cuenta = address.trim()
    if (!/^G[A-Z2-7]{55}$/.test(cuenta)) {
      toast.error("That doesn't look like a Stellar account (it starts with G)")
      return
    }
    if (destinos.some((d) => d.address === cuenta)) {
      toast.error("That account is already added")
      return
    }
    const nuevo = { id: cuenta, label: label.trim(), address: cuenta, percentage: 0 }
    // Entra con un 10 % ya descontado del resto, para que se vea el efecto.
    setDestinos(rebalancear([...destinos, nuevo], cuenta, destinos.length ? 10 : 100))
    setLabel("")
    setAddress("")
  }

  const quitar = (id: string) => {
    const resto = destinos.filter((d) => d.id !== id)
    const liberado = destinos.find((d) => d.id === id)?.percentage ?? 0
    setDestinos(resto.map((d, i) => (i === 0 ? { ...d, percentage: d.percentage + liberado } : d)))
  }

  const guardar = async (splits: StellarSplit[]) => {
    const vacio = splits.find((d) => d.percentage === 0)
    if (vacio) {
      toast.error(`Give "${vacio.label}" at least 1% or remove it`)
      return
    }
    setGuardando(true)
    try {
      const guardados = await stellarApi.guardarSplits(
        splits.map(({ label, address, percentage }) => ({ label, address, percentage })),
        modo
      )
      setActivo(guardados.length > 0)
      toast.success(
        !guardados.length
          ? "Split routing is off"
          : modo === "AUTOMATIC"
            ? "Your next sales will be split automatically"
            : "Your next sales will wait here until you split them"
      )
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div className="grid lg:grid-cols-2 gap-4 items-start">
      <div className="space-y-4">
        <RepartoPendiente />

        <fieldset className="glass rounded-lg p-4 space-y-2">
          <legend className="sr-only">When to split</legend>
          <p className="text-sm font-heading text-on-surface" aria-hidden>
            When to split
          </p>
          {modos.map((m) => (
            <label
              key={m.id}
              className={`flex gap-3 rounded-default border p-3 cursor-pointer transition-colors ${
                modo === m.id ? "border-electric-purple" : "border-white/10 hover:border-white/20"
              }`}
            >
              <input
                type="radio"
                name="split-mode"
                checked={modo === m.id}
                onChange={() => setModo(m.id)}
                aria-describedby={`modo-${m.id}`}
                aria-label={m.titulo}
                className="mt-0.5 accent-electric-purple"
              />
              <span>
                <span className="block text-xs font-heading text-on-surface">{m.titulo}</span>
                <span id={`modo-${m.id}`} className="block text-xs text-on-surface-variant mt-0.5">
                  {m.detalle}
                </span>
              </span>
            </label>
          ))}
        </fieldset>

        <div className="glass rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-heading text-on-surface">Recipients</h2>
            <span
              className={`text-xs font-heading ${activo ? "text-success" : "text-on-surface-variant"}`}
            >
              {activo ? "On" : "Off"}
            </span>
          </div>

          <p className="text-xs text-on-surface-variant">
            What goes to other accounts pays the LatamLink fee when it is split; your own share pays
            it when you withdraw. Changes apply to new sales only.
          </p>

          {destinos.map((d, i) => (
            <WalletDestinationCard
              key={d.id}
              {...d}
              color={colores[i % colores.length]}
              onPercentageChange={(id, v) => setDestinos(rebalancear(destinos, id, v))}
              onRemove={quitar}
            />
          ))}

          {destinos.length < MAX_DESTINOS && (
            <form onSubmit={agregar} className="grid sm:grid-cols-[1fr_2fr_auto] gap-2 pt-2">
              <input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Name (e.g. Supplier)"
                aria-label="Recipient name"
                maxLength={40}
                required
                className={campo}
              />
              <input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Stellar account (G...)"
                aria-label="Recipient account"
                required
                className={`${campo} font-mono`}
              />
              <button
                type="submit"
                className="flex items-center justify-center gap-1.5 bg-surface-container-highest hover:bg-surface-container-high text-on-surface rounded-default px-3 py-2 text-xs font-heading transition-colors"
              >
                <Plus className="w-3 h-3" />
                Add
              </button>
            </form>
          )}
        </div>

        <button
          onClick={() => guardar(destinos)}
          disabled={guardando || destinos.length === 0}
          className="w-full bg-electric-purple hover:bg-electric-purple/90 disabled:opacity-30 disabled:cursor-not-allowed text-white font-heading font-medium py-3 rounded-default transition-all text-sm flex items-center justify-center gap-2"
        >
          {guardando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          {guardando ? "Checking accounts..." : "Save split"}
        </button>
        {activo && (
          <button
            onClick={() => guardar([])}
            disabled={guardando}
            className="w-full text-xs text-on-surface-variant hover:text-error transition-colors py-2"
          >
            Turn off split routing
          </button>
        )}
      </div>

      <RoutingFlowDiagram destinations={destinos} />
    </div>
  )
}
