"use client";

import { motion } from "framer-motion";
import { formatCurrency, formatSOL, formatUSDC } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { useMerchantStore } from "@/lib/store/useMerchantStore";
import { useTransactions } from "@/lib/services/useTransactions";
import { useSaldo } from "@/lib/services/useSaldo";

export function StatsCards() {
  const {
    totalPaymentsReceived,
    totalVolume,
    walletAddress,
    isActive,
    paymentToken,
  } = useMerchantStore();
  const { transactions } = useTransactions();
  const { balance, loading: balanceLoading } = useSaldo();

  // Merchant.totalVolume/totalPaymentsReceived (Postgres) se pisan a 0 cada
  // vez que useMerchantSync vuelve a sincronizar (nadie los actualiza ahí
  // todavía), y eso resetea el contador local de incrementPayments() a mitad
  // de camino: con el orden viejo, "Total revenue" terminaba mostrando solo
  // el último cobro después de un refresh en vez de la suma real. El
  // historial de transacciones (Postgres vía /api/payments) es la fuente
  // confiable - se prioriza siempre que ya haya datos cargados.
  const totalRevenue = transactions.length
    ? transactions.reduce((sum, tx) => sum + tx.amount, 0)
    : totalVolume;
  const paymentCount = transactions.length || totalPaymentsReceived;

  const walletConnected = !!walletAddress;
  const balanceDisplay = walletConnected
    ? balance !== null
      ? paymentToken === "sol"
        ? formatSOL(Math.round(balance * 1_000_000_000))
        : formatUSDC(balance)
      : balanceLoading
        ? "-"
        : "0.00"
    : "0.00";

  const balanceChange = walletConnected
    ? balanceLoading
      ? "Checking balance..."
      : balance !== null
        ? "Available"
        : "Balance unavailable"
    : "Complete setup to view your balance";

  const stats = [
    {
      label: "Total revenue",
      value: formatCurrency(totalRevenue),
      change: `${paymentCount} payments`,
      positive: true,
    },
    {
      label: "Payments received",
      value: String(paymentCount),
      change: "All time",
      positive: true,
    },
    {
      label: "Available balance",
      value: balanceDisplay,
      change: balanceChange,
      positive: !!walletAddress,
    },
    {
      label: "POS status",
      value: isActive ? "Active" : "Inactive",
      change: isActive ? "Online" : "Offline",
      positive: isActive,
    },
  ];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {stats.map((stat, i) => (
        <motion.div
          key={stat.label}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: i * 0.05 }}
          className="glass rounded-xl p-4 sm:p-5"
        >
          <p className="text-sm text-on-surface-variant mb-2">{stat.label}</p>
          <p className="text-xl sm:text-2xl lg:text-3xl leading-none font-medium text-on-surface mb-2 break-words">
            {stat.value}
          </p>
          <span
            className={cn(
              "text-xs",
              stat.positive ? "text-on-surface-variant" : "text-error",
            )}
          >
            {stat.change}
          </span>
        </motion.div>
      ))}
    </div>
  );
}
