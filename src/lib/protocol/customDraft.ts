import { encodeFunctionData } from "viem";
import { SLIPS_CONTRACTS, SLIPS_FACTORY_ABI } from "@/lib/contracts/abis";
import {
  formatExpiryShort,
  formatSlipTicker,
  formatTrancheName,
  isSameTrancheWindow,
  priceOptionSlip,
  resolveExpiryTimestamp,
} from "@/lib/pricing/blackScholes";
import type {
  CustomTrancheDraft,
  OnChainTranche,
  OptionSide,
} from "@/lib/protocol/types";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as const;
const MIN_EXPIRY_LEAD_TIME_SEC = 3_600; // SlipsFactory.MIN_EXPIRY_LEAD_TIME = 1 hour

export function resolveUnderlyingAddress(
  symbol: string,
  explicitAddress?: `0x${string}` | null
): `0x${string}` {
  if (explicitAddress && explicitAddress.toLowerCase() !== ZERO_ADDRESS) {
    return explicitAddress;
  }
  const upper = symbol.trim().toUpperCase();
  const entry =
    SLIPS_CONTRACTS.underlyings[
      upper as keyof typeof SLIPS_CONTRACTS.underlyings
    ];
  return entry ? entry.token : ZERO_ADDRESS;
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
 * Matches a deployed on-chain tranche ONLY when ALL FOUR match:
 * 1) underlying symbol
 * 2) option side (call vs put)
 * 3) strike price (within $0.01 tolerance)
 * 4) expiry timestamp (within +/- 18h / same calendar day)
 */
export function findMatchingOnChainTranche(
  tranches: readonly OnChainTranche[],
  criteria: {
    symbol: string;
    side: OptionSide;
    strikeUsd: number;
    expiryTimestamp: number;
  }
): OnChainTranche | null {
  const targetSym = criteria.symbol.trim().toUpperCase();
  return (
    tranches.find(
      (t) =>
        t.underlyingSymbol.trim().toUpperCase() === targetSym &&
        t.side === criteria.side &&
        Math.abs(t.strikeUsd - criteria.strikeUsd) < 0.01 &&
        isSameTrancheWindow(t.expiryTimestamp, criteria.expiryTimestamp)
    ) ?? null
  );
}

/**
 * Builds a complete, SlipsFactory.sol-compliant CustomTrancheDraft with encoded
 * createTranche calldata so `4. Create` renders instantaneously and never reverts
 * on parameter bounds (MIN_EXPIRY_LEAD_TIME, strikeE8 > 0, maxPayoutPerShareE6 > 0,
 * 0 < initialMarkPriceE8 < (maxPayoutPerShareE6 * 100) / 1000, initialSpotE8 > 0).
 */
export function buildCustomTrancheDraft(input: {
  symbol: string;
  underlyingAddress?: `0x${string}` | null;
  spotUsd: number;
  side: OptionSide;
  strikeUsd: number;
  expiryDays: number;
  expiryTimestamp?: number;
  ivPct: number;
  shares?: number;
  nowMs?: number;
}): CustomTrancheDraft {
  const cleanSymbol = input.symbol.trim().toUpperCase();
  const isCall = input.side === "call";
  const nowMs = input.nowMs ?? Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const safeExpiryDays = Math.max(1, Math.round(input.expiryDays));

  const rawExpiry =
    input.expiryTimestamp ?? resolveExpiryTimestamp(safeExpiryDays, nowMs);
  // Guarantee expiry >= block.timestamp + 1 hour (+5 min safety buffer)
  const safeExpiryTimestamp =
    rawExpiry >= nowSec + MIN_EXPIRY_LEAD_TIME_SEC + 300
      ? Math.floor(rawExpiry)
      : resolveExpiryTimestamp(safeExpiryDays, nowMs);

  const safeSpotUsd =
    Number.isFinite(input.spotUsd) && input.spotUsd > 0 ? input.spotUsd : 100;
  const safeStrikeUsd =
    Number.isFinite(input.strikeUsd) && input.strikeUsd > 0
      ? Number(input.strikeUsd.toFixed(2))
      : Math.round(safeSpotUsd);
  const safeIvPct =
    Number.isFinite(input.ivPct) && input.ivPct >= 5 ? input.ivPct : 55;
  const safeShares =
    input.shares && Number.isFinite(input.shares) && input.shares > 0
      ? input.shares
      : 1;

  const underlyingAddress = resolveUnderlyingAddress(
    cleanSymbol,
    input.underlyingAddress
  );

  const quote = priceOptionSlip({
    symbol: cleanSymbol,
    spotUsd: safeSpotUsd,
    side: input.side,
    strike: safeStrikeUsd,
    expiryDays: safeExpiryDays,
    expiryTimestamp: safeExpiryTimestamp,
    ivPct: safeIvPct,
    shares: safeShares,
  });

  const tickerSymbol = formatSlipTicker(
    cleanSymbol,
    input.side,
    safeStrikeUsd,
    safeExpiryTimestamp
  );
  const trancheName = formatTrancheName(
    cleanSymbol,
    input.side,
    safeStrikeUsd,
    safeExpiryTimestamp
  );

  const strikeE8 = BigInt(Math.max(1, Math.round(safeStrikeUsd * 1e8)));
  const expiryBigInt = BigInt(safeExpiryTimestamp);

  const maxPayoutUsd = Math.max(
    1,
    defaultMaxPayoutUsd(safeSpotUsd, safeStrikeUsd, isCall),
    Math.ceil(quote.pricePerSlip * 1000 * 1.5)
  );
  const maxPayoutPerShareE6 = BigInt(Math.round(maxPayoutUsd * 1e6));

  // SlipsFactory.sol invariant:
  // uint256 maxSlipPriceE8 = (maxPayoutPerShareE6 * 100) / 1_000;
  // require(initialMarkPriceE8 > 0 && initialMarkPriceE8 < maxSlipPriceE8)
  const maxSlipPriceE8 = (maxPayoutPerShareE6 * BigInt(100)) / BigInt(1000);
  const strictUpperE8 =
    maxSlipPriceE8 > BigInt(1) ? maxSlipPriceE8 - BigInt(1) : BigInt(1);
  const cap95E8 = (maxSlipPriceE8 * BigInt(95)) / BigInt(100);
  const upperClampE8 =
    cap95E8 >= BigInt(1) && cap95E8 < maxSlipPriceE8 ? cap95E8 : strictUpperE8;
  const minFloorE8 = BigInt(20_000) < upperClampE8 ? BigInt(20_000) : BigInt(1);

  const rawMarkE8 = BigInt(Math.max(1, Math.round(quote.pricePerSlip * 1e8)));
  const initialMarkPriceE8 =
    rawMarkE8 > upperClampE8
      ? upperClampE8
      : rawMarkE8 < minFloorE8
        ? minFloorE8
        : rawMarkE8;

  const initialSpotE8 = BigInt(Math.max(1, Math.round(safeSpotUsd * 1e8)));

  const calldata = encodeFunctionData({
    abi: SLIPS_FACTORY_ABI,
    functionName: "createTranche",
    args: [
      trancheName,
      tickerSymbol,
      underlyingAddress,
      isCall,
      strikeE8,
      expiryBigInt,
      maxPayoutPerShareE6,
      initialMarkPriceE8,
      initialSpotE8,
    ],
  });

  return {
    name: trancheName,
    symbol: tickerSymbol,
    underlyingSymbol: cleanSymbol,
    underlyingAddress,
    side: input.side,
    isCall,
    strikePriceUsd: safeStrikeUsd,
    strikeE8: strikeE8.toString(),
    expiryDays: safeExpiryDays,
    expiryTimestamp: safeExpiryTimestamp,
    expiryLabel: formatExpiryShort(safeExpiryTimestamp),
    maxPayoutPerShareUsdt0: maxPayoutUsd,
    maxPayoutPerShareE6: maxPayoutPerShareE6.toString(),
    initialMarkPricePerSlipUsd: Number(initialMarkPriceE8) / 1e8,
    initialMarkPriceE8: initialMarkPriceE8.toString(),
    spotPriceUsd: safeSpotUsd,
    initialSpotE8: initialSpotE8.toString(),
    ivPct: safeIvPct,
    shares: safeShares,
    calldata,
    isDeployed: false,
  };
}
