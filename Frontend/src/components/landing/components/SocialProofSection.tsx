"use client"

import { esStellar } from "@/lib/config"
import { useLanguage } from "@/lib/i18n/LanguageProvider"

export default function SocialProofSection() {
  const { t } = useLanguage()

  return (
    <section className="border-b border-border px-4 sm:px-8 py-10">
      <div className="max-w-6xl mx-auto flex flex-wrap justify-between gap-8">
        <div
          className="flex flex-col gap-4"
        >
          <span className="text-sm text-text-secondary">
            {t.socialProof.label}
          </span>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
            <div className="flex items-center gap-3">
              <img
                src="/logos/dev3pack-logo.ico"
                alt="Dev3Pack"
                className="w-8 h-8 rounded-default object-contain"
              />
              <span className="text-sm font-medium text-text-primary whitespace-nowrap leading-tight">
                {t.socialProof.accelerator}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <img
                src="/logos/wayLearn.jpg"
                alt="Waylearn"
                className="w-8 h-8 rounded-default object-cover"
              />
              <div className="text-left">
                <p className="text-sm font-medium text-text-primary whitespace-nowrap leading-tight">
                  Waylearn
                </p>
                <p className="text-xs text-text-secondary whitespace-nowrap leading-tight">
                  x Solana Latam Lab
                </p>
              </div>
            </div>
          </div>
        </div>

        <div
          className="flex flex-col gap-4"
        >
          <span className="text-sm text-text-secondary">
            {t.socialProof.stack}
          </span>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
            <div className="flex items-center gap-3">
              <img
                src="/logos/dev3pack-logo.ico"
                alt="Dev3Pack"
                className="w-8 h-8 rounded-default object-contain"
              />
              <span className="text-sm font-medium text-text-primary">Dev3Pack</span>
            </div>
            <div className="flex items-center gap-3">
              {!esStellar && (
                <img
                  src="/logos/Solana_logo.png"
                  alt="Solana"
                  className="w-8 h-8 object-contain"
                />
              )}
              <span className="text-sm font-medium">
                {esStellar ? "Stellar" : "Solana"}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
