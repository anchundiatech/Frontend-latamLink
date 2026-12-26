"use client"

import { useLanguage } from "@/lib/i18n/LanguageProvider"

export default function CompareSection() {
  const { t } = useLanguage()

  return (
    <section className="max-w-[76rem] mx-auto px-4 sm:px-8 pb-20 lg:pb-28">
      <h2 className="font-display text-4xl sm:text-5xl leading-[1.08] tracking-[-0.02em] mb-10">
        {t.compare.subtitle}
      </h2>

      <table className="w-full text-left text-sm sm:text-base table-fixed">
        <thead>
          <tr className="border-b border-text-primary">
            <th className="py-4 pr-3"><span className="sr-only">{t.compare.title}</span></th>
            <th className="py-4 px-3 sm:px-5 font-normal text-text-secondary align-bottom">{t.compare.headers[0]}</th>
            <th className="py-4 px-3 sm:px-5 font-medium text-primary align-bottom">{t.compare.headers[1]}</th>
          </tr>
        </thead>
        <tbody>
          {t.compare.features.map((feature) => (
            <tr key={feature.name} className="border-b border-border">
              <th scope="row" className="py-4 pr-3 font-normal">{feature.name}</th>
              <td className="py-4 px-3 sm:px-5 text-text-secondary">{feature.them}</td>
              <td className="py-4 px-3 sm:px-5 font-medium bg-surface">{feature.us}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
