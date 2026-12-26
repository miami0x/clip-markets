import { connection, NextResponse } from "next/server";
import { SLIPS_CONTRACTS } from "@/lib/contracts/abis";
import {
  INK_CHAIN_ID,
  slipsProtocolAdapter,
  UpstreamUnavailableError,
} from "@/lib/protocol/adapter";

export async function GET() {
  await connection();
  try {
    const [chainStatus, marketsPayload] = await Promise.all([
      slipsProtocolAdapter.getChainStatus(),
      slipsProtocolAdapter.getMarkets(),
    ]);
    const vaultSnapshot = marketsPayload.vaultSnapshot;

    return NextResponse.json(
      {
        chainId: INK_CHAIN_ID,
        executionMode: "live-onchain-57073",
        contracts: {
          slipsStaking: SLIPS_CONTRACTS.slipsStaking,
          slipsVault: SLIPS_CONTRACTS.slipsVault,
          slipsFactory: SLIPS_CONTRACTS.slipsFactory,
          usdt0: SLIPS_CONTRACTS.usdt0,
          weth: SLIPS_CONTRACTS.weth,
          swapRouter02: SLIPS_CONTRACTS.swapRouter02,
        },
        vaultGuardrails: vaultSnapshot
          ? {
              maxTrancheUtilizationBps: vaultSnapshot.maxTrancheUtilizationBps,
              maxSingleBuyUsdt0: vaultSnapshot.maxSingleBuyUsdt0,
              cashOutSpreadBps: vaultSnapshot.cashOutSpreadBps,
              cashOutCooldownSec: vaultSnapshot.cashOutCooldownSec,
              maxQuoteAgeSec: vaultSnapshot.maxQuoteAge,
            }
          : null,
        onChainTranches: marketsPayload.onChainTranches.map((t) => ({
          trancheId: t.trancheId,
          symbol: t.symbol,
          underlyingSymbol: t.underlyingSymbol,
          slipToken: t.slipToken,
          side: t.side,
          strikeUsd: t.strikeUsd,
          expiryTimestamp: t.expiryTimestamp,
          markPricePerSlipUsd: t.markPricePerSlipUsd,
          vaultEnabled: t.vaultEnabled,
          maxBuyableUsdt0: t.maxBuyableUsdt0,
          vaultReservedUsdt0: t.vaultReservedUsdt0,
          settled: t.settled,
        })),
        chainStatus,
        vaultSnapshot,
        fetchedAt: new Date().toISOString(),
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  } catch (err) {
    const statusCode =
      err instanceof UpstreamUnavailableError ? err.statusCode : 503;
    return NextResponse.json(
      {
        chainId: INK_CHAIN_ID,
        executionMode: "live-onchain-57073",
        status: "unavailable",
        error:
          err instanceof Error
            ? err.message
            : "Unable to read SlipsStaking state on Ink Mainnet (57073)",
      },
      { status: statusCode }
    );
  }
}
