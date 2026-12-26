"use client"

import { useCallback, useEffect, useRef } from "react"
import { fetchConSesion } from "@/lib/api/fetchConSesion"
import { useRenovarSesion } from "@/lib/wallet/useSession"

/**
 * `fetchConSesion` para el primer ingreso: la cuenta de pago recién creada
 * puede faltar en el token, y el servidor la rechaza con 403. En ese caso se
 * renueva la sesión y se intenta una vez más.
 */
export function useFetchConSesion() {
  const refreshUser = useRenovarSesion()
  // En una ref para que la función no cambie en cada render: quien la usa en
  // un efecto volvería a pedir lo mismo sin parar.
  const renovar = useRef(refreshUser)
  useEffect(() => {
    renovar.current = refreshUser
  }, [refreshUser])

  return useCallback(async (ruta: string, init?: RequestInit): Promise<Response> => {
    const res = await fetchConSesion(ruta, init)
    if (res.status !== 403) return res
    await renovar.current()
    return fetchConSesion(ruta, init)
  }, [])
}
