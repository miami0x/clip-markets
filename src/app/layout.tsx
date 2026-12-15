import type { Metadata } from "next";
import { Instrument_Serif, IBM_Plex_Sans, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";

const instrumentSerif = Instrument_Serif({
  weight: "400",
  style: ["normal", "italic"],
  subsets: ["latin"],
  variable: "--font-serif",
  display: "swap",
});

const ibmPlexSans = IBM_Plex_Sans({
  weight: ["400", "500", "600"],
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  weight: ["400", "500", "600"],
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

const rawSiteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : "http://localhost:3000");

const siteUrl = new URL(rawSiteUrl);

export const metadata: Metadata = {
  metadataBase: siteUrl,
  title: "Clip Markets ($CLIP) — Fractional ERC-20 Stock Option Slips",
  description:
    "Wrap fractional NVDA, TSLA, and MSTR calls & puts into ERC-20 option slips on Robinhood Chain (4663) and trade them straight on Uniswap.",
  openGraph: {
    title: "Clip Markets ($CLIP) — Stock options you trade like normal coins",
    description:
      "Fractional ERC-20 stock option slips on Robinhood Chain (4663). 1 share = 1,000 tradeable ERC-20 slips.",
    type: "website",
    siteName: "Clip Markets",
  },
  twitter: {
    card: "summary_large_image",
    title: "Clip Markets ($CLIP) — Fractional ERC-20 Stock Option Slips",
    description:
      "Wrap fractional NVDA, TSLA, and MSTR calls & puts into ERC-20 option slips on Robinhood Chain (4663).",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${instrumentSerif.variable} ${ibmPlexSans.variable} ${ibmPlexMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-[#F7F6F1] text-[#0D1B2A]">
        {children}
      </body>
    </html>
  );
}
