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
  ERC20_METADATA_ABI,
  SLIPS_CONTRACTS,
  SLIPS_FACTORY_ABI,
  SLIPS_STAKING_ABI,
  SLIPS_VAULT_ABI,
} from "@/lib/contracts/abis";
import {
  formatExpiryShort,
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

function extractUnderlyingFromSlipSymbol(slipSymbol: string): string {
  // e.g. "cNVDA-126C" -> "NVDA", "pTSLA-345P" -> "TSLA"
  const head = slipSymbol.split("-")[0] ?? slipSymbol;
  if (head.length > 1 && (head[0] === "c" || head[0] === "p")) {
    return head.slice(1).toUpperCase();
  }
  return head.toUpperCase();
}

function defaultMaxPayoutUsd(spotUsd: number, strikeUsd: number, isCall: boolean): number {
  if (isCall) {
    return Math.max(10, Math.round(Math.max(spotUsd, strikeUsd) * 0.35));
  }
  return Math.max(10, Math.round(Math.min(strikeUsd, Math.max(spotUsd, strikeUsd) * 0.35)));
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

async function fetchWethUsdgPriceUsd(): Promise<number | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6_000);
  try {
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/tokens/${SLIPS_CONTRACTS.weth}`,
      {
        signal: controller.signal,
        headers: { accept: "application/json" },
        cache: "no-store",
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as DexScreenerSearchResponse;
    const pairs = Array.isArray(data.pairs) ? data.pairs : [];
    const rhPairs = pairs.filter((pair) => {
      if (pair.chainId !== "robinhood") return false;
      const baseSym = pair.baseToken?.symbol?.trim().toUpperCase();
      if (baseSym !== "WETH" && baseSym !== "ETH") return false;
      const priceNum = Number(pair.priceUsd);
      return Number.isFinite(priceNum) && priceNum > 0;
    });
    if (rhPairs.length === 0) return null;
    const usdgPairs = rhPairs.filter(
      (p) => p.quoteToken?.symbol?.trim().toUpperCase() === "USDG"
    );
    const pool = usdgPairs.length > 0 ? usdgPairs : rhPairs;
    pool.sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));
    const best = Number(pool[0]?.priceUsd);
    return Number.isFinite(best) && best > 0 ? best : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLiveProtocolOnChain(
  marketsByAddress: Map<string, UnderlyingMarket>
): Promise<{
  onChainTranches: OnChainTranche[];
  vaultSnapshot: VaultProtocolSnapshot | null;
}> {
  try {
    const [trancheIds, vaultMulticall, wethPriceUsd] = await Promise.all([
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
      fetchWethUsdgPriceUsd(),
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
          vaultReservedUsdg: Number(formatUnits(raw.vaultReservedUsdg, 6)),
          writerMintedSlips: Number(formatUnits(raw.writerMintedSlips, 18)),
          settled: raw.settled,
          settlementSpotUsd: Number(raw.settlementSpotE8) / 1e8,
          payoutPerShareUsd: Number(raw.payoutPerShareE6) / 1e6,
          exercisePoolUsdg: Number(formatUnits(raw.exercisePoolUsdg, 6)),
          vaultEnabled: Boolean(raw.vaultEnabled),
          maxBuyableUsdg: Number(formatUnits(maxBuyableRaw, 6)),
          maxBuyableUsdgRaw: maxBuyableRaw.toString(),
          ivPct,
          delta: bs.delta,
          breakeven:
            side === "call"
              ? strikeUsd + markPricePerSlipUsd * 1000
              : Math.max(0, strikeUsd - markPricePerSlipUsd * 1000),
          blockscoutTokenUrl: `${ROBINHOOD_EXPLORER_URL}/token/${raw.slipToken}`,
        });
      }
    }

    const totalStakedRaw = getBigInt(15);
    const maxSingleBuyRaw =
      vaultMulticall[12]?.status === "success"
        ? (vaultMulticall[12].result as bigint)
        : BigInt(50_000_000);

    const vaultSnapshot: VaultProtocolSnapshot = {
      vaultBackingUsdg: Number(formatUnits(getBigInt(0), 6)),
      availableLiquidityUsdg: Number(formatUnits(getBigInt(1), 6)),
      totalVaultReservedUsdg: Number(formatUnits(getBigInt(2), 6)),
      totalWriterCollateralUsdg: Number(formatUnits(getBigInt(3), 6)),
      totalUnclaimedCreatorFeesUsdg: Number(formatUnits(getBigInt(4), 6)),
      totalExercisePoolsUsdg: Number(formatUnits(getBigInt(5), 6)),
      protocolFeeBps: getNumber(6, 40),
      creatorFeeShareBps: getNumber(7, 2500),
      cashOutSpreadBps: getNumber(8, 400),
      maxTrancheUtilizationBps: getNumber(11, 3500),
      maxSingleBuyUsdg: Number(formatUnits(maxSingleBuyRaw, 6)),
      cashOutCooldownSec: getNumber(13, 900),
      maxQuoteAge: getNumber(9, 3600),
      wethUsdgPoolFee: getNumber(10, 100),
      wethPriceUsd,
      activeTrancheCount: onChainTranches.length,
      stakingToken,
      totalStakedRaw: totalStakedRaw.toString(),
      totalStakedFormatted: Number(formatUnits(totalStakedRaw, 18)),
      totalFeesDistributedUsdg: Number(formatUnits(getBigInt(16), 6)),
      undistributedRewardsUsdg: Number(formatUnits(getBigInt(17), 6)),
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

  // 1. Live on-chain 4663 tranches always lead the board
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
      maxBuyableUsdg: live.maxBuyableUsdg,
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

  // 2. Supplement with additional permissionlessly-deployable 4663 stock option blueprints
  const bySymbol = new Map(markets.map((m) => [m.symbol, m]));
  const blueprint: Array<{
    symbol: string;
    side: OptionSide;
    strikeMult: number;
    expiryDays: number;
  }> = [
    { symbol: "NVDA", side: "put", strikeMult: 0.95, expiryDays: 30 },
    { symbol: "TSLA", side: "call", strikeMult: 1.05, expiryDays: 30 },
    { symbol: "COIN", side: "call", strikeMult: 1.06, expiryDays: 30 },
    { symbol: "SPY", side: "call", strikeMult: 1.02, expiryDays: 30 },
    { symbol: "AAPL", side: "put", strikeMult: 0.96, expiryDays: 30 },
    { symbol: "GOOGL", side: "call", strikeMult: 1.05, expiryDays: 30 },
    { symbol: "AMD", side: "call", strikeMult: 1.06, expiryDays: 30 },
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

  async getVaultSnapshot(): Promise<VaultProtocolSnapshot | null> {
    const { vaultSnapshot } = await fetchLiveProtocolOnChain(new Map());
    return vaultSnapshot;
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
    const discovered = searchResults.filter(
      (
        r
      ): r is {
        symbol: (typeof TRACKED_SYMBOLS)[number];
        pair: DexScreenerPair;
        reachable: boolean;
      } => r.pair !== null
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

    const marketsByAddress = new Map(
      markets.map((m) => [m.address.toLowerCase(), m])
    );
    const { onChainTranches, vaultSnapshot } = await fetchLiveProtocolOnChain(
      marketsByAddress
    );

    if (!anyReachable && onChainTranches.length === 0) {
      throw new UpstreamUnavailableError(
        "DexScreener upstream API is unreachable for Robinhood Chain (4663) pair discovery.",
        503
      );
    }

    const payload: MarketsPayload = {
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
    const strikeRounded = Math.round(spec.strike);
    const shortSymbol = `${isCall ? "c" : "p"}${spec.symbol}-${strikeRounded}${
      isCall ? "C" : "P"
    }`;
    const name = `Slips ${spec.symbol} ${strikeRounded}${isCall ? "C" : "P"} ${spec.expiryDays}D`;
    const strikeE8 = BigInt(Math.round(spec.strike * 1e8));
    const expiry = BigInt(spec.expiryTimestamp);
    const maxPayoutUsd = Math.max(
      defaultMaxPayoutUsd(spec.spotUsd, spec.strike, isCall),
      Math.ceil(computedQuote.pricePerSlip * 1000 * 1.5)
    );
    const maxPayoutPerShareE6 = BigInt(Math.round(maxPayoutUsd * 1e6));
    const maxAllowedMarkE8 =
      (maxPayoutPerShareE6 * BigInt(100)) / BigInt(1000) - BigInt(1);
    const rawMarkE8 = BigInt(
      Math.max(100, Math.round(computedQuote.pricePerSlip * 1e8))
    );
    const initialMarkPriceE8 =
      rawMarkE8 >= maxAllowedMarkE8 ? maxAllowedMarkE8 : rawMarkE8;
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
      chainId: ROBINHOOD_CHAIN_ID,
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
      executionMode: "live-onchain-4663",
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
        chainId: ROBINHOOD_CHAIN_ID,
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
    const cleanSymbol = input.symbol.trim().toUpperCase();
    let market: UnderlyingMarket | null = null;
    let matchingOnChainTranche: OnChainTranche | null = null;
    let resolvedSpot = input.spotUsd;

    try {
      const marketsData = await this.getMarkets();
      market =
        marketsData.markets.find(
          (m) => m.symbol.toUpperCase() === cleanSymbol
        ) ?? null;

      matchingOnChainTranche =
        marketsData.onChainTranches.find(
          (t) =>
            t.underlyingSymbol.toUpperCase() === cleanSymbol &&
            t.side === input.side &&
            Math.abs(t.strikeUsd - input.strike) < 0.01
        ) ??
        marketsData.onChainTranches.find(
          (t) =>
            t.underlyingSymbol.toUpperCase() === cleanSymbol &&
            t.side === input.side
        ) ??
        null;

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
        `No live Robinhood Chain (4663) spot price found for ${cleanSymbol}.`,
        404
      );
    }

    const underlyingAddress: `0x${string}` =
      market?.address ?? matchingOnChainTranche?.underlying ?? ZERO_ADDRESS;
    const expiryTimestamp =
      matchingOnChainTranche &&
      Math.abs(matchingOnChainTranche.strikeUsd - input.strike) < 0.01
        ? matchingOnChainTranche.expiryTimestamp
        : resolveExpiryTimestamp(input.expiryDays);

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
      executionMode: "live-onchain-4663",
      generatedAt: new Date().toISOString(),
    };
  },
};
