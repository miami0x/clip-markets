import {
  createPublicClient,
  defineChain,
  encodeFunctionData,
  formatGwei,
  formatUnits,
  http,
  isAddress,
  parseUnits,
} from "viem";
import {
  CLIP_CONTRACTS,
  CLIP_FACTORY_ABI,
  ERC20_METADATA_ABI,
} from "@/lib/contracts/abis";
import {
  priceOptionSlip,
  resolveExpiryTimestamp,
} from "@/lib/pricing/blackScholes";
import type {
  ChainStatus,
  Eip712MintIntent,
  MarketsPayload,
  MintCalldataPreview,
  OptionQuote,
  OptionSide,
  OptionTrancheSpec,
  ProtocolAdapter,
  QuoteResponse,
  ReferenceTranche,
  UnderlyingMarket,
} from "@/lib/protocol/types";

export const ROBINHOOD_CHAIN_ID = 4663 as const;
export const ROBINHOOD_EXPLORER_URL = "https://robinhoodchain.blockscout.com";
export const ROBINHOOD_RPC_URL =
  process.env.ROBINHOOD_RPC_URL ?? "https://rpc.mainnet.chain.robinhood.com";

export const TRACKED_SYMBOLS = [
  "NVDA",
  "TSLA",
  "MSTR",
  "COIN",
  "SPY",
  "AAPL",
  "GOOGL",
  "AMD",
] as const;

export const DEFAULT_IV_BY_SYMBOL: Record<string, number> = {
  NVDA: 58,
  TSLA: 68,
  MSTR: 85,
  COIN: 72,
  SPY: 22,
  AAPL: 32,
  GOOGL: 36,
  AMD: 54,
};

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as const;

export const robinhoodChain = defineChain({
  id: ROBINHOOD_CHAIN_ID,
  name: "Robinhood Chain",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: [ROBINHOOD_RPC_URL] },
  },
  blockExplorers: {
    default: { name: "Blockscout", url: ROBINHOOD_EXPLORER_URL },
  },
  contracts: {
    multicall3: {
      address: "0xcA11bde05977b3631167028862bE2a173976CA11",
    },
  },
});

const publicClient = createPublicClient({
  chain: robinhoodChain,
  transport: http(ROBINHOOD_RPC_URL, {
    timeout: 8_000,
    retryCount: 1,
  }),
});

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const CHAIN_STATUS_TTL_MS = 10_000;
const MARKETS_TTL_MS = 18_000;

let chainStatusCache: CacheEntry<ChainStatus> | null = null;
let marketsCache: CacheEntry<MarketsPayload> | null = null;

interface DexScreenerPair {
  chainId?: string;
  dexId?: string;
  url?: string;
  pairAddress?: string;
  baseToken?: {
    address?: string;
    name?: string;
    symbol?: string;
  };
  quoteToken?: {
    address?: string;
    name?: string;
    symbol?: string;
  };
  priceUsd?: string;
  priceChange?: {
    h24?: number;
  };
  liquidity?: {
    usd?: number;
  };
  volume?: {
    h24?: number;
  };
}

interface DexScreenerSearchResponse {
  pairs?: DexScreenerPair[] | null;
}

function roundStrike(value: number): number {
  if (value >= 200) return Math.round(value / 5) * 5;
  if (value >= 50) return Math.round(value);
  return Math.round(value * 2) / 2;
}

function formatCompactSupply(raw: bigint, decimals: number): string {
  const num = Number(formatUnits(raw, decimals));
  if (!Number.isFinite(num)) return formatUnits(raw, decimals);
  if (num >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(2)}B`;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(2)}K`;
  return num.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

async function fetchDexScreenerSymbol(
  symbol: string
): Promise<{ pair: DexScreenerPair | null; reachable: boolean }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7_500);
  try {
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(symbol)}`,
      {
        signal: controller.signal,
        headers: { accept: "application/json" },
        cache: "no-store",
      }
    );
    if (!res.ok) {
      return { pair: null, reachable: false };
    }
    const data = (await res.json()) as DexScreenerSearchResponse;
    const pairs = Array.isArray(data.pairs) ? data.pairs : [];
    const targetUpper = symbol.toUpperCase();

    const matching = pairs.filter((pair) => {
      if (pair.chainId !== "robinhood") return false;
      const baseSym = pair.baseToken?.symbol?.trim().toUpperCase();
      if (baseSym !== targetUpper) return false;
      if (!pair.baseToken?.address || !isAddress(pair.baseToken.address)) {
        return false;
      }
      const priceNum = Number(pair.priceUsd);
      if (!Number.isFinite(priceNum) || priceNum <= 0) return false;
      return true;
    });

    if (matching.length === 0) {
      return { pair: null, reachable: true };
    }

    matching.sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));
    return { pair: matching[0], reachable: true };
  } catch {
    return { pair: null, reachable: false };
  } finally {
    clearTimeout(timer);
  }
}

interface OnChainTokenMeta {
  onChainSymbol: string | null;
  decimals: number | null;
  totalSupplyRaw: string | null;
  totalSupplyFormatted: string | null;
}

async function enrichTokensOnChain(
  addresses: `0x${string}`[]
): Promise<Map<string, OnChainTokenMeta>> {
  const resultMap = new Map<string, OnChainTokenMeta>();
  if (addresses.length === 0) return resultMap;

  // Attempt single batched multicall first; fall back to parallel readContract if multicall3 is absent.
  try {
    const contracts = addresses.flatMap((address) => [
      { address, abi: ERC20_METADATA_ABI, functionName: "symbol" as const },
      { address, abi: ERC20_METADATA_ABI, functionName: "decimals" as const },
      { address, abi: ERC20_METADATA_ABI, functionName: "totalSupply" as const },
    ]);

    const results = await publicClient.multicall({
      contracts,
      allowFailure: true,
    });

    let anySucceeded = false;
    for (let i = 0; i < addresses.length; i++) {
      const symRes = results[i * 3];
      const decRes = results[i * 3 + 1];
      const supRes = results[i * 3 + 2];

      const onChainSymbol =
        symRes?.status === "success" ? String(symRes.result) : null;
      const decimals =
        decRes?.status === "success" ? Number(decRes.result) : null;
      const supplyBigInt =
        supRes?.status === "success" ? (supRes.result as bigint) : null;

      if (onChainSymbol || decimals !== null || supplyBigInt !== null) {
        anySucceeded = true;
      }

      resultMap.set(addresses[i].toLowerCase(), {
        onChainSymbol,
        decimals,
        totalSupplyRaw: supplyBigInt !== null ? supplyBigInt.toString() : null,
        totalSupplyFormatted:
          supplyBigInt !== null && decimals !== null
            ? formatCompactSupply(supplyBigInt, decimals)
            : null,
      });
    }

    if (anySucceeded) {
      return resultMap;
    }
  } catch {
    // Fall through to parallel readContract
  }

  await Promise.all(
    addresses.map(async (address) => {
      const [symRes, decRes, supRes] = await Promise.allSettled([
        publicClient.readContract({
          address,
          abi: ERC20_METADATA_ABI,
          functionName: "symbol",
        }),
        publicClient.readContract({
          address,
          abi: ERC20_METADATA_ABI,
          functionName: "decimals",
        }),
        publicClient.readContract({
          address,
          abi: ERC20_METADATA_ABI,
          functionName: "totalSupply",
        }),
      ]);

      const onChainSymbol =
        symRes.status === "fulfilled" ? String(symRes.value) : null;
      const decimals =
        decRes.status === "fulfilled" ? Number(decRes.value) : null;
      const supplyBigInt =
        supRes.status === "fulfilled" ? (supRes.value as bigint) : null;

      resultMap.set(address.toLowerCase(), {
        onChainSymbol,
        decimals,
        totalSupplyRaw: supplyBigInt !== null ? supplyBigInt.toString() : null,
        totalSupplyFormatted:
          supplyBigInt !== null && decimals !== null
            ? formatCompactSupply(supplyBigInt, decimals)
            : null,
      });
    })
  );

  return resultMap;
}

function buildReferenceTranches(markets: UnderlyingMarket[]): ReferenceTranche[] {
  const bySymbol = new Map(markets.map((m) => [m.symbol, m]));
  const blueprint: Array<{
    symbol: string;
    side: OptionSide;
    strikeMult: number;
    expiryDays: number;
  }> = [
    { symbol: "NVDA", side: "call", strikeMult: 1.05, expiryDays: 30 },
    { symbol: "NVDA", side: "put", strikeMult: 0.95, expiryDays: 30 },
    { symbol: "TSLA", side: "call", strikeMult: 1.05, expiryDays: 30 },
    { symbol: "TSLA", side: "put", strikeMult: 0.95, expiryDays: 30 },
    { symbol: "MSTR", side: "call", strikeMult: 1.08, expiryDays: 30 },
    { symbol: "COIN", side: "call", strikeMult: 1.06, expiryDays: 30 },
    { symbol: "SPY", side: "call", strikeMult: 1.02, expiryDays: 30 },
    { symbol: "AAPL", side: "put", strikeMult: 0.96, expiryDays: 30 },
  ];

  const tranches: ReferenceTranche[] = [];
  for (const item of blueprint) {
    const market = bySymbol.get(item.symbol);
    if (!market) continue;
    const strike = roundStrike(market.priceUsd * item.strikeMult);
    const ivPct = DEFAULT_IV_BY_SYMBOL[market.symbol] ?? 45;
    const expiryTimestamp = resolveExpiryTimestamp(item.expiryDays);
    const quote = priceOptionSlip({
      symbol: market.symbol,
      spotUsd: market.priceUsd,
      side: item.side,
      strike,
      expiryDays: item.expiryDays,
      expiryTimestamp,
      ivPct,
      shares: 1,
    });

    tranches.push({
      id: `${market.symbol}-${item.side}-${strike}-${item.expiryDays}d`,
      symbol: market.symbol,
      underlyingAddress: market.address,
      side: item.side,
      spotUsd: market.priceUsd,
      strike,
      expiryDays: item.expiryDays,
      expiryTimestamp,
      expiryLabel: quote.expiryLabel,
      ivPct,
      shares: 1,
      slipTicker: quote.slipTicker,
      pricePerSlip: quote.pricePerSlip,
      premiumPerShare: quote.premiumPerShare,
      delta: quote.delta,
      breakeven: quote.breakeven,
    });
  }

  return tranches;
}

export class UpstreamUnavailableError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 503) {
    super(message);
    this.name = "UpstreamUnavailableError";
    this.statusCode = statusCode;
  }
}

export const clipProtocolAdapter: ProtocolAdapter = {
  async getChainStatus(): Promise<ChainStatus> {
    const now = Date.now();
    if (chainStatusCache && chainStatusCache.expiresAt > now) {
      return chainStatusCache.value;
    }

    const started = performance.now();
    try {
      const [block, gasPrice] = await Promise.all([
        publicClient.getBlock(),
        publicClient.getGasPrice(),
      ]);
      const latencyMs = Math.max(1, Math.round(performance.now() - started));
      const gasGweiRaw = Number(formatGwei(gasPrice));
      const gasPriceGwei =
        gasGweiRaw < 0.001
          ? gasGweiRaw.toFixed(6)
          : gasGweiRaw < 1
          ? gasGweiRaw.toFixed(4)
          : gasGweiRaw.toFixed(2);

      const status: ChainStatus = {
        chainId: ROBINHOOD_CHAIN_ID,
        networkName: "Robinhood Chain",
        rpcUrl: ROBINHOOD_RPC_URL,
        blockNumber: Number(block.number),
        blockTimestamp: Number(block.timestamp),
        gasPriceGwei,
        rpcLatencyMs: latencyMs,
        explorerBaseUrl: ROBINHOOD_EXPLORER_URL,
        status: "online",
        fetchedAt: new Date().toISOString(),
      };

      chainStatusCache = {
        value: status,
        expiresAt: now + CHAIN_STATUS_TTL_MS,
      };
      return status;
    } catch (err) {
      throw new UpstreamUnavailableError(
        `Robinhood Chain 4663 RPC unavailable: ${
          err instanceof Error ? err.message : "unknown RPC error"
        }`,
        502
      );
    }
  },

  async getMarkets(): Promise<MarketsPayload> {
    const now = Date.now();
    if (marketsCache && marketsCache.expiresAt > now) {
      return marketsCache.value;
    }

    const searchResults = await Promise.all(
      TRACKED_SYMBOLS.map(async (symbol) => ({
        symbol,
        ...(await fetchDexScreenerSymbol(symbol)),
      }))
    );

    const anyReachable = searchResults.some((r) => r.reachable);
    if (!anyReachable) {
      throw new UpstreamUnavailableError(
        "DexScreener upstream API is unreachable for Robinhood Chain (4663) pair discovery.",
        503
      );
    }

    const discovered = searchResults.filter(
      (r): r is { symbol: (typeof TRACKED_SYMBOLS)[number]; pair: DexScreenerPair; reachable: boolean } =>
        r.pair !== null
    );
    const unavailableSymbols = searchResults
      .filter((r) => r.pair === null)
      .map((r) => r.symbol);

    const tokenAddresses = discovered.map(
      (d) => d.pair.baseToken!.address as `0x${string}`
    );
    const onChainMeta = await enrichTokensOnChain(tokenAddresses);
    const fetchedAt = new Date().toISOString();

    const markets: UnderlyingMarket[] = discovered.map(({ symbol, pair }) => {
      const address = pair.baseToken!.address as `0x${string}`;
      const meta = onChainMeta.get(address.toLowerCase());
      return {
        symbol,
        name: pair.baseToken?.name || `${symbol} Tokenized Stock`,
        address,
        quoteSymbol: pair.quoteToken?.symbol || "USD",
        dexId: pair.dexId || "dex",
        pairAddress: pair.pairAddress || "",
        pairUrl:
          pair.url ||
          `https://dexscreener.com/robinhood/${pair.pairAddress ?? address}`,
        blockscoutTokenUrl: `${ROBINHOOD_EXPLORER_URL}/token/${address}`,
        priceUsd: Number(pair.priceUsd),
        priceChange24h:
          typeof pair.priceChange?.h24 === "number" ? pair.priceChange.h24 : null,
        liquidityUsd: pair.liquidity?.usd ?? 0,
        volume24h: pair.volume?.h24 ?? 0,
        onChainSymbol: meta?.onChainSymbol ?? null,
        decimals: meta?.decimals ?? null,
        totalSupplyRaw: meta?.totalSupplyRaw ?? null,
        totalSupplyFormatted: meta?.totalSupplyFormatted ?? null,
        status: "live",
        updatedAt: fetchedAt,
      };
    });

    const payload: MarketsPayload = {
      chainId: ROBINHOOD_CHAIN_ID,
      markets,
      unavailableSymbols,
      referenceTranches: buildReferenceTranches(markets),
      fetchedAt,
    };

    // PHASE 2: Merge active on-chain ClipFactory tranches indexed via Neon/Drizzle here.
    marketsCache = {
      value: payload,
      expiresAt: now + MARKETS_TTL_MS,
    };
    return payload;
  },

  buildMintCalldata(spec: OptionTrancheSpec): MintCalldataPreview {
    const strikeE8 = BigInt(Math.round(spec.strike * 1e8));
    const expiry = BigInt(spec.expiryTimestamp);
    const shareAmount = parseUnits(spec.shares.toFixed(6), 18);

    const calldata = encodeFunctionData({
      abi: CLIP_FACTORY_ABI,
      functionName: "mintTranche",
      args: [
        spec.underlyingAddress,
        spec.side === "call",
        strikeE8,
        expiry,
        shareAmount,
      ],
    });

    // PHASE 2: When CLIP_CONTRACTS.clipFactory is deployed, switch executionMode to "phase-2-live-onchain"
    // and broadcast via walletClient.writeContract(...) or eth_sendTransaction.
    const target = CLIP_CONTRACTS.clipFactory;
    return {
      chainId: ROBINHOOD_CHAIN_ID,
      target,
      targetLabel: target
        ? `ClipFactory (${target})`
        : "Pending Phase 2 ClipFactory.sol deployment on 4663",
      functionName: "mintTranche",
      signature:
        "mintTranche(address underlying, bool isCall, uint256 strikeE8, uint64 expiry, uint256 shareAmount)",
      args: {
        underlying: spec.underlyingAddress,
        isCall: spec.side === "call",
        strikeE8: strikeE8.toString(),
        expiry: expiry.toString(),
        shareAmount: shareAmount.toString(),
      },
      calldata,
      executionMode: target ? "phase-2-live-onchain" : "phase-1-dry-run-calldata",
    };
  },

  buildEip712Intent(spec: OptionTrancheSpec, quote: OptionQuote): Eip712MintIntent {
    const strikeE8 = BigInt(Math.round(spec.strike * 1e8)).toString();
    const shareAmountWei = parseUnits(spec.shares.toFixed(6), 18).toString();
    const quotedSlipPriceE8 = BigInt(
      Math.max(1, Math.round(quote.pricePerSlip * 1e8))
    ).toString();
    const ivBps = Math.round(spec.ivPct * 100).toString();
    const nowSec = Math.floor(Date.now() / 1000);

    // PHASE 2: Replace verifyingContract fallback with deployed ClipFactory.sol address
    // and submit signed intents to the Phase 2 relayer / Neon orderbook index.
    return {
      domain: {
        name: "Clip Markets",
        version: "1",
        chainId: ROBINHOOD_CHAIN_ID,
        verifyingContract: CLIP_CONTRACTS.clipFactory ?? ZERO_ADDRESS,
      },
      primaryType: "MintIntent",
      types: {
        EIP712Domain: [
          { name: "name", type: "string" },
          { name: "version", type: "string" },
          { name: "chainId", type: "uint256" },
          { name: "verifyingContract", type: "address" },
        ],
        MintIntent: [
          { name: "underlying", type: "address" },
          { name: "symbol", type: "string" },
          { name: "isCall", type: "bool" },
          { name: "strikeE8", type: "uint256" },
          { name: "expiry", type: "uint64" },
          { name: "shareAmountWei", type: "uint256" },
          { name: "slipsMinted", type: "uint256" },
          { name: "slipTicker", type: "string" },
          { name: "quotedSlipPriceE8", type: "uint256" },
          { name: "ivBps", type: "uint256" },
          { name: "nonce", type: "uint256" },
          { name: "deadline", type: "uint64" },
        ],
      },
      message: {
        underlying: spec.underlyingAddress,
        symbol: spec.symbol,
        isCall: spec.side === "call",
        strikeE8,
        expiry: String(spec.expiryTimestamp),
        shareAmountWei,
        slipsMinted: String(quote.slipsMinted),
        slipTicker: quote.slipTicker,
        quotedSlipPriceE8,
        ivBps,
        nonce: String(nowSec),
        deadline: String(nowSec + 900),
      },
    };
  },

  async buildQuote(input): Promise<QuoteResponse> {
    const cleanSymbol = input.symbol.trim().toUpperCase();
    let market: UnderlyingMarket | null = null;
    let resolvedSpot = input.spotUsd;

    try {
      const marketsData = await this.getMarkets();
      market =
        marketsData.markets.find(
          (m) => m.symbol.toUpperCase() === cleanSymbol
        ) ?? null;
      if (resolvedSpot === undefined && market) {
        resolvedSpot = market.priceUsd;
      }
    } catch (err) {
      if (resolvedSpot === undefined) {
        throw err;
      }
    }

    if (
      resolvedSpot === undefined ||
      !Number.isFinite(resolvedSpot) ||
      resolvedSpot <= 0
    ) {
      throw new UpstreamUnavailableError(
        `No live Robinhood Chain (4663) spot price found for ${cleanSymbol}.`,
        404
      );
    }

    const underlyingAddress: `0x${string}` = market?.address ?? ZERO_ADDRESS;
    const expiryTimestamp = resolveExpiryTimestamp(input.expiryDays);

    const spec: OptionTrancheSpec = {
      symbol: cleanSymbol,
      underlyingAddress,
      spotUsd: resolvedSpot,
      side: input.side,
      strike: input.strike,
      expiryDays: input.expiryDays,
      expiryTimestamp,
      ivPct: input.ivPct,
      shares: input.shares,
    };

    const quote = priceOptionSlip({
      symbol: spec.symbol,
      spotUsd: spec.spotUsd,
      side: spec.side,
      strike: spec.strike,
      expiryDays: spec.expiryDays,
      expiryTimestamp: spec.expiryTimestamp,
      ivPct: spec.ivPct,
      shares: spec.shares,
    });

    const calldataPreview = this.buildMintCalldata(spec);
    const eip712Intent = this.buildEip712Intent(spec, quote);

    return {
      quote,
      market,
      calldataPreview,
      eip712Intent,
      generatedAt: new Date().toISOString(),
    };
  },
};
