"use client"

import { useLanguage } from "@/lib/i18n/LanguageProvider"
import { esStellar } from "@/lib/config"

export default function StatsSection() {
  const { t } = useLanguage()

  const stats = [
    { value: "7%", label: t.stats.commission },
    // Stellar cierra un bloque cada 5 segundos, aproximadamente.
    { value: esStellar ? "~5 s" : "<3 s", label: t.stats.settlement },
    { value: esStellar ? "0 XLM" : "0 SOL", label: t.stats.buy },
  ]

  return (
    <section className="border-y border-border px-4 sm:px-8">
      <dl className="max-w-6xl mx-auto grid md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-border">
        {stats.map((s) => (
          <div key={s.value} className="flex flex-col-reverse justify-end py-8 md:py-10 md:px-8 md:first:pl-0">
            <dt className="text-text-secondary mt-2">{s.label}</dt>
            <dd className="text-4xl font-medium tracking-[-0.02em]">{s.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
