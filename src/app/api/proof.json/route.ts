import { connection, NextResponse } from "next/server";
import { SLIPS_CONTRACTS } from "@/lib/contracts/abis";
import {
  DEFAULT_RISK_FREE_RATE,
  PAYOFF_POINT_COUNT,
  SLIPS_PER_SHARE,
} from "@/lib/pricing/blackScholes";
import {
  ROBINHOOD_CHAIN_ID,
  ROBINHOOD_EXPLORER_URL,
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

    return NextResponse.json(
      {
        protocol: "Slips Market",
        chainId: ROBINHOOD_CHAIN_ID,
        networkName: "Robinhood Chain",
        explorerBaseUrl: ROBINHOOD_EXPLORER_URL,
        executionMode: "live-onchain-4663",
        contracts: {
          slipsFactory: {
            address: SLIPS_CONTRACTS.slipsFactory,
            blockscoutUrl: `${ROBINHOOD_EXPLORER_URL}/address/${SLIPS_CONTRACTS.slipsFactory}`,
          },
          slipsVault: {
            address: SLIPS_CONTRACTS.slipsVault,
            blockscoutUrl: `${ROBINHOOD_EXPLORER_URL}/address/${SLIPS_CONTRACTS.slipsVault}`,
          },
          slipsStaking: {
            address: SLIPS_CONTRACTS.slipsStaking,
            blockscoutUrl: `${ROBINHOOD_EXPLORER_URL}/address/${SLIPS_CONTRACTS.slipsStaking}`,
          },
          usdg: {
            address: SLIPS_CONTRACTS.usdg,
            decimals: 6,
            blockscoutUrl: `${ROBINHOOD_EXPLORER_URL}/token/${SLIPS_CONTRACTS.usdg}`,
          },
          weth: {
            address: SLIPS_CONTRACTS.weth,
            decimals: 18,
            blockscoutUrl: `${ROBINHOOD_EXPLORER_URL}/token/${SLIPS_CONTRACTS.weth}`,
          },
          swapRouter02: {
            address: SLIPS_CONTRACTS.swapRouter02,
            blockscoutUrl: `${ROBINHOOD_EXPLORER_URL}/address/${SLIPS_CONTRACTS.swapRouter02}`,
          },
        },
        vaultSnapshot: marketsPayload.vaultSnapshot,
        vaultGuardrails: marketsPayload.vaultSnapshot
          ? {
              maxTrancheUtilizationBps:
                marketsPayload.vaultSnapshot.maxTrancheUtilizationBps,
              maxSingleBuyUsdg: marketsPayload.vaultSnapshot.maxSingleBuyUsdg,
              cashOutSpreadBps: marketsPayload.vaultSnapshot.cashOutSpreadBps,
              cashOutCooldownSec:
                marketsPayload.vaultSnapshot.cashOutCooldownSec,
              maxQuoteAgeSec: marketsPayload.vaultSnapshot.maxQuoteAge,
            }
          : null,
        onChainTranches: marketsPayload.onChainTranches.map((t) => ({
          trancheId: t.trancheId,
          symbol: t.symbol,
          underlyingSymbol: t.underlyingSymbol,
          slipToken: t.slipToken,
          underlying: t.underlying,
          side: t.side,
          strikeUsd: t.strikeUsd,
          expiryTimestamp: t.expiryTimestamp,
          maxPayoutPerShareUsd: t.maxPayoutPerShareUsd,
          markPricePerSlipUsd: t.markPricePerSlipUsd,
          vaultEnabled: t.vaultEnabled,
          maxBuyableUsdg: t.maxBuyableUsdg,
          vaultSoldSlips: t.vaultSoldSlips,
          vaultReservedUsdg: t.vaultReservedUsdg,
          settled: t.settled,
          blockscoutTokenUrl: t.blockscoutTokenUrl,
        })),
        pricingModel: {
          engine: "European Black-Scholes-Merton (Abramowitz-Stegun CDF)",
          slipsPerShare: SLIPS_PER_SHARE,
          riskFreeRate: DEFAULT_RISK_FREE_RATE,
          payoffCurvePoints: PAYOFF_POINT_COUNT,
        },
        chainSnapshot: {
          blockNumber: chainStatus.blockNumber,
          blockTimestamp: chainStatus.blockTimestamp,
          gasPriceGwei: chainStatus.gasPriceGwei,
          rpcLatencyMs: chainStatus.rpcLatencyMs,
          blockUrl: `${ROBINHOOD_EXPLORER_URL}/block/${chainStatus.blockNumber}`,
          status: chainStatus.status,
        },
        verifiedUnderlyings: marketsPayload.markets.map((m) => ({
          symbol: m.symbol,
          name: m.name,
          address: m.address,
          decimals: m.decimals,
          onChainSymbol: m.onChainSymbol,
          totalSupplyRaw: m.totalSupplyRaw,
          totalSupplyFormatted: m.totalSupplyFormatted,
          dexId: m.dexId,
          quoteSymbol: m.quoteSymbol,
          priceUsd: m.priceUsd,
          liquidityUsd: m.liquidityUsd,
          blockscoutTokenUrl: m.blockscoutTokenUrl,
          dexPairUrl: m.pairUrl,
        })),
        unavailableSymbols: marketsPayload.unavailableSymbols,
        endpoints: {
          chainStatus: "/api/chain-status",
          markets: "/api/markets",
          quote: "/api/quote",
          staking: "/api/staking",
          proof: "/api/proof.json",
          mcp: "/api/mcp",
        },
        generatedAt: new Date().toISOString(),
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
        protocol: "Slips Market",
        chainId: ROBINHOOD_CHAIN_ID,
        executionMode: "live-onchain-4663",
        status: "unavailable",
        error:
          err instanceof Error
            ? err.message
            : "Failed to build live clearing proof snapshot",
      },
      { status: statusCode }
    );
  }
}
