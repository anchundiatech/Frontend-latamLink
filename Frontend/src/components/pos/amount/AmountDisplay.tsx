"use client"

import { motion } from "framer-motion"

interface AmountDisplayProps {
  amount: string
  minAmount?: number
  size?: "default" | "large"
}

export function AmountDisplay({ amount, minAmount = 0, size = "default" }: AmountDisplayProps) {
  const displayAmount = amount || "0"
  const parsed = parseFloat(amount) || 0
  const belowMinimum = parsed > 0 && parsed < minAmount

  return (
    <div className="text-center">
      <p className="text-xs text-on-surface-variant font-heading mb-2">
        Amount
      </p>
      <motion.div
        key={displayAmount}
        initial={{ opacity: 0.6 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.12 }}
        className={
          size === "large"
            ? "text-7xl sm:text-8xl font-medium text-on-surface tracking-tight"
            : "text-5xl sm:text-6xl font-medium text-on-surface tracking-tight"
        }
      >
        <span className="text-on-surface-variant">$</span>
        {displayAmount}
      </motion.div>
      {belowMinimum && (
        <p className="text-xs text-warning text-center mt-4">
          Minimum payment amount: ${minAmount.toFixed(2)}
        </p>
      )}
    </div>
  )
}
