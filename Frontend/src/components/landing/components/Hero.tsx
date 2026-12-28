"use client";

import Link from "next/link";
import { esStellar } from "@/lib/config";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { Check, Loader2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState } from "react";

const TOTAL = "24.50";
const reparto = [
  { es: "Caja", en: "Register", parte: "70%", monto: "17.15" },
  { es: "Proveedores", en: "Suppliers", parte: "20%", monto: "4.90" },
  { es: "Ahorro", en: "Savings", parte: "10%", monto: "2.45" },
];

export default function HeroSection() {
  const { t, locale } = useLanguage();
  const [posState, setPosState] = useState<"idle" | "generating" | "success">(
    "idle",
  );
  const es = locale === "es";

  useEffect(() => {
    if (posState === "generating") {
      const timer = setTimeout(() => {
        setPosState("success");
      }, 2500);
      return () => clearTimeout(timer);
    }
  }, [posState]);

  return (
    <section className="px-4 sm:px-8 pt-28 pb-20 lg:min-h-[calc(100svh-6rem)] flex items-center">
      <div className="max-w-6xl mx-auto w-full grid lg:grid-cols-[1fr_1.1fr] gap-14 lg:gap-16 items-center">
        <div>
          <h1 className="font-display text-[2.75rem] sm:text-6xl leading-[1.04] tracking-[-0.03em] mb-6">
            {t.hero.badge}
            <br />
            {t.hero.title1}
            <br />
            {t.hero.title2}
          </h1>

          <p className="text-body-lg text-text-secondary max-w-[34rem] mb-8">
            {t.hero.subtitle}
          </p>

          <div className="flex flex-wrap gap-3">
            {esStellar ? (
              <Link
                href="/login"
                className="h-12 px-5 rounded-default bg-primary text-white font-medium hover:bg-primary/90 transition-colors inline-flex items-center"
              >
                {t.nav.createBusiness}
              </Link>
            ) : (
              <button
                onClick={() =>
                  document
                    .getElementById("contacto")
                    ?.scrollIntoView({ behavior: "smooth" })
                }
                className="h-12 px-5 rounded-default bg-primary text-white font-medium hover:bg-primary/90 transition-colors cursor-pointer"
              >
                {t.hero.cta1}
              </button>
            )}
            <button
              onClick={() =>
                document
                  .getElementById("como-funciona")
                  ?.scrollIntoView({ behavior: "smooth" })
              }
              className="h-12 px-5 rounded-default border border-border bg-surface hover:bg-surface-dim transition-colors cursor-pointer"
            >
              {t.hero.cta2}
            </button>
          </div>
        </div>

        {/* Demo: el cobro en el POS y el recibo ya repartido */}
        <div className="bg-surface-dim rounded-3xl p-4 sm:p-8 grid sm:grid-cols-2 gap-4 sm:gap-6 items-center">
          <div className="bg-surface border border-border rounded-xl p-5 sm:min-h-[25rem] flex flex-col">
            <p className="font-medium">{t.hero.merchants}</p>
            <p className="text-sm text-text-secondary">Quito, Ecuador</p>

            <p className="text-sm text-text-secondary mt-6">
              {es ? "Total a cobrar" : "Total to collect"}
            </p>
            <p className="text-5xl font-medium tracking-[-0.02em] mt-1">
              ${TOTAL}
            </p>

            <div className="flex-1 flex items-center py-5" aria-live="polite">
              {posState === "generating" ? (
                <div className="mx-auto bg-white p-3 rounded-default">
                  <QRCodeSVG
                    value="LatamLink Pay demo"
                    size={132}
                    fgColor="#1f1b16"
                  />
                </div>
              ) : posState === "success" ? (
                <p className="flex items-center gap-2 text-success font-medium animate-scale-in">
                  <Check size={18} strokeWidth={1.5} />
                  {t.hero.livePayment}
                </p>
              ) : (
                <p className="text-sm text-text-secondary leading-relaxed">
                  {es
                    ? "Genera un QR para esta venta. Tu cliente lo escanea y el pago va directo a tus cuentas."
                    : "Generate a QR for this sale. Your customer scans it and the payment goes straight to your accounts."}
                </p>
              )}
            </div>

            {posState === "idle" && (
              <button
                onClick={() => setPosState("generating")}
                className="w-full h-11 rounded-default bg-text-primary text-background font-medium hover:opacity-90 transition-opacity cursor-pointer"
              >
                {es ? "Generar QR" : "Generate QR"}
              </button>
            )}
            {posState === "generating" && (
              <button
                disabled
                className="w-full h-11 rounded-default bg-surface-container text-text-secondary flex items-center justify-center gap-2"
              >
                <Loader2 size={16} className="animate-spin" />
                {es ? "Esperando pago" : "Waiting for payment"}
              </button>
            )}
            {posState === "success" && (
              <button
                onClick={() => setPosState("idle")}
                className="w-full h-11 rounded-default border border-border hover:bg-surface-dim transition-colors cursor-pointer"
              >
                {es ? "Nueva venta" : "New sale"}
              </button>
            )}
          </div>

          <div
            className={`receipt-edge bg-white text-[#1f1b16] px-5 pt-6 rounded-t-sm sm:rotate-2 transition-opacity duration-300 ${
              posState === "generating" ? "opacity-40" : "opacity-100"
            }`}
          >
            <p className="text-center font-medium">{t.hero.merchants}</p>
            <p className="text-center text-sm text-[#5e554a]">
              {es ? "Recibo de ejemplo" : "Sample receipt"}
            </p>
            <div className="receipt-rule mt-5 pt-4 flex justify-between font-mono text-sm">
              <span>{es ? "Cobro" : "Charge"}</span>
              <span>${TOTAL}</span>
            </div>
            <dl className="receipt-rule mt-4 pt-4 space-y-3 font-mono text-sm">
              {reparto.map((r) => (
                <div key={r.es} className="flex justify-between gap-2">
                  <dt>
                    {es ? r.es : r.en}{" "}
                    <span className="text-[#5e554a]">{r.parte}</span>
                  </dt>
                  <dd>${r.monto}</dd>
                </div>
              ))}
            </dl>
            <div className="receipt-rule mt-4 pt-4 pb-4 flex justify-between font-mono text-sm text-[#0f766e]">
              <span>{es ? "Repartido" : "Split"}</span>
              <span>${TOTAL}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
