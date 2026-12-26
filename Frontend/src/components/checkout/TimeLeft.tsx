"use client"

import { useEffect, useState } from "react"
import { Clock } from "lucide-react"

/** Counts down between two answers from the server, which has the real limit. */
export function TimeLeft({ ms, label }: { ms: number; label: string }) {
  const [seconds, setSeconds] = useState(Math.floor(ms / 1000))

  useEffect(() => {
    const timer = setInterval(() => setSeconds((s) => Math.max(0, s - 1)), 1000)
    return () => clearInterval(timer)
  }, [])

  return (
    <p className="flex items-center justify-center gap-1.5 text-xs text-on-surface-variant">
      <Clock className="w-3 h-3" />
      {label} {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </p>
  )
}
