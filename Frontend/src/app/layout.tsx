import type { Metadata, Viewport } from "next"
import { Fraunces, DM_Sans, Geist_Mono } from "next/font/google"
import Script from "next/script"

import { PrivyProvider } from "@/lib/wallet/PrivyProvider"
import { esStellar } from "@/lib/config"
import { WakeService } from "@/lib/stellar/WakeService"
import { LanguageProvider } from "@/lib/i18n/LanguageProvider"
import { ServiceWorkerRegistration } from "@/components/ServiceWorkerRegistration"

import { Toaster } from "sonner"

import "./globals.css"

export const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
})

export const dmSans = DM_Sans({
  subsets: ["latin"],
  variable: "--font-dm-sans",
})

export const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
})

export const metadata: Metadata = {
  title: "LatamLink Pay - Accept Stablecoin Payments in Minutes",
  description: `LatamLink Pay helps small businesses accept ${esStellar ? "USDC on Stellar" : "USDC, USDT, and SOL"} with instant settlement and no technical setup.`,

  icons: {
    icon: "/favicon.png",
    apple: "/apple-touch-icon.png",
  },
}

export const viewport: Viewport = {
  themeColor: "#141415",
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {

  return (
    <html
      lang="en"
      suppressHydrationWarning
      data-scroll-behavior="smooth"
      className={`${fraunces.variable} ${dmSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <Script
          id="theme-anti-flash"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var key = "latamlink-theme";
                  var theme = localStorage.getItem(key);
                  if (theme !== "dark" && theme !== "light") {
                    theme = localStorage.getItem("theme");
                    if (theme === "dark" || theme === "light") {
                      localStorage.setItem(key, theme);
                      localStorage.removeItem("theme");
                    }
                  }
                  if (!theme || (theme !== "dark" && theme !== "light")) {
                    theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
                  }
                  if (theme === "dark") {
                    document.documentElement.classList.add("dark");
                  }
                } catch {
                  // localStorage puede lanzar en navegación privada o con
                  // almacenamiento deshabilitado; esto es solo prevención de
                  // flash de tema, así que degrada a claro/oscuro por defecto.
                }
              })();
            `,
          }}
        />
      </head>
      <body className="min-h-full bg-background text-text-primary font-body">

        <ServiceWorkerRegistration />
        <WakeService />

        <PrivyProvider>

          <LanguageProvider>

            {children}

          </LanguageProvider>

          <Toaster
            position="bottom-right"
            richColors
            toastOptions={{
              className:
                "bg-surface border border-border text-text-primary",
            }}
          />

        </PrivyProvider>

      </body>
    </html>
  )
}