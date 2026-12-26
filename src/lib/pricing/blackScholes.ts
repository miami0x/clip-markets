import type { OptionQuote, OptionSide, PayoffPoint } from "@/lib/protocol/types";

export const SLIPS_PER_SHARE = 1000;
export const DEFAULT_RISK_FREE_RATE = 0.045;
export const PAYOFF_POINT_COUNT = 41;

const MONTHS = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
] as const;

const SQRT_2PI = Math.sqrt(2 * Math.PI);

/**
 * Standard normal probability density function N'(x).
 */
export function normalPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / SQRT_2PI;
}

/**
 * Standard normal cumulative distribution function N(x)
 * via Abramowitz & Stegun formula 7.1.26 (max error < 7.5e-8).
 */
export function normalCdf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.SQRT2;

  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const p = 0.3275911;

  const t = 1 / (1 + p * z);
  const erf =
    1 -
    (((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t) * Math.exp(-z * z);

  return 0.5 * (1 + sign * erf);
}

/**
 * Deterministic expiry timestamp (UTC 21:00 settlement — US market close).
 */
export function resolveExpiryTimestamp(expiryDays: number, nowMs = Date.now()): number {
  const target = new Date(nowMs + expiryDays * 86_400_000);
  return Math.floor(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate(), 21, 0, 0) /
      1000
  );
}

export function formatExpiryShort(expiryTimestamp: number): string {
  const d = new Date(expiryTimestamp * 1000);
  const mon = MONTHS[d.getUTCMonth()];
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${mon} ${day}`;
}

export function formatExpiryCompactCode(expiryTimestamp: number): string {
  const d = new Date(expiryTimestamp * 1000);
  const mon = MONTHS[d.getUTCMonth()];
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${mon}${day}`;
}

export function formatSlipTicker(
  symbol: string,
  side: OptionSide,
  strike: number,
  expiryTimestamp: number
): string {
  const prefix = side === "call" ? "c" : "p";
  const cleanSym = symbol.trim().toUpperCase();
  const strikeStr =
    Math.abs(strike - Math.round(strike)) < 0.005
      ? String(Math.round(strike))
      : strike.toFixed(2).replace(/\.?0+$/, "");
  return `${prefix}${cleanSym}-${strikeStr}-${formatExpiryCompactCode(expiryTimestamp)}`;
}

export function formatTrancheName(
  symbol: string,
  side: OptionSide,
  strike: number,
  expiryTimestamp: number
): string {
  const cleanSym = symbol.trim().toUpperCase();
  const strikeStr =
    Math.abs(strike - Math.round(strike)) < 0.005
      ? String(Math.round(strike))
      : strike.toFixed(2).replace(/\.?0+$/, "");
  const cp = side === "call" ? "C" : "P";
  return `Slips ${cleanSym} ${strikeStr}${cp} ${formatExpiryCompactCode(expiryTimestamp)}`;
}

export const EXPIRY_MATCH_TOLERANCE_SEC = 18 * 3600; // +/- 18h (same calendar day)

export function isSameTrancheWindow(
  trancheExpirySec: number,
  targetExpirySec: number
): boolean {
  return Math.abs(trancheExpirySec - targetExpirySec) <= EXPIRY_MATCH_TOLERANCE_SEC;
}

function blackScholesCore(
  spot: number,
  strike: number,
  timeYears: number,
  rate: number,
  sigma: number,
  side: OptionSide
) {
  const intrinsic =
    side === "call" ? Math.max(spot - strike, 0) : Math.max(strike - spot, 0);

  if (timeYears <= 1e-8 || sigma <= 1e-8 || spot <= 0 || strike <= 0) {
    const itm = side === "call" ? spot > strike : spot < strike;
    return {
      price: intrinsic,
      delta: side === "call" ? (itm ? 1 : 0) : itm ? -1 : 0,
      gamma: 0,
      theta: 0,
      vega: 0,
    };
  }

  const sqrtT = Math.sqrt(timeYears);
  const sigmaSqrtT = sigma * sqrtT;
  const d1 =
    (Math.log(spot / strike) + (rate + 0.5 * sigma * sigma) * timeYears) / sigmaSqrtT;
  const d2 = d1 - sigmaSqrtT;

  const discount = Math.exp(-rate * timeYears);
  const pdfD1 = normalPdf(d1);
  const nd1 = normalCdf(d1);
  const nd2 = normalCdf(d2);

  let price: number;
  let delta: number;
  let thetaAnnual: number;

  if (side === "call") {
    price = spot * nd1 - strike * discount * nd2;
    delta = nd1;
    thetaAnnual =
      -(spot * pdfD1 * sigma) / (2 * sqrtT) - rate * strike * discount * nd2;
  } else {
    const nNegD1 = normalCdf(-d1);
    const nNegD2 = normalCdf(-d2);
    price = strike * discount * nNegD2 - spot * nNegD1;
    delta = nd1 - 1;
    thetaAnnual =
      -(spot * pdfD1 * sigma) / (2 * sqrtT) + rate * strike * discount * nNegD2;
  }

  const gamma = pdfD1 / (spot * sigmaSqrtT);
  const vegaPerPct = (spot * pdfD1 * sqrtT) / 100;
  const thetaDaily = thetaAnnual / 365;

  return {
    price: Math.max(price, intrinsic),
    delta,
    gamma,
    theta: thetaDaily,
    vega: vegaPerPct,
  };
}

export interface PriceOptionInput {
  symbol: string;
  spotUsd: number;
  side: OptionSide;
  strike: number;
  expiryDays: number;
  expiryTimestamp?: number;
  ivPct: number;
  shares: number;
  riskFreeRate?: number;
}

export function priceOptionSlip(input: PriceOptionInput): OptionQuote {
  const {
    symbol,
    spotUsd,
    side,
    strike,
    expiryDays,
    ivPct,
    shares,
    riskFreeRate = DEFAULT_RISK_FREE_RATE,
  } = input;

  const cleanSymbol = symbol.trim().toUpperCase();
  const expiryTimestamp =
    input.expiryTimestamp ?? resolveExpiryTimestamp(expiryDays);
  const timeYears = Math.max(expiryDays, 0.001) / 365;
  const sigma = Math.max(ivPct, 1) / 100;

  const core = blackScholesCore(
    spotUsd,
    strike,
    timeYears,
    riskFreeRate,
    sigma,
    side
  );

  const premiumPerShare = core.price;
  const pricePerSlip = premiumPerShare / SLIPS_PER_SHARE;
  const slipsMinted = Math.round(shares * SLIPS_PER_SHARE);
  const totalOptionValue = premiumPerShare * shares;

  const intrinsicPerShare =
    side === "call"
      ? Math.max(spotUsd - strike, 0)
      : Math.max(strike - spotUsd, 0);
  const timeValuePerShare = Math.max(premiumPerShare - intrinsicPerShare, 0);

  const breakeven =
    side === "call"
      ? strike + premiumPerShare
      : Math.max(strike - premiumPerShare, 0);

  const maxLossPerSlip = pricePerSlip;
  const maxProfitPutPerSlip = Math.max(strike - premiumPerShare, 0) / SLIPS_PER_SHARE;
  const maxProfitLabel =
    side === "call"
      ? "Uncapped"
      : `$${maxProfitPutPerSlip.toFixed(4)} / slip`;

  const collateralRequired =
    side === "call"
      ? {
          amount: shares,
          unit: cleanSymbol,
          assetLabel: `${cleanSymbol} (Ink xStock)`,
          usdValue: shares * spotUsd,
        }
      : {
          amount: strike * shares,
          unit: "USDT0",
          assetLabel: "USDT0",
          usdValue: strike * shares,
        };

  // 41 evenly spaced spot points from 0.55x to 1.45x spot
  const minSpot = spotUsd * 0.55;
  const maxSpot = spotUsd * 1.45;
  const step = (maxSpot - minSpot) / (PAYOFF_POINT_COUNT - 1);
  const payoffCurve: PayoffPoint[] = [];

  for (let i = 0; i < PAYOFF_POINT_COUNT; i++) {
    const s = minSpot + i * step;
    const expiryIntrinsicPerShare =
      side === "call" ? Math.max(s - strike, 0) : Math.max(strike - s, 0);
    const expiryPnlPerSlip =
      (expiryIntrinsicPerShare - premiumPerShare) / SLIPS_PER_SHARE;

    const currentAtSpot = blackScholesCore(
      s,
      strike,
      timeYears,
      riskFreeRate,
      sigma,
      side
    );
    const currentValuePerSlip = currentAtSpot.price / SLIPS_PER_SHARE;

    payoffCurve.push({
      spot: Number(s.toFixed(4)),
      expiryPnlPerSlip: Number(expiryPnlPerSlip.toFixed(6)),
      currentValuePerSlip: Number(currentValuePerSlip.toFixed(6)),
    });
  }

  return {
    slipTicker: formatSlipTicker(cleanSymbol, side, strike, expiryTimestamp),
    side,
    symbol: cleanSymbol,
    spotUsd,
    strike,
    expiryDays,
    expiryTimestamp,
    expiryLabel: formatExpiryShort(expiryTimestamp),
    ivPct,
    shares,
    slipsMinted,
    slipsPerShare: SLIPS_PER_SHARE,
    riskFreeRate,
    premiumPerShare,
    pricePerSlip,
    totalOptionValue,
    intrinsicPerShare,
    timeValuePerShare,
    delta: core.delta,
    gamma: core.gamma,
    theta: core.theta,
    vega: core.vega,
    breakeven,
    maxLossPerSlip,
    maxProfitLabel,
    collateralRequired,
    payoffCurve,
  };
}
