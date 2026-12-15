"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  RefreshCw,
  Terminal,
  Wallet,
} from "lucide-react";
import { CLIP_CONTRACTS } from "@/lib/contracts/abis";
import type {
  ChainStatus,
  MarketsPayload,
  ReferenceTranche,
} from "@/lib/protocol/types";
import {
  connectRobinhoodWallet,
  getEthereumProvider,
  ROBINHOOD_EXPLORER_PUBLIC,
  truncateAddress,
} from "@/lib/wallet/robinhoodWallet";
import { Decode } from "@/components/motion/Decode";
import { SideThread } from "@/components/motion/SideThread";
import { VoxelEmblemSvg } from "@/components/home/VoxelEmblemSvg";
import { VoxelStage } from "@/components/home/VoxelStage";
import { HeroClearingTicket } from "@/components/home/HeroClearingTicket";
import { ClipFractionalPress } from "@/components/home/ClipFractionalPress";
import { ClipRegisterCompare } from "@/components/home/ClipRegisterCompare";
import { KineticMarketRibbon } from "@/components/home/KineticMarketRibbon";
import { ClipSlipAnatomy } from "@/components/home/ClipSlipAnatomy";
import { ClipMechanicsTour } from "@/components/home/ClipMechanicsTour";
import { ClipRoutingHub } from "@/components/home/ClipRoutingHub";
import { MintDrawer } from "@/components/MintDrawer";

gsap.registerPlugin(ScrollTrigger);

interface SplitLandingAppProps {
  initialChainStatus: ChainStatus | null;
  initialMarkets: MarketsPayload | null;
  initialChainError?: string | null;
  initialMarketsError?: string | null;
  anchorNowMs: number;
}

function formatSlipCompact(val: number): string {
  if (val < 0.01) return `$${val.toFixed(4)}`;
  if (val < 1) return `$${val.toFixed(4)}`;
  return `$${val.toFixed(3)}`;
}

function formatCompactUsd(val: number): string {
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  return `$${val.toFixed(0)}`;
}

function shortSlipLabel(tranche: ReferenceTranche): string {
  // e.g. cNVDA-131-JAN27 -> cNVDA-131
  const parts = tranche.slipTicker.split("-");
  return parts.length >= 2 ? `${parts[0]}-${parts[1]}` : tranche.slipTicker;
}

export function SplitLandingApp({
  initialChainStatus,
  initialMarkets,
  initialChainError = null,
  initialMarketsError = null,
  anchorNowMs,
}: SplitLandingAppProps) {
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

  const [selectedCardIdx, setSelectedCardIdx] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [walletAddress, setWalletAddress] = useState<`0x${string}` | null>(null);
  const [walletNotice, setWalletNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const marketsGridRef = useRef<HTMLDivElement | null>(null);

  const markets = useMemo(() => marketsData?.markets ?? [], [marketsData]);

  // Prioritize cNVDA, pNVDA, cTSLA, pTSLA, cMSTR, cCOIN (falling back to next live tranches)
  const heroSlips = useMemo(() => {
    const all = marketsData?.referenceTranches ?? [];
    return all.slice(0, 6);
  }, [marketsData]);

  const activeSlip: ReferenceTranche | null =
    heroSlips[selectedCardIdx] ?? heroSlips[0] ?? null;

  const activeMarket = useMemo(() => {
    if (markets.length === 0) return null;
    if (activeSlip) {
      return (
        markets.find((m) => m.symbol === activeSlip.symbol) ?? markets[0] ?? null
      );
    }
    return markets[0] ?? null;
  }, [markets, activeSlip]);

  const nvdaTranche = useMemo(
    () =>
      (marketsData?.referenceTranches ?? []).find(
        (t) => t.symbol === "NVDA" && t.side === "call"
      ) ??
      heroSlips[0] ??
      null,
    [marketsData, heroSlips]
  );

  const stageNumber = String(selectedCardIdx + 1).padStart(2, "0");

  useEffect(() => {
    const grid = marketsGridRef.current;
    if (!grid) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const ctx = gsap.context(() => {
      gsap.from(".market-live-card", {
        y: 14,
        duration: 0.42,
        stagger: 0.05,
        ease: "power2.out",
        immediateRender: false,
        clearProps: "transform",
        scrollTrigger: {
          trigger: grid,
          start: "top 85%",
          once: true,
        },
      });
    }, grid);

    return () => ctx.revert();
  }, [markets.length]);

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
      } else {
        setMarketsError(`Market feed unavailable (HTTP ${marketsRes.status})`);
      }
    } catch {
      setChainError("Live telemetry request failed");
    } finally {
      if (showSpinner) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const initialTimer =
      !initialMarkets || !initialChainStatus
        ? setTimeout(() => {
            void refreshLiveTelemetry(false);
          }, 0)
        : null;
    const interval = setInterval(() => {
      void refreshLiveTelemetry(false);
    }, 24_000);
    return () => {
      if (initialTimer) clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, [initialMarkets, initialChainStatus, refreshLiveTelemetry]);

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

  const handleConnectWallet = useCallback(async (): Promise<
    `0x${string}` | null
  > => {
    setWalletNotice(null);
    try {
      const res = await connectRobinhoodWallet();
      setWalletAddress(res.address);
      return res.address;
    } catch (err) {
      setWalletNotice(
        err instanceof Error
          ? err.message
          : "Failed to connect wallet on Chain 4663."
      );
      return null;
    }
  }, []);

  const handleCopyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const drawerParams = useMemo(
    () => ({
      symbol: activeSlip?.symbol ?? "NVDA",
      spotUsd: activeSlip?.spotUsd ?? 0,
      side: activeSlip?.side ?? ("call" as const),
      strike: activeSlip?.strike ?? 130,
      expiryDays: activeSlip?.expiryDays ?? 30,
      ivPct: activeSlip?.ivPct ?? 58,
      shares: activeSlip?.shares ?? 1,
    }),
    [activeSlip]
  );

  return (
    <div className="min-h-screen w-full flex flex-col bg-[#F2F3F5] text-[#111318]">
      <SideThread />

      {/* ================================================================= */}
      {/* BAND 1: FULL-BLEED 100vw 55/45 SPLIT-SCREEN HERO                  */}
      {/* ================================================================= */}
      <section
        id="hero"
        className="w-full min-h-[100svh] flex flex-col lg:flex-row"
      >
        {/* LEFT COLUMN (55% on desktop, #F2F3F5 paper, zero outer gutter) */}
        <div className="w-full lg:w-[55%] bg-[#F2F3F5] px-5 sm:px-8 lg:px-10 py-5 flex flex-col justify-between gap-6">
          {/* 1. Integrated Left Nav Bar */}
          <header className="w-full border-t border-b border-[#111318] rule-endcap py-2.5 flex items-center justify-between gap-4">
            <Link href="/" className="font-pixel text-[18px] sm:text-[20px] leading-none tracking-tight shrink-0">
              <span className="text-[#7C69FF]">CLIP</span>{" "}
              <span className="text-[#111318]">MARKETS.</span>
            </Link>

            <nav
              aria-label="Primary navigation"
              className="flex items-center gap-3 sm:gap-5 font-mono text-[11px] uppercase tracking-[0.08em] whitespace-nowrap"
            >
              <Link
                href="/desk"
                className="text-[#111318] hover:text-[#7C69FF] font-semibold transition-colors"
              >
                Desk
              </Link>
              <a
                href="#press"
                className="hidden sm:inline text-[#525866] hover:text-[#111318] transition-colors"
              >
                Press
              </a>
              <a
                href="#compare"
                className="hidden md:inline text-[#525866] hover:text-[#111318] transition-colors"
              >
                Compare
              </a>
              <a
                href="#anatomy"
                className="text-[#525866] hover:text-[#111318] transition-colors"
              >
                Anatomy
              </a>
              <a
                href="#routing"
                className="text-[#525866] hover:text-[#111318] transition-colors"
              >
                MCP
              </a>
            </nav>
          </header>

          {/* Inline honest wallet error if user tried connecting without provider */}
          {walletNotice && (
            <div className="border border-[#D93838] bg-[#FCECEC] px-3 py-2 flex items-center justify-between gap-2 font-mono text-[11px] text-[#D93838]">
              <span>{walletNotice}</span>
              <button
                type="button"
                onClick={() => setWalletNotice(null)}
                className="underline cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* 2. Hero Display Block */}
          <div className="space-y-4 py-1">
            <Decode
              as="h1"
              onMount
              speed={16}
              text={"MINT STOCK\nOPTIONS AS COINS."}
              className="font-pixel uppercase text-[#111318] leading-[1.06] tracking-[-0.02em] text-[clamp(2.1rem,3.6vw,3.55rem)]"
            />

            <p className="font-mono text-[13px] sm:text-[13.5px] leading-[1.6] text-[#111318] max-w-[590px]">
              <span className="text-[#7C69FF] font-semibold">
                ERC-20 fractional stock option slips on Robinhood Chain (4663).
              </span>{" "}
              Wrap NVDA, TSLA, and MSTR calls &amp; puts into 1,000 tradeable
              slips per share and swap straight on Uniswap.
            </p>

            {/* Action Row */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Link
                href="/desk"
                className="inline-flex items-center gap-2 px-5 py-3 bg-gradient-to-r from-[#7BA8FF] to-[#9482FF] hover:opacity-95 text-[#FFFFFF] font-mono text-[12px] font-semibold uppercase tracking-[0.08em] border border-[#111318] transition-opacity"
              >
                <ArrowRight className="w-3.5 h-3.5" strokeWidth={2} />
                OPEN DESK
              </Link>

              <a
                href="#agent"
                className="inline-flex items-center gap-1.5 px-4 py-3 bg-[#FFFFFF] hover:bg-[#111318] hover:text-[#FFFFFF] text-[#111318] font-mono text-[12px] font-semibold uppercase tracking-[0.08em] border border-[#111318] transition-colors"
              >
                INSPECT MCP
              </a>

              {chainStatus ? (
                <a
                  href={`${chainStatus.explorerBaseUrl}/block/${chainStatus.blockNumber}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-3 py-3 bg-[#FFFFFF] border border-[#111318] font-mono text-[11px] text-[#111318] hover:border-[#7C69FF] transition-colors"
                  title={`Robinhood Chain 4663 · RPC latency ${chainStatus.rpcLatencyMs}ms`}
                >
                  <span className="w-2 h-2 bg-[#0E9F6E]" />
                  <span>
                    4663 · #{chainStatus.blockNumber.toLocaleString("en-US")}
                  </span>
                </a>
              ) : (
                <span className="inline-flex items-center gap-2 px-3 py-3 bg-[#FFFFFF] border border-[#111318] font-mono text-[11px] text-[#525866]">
                  <span className="w-2 h-2 bg-[#D93838]" />
                  {chainError ? "4663 · unavailable" : "4663 · syncing"}
                </span>
              )}
            </div>
          </div>

          {/* 3. LIVE OPTION SLIPS — 3-Column Interactive Card Grid */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 border-t border-[#111318] pt-3">
              <div className="flex items-center gap-2">
                <ArrowDownLeft
                  className="w-4 h-4 text-[#7C69FF]"
                  strokeWidth={2}
                />
                <span className="font-pixel text-[13px] sm:text-[14px] uppercase text-[#111318] tracking-wide">
                  LIVE OPTION SLIPS
                </span>
                <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 border border-[#111318] bg-[#B8F83B] text-[#111318]">
                  {heroSlips.length} LIVE
                </span>
              </div>

              <button
                type="button"
                onClick={() => void refreshLiveTelemetry(true)}
                className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase text-[#525866] hover:text-[#111318] cursor-pointer"
                title="Refresh live Robinhood Chain 4663 quotes"
              >
                <RefreshCw
                  className={`w-3 h-3 ${refreshing ? "animate-spin" : ""}`}
                  strokeWidth={1.75}
                />
                <span>SYNC 4663</span>
              </button>
            </div>

            {marketsError && heroSlips.length === 0 ? (
              <div className="border border-[#D93838] bg-[#FCECEC] p-4 font-mono text-[12px] text-[#D93838] flex items-center justify-between gap-3">
                <span>
                  Upstream Robinhood Chain (4663) DEX feed unavailable (
                  {marketsError}). No fallback prices fabricated.
                </span>
                <button
                  type="button"
                  onClick={() => void refreshLiveTelemetry(true)}
                  className="px-2.5 py-1 border border-[#D93838] bg-[#FFFFFF] text-[#D93838] cursor-pointer shrink-0"
                >
                  Retry
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {heroSlips.map((slip, idx) => {
                  const isActive = idx === selectedCardIdx;
                  return (
                    <button
                      key={slip.id}
                      type="button"
                      onClick={() => setSelectedCardIdx(idx)}
                      aria-pressed={isActive}
                      className={`group relative text-left flex flex-col border transition-transform cursor-pointer ${
                        isActive
                          ? "border-2 border-[#111318] bg-[#FFFFFF] -translate-y-0.5 shadow-[3px_3px_0px_#111318]"
                          : "border-[#111318] bg-[#F7F8FA] hover:bg-[#FFFFFF] hover:-translate-y-0.5"
                      }`}
                    >
                      {/* Active Lavender Corner Pip */}
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute top-1.5 right-1.5 w-2.5 h-2.5 bg-[#9482FF] border border-[#111318] z-10"
                        />
                      )}

                      {/* Index tag top-left */}
                      <span className="absolute top-1.5 left-2 font-mono text-[9.5px] font-semibold text-[#525866]">
                        {String(idx + 1).padStart(2, "0")}
                      </span>

                      {/* Top 65%: Isometric 3D Voxel SVG Emblem */}
                      <div className="h-[88px] sm:h-[94px] w-full flex items-center justify-center px-3 pt-2 pb-1">
                        <VoxelEmblemSvg
                          symbol={slip.symbol}
                          side={slip.side}
                          className="w-full h-full max-w-[112px]"
                        />
                      </div>

                      {/* 1px Solid #111318 Divider */}
                      <div className="border-t border-[#111318] px-2.5 py-2 bg-[#FFFFFF]">
                        <div className="font-pixel text-[12px] sm:text-[12.5px] leading-tight text-[#111318] truncate">
                          {shortSlipLabel(slip)}
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-1 font-mono text-[10.5px]">
                          <span className="font-semibold text-[#111318]">
                            {formatSlipCompact(slip.pricePerSlip)}
                          </span>
                          <span
                            className={`font-semibold ${
                              slip.delta >= 0
                                ? "text-[#0E9F6E]"
                                : "text-[#D93838]"
                            }`}
                          >
                            Δ {slip.delta >= 0 ? "+" : ""}
                            {slip.delta.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN (45% on desktop, full-bleed #9482FF -> #7BA8FF gradient) */}
        <div className="w-full lg:w-[45%] bg-gradient-to-b from-[#9482FF] to-[#7BA8FF] px-5 sm:px-8 lg:px-10 py-5 flex flex-col justify-between gap-5 border-t lg:border-t-0 lg:border-l border-[#111318]">
          {/* 1. Top-Right Control Row (aligned horizontally with Left Nav) */}
          <div className="w-full border-t border-b border-[#FFFFFF]/80 py-2 flex items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.1em] text-[#FFFFFF]">
              <span className="w-2 h-2 bg-[#B8F83B]" />
              <span className="font-semibold">4663 LIVE</span>
              {chainStatus && (
                <span className="text-[#FFFFFF]/85 hidden sm:inline">
                  · {chainStatus.gasPriceGwei} gwei
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleConnectWallet()}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] border border-[#111318] transition-colors cursor-pointer ${
                walletAddress
                  ? "bg-[#B8F83B] text-[#111318]"
                  : "bg-[#FFFFFF] hover:bg-[#B8F83B] text-[#111318]"
              }`}
            >
              <Wallet className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>
                {walletAddress
                  ? truncateAddress(walletAddress)
                  : "Connect Wallet"}
              </span>
            </button>
          </div>

          {/* 2. Stage Numeral + Interactive 3D Isometric Voxel Stage */}
          <VoxelStage
            symbol={activeSlip?.symbol ?? "NVDA"}
            side={activeSlip?.side ?? "call"}
            stageNumber={stageNumber}
          />

          {/* 3. 1px White-Bordered Live Clearing Ticket Box */}
          <HeroClearingTicket
            tranche={activeSlip}
            anchorNowMs={anchorNowMs}
            onOpenMint={() => setDrawerOpen(true)}
          />

          {/* 4. Acid-Lime Stats Footer Bar */}
          <div className="pt-2 border-t border-[#FFFFFF]/70 grid grid-cols-3 gap-2">
            <div>
              <div className="font-pixel text-[20px] sm:text-[24px] leading-none text-[#B8F83B]">
                {markets.length}
              </div>
              <div className="font-mono text-[9.5px] sm:text-[10px] uppercase tracking-[0.08em] text-[#FFFFFF] mt-1">
                LIVE EQUITIES
              </div>
            </div>
            <div className="border-l border-[#FFFFFF]/55 pl-3">
              <div className="font-pixel text-[20px] sm:text-[24px] leading-none text-[#B8F83B]">
                1,000
              </div>
              <div className="font-mono text-[9.5px] sm:text-[10px] uppercase tracking-[0.08em] text-[#FFFFFF] mt-1">
                SLIPS / SHARE
              </div>
            </div>
            <div className="border-l border-[#FFFFFF]/55 pl-3">
              <div className="font-pixel text-[20px] sm:text-[24px] leading-none text-[#B8F83B]">
                24/7
              </div>
              <div className="font-mono text-[9.5px] sm:text-[10px] uppercase tracking-[0.08em] text-[#FFFFFF] mt-1">
                UNISWAP V4
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* BAND 01: 01 · THE FRACTIONAL PRESS (#F2F3F5)                      */}
      {/* ================================================================= */}
      <ClipFractionalPress
        activeSlip={activeSlip}
        activeMarket={activeMarket}
        onOpenMint={() => setDrawerOpen(true)}
      />

      {/* ================================================================= */}
      {/* BAND 02: 02 · WHY CLIP (Dual Voxel Plate Register Compare, #FFF)  */}
      {/* ================================================================= */}
      <ClipRegisterCompare />

      {/* ================================================================= */}
      {/* KINETIC INTERLUDE: LIVE 4663 EQUITY RIBBON (#111318)              */}
      {/* ================================================================= */}
      <KineticMarketRibbon markets={markets} />

      {/* ================================================================= */}
      {/* BAND 03: 03 · ANATOMY OF A SLIP (#9482FF -> #7BA8FF)              */}
      {/* ================================================================= */}
      <ClipSlipAnatomy
        activeSlip={activeSlip}
        onOpenMint={() => setDrawerOpen(true)}
      />

      {/* ================================================================= */}
      {/* BAND 04: 04 · HOW IT WORKS (Sticky Mechanics Tour, #F2F3F5)       */}
      {/* ================================================================= */}
      <ClipMechanicsTour
        selectedTranche={activeSlip}
        anchorNowMs={anchorNowMs}
        onOpenMint={() => setDrawerOpen(true)}
      />

      {/* ================================================================= */}
      {/* BAND 05: 05 · ROUTING & LIVE MCP PLAYGROUND (#FFFFFF)             */}
      {/* ================================================================= */}
      <ClipRoutingHub nvdaTranche={nvdaTranche} />

      {/* ================================================================= */}
      {/* BAND 06: 06 · LIVE 4663 MARKETS, SPEC & CLOSING BANNER            */}
      {/* ================================================================= */}
      <section
        id="agent"
        className="w-full border-t border-[#111318] bg-[#F2F3F5] pt-16 sm:pt-24 scroll-mt-4"
      >
        <div className="max-w-[1320px] mx-auto px-5 sm:px-8 lg:px-10">
          {/* Header */}
          <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[#111318] rule-endcap">
            <div>
              <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#7C69FF] font-semibold">
                06 · LIVE 4663 MARKETS &amp; PROTOCOL SPEC
              </div>
              <Decode
                as="h2"
                text="VERIFIED ROBINHOOD *STOCK TOKENS.*"
                className="font-pixel text-[24px] sm:text-[36px] leading-[1.08] text-[#111318] mt-1.5 uppercase"
              />
            </div>
            <p className="font-mono text-[12px] text-[#525866]">
              Click any live equity to price &amp; mint slips on{" "}
              <Link href="/desk" className="text-[#111318] underline font-semibold">
                /desk
              </Link>
            </p>
          </div>

          {/* 4-Column Live 4663 Equity Ticker Strip */}
          {markets.length > 0 ? (
            <div
              ref={marketsGridRef}
              className="mt-8 grid grid-cols-2 lg:grid-cols-4 gap-3.5"
            >
              {markets.map((market) => {
                const chg = market.priceChange24h;
                return (
                  <div
                    key={market.symbol}
                    className="market-live-card border border-[#111318] bg-[#FFFFFF] hover:shadow-[4px_4px_0px_#111318] transition-shadow flex flex-col justify-between"
                  >
                    <Link
                      href={`/desk?symbol=${encodeURIComponent(market.symbol)}`}
                      className="p-3.5 block"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-pixel text-[16px] text-[#111318]">
                            {market.symbol}
                          </div>
                          <div className="font-mono text-[10.5px] text-[#525866] line-clamp-1 mt-0.5">
                            {market.name}
                          </div>
                        </div>
                        {chg !== null && (
                          <span
                            className={`font-mono text-[10.5px] font-semibold px-1.5 py-0.5 border border-[#111318] ${
                              chg >= 0
                                ? "bg-[#B8F83B] text-[#111318]"
                                : "bg-[#FCECEC] text-[#D93838]"
                            }`}
                          >
                            {chg >= 0 ? "+" : ""}
                            {chg.toFixed(2)}%
                          </span>
                        )}
                      </div>

                      <div className="font-mono text-[21px] font-semibold text-[#111318] mt-3">
                        ${market.priceUsd.toFixed(2)}
                      </div>
                    </Link>

                    <div className="border-t border-[#111318] bg-[#F2F3F5] px-3.5 py-2.5 space-y-1 font-mono text-[10.5px]">
                      <div className="flex justify-between gap-1">
                        <span className="text-[#525866]">Liquidity</span>
                        <span className="text-[#111318] font-semibold whitespace-nowrap">
                          {formatCompactUsd(market.liquidityUsd)} ·{" "}
                          {market.dexId}
                        </span>
                      </div>
                      <div className="flex justify-between gap-1">
                        <span className="text-[#525866]">Supply</span>
                        <span className="text-[#111318] font-semibold whitespace-nowrap">
                          {market.totalSupplyFormatted ?? "unavailable"}
                        </span>
                      </div>
                      <div className="flex justify-between items-center pt-1">
                        <span className="text-[#525866]">
                          {truncateAddress(market.address)}
                        </span>
                        <a
                          href={market.blockscoutTokenUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-[#7C69FF] hover:text-[#111318] font-semibold"
                        >
                          Blockscout
                          <ArrowUpRight className="w-3 h-3" strokeWidth={1.75} />
                        </a>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="mt-7 border border-[#111318] bg-[#FFFFFF] p-6 font-mono text-[12px] text-[#525866]">
              Live 4663 markets unavailable while upstream DexScreener API is
              unreachable.
            </div>
          )}

          {/* Compact 2-Column Spec & Known Limits */}
          <div className="mt-8 mb-16 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="border border-[#111318] bg-[#FFFFFF] p-5">
              <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#7C69FF] font-semibold">
                ENGINEERING SPEC
              </div>
              <h3 className="font-pixel text-[18px] text-[#111318] mt-1 uppercase">
                Pricing &amp; On-Chain Reads
              </h3>
              <ul className="mt-3 space-y-2 text-[13.5px] text-[#525866] leading-relaxed">
                <li>
                  <strong className="text-[#111318]">Black-Scholes Engine:</strong>{" "}
                  European Black-Scholes-Merton with Abramowitz–Stegun CDF
                  (error &lt; 7.5×10⁻⁸),{" "}
                  <code className="font-mono text-[12px] text-[#111318]">
                    r = 4.5%
                  </code>
                  , scaled at{" "}
                  <code className="font-mono text-[12px] text-[#111318]">
                    1 share = 1,000 slips
                  </code>
                  .
                </li>
                <li>
                  <strong className="text-[#111318]">Live 4663 Telemetry:</strong>{" "}
                  Spot prices stream from Robinhood Chain DEX pools enriched via
                  batched <code className="font-mono text-[12px] text-[#111318]">viem</code>{" "}
                  ERC-20 reads (
                  <code className="font-mono text-[12px] text-[#111318]">
                    symbol
                  </code>
                  ,{" "}
                  <code className="font-mono text-[12px] text-[#111318]">
                    decimals
                  </code>
                  ,{" "}
                  <code className="font-mono text-[12px] text-[#111318]">
                    totalSupply
                  </code>
                  ).
                </li>
                <li>
                  <strong className="text-[#111318]">ABI &amp; EIP-712:</strong>{" "}
                  Deterministic{" "}
                  <code className="font-mono text-[12px] text-[#111318]">
                    ClipFactory.mintTranche
                  </code>{" "}
                  calldata and{" "}
                  <code className="font-mono text-[12px] text-[#111318]">
                    chainId: 4663
                  </code>{" "}
                  EIP-712 MintIntents.
                </li>
              </ul>
            </div>

            <div className="border border-[#111318] bg-[#FFFFFF] p-5">
              <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#D93838] font-semibold">
                HONEST SCOPE &amp; LIMITS
              </div>
              <h3 className="font-pixel text-[18px] text-[#111318] mt-1 uppercase">
                Known Limits &amp; Phase 2
              </h3>
              <ul className="mt-3 space-y-2 text-[13.5px] text-[#525866] leading-relaxed">
                <li>
                  <strong className="text-[#111318]">Model Caveats:</strong>{" "}
                  European exercise only, constant IV input, zero discrete
                  dividend adjustment. Live Uniswap v4 pools will reflect market
                  skew and depth.
                </li>
                <li>
                  <strong className="text-[#111318]">
                    RWA Transfer-Hook Caveat:
                  </strong>{" "}
                  Robinhood Chain (4663) tokenized equities may enforce
                  ERC-20 transfer-compliance hooks; Phase 2 escrow vaults must
                  comply with underlying token transfer rules.
                </li>
                <li>
                  <strong className="text-[#111318]">Phase 1 vs Phase 2:</strong>{" "}
                  Phase 1 ships live 4663 reads, Black-Scholes quoting, ABI
                  calldata preview, MCP JSON-RPC tools, and real EIP-712
                  off-chain signing. Phase 2 deploys Foundry{" "}
                  <code className="font-mono text-[12px] text-[#111318]">
                    ClipFactory.sol
                  </code>{" "}
                  +{" "}
                  <code className="font-mono text-[12px] text-[#111318]">
                    OptionSlipERC20.sol
                  </code>
                  .
                </li>
              </ul>
            </div>
          </div>
        </div>

        {/* Full-Bleed Periwinkle Closing Banner echoing the Hero Right Column */}
        <div className="w-full bg-gradient-to-r from-[#9482FF] to-[#7BA8FF] border-t border-[#111318] text-[#FFFFFF]">
          <div className="max-w-[1320px] mx-auto px-5 sm:px-8 lg:px-10 py-14 sm:py-16 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
            <div className="space-y-3 max-w-[680px]">
              <div className="inline-flex items-center gap-2 px-2.5 py-1 border border-[#FFFFFF]/80 bg-[#FFFFFF]/12 font-mono text-[11px] uppercase tracking-[0.12em]">
                <span className="w-2 h-2 bg-[#B8F83B]" />
                <span>
                  ROBINHOOD CHAIN 4663
                  {chainStatus
                    ? ` · BLOCK #${chainStatus.blockNumber.toLocaleString("en-US")} · ${chainStatus.gasPriceGwei} GWEI`
                    : " · LIVE TELEMETRY"}
                </span>
              </div>
              <Decode
                as="h2"
                text="READY TO CLIP THE CHAIN?"
                className="font-pixel text-[30px] sm:text-[46px] leading-[1.06] text-[#FFFFFF] uppercase"
              />
              <p className="font-mono text-[13px] text-[#FFFFFF]/90 leading-relaxed">
                Price fractional NVDA, TSLA, MSTR, and COIN calls or puts in
                real time, inspect ABI-encoded ClipFactory calldata, or verify
                live 4663 proofs via JSON-RPC.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row gap-3 shrink-0">
              <Link
                href="/desk"
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-[#B8F83B] hover:bg-[#CCFF66] text-[#111318] border-2 border-[#111318] font-mono text-[12px] font-semibold uppercase tracking-[0.08em] shadow-[4px_4px_0px_#111318] transition-colors"
              >
                OPEN CLEARING DESK
                <ArrowRight className="w-4 h-4" strokeWidth={2} />
              </Link>
              <a
                href="/api/proof.json"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-5 py-3.5 bg-[#FFFFFF] hover:bg-[#111318] hover:text-[#FFFFFF] text-[#111318] border-2 border-[#111318] font-mono text-[12px] font-semibold uppercase tracking-[0.08em] transition-colors"
              >
                INSPECT /API/PROOF.JSON
                <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.75} />
              </a>
            </div>
          </div>
        </div>

        {/* Crisp #111318 Ink Bottom Telemetry & Agent Bar */}
        <footer className="w-full bg-[#111318] text-[#FFFFFF] border-t border-[#111318]">
          <div className="max-w-[1320px] mx-auto px-5 sm:px-8 lg:px-10 py-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-pixel text-[18px] leading-none">
                  <span className="text-[#9482FF]">CLIP</span> MARKETS.
                </span>
                <span className="inline-flex items-center gap-2 px-2.5 py-1 border border-[#FFFFFF]/30 font-mono text-[11px] text-[#B8F83B]">
                  <span
                    className={`w-2 h-2 ${
                      chainStatus ? "bg-[#B8F83B]" : "bg-[#D93838]"
                    }`}
                  />
                  CHAIN 4663
                  {chainStatus
                    ? ` · #${chainStatus.blockNumber.toLocaleString(
                        "en-US"
                      )} · ${chainStatus.gasPriceGwei} GWEI`
                    : " · RPC UNAVAILABLE"}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                <a
                  href="/api/proof.json"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-1.5 border border-[#FFFFFF]/40 hover:border-[#B8F83B] text-[#FFFFFF]"
                >
                  /api/proof.json
                  <ArrowUpRight className="w-3 h-3" strokeWidth={1.75} />
                </a>
                <button
                  type="button"
                  onClick={() =>
                    handleCopyText(
                      "proof",
                      `${window.location.origin}/api/proof.json`
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#FFFFFF]/30 hover:border-[#FFFFFF] text-[#FFFFFF]/85 cursor-pointer"
                >
                  {copiedKey === "proof" ? (
                    <Check className="w-3 h-3 text-[#B8F83B]" strokeWidth={2} />
                  ) : (
                    <Copy className="w-3 h-3" strokeWidth={1.5} />
                  )}
                  Copy Proof
                </button>

                <a
                  href="/api/mcp"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#B8F83B] hover:bg-[#CCFF66] text-[#111318] font-semibold"
                >
                  <Terminal className="w-3 h-3" strokeWidth={1.75} />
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
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#FFFFFF]/30 hover:border-[#FFFFFF] text-[#FFFFFF]/85 cursor-pointer"
                >
                  {copiedKey === "mcp" ? (
                    <Check className="w-3 h-3 text-[#B8F83B]" strokeWidth={2} />
                  ) : (
                    <Copy className="w-3 h-3" strokeWidth={1.5} />
                  )}
                  Copy MCP curl
                </button>

                <Link
                  href="/desk"
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#9482FF] hover:bg-[#7BA8FF] text-[#FFFFFF] font-semibold"
                >
                  OPEN /DESK
                  <ArrowUpRight className="w-3 h-3" strokeWidth={1.75} />
                </Link>
              </div>
            </div>

            {/* Only render $CLIP CA if env variable is set */}
            {CLIP_CONTRACTS.clipToken && (
              <div className="pt-3 border-t border-[#FFFFFF]/20 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                <div className="flex items-center gap-2">
                  <span className="text-[#B8F83B] font-semibold">
                    $CLIP TOKEN (4663):
                  </span>
                  <a
                    href={`${ROBINHOOD_EXPLORER_PUBLIC}/token/${CLIP_CONTRACTS.clipToken}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#FFFFFF] underline break-all"
                  >
                    {CLIP_CONTRACTS.clipToken}
                  </a>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleCopyText("clip-ca", CLIP_CONTRACTS.clipToken!)
                  }
                  className="px-2.5 py-1 border border-[#FFFFFF]/40 text-[#FFFFFF] cursor-pointer"
                >
                  {copiedKey === "clip-ca" ? "Copied" : "Copy CA"}
                </button>
              </div>
            )}
          </div>
        </footer>
      </section>

      {/* Slide-over Mint & Calldata Preview Drawer */}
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
