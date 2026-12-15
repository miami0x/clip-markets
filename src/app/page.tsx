import { Suspense } from "react";
import { connection } from "next/server";
import { clipProtocolAdapter } from "@/lib/protocol/adapter";
import { ClearingDeskApp } from "@/components/ClearingDeskApp";

async function loadInitialDeskData() {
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

async function LiveClearingDesk() {
  await connection();
  const data = await loadInitialDeskData();

  return (
    <ClearingDeskApp
      initialChainStatus={data.initialChainStatus}
      initialMarkets={data.initialMarkets}
      initialChainError={data.initialChainError}
      initialMarketsError={data.initialMarketsError}
      anchorNowMs={data.anchorNowMs}
    />
  );
}

function DeskShellFallback() {
  return (
    <div className="min-h-screen bg-[#F7F6F1] text-[#0D1B2A]">
      <header className="border-b border-[#DDD9CE] h-[56px] flex items-center">
        <div className="max-w-[1160px] w-full mx-auto px-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="font-serif text-[23px] leading-none">
              Clip Markets
            </span>
            <span className="font-mono text-[10.5px] font-semibold px-1.5 py-0.5 border border-[#DDD9CE] bg-[#EFECE4] rounded-[2px]">
              $CLIP
            </span>
          </div>
          <span className="font-mono text-[11px] text-[#718096]">
            4663 · loading live clearing telemetry…
          </span>
        </div>
      </header>
      <main className="max-w-[1160px] mx-auto px-4 py-12 text-center">
        <h1 className="font-serif text-[42px] leading-tight text-[#0D1B2A]">
          Stock options you trade{" "}
          <em className="italic text-[#0E9F6E]">like normal coins.</em>
        </h1>
        <p className="mt-3 font-mono text-[12px] text-[#718096]">
          Connecting to Robinhood Chain (4663) RPC and live DEX markets…
        </p>
      </main>
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<DeskShellFallback />}>
      <LiveClearingDesk />
    </Suspense>
  );
}
