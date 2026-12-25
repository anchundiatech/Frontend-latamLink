"use client"

import { useState } from "react"
import { SIN_FILTROS } from "@/components/transactions/filtros"
import { TransactionFilters } from "@/components/transactions/TransactionFilters"
import { TransactionTable } from "@/components/transactions/TransactionTable"

export default function TransactionsPage() {
  const [filtros, setFiltros] = useState(SIN_FILTROS)
  return (
    <div>
      <div className="space-y-4">
        <TransactionFilters filtros={filtros} onChange={setFiltros} />
        <TransactionTable filtros={filtros} />
      </div>
    </div>
  )
}
