"use client"

import { useEffect, useState } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { Check, ArrowRight, ExternalLink } from "lucide-react"

interface PaymentSuccessProps {
  onDone: () => void
  /** Comprobante público. Con él, el cobro llegó entero a la cuenta del comercio. */
  explorerUrl?: string | null
  split?: { label: string; amount: number }[] | null
}

export function PaymentSuccess({ onDone, explorerUrl, split }: PaymentSuccessProps) {
  const [show, setShow] = useState(false)
  const conReparto = !!split?.length

  useEffect(() => {
    const t1 = setTimeout(() => setShow(true), 300)
    // Auto-dismiss as a fallback; the button below closes it immediately.
    // El detalle del reparto necesita más tiempo de lectura.
    const t2 = setTimeout(() => onDone(), conReparto ? 15_000 : 5000)
    return () => {
      clearTimeout(t1)
      clearTimeout(t2)
    }
  }, [onDone, conReparto])

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="glass-strong rounded-xl receipt-edge p-8 text-center max-w-sm w-full mx-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.05, duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
              className="w-14 h-14 rounded-full bg-success/10 flex items-center justify-center mx-auto mb-6"
            >
              <Check className="w-7 h-7 text-success" />
            </motion.div>
            <motion.h3
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="text-headline-lg font-heading text-on-surface mb-2"
            >
              Payment successful
            </motion.h3>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.15 }}
              className="flex items-center justify-center gap-2 text-sm text-on-surface-variant mb-6"
            >
              <span>{explorerUrl && !conReparto
                  ? "The money is in your account"
                  : "Funds distributed to your accounts"}</span>
            </motion.div>
            {conReparto && (
              <dl className="receipt-rule pt-4 mb-6 text-sm space-y-2">
                {split.map((s) => (
                  <div key={s.label} className="flex items-center justify-between">
                    <dt className="text-on-surface-variant">{s.label}</dt>
                    <dd className="text-on-surface font-mono">{Number(s.amount.toFixed(4))} USDC</dd>
                  </div>
                ))}
              </dl>
            )}
            {explorerUrl && (
              <a
                href={explorerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-electric-purple hover:text-electric-purple/80 transition-colors mb-6"
              >
                <ExternalLink className="w-3 h-3" />
                View receipt
              </a>
            )}
            <motion.button
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
              onClick={onDone}
              className="w-full flex items-center justify-center gap-2 bg-electric-purple hover:bg-electric-purple/90 text-white font-heading font-medium py-3 rounded-default transition-colors text-sm"
            >
              New sale
              <ArrowRight className="w-4 h-4" />
            </motion.button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
