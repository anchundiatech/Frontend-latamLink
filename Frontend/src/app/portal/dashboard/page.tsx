"use client"

import { StatsCards } from "@/components/dashboard/StatsCards"
import { RevenueChart } from "@/components/dashboard/RevenueChart"
import { RecentPayments } from "@/components/dashboard/RecentPayments"
import { esStellar } from "@/lib/config"
import { TreasurySummary } from "@/components/dashboard/TreasurySummary"

export default function DashboardPage() {
  return (
    <div>
      <div className="space-y-4">
        <StatsCards />
        <div className="grid lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 min-w-0">
            <RevenueChart />
          </div>
          <RecentPayments />
        </div>
        {!esStellar && <TreasurySummary />}
      </div>
    </div>
  )
}
