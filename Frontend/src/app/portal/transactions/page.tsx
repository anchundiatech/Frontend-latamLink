"use client"

import { useState } from "react"
import { NO_FILTERS } from "@/components/transactions/filters"
import { TransactionFilters } from "@/components/transactions/TransactionFilters"
import { TransactionTable } from "@/components/transactions/TransactionTable"

export default function TransactionsPage() {
  const [filters, setFilters] = useState(NO_FILTERS)
  return (
    <div>
      <div className="space-y-4">
        <TransactionFilters filters={filters} onChange={setFilters} />
        <TransactionTable filters={filters} />
      </div>
    </div>
  )
}
