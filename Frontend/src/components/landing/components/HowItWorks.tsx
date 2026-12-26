"use client"

import { useLanguage } from "@/lib/i18n/LanguageProvider"

export default function HowItWorksSection() {
  const { t } = useLanguage()

  return (
    <section id="como-funciona" className="max-w-[76rem] mx-auto px-4 sm:px-8 py-20 lg:py-28 scroll-mt-16">
      <h2 className="font-display text-4xl sm:text-5xl leading-[1.08] tracking-[-0.02em]">
        {t.howItWorks.subtitle}
      </h2>
      <p className="text-text-secondary mt-4 mb-12">{t.howItWorks.description}</p>

      <ol className="grid md:grid-cols-3 gap-10 md:gap-8">
        {t.howItWorks.steps.map((step, i) => (
          <li key={step.title} className="border-t border-text-primary pt-5">
            <h3 className="text-lg font-medium mb-2">
              <span className="text-text-secondary font-normal mr-2">{i + 1}</span>
              {step.title}
            </h3>
            <p className="text-text-secondary leading-relaxed">{step.description}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}
