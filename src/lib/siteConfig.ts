const DEFAULT_SLIPS_TOKEN_CA = "";
const DEFAULT_SLIPS_GITHUB_URL = "https://github.com/slipsmarket/Slips-Market";
const DEFAULT_SLIPS_X_URL = "https://x.com/SlipsMarket";

export const SLIPS_TOKEN_CA = (
  process.env.NEXT_PUBLIC_SLIPS_TOKEN_CA ?? DEFAULT_SLIPS_TOKEN_CA
).trim();

export const SLIPS_GITHUB_URL = (
  process.env.NEXT_PUBLIC_SLIPS_GITHUB_URL ?? DEFAULT_SLIPS_GITHUB_URL
).trim();

export const SLIPS_X_URL = (
  process.env.NEXT_PUBLIC_SLIPS_X_URL ?? DEFAULT_SLIPS_X_URL
).trim();
