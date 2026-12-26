import type { OptionSide } from "@/lib/protocol/types";

export interface ValidatedQuoteInput {
  symbol: string;
  spotUsd?: number;
  side: OptionSide;
  strike: number;
  expiryDays: number;
  expiryTimestamp?: number;
  ivPct: number;
  shares: number;
}

export type QuoteValidationResult =
  | { ok: true; data: ValidatedQuoteInput }
  | { ok: false; error: string };

function parseNum(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : Number.NaN;
}

export function validateQuoteInput(raw: Record<string, unknown>): QuoteValidationResult {
  const symbolRaw = typeof raw.symbol === "string" ? raw.symbol.trim().toUpperCase() : "";
  if (!symbolRaw || !/^[A-Z0-9.-]{1,12}$/.test(symbolRaw)) {
    return {
      ok: false,
      error: "Invalid 'symbol': provide a valid xStock ticker such as NVDA, TSLA, or SPY.",
    };
  }

  const sideRaw = typeof raw.side === "string" ? raw.side.trim().toLowerCase() : "";
  if (sideRaw !== "call" && sideRaw !== "put") {
    return {
      ok: false,
      error: "Invalid 'side': must be 'call' or 'put'.",
    };
  }

  const strike = parseNum(raw.strike);
  if (strike === undefined || !Number.isFinite(strike) || strike <= 0 || strike > 1_000_000) {
    return {
      ok: false,
      error: "Invalid 'strike': must be a positive number up to 1,000,000.",
    };
  }

  const expiryDays = parseNum(raw.expiryDays);
  if (
    expiryDays === undefined ||
    !Number.isFinite(expiryDays) ||
    expiryDays < 1 ||
    expiryDays > 730
  ) {
    return {
      ok: false,
      error: "Invalid 'expiryDays': must be between 1 and 730 days.",
    };
  }

  const ivPct = parseNum(raw.ivPct);
  if (ivPct === undefined || !Number.isFinite(ivPct) || ivPct < 5 || ivPct > 300) {
    return {
      ok: false,
      error: "Invalid 'ivPct': must be between 5 and 300 percent.",
    };
  }

  const shares = parseNum(raw.shares);
  if (shares === undefined || !Number.isFinite(shares) || shares < 0.01 || shares > 10_000) {
    return {
      ok: false,
      error: "Invalid 'shares': must be between 0.01 and 10,000 shares.",
    };
  }

  const spotUsd = parseNum(raw.spotUsd);
  if (spotUsd !== undefined && (!Number.isFinite(spotUsd) || spotUsd <= 0 || spotUsd > 1_000_000)) {
    return {
      ok: false,
      error: "Invalid 'spotUsd': must be a positive number up to 1,000,000.",
    };
  }

  const expiryTimestampRaw = parseNum(raw.expiryTimestamp);
  let expiryTimestamp: number | undefined;
  if (expiryTimestampRaw !== undefined) {
    if (
      !Number.isFinite(expiryTimestampRaw) ||
      expiryTimestampRaw < 1_700_000_000 ||
      expiryTimestampRaw > 4_000_000_000
    ) {
      return {
        ok: false,
        error: "Invalid 'expiryTimestamp': must be a valid unix timestamp in seconds.",
      };
    }
    expiryTimestamp = Math.floor(expiryTimestampRaw);
  }

  return {
    ok: true,
    data: {
      symbol: symbolRaw,
      spotUsd,
      side: sideRaw,
      strike,
      expiryDays,
      expiryTimestamp,
      ivPct,
      shares,
    },
  };
}
