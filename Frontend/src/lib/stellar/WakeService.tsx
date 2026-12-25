"use client"

import { useEffect } from "react"
import { config, esStellar } from "@/lib/config"

/**
 * Render's free plan puts the service to sleep, and the first response can take
 * close to a minute. Waking it as soon as the app opens, while the person reads
 * or signs in, spares them that wait later.
 */
export function WakeService() {
  useEffect(() => {
    if (esStellar) fetch(`${config.stellarApiUrl}/health`, { mode: "no-cors" }).catch(() => {})
  }, [])
  return null
}
