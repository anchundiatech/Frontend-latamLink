"use client"

import { useEffect } from "react"
import { config, esStellar } from "@/lib/config"

/**
 * El plan gratuito de Render duerme el servicio y la primera respuesta tarda casi
 * un minuto. Se lo despierta al abrir la app, mientras la persona lee o inicia
 * sesión, para que no espere después.
 */
export function DespertarServicio() {
  useEffect(() => {
    if (esStellar) fetch(`${config.stellarApiUrl}/health`, { mode: "no-cors" }).catch(() => {})
  }, [])
  return null
}
