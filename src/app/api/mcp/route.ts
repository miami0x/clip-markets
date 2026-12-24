import { connection, NextRequest, NextResponse } from "next/server";
import { SLIPS_CONTRACTS } from "@/lib/contracts/abis";
import {
  ROBINHOOD_CHAIN_ID,
  slipsProtocolAdapter,
  UpstreamUnavailableError,
} from "@/lib/protocol/adapter";
import { validateQuoteInput } from "@/lib/protocol/validateQuote";

const MCP_PROTOCOL_VERSION = "2024-11-05";

const MCP_TOOLS = [
  {
    name: "get_chain_status",
    description:
      "Read live Robinhood Chain (Chain ID 4663) block number, timestamp, gas price in gwei, and RPC latency.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "list_robinhood_stock_markets",
    description:
      "Discover live tokenized stock markets, deployed SlipsVault liquidity, and active OptionSlipERC20 tranches on Robinhood Chain (4663).",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "price_option_slip",
    description:
      "Compute Black-Scholes fair price per ERC-20 option slip (1 share = 1,000 slips), Greeks, breakeven, collateral, and 41-point payoff curve using live 4663 spot prices.",
    inputSchema: {
      type: "object",
      required: ["symbol", "side", "strike", "expiryDays", "ivPct", "shares"],
      properties: {
        symbol: {
          type: "string",
          description:
            "Underlying stock ticker on 4663 (e.g. NVDA, TSLA, MSTR, SPY, AAPL, GOOGL, AMD).",
        },
        spotUsd: {
          type: "number",
          description:
            "Optional override spot price in USD; defaults to live 4663 DEX spot.",
        },
        side: {
          type: "string",
          enum: ["call", "put"],
          description: "Option type: call or put.",
        },
        strike: {
          type: "number",
          description: "Strike price in USD.",
        },
        expiryDays: {
          type: "number",
          description: "Days until expiry (1 to 730).",
        },
        ivPct: {
          type: "number",
          description: "Implied volatility percentage (5 to 300).",
        },
        shares: {
          type: "number",
          description:
            "Underlying share quantity (0.01 to 10000; 1 share mints 1,000 slips).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "build_mint_calldata_preview",
    description:
      "Encode ABI-accurate SlipsFactory.createTranche calldata and EIP-712 MintIntent typed data for a fractional ERC-20 option slip tranche on Robinhood Chain (4663).",
    inputSchema: {
      type: "object",
      required: ["symbol", "side", "strike", "expiryDays", "ivPct", "shares"],
      properties: {
        symbol: {
          type: "string",
          description: "Underlying stock ticker on 4663 (e.g. NVDA, TSLA, MSTR).",
        },
        spotUsd: {
          type: "number",
          description:
            "Optional override spot price in USD; defaults to live 4663 DEX spot.",
        },
        side: {
          type: "string",
          enum: ["call", "put"],
        },
        strike: { type: "number" },
        expiryDays: { type: "number" },
        ivPct: { type: "number" },
        shares: { type: "number" },
      },
      additionalProperties: false,
    },
  },
] as const;

export async function GET() {
  await connection();
  let liveMarkets = null;
  try {
    liveMarkets = await slipsProtocolAdapter.getMarkets();
  } catch {
    liveMarkets = null;
  }

  return NextResponse.json(
    {
      name: "slips-market-mcp",
      version: "2.1.0",
      protocolVersion: MCP_PROTOCOL_VERSION,
      transport: "json-rpc-2.0-http-post",
      endpoint: "/api/mcp",
      chainId: ROBINHOOD_CHAIN_ID,
      executionMode: "live-onchain-4663",
      contracts: {
        slipsFactory: SLIPS_CONTRACTS.slipsFactory,
        slipsVault: SLIPS_CONTRACTS.slipsVault,
        slipsStaking: SLIPS_CONTRACTS.slipsStaking,
        usdg: SLIPS_CONTRACTS.usdg,
        weth: SLIPS_CONTRACTS.weth,
        swapRouter02: SLIPS_CONTRACTS.swapRouter02,
      },
      vaultGuardrails: liveMarkets?.vaultSnapshot
        ? {
            maxTrancheUtilizationBps:
              liveMarkets.vaultSnapshot.maxTrancheUtilizationBps,
            maxSingleBuyUsdg: liveMarkets.vaultSnapshot.maxSingleBuyUsdg,
            cashOutSpreadBps: liveMarkets.vaultSnapshot.cashOutSpreadBps,
            cashOutCooldownSec: liveMarkets.vaultSnapshot.cashOutCooldownSec,
            maxQuoteAgeSec: liveMarkets.vaultSnapshot.maxQuoteAge,
          }
        : {
            maxTrancheUtilizationBps: 3500,
            maxSingleBuyUsdg: 50,
            cashOutSpreadBps: 400,
            cashOutCooldownSec: 900,
            maxQuoteAgeSec: 3600,
          },
      onChainTranches:
        liveMarkets?.onChainTranches.map((t) => ({
          trancheId: t.trancheId,
          symbol: t.symbol,
          underlyingSymbol: t.underlyingSymbol,
          slipToken: t.slipToken,
          side: t.side,
          strikeUsd: t.strikeUsd,
          expiryTimestamp: t.expiryTimestamp,
          markPricePerSlipUsd: t.markPricePerSlipUsd,
          vaultEnabled: t.vaultEnabled,
          maxBuyableUsdg: t.maxBuyableUsdg,
          settled: t.settled,
        })) ??
        SLIPS_CONTRACTS.seededTranches.map((t) => ({
          trancheId: t.trancheId,
          symbol: t.symbol,
          underlyingSymbol: t.underlyingSymbol,
          slipToken: t.slipToken,
          side: t.side,
          vaultEnabled: true,
        })),
      description:
        "Slips Market live Robinhood Chain (4663) telemetry, hardened v2 SlipsVault & OptionSlipERC20 tranches, Black-Scholes pricing, and SlipsFactory calldata encoder.",
      tools: MCP_TOOLS,
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

function rpcOk(id: string | number | null, result: unknown) {
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      id,
      result,
    },
    { status: 200 }
  );
}

function rpcErr(
  id: string | number | null,
  code: number,
  message: string,
  httpStatus = 200
) {
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      id,
      error: { code, message },
    },
    { status: httpStatus }
  );
}

export async function POST(request: NextRequest) {
  await connection();

  let body: JsonRpcRequest;
  try {
    body = (await request.json()) as JsonRpcRequest;
  } catch {
    return rpcErr(null, -32700, "Parse error: invalid JSON", 400);
  }

  const id = body.id ?? null;
  if (body.jsonrpc !== "2.0" || typeof body.method !== "string") {
    return rpcErr(id, -32600, "Invalid Request: expected JSON-RPC 2.0", 400);
  }

  if (body.method === "initialize") {
    return rpcOk(id, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {
        tools: { listChanged: false },
      },
      serverInfo: {
        name: "slips-market-mcp",
        version: "2.0.0",
      },
    });
  }

  if (body.method === "notifications/initialized") {
    return NextResponse.json({}, { status: 202 });
  }

  if (body.method === "ping") {
    return rpcOk(id, {});
  }

  if (body.method === "tools/list") {
    return rpcOk(id, {
      tools: MCP_TOOLS,
    });
  }

  if (body.method === "tools/call") {
    const params = body.params ?? {};
    const toolName = typeof params.name === "string" ? params.name : "";
    const toolArgs =
      typeof params.arguments === "object" && params.arguments !== null
        ? (params.arguments as Record<string, unknown>)
        : {};

    try {
      if (toolName === "get_chain_status") {
        const status = await slipsProtocolAdapter.getChainStatus();
        return rpcOk(id, {
          content: [{ type: "text", text: JSON.stringify(status, null, 2) }],
          structuredContent: status,
          isError: false,
        });
      }

      if (toolName === "list_robinhood_stock_markets") {
        const markets = await slipsProtocolAdapter.getMarkets();
        return rpcOk(id, {
          content: [{ type: "text", text: JSON.stringify(markets, null, 2) }],
          structuredContent: markets,
          isError: false,
        });
      }

      if (toolName === "price_option_slip") {
        const validated = validateQuoteInput(toolArgs);
        if (!validated.ok) {
          return rpcOk(id, {
            content: [{ type: "text", text: validated.error }],
            isError: true,
          });
        }
        const quoteResp = await slipsProtocolAdapter.buildQuote(validated.data);
        const payload = {
          quote: quoteResp.quote,
          market: quoteResp.market,
          matchingOnChainTranche: quoteResp.matchingOnChainTranche,
          executionMode: quoteResp.executionMode,
          generatedAt: quoteResp.generatedAt,
        };
        return rpcOk(id, {
          content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
          structuredContent: payload,
          isError: false,
        });
      }

      if (toolName === "build_mint_calldata_preview") {
        const validated = validateQuoteInput(toolArgs);
        if (!validated.ok) {
          return rpcOk(id, {
            content: [{ type: "text", text: validated.error }],
            isError: true,
          });
        }
        const quoteResp = await slipsProtocolAdapter.buildQuote(validated.data);
        const payload = {
          slipTicker: quoteResp.quote.slipTicker,
          slipsMinted: quoteResp.quote.slipsMinted,
          pricePerSlip: quoteResp.quote.pricePerSlip,
          matchingOnChainTranche: quoteResp.matchingOnChainTranche,
          calldataPreview: quoteResp.calldataPreview,
          eip712Intent: quoteResp.eip712Intent,
          executionMode: quoteResp.executionMode,
          generatedAt: quoteResp.generatedAt,
        };
        return rpcOk(id, {
          content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
          structuredContent: payload,
          isError: false,
        });
      }

      return rpcErr(id, -32601, `Unknown tool: ${toolName}`);
    } catch (err) {
      const msg =
        err instanceof UpstreamUnavailableError || err instanceof Error
          ? err.message
          : "Tool execution failed";
      return rpcOk(id, {
        content: [{ type: "text", text: msg }],
        isError: true,
      });
    }
  }

  return rpcErr(id, -32601, `Method not found: ${body.method}`);
}
