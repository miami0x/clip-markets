import { Suspense } from "react";
import { connection } from "next/server";
import { slipsProtocolAdapter } from "@/lib/protocol/adapter";
import { SplitLandingApp } from "@/components/home/SplitLandingApp";

async function loadLiveTelemetry() {
  const [chainRes, marketsRes] = await Promise.allSettled([
    slipsProtocolAdapter.getChainStatus(),
    slipsProtocolAdapter.getMarkets(),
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

async function LiveSplitLanding() {
  await connection();
  const data = await loadLiveTelemetry();

  return (
    <SplitLandingApp
      initialChainStatus={data.initialChainStatus}
      initialMarkets={data.initialMarkets}
      initialChainError={data.initialChainError}
      initialMarketsError={data.initialMarketsError}
      anchorNowMs={data.anchorNowMs}
    />
  );
}

function SplitLandingFallback() {
  return (
    <div className="min-h-[100svh] w-full flex flex-col lg:flex-row bg-[#F2F3F5] text-[#111318]">
      <div className="w-full lg:w-[55%] px-8 py-6 flex flex-col justify-between">
        <div className="border-y border-[#111318] py-2.5 font-pixel text-[20px]">
          <span className="text-[#7C69FF]">SLIPS</span> MARKET.
        </div>
        <div className="py-16">
          <h1 className="font-pixel uppercase text-[34px] leading-[1.06]">
            MINT STOCK OPTIONS
            <br />
            AND TRADE THEM
            <br />
            AS SLIPS.
          </h1>
          <p className="mt-4 font-mono text-[12px] text-[#525866]">
            Syncing live Robinhood Chain (4663) stock markets…
          </p>
        </div>
        <div />
      </div>
      <div className="w-full lg:w-[45%] bg-gradient-to-b from-[#9482FF] to-[#7BA8FF] px-8 py-6 border-l border-[#111318]" />
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<SplitLandingFallback />}>
      <LiveSplitLanding />
    </Suspense>
  );
}
