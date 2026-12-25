import type { Metadata } from "next"
import { Checkout } from "@/components/checkout/Checkout"

export const metadata: Metadata = {
  title: "Pay — LatamLink Pay",
  robots: { index: false, follow: false },
}

export default async function PayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <Checkout id={id} />
}
