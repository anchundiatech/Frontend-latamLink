"use client"

import { useLanguage } from "@/lib/i18n/LanguageProvider"

export function Footer() {
  const { t } = useLanguage()

  return (
    <footer className="border-t border-border py-8 px-4 sm:px-8">
      <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="text-lg font-medium">
          LatamLink Pay
        </div>

        <div className="flex gap-6">
          <a
            href="https://x.com/LatamLinkpay"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-text-secondary hover:text-text-primary transition-colors"
          >
            Twitter / X
          </a>
          <a
            href="https://www.linkedin.com/company/latamlink-pay"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-text-secondary hover:text-text-primary transition-colors"
          >
            LinkedIn
          </a>

        </div>

        <div className="text-xs text-text-secondary">
          {t.footer.hackathonNote}
        </div>
      </div>
    </footer>
  )
}
