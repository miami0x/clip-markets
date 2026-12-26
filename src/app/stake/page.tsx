import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { slipsProtocolAdapter } from "@/lib/protocol/adapter";
import { StakeApp } from "@/components/StakeApp";

export const metadata: Metadata = {
  title: "Stake & Real USDT0 Yield — Slips Market",
  description:
    "Stake on Ink Mainnet (57073) to earn 75% of Slips Market protocol fees in real USDT0 and unlock up to 50% automatic fee discounts.",
};

async function LiveStakePage() {
  await connection();
  const [chainRes, snapshotRes] = await Promise.allSettled([
    slipsProtocolAdapter.getChainStatus(),
    slipsProtocolAdapter.getVaultSnapshot(),
  ]);

  const initialChainStatus =
    chainRes.status === "fulfilled" ? chainRes.value : null;
  const initialVaultSnapshot =
    snapshotRes.status === "fulfilled" ? snapshotRes.value : null;

  return (
    <StakeApp
      initialChainStatus={initialChainStatus}
      initialVaultSnapshot={initialVaultSnapshot}
    />
  );
}

function StakeFallback() {
  return (
    <div className="min-h-screen bg-[#F2F3F5] text-[#111318]">
      <header className="border-b border-[#111318] bg-[#FFFFFF] h-[56px] flex items-center px-6">
        <div className="max-w-[1320px] w-full mx-auto flex items-center justify-between">
          <span className="font-pixel text-[19px]">
            <span className="text-[#7C69FF]">SLIPS</span> MARKET.
          </span>
          <span className="font-mono text-[11px] text-[#525866]">
            INK 57073 · LOADING STAKING YIELD…
          </span>
        </div>
      </header>
    </div>
  );
}

export default function StakePage() {
  return (
    <Suspense fallback={<StakeFallback />}>
      <LiveStakePage />
    </Suspense>
  );
}
