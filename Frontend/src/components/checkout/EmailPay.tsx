"use client"

import { useState } from "react"
import { Loader2, Mail } from "lucide-react"
import { useLanguage } from "@/lib/i18n/LanguageProvider"
import { checkoutApi, type Checkout } from "@/lib/stellar/api"
import { useEmailPay } from "@/lib/stellar/useEmailPay"
import { useSession, useSessionLogin } from "@/lib/wallet/useSession"
import { payButton } from "./styles"

interface Props {
  charge: Checkout
  onUpdate: (charge: Checkout) => void
  /** While paying, the page hides the other ways to pay. */
  onBusy: (busy: boolean) => void
}

/** Pays with an email and a code. The customer never sees a wallet. */
export function EmailPay({ charge, onUpdate, onBusy }: Props) {
  const { t: texts } = useLanguage()
  const t = texts.checkout
  const { ready, authenticated, email, logout } = useSession()
  const { login, loggingIn } = useSessionLogin()
  const pay = useEmailPay(charge.id)
  const [paying, setPaying] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handlePay = async () => {
    setError(null)
    setPaying(true)
    onBusy(true)
    try {
      onUpdate(await pay())
    } catch (e) {
      // Only the response may have been lost: the server knows what happened.
      const actual = await checkoutApi.ver(charge.id).catch(() => null)
      if (actual && actual.status !== "PENDING") onUpdate(actual)
      else setError((e as Error).message)
    } finally {
      setPaying(false)
      onBusy(false)
    }
  }

  if (paying) {
    return (
      <p className="flex items-center justify-center gap-2 text-sm text-on-surface-variant" role="status">
        <Loader2 className="w-4 h-4 animate-spin" />
        {t.sending}
      </p>
    )
  }

  return (
    <div className="space-y-2">
      {authenticated ? (
        <>
          <button onClick={handlePay} className={payButton}>
            {t.pay} {Number(charge.amount).toFixed(2)} USDC
          </button>
          <button
            onClick={() => void logout()}
            className="text-xs text-on-surface-variant hover:text-on-surface p-2"
          >
            {email} · {t.change}
          </button>
        </>
      ) : (
        <>
          <button onClick={login} disabled={!ready || loggingIn} className={payButton}>
            <Mail className="w-4 h-4" />
            {t.payWithEmail}
          </button>
          <p className="text-xs text-on-surface-variant">{t.emailHint}</p>
        </>
      )}
      {error && <p role="alert" className="text-xs text-error">{error}</p>}
    </div>
  )
}
