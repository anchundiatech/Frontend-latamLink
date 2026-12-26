import { fetchConSesion } from "./fetchConSesion"

export interface UpdateMerchantConfigInput {
  destinations: string[]
  percentages: number[]
  feeBps: number
  posFeeBps: number
  minPaymentAmount: string
}

// Edición de comisiones desde el panel. El servidor solo las acepta de un admin.
export async function updateMerchantConfig(
  address: string,
  input: UpdateMerchantConfigInput
): Promise<{ signature: string }> {
  const res = await fetchConSesion(`/api/merchants/${address}/config`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(data?.error || "Could not update the business configuration")
  }
  return data
}
