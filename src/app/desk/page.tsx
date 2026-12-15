import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { clipProtocolAdapter } from "@/lib/protocol/adapter";
import { ClearingDeskApp } from "@/components/ClearingDeskApp";

export const metadata: Metadata = {
  title: "Clearing Desk — Clip Markets ($CLIP)",
  description:
    "Live Black-Scholes fractional option slip pricer, interactive payoff curve, Greeks strip, ABI calldata preview, and EIP-712 MintIntent signer on Robinhood Chain (4663).",
};

async function loadDeskData() {
  const [chainRes, marketsRes] = await Promise.allSettled([
    clipProtocolAdapter.getChainStatus(),
    clipProtocolAdapter.getMarkets(),
  ]);

  const initialChainStatus =
    chainRes.status === "fulfilled" ? chainRes.value : null;
  const initialChainError =
    chainRes.status === "rejected"
      ? chainRes.reason instanceof Error
        ? chainRes.reason.message
        : "Chain status unavailable"
      : null;

  const initialMarkets =
    marketsRes.status === "fulfilled" ? marketsRes.value : null;
  const initialMarketsError =
    marketsRes.status === "rejected"
      ? marketsRes.reason instanceof Error
        ? marketsRes.reason.message
        : "Markets feed unavailable"
      : null;

  const anchorNowMs = initialMarkets
    ? Date.parse(initialMarkets.fetchedAt)
    : initialChainStatus
    ? Date.parse(initialChainStatus.fetchedAt)
    : new Date().getTime();

  return {
    initialChainStatus,
    initialChainError,
    initialMarkets,
    initialMarketsError,
    anchorNowMs,
  };
}

async function LiveClearingDesk({
  searchParamsPromise,
}: {
  searchParamsPromise: Promise<{ symbol?: string | string[] }>;
}) {
  await connection();
  const [data, sp] = await Promise.all([loadDeskData(), searchParamsPromise]);
  const rawSym = Array.isArray(sp.symbol) ? sp.symbol[0] : sp.symbol;
  const initialSymbol =
    typeof rawSym === "string" && rawSym.trim().length > 0
      ? rawSym.trim().toUpperCase()
      : undefined;

  return (
    <ClearingDeskApp
      initialChainStatus={data.initialChainStatus}
      initialMarkets={data.initialMarkets}
      initialChainError={data.initialChainError}
      initialMarketsError={data.initialMarketsError}
      anchorNowMs={data.anchorNowMs}
      initialSymbol={initialSymbol}
    />
  );
}

function DeskFallback() {
  return (
    <div className="min-h-screen bg-[#F2F3F5] text-[#111318]">
      <header className="border-b border-[#111318] bg-[#FFFFFF] h-[56px] flex items-center px-6">
        <div className="max-w-[1320px] w-full mx-auto flex items-center justify-between">
          <span className="font-pixel text-[19px]">
            <span className="text-[#7C69FF]">CLIP</span> MARKETS.
          </span>
          <span className="font-mono text-[11px] text-[#525866]">
            4663 · LOADING CLEARING DESK…
          </span>
        </div>
      </header>
    </div>
  );
}

export default function DeskPage({
  searchParams,
}: {
  searchParams: Promise<{ symbol?: string | string[] }>;
}) {
  return (
    <Suspense fallback={<DeskFallback />}>
      <LiveClearingDesk searchParamsPromise={searchParams} />
    </Suspense>
  );
}
