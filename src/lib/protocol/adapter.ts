import {
  createPublicClient,
  defineChain,
  encodeFunctionData,
  formatGwei,
  formatUnits,
  http,
  parseUnits,
} from "viem";
import {
  ERC20_ABI,
  ERC20_METADATA_ABI,
  SLIPS_CONTRACTS,
  SLIPS_FACTORY_ABI,
  SLIPS_STAKING_ABI,
  SLIPS_VAULT_ABI,
  UNISWAP_V3_POOL_ABI,
} from "@/lib/contracts/abis";
import {
  formatExpiryShort,
  formatSlipTicker,
  formatTrancheName,
  isSameTrancheWindow,
  priceOptionSlip,
  resolveExpiryTimestamp,
} from "@/lib/pricing/blackScholes";
import type {
  ChainStatus,
  Eip712MintIntent,
  MarketsPayload,
  MintCalldataPreview,
  OnChainTranche,
  OptionQuote,
  OptionSide,
  OptionTrancheSpec,
  ProtocolAdapter,
  QuoteResponse,
  ReferenceTranche,
  StakingDiscountTier,
  UnderlyingMarket,
  VaultProtocolSnapshot,
} from "@/lib/protocol/types";

export const INK_CHAIN_ID = 57073 as const;
export const INK_EXPLORER_URL = "https://explorer.inkonchain.com";
export const INK_RPC_URL =
  process.env.INK_RPC_URL ?? "https://rpc-gel.inkonchain.com";

export const TRACKED_SYMBOLS = ["NVDA", "TSLA", "SPY"] as const;

export const DEFAULT_IV_BY_SYMBOL: Record<string, number> = {
  NVDA: 58,
  TSLA: 68,
  SPY: 22,
};

interface InkXStockSpec {
  symbol: (typeof TRACKED_SYMBOLS)[number];
  xStockSymbol: string;
  name: string;
  token: `0x${string}`;
  v3Pool: `0x${string}`;
  poolFee: number;
}

export const INK_XSTOCK_SPECS: readonly InkXStockSpec[] = [
  SLIPS_CONTRACTS.underlyings.NVDA,
  SLIPS_CONTRACTS.underlyings.TSLA,
  SLIPS_CONTRACTS.underlyings.SPY,
];

const XSTOCK_ALIAS_TO_TICKER: Record<string, string> = {
  NVDA: "NVDA",
  WNVDAX: "NVDA",
  NVDAX: "NVDA",
  TSLA: "TSLA",
  WTSLAX: "TSLA",
  TSLAX: "TSLA",
  SPY: "SPY",
  WSPYX: "SPY",
  SPYX: "SPY",
};

export function normalizeUnderlyingTicker(raw: string): string {
  const upper = raw.trim().toUpperCase();
  return XSTOCK_ALIAS_TO_TICKER[upper] ?? upper;
}

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as const;
const Q96 = 2 ** 96;

export const inkChain = defineChain({
  id: INK_CHAIN_ID,
  name: "Ink Mainnet",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: [INK_RPC_URL] },
  },
  blockExplorers: {
    default: { name: "Blockscout", url: INK_EXPLORER_URL },
  },
  contracts: {
    multicall3: {
      address: "0xcA11bde05977b3631167028862bE2a173976CA11",
    },
  },
});

const publicClient = createPublicClient({
  chain: inkChain,
  transport: http(INK_RPC_URL, {
    timeout: 8_000,
    retryCount: 1,
  }),
});

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const CHAIN_STATUS_TTL_MS = 10_000;
const MARKETS_TTL_MS = 15_000;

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

interface DexScreenerResponse {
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

function extractUnderlyingFromSlipSymbol(slipSymbol: string): string {
  // e.g. "cNVDA-145C" -> "NVDA", "pTSLA-370P" -> "TSLA", "cSPY-760C" -> "SPY"
  const head = slipSymbol.split("-")[0] ?? slipSymbol;
  if (head.length > 1 && (head[0] === "c" || head[0] === "p")) {
    return normalizeUnderlyingTicker(head.slice(1));
  }
  return normalizeUnderlyingTicker(head);
}

function defaultMaxPayoutUsd(
  spotUsd: number,
  strikeUsd: number,
  isCall: boolean
): number {
  if (isCall) {
    return Math.max(10, Math.round(Math.max(spotUsd, strikeUsd) * 0.35));
  }
  return Math.max(
    10,
    Math.round(Math.min(strikeUsd, Math.max(spotUsd, strikeUsd) * 0.35))
  );
}

/**
 * Compute USD spot price per 1 xStock from a Uniswap V3 pool's slot0.sqrtPriceX96,
 * respecting token0/token1 ordering and exact on-chain decimals (18 dec xStock vs 6 dec quote).
 * Uses the read-only V3 pool oracle quote token (SLIPS_CONTRACTS.v3OracleQuoteUsd).
 */
function computeV3OracleSpotPrice({
  sqrtPriceX96,
  token0,
  token1,
  xStockAddress,
  xStockDecimals,
  oracleQuoteAddress,
  oracleQuoteDecimals,
}: {
  sqrtPriceX96: bigint;
  token0: `0x${string}`;
  token1: `0x${string}`;
  xStockAddress: `0x${string}`;
  xStockDecimals: number;
  oracleQuoteAddress: `0x${string}`;
  oracleQuoteDecimals: number;
}): number | null {
  if (sqrtPriceX96 <= BigInt(0)) return null;
  const ratio = Number(sqrtPriceX96) / Q96;
  const rawPrice1Per0 = ratio * ratio;
  if (!Number.isFinite(rawPrice1Per0) || rawPrice1Per0 <= 0) return null;

  const t0 = token0.toLowerCase();
  const t1 = token1.toLowerCase();
  const xAddr = xStockAddress.toLowerCase();
  const qAddr = oracleQuoteAddress.toLowerCase();

  if (t0 === xAddr && t1 === qAddr) {
    const price =
      rawPrice1Per0 * Math.pow(10, xStockDecimals - oracleQuoteDecimals);
    return Number.isFinite(price) && price > 0 ? price : null;
  }

  if (t0 === qAddr && t1 === xAddr) {
    const xStockPerQuote =
      rawPrice1Per0 * Math.pow(10, oracleQuoteDecimals - xStockDecimals);
    if (!Number.isFinite(xStockPerQuote) || xStockPerQuote <= 0) return null;
    const price = 1 / xStockPerQuote;
    return Number.isFinite(price) && price > 0 ? price : null;
  }

  return null;
}

async function fetchDexScreenerInkMetrics(
  tokenAddresses: `0x${string}`[]
): Promise<Map<string, DexScreenerPair>> {
  const byToken = new Map<string, DexScreenerPair>();
  if (tokenAddresses.length === 0) return byToken;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  try {
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/tokens/${tokenAddresses.join(",")}`,
      {
        signal: controller.signal,
        headers: { accept: "application/json" },
        cache: "no-store",
      }
    );
    if (!res.ok) return byToken;
    const data = (await res.json()) as DexScreenerResponse;
    const pairs = Array.isArray(data.pairs) ? data.pairs : [];

    for (const pair of pairs) {
      if (pair.chainId !== "ink") continue;
      const baseAddr = pair.baseToken?.address?.toLowerCase();
      if (!baseAddr) continue;
      const prev = byToken.get(baseAddr);
      if (
        !prev ||
        (pair.liquidity?.usd ?? 0) > (prev.liquidity?.usd ?? 0)
      ) {
        byToken.set(baseAddr, pair);
      }
    }
  } catch {
    // Optional enrichment only; on-chain V3 pool state is authoritative
  } finally {
    clearTimeout(timer);
  }
  return byToken;
}

async function fetchLiveInkXStockMarkets(): Promise<{
  markets: UnderlyingMarket[];
  unavailableSymbols: string[];
}> {
  // Read-only V3 pool USD quote token (6 dec) for spot price oracle discovery ONLY
  const oracleQuoteAddr = SLIPS_CONTRACTS.v3OracleQuoteUsd;
  const contracts = INK_XSTOCK_SPECS.flatMap((spec) => [
    {
      address: spec.v3Pool,
      abi: UNISWAP_V3_POOL_ABI,
      functionName: "slot0" as const,
    },
    {
      address: spec.v3Pool,
      abi: UNISWAP_V3_POOL_ABI,
      functionName: "token0" as const,
    },
    {
      address: spec.v3Pool,
      abi: UNISWAP_V3_POOL_ABI,
      functionName: "token1" as const,
    },
    {
      address: spec.token,
      abi: ERC20_METADATA_ABI,
      functionName: "symbol" as const,
    },
    {
      address: spec.token,
      abi: ERC20_METADATA_ABI,
      functionName: "decimals" as const,
    },
    {
      address: spec.token,
      abi: ERC20_METADATA_ABI,
      functionName: "totalSupply" as const,
    },
    {
      address: spec.token,
      abi: ERC20_ABI,
      functionName: "balanceOf" as const,
      args: [spec.v3Pool] as const,
    },
    {
      address: oracleQuoteAddr,
      abi: ERC20_ABI,
      functionName: "balanceOf" as const,
      args: [spec.v3Pool] as const,
    },
  ]);

  const [mcResults, dexMetrics] = await Promise.all([
    publicClient.multicall({
      contracts,
      allowFailure: true,
    }),
    fetchDexScreenerInkMetrics(INK_XSTOCK_SPECS.map((s) => s.token)),
  ]);

  const fetchedAt = new Date().toISOString();
  const markets: UnderlyingMarket[] = [];
  const unavailableSymbols: string[] = [];

  for (let i = 0; i < INK_XSTOCK_SPECS.length; i++) {
    const spec = INK_XSTOCK_SPECS[i];
    const base = i * 8;
    const slot0Res = mcResults[base];
    const token0Res = mcResults[base + 1];
    const token1Res = mcResults[base + 2];
    const symRes = mcResults[base + 3];
    const decRes = mcResults[base + 4];
    const supRes = mcResults[base + 5];
    const xBalRes = mcResults[base + 6];
    const uBalRes = mcResults[base + 7];

    if (
      slot0Res?.status !== "success" ||
      token0Res?.status !== "success" ||
      token1Res?.status !== "success"
    ) {
      unavailableSymbols.push(spec.symbol);
      continue;
    }

    const slot0 = slot0Res.result as readonly [
      bigint,
      number,
      number,
      number,
      number,
      number,
      boolean,
    ];
    const token0 = token0Res.result as `0x${string}`;
    const token1 = token1Res.result as `0x${string}`;
    const onChainSymbol =
      symRes?.status === "success" ? String(symRes.result) : spec.xStockSymbol;
    const decimals =
      decRes?.status === "success" ? Number(decRes.result) : 18;
    const supplyBigInt =
      supRes?.status === "success" ? (supRes.result as bigint) : null;

    const spotUsd = computeV3OracleSpotPrice({
      sqrtPriceX96: slot0[0],
      token0,
      token1,
      xStockAddress: spec.token,
      xStockDecimals: decimals,
      oracleQuoteAddress: oracleQuoteAddr,
      oracleQuoteDecimals: 6,
    });

    if (spotUsd === null) {
      unavailableSymbols.push(spec.symbol);
      continue;
    }

    const xPoolBal =
      xBalRes?.status === "success"
        ? Number(formatUnits(xBalRes.result as bigint, decimals))
        : 0;
    const quotePoolBal =
      uBalRes?.status === "success"
        ? Number(formatUnits(uBalRes.result as bigint, 6))
        : 0;
    const onChainLiquidityUsd = quotePoolBal + xPoolBal * spotUsd;

    const dex = dexMetrics.get(spec.token.toLowerCase());
    const liquidityUsd =
      onChainLiquidityUsd > 0
        ? onChainLiquidityUsd
        : dex?.liquidity?.usd ?? 0;

    markets.push({
      symbol: spec.symbol,
      name: spec.name,
      address: spec.token,
      quoteSymbol: "USD",
      dexId: "uniswap-v3",
      pairAddress: spec.v3Pool,
      pairUrl:
        dex?.url || `${INK_EXPLORER_URL}/address/${spec.v3Pool}`,
      blockscoutTokenUrl: `${INK_EXPLORER_URL}/token/${spec.token}`,
      priceUsd: spotUsd,
      priceChange24h:
        typeof dex?.priceChange?.h24 === "number"
          ? dex.priceChange.h24
          : null,
      liquidityUsd,
      volume24h: dex?.volume?.h24 ?? 0,
      onChainSymbol,
      decimals,
      totalSupplyRaw: supplyBigInt !== null ? supplyBigInt.toString() : null,
      totalSupplyFormatted:
        supplyBigInt !== null
          ? formatCompactSupply(supplyBigInt, decimals)
          : null,
      status: "live",
      updatedAt: fetchedAt,
    });
  }

  return { markets, unavailableSymbols };
}

interface RawTrancheTuple {
  trancheId: `0x${string}`;
  slipToken: `0x${string}`;
  underlying: `0x${string}`;
  creator: `0x${string}`;
  symbol: string;
  isCall: boolean;
  strikeE8: bigint;
  expiry: bigint;
  maxPayoutPerShareE6: bigint;
  markPricePerSlipE8: bigint;
  spotPriceE8: bigint;
  quoteUpdatedAt: bigint;
  vaultSoldSlips: bigint;
  vaultReservedUsdg: bigint;
  writerMintedSlips: bigint;
  settled: boolean;
  settlementSpotE8: bigint;
  payoutPerShareE6: bigint;
  exercisePoolUsdg: bigint;
  vaultEnabled: boolean;
}

async function fetchLiveProtocolOnChain(
  marketsByAddress: Map<string, UnderlyingMarket>
): Promise<{
  onChainTranches: OnChainTranche[];
  vaultSnapshot: VaultProtocolSnapshot | null;
}> {
  try {
    const [trancheIds, vaultMulticall] = await Promise.all([
      publicClient.readContract({
        address: SLIPS_CONTRACTS.slipsFactory,
        abi: SLIPS_FACTORY_ABI,
        functionName: "getAllTrancheIds",
      }),
      publicClient.multicall({
        allowFailure: true,
        contracts: [
          {
            address: SLIPS_CONTRACTS.slipsVault,
            abi: SLIPS_VAULT_ABI,
            functionName: "totalVaultUsdg",
          },
          {
            address: SLIPS_CONTRACTS.slipsVault,
            abi: SLIPS_VAULT_ABI,
            functionName: "availableLiquidity",
          },
          {
            address: SLIPS_CONTRACTS.slipsVault,
            abi: SLIPS_VAULT_ABI,
            functionName: "totalVaultReservedUsdg",
          },
          {
            address: SLIPS_CONTRACTS.slipsVault,
            abi: SLIPS_VAULT_ABI,
            functionName: "totalWriterCollateralUsdg",
          },
          {
            address: SLIPS_CONTRACTS.slipsVault,
            abi: SLIPS_VAULT_ABI,
            functionName: "totalUnclaimedCreatorFees",
          },
          {
            address: SLIPS_CONTRACTS.slipsVault,
            abi: SLIPS_VAULT_ABI,
            functionName: "totalExercisePoolsUsdg",
          },
          {
            address: SLIPS_CONTRACTS.slipsVault,
            abi: SLIPS_VAULT_ABI,
            functionName: "protocolFeeBps",
          },
          {
            address: SLIPS_CONTRACTS.slipsVault,
            abi: SLIPS_VAULT_ABI,
            functionName: "creatorFeeShareBps",
          },
          {
            address: SLIPS_CONTRACTS.slipsVault,
            abi: SLIPS_VAULT_ABI,
            functionName: "cashOutSpreadBps",
          },
          {
            address: SLIPS_CONTRACTS.slipsVault,
            abi: SLIPS_VAULT_ABI,
            functionName: "maxQuoteAge",
          },
          {
            address: SLIPS_CONTRACTS.slipsVault,
            abi: SLIPS_VAULT_ABI,
            functionName: "wethUsdgPoolFee",
          },
          {
            address: SLIPS_CONTRACTS.slipsVault,
            abi: SLIPS_VAULT_ABI,
            functionName: "maxTrancheUtilizationBps",
          },
          {
            address: SLIPS_CONTRACTS.slipsVault,
            abi: SLIPS_VAULT_ABI,
            functionName: "maxSingleBuyUsdg",
          },
          {
            address: SLIPS_CONTRACTS.slipsVault,
            abi: SLIPS_VAULT_ABI,
            functionName: "cashOutCooldown",
          },
          {
            address: SLIPS_CONTRACTS.slipsStaking,
            abi: SLIPS_STAKING_ABI,
            functionName: "stakingToken",
          },
          {
            address: SLIPS_CONTRACTS.slipsStaking,
            abi: SLIPS_STAKING_ABI,
            functionName: "totalStaked",
          },
          {
            address: SLIPS_CONTRACTS.slipsStaking,
            abi: SLIPS_STAKING_ABI,
            functionName: "totalFeesDistributed",
          },
          {
            address: SLIPS_CONTRACTS.slipsStaking,
            abi: SLIPS_STAKING_ABI,
            functionName: "undistributedRewards",
          },
          {
            address: SLIPS_CONTRACTS.slipsStaking,
            abi: SLIPS_STAKING_ABI,
            functionName: "dripDuration",
          },
          {
            address: SLIPS_CONTRACTS.slipsStaking,
            abi: SLIPS_STAKING_ABI,
            functionName: "getDiscountTiers",
          },
        ],
      }),
    ]);

    const getBigInt = (idx: number): bigint =>
      vaultMulticall[idx]?.status === "success"
        ? (vaultMulticall[idx].result as bigint)
        : BigInt(0);
    const getNumber = (idx: number, fallback: number): number =>
      vaultMulticall[idx]?.status === "success"
        ? Number(vaultMulticall[idx].result)
        : fallback;

    const rawStakingToken =
      vaultMulticall[14]?.status === "success"
        ? (vaultMulticall[14].result as `0x${string}`)
        : ZERO_ADDRESS;

    const stakingToken =
      rawStakingToken.toLowerCase() === ZERO_ADDRESS
        ? null
        : rawStakingToken;

    const rawTiers =
      vaultMulticall[19]?.status === "success"
        ? (vaultMulticall[19].result as ReadonlyArray<{
            minStake: bigint;
            discountPct: number;
          }>)
        : [];

    const discountTiers: StakingDiscountTier[] =
      rawTiers.length > 0
        ? rawTiers.map((t) => ({
            minStakeTokens: Number(formatUnits(t.minStake, 18)),
            minStakeRaw: t.minStake.toString(),
            discountPct: Number(t.discountPct),
          }))
        : [
            {
              minStakeTokens: 1_000_000,
              minStakeRaw: "1000000000000000000000000",
              discountPct: 15,
            },
            {
              minStakeTokens: 5_000_000,
              minStakeRaw: "5000000000000000000000000",
              discountPct: 30,
            },
            {
              minStakeTokens: 10_000_000,
              minStakeRaw: "10000000000000000000000000",
              discountPct: 50,
            },
          ];

    const ids = Array.isArray(trancheIds) ? trancheIds : [];
    const onChainTranches: OnChainTranche[] = [];

    if (ids.length > 0) {
      const trancheCalls = ids.flatMap((id) => [
        {
          address: SLIPS_CONTRACTS.slipsVault,
          abi: SLIPS_VAULT_ABI,
          functionName: "getTranche" as const,
          args: [id] as const,
        },
        {
          address: SLIPS_CONTRACTS.slipsVault,
          abi: SLIPS_VAULT_ABI,
          functionName: "maxBuyableUsdg" as const,
          args: [id] as const,
        },
      ]);

      const trancheResults = await publicClient.multicall({
        allowFailure: true,
        contracts: trancheCalls,
      });

      const nowSec = Math.floor(Date.now() / 1000);
      for (let i = 0; i < ids.length; i++) {
        const res = trancheResults[i * 2];
        const maxBuyRes = trancheResults[i * 2 + 1];
        if (!res || res.status !== "success") continue;
        const raw = res.result as unknown as RawTrancheTuple;
        if (!raw || raw.slipToken.toLowerCase() === ZERO_ADDRESS) continue;

        const maxBuyableRaw =
          maxBuyRes && maxBuyRes.status === "success"
            ? (maxBuyRes.result as bigint)
            : BigInt(0);

        const market = marketsByAddress.get(raw.underlying.toLowerCase());
        const underlyingSymbol =
          market?.symbol ?? extractUnderlyingFromSlipSymbol(raw.symbol);
        const side: OptionSide = raw.isCall ? "call" : "put";
        const strikeUsd = Number(raw.strikeE8) / 1e8;
        const onChainSpotUsd = Number(raw.spotPriceE8) / 1e8;
        const spotUsd = market?.priceUsd ?? onChainSpotUsd;
        const markPricePerSlipUsd = Number(raw.markPricePerSlipE8) / 1e8;
        const maxPayoutPerShareUsd = Number(raw.maxPayoutPerShareE6) / 1e6;
        const expiryTimestamp = Number(raw.expiry);
        const expiryDays = Math.max(
          1,
          Math.round((expiryTimestamp - nowSec) / 86_400)
        );
        const ivPct = DEFAULT_IV_BY_SYMBOL[underlyingSymbol] ?? 55;

        const bs = priceOptionSlip({
          symbol: underlyingSymbol,
          spotUsd: spotUsd > 0 ? spotUsd : strikeUsd,
          side,
          strike: strikeUsd,
          expiryDays,
          expiryTimestamp,
          ivPct,
          shares: 1,
        });

        onChainTranches.push({
          trancheId: raw.trancheId,
          slipToken: raw.slipToken,
          underlying: raw.underlying,
          creator: raw.creator,
          symbol: raw.symbol,
          underlyingSymbol,
          isCall: raw.isCall,
          side,
          strikeUsd,
          strikeE8: raw.strikeE8.toString(),
          expiryTimestamp,
          expiryDays,
          expiryLabel: formatExpiryShort(expiryTimestamp),
          maxPayoutPerShareUsd,
          maxPayoutPerShareE6: raw.maxPayoutPerShareE6.toString(),
          markPricePerSlipUsd,
          markPricePerSlipE8: raw.markPricePerSlipE8.toString(),
          onChainSpotUsd,
          spotUsd,
          quoteUpdatedAt: Number(raw.quoteUpdatedAt),
          vaultSoldSlips: Number(formatUnits(raw.vaultSoldSlips, 18)),
          vaultSoldSlipsRaw: raw.vaultSoldSlips.toString(),
          vaultReservedUsdt0: Number(formatUnits(raw.vaultReservedUsdg, 6)),
          writerMintedSlips: Number(formatUnits(raw.writerMintedSlips, 18)),
          settled: raw.settled,
          settlementSpotUsd: Number(raw.settlementSpotE8) / 1e8,
          payoutPerShareUsd: Number(raw.payoutPerShareE6) / 1e6,
          exercisePoolUsdt0: Number(formatUnits(raw.exercisePoolUsdg, 6)),
          vaultEnabled: Boolean(raw.vaultEnabled),
          maxBuyableUsdt0: Number(formatUnits(maxBuyableRaw, 6)),
          maxBuyableUsdt0Raw: maxBuyableRaw.toString(),
          ivPct,
          delta: bs.delta,
          breakeven:
            side === "call"
              ? strikeUsd + markPricePerSlipUsd * 1000
              : Math.max(0, strikeUsd - markPricePerSlipUsd * 1000),
          blockscoutTokenUrl: `${INK_EXPLORER_URL}/token/${raw.slipToken}`,
        });
      }
    }

    const totalStakedRaw = getBigInt(15);
    const maxSingleBuyRaw =
      vaultMulticall[12]?.status === "success"
        ? (vaultMulticall[12].result as bigint)
        : BigInt(50_000_000);

    const vaultSnapshot: VaultProtocolSnapshot = {
      vaultBackingUsdt0: Number(formatUnits(getBigInt(0), 6)),
      availableLiquidityUsdt0: Number(formatUnits(getBigInt(1), 6)),
      totalVaultReservedUsdt0: Number(formatUnits(getBigInt(2), 6)),
      totalWriterCollateralUsdt0: Number(formatUnits(getBigInt(3), 6)),
      totalUnclaimedCreatorFeesUsdt0: Number(formatUnits(getBigInt(4), 6)),
      totalExercisePoolsUsdt0: Number(formatUnits(getBigInt(5), 6)),
      protocolFeeBps: getNumber(6, 40),
      creatorFeeShareBps: getNumber(7, 2500),
      cashOutSpreadBps: getNumber(8, 400),
      maxTrancheUtilizationBps: getNumber(11, 3500),
      maxSingleBuyUsdt0: Number(formatUnits(maxSingleBuyRaw, 6)),
      cashOutCooldownSec: getNumber(13, 900),
      maxQuoteAge: getNumber(9, 1800),
      wethSettlementPoolFee: getNumber(10, 100),
      wethPriceUsd: null,
      activeTrancheCount: onChainTranches.length,
      stakingToken,
      totalStakedRaw: totalStakedRaw.toString(),
      totalStakedFormatted: Number(formatUnits(totalStakedRaw, 18)),
      totalFeesDistributedUsdt0: Number(formatUnits(getBigInt(16), 6)),
      undistributedRewardsUsdt0: Number(formatUnits(getBigInt(17), 6)),
      dripDurationSec: getNumber(18, 7 * 86_400),
      discountTiers,
    };

    return { onChainTranches, vaultSnapshot };
  } catch {
    return { onChainTranches: [], vaultSnapshot: null };
  }
}

function buildReferenceTranches(
  markets: UnderlyingMarket[],
  onChainTranches: OnChainTranche[]
): ReferenceTranche[] {
  const tranches: ReferenceTranche[] = [];
  const seenKeys = new Set<string>();

  // 1. Live on-chain Ink 57073 canonical tranches always lead the board
  for (const live of onChainTranches) {
    const key = `${live.underlyingSymbol}-${live.side}`;
    seenKeys.add(key);
    tranches.push({
      id: live.trancheId,
      trancheId: live.trancheId,
      slipToken: live.slipToken,
      isLiveOnChain: true,
      maxPayoutPerShareUsd: live.maxPayoutPerShareUsd,
      vaultSoldSlips: live.vaultSoldSlips,
      settled: live.settled,
      quoteUpdatedAt: live.quoteUpdatedAt,
      vaultEnabled: live.vaultEnabled,
      maxBuyableUsdt0: live.maxBuyableUsdt0,
      symbol: live.underlyingSymbol,
      underlyingAddress: live.underlying,
      side: live.side,
      spotUsd: live.spotUsd,
      strike: live.strikeUsd,
      expiryDays: live.expiryDays,
      expiryTimestamp: live.expiryTimestamp,
      expiryLabel: live.expiryLabel,
      ivPct: live.ivPct,
      shares: 1,
      slipTicker: live.symbol,
      pricePerSlip: live.markPricePerSlipUsd,
      premiumPerShare: live.markPricePerSlipUsd * 1000,
      delta: live.delta,
      breakeven: live.breakeven,
    });
  }

  // 2. Supplement with permissionlessly-deployable Ink xStock option blueprints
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
    { symbol: "SPY", side: "call", strikeMult: 1.03, expiryDays: 30 },
    { symbol: "SPY", side: "put", strikeMult: 0.96, expiryDays: 30 },
  ];

  for (const item of blueprint) {
    const key = `${item.symbol}-${item.side}`;
    if (seenKeys.has(key)) continue;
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
      isLiveOnChain: false,
      maxPayoutPerShareUsd: defaultMaxPayoutUsd(
        market.priceUsd,
        strike,
        item.side === "call"
      ),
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

export const slipsProtocolAdapter: ProtocolAdapter = {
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
        chainId: INK_CHAIN_ID,
        networkName: "Ink Mainnet",
        rpcUrl: INK_RPC_URL,
        blockNumber: Number(block.number),
        blockTimestamp: Number(block.timestamp),
        gasPriceGwei,
        rpcLatencyMs: latencyMs,
        explorerBaseUrl: INK_EXPLORER_URL,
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
        `Ink Mainnet (57073) RPC unavailable: ${
          err instanceof Error ? err.message : "unknown RPC error"
        }`,
        502
      );
    }
  },

  async getVaultSnapshot(): Promise<VaultProtocolSnapshot | null> {
    const { vaultSnapshot } = await fetchLiveProtocolOnChain(new Map());
    return vaultSnapshot;
  },

  async getMarkets(opts?: { forceRefresh?: boolean }): Promise<MarketsPayload> {
    const now = Date.now();
    if (!opts?.forceRefresh && marketsCache && marketsCache.expiresAt > now) {
      return marketsCache.value;
    }

    const fetchedAt = new Date().toISOString();
    let markets: UnderlyingMarket[] = [];
    let unavailableSymbols: string[] = [];

    try {
      const res = await fetchLiveInkXStockMarkets();
      markets = res.markets;
      unavailableSymbols = res.unavailableSymbols;
    } catch {
      unavailableSymbols = [...TRACKED_SYMBOLS];
    }

    const marketsByAddress = new Map(
      markets.map((m) => [m.address.toLowerCase(), m])
    );
    const { onChainTranches, vaultSnapshot } = await fetchLiveProtocolOnChain(
      marketsByAddress
    );

    if (markets.length === 0 && onChainTranches.length === 0) {
      throw new UpstreamUnavailableError(
        "Ink Mainnet (57073) V3 xStock pool & SlipsVault reads are currently unavailable.",
        503
      );
    }

    const payload: MarketsPayload = {
      chainId: INK_CHAIN_ID,
      executionMode: "live-onchain-57073",
      contracts: {
        slipsFactory: SLIPS_CONTRACTS.slipsFactory,
        slipsVault: SLIPS_CONTRACTS.slipsVault,
        slipsStaking: SLIPS_CONTRACTS.slipsStaking,
        usdt0: SLIPS_CONTRACTS.usdt0,
        weth: SLIPS_CONTRACTS.weth,
        swapRouter02: SLIPS_CONTRACTS.swapRouter02,
      },
      markets,
      unavailableSymbols,
      onChainTranches,
      referenceTranches: buildReferenceTranches(markets, onChainTranches),
      vaultSnapshot,
      fetchedAt,
    };

    marketsCache = {
      value: payload,
      expiresAt: now + MARKETS_TTL_MS,
    };
    return payload;
  },

  buildMintCalldata(
    spec: OptionTrancheSpec,
    quote?: OptionQuote
  ): MintCalldataPreview {
    const computedQuote =
      quote ??
      priceOptionSlip({
        symbol: spec.symbol,
        spotUsd: spec.spotUsd,
        side: spec.side,
        strike: spec.strike,
        expiryDays: spec.expiryDays,
        expiryTimestamp: spec.expiryTimestamp,
        ivPct: spec.ivPct,
        shares: spec.shares,
      });

    const isCall = spec.side === "call";
    const nowSec = Math.floor(Date.now() / 1000);
    // SlipsFactory requires expiry >= block.timestamp + 1 hours (3600s)
    const safeExpirySec =
      spec.expiryTimestamp >= nowSec + 3_900
        ? Math.floor(spec.expiryTimestamp)
        : resolveExpiryTimestamp(Math.max(1, spec.expiryDays));
    const shortSymbol = formatSlipTicker(
      spec.symbol,
      spec.side,
      spec.strike,
      safeExpirySec
    );
    const name = formatTrancheName(
      spec.symbol,
      spec.side,
      spec.strike,
      safeExpirySec
    );
    const strikeE8 = BigInt(Math.max(1, Math.round(spec.strike * 1e8)));
    const expiry = BigInt(safeExpirySec);
    const maxPayoutUsd = Math.max(
      1,
      defaultMaxPayoutUsd(spec.spotUsd, spec.strike, isCall),
      Math.ceil(computedQuote.pricePerSlip * 1000 * 1.5)
    );
    const maxPayoutPerShareE6 = BigInt(Math.round(maxPayoutUsd * 1e6));
    // SlipsFactory: uint256 maxSlipPriceE8 = (maxPayoutPerShareE6 * 100) / 1_000;
    // require(initialMarkPriceE8 > 0 && initialMarkPriceE8 < maxSlipPriceE8)
    const maxSlipPriceE8 = (maxPayoutPerShareE6 * BigInt(100)) / BigInt(1000);
    const maxAllowedMarkE8 =
      maxSlipPriceE8 > BigInt(1) ? maxSlipPriceE8 - BigInt(1) : BigInt(1);
    const cap95E8 = (maxSlipPriceE8 * BigInt(95)) / BigInt(100);
    const upperBoundE8 =
      cap95E8 >= BigInt(1) && cap95E8 < maxSlipPriceE8
        ? cap95E8
        : maxAllowedMarkE8;
    const rawMarkE8 = BigInt(
      Math.max(20_000, Math.round(computedQuote.pricePerSlip * 1e8))
    );
    const initialMarkPriceE8 =
      rawMarkE8 > upperBoundE8 ? upperBoundE8 : rawMarkE8;
    const initialSpotE8 = BigInt(Math.max(1, Math.round(spec.spotUsd * 1e8)));

    const calldata = encodeFunctionData({
      abi: SLIPS_FACTORY_ABI,
      functionName: "createTranche",
      args: [
        name,
        shortSymbol,
        spec.underlyingAddress,
        isCall,
        strikeE8,
        expiry,
        maxPayoutPerShareE6,
        initialMarkPriceE8,
        initialSpotE8,
      ],
    });

    return {
      chainId: INK_CHAIN_ID,
      target: SLIPS_CONTRACTS.slipsFactory,
      targetLabel: `SlipsFactory (${SLIPS_CONTRACTS.slipsFactory})`,
      functionName: "createTranche",
      signature:
        "createTranche(string name, string symbol, address underlying, bool isCall, uint256 strikeE8, uint64 expiry, uint256 maxPayoutPerShareE6, uint256 initialMarkPriceE8, uint256 initialSpotE8)",
      args: {
        name,
        symbol: shortSymbol,
        underlying: spec.underlyingAddress,
        isCall,
        strikeE8: strikeE8.toString(),
        expiry: expiry.toString(),
        maxPayoutPerShareE6: maxPayoutPerShareE6.toString(),
        initialMarkPriceE8: initialMarkPriceE8.toString(),
        initialSpotE8: initialSpotE8.toString(),
      },
      calldata,
      executionMode: "live-onchain-57073",
    };
  },

  buildEip712Intent(
    spec: OptionTrancheSpec,
    quote: OptionQuote
  ): Eip712MintIntent {
    const strikeE8 = BigInt(Math.round(spec.strike * 1e8)).toString();
    const shareAmountWei = parseUnits(spec.shares.toFixed(6), 18).toString();
    const quotedSlipPriceE8 = BigInt(
      Math.max(1, Math.round(quote.pricePerSlip * 1e8))
    ).toString();
    const ivBps = Math.round(spec.ivPct * 100).toString();
    const nowSec = Math.floor(Date.now() / 1000);

    return {
      domain: {
        name: "Slips Market",
        version: "1",
        chainId: INK_CHAIN_ID,
        verifyingContract: SLIPS_CONTRACTS.slipsFactory,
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
    const cleanSymbol = normalizeUnderlyingTicker(input.symbol);
    let market: UnderlyingMarket | null = null;
    let matchingOnChainTranche: OnChainTranche | null = null;
    let resolvedSpot = input.spotUsd;
    const targetExpiryTimestamp =
      input.expiryTimestamp ?? resolveExpiryTimestamp(input.expiryDays);

    try {
      const marketsData = await this.getMarkets();
      market =
        marketsData.markets.find(
          (m) => m.symbol.toUpperCase() === cleanSymbol
        ) ?? null;

      // Match ONLY when ALL FOUR align: underlying, side, strike ($0.01 tol), AND expiry (+/- 18h)
      matchingOnChainTranche =
        marketsData.onChainTranches.find(
          (t) =>
            t.underlyingSymbol.toUpperCase() === cleanSymbol &&
            t.side === input.side &&
            Math.abs(t.strikeUsd - input.strike) < 0.01 &&
            isSameTrancheWindow(t.expiryTimestamp, targetExpiryTimestamp)
        ) ?? null;

      if (resolvedSpot === undefined && market) {
        resolvedSpot = market.priceUsd;
      } else if (resolvedSpot === undefined && matchingOnChainTranche) {
        resolvedSpot = matchingOnChainTranche.spotUsd;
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
        `No live Ink Mainnet (57073) V3 xStock spot price found for ${cleanSymbol}.`,
        404
      );
    }

    const underlyingAddress: `0x${string}` =
      market?.address ?? matchingOnChainTranche?.underlying ?? ZERO_ADDRESS;
    const expiryTimestamp = matchingOnChainTranche
      ? matchingOnChainTranche.expiryTimestamp
      : targetExpiryTimestamp;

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

    const calldataPreview = this.buildMintCalldata(spec, quote);
    const eip712Intent = this.buildEip712Intent(spec, quote);

    return {
      quote,
      market,
      matchingOnChainTranche,
      calldataPreview,
      eip712Intent,
      executionMode: "live-onchain-57073",
      generatedAt: new Date().toISOString(),
    };
  },
};
