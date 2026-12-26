"use client"

import { useLanguage } from "@/lib/i18n/LanguageProvider"

export default function ManifestoSection() {
  const { t } = useLanguage()

  return (
    <section className="max-w-[76rem] mx-auto px-4 sm:px-8 py-20 lg:py-28">
      <blockquote className="max-w-4xl">
        <p className="font-display text-3xl sm:text-4xl leading-tight tracking-[-0.01em] text-balance">
          {t.manifesto.title}
        </p>
        <p className="text-text-secondary leading-relaxed max-w-2xl mt-6">{t.manifesto.body}</p>
      </blockquote>
    </section>
  )
}
