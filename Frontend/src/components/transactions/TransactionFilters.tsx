"use client"

import { esStellar } from "@/lib/config"
import { Calendar, Filter } from "lucide-react"
import type { Filtros } from "./filtros"

export function TransactionFilters({
  filtros,
  onChange,
}: {
  filtros: Filtros
  onChange: (filtros: Filtros) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex items-center gap-2 glass rounded-lg px-3 py-2">
        <Calendar className="w-3.5 h-3.5 text-on-surface-variant" />
        <select
          aria-label="Date range"
          value={filtros.dias}
          onChange={(e) => onChange({ ...filtros, dias: Number(e.target.value) })}
          className="bg-transparent text-xs text-on-surface font-heading focus:outline-none cursor-pointer"
        >
          <option value={0}>All time</option>
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
        </select>
      </div>
      <div className="flex items-center gap-2 glass rounded-lg px-3 py-2">
        <Filter className="w-3.5 h-3.5 text-on-surface-variant" />
        <select
          aria-label="Token"
          value={filtros.token}
          onChange={(e) => onChange({ ...filtros, token: e.target.value as Filtros["token"] })}
          className="bg-transparent text-xs text-on-surface font-heading focus:outline-none cursor-pointer"
        >
          <option value="todos">All tokens</option>
          <option value="USDC">USDC</option>
          {!esStellar && <option value="SOL">SOL</option>}
        </select>
      </div>
      <div className="flex items-center gap-2 glass rounded-lg px-3 py-2">
        <Filter className="w-3.5 h-3.5 text-on-surface-variant" />
        <select
          aria-label="Status"
          value={filtros.estado}
          onChange={(e) => onChange({ ...filtros, estado: e.target.value as Filtros["estado"] })}
          className="bg-transparent text-xs text-on-surface font-heading focus:outline-none cursor-pointer"
        >
          <option value="todos">All status</option>
          <option value="confirmed">Completed</option>
          <option value="pending">Processing</option>
          <option value="failed">Failed</option>
        </select>
      </div>
    </div>
  )
}
