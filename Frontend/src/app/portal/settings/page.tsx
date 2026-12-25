"use client"

import { motion } from "framer-motion"
import { Save } from "lucide-react"
import { toast } from "sonner"
import { WalletSettings } from "@/components/settings/WalletSettings"
import { RetiroSettings } from "@/components/settings/RetiroSettings"
import { RetiroStellar } from "@/components/settings/RetiroStellar"
import { esStellar } from "@/lib/config"
import { TokenSettings } from "@/components/settings/TokenSettings"
import { TreasurySettings } from "@/components/settings/TreasurySettings"
import { TerminalSettings } from "@/components/settings/TerminalSettings"
import { ComingSoonOverlay } from "@/components/shared/ComingSoonOverlay"

export default function SettingsPage() {
  const handleSave = () => {
    toast.success("Settings saved successfully!")
  }

  return (
    <div>
      <div className="grid lg:grid-cols-2 gap-4">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-4"
        >
          <WalletSettings />
          {esStellar ? (
            <RetiroStellar />
          ) : (
            <>
              <ComingSoonOverlay>
                <RetiroSettings />
              </ComingSoonOverlay>
              <TokenSettings />
            </>
          )}
        </motion.div>
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
          className="space-y-4"
        >
          <TerminalSettings />
          {!esStellar && <TreasurySettings />}
        </motion.div>
      </div>

      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.2 }}
        className="mt-6"
      >
        <button
          onClick={handleSave}
          className="w-full bg-electric-purple hover:bg-electric-purple/90 text-white font-heading font-medium py-3 rounded-default transition-all duration-200 text-sm flex items-center justify-center gap-2"
        >
          <Save className="w-4 h-4" />
          Save All Settings
        </button>
      </motion.div>
    </div>
  )
}
