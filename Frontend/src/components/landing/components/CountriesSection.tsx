"use client"

import { useLanguage } from "@/lib/i18n/LanguageProvider"

export default function CountriesSection() {
  const { t } = useLanguage()

  return (
    <section className="border-t border-border">
      <div className="max-w-[76rem] mx-auto px-4 sm:px-8 py-20 lg:py-28 grid lg:grid-cols-2 gap-10 lg:gap-16 items-end">
        <div>
          <h2 className="font-display text-4xl sm:text-5xl leading-[1.08] tracking-[-0.02em]">
            {t.countries.title}
          </h2>
          <p className="text-text-secondary max-w-xl mt-4">{t.countries.subtitle}</p>
          <a
            href="#contacto"
            className="inline-block mt-6 font-medium text-primary underline underline-offset-4 decoration-1 hover:decoration-2"
          >
            {t.countries.cta}
          </a>
        </div>
        <ul className="border-t border-border">
          {t.countries.list.map((country) => (
            <li key={country.name} className="border-b border-border py-4 text-2xl">
              {country.name}
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
