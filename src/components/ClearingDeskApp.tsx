"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  Check,
  Copy,
  RefreshCw,
  Terminal,
  Wallet,
} from "lucide-react";
import { CLIP_CONTRACTS } from "@/lib/contracts/abis";
import {
  formatExpiryShort,
  priceOptionSlip,
  resolveExpiryTimestamp,
  SLIPS_PER_SHARE,
} from "@/lib/pricing/blackScholes";
import type {
  ChainStatus,
  MarketsPayload,
  OptionSide,
  ReferenceTranche,
  UnderlyingMarket,
} from "@/lib/protocol/types";
import {
  connectRobinhoodWallet,
  getEthereumProvider,
  ROBINHOOD_EXPLORER_PUBLIC,
  truncateAddress,
} from "@/lib/wallet/robinhoodWallet";
import { ClearingDiagram } from "@/components/ClearingDiagram";
import { MintDrawer } from "@/components/MintDrawer";
import { PayoffChart } from "@/components/PayoffChart";

const DEFAULT_IV: Record<string, number> = {
  NVDA: 58,
  TSLA: 68,
  MSTR: 85,
  SPY: 22,
  AAPL: 32,
  GOOGL: 36,
  AMD: 54,
};

const EXPIRY_OPTIONS = [7, 14, 30, 60, 90] as const;

const COMPARISON_ROWS = [
  {
    dimension: "Liquidity Model",
    otc: "Bilateral peer-to-peer listings; each order sits isolated until filled.",
    clip: "Fungible ERC-20 tranches pooled in continuous Uniswap v4 AMMs.",
  },
  {
    dimension: "Minimum Ticket Size",
    otc: "Fixed by maker lot size or single-contract minimums.",
    clip: "1 share = 1,000 slips — trade fractional cents per slip.",
  },
  {
    dimension: "Price Discovery",
    otc: "Discrete manual asks with wide bid-ask gaps and stale quotes.",
    clip: "Continuous x·y=k curve repricing plus arbitrageur convergence.",
  },
  {
    dimension: "Composability",
    otc: "Non-fungible order IDs locked inside a custom desk contract.",
    clip: "Standard ERC-20 transfers, LP positions, vaults, and wallets.",
  },
  {
    dimension: "Exit Before Expiry",
    otc: "Must find a secondary buyer for the exact order slot or hold to expiry.",
    clip: "Swap slips back to USDC/USDG on Uniswap at any block before expiry.",
  },
  {
    dimension: "Aggregator Routing",
    otc: "Invisible to DEX routers; requires custom desk UI integration.",
    clip: "Native swap routing across any EVM DEX aggregator on Chain 4663.",
  },
] as const;

function roundStrikeClean(val: number): number {
  if (val >= 200) return Math.round(val / 5) * 5;
  if (val >= 50) return Math.round(val);
  return Number((Math.round(val * 2) / 2).toFixed(2));
}

function formatCompactUsd(val: number): string {
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  return `$${val.toFixed(0)}`;
}

function formatSlipPrice(val: number): string {
  if (val < 0.01) return `$${val.toFixed(5)}`;
  if (val < 1) return `$${val.toFixed(4)}`;
  return `$${val.toFixed(3)}`;
}

interface ClearingDeskAppProps {
  initialChainStatus: ChainStatus | null;
  initialMarkets: MarketsPayload | null;
  initialChainError?: string | null;
  initialMarketsError?: string | null;
  anchorNowMs: number;
}

export function ClearingDeskApp({
  initialChainStatus,
  initialMarkets,
  initialChainError = null,
  initialMarketsError = null,
  anchorNowMs,
}: ClearingDeskAppProps) {
  const [chainStatus, setChainStatus] = useState<ChainStatus | null>(
    initialChainStatus
  );
  const [chainError, setChainError] = useState<string | null>(initialChainError);
  const [marketsData, setMarketsData] = useState<MarketsPayload | null>(
    initialMarkets
  );
  const [marketsError, setMarketsError] = useState<string | null>(
    initialMarketsError
  );
  const [refreshing, setRefreshing] = useState(false);

  const markets = useMemo(
    () => marketsData?.markets ?? [],
    [marketsData]
  );
  const referenceTranches = useMemo(
    () => marketsData?.referenceTranches ?? [],
    [marketsData]
  );

  // Selected tranche & ticket state
  const defaultMarket = markets[0] ?? null;
  const [selectedSymbol, setSelectedSymbol] = useState<string>(
    defaultMarket?.symbol ?? "NVDA"
  );
  const [side, setSide] = useState<OptionSide>("call");
  const [strikeInput, setStrikeInput] = useState<string>(() =>
    defaultMarket
      ? String(roundStrikeClean(defaultMarket.priceUsd * 1.05))
      : "130"
  );
  const [expiryDays, setExpiryDays] = useState<number>(30);
  const [ivPct, setIvPct] = useState<number>(
    defaultMarket ? DEFAULT_IV[defaultMarket.symbol] ?? 55 : 58
  );
  const [sharesInput, setSharesInput] = useState<string>("1");
  const [trancheFilter, setTrancheFilter] = useState<"all" | "call" | "put">(
    "all"
  );
  const [activeTrancheId, setActiveTrancheId] = useState<string | null>(
    referenceTranches[0]?.id ?? null
  );

  // Drawer & Wallet state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [walletAddress, setWalletAddress] = useState<`0x${string}` | null>(null);
  const [walletNotice, setWalletNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const activeMarket: UnderlyingMarket | null = useMemo(() => {
    if (markets.length === 0) return null;
    return (
      markets.find((m) => m.symbol === selectedSymbol) ?? markets[0] ?? null
    );
  }, [markets, selectedSymbol]);

  const parsedStrike = useMemo(() => {
    const n = Number(strikeInput);
    if (Number.isFinite(n) && n > 0) return n;
    return activeMarket ? roundStrikeClean(activeMarket.priceUsd) : 100;
  }, [strikeInput, activeMarket]);

  const parsedShares = useMemo(() => {
    const n = Number(sharesInput);
    if (Number.isFinite(n) && n >= 0.1 && n <= 100) return n;
    if (Number.isFinite(n) && n > 100) return 100;
    if (Number.isFinite(n) && n > 0 && n < 0.1) return 0.1;
    return 1;
  }, [sharesInput]);

  const liveQuote = useMemo(() => {
    if (!activeMarket) return null;
    const expiryTimestamp = resolveExpiryTimestamp(expiryDays, anchorNowMs);
    return priceOptionSlip({
      symbol: activeMarket.symbol,
      spotUsd: activeMarket.priceUsd,
      side,
      strike: parsedStrike,
      expiryDays,
      expiryTimestamp,
      ivPct,
      shares: parsedShares,
    });
  }, [activeMarket, side, parsedStrike, expiryDays, ivPct, parsedShares, anchorNowMs]);

  const filteredTranches = useMemo(() => {
    if (trancheFilter === "all") return referenceTranches;
    return referenceTranches.filter((t) => t.side === trancheFilter);
  }, [referenceTranches, trancheFilter]);

  const refreshLiveTelemetry = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true);
    try {
      const [statusRes, marketsRes] = await Promise.all([
        fetch("/api/chain-status", { cache: "no-store" }),
        fetch("/api/markets", { cache: "no-store" }),
      ]);

      if (statusRes.ok) {
        const s = (await statusRes.json()) as ChainStatus;
        setChainStatus(s);
        setChainError(null);
      } else {
        setChainError(`RPC status unavailable (HTTP ${statusRes.status})`);
      }

      if (marketsRes.ok) {
        const m = (await marketsRes.json()) as MarketsPayload;
        setMarketsData(m);
        setMarketsError(null);
        // If we started empty, sync initial ticket selection cleanly
        if (m.markets.length > 0 && !activeMarket) {
          const first = m.markets[0];
          setSelectedSymbol(first.symbol);
          setStrikeInput(String(roundStrikeClean(first.priceUsd * 1.05)));
          setIvPct(DEFAULT_IV[first.symbol] ?? 55);
        }
      } else {
        setMarketsError(`Market feed unavailable (HTTP ${marketsRes.status})`);
      }
    } catch {
      setChainError("Live telemetry request failed");
    } finally {
      if (showSpinner) setRefreshing(false);
    }
  }, [activeMarket]);

  useEffect(() => {
    const initialTimer =
      !initialMarkets || !initialChainStatus
        ? setTimeout(() => {
            void refreshLiveTelemetry(false);
          }, 0)
        : null;
    const interval = setInterval(() => {
      void refreshLiveTelemetry(false);
    }, 22_000);
    return () => {
      if (initialTimer) clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, [initialMarkets, initialChainStatus, refreshLiveTelemetry]);

  // Listen to EIP-1193 account changes if wallet is present
  useEffect(() => {
    const provider = getEthereumProvider();
    if (!provider?.on) return;
    const onAccountsChanged = (accounts: unknown) => {
      const list = Array.isArray(accounts) ? accounts : [];
      setWalletAddress(list[0] ? (String(list[0]) as `0x${string}`) : null);
    };
    provider.on("accountsChanged", onAccountsChanged);
    return () => {
      provider.removeListener?.("accountsChanged", onAccountsChanged);
    };
  }, []);

  const handleSelectUnderlying = (
    symbol: string,
    nextSide: OptionSide = side,
    scrollToDesk = false
  ) => {
    const found = markets.find((m) => m.symbol === symbol);
    setSelectedSymbol(symbol);
    setActiveTrancheId(null);
    if (found) {
      const mult = nextSide === "call" ? 1.05 : 0.95;
      setStrikeInput(String(roundStrikeClean(found.priceUsd * mult)));
      setIvPct(DEFAULT_IV[found.symbol] ?? 50);
    }
    if (scrollToDesk) {
      document.getElementById("desk")?.scrollIntoView({ behavior: "smooth" });
    }
  };

  const handleLoadTranche = (tranche: ReferenceTranche) => {
    setActiveTrancheId(tranche.id);
    setSelectedSymbol(tranche.symbol);
    setSide(tranche.side);
    setStrikeInput(String(tranche.strike));
    setExpiryDays(tranche.expiryDays);
    setIvPct(tranche.ivPct);
    setSharesInput(String(tranche.shares));
  };

  const handleSideToggle = (nextSide: OptionSide) => {
    setSide(nextSide);
    setActiveTrancheId(null);
    if (activeMarket) {
      const mult = nextSide === "call" ? 1.05 : 0.95;
      setStrikeInput(String(roundStrikeClean(activeMarket.priceUsd * mult)));
    }
  };

  const handleQuickStrike = (pctOffset: number) => {
    if (!activeMarket) return;
    setActiveTrancheId(null);
    setStrikeInput(
      String(roundStrikeClean(activeMarket.priceUsd * (1 + pctOffset)))
    );
  };

  const handleConnectWallet = useCallback(async (): Promise<`0x${string}` | null> => {
    setWalletNotice(null);
    try {
      const res = await connectRobinhoodWallet();
      setWalletAddress(res.address);
      return res.address;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to connect wallet on 4663.";
      setWalletNotice(msg);
      return null;
    }
  }, []);

  const handleCopyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const drawerParams = useMemo(
    () => ({
      symbol: activeMarket?.symbol ?? selectedSymbol,
      spotUsd: activeMarket?.priceUsd ?? 0,
      side,
      strike: parsedStrike,
      expiryDays,
      ivPct,
      shares: parsedShares,
    }),
    [activeMarket, selectedSymbol, side, parsedStrike, expiryDays, ivPct, parsedShares]
  );

  const strikePresets =
    side === "call"
      ? [
          { label: "ATM", offset: 0 },
          { label: "+5%", offset: 0.05 },
          { label: "+10%", offset: 0.1 },
        ]
      : [
          { label: "ATM", offset: 0 },
          { label: "-5%", offset: -0.05 },
          { label: "-10%", offset: -0.1 },
        ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F6F1] text-[#0D1B2A]">
      {/* BAND 0: Top Bar (56px, max-w-[1160px], 1px bottom rule) */}
      <header className="sticky top-0 z-30 bg-[#F7F6F1]/95 backdrop-blur-xs border-b border-[#DDD9CE]">
        <div className="max-w-[1160px] mx-auto px-4 h-[56px] flex items-center justify-between gap-3">
          {/* Brand */}
          <a href="#" className="flex items-center gap-2 shrink-0">
            <span className="font-serif text-[23px] leading-none tracking-[-0.01em] text-[#0D1B2A]">
              Clip Markets
            </span>
            <span className="font-mono text-[10.5px] font-semibold px-1.5 py-0.5 border border-[#DDD9CE] bg-[#EFECE4] text-[#0D1B2A] rounded-[2px]">
              $CLIP
            </span>
          </a>

          {/* Center Nav */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6"
          >
            {[
              { label: "Desk", href: "#desk" },
              { label: "Mechanics", href: "#mechanics" },
              { label: "Markets", href: "#markets" },
              { label: "Spec", href: "#spec" },
              { label: "MCP", href: "#telemetry" },
            ].map((item) => (
              <a
                key={item.label}
                href={item.href}
                className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#4A5568] hover:text-[#0D1B2A] transition-colors"
              >
                {item.label}
              </a>
            ))}
          </nav>

          {/* Right Live 4663 Indicator + Wallet */}
          <div className="flex items-center gap-2.5 shrink-0">
            {chainStatus ? (
              <a
                href={`${chainStatus.explorerBaseUrl}/block/${chainStatus.blockNumber}`}
                target="_blank"
                rel="noopener noreferrer"
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 border border-[#DDD9CE] bg-[#FCFBF8] hover:border-[#0E9F6E] rounded-[3px] font-mono text-[11px] text-[#0D1B2A] transition-colors"
                title={`Robinhood Chain 4663 · RPC latency ${chainStatus.rpcLatencyMs}ms`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#0E9F6E]" />
                <span>
                  4663 · #{chainStatus.blockNumber.toLocaleString("en-US")} ·{" "}
                  {chainStatus.gasPriceGwei} gwei
                </span>
              </a>
            ) : (
              <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 border border-[#DDD9CE] bg-[#EFECE4] rounded-[3px] font-mono text-[11px] text-[#718096]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#C93636]" />
                {chainError ? "4663 · unavailable" : "4663 · syncing"}
              </span>
            )}

            <button
              type="button"
              onClick={() => void handleConnectWallet()}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] font-mono text-[11.5px] font-medium border transition-colors cursor-pointer ${
                walletAddress
                  ? "border-[#0E9F6E] bg-[#E6F5EF] text-[#0D1B2A]"
                  : "border-[#0D1B2A] bg-[#FCFBF8] hover:bg-[#0D1B2A] hover:text-[#FCFBF8] text-[#0D1B2A]"
              }`}
            >
              <Wallet className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>
                {walletAddress ? truncateAddress(walletAddress) : "Connect 4663"}
              </span>
            </button>
          </div>
        </div>

        {/* Inline honest wallet notice (only when user attempts connect without provider) */}
        {walletNotice && (
          <div className="border-t border-[#DDD9CE] bg-[#FBECEC] px-4 py-1.5">
            <div className="max-w-[1160px] mx-auto flex items-center justify-between gap-2 font-mono text-[11px] text-[#C93636]">
              <span>{walletNotice}</span>
              <button
                type="button"
                onClick={() => setWalletNotice(null)}
                className="underline cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">
        {/* BAND 1: Compressed Editorial Header + Mechanical Schematic */}
        <section className="pt-5 pb-4">
          <div className="max-w-[1160px] mx-auto px-4 text-center mb-4">
            <h1 className="font-serif text-[36px] sm:text-[48px] leading-[1.04] tracking-[-0.015em] text-[#0D1B2A] font-normal">
              Stock options you trade
              <br />
              <em className="italic text-[#0E9F6E]">like normal coins.</em>
            </h1>
            <p className="mt-2 text-[14.5px] sm:text-[15.5px] text-[#4A5568] max-w-[680px] mx-auto leading-snug">
              Wrap fractional NVDA, TSLA, and MSTR calls &amp; puts into ERC-20
              slips and trade them straight on Uniswap.
            </p>
          </div>

          <ClearingDiagram
            activeSymbol={activeMarket?.symbol ?? "NVDA"}
            activeSlipTicker={liveQuote?.slipTicker ?? "cNVDA-130-JAN27"}
          />
        </section>

        {/* BAND 2: Clearing Desk (Immediately Above the Fold) */}
        <section id="desk" className="py-5 scroll-mt-16">
          <div className="max-w-[1160px] mx-auto px-4">
            {marketsError && markets.length === 0 && (
              <div className="mb-5 border border-[#C93636] bg-[#FBECEC] px-4 py-3 rounded-[4px] flex flex-wrap items-center justify-between gap-3">
                <div className="font-mono text-[12px] text-[#C93636]">
                  Live Robinhood Chain (4663) stock feeds are currently
                  unavailable ({marketsError}). Clip Markets never displays
                  fabricated prices.
                </div>
                <button
                  type="button"
                  onClick={() => void refreshLiveTelemetry(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 border border-[#C93636] bg-[#FCFBF8] text-[#C93636] font-mono text-[11px] rounded-[3px] cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Retry Feed
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* RIGHT COLUMN (Mobile FIRST: order-1): Clip Mint & Price Ticket */}
              <div className="order-1 lg:order-none lg:col-start-8 lg:col-span-5 lg:row-start-1 lg:row-span-2 lg:sticky lg:top-[72px]">
                <div className="border border-[#DDD9CE] bg-[#FCFBF8] rounded-[4px] overflow-hidden">
                  {/* Ticket Header */}
                  <div className="flex items-center justify-between px-4 py-3 border-b border-[#DDD9CE] bg-[#EFECE4]/55">
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#718096]">
                        Clearing Ticket · 1 Share = 1,000 Slips
                      </div>
                      <h2 className="font-serif text-[22px] leading-tight text-[#0D1B2A]">
                        Mint &amp; Price Option Slips
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => void refreshLiveTelemetry(true)}
                      className="p-1.5 border border-[#DDD9CE] bg-[#FCFBF8] hover:bg-[#EFECE4] rounded-[3px] text-[#4A5568] cursor-pointer"
                      title="Refresh live 4663 prices & block telemetry"
                      aria-label="Refresh live prices"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`}
                        strokeWidth={1.5}
                      />
                    </button>
                  </div>

                  {/* Ticket Form Body */}
                  <div className="p-4 space-y-3.5">
                    {/* Underlying Stock Selector */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label
                          htmlFor="underlying-select"
                          className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#4A5568]"
                        >
                          Underlying Stock (4663)
                        </label>
                        {activeMarket && (
                          <span className="font-mono text-[10.5px] text-[#718096]">
                            {activeMarket.dexId} · {activeMarket.quoteSymbol}
                          </span>
                        )}
                      </div>
                      <select
                        id="underlying-select"
                        value={activeMarket?.symbol ?? ""}
                        disabled={markets.length === 0}
                        onChange={(e) => handleSelectUnderlying(e.target.value)}
                        className="w-full h-10 px-3 border border-[#DDD9CE] bg-[#EFECE4]/70 rounded-[3px] font-mono text-[13px] font-medium text-[#0D1B2A] focus:outline-none focus:border-[#0D1B2A]"
                      >
                        {markets.length === 0 ? (
                          <option value="">Live 4663 feed unavailable</option>
                        ) : (
                          markets.map((m) => (
                            <option key={m.symbol} value={m.symbol}>
                              {m.symbol} — ${m.priceUsd.toFixed(2)} ({m.dexId})
                            </option>
                          ))
                        )}
                      </select>
                    </div>

                    {/* Call / Put Segmented Toggle */}
                    <div
                      className="grid grid-cols-2 border border-[#DDD9CE] bg-[#EFECE4] p-0.5 rounded-[3px]"
                      role="group"
                      aria-label="Option side"
                    >
                      <button
                        type="button"
                        onClick={() => handleSideToggle("call")}
                        className={`py-2 font-mono text-[12px] font-semibold rounded-[2px] transition-colors cursor-pointer ${
                          side === "call"
                            ? "bg-[#0E9F6E] text-[#FCFBF8]"
                            : "text-[#4A5568] hover:text-[#0D1B2A]"
                        }`}
                      >
                        Call (Upside)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSideToggle("put")}
                        className={`py-2 font-mono text-[12px] font-semibold rounded-[2px] transition-colors cursor-pointer ${
                          side === "put"
                            ? "bg-[#C93636] text-[#FCFBF8]"
                            : "text-[#4A5568] hover:text-[#0D1B2A]"
                        }`}
                      >
                        Put (Downside)
                      </button>
                    </div>

                    {/* Strike Price + Quick Presets */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label
                          htmlFor="strike-input"
                          className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#4A5568]"
                        >
                          Strike Price (USD)
                        </label>
                        <div className="flex items-center gap-1">
                          {strikePresets.map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              disabled={!activeMarket}
                              onClick={() => handleQuickStrike(preset.offset)}
                              className="px-1.5 py-0.5 border border-[#DDD9CE] bg-[#F7F6F1] hover:bg-[#EFECE4] rounded-[2px] font-mono text-[10px] text-[#0D1B2A] cursor-pointer disabled:opacity-40"
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[13px] text-[#718096]">
                          $
                        </span>
                        <input
                          id="strike-input"
                          type="number"
                          step="0.5"
                          min="0.5"
                          value={strikeInput}
                          onChange={(e) => {
                            setActiveTrancheId(null);
                            setStrikeInput(e.target.value);
                          }}
                          className="w-full h-10 pl-7 pr-3 border border-[#DDD9CE] bg-[#EFECE4]/70 rounded-[3px] font-mono text-[13.5px] font-medium text-[#0D1B2A] focus:outline-none focus:border-[#0D1B2A]"
                        />
                      </div>
                    </div>

                    {/* Expiry Selector */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#4A5568]">
                          Expiry Horizon
                        </span>
                        <span className="font-mono text-[10.5px] text-[#0D1B2A]">
                          {formatExpiryShort(
                            resolveExpiryTimestamp(expiryDays, anchorNowMs)
                          )}{" "}
                          · 21:00 UTC
                        </span>
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {EXPIRY_OPTIONS.map((days) => {
                          const active = expiryDays === days;
                          const shortDate = formatExpiryShort(
                            resolveExpiryTimestamp(days, anchorNowMs)
                          );
                          return (
                            <button
                              key={days}
                              type="button"
                              onClick={() => {
                                setActiveTrancheId(null);
                                setExpiryDays(days);
                              }}
                              className={`py-1.5 px-1 border rounded-[3px] text-center transition-colors cursor-pointer ${
                                active
                                  ? "border-[#0D1B2A] bg-[#0D1B2A] text-[#FCFBF8]"
                                  : "border-[#DDD9CE] bg-[#F7F6F1] hover:bg-[#EFECE4] text-[#0D1B2A]"
                              }`}
                            >
                              <div className="font-mono text-[11.5px] font-semibold leading-tight">
                                {days}D
                              </div>
                              <div
                                className={`font-mono text-[9px] leading-tight mt-0.5 ${
                                  active ? "text-[#DDD9CE]" : "text-[#718096]"
                                }`}
                              >
                                {shortDate}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Implied Volatility Slider */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="iv-slider"
                          className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#4A5568]"
                        >
                          Implied Volatility (IV)
                        </label>
                        <span className="font-mono text-[12px] font-semibold text-[#0D1B2A]">
                          {ivPct}%
                        </span>
                      </div>
                      <input
                        id="iv-slider"
                        type="range"
                        min={20}
                        max={150}
                        step={1}
                        value={ivPct}
                        onChange={(e) => {
                          setActiveTrancheId(null);
                          setIvPct(Number(e.target.value));
                        }}
                        className="clip-range"
                      />
                      <div className="flex justify-between font-mono text-[9.5px] text-[#718096] mt-1">
                        <span>20%</span>
                        <span>85%</span>
                        <span>150%</span>
                      </div>
                    </div>

                    {/* Share Amount Input */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label
                          htmlFor="shares-input"
                          className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#4A5568]"
                        >
                          Underlying Shares (0.1 – 100)
                        </label>
                        <span className="font-mono text-[11px] font-semibold text-[#0E9F6E]">
                          {parsedShares.toFixed(1)} share
                          {parsedShares === 1 ? "" : "s"} →{" "}
                          {Math.round(
                            parsedShares * SLIPS_PER_SHARE
                          ).toLocaleString("en-US")}{" "}
                          slips
                        </span>
                      </div>
                      <input
                        id="shares-input"
                        type="number"
                        step="0.1"
                        min="0.1"
                        max="100"
                        value={sharesInput}
                        onChange={(e) => {
                          setActiveTrancheId(null);
                          setSharesInput(e.target.value);
                        }}
                        className="w-full h-10 px-3 border border-[#DDD9CE] bg-[#EFECE4]/70 rounded-[3px] font-mono text-[13.5px] font-medium text-[#0D1B2A] focus:outline-none focus:border-[#0D1B2A]"
                      />
                    </div>

                    {/* Live Summary Box */}
                    {liveQuote ? (
                      <div className="border border-[#DDD9CE] bg-[#EFECE4]/65 rounded-[3px] p-3 space-y-2">
                        <div className="flex items-center justify-between border-b border-[#DDD9CE] pb-2">
                          <span className="font-mono text-[10.5px] uppercase text-[#4A5568]">
                            ERC-20 Slip Ticker
                          </span>
                          <span className="font-mono text-[12.5px] font-semibold text-[#0D1B2A]">
                            {liveQuote.slipTicker}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-y-1.5 gap-x-3 font-mono text-[11.5px]">
                          <div className="text-[#4A5568]">Fair Price / Slip</div>
                          <div className="text-right font-semibold text-[#0E9F6E]">
                            {formatSlipPrice(liveQuote.pricePerSlip)}
                          </div>

                          <div className="text-[#4A5568]">Total Option Value</div>
                          <div className="text-right font-semibold text-[#0D1B2A]">
                            ${liveQuote.totalOptionValue.toFixed(2)}
                          </div>

                          <div className="text-[#4A5568]">Collateral Req.</div>
                          <div className="text-right font-semibold text-[#0D1B2A]">
                            {liveQuote.collateralRequired.amount.toLocaleString(
                              "en-US",
                              { maximumFractionDigits: 2 }
                            )}{" "}
                            {liveQuote.collateralRequired.unit}
                          </div>

                          <div className="text-[#4A5568]">Breakeven</div>
                          <div className="text-right font-semibold text-[#0D1B2A]">
                            ${liveQuote.breakeven.toFixed(2)}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="border border-[#DDD9CE] bg-[#EFECE4]/65 rounded-[3px] p-3 font-mono text-[11.5px] text-[#718096]">
                        Awaiting live 4663 underlying spot quote…
                      </div>
                    )}

                    {/* Primary CTA */}
                    <button
                      type="button"
                      disabled={!activeMarket || !liveQuote}
                      onClick={() => setDrawerOpen(true)}
                      className="w-full py-2.5 px-4 bg-[#0E9F6E] hover:bg-[#0B865C] disabled:opacity-50 text-[#FCFBF8] font-medium text-[13.5px] rounded-[3px] transition-colors cursor-pointer"
                    >
                      Inspect Mint &amp; Calldata
                    </button>
                  </div>
                </div>
              </div>

              {/* LEFT COLUMN PART A (Mobile THIRD: order-3, Desktop TOP: row-start-1): Live Reference Tranche Board */}
              <div className="order-3 lg:order-none lg:col-start-1 lg:col-span-7 lg:row-start-1">
                <div className="border border-[#DDD9CE] bg-[#FCFBF8] rounded-[4px] overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[#DDD9CE] bg-[#EFECE4]/45">
                    <div>
                      <h2 className="text-[12px] font-semibold uppercase tracking-[0.1em] text-[#0D1B2A]">
                        Live Reference Tranche Board
                      </h2>
                      <p className="font-mono text-[10.5px] text-[#718096]">
                        Priced from real 4663 DEX spot · Click any row to load
                        ticket
                      </p>
                    </div>
                    <div
                      className="inline-flex border border-[#DDD9CE] bg-[#F7F6F1] rounded-[3px] p-0.5"
                      role="group"
                      aria-label="Filter reference tranches"
                    >
                      {(["all", "call", "put"] as const).map((tab) => (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => setTrancheFilter(tab)}
                          className={`px-2.5 py-1 font-mono text-[10.5px] uppercase rounded-[2px] transition-colors cursor-pointer ${
                            trancheFilter === tab
                              ? "bg-[#0D1B2A] text-[#FCFBF8]"
                              : "text-[#4A5568] hover:text-[#0D1B2A]"
                          }`}
                        >
                          {tab === "all" ? "All" : tab === "call" ? "Calls" : "Puts"}
                        </button>
                      ))}
                    </div>
                  </div>

                  {filteredTranches.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-[#DDD9CE] font-mono text-[10px] uppercase tracking-[0.08em] text-[#718096] bg-[#F7F6F1]/60">
                            <th className="py-2 pl-4 pr-2 font-medium">
                              Slip Ticker
                            </th>
                            <th className="hidden sm:table-cell py-2 px-2 font-medium text-right">
                              Spot
                            </th>
                            <th className="py-2 px-2 font-medium text-right">
                              Strike
                            </th>
                            <th className="hidden sm:table-cell py-2 px-2 font-medium text-right">
                              Expiry
                            </th>
                            <th className="py-2 px-2 font-medium text-right">
                              Fair Slip
                            </th>
                            <th className="py-2 px-2 font-medium text-right">
                              Δ
                            </th>
                            <th className="py-2 pl-2 pr-4 font-medium text-right">
                              Action
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#DDD9CE] font-mono text-[12px]">
                          {filteredTranches.map((tranche) => {
                            const isSelected = activeTrancheId === tranche.id;
                            return (
                              <tr
                                key={tranche.id}
                                onClick={() => handleLoadTranche(tranche)}
                                className={`cursor-pointer transition-colors ${
                                  isSelected
                                    ? "bg-[#E6F5EF]/55"
                                    : "hover:bg-[#EFECE4]/50"
                                }`}
                              >
                                <td className="py-2.5 pl-4 pr-2 whitespace-nowrap">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                        tranche.side === "call"
                                          ? "bg-[#0E9F6E]"
                                          : "bg-[#C93636]"
                                      }`}
                                    />
                                    <span className="font-semibold text-[#0D1B2A]">
                                      {tranche.slipTicker}
                                    </span>
                                  </div>
                                </td>
                                <td className="hidden sm:table-cell py-2.5 px-2 text-right text-[#4A5568] whitespace-nowrap">
                                  ${tranche.spotUsd.toFixed(2)}
                                </td>
                                <td className="py-2.5 px-2 text-right text-[#0D1B2A] whitespace-nowrap">
                                  ${tranche.strike.toFixed(0)}
                                </td>
                                <td className="hidden sm:table-cell py-2.5 px-2 text-right text-[#4A5568] whitespace-nowrap">
                                  {tranche.expiryLabel}
                                </td>
                                <td className="py-2.5 px-2 text-right font-semibold text-[#0D1B2A] whitespace-nowrap">
                                  {formatSlipPrice(tranche.pricePerSlip)}
                                </td>
                                <td
                                  className={`py-2.5 px-2 text-right whitespace-nowrap ${
                                    tranche.delta >= 0
                                      ? "text-[#0E9F6E]"
                                      : "text-[#C93636]"
                                  }`}
                                >
                                  {tranche.delta >= 0 ? "+" : ""}
                                  {tranche.delta.toFixed(2)}
                                </td>
                                <td className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleLoadTranche(tranche);
                                      setDrawerOpen(true);
                                    }}
                                    className="px-2 py-0.5 border border-[#DDD9CE] bg-[#FCFBF8] hover:border-[#0D1B2A] rounded-[2px] text-[10.5px] font-medium text-[#0D1B2A] cursor-pointer"
                                  >
                                    Inspect
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="p-6 text-center font-mono text-[12px] text-[#718096]">
                      {marketsError
                        ? "Reference tranches unavailable while upstream DEX feed is down."
                        : "Loading live Robinhood Chain (4663) tranches…"}
                    </div>
                  )}
                </div>
              </div>

              {/* LEFT COLUMN PART B (Mobile SECOND: order-2, Desktop BOTTOM: row-start-2): Payoff Curve & Greeks Strip */}
              <div className="order-2 lg:order-none lg:col-start-1 lg:col-span-7 lg:row-start-2">
                {liveQuote ? (
                  <PayoffChart quote={liveQuote} />
                ) : (
                  <div className="border border-[#DDD9CE] bg-[#FCFBF8] rounded-[4px] p-8 text-center font-mono text-[12px] text-[#718096]">
                    Payoff curve requires a live 4663 spot quote.
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* BAND 3: Numbered Mechanics (01 / 02 / 03) on #EFECE4 */}
        <section
          id="mechanics"
          className="py-12 bg-[#EFECE4] border-y border-[#DDD9CE] scroll-mt-14"
        >
          <div className="max-w-[1160px] mx-auto px-4">
            <div className="mb-6">
              <div className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#718096]">
                Clearing Mechanics
              </div>
              <h2 className="font-serif text-[32px] leading-tight text-[#0D1B2A] mt-1">
                Three deterministic steps from share to ERC-20 slip.
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* 01 */}
              <div className="border border-[#DDD9CE] bg-[#FCFBF8] rounded-[4px] p-5 flex flex-col justify-between">
                <div>
                  <div className="font-mono text-[11px] font-semibold text-[#0E9F6E] tracking-[0.1em]">
                    01 / ESCROW
                  </div>
                  <h3 className="font-serif text-[23px] text-[#0D1B2A] mt-1">
                    01. Lock Collateral
                  </h3>
                  <p className="text-[13.5px] text-[#4A5568] mt-2 leading-relaxed">
                    Writers deposit 100% collateral into the non-custodial{" "}
                    <code className="font-mono text-[12px]">ClipFactory</code>{" "}
                    vault on Robinhood Chain 4663: underlying RWA stock tokens
                    for covered calls, or USDC/USDG for cash-secured puts.
                  </p>
                </div>
                <div className="mt-4 border border-[#DDD9CE] bg-[#EFECE4]/70 rounded-[3px] px-3 py-2 font-mono text-[11px] text-[#0D1B2A] space-y-1">
                  <div>Collateral_call = Shares · Stock_4663</div>
                  <div>Collateral_put  = K × Shares (USDC)</div>
                </div>
              </div>

              {/* 02 */}
              <div className="border border-[#DDD9CE] bg-[#FCFBF8] rounded-[4px] p-5 flex flex-col justify-between">
                <div>
                  <div className="font-mono text-[11px] font-semibold text-[#0E9F6E] tracking-[0.1em]">
                    02 / FRACTIONALIZE
                  </div>
                  <h3 className="font-serif text-[23px] text-[#0D1B2A] mt-1">
                    02. Mint ERC-20 Slips
                  </h3>
                  <p className="text-[13.5px] text-[#4A5568] mt-2 leading-relaxed">
                    Every 1 underlying share mints exactly 1,000 fungible{" "}
                    <code className="font-mono text-[12px]">OptionSlipERC20</code>{" "}
                    tokens keyed to{" "}
                    <code className="font-mono text-[12px]">
                      (underlying, isCall, strike, expiry)
                    </code>
                    . Identical parameters merge into one liquid token ticker.
                  </p>
                </div>
                <div className="mt-4 border border-[#DDD9CE] bg-[#EFECE4]/70 rounded-[3px] px-3 py-2 font-mono text-[11px] text-[#0D1B2A] space-y-1">
                  <div>Slips_minted = Shares × 1,000</div>
                  <div>Price_slip   = Premium_BS / 1,000</div>
                </div>
              </div>

              {/* 03 */}
              <div className="border border-[#DDD9CE] bg-[#FCFBF8] rounded-[4px] p-5 flex flex-col justify-between">
                <div>
                  <div className="font-mono text-[11px] font-semibold text-[#0E9F6E] tracking-[0.1em]">
                    03 / TRADE OR SETTLE
                  </div>
                  <h3 className="font-serif text-[23px] text-[#0D1B2A] mt-1">
                    03. Trade on Uniswap or Exercise
                  </h3>
                  <p className="text-[13.5px] text-[#4A5568] mt-2 leading-relaxed">
                    Because slips are standard ERC-20s, traders swap in or out
                    before expiry on Uniswap v4 pools with zero order-book
                    lock-in, or exercise ITM slips at settlement for real stock
                    or strike value.
                  </p>
                </div>
                <div className="mt-4 border border-[#DDD9CE] bg-[#EFECE4]/70 rounded-[3px] px-3 py-2 font-mono text-[11px] text-[#0D1B2A] space-y-1">
                  <div>Payoff_call    = max(S_T - K, 0) / 1000</div>
                  <div>Breakeven_call = K + (Slip × 1000)</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* BAND 4: Live 4663 Underlying Markets Grid on #F7F6F1 */}
        <section id="markets" className="py-12 scroll-mt-14">
          <div className="max-w-[1160px] mx-auto px-4">
            <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
              <div>
                <div className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#718096]">
                  Live On-Chain Discovery · Chain ID 4663
                </div>
                <h2 className="font-serif text-[32px] leading-tight text-[#0D1B2A] mt-1">
                  Robinhood Chain Underlying Stock Markets
                </h2>
              </div>
              <div className="font-mono text-[11px] text-[#4A5568]">
                Click any market tile to load into the Clearing Desk
              </div>
            </div>

            {markets.length > 0 ? (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                {markets.map((market) => {
                  const isActive = activeMarket?.symbol === market.symbol;
                  const chg = market.priceChange24h;
                  return (
                    <div
                      key={market.symbol}
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        handleSelectUnderlying(market.symbol, side, true)
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleSelectUnderlying(market.symbol, side, true);
                        }
                      }}
                      className={`text-left border rounded-[4px] p-3.5 transition-colors cursor-pointer flex flex-col justify-between ${
                        isActive
                          ? "border-[#0E9F6E] bg-[#E6F5EF]/35"
                          : "border-[#DDD9CE] bg-[#FCFBF8] hover:border-[#0D1B2A]"
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-mono text-[15px] font-semibold text-[#0D1B2A]">
                              {market.symbol}
                            </div>
                            <div className="text-[11.5px] text-[#718096] line-clamp-1">
                              {market.name}
                            </div>
                          </div>
                          {chg !== null && (
                            <span
                              className={`font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded-[2px] ${
                                chg >= 0
                                  ? "bg-[#E6F5EF] text-[#0E9F6E]"
                                  : "bg-[#FBECEC] text-[#C93636]"
                              }`}
                            >
                              {chg >= 0 ? "+" : ""}
                              {chg.toFixed(2)}%
                            </span>
                          )}
                        </div>

                        <div className="font-mono text-[20px] font-semibold text-[#0D1B2A] mt-2.5">
                          ${market.priceUsd.toFixed(2)}
                        </div>
                      </div>

                      <div className="mt-3 pt-2.5 border-t border-[#DDD9CE] space-y-1 font-mono text-[10.5px] text-[#4A5568]">
                        <div className="flex justify-between gap-1">
                          <span className="text-[#718096]">Liquidity</span>
                          <span className="text-[#0D1B2A] whitespace-nowrap">
                            {formatCompactUsd(market.liquidityUsd)}
                            <span className="hidden sm:inline">
                              {" "}
                              · {market.dexId}
                            </span>
                          </span>
                        </div>
                        <div className="flex justify-between gap-1">
                          <span className="text-[#718096]">Supply</span>
                          <span className="text-[#0D1B2A] whitespace-nowrap">
                            {market.totalSupplyFormatted ?? "unavailable"}
                          </span>
                        </div>
                        <div className="flex justify-between items-center gap-1 pt-1">
                          <span className="text-[#718096] truncate">
                            {truncateAddress(market.address)}
                          </span>
                          <a
                            href={market.blockscoutTokenUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-0.5 text-[#0E9F6E] hover:underline shrink-0"
                          >
                            Blockscout
                            <ArrowUpRight className="w-3 h-3" strokeWidth={1.5} />
                          </a>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="border border-[#DDD9CE] bg-[#FCFBF8] rounded-[4px] p-6 font-mono text-[12px] text-[#718096]">
                No live Robinhood Chain (4663) stock pairs currently returned by
                upstream DexScreener API.
              </div>
            )}
          </div>
        </section>

        {/* BAND 5: Comparison Table on #EFECE4 */}
        <section className="py-12 bg-[#EFECE4] border-y border-[#DDD9CE]">
          <div className="max-w-[1160px] mx-auto px-4">
            <div className="mb-6">
              <div className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#718096]">
                Market Microstructure
              </div>
              <h2 className="font-serif text-[32px] leading-tight text-[#0D1B2A] mt-1">
                OTC Options Stall vs. Clip ERC-20 Slips
              </h2>
            </div>

            {/* Desktop comparison table */}
            <div className="hidden md:block border border-[#DDD9CE] bg-[#FCFBF8] rounded-[4px] overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#DDD9CE] bg-[#F7F6F1] font-mono text-[11px] uppercase tracking-[0.08em]">
                    <th className="py-3 px-4 text-[#718096] w-[22%]">
                      Dimension
                    </th>
                    <th className="py-3 px-4 text-[#4A5568] w-[39%] border-l border-[#DDD9CE]">
                      OTC Options Stall
                    </th>
                    <th className="py-3 px-4 text-[#0E9F6E] w-[39%] border-l border-[#DDD9CE] bg-[#E6F5EF]/45">
                      Clip ERC-20 Slips
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DDD9CE] text-[13.5px]">
                  {COMPARISON_ROWS.map((row) => (
                    <tr key={row.dimension}>
                      <td className="py-3 px-4 font-mono text-[12px] font-semibold text-[#0D1B2A]">
                        {row.dimension}
                      </td>
                      <td className="py-3 px-4 text-[#4A5568] border-l border-[#DDD9CE]">
                        {row.otc}
                      </td>
                      <td className="py-3 px-4 text-[#0D1B2A] font-medium border-l border-[#DDD9CE] bg-[#E6F5EF]/20">
                        {row.clip}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile stacked comparison cards (zero horizontal clipping) */}
            <div className="md:hidden space-y-2.5">
              {COMPARISON_ROWS.map((row) => (
                <div
                  key={row.dimension}
                  className="border border-[#DDD9CE] bg-[#FCFBF8] rounded-[4px] overflow-hidden"
                >
                  <div className="px-3.5 py-2 border-b border-[#DDD9CE] bg-[#F7F6F1] font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0D1B2A]">
                    {row.dimension}
                  </div>
                  <div className="p-3.5 space-y-2 text-[13px]">
                    <div>
                      <div className="font-mono text-[9.5px] uppercase text-[#718096]">
                        OTC Options Stall
                      </div>
                      <div className="text-[#4A5568] mt-0.5">{row.otc}</div>
                    </div>
                    <div className="pt-2 border-t border-[#DDD9CE] bg-[#E6F5EF]/30 -mx-3.5 -mb-3.5 px-3.5 py-2.5">
                      <div className="font-mono text-[9.5px] uppercase text-[#0E9F6E] font-semibold">
                        Clip ERC-20 Slips
                      </div>
                      <div className="text-[#0D1B2A] font-medium mt-0.5">
                        {row.clip}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* BAND 6: Spec, Known Limits & Live Clearing Telemetry Footer */}
        <section id="spec" className="py-12 scroll-mt-14">
          <div className="max-w-[1160px] mx-auto px-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-10">
              {/* Left: Pricing & Settlement Spec */}
              <div className="border border-[#DDD9CE] bg-[#FCFBF8] rounded-[4px] p-5">
                <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#718096]">
                  Engineering Specification
                </div>
                <h2 className="font-serif text-[26px] text-[#0D1B2A] mt-1">
                  Pricing &amp; Settlement Spec
                </h2>
                <ul className="mt-3 space-y-2 text-[13.5px] text-[#4A5568] leading-relaxed">
                  <li>
                    <strong className="text-[#0D1B2A]">Pricing Engine:</strong>{" "}
                    European Black-Scholes-Merton using Abramowitz–Stegun normal
                    CDF (error &lt; 7.5×10⁻⁸), risk-free rate{" "}
                    <code className="font-mono text-[12px]">r = 4.5%</code>, and
                    exact per-slip scaling (
                    <code className="font-mono text-[12px]">
                      1 share = 1,000 slips
                    </code>
                    ).
                  </li>
                  <li>
                    <strong className="text-[#0D1B2A]">
                      Live Spot &amp; On-Chain Reads:
                    </strong>{" "}
                    Every spot price is discovered directly from Robinhood Chain
                    (4663) DEX pools and enriched via batched{" "}
                    <code className="font-mono text-[12px]">viem</code> RPC
                    reads (
                    <code className="font-mono text-[12px]">symbol</code>,{" "}
                    <code className="font-mono text-[12px]">decimals</code>,{" "}
                    <code className="font-mono text-[12px]">totalSupply</code>,
                    live block &amp; gas).
                  </li>
                  <li>
                    <strong className="text-[#0D1B2A]">
                      Deterministic ABI &amp; EIP-712:
                    </strong>{" "}
                    Calldata encodes{" "}
                    <code className="font-mono text-[12px]">
                      ClipFactory.mintTranche(address,bool,uint256,uint64,uint256)
                    </code>{" "}
                    with 8-decimal strikes (
                    <code className="font-mono text-[12px]">strikeE8</code>) and
                    UTC 21:00 settlement timestamps; EIP-712 domain binds
                    strictly to{" "}
                    <code className="font-mono text-[12px]">chainId: 4663</code>.
                  </li>
                </ul>
              </div>

              {/* Right: Known Limits & Phase 2 Roadmap */}
              <div className="border border-[#DDD9CE] bg-[#FCFBF8] rounded-[4px] p-5">
                <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#718096]">
                  Honest Scope &amp; Risk Disclosure
                </div>
                <h2 className="font-serif text-[26px] text-[#0D1B2A] mt-1">
                  Known Limits &amp; Phase 2 Roadmap
                </h2>
                <ul className="mt-3 space-y-2 text-[13.5px] text-[#4A5568] leading-relaxed">
                  <li>
                    <strong className="text-[#0D1B2A]">
                      Model Assumptions:
                    </strong>{" "}
                    Black-Scholes assumes European exercise, constant implied
                    volatility, and zero discrete dividend adjustments. Real
                    Uniswap v4 slip prices will reflect market skew and pool
                    depth.
                  </li>
                  <li>
                    <strong className="text-[#0D1B2A]">
                      RWA Transfer-Hook Caveat:
                    </strong>{" "}
                    Tokenized equities on Robinhood Chain (4663) may enforce
                    transfer-compliance hooks or allowlists at the ERC-20 layer;
                    vault escrow contracts must satisfy underlying token
                    compliance checks before custodying shares.
                  </li>
                  <li>
                    <strong className="text-[#0D1B2A]">
                      Phase 1 vs. Phase 2:
                    </strong>{" "}
                    Phase 1 delivers live 4663 telemetry, Black-Scholes quoting,
                    ABI calldata encoding, MCP tools, and verifiable EIP-712
                    off-chain intents. Phase 2 deploys Foundry{" "}
                    <code className="font-mono text-[12px]">
                      ClipFactory.sol
                    </code>{" "}
                    +{" "}
                    <code className="font-mono text-[12px]">
                      OptionSlipERC20.sol
                    </code>{" "}
                    and Neon/Drizzle indexing directly behind the same adapter
                    seam.
                  </li>
                </ul>
              </div>
            </div>

            {/* Bottom Telemetry & Agent Bar */}
            <footer
              id="telemetry"
              className="border border-[#DDD9CE] bg-[#FCFBF8] rounded-[4px] p-4 space-y-3 scroll-mt-16"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 font-mono text-[11.5px]">
                  <span className="font-serif text-[19px] text-[#0D1B2A] mr-1">
                    Clip Markets
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-[#DDD9CE] bg-[#EFECE4] rounded-[2px] text-[#0D1B2A]">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        chainStatus ? "bg-[#0E9F6E]" : "bg-[#C93636]"
                      }`}
                    />
                    Chain 4663
                    {chainStatus
                      ? ` · Block #${chainStatus.blockNumber.toLocaleString(
                          "en-US"
                        )} · ${chainStatus.gasPriceGwei} gwei`
                      : " · RPC unavailable"}
                  </span>
                </div>

                {/* Proof & MCP Controls */}
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                  <a
                    href="/api/proof.json"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#DDD9CE] bg-[#F7F6F1] hover:border-[#0D1B2A] rounded-[3px] text-[#0D1B2A]"
                  >
                    /api/proof.json
                    <ArrowUpRight className="w-3 h-3" strokeWidth={1.5} />
                  </a>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyText(
                        "proof",
                        `${window.location.origin}/api/proof.json`
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#DDD9CE] bg-[#FCFBF8] hover:bg-[#EFECE4] rounded-[3px] text-[#4A5568] cursor-pointer"
                  >
                    {copiedKey === "proof" ? (
                      <Check className="w-3 h-3 text-[#0E9F6E]" strokeWidth={1.75} />
                    ) : (
                      <Copy className="w-3 h-3" strokeWidth={1.5} />
                    )}
                    Copy Proof URL
                  </button>

                  <a
                    href="/api/mcp"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#0E9F6E] bg-[#E6F5EF] hover:bg-[#0E9F6E] hover:text-[#FCFBF8] rounded-[3px] text-[#0D1B2A] transition-colors"
                  >
                    <Terminal className="w-3 h-3" strokeWidth={1.5} />
                    /api/mcp (JSON-RPC)
                  </a>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyText(
                        "mcp",
                        `curl -s -X POST ${window.location.origin}/api/mcp -H "content-type: application/json" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#DDD9CE] bg-[#FCFBF8] hover:bg-[#EFECE4] rounded-[3px] text-[#4A5568] cursor-pointer"
                  >
                    {copiedKey === "mcp" ? (
                      <Check className="w-3 h-3 text-[#0E9F6E]" strokeWidth={1.75} />
                    ) : (
                      <Copy className="w-3 h-3" strokeWidth={1.5} />
                    )}
                    Copy MCP curl
                  </button>
                </div>
              </div>

              {/* Conditional $CLIP Token Contract Row — strictly hidden unless env CA is set */}
              {CLIP_CONTRACTS.clipToken && (
                <div className="pt-2.5 border-t border-[#DDD9CE] flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                  <div className="flex items-center gap-2 text-[#4A5568]">
                    <span className="font-semibold text-[#0D1B2A]">
                      $CLIP Token (4663):
                    </span>
                    <a
                      href={`${ROBINHOOD_EXPLORER_PUBLIC}/token/${CLIP_CONTRACTS.clipToken}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#0E9F6E] hover:underline break-all"
                    >
                      {CLIP_CONTRACTS.clipToken}
                    </a>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyText("clip-ca", CLIP_CONTRACTS.clipToken!)
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 border border-[#DDD9CE] bg-[#F7F6F1] rounded-[2px] text-[#0D1B2A] cursor-pointer"
                  >
                    {copiedKey === "clip-ca" ? "Copied" : "Copy CA"}
                  </button>
                </div>
              )}
            </footer>
          </div>
        </section>
      </main>

      {/* Mint & Calldata Preview Drawer */}
      <MintDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        params={drawerParams}
        walletAddress={walletAddress}
        onConnectWallet={handleConnectWallet}
      />
    </div>
  );
}
