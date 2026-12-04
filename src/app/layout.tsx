import type { Metadata } from "next";
import { Instrument_Serif, JetBrains_Mono, Onest } from "next/font/google";
import type { ReactNode } from "react";
import { Providers } from "@/components/providers/Providers";
import { cn } from "@/lib/cn";
import "./globals.css";

// Self-hosted at build time by next/font: no render-blocking request to Google Fonts (design.md §3.1).
const onest = Onest({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-onest", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono", display: "swap" });
const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: "italic", variable: "--font-serif", display: "swap" });

// Rendered per request so Next can stamp the Content-Security-Policy nonce (src/middleware.ts) on its own scripts.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AegisGuard",
  description: "Risk-gated trading vault and pay-per-audit execution protocol on Base.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={cn(onest.variable, mono.variable, serif.variable)}>
      <body className="font-sans">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
