#!/usr/bin/env node
/**
 * Slips Market Automated Quote & Settlement Keeper (Ink Mainnet 57073 · USDT0)
 *
 * Reads live xStock/USD spot prices directly from verified Ink Mainnet Uniswap V3
 * oracle pools (wNVDAx, wTSLAx, wSPYx), computes capped-spread Black-Scholes
 * fair mark prices with intrinsic floors & sanity clamps, pushes `updateQuotes`
 * whenever drift >= 0.5% or quote age >= maxQuoteAge / 2, and calls `settleTranche`
 * for any expired unsettled tranche on the USDT0 SlipsVault.
 *
 * Usage:
 *   node scripts/slips-keeper.mjs --dry-run
 *   node scripts/slips-keeper.mjs --once
 *   node scripts/slips-keeper.mjs
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  formatEther,
  http,
  parseAbi,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const DEFAULT_DEPLOYMENTS_PATH = path.join(
  REPO_ROOT,
  "contracts",
  "deployments",
  "57073.json"
);

const RPC_URL = process.env.INK_RPC_URL || "https://rpc-gel.inkonchain.com";
const INTERVAL_SEC = Number(process.env.KEEPER_INTERVAL_SEC || 180);
const DRIFT_THRESHOLD_PCT = Number(process.env.KEEPER_DRIFT_PCT || 0.5);
const RISK_FREE_RATE = 0.045;
const SECONDS_PER_YEAR = 31_536_000;
const MIN_MARK_E8 = 20_000; // $0.000200 / slip floor
const Q96 = 2 ** 96;

// Read-only quote token (6 dec) inside Ink's Uniswap V3 xStock oracle pools ONLY
// (Do NOT replace with USDT0 — these 3 V3 pools are paired against this 6-dec USD token)
const V3_ORACLE_QUOTE_USD_ADDRESS =
  "0xe343167631d89B6Ffc58B88d6b7fB0228795491D";

// Verified Ink Mainnet (57073) xStock underlyings & 0.05% (fee=500) Uniswap V3 oracle pools
const INK_V3_POOLS_BY_UNDERLYING = {
  "0xa8ddb5cd96b5222afe198316e9a57caa642850d5": {
    symbol: "wNVDAx",
    pool: "0x01951DDb43A451500bfAF652d40C07309fAD4727",
    iv: 0.45,
  },
  "0xc3fdbe3a68ee5de461d30415a8165cf9aefe1171": {
    symbol: "wTSLAx",
    pool: "0x09444CbDfF5CD4437150a1f26865a3Ed85D8ED5E",
    iv: 0.6,
  },
  "0xe7e553cd128f0011777323a0b44a7b96ea1cb540": {
    symbol: "wSPYx",
    pool: "0x06fB000Fe9C6505Eb3b2CdF52445d8C7d5690F47",
    iv: 0.22,
  },
};

const DEFAULT_IV_BY_SYMBOL = {
  NVDA: 0.45,
  TSLA: 0.6,
  SPY: 0.22,
};

const FALLBACK_IV = 0.5;

const inkChain = defineChain({
  id: 57073,
  name: "Ink Mainnet",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: [RPC_URL] },
  },
  blockExplorers: {
    default: { name: "Blockscout", url: "https://explorer.inkonchain.com" },
  },
});

const FACTORY_ABI = parseAbi([
  "function getAllTrancheIds() external view returns (bytes32[])",
]);

const VAULT_COMMON_ABI = parseAbi([
  "function maxQuoteAge() external view returns (uint64)",
  "function maxTrancheUtilizationBps() external view returns (uint16)",
  "function updateQuotes(bytes32[] ids, uint256[] markPricesE8, uint256[] spotsE8) external",
  "function settleTranche(bytes32 trancheId, uint256 settlementSpotE8) external",
]);

const UNISWAP_V3_POOL_ABI = parseAbi([
  "function slot0() external view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)",
  "function token0() external view returns (address)",
  "function token1() external view returns (address)",
]);

const ERC20_DECIMALS_ABI = parseAbi([
  "function decimals() external view returns (uint8)",
]);

const VAULT_GET_TRANCHE_V2_ABI = [
  {
    type: "function",
    name: "getTranche",
    stateMutability: "view",
    inputs: [{ name: "trancheId", type: "bytes32" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "trancheId", type: "bytes32" },
          { name: "slipToken", type: "address" },
          { name: "underlying", type: "address" },
          { name: "creator", type: "address" },
          { name: "symbol", type: "string" },
          { name: "isCall", type: "bool" },
          { name: "strikeE8", type: "uint256" },
          { name: "expiry", type: "uint64" },
          { name: "maxPayoutPerShareE6", type: "uint256" },
          { name: "markPricePerSlipE8", type: "uint256" },
          { name: "spotPriceE8", type: "uint256" },
          { name: "quoteUpdatedAt", type: "uint64" },
          { name: "vaultSoldSlips", type: "uint256" },
          { name: "vaultReservedUsdg", type: "uint256" },
          { name: "writerMintedSlips", type: "uint256" },
          { name: "settled", type: "bool" },
          { name: "settlementSpotE8", type: "uint256" },
          { name: "payoutPerShareE6", type: "uint256" },
          { name: "exercisePoolUsdg", type: "uint256" },
          { name: "vaultEnabled", type: "bool" },
        ],
      },
    ],
  },
];

function resolveAddresses() {
  let deployment = {};
  if (fs.existsSync(DEFAULT_DEPLOYMENTS_PATH)) {
    deployment = JSON.parse(fs.readFileSync(DEFAULT_DEPLOYMENTS_PATH, "utf8"));
  }

  const factoryAddress = process.env.SLIPS_FACTORY || deployment.slipsFactory;
  const vaultAddress = process.env.SLIPS_VAULT || deployment.slipsVault;

  if (!factoryAddress || !vaultAddress) {
    throw new Error(
      "Missing SLIPS_FACTORY or SLIPS_VAULT (set env vars or populate contracts/deployments/57073.json)"
    );
  }

  return { factoryAddress, vaultAddress };
}

function loadKeeperAccount() {
  const envKey = process.env.SLIPS_KEEPER_PRIVATE_KEY?.trim();
  if (envKey) {
    const hexKey = envKey.startsWith("0x") ? envKey : `0x${envKey}`;
    if (!/^0x[0-9a-fA-F]{64}$/.test(hexKey)) {
      throw new Error(
        "SLIPS_KEEPER_PRIVATE_KEY is not a valid 32-byte hex private key"
      );
    }
    return privateKeyToAccount(hexKey);
  }

  const keyFile =
    process.env.SLIPS_KEEPER_KEY_FILE ||
    path.join(os.homedir(), ".ink-keys", "slips-keeper.key");

  if (!fs.existsSync(keyFile)) {
    throw new Error(`Keeper key file not found at ${keyFile}`);
  }

  const raw = fs.readFileSync(keyFile, "utf8").trim();
  const hexKey = raw.startsWith("0x") ? raw : `0x${raw}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(hexKey)) {
    throw new Error(
      "Keeper key file does not contain a valid 32-byte hex private key"
    );
  }

  return privateKeyToAccount(hexKey);
}

// Abramowitz & Stegun 7.1.26 error function approximation (max error < 1.5e-7)
function erf(x) {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
      t) *
      Math.exp(-ax * ax);
  return sign * y;
}

function normCdf(x) {
  return 0.5 * (1 + erf(x / Math.SQRT2));
}

function bsCall(spot, strike, tYears, rate, sigma) {
  if (strike <= 0) return spot;
  if (tYears <= 0 || sigma <= 0) return Math.max(spot - strike, 0);
  const sqrtT = Math.sqrt(tYears);
  const d1 =
    (Math.log(spot / strike) + (rate + 0.5 * sigma * sigma) * tYears) /
    (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  return spot * normCdf(d1) - strike * Math.exp(-rate * tYears) * normCdf(d2);
}

function bsPut(spot, strike, tYears, rate, sigma) {
  if (strike <= 0) return 0;
  if (tYears <= 0 || sigma <= 0) return Math.max(strike - spot, 0);
  const sqrtT = Math.sqrt(tYears);
  const d1 =
    (Math.log(spot / strike) + (rate + 0.5 * sigma * sigma) * tYears) /
    (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  return (
    strike * Math.exp(-rate * tYears) * normCdf(-d2) - spot * normCdf(-d1)
  );
}

function resolveIv(underlyingAddress, symbol) {
  const entry = INK_V3_POOLS_BY_UNDERLYING[underlyingAddress.toLowerCase()];
  if (entry?.iv !== undefined) return entry.iv;
  const upperSym = String(symbol || "").toUpperCase();
  for (const [ticker, iv] of Object.entries(DEFAULT_IV_BY_SYMBOL)) {
    if (upperSym.includes(ticker)) return iv;
  }
  return FALLBACK_IV;
}

function computeCappedMarkPriceE8({
  spotUsd,
  strikeUsd,
  isCall,
  maxPayoutPerShareUsd,
  maxPayoutPerShareE6,
  timeToExpiryYears,
  iv,
}) {
  let spreadPerShare;
  let cappedIntrinsic;

  if (isCall) {
    const longCall = bsCall(
      spotUsd,
      strikeUsd,
      timeToExpiryYears,
      RISK_FREE_RATE,
      iv
    );
    const shortCall = bsCall(
      spotUsd,
      strikeUsd + maxPayoutPerShareUsd,
      timeToExpiryYears,
      RISK_FREE_RATE,
      iv
    );
    spreadPerShare = Math.max(0, longCall - shortCall);
    cappedIntrinsic = Math.min(
      Math.max(0, spotUsd - strikeUsd),
      maxPayoutPerShareUsd
    );
  } else {
    const longPut = bsPut(
      spotUsd,
      strikeUsd,
      timeToExpiryYears,
      RISK_FREE_RATE,
      iv
    );
    const lowerStrike = Math.max(0, strikeUsd - maxPayoutPerShareUsd);
    const shortPut =
      lowerStrike > 0
        ? bsPut(spotUsd, lowerStrike, timeToExpiryYears, RISK_FREE_RATE, iv)
        : 0;
    spreadPerShare = Math.max(0, longPut - shortPut);
    cappedIntrinsic = Math.min(
      Math.max(0, strikeUsd - spotUsd),
      maxPayoutPerShareUsd
    );
  }

  const fairPerShareUsd = Math.max(spreadPerShare, cappedIntrinsic);
  const rawMarkE8 = Math.round((fairPerShareUsd / 1000) * 1e8);

  const maxPayoutPerSlipE8 = Math.floor(
    (Number(maxPayoutPerShareE6) * 100) / 1000
  );
  const upperClampE8 = Math.max(1, Math.floor((maxPayoutPerSlipE8 * 95) / 100));
  const lowerClampE8 = Math.min(MIN_MARK_E8, upperClampE8);

  return Math.min(upperClampE8, Math.max(lowerClampE8, rawMarkE8));
}

/**
 * Read live USD spot prices directly from Ink Mainnet Uniswap V3 xStock oracle pools.
 * Uses exact on-chain token0/token1 ordering and token decimals (18 dec xStock vs 6 dec quote).
 */
async function fetchInkV3PoolSpots(
  publicClient,
  underlyingAddresses,
  oracleQuoteAddress = V3_ORACLE_QUOTE_USD_ADDRESS
) {
  const unique = [...new Set(underlyingAddresses.map((a) => a.toLowerCase()))];
  const spots = new Map();
  const quoteLower = oracleQuoteAddress.toLowerCase();

  await Promise.all(
    unique.map(async (addrLower) => {
      const poolInfo = INK_V3_POOLS_BY_UNDERLYING[addrLower];
      if (!poolInfo) return;

      const [slot0, token0, token1] = await Promise.all([
        publicClient.readContract({
          address: poolInfo.pool,
          abi: UNISWAP_V3_POOL_ABI,
          functionName: "slot0",
        }),
        publicClient.readContract({
          address: poolInfo.pool,
          abi: UNISWAP_V3_POOL_ABI,
          functionName: "token0",
        }),
        publicClient.readContract({
          address: poolInfo.pool,
          abi: UNISWAP_V3_POOL_ABI,
          functionName: "token1",
        }),
      ]);

      const [dec0, dec1] = await Promise.all([
        publicClient.readContract({
          address: token0,
          abi: ERC20_DECIMALS_ABI,
          functionName: "decimals",
        }),
        publicClient.readContract({
          address: token1,
          abi: ERC20_DECIMALS_ABI,
          functionName: "decimals",
        }),
      ]);

      const sqrtPriceX96 = slot0[0];
      if (sqrtPriceX96 <= 0n) return;

      const ratio = Number(sqrtPriceX96) / Q96;
      const rawPrice1Per0 = ratio * ratio;
      if (!Number.isFinite(rawPrice1Per0) || rawPrice1Per0 <= 0) return;

      const t0 = token0.toLowerCase();
      const t1 = token1.toLowerCase();
      const human1Per0 = rawPrice1Per0 * Math.pow(10, Number(dec0) - Number(dec1));

      let priceUsd = null;
      if (t0 === addrLower && t1 === quoteLower) {
        priceUsd = human1Per0;
      } else if (t0 === quoteLower && t1 === addrLower) {
        priceUsd = human1Per0 > 0 ? 1 / human1Per0 : null;
      }

      if (priceUsd !== null && Number.isFinite(priceUsd) && priceUsd > 0) {
        spots.set(addrLower, priceUsd);
      }
    })
  );

  return spots;
}

function formatTable(rows) {
  const headers = [
    "symbol",
    "liveSpot",
    "strike",
    "computedMark",
    "oldMark",
    "driftPct",
  ];
  const strRows = rows.map((r) => [
    r.symbol,
    `$${r.liveSpotUsd.toFixed(2)}`,
    `$${r.strikeUsd.toFixed(2)}`,
    `$${(r.computedMarkE8 / 1e8).toFixed(6)}`,
    `$${(r.oldMarkE8 / 1e8).toFixed(6)}`,
    `${r.driftPct >= 0 ? "+" : ""}${r.driftPct.toFixed(2)}%`,
  ]);

  const widths = headers.map((h, i) =>
    Math.max(h.length, ...strRows.map((row) => row[i].length))
  );

  const line = (cols) => cols.map((c, i) => c.padEnd(widths[i])).join(" | ");
  const sep = widths.map((w) => "-".repeat(w)).join("-+-");
  return [line(headers), sep, ...strRows.map(line)].join("\n");
}

async function runCycle({
  publicClient,
  walletClient,
  account,
  factoryAddress,
  vaultAddress,
  dryRun,
}) {
  // Dynamically discover ALL live tranches from SlipsFactory on every tick
  // (including newly deployed permissionless custom Mode B strikes without PM2 restarts).
  const [trancheIds, maxQuoteAge, latestBlock] = await Promise.all([
    publicClient.readContract({
      address: factoryAddress,
      abi: FACTORY_ABI,
      functionName: "getAllTrancheIds",
    }),
    publicClient.readContract({
      address: vaultAddress,
      abi: VAULT_COMMON_ABI,
      functionName: "maxQuoteAge",
    }),
    publicClient.getBlock({ blockTag: "latest" }).catch(() => null),
  ]);

  const nowSec = latestBlock
    ? Number(latestBlock.timestamp)
    : Math.floor(Date.now() / 1000);

  if (!trancheIds || trancheIds.length === 0) {
    console.log(`[keeper] No tranches registered on factory ${factoryAddress}.`);
    return;
  }

  const tranches = await Promise.all(
    trancheIds.map((id) =>
      publicClient.readContract({
        address: vaultAddress,
        abi: VAULT_GET_TRANCHE_V2_ABI,
        functionName: "getTranche",
        args: [id],
      })
    )
  );

  // Active Mode A (vaultEnabled) tranches receive periodic updateQuotes pushes.
  const active = tranches.filter(
    (t) => Boolean(t.vaultEnabled) && !t.settled && Number(t.expiry) > nowSec
  );
  // Active Custom Mode B tranches are tracked for automatic expiry settlement.
  const customModeBWatching = tranches.filter(
    (t) => !t.vaultEnabled && !t.settled && Number(t.expiry) > nowSec
  );
  // ALL expired unsettled tranches (BOTH canonical Mode A and custom Mode B) are settled via settleTranche.
  const expiredUnsettled = tranches.filter(
    (t) => !t.settled && Number(t.expiry) <= nowSec
  );

  if (customModeBWatching.length > 0) {
    const summary = customModeBWatching
      .map(
        (t) =>
          `${t.symbol} (exp ${new Date(Number(t.expiry) * 1000).toISOString()})`
      )
      .join(", ");
    console.log(
      `[keeper] Watching ${customModeBWatching.length} custom Mode B tranche${
        customModeBWatching.length === 1 ? "" : "s"
      } for expiry settlement: ${summary}`
    );
  }

  const allNeededUnderlyings = [
    ...active.map((t) => t.underlying),
    ...expiredUnsettled.map((t) => t.underlying),
  ];

  if (allNeededUnderlyings.length === 0) {
    console.log(
      `[keeper] Found ${trancheIds.length} tranches (${customModeBWatching.length} custom Mode B watching), 0 active Mode A quotes or settleable expiries.`
    );
    return;
  }

  const spotsByAddr = await fetchInkV3PoolSpots(
    publicClient,
    allNeededUnderlyings,
    V3_ORACLE_QUOTE_USD_ADDRESS
  );

  // 1. Settle ANY expired unsettled tranche (both canonical Mode A and custom Mode B) via settleTranche
  for (const t of expiredUnsettled) {
    const modeLabel = t.vaultEnabled ? "Mode A" : "Custom Mode B";
    const liveSpotUsd = spotsByAddr.get(t.underlying.toLowerCase());
    if (!liveSpotUsd) {
      console.warn(
        `[keeper] Warning: no Ink V3 oracle pool found to settle ${t.symbol} [${modeLabel}] (${t.underlying}); skipping.`
      );
      continue;
    }
    const settlementSpotE8 = BigInt(Math.round(liveSpotUsd * 1e8));
    if (dryRun) {
      console.log(
        `[keeper] --dry-run would settle ${t.symbol} [${modeLabel}] (${t.trancheId}) at spot=$${liveSpotUsd.toFixed(
          2
        )} (${settlementSpotE8})`
      );
      continue;
    }

    try {
      const settleHash = await walletClient.writeContract({
        address: vaultAddress,
        abi: VAULT_COMMON_ABI,
        functionName: "settleTranche",
        args: [t.trancheId, settlementSpotE8],
        account,
      });
      const settleReceipt = await publicClient.waitForTransactionReceipt({
        hash: settleHash,
      });
      console.log(
        `[keeper] settleTranche confirmed | symbol=${t.symbol} | mode=${modeLabel} | spot=$${liveSpotUsd.toFixed(
          2
        )} | tx=${settleHash} | status=${settleReceipt.status}`
      );
    } catch (err) {
      console.error(
        `[keeper] settleTranche failed | symbol=${t.symbol} | mode=${modeLabel}:`,
        err?.shortMessage || err?.message || err
      );
    }
  }

  // 2. Refresh Black-Scholes capped quotes for active vault-enabled tranches
  if (active.length === 0) {
    return;
  }

  const halfMaxAge = Number(maxQuoteAge) / 2;
  const updates = [];
  let shouldPush = false;
  const reasons = [];

  for (const t of active) {
    const addrLower = t.underlying.toLowerCase();
    const liveSpotUsd = spotsByAddr.get(addrLower);
    if (!liveSpotUsd) {
      console.warn(
        `[keeper] Warning: no Ink V3 oracle pool spot found for ${t.symbol} (${t.underlying}); skipping.`
      );
      continue;
    }

    const strikeUsd = Number(t.strikeE8) / 1e8;
    const maxPayoutPerShareUsd = Number(t.maxPayoutPerShareE6) / 1e6;
    const oldMarkE8 = Number(t.markPricePerSlipE8);
    const timeToExpiryYears = Math.max(
      0,
      (Number(t.expiry) - nowSec) / SECONDS_PER_YEAR
    );
    const iv = resolveIv(t.underlying, t.symbol);

    const computedMarkE8 = computeCappedMarkPriceE8({
      spotUsd: liveSpotUsd,
      strikeUsd,
      isCall: Boolean(t.isCall),
      maxPayoutPerShareUsd,
      maxPayoutPerShareE6: t.maxPayoutPerShareE6,
      timeToExpiryYears,
      iv,
    });

    const computedSpotE8 = Math.round(liveSpotUsd * 1e8);
    const driftPct =
      oldMarkE8 > 0 ? ((computedMarkE8 - oldMarkE8) / oldMarkE8) * 100 : 100;
    const quoteAgeSec = nowSec - Number(t.quoteUpdatedAt);

    if (Math.abs(driftPct) >= DRIFT_THRESHOLD_PCT) {
      shouldPush = true;
      reasons.push(`${t.symbol} drift ${driftPct.toFixed(2)}%`);
    }
    if (quoteAgeSec >= halfMaxAge) {
      shouldPush = true;
      reasons.push(`${t.symbol} age ${quoteAgeSec}s >= ${halfMaxAge}s`);
    }

    updates.push({
      trancheId: t.trancheId,
      symbol: t.symbol,
      liveSpotUsd,
      strikeUsd,
      computedMarkE8,
      computedSpotE8,
      oldMarkE8,
      driftPct,
      quoteAgeSec,
    });
  }

  if (updates.length === 0) {
    console.warn("[keeper] No tranches had live Ink V3 pool spot prices available.");
    return;
  }

  console.log(
    `\n[keeper] ${new Date().toISOString()} | Ink 57073 | vault=${vaultAddress}`
  );
  console.log(formatTable(updates));

  if (dryRun) {
    console.log(
      `\n[keeper] --dry-run complete (${updates.length} tranche(s), wouldUpdate=${shouldPush}${
        reasons.length ? `, reasons: ${reasons.join("; ")}` : ""
      }).`
    );
    return;
  }

  if (!shouldPush) {
    console.log(
      `[keeper] No tranche exceeded ${DRIFT_THRESHOLD_PCT}% drift or ${halfMaxAge}s age. Skipping tx.`
    );
    return;
  }

  const ids = updates.map((u) => u.trancheId);
  const markPricesE8 = updates.map((u) => BigInt(u.computedMarkE8));
  const spotsE8 = updates.map((u) => BigInt(u.computedSpotE8));

  const txHash = await walletClient.writeContract({
    address: vaultAddress,
    abi: VAULT_COMMON_ABI,
    functionName: "updateQuotes",
    args: [ids, markPricesE8, spotsE8],
    account,
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  const gasSpentWei = receipt.gasUsed * (receipt.effectiveGasPrice ?? 0n);
  const balanceWei = await publicClient.getBalance({ address: account.address });

  console.log(
    `[keeper] updateQuotes confirmed | tx=${txHash} | status=${
      receipt.status
    } | gasSpent=${formatEther(gasSpentWei)} ETH | keeperBalance=${formatEther(
      balanceWei
    )} ETH`
  );
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has("--dry-run");
  const runOnce = args.has("--once") || dryRun;

  const { factoryAddress, vaultAddress } = resolveAddresses();

  const publicClient = createPublicClient({
    chain: inkChain,
    transport: http(RPC_URL, { timeout: 20_000, retryCount: 2 }),
  });

  let account = null;
  let walletClient = null;
  if (!dryRun) {
    account = loadKeeperAccount();
    walletClient = createWalletClient({
      account,
      chain: inkChain,
      transport: http(RPC_URL, { timeout: 20_000, retryCount: 2 }),
    });
    console.log(`[keeper] Loaded keeper wallet ${account.address} (Ink 57073)`);
  }

  const execute = async () => {
    try {
      await runCycle({
        publicClient,
        walletClient,
        account,
        factoryAddress,
        vaultAddress,
        dryRun,
      });
    } catch (err) {
      console.error(
        `[keeper] Cycle error (${new Date().toISOString()}):`,
        err?.shortMessage || err?.message || err
      );
      if (runOnce) {
        process.exitCode = 1;
      }
    }
  };

  await execute();

  if (runOnce) {
    return;
  }

  console.log(
    `[keeper] Watching Ink Mainnet (57073) every ${INTERVAL_SEC}s (drift >= ${DRIFT_THRESHOLD_PCT}%)...`
  );
  const timer = setInterval(execute, Math.max(10, INTERVAL_SEC) * 1000);

  const shutdown = () => {
    clearInterval(timer);
    console.log("[keeper] Shutting down cleanly.");
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[keeper] Fatal startup error:", err?.message || err);
  process.exit(1);
});
