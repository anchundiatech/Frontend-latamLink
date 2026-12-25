"use client"

import { useEffect, useState } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { Check, PartyPopper, ArrowRight, ExternalLink } from "lucide-react"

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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
        >
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            exit={{ scale: 0 }}
            transition={{ type: "spring", stiffness: 200, damping: 15 }}
            className="glass-strong rounded-xl p-12 text-center max-w-sm mx-4"
          >
            <motion.div
              initial={{ scale: 0, rotate: -180 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ delay: 0.2, type: "spring", stiffness: 200 }}
              className="w-20 h-20 rounded-full bg-success/20 flex items-center justify-center mx-auto mb-6"
            >
              <Check className="w-10 h-10 text-success" />
            </motion.div>
            <motion.h3
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.4 }}
              className="text-headline-lg font-heading text-on-surface mb-2"
            >
              Payment Successful!
            </motion.h3>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.6 }}
              className="flex items-center justify-center gap-2 text-sm text-on-surface-variant mb-6"
            >
              <PartyPopper className="w-4 h-4 text-warning" />
              <span>{explorerUrl && !conReparto
                  ? "The money is in your account"
                  : "Funds distributed to your accounts"}</span>
            </motion.div>
            {conReparto && (
              <dl className="glass rounded-lg p-3 mb-6 text-xs space-y-2">
                {split.map((s) => (
                  <div key={s.label} className="flex items-center justify-between">
                    <dt className="text-on-surface-variant">{s.label}</dt>
                    <dd className="text-on-surface font-heading">{Number(s.amount.toFixed(4))} USDC</dd>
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
              transition={{ delay: 0.7 }}
              onClick={onDone}
              className="w-full flex items-center justify-center gap-2 bg-electric-purple hover:bg-electric-purple/90 text-white font-heading font-medium py-3 rounded-default transition-all duration-200 text-sm"
            >
              New Sale
              <ArrowRight className="w-4 h-4" />
            </motion.button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
