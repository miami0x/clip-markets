import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { slipsProtocolAdapter } from "@/lib/protocol/adapter";
import { DocsApp } from "@/components/DocsApp";

export const metadata: Metadata = {
  title: "Docs — Slips Market",
  description:
    "Plain-English guide to fractional ERC-20 xStock option slips on Ink Mainnet (57073): direct USDT0 buying, pricing, direct-vault vs. Uniswap tradability, staking yield, LP math, and verified v2 contracts.",
};

async function LiveDocsPage() {
  await connection();
  const [chainRes, marketsRes] = await Promise.allSettled([
    slipsProtocolAdapter.getChainStatus(),
    slipsProtocolAdapter.getMarkets(),
  ]);

  const initialChainStatus =
    chainRes.status === "fulfilled" ? chainRes.value : null;
  const initialMarkets =
    marketsRes.status === "fulfilled" ? marketsRes.value : null;

  return (
    <DocsApp
      initialChainStatus={initialChainStatus}
      initialMarkets={initialMarkets}
    />
  );
}

function DocsFallback() {
  return (
    <div className="min-h-screen bg-[#F2F3F5] text-[#111318]">
      <header className="border-b border-[#111318] bg-[#FFFFFF] h-[56px] flex items-center px-6">
        <div className="max-w-[1320px] w-full mx-auto flex items-center justify-between">
          <span className="font-pixel text-[19px]">
            <span className="text-[#7C69FF]">SLIPS</span> MARKET.
          </span>
          <span className="font-mono text-[11px] text-[#525866]">
            INK 57073 · LOADING DOCS…
          </span>
        </div>
      </header>
    </div>
  );
}

export default function DocsPage() {
  return (
    <Suspense fallback={<DocsFallback />}>
      <LiveDocsPage />
    </Suspense>
  );
}
