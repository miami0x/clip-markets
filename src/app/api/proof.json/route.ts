import { connection, NextResponse } from "next/server";
import { CLIP_CONTRACTS } from "@/lib/contracts/abis";
import {
  DEFAULT_RISK_FREE_RATE,
  PAYOFF_POINT_COUNT,
  SLIPS_PER_SHARE,
} from "@/lib/pricing/blackScholes";
import {
  clipProtocolAdapter,
  ROBINHOOD_CHAIN_ID,
  ROBINHOOD_EXPLORER_URL,
  UpstreamUnavailableError,
} from "@/lib/protocol/adapter";

export async function GET() {
  await connection();
  try {
    const [chainStatus, marketsPayload] = await Promise.all([
      clipProtocolAdapter.getChainStatus(),
      clipProtocolAdapter.getMarkets(),
    ]);

    return NextResponse.json(
      {
        protocol: "Clip Markets",
        ticker: "$CLIP",
        chainId: ROBINHOOD_CHAIN_ID,
        networkName: "Robinhood Chain",
        explorerBaseUrl: ROBINHOOD_EXPLORER_URL,
        executionMode: "phase-1-live-telemetry-and-eip712-intent",
        contracts: {
          clipFactory: CLIP_CONTRACTS.clipFactory,
          clipToken: CLIP_CONTRACTS.clipToken,
        },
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
        protocol: "Clip Markets",
        chainId: ROBINHOOD_CHAIN_ID,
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
