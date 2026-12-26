import { getTokenDeIdentidad } from "@/lib/wallet/useSession"

/** `fetch` a las rutas de esta app que exigen sesión. */
export async function fetchConSesion(ruta: string, init: RequestInit = {}): Promise<Response> {
  const token = await getTokenDeIdentidad()
  const headers = new Headers(init.headers)
  if (token) headers.set("privy-id-token", token)
  return fetch(ruta, { ...init, headers })
}
