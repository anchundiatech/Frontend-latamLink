"use client"

import { useState, useEffect, useRef } from "react"
import { useLanguage } from "@/lib/i18n/LanguageProvider"

type Status = "idle" | "loading" | "success" | "error"

export function CTASection() {
  const { t, locale } = useLanguage()
  const [email, setEmail] = useState("")
  const [status, setStatus] = useState<Status>("idle")
  const [message, setMessage] = useState("")

  useEffect(() => {
    if (status === "success") {
      const timer = setTimeout(() => {
        setStatus("idle")
        setEmail("")
      }, 3000)
      return () => clearTimeout(timer)
    }
  }, [status])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setMessage("")

    if (!email || !email.includes("@")) {
      setStatus("error")
      setMessage(locale === "es" ? "Correo inválido" : "Invalid email")
      setTimeout(() => { setStatus("idle"); setMessage("") }, 2000)
      return
    }

    setStatus("loading")

    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, locale }),
      })

      if (res.status === 409) {
        setStatus("success")
        return
      }

      if (!res.ok) {
        throw new Error("Server error")
      }

      setStatus("success")
    } catch {
      setStatus("error")
      setMessage(locale === "es" ? "Algo salió mal. Intenta de nuevo." : "Something went wrong. Try again.")
      setTimeout(() => { setStatus("idle"); setMessage("") }, 3000)
    }
  }

  return (
    <section id="contacto" className="bg-surface-dim border-t border-border py-20 lg:py-28 px-4 sm:px-8 scroll-mt-16">
      <div className="max-w-6xl mx-auto">
        <h2
          className="font-display text-4xl sm:text-5xl leading-[1.08] tracking-[-0.02em] mb-4"
        >
          {t.cta.title}
        </h2>

        <p
          className="text-text-secondary max-w-md mb-8"
        >
          {t.cta.subtitle}
        </p>

        <form
          onSubmit={handleSubmit}
          className="flex flex-col sm:flex-row gap-3 items-stretch max-w-lg"
        >
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={status === "loading" || status === "success"}
            placeholder={t.cta.placeholder}
            aria-label={t.cta.placeholder}
            className={`w-full px-4 h-12 rounded-default border bg-surface text-text-primary transition-colors ${
              status === "error"
                ? "border-error focus:border-error"
                : "border-border focus:border-primary"
            }`}
          />
          <button
            type="submit"
            disabled={status === "loading" || status === "success"}
            className={`w-full sm:w-auto whitespace-nowrap px-5 h-12 rounded-default font-medium transition-colors ${
              status === "success"
                ? "bg-surface text-success border border-border cursor-default"
                : "bg-primary text-white hover:bg-primary/90 cursor-pointer"
            }`}
          >
            {status === "loading" ? (
              <span className="flex items-center justify-center gap-2">
                <svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                {locale === "es" ? "Enviando..." : "Sending..."}
              </span>
            ) : status === "success" ? (
              t.cta.success
            ) : (
              t.cta.button
            )}
          </button>
        </form>

        {message && (
          <p
            className="text-sm text-error mt-4"
          >
            {message}
          </p>
        )}
      </div>
    </section>
  )
}
