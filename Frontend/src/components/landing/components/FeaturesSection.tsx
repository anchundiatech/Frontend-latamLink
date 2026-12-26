"use client"

import { useLanguage } from "@/lib/i18n/LanguageProvider"

export function Features() {
  const { t } = useLanguage()

  return (
    <section id="beneficios" className="bg-surface-dim border-y border-border py-20 lg:py-28 scroll-mt-16">
      <div className="max-w-[76rem] mx-auto px-4 sm:px-8 grid lg:grid-cols-[1fr_1.6fr] gap-10 lg:gap-16">
        <h2 className="font-display text-4xl sm:text-5xl leading-[1.08] tracking-[-0.02em]">
          {t.features.title}
        </h2>
        <dl className="divide-y divide-border border-y border-border">
          {t.features.items.map((feature) => (
            <div key={feature.title} className="py-6 grid sm:grid-cols-[1fr_1.5fr] gap-2 sm:gap-8">
              <dt className="text-lg font-medium">{feature.title}</dt>
              <dd className="text-text-secondary leading-relaxed">{feature.description}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}
