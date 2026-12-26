"use client"

import { motion } from "framer-motion"
import { ArrowDown, DollarSign } from "lucide-react"

const colors = ["var(--primary-ink)", "var(--text-secondary)", "var(--surface-container-highest)"]

interface RoutingFlowDiagramProps {
  destinations: { label: string; percentage: number }[]
}

export function RoutingFlowDiagram({ destinations }: RoutingFlowDiagramProps) {
  return (
    <div className="glass rounded-lg p-6">
      <h3 className="text-xs font-heading font-medium text-on-surface-variant mb-6">
        Payment flow
      </h3>
      <div className="flex flex-col items-center">
        <div className="w-12 h-12 rounded-lg bg-surface-container flex items-center justify-center">
          <DollarSign className="w-5 h-5 text-on-surface-variant" />
        </div>
        <p className="text-xs font-heading text-on-surface mt-2 mb-1">Incoming payment</p>
        <p className="text-xs text-on-surface-variant mb-4">Customer sends payment</p>

        <div className="w-px h-8 bg-border" />
        <ArrowDown className="w-4 h-4 text-on-surface-variant -my-1" />

        <div className="glass rounded-lg p-4 w-full mt-2 mb-4">
          <p className="text-xs text-on-surface-variant text-center font-heading">
            Automatic split
          </p>
        </div>

        <div className="w-px h-8 bg-border" />
        <ArrowDown className="w-4 h-4 text-on-surface-variant -my-1" />

        <div className="w-full space-y-2 mt-2">
          {destinations.map((dest, i) => (
            <motion.div
              key={dest.label}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: i * 0.1 }}
              className="flex items-center justify-between p-3 rounded-default bg-surface-container-low"
            >
              <div className="flex items-center gap-2">
                <div
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: colors[i % colors.length] }}
                />
                <span className="text-sm text-on-surface">{dest.label}</span>
              </div>
              <span className="text-sm font-heading text-on-surface">
                {dest.percentage}%
              </span>
            </motion.div>
          ))}
        </div>
      </div>
    </div>
  )
}
