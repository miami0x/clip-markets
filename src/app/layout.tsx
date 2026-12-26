import type { Metadata } from "next";
import { Silkscreen, IBM_Plex_Mono, Space_Grotesk } from "next/font/google";
import "./globals.css";

const silkscreen = Silkscreen({
  weight: ["400", "700"],
  subsets: ["latin"],
  variable: "--font-pixel",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  weight: ["400", "500", "600"],
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

const spaceGrotesk = Space_Grotesk({
  weight: ["400", "500", "600"],
  subsets: ["latin"],
  variable: "--font-sans",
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
  title: "Slips Market — Fractional xStock Options as ERC-20 Slips on Ink",
  description:
    "ERC-20 fractional xStock option slips on Ink Mainnet (57073). Trade NVDA (wNVDAx), TSLA (wTSLAx), and SPY (wSPYx) calls & puts at 1,000 slips per share with direct USDT0 settlement.",
  openGraph: {
    title: "Slips Market — Fractional xStock Options as ERC-20 Slips on Ink",
    description:
      "1 share = 1,000 tradeable ERC-20 slips · Live on Ink Mainnet (57073).",
    type: "website",
    siteName: "Slips Market",
  },
  twitter: {
    card: "summary_large_image",
    title: "Slips Market — Fractional xStock Options as ERC-20 Slips on Ink",
    description:
      "Trade NVDA, TSLA, and SPY xStock calls & puts as 1,000 ERC-20 slips per share on Ink Mainnet (57073).",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${silkscreen.variable} ${ibmPlexMono.variable} ${spaceGrotesk.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-[#F2F3F5] text-[#111318]">
        {children}
      </body>
    </html>
  );
}
