"use client"

import { useCallback, useState } from "react"
import { getAccessToken, getIdentityToken, useLogin, usePrivy, useUser } from "@privy-io/react-auth"
import { config } from "@/lib/config"
import type { CuentaVinculada } from "./cuentas"

const SIN_CUENTAS: CuentaVinculada[] = []

/**
 * Sesión del usuario, sin nada de wallets ni de una red. Las pantallas usan esto
 * y no `usePrivy()`.
 */
export function useSession() {
  const { ready, authenticated, user, logout } = usePrivy()
  return {
    // Sin App ID no se monta el proveedor y Privy nunca estaría listo: se da por
    // resuelta la sesión (no hay) para que las pantallas no esperen para siempre.
    ready: ready || !config.privyAppId,
    authenticated,
    userId: user?.id ?? "",
    email: user?.email?.address ?? user?.google?.email ?? "",
    cuentas: (user?.linkedAccounts ?? SIN_CUENTAS) as CuentaVinculada[],
    logout,
  }
}

function usePrivyLogin() {
  const [loggingIn, setLoggingIn] = useState(false)

  // Privy's modal has no "closed by the user" state of its own — without
  // these callbacks, dismissing it (or it erroring out) left the button
  // stuck on "Opening sign in window..." forever.
  const { login: abrir } = useLogin({
    onComplete: () => setLoggingIn(false),
    onError: () => setLoggingIn(false),
  })

  const login = useCallback(() => {
    setLoggingIn(true)
    abrir()
  }, [abrir])

  return { login, loggingIn }
}

// Without an App ID there is no provider and `useLogin` throws, which broke the whole build.
function useNoLogin() {
  return { login: () => {}, loggingIn: false }
}

/** Abre el login. `loggingIn` vuelve a false si el usuario cierra la ventana. */
export const useSessionLogin = config.privyAppId ? usePrivyLogin : useNoLogin

/** Token de la sesión, para que un servidor compruebe quién llama. */
export const getSessionToken = (): Promise<string | null> => getAccessToken()

/** Token con las cuentas vinculadas, para que las rutas `/api` sepan de quién es cada comercio. */
export const getTokenDeIdentidad = (): Promise<string | null> => getIdentityToken()

/** Vuelve a pedir los datos del usuario, por ejemplo tras crearle una cuenta. */
export const useRenovarSesion = () => useUser().refreshUser
