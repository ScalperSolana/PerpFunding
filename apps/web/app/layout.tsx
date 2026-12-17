import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Schibsted_Grotesk } from "next/font/google";
import type { ReactNode } from "react";
import { THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";

// Self-hosted at build time by next/font: no request to Google from the browser.
const grotesk = Schibsted_Grotesk({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-grotesk",
});
const mono = JetBrains_Mono({ subsets: ["latin"], display: "swap", variable: "--font-jbmono" });

export const metadata: Metadata = {
  metadataBase: new URL("https://perpfunding.trade"),
  title: {
    default: "PerpFunding: Phoenix funding as a tradable market",
    template: "%s · PerpFunding",
  },
  description:
    "PerpFunding is a fixed-versus-floating swap on the hourly funding rate of Phoenix perpetuals, settled in USDC on Solana. In development.",
};

export const viewport: Viewport = {
  themeColor: "#0b0d10",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      data-theme="dark"
      className={`${grotesk.variable} ${mono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
