#!/usr/bin/env node
/**
 * Slips Market Automated Quote Keeper (Robinhood Chain 4663)
 *
 * Fetches live 4663 tokenized stock spot prices from DexScreener, computes capped-spread
 * Black-Scholes fair mark prices with intrinsic floors & sanity clamps, and updates
 * SlipsVault quotes whenever drift >= 0.5% or quote age >= maxQuoteAge / 2.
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
const DEFAULT_DEPLOYMENTS_PATH = path.join(REPO_ROOT, "contracts", "deployments", "4663.json");

const RPC_URL = process.env.ROBINHOOD_RPC_URL || "https://rpc.mainnet.chain.robinhood.com";
const INTERVAL_SEC = Number(process.env.KEEPER_INTERVAL_SEC || 180);
const DRIFT_THRESHOLD_PCT = Number(process.env.KEEPER_DRIFT_PCT || 0.5);
const RISK_FREE_RATE = 0.045;
const SECONDS_PER_YEAR = 31_536_000;
const MIN_MARK_E8 = 20_000; // $0.000200 / slip floor

const DEFAULT_IV_BY_ADDRESS = {
  "0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec": 0.45, // NVDA
  "0x322f0929c4625ed5bad873c95208d54e1c003b2d": 0.6, // TSLA
  "0xec262a75e413fafd0df80480274532c79d42da09": 0.85, // MSTR
};

const DEFAULT_IV_BY_SYMBOL = {
  NVDA: 0.45,
  TSLA: 0.6,
  MSTR: 0.85,
};

const FALLBACK_IV = 0.55;

const robinhoodChain = defineChain({
  id: 4663,
  name: "Robinhood Chain",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: [RPC_URL] },
  },
});

const FACTORY_ABI = parseAbi([
  "function getAllTrancheIds() external view returns (bytes32[])",
]);

const VAULT_COMMON_ABI = parseAbi([
  "function maxQuoteAge() external view returns (uint64)",
  "function maxTrancheUtilizationBps() external view returns (uint16)",
  "function updateQuotes(bytes32[] ids, uint256[] markPricesE8, uint256[] spotsE8) external",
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

const VAULT_GET_TRANCHE_V1_ABI = [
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
      "Missing SLIPS_FACTORY or SLIPS_VAULT (set env vars or populate contracts/deployments/4663.json)"
    );
  }

  return { factoryAddress, vaultAddress };
}

function loadKeeperAccount() {
  const keyFile =
    process.env.SLIPS_KEEPER_KEY_FILE ||
    path.join(os.homedir(), ".robinhood-keys", "slips-keeper.key");

  if (!fs.existsSync(keyFile)) {
    throw new Error(`Keeper key file not found at ${keyFile}`);
  }

  const raw = fs.readFileSync(keyFile, "utf8").trim();
  const hexKey = raw.startsWith("0x") ? raw : `0x${raw}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(hexKey)) {
    throw new Error("Keeper key file does not contain a valid 32-byte hex private key");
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
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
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
  const d1 = (Math.log(spot / strike) + (rate + 0.5 * sigma * sigma) * tYears) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  return spot * normCdf(d1) - strike * Math.exp(-rate * tYears) * normCdf(d2);
}

function bsPut(spot, strike, tYears, rate, sigma) {
  if (strike <= 0) return 0;
  if (tYears <= 0 || sigma <= 0) return Math.max(strike - spot, 0);
  const sqrtT = Math.sqrt(tYears);
  const d1 = (Math.log(spot / strike) + (rate + 0.5 * sigma * sigma) * tYears) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  return strike * Math.exp(-rate * tYears) * normCdf(-d2) - spot * normCdf(-d1);
}

function resolveIv(underlyingAddress, symbol) {
  const byAddr = DEFAULT_IV_BY_ADDRESS[underlyingAddress.toLowerCase()];
  if (byAddr !== undefined) return byAddr;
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
    const longCall = bsCall(spotUsd, strikeUsd, timeToExpiryYears, RISK_FREE_RATE, iv);
    const shortCall = bsCall(
      spotUsd,
      strikeUsd + maxPayoutPerShareUsd,
      timeToExpiryYears,
      RISK_FREE_RATE,
      iv
    );
    spreadPerShare = Math.max(0, longCall - shortCall);
    cappedIntrinsic = Math.min(Math.max(0, spotUsd - strikeUsd), maxPayoutPerShareUsd);
  } else {
    const longPut = bsPut(spotUsd, strikeUsd, timeToExpiryYears, RISK_FREE_RATE, iv);
    const lowerStrike = Math.max(0, strikeUsd - maxPayoutPerShareUsd);
    const shortPut =
      lowerStrike > 0 ? bsPut(spotUsd, lowerStrike, timeToExpiryYears, RISK_FREE_RATE, iv) : 0;
    spreadPerShare = Math.max(0, longPut - shortPut);
    cappedIntrinsic = Math.min(Math.max(0, strikeUsd - spotUsd), maxPayoutPerShareUsd);
  }

  const fairPerShareUsd = Math.max(spreadPerShare, cappedIntrinsic);
  const rawMarkE8 = Math.round((fairPerShareUsd / 1000) * 1e8);

  const maxPayoutPerSlipE8 = Math.floor((Number(maxPayoutPerShareE6) * 100) / 1000);
  const upperClampE8 = Math.max(1, Math.floor((maxPayoutPerSlipE8 * 95) / 100));
  const lowerClampE8 = Math.min(MIN_MARK_E8, upperClampE8);

  return Math.min(upperClampE8, Math.max(lowerClampE8, rawMarkE8));
}

async function fetchDexScreenerSpots(underlyingAddresses) {
  const unique = [...new Set(underlyingAddresses.map((a) => a.toLowerCase()))];
  const spots = new Map();
  if (unique.length === 0) return spots;

  const url = `https://api.dexscreener.com/latest/dex/tokens/${unique.join(",")}`;
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    throw new Error(`DexScreener HTTP ${res.status}: ${res.statusText}`);
  }

  const data = await res.json();
  const pairs = Array.isArray(data?.pairs) ? data.pairs : [];

  const bestByAddr = new Map();
  for (const pair of pairs) {
    if (pair?.chainId !== "robinhood") continue;
    const baseAddr = pair?.baseToken?.address?.toLowerCase();
    if (!baseAddr || !unique.includes(baseAddr)) continue;

    const priceUsd = Number(pair?.priceUsd);
    const liquidityUsd = Number(pair?.liquidity?.usd || 0);
    if (!Number.isFinite(priceUsd) || priceUsd <= 0) continue;

    const prev = bestByAddr.get(baseAddr);
    if (!prev || liquidityUsd > prev.liquidityUsd) {
      bestByAddr.set(baseAddr, { priceUsd, liquidityUsd, pairAddress: pair.pairAddress });
    }
  }

  for (const [addr, info] of bestByAddr.entries()) {
    spots.set(addr, info.priceUsd);
  }

  return spots;
}

async function detectVaultV2(publicClient, vaultAddress) {
  try {
    await publicClient.readContract({
      address: vaultAddress,
      abi: VAULT_COMMON_ABI,
      functionName: "maxTrancheUtilizationBps",
    });
    return true;
  } catch {
    return false;
  }
}

function formatTable(rows) {
  const headers = ["symbol", "liveSpot", "strike", "computedMark", "oldMark", "driftPct"];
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

async function runCycle({ publicClient, walletClient, account, factoryAddress, vaultAddress, isV2, dryRun }) {
  const nowSec = Math.floor(Date.now() / 1000);
  const [trancheIds, maxQuoteAge] = await Promise.all([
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
  ]);

  if (!trancheIds || trancheIds.length === 0) {
    console.log(`[keeper] No tranches registered on factory ${factoryAddress}.`);
    return;
  }

  const trancheAbi = isV2 ? VAULT_GET_TRANCHE_V2_ABI : VAULT_GET_TRANCHE_V1_ABI;
  const tranches = await Promise.all(
    trancheIds.map((id) =>
      publicClient.readContract({
        address: vaultAddress,
        abi: trancheAbi,
        functionName: "getTranche",
        args: [id],
      })
    )
  );

  const active = tranches.filter((t) => {
    const enabled = isV2 ? Boolean(t.vaultEnabled) : true;
    return enabled && !t.settled && Number(t.expiry) > nowSec;
  });

  if (active.length === 0) {
    console.log(`[keeper] Found ${trancheIds.length} tranches, 0 active unsettled vault-enabled tranches.`);
    return;
  }

  const spotsByAddr = await fetchDexScreenerSpots(active.map((t) => t.underlying));
  const halfMaxAge = Number(maxQuoteAge) / 2;

  const updates = [];
  let shouldPush = false;
  const reasons = [];

  for (const t of active) {
    const addrLower = t.underlying.toLowerCase();
    const liveSpotUsd = spotsByAddr.get(addrLower);
    if (!liveSpotUsd) {
      console.warn(`[keeper] Warning: no Robinhood DexScreener USD pair found for ${t.symbol} (${t.underlying}); skipping.`);
      continue;
    }

    const strikeUsd = Number(t.strikeE8) / 1e8;
    const maxPayoutPerShareUsd = Number(t.maxPayoutPerShareE6) / 1e6;
    const oldMarkE8 = Number(t.markPricePerSlipE8);
    const timeToExpiryYears = Math.max(0, (Number(t.expiry) - nowSec) / SECONDS_PER_YEAR);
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
    const driftPct = oldMarkE8 > 0 ? ((computedMarkE8 - oldMarkE8) / oldMarkE8) * 100 : 100;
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
    console.warn("[keeper] No tranches had live DexScreener spot prices available.");
    return;
  }

  console.log(`\n[keeper] ${new Date().toISOString()} | vault=${vaultAddress} (${isV2 ? "v2" : "v1-compat"})`);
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
    console.log(`[keeper] No tranche exceeded ${DRIFT_THRESHOLD_PCT}% drift or ${halfMaxAge}s age. Skipping tx.`);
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
    `[keeper] updateQuotes confirmed | tx=${txHash} | status=${receipt.status} | gasSpent=${formatEther(
      gasSpentWei
    )} ETH | keeperBalance=${formatEther(balanceWei)} ETH`
  );
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has("--dry-run");
  const runOnce = args.has("--once") || dryRun;

  const { factoryAddress, vaultAddress } = resolveAddresses();

  const publicClient = createPublicClient({
    chain: robinhoodChain,
    transport: http(RPC_URL, { timeout: 20_000, retryCount: 2 }),
  });

  let account = null;
  let walletClient = null;
  if (!dryRun) {
    account = loadKeeperAccount();
    walletClient = createWalletClient({
      account,
      chain: robinhoodChain,
      transport: http(RPC_URL, { timeout: 20_000, retryCount: 2 }),
    });
    console.log(`[keeper] Loaded keeper wallet ${account.address}`);
  }

  const isV2 = await detectVaultV2(publicClient, vaultAddress);
  if (!isV2) {
    console.log("[keeper] Note: target SlipsVault is v1 (no maxTrancheUtilizationBps); using v1 TrancheData ABI.");
  }

  const execute = async () => {
    try {
      await runCycle({
        publicClient,
        walletClient,
        account,
        factoryAddress,
        vaultAddress,
        isV2,
        dryRun,
      });
    } catch (err) {
      console.error(`[keeper] Cycle error (${new Date().toISOString()}):`, err?.shortMessage || err?.message || err);
      if (runOnce) {
        process.exitCode = 1;
      }
    }
  };

  await execute();

  if (runOnce) {
    return;
  }

  console.log(`[keeper] Watching every ${INTERVAL_SEC}s (drift >= ${DRIFT_THRESHOLD_PCT}%)...`);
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
