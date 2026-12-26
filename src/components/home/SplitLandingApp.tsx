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
} from "lucide-react";
import { SLIPS_CONTRACTS } from "@/lib/contracts/abis";
import type {
  ChainStatus,
  CustomTrancheDraft,
  MarketsPayload,
  OnChainTranche,
  ReferenceTranche,
} from "@/lib/protocol/types";
import { buildCustomTrancheDraft } from "@/lib/protocol/customDraft";
import {
  connectInkWallet,
  disconnectInkWallet,
  formatWalletError,
  getEthereumProvider,
  INK_EXPLORER_PUBLIC,
  restoreConnectedWallet,
  truncateAddress,
} from "@/lib/wallet/inkWallet";
import { SLIPS_GITHUB_URL, SLIPS_X_URL } from "@/lib/siteConfig";
import { TopbarSocialCluster } from "@/components/TopbarSocialCluster";
import { WalletConnectControl } from "@/components/WalletConnectControl";
import { Decode } from "@/components/motion/Decode";
import { SideThread } from "@/components/motion/SideThread";
import { VoxelEmblemSvg } from "@/components/home/VoxelEmblemSvg";
import { VoxelStage } from "@/components/home/VoxelStage";
import { HeroClearingTicket } from "@/components/home/HeroClearingTicket";
import { SlipsFractionalPress } from "@/components/home/SlipsFractionalPress";
import { SlipsRegisterCompare } from "@/components/home/SlipsRegisterCompare";
import { KineticMarketRibbon } from "@/components/home/KineticMarketRibbon";
import { SlipsSlipAnatomy } from "@/components/home/SlipsSlipAnatomy";
import { SlipsMechanicsTour } from "@/components/home/SlipsMechanicsTour";
import { SlipsRoutingHub } from "@/components/home/SlipsRoutingHub";
import { SlipsTradeDrawer } from "@/components/SlipsTradeDrawer";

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

function formatUsdt0Exact(val: number): string {
  if (val >= 1_000) {
    return `$${val.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  }
  if (val >= 1) return `$${val.toFixed(2)}`;
  if (val === 0) return "$0.00";
  return `$${val.toFixed(4)}`;
}

function shortSlipLabel(tranche: ReferenceTranche): string {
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
  const [drawerCustomDraft, setDrawerCustomDraft] =
    useState<CustomTrancheDraft | null>(null);
  const [drawerInitialTab, setDrawerInitialTab] = useState<
    "buy" | "write" | "manage" | "create" | undefined
  >(undefined);
  const [walletAddress, setWalletAddress] = useState<`0x${string}` | null>(null);
  const [walletName, setWalletName] = useState<string | null>(null);
  const [walletConnecting, setWalletConnecting] = useState(false);
  const [walletNotice, setWalletNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const marketsGridRef = useRef<HTMLDivElement | null>(null);

  const markets = useMemo(() => marketsData?.markets ?? [], [marketsData]);
  const onChainTranches = useMemo(
    () => marketsData?.onChainTranches ?? [],
    [marketsData]
  );
  const vaultSnapshot = marketsData?.vaultSnapshot ?? null;

  const heroSlips = useMemo(() => {
    const all = marketsData?.referenceTranches ?? [];
    return all.slice(0, 6);
  }, [marketsData]);

  const activeSlip: ReferenceTranche | null =
    heroSlips[selectedCardIdx] ?? heroSlips[0] ?? null;

  const activeOnChainTranche: OnChainTranche | null = useMemo(() => {
    if (!activeSlip?.trancheId) return null;
    return (
      onChainTranches.find(
        (t) =>
          t.trancheId.toLowerCase() === activeSlip.trancheId?.toLowerCase()
      ) ?? null
    );
  }, [activeSlip, onChainTranches]);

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

  const refreshLiveTelemetry = useCallback(
    async (showSpinner = false, forceFresh = false) => {
      if (showSpinner) setRefreshing(true);
      try {
        const marketsUrl = forceFresh
          ? `/api/markets?fresh=1&t=${Date.now()}`
          : "/api/markets";
        const [statusRes, marketsRes] = await Promise.all([
          fetch("/api/chain-status", { cache: "no-store" }),
          fetch(marketsUrl, { cache: "no-store" }),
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
    let cancelled = false;
    void restoreConnectedWallet().then((restored) => {
      if (!cancelled && restored) {
        setWalletAddress(restored.address);
        setWalletName(restored.walletName);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const provider = getEthereumProvider();
    if (!provider?.on) return;
    const onAccountsChanged = (accounts: unknown) => {
      const list = Array.isArray(accounts) ? accounts : [];
      const next = list[0] ? (String(list[0]) as `0x${string}`) : null;
      setWalletAddress(next);
      if (!next) setWalletName(null);
    };
    provider.on("accountsChanged", onAccountsChanged);
    return () => {
      provider.removeListener?.("accountsChanged", onAccountsChanged);
    };
  }, [walletAddress]);

  const handleConnectWallet = useCallback(
    async (preferredRdns?: string): Promise<`0x${string}` | null> => {
      setWalletNotice(null);
      setWalletConnecting(true);
      try {
        const res = await connectInkWallet(preferredRdns);
        setWalletAddress(res.address);
        setWalletName(res.walletName);
        return res.address;
      } catch (err) {
        setWalletNotice(formatWalletError(err));
        return null;
      } finally {
        setWalletConnecting(false);
      }
    },
    []
  );

  const handleDisconnectWallet = useCallback(() => {
    disconnectInkWallet();
    setWalletAddress(null);
    setWalletName(null);
    setWalletNotice(null);
  }, []);

  const handleCopyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Copy unavailable
    }
  };

  const handleOpenTradeDrawer = useCallback(() => {
    if (activeSlip && !activeSlip.isLiveOnChain) {
      const draft = buildCustomTrancheDraft({
        symbol: activeSlip.symbol,
        underlyingAddress: activeSlip.underlyingAddress,
        spotUsd: activeSlip.spotUsd,
        side: activeSlip.side,
        strikeUsd: activeSlip.strike,
        expiryDays: activeSlip.expiryDays,
        expiryTimestamp: activeSlip.expiryTimestamp,
        ivPct: activeSlip.ivPct,
        shares: activeSlip.shares,
        nowMs: anchorNowMs,
      });
      setDrawerCustomDraft(draft);
      setDrawerInitialTab("create");
    } else {
      setDrawerCustomDraft(null);
      setDrawerInitialTab(
        activeOnChainTranche?.vaultEnabled === false ? "write" : "buy"
      );
    }
    setDrawerOpen(true);
  }, [activeSlip, activeOnChainTranche, anchorNowMs]);

  const handleCloseDrawer = useCallback(() => {
    setDrawerOpen(false);
    setDrawerCustomDraft(null);
  }, []);

  const handleDrawerTxConfirmed = useCallback(
    (forceFresh = false) => {
      void refreshLiveTelemetry(false, forceFresh);
    },
    [refreshLiveTelemetry]
  );

  const drawerParams = useMemo(
    () => ({
      symbol: activeSlip?.symbol ?? "NVDA",
      spotUsd: activeSlip?.spotUsd ?? 0,
      side: activeSlip?.side ?? ("call" as const),
      strike: activeSlip?.strike ?? 145,
      expiryDays: activeSlip?.expiryDays ?? 30,
      expiryTimestamp: activeSlip?.expiryTimestamp,
      ivPct: activeSlip?.ivPct ?? 58,
      shares: activeSlip?.shares ?? 1,
    }),
    [activeSlip]
  );

  const coreContractRows = [
    {
      key: "factory",
      label: "SlipsFactory",
      address: SLIPS_CONTRACTS.slipsFactory,
      url: `${INK_EXPLORER_PUBLIC}/address/${SLIPS_CONTRACTS.slipsFactory}`,
    },
    {
      key: "vault",
      label: "SlipsVault",
      address: SLIPS_CONTRACTS.slipsVault,
      url: `${INK_EXPLORER_PUBLIC}/address/${SLIPS_CONTRACTS.slipsVault}`,
    },
    {
      key: "staking",
      label: "SlipsStaking",
      address: SLIPS_CONTRACTS.slipsStaking,
      url: `${INK_EXPLORER_PUBLIC}/address/${SLIPS_CONTRACTS.slipsStaking}`,
    },
  ];

  const liveTrancheContractRows =
    onChainTranches.length > 0
      ? onChainTranches.map((t) => ({
          key: t.trancheId,
          label: t.symbol,
          address: t.slipToken,
          url: `${INK_EXPLORER_PUBLIC}/address/${t.slipToken}`,
        }))
      : SLIPS_CONTRACTS.seededTranches.map((t) => ({
          key: t.slipToken,
          label: t.symbol,
          address: t.slipToken,
          url: `${INK_EXPLORER_PUBLIC}/address/${t.slipToken}`,
        }));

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
        {/* LEFT COLUMN (55% on desktop, #F2F3F5 paper) */}
        <div className="w-full lg:w-[55%] bg-[#F2F3F5] px-5 sm:px-8 lg:px-10 py-5 flex flex-col justify-between gap-6">
          {/* 1. Integrated Left Nav Bar */}
          <header className="w-full border-t border-b border-[#111318] rule-endcap py-2.5 flex items-center justify-between gap-4">
            <Link
              href="/"
              className="font-pixel text-[18px] sm:text-[20px] leading-none tracking-tight shrink-0"
            >
              <span className="text-[#7C69FF]">SLIPS</span>{" "}
              <span className="text-[#111318]">MARKET.</span>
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
              <Link
                href="/stake"
                className="text-[#111318] hover:text-[#7C69FF] font-semibold transition-colors"
              >
                Stake
              </Link>
              <Link
                href="/docs"
                className="text-[#111318] hover:text-[#7C69FF] font-semibold transition-colors"
              >
                Docs
              </Link>
              <a
                href="#press"
                className="hidden sm:inline text-[#525866] hover:text-[#111318] transition-colors"
              >
                Press
              </a>
              <a
                href="#anatomy"
                className="hidden md:inline text-[#525866] hover:text-[#111318] transition-colors"
              >
                Anatomy
              </a>
              <a
                href="#routing"
                className="hidden sm:inline text-[#525866] hover:text-[#111318] transition-colors"
              >
                MCP
              </a>
            </nav>
          </header>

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
              text={"MINT STOCK OPTIONS\nAND TRADE THEM\nAS SLIPS."}
              className="font-pixel uppercase text-[#111318] leading-[1.06] tracking-[-0.02em] text-[clamp(1.85rem,3.1vw,3.15rem)]"
            />

            <p className="font-mono text-[13px] sm:text-[13.5px] leading-[1.6] text-[#111318] max-w-[600px]">
              <span className="text-[#7C69FF] font-semibold">
                Fractional ERC-20 xStock option slips on Ink Mainnet (57073).
              </span>{" "}
              1 share minted into 1,000 slips. Trade wNVDAx, wTSLAx, and wSPYx
              options directly in USDT0 and stake for real USDT0 yield.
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

              <Link
                href="/stake"
                className="inline-flex items-center gap-1.5 px-4 py-3 bg-[#FFFFFF] hover:bg-[#111318] hover:text-[#FFFFFF] text-[#111318] font-mono text-[12px] font-semibold uppercase tracking-[0.08em] border border-[#111318] transition-colors"
              >
                STAKE &amp; YIELD
              </Link>

              {chainStatus ? (
                <a
                  href={`${chainStatus.explorerBaseUrl}/block/${chainStatus.blockNumber}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-3 py-3 bg-[#FFFFFF] border border-[#111318] font-mono text-[11px] text-[#111318] hover:border-[#7C69FF] transition-colors"
                  title={`Ink Mainnet (57073) · RPC latency ${chainStatus.rpcLatencyMs}ms`}
                >
                  <span className="w-2 h-2 bg-[#0E9F6E]" />
                  <span>
                    INK 57073 · #{chainStatus.blockNumber.toLocaleString("en-US")}
                  </span>
                </a>
              ) : (
                <span className="inline-flex items-center gap-2 px-3 py-3 bg-[#FFFFFF] border border-[#111318] font-mono text-[11px] text-[#525866]">
                  <span className="w-2 h-2 bg-[#D93838]" />
                  {chainError ? "57073 · unavailable" : "57073 · syncing"}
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
                  {onChainTranches.length} ON-CHAIN
                </span>
              </div>

              <button
                type="button"
                onClick={() => void refreshLiveTelemetry(true)}
                className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase text-[#525866] hover:text-[#111318] cursor-pointer"
                title="Refresh live Ink Mainnet (57073) quotes"
              >
                <RefreshCw
                  className={`w-3 h-3 ${refreshing ? "animate-spin" : ""}`}
                  strokeWidth={1.75}
                />
                <span>SYNC INK</span>
              </button>
            </div>

            {marketsError && heroSlips.length === 0 ? (
              <div className="border border-[#D93838] bg-[#FCECEC] p-4 font-mono text-[12px] text-[#D93838] flex items-center justify-between gap-3">
                <span>
                  Upstream Ink Mainnet (57073) feed unavailable ({marketsError}
                  ).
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
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute top-1.5 right-1.5 w-2.5 h-2.5 bg-[#9482FF] border border-[#111318] z-10"
                        />
                      )}

                      <span className="absolute top-1.5 left-2 font-mono text-[9.5px] font-semibold text-[#525866] flex items-center gap-1">
                        <span>{String(idx + 1).padStart(2, "0")}</span>
                        {slip.isLiveOnChain && (
                          <span className="px-1 bg-[#B8F83B] text-[#111318] border border-[#111318] text-[8.5px]">
                            LIVE
                          </span>
                        )}
                      </span>

                      <div className="h-[88px] sm:h-[94px] w-full flex items-center justify-center px-3 pt-2 pb-1">
                        <VoxelEmblemSvg
                          symbol={slip.symbol}
                          side={slip.side}
                          className="w-full h-full max-w-[112px]"
                        />
                      </div>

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
          <div className="w-full border-t border-b border-[#FFFFFF]/80 py-2 flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 sm:gap-2 font-mono text-[10.5px] sm:text-[11px] uppercase tracking-[0.08em] text-[#FFFFFF] shrink-0">
              <span className="w-2 h-2 bg-[#B8F83B]" />
              <span className="font-semibold whitespace-nowrap">INK 57073 LIVE</span>
              {chainStatus && (
                <span className="text-[#FFFFFF]/85 hidden xl:inline whitespace-nowrap">
                  · {chainStatus.gasPriceGwei} gwei
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              <TopbarSocialCluster variant="hero-right" />
              <WalletConnectControl
                walletAddress={walletAddress}
                walletName={walletName}
                connecting={walletConnecting}
                onConnect={handleConnectWallet}
                onDisconnect={handleDisconnectWallet}
                connectLabel="Connect Wallet"
                variant="hero-right"
              />
            </div>
          </div>

          <VoxelStage
            symbol={activeSlip?.symbol ?? "NVDA"}
            side={activeSlip?.side ?? "call"}
            stageNumber={stageNumber}
          />

          <HeroClearingTicket
            tranche={activeSlip}
            anchorNowMs={anchorNowMs}
            onOpenTrade={handleOpenTradeDrawer}
          />

          <div className="pt-2 border-t border-[#FFFFFF]/70 grid grid-cols-3 gap-2">
            <div>
              <div className="font-pixel text-[20px] sm:text-[24px] leading-none text-[#B8F83B]">
                {markets.length}
              </div>
              <div className="font-mono text-[9.5px] sm:text-[10px] uppercase tracking-[0.08em] text-[#FFFFFF] mt-1">
                LIVE XSTOCKS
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
                {onChainTranches.length || 5}
              </div>
              <div className="font-mono text-[9.5px] sm:text-[10px] uppercase tracking-[0.08em] text-[#FFFFFF] mt-1">
                ACTIVE TRANCHES
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* BAND 01: 01 · THE FRACTIONAL PRESS */}
      <SlipsFractionalPress
        activeSlip={activeSlip}
        activeMarket={activeMarket}
        onOpenTrade={handleOpenTradeDrawer}
      />

      {/* BAND 02: 02 · WHY SLIPS MARKET */}
      <SlipsRegisterCompare />

      {/* KINETIC INTERLUDE */}
      <KineticMarketRibbon markets={markets} />

      {/* BAND 03: 03 · ANATOMY OF A SLIP */}
      <SlipsSlipAnatomy
        activeSlip={activeSlip}
        onOpenTrade={handleOpenTradeDrawer}
      />

      {/* BAND 04: 04 · HOW IT WORKS */}
      <SlipsMechanicsTour
        selectedTranche={activeSlip}
        anchorNowMs={anchorNowMs}
        onOpenTrade={handleOpenTradeDrawer}
      />

      {/* BAND 05: 05 · ROUTING & LIVE MCP PLAYGROUND */}
      <SlipsRoutingHub nvdaTranche={nvdaTranche} />

      {/* ================================================================= */}
      {/* BAND 06: 06 · LIVE INK 57073 MARKETS & VERIFIED ON-CHAIN CONTRACTS */}
      {/* ================================================================= */}
      <section
        id="agent"
        className="w-full border-t border-[#111318] bg-[#F2F3F5] pt-16 sm:pt-24 scroll-mt-4"
      >
        <div className="max-w-[1320px] mx-auto px-5 sm:px-8 lg:px-10">
          <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[#111318] rule-endcap">
            <div>
              <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#7C69FF] font-semibold">
                06 · LIVE INK 57073 MARKETS &amp; VERIFIED CONTRACTS
              </div>
              <Decode
                as="h2"
                text="VERIFIED INK *XSTOCK POOLS.*"
                className="font-pixel text-[24px] sm:text-[36px] leading-[1.08] text-[#111318] mt-1.5 uppercase"
              />
            </div>
            <p className="font-mono text-[12px] text-[#525866]">
              Click any live xStock to price &amp; trade slips on{" "}
              <Link href="/desk" className="text-[#111318] underline font-semibold">
                /desk
              </Link>
            </p>
          </div>

          {markets.length > 0 ? (
            <div
              ref={marketsGridRef}
              className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-3.5"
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
              Live Ink (57073) xStock V3 pools syncing from Ink Mainnet RPC.
            </div>
          )}

          {/* Verified Ink 57073 Contracts & Live Vault Liquidity Panel */}
          <div className="mt-8 mb-16 grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left 5 cols: Live On-Chain Vault & Staking Telemetry */}
            <div className="lg:col-span-5 border-2 border-[#111318] bg-[#FFFFFF] p-5 shadow-[4px_4px_0px_#111318] flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#7C69FF] font-semibold">
                    LIVE VAULT LIQUIDITY · INK 57073
                  </span>
                  <span className="px-2 py-0.5 bg-[#B8F83B] border border-[#111318] font-mono text-[9.5px] font-semibold uppercase text-[#111318]">
                    ON-CHAIN
                  </span>
                </div>
                <h3 className="font-pixel text-[18px] text-[#111318] mt-1.5 uppercase">
                  SlipsVault &amp; Yield Stream
                </h3>

                <div className="mt-4 grid grid-cols-2 border border-[#111318] divide-x divide-y divide-[#111318] bg-[#F2F3F5] font-mono">
                  <div className="p-3">
                    <div className="text-[9.5px] uppercase text-[#525866]">
                      Vault TVL (USDT0)
                    </div>
                    <div className="text-[17px] font-semibold text-[#111318] mt-0.5">
                      {vaultSnapshot
                        ? formatUsdt0Exact(vaultSnapshot.vaultBackingUsdt0)
                        : "$0.00"}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-[9.5px] uppercase text-[#525866]">
                      Avail. Liquidity
                    </div>
                    <div className="text-[17px] font-semibold text-[#0E9F6E] mt-0.5">
                      {vaultSnapshot
                        ? formatUsdt0Exact(vaultSnapshot.availableLiquidityUsdt0)
                        : "$0.00"}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-[9.5px] uppercase text-[#525866]">
                      Active Tranches
                    </div>
                    <div className="text-[17px] font-semibold text-[#7C69FF] mt-0.5">
                      {vaultSnapshot?.activeTrancheCount ??
                        liveTrancheContractRows.length}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-[9.5px] uppercase text-[#525866]">
                      Staking Fees (USDT0)
                    </div>
                    <div className="text-[17px] font-semibold text-[#111318] mt-0.5">
                      {vaultSnapshot
                        ? formatUsdt0Exact(vaultSnapshot.totalFeesDistributedUsdt0)
                        : "$0.00"}
                    </div>
                  </div>
                </div>

                {/* Live v2 Security Guardrails Strip */}
                <div className="mt-3.5 border border-[#111318] bg-[#F2F3F5] p-3 space-y-2 font-mono">
                  <div className="text-[9.5px] uppercase tracking-[0.12em] text-[#7C69FF] font-semibold">
                    LIVE ON-CHAIN VAULT GUARDRAILS (v2)
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold text-[#111318]">
                    <span className="px-2 py-0.5 border border-[#111318] bg-[#FFFFFF]">
                      {Math.round(
                        (vaultSnapshot?.maxTrancheUtilizationBps ?? 3500) / 100
                      )}
                      % per-tranche LP cap
                    </span>
                    <span className="px-2 py-0.5 border border-[#111318] bg-[#FFFFFF]">
                      ${Math.round(vaultSnapshot?.maxSingleBuyUsdt0 ?? 50)} max
                      order
                    </span>
                    <span className="px-2 py-0.5 border border-[#111318] bg-[#FFFFFF]">
                      {(
                        (vaultSnapshot?.cashOutSpreadBps ?? 400) / 100
                      ).toFixed(0)}
                      % exit spread
                    </span>
                    <span className="px-2 py-0.5 border border-[#111318] bg-[#FFFFFF]">
                      {Math.round(
                        (vaultSnapshot?.cashOutCooldownSec ?? 900) / 60
                      )}
                      m exit cooldown
                    </span>
                    <span className="px-2 py-0.5 border border-[#111318] bg-[#B8F83B]">
                      Canonical LP isolation
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href="/stake"
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#111318] hover:bg-[#7C69FF] text-[#FFFFFF] font-mono text-[11px] font-semibold uppercase tracking-[0.08em] transition-colors"
                >
                  Inspect Staking Yield
                  <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                </Link>
                <Link
                  href="/docs"
                  className="inline-flex items-center gap-1 px-3.5 py-2 border border-[#111318] bg-[#FFFFFF] hover:bg-[#F2F3F5] font-mono text-[11px] font-semibold uppercase text-[#111318]"
                >
                  Read /docs
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerCustomDraft(null);
                    setDrawerInitialTab("manage");
                    setDrawerOpen(true);
                  }}
                  className="px-3.5 py-2 border border-[#111318] bg-[#B8F83B] hover:bg-[#CCFF66] font-mono text-[11px] font-semibold uppercase text-[#111318] cursor-pointer"
                >
                  Supply LP USDT0
                </button>
              </div>
            </div>

            {/* Right 7 cols: Verified Ink 57073 Contracts & Active OptionSlipERC20 Registry */}
            <div className="lg:col-span-7 border-2 border-[#111318] bg-[#FFFFFF] p-5 shadow-[4px_4px_0px_#111318]">
              <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#0E9F6E] font-semibold">
                VERIFIED INK 57073 CONTRACTS · BLOCKSCOUT
              </div>
              <h3 className="font-pixel text-[18px] text-[#111318] mt-1 uppercase">
                Protocol Core &amp; Active Slip Tokens
              </h3>

              <div className="mt-4 space-y-2 font-mono text-[11.5px]">
                {coreContractRows.map((item) => (
                  <div
                    key={item.key}
                    className="flex flex-wrap items-center justify-between gap-2 border border-[#111318] bg-[#F2F3F5] px-3 py-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-1.5 py-0.5 bg-[#111318] text-[#B8F83B] text-[9.5px] font-semibold uppercase">
                        CORE
                      </span>
                      <span className="font-semibold text-[#111318]">
                        {item.label}
                      </span>
                      <span className="text-[#525866] truncate hidden sm:inline">
                        {item.address}
                      </span>
                      <span className="text-[#525866] sm:hidden">
                        {truncateAddress(item.address)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyText(item.key, item.address)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 border border-[#111318] bg-[#FFFFFF] hover:bg-[#B8F83B] text-[10px] font-semibold cursor-pointer"
                      >
                        {copiedKey === item.key ? (
                          <Check className="w-3 h-3 text-[#0E9F6E]" strokeWidth={2} />
                        ) : (
                          <Copy className="w-3 h-3" strokeWidth={1.5} />
                        )}
                        {copiedKey === item.key ? "Copied" : "Copy"}
                      </button>
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 text-[#7C69FF] hover:text-[#111318] font-semibold text-[10.5px]"
                      >
                        Blockscout
                        <ArrowUpRight className="w-3 h-3" strokeWidth={1.75} />
                      </a>
                    </div>
                  </div>
                ))}

                <div className="pt-2">
                  <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#525866] mb-2">
                    Active OptionSlipERC20 Tranches ({liveTrancheContractRows.length})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {liveTrancheContractRows.map((t) => (
                      <div
                        key={t.key}
                        className="border border-[#111318] bg-[#FFFFFF] p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-pixel text-[12px] text-[#111318] truncate">
                            {t.label}
                          </span>
                          <a
                            href={t.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#7C69FF] hover:text-[#111318]"
                            title="View OptionSlipERC20 on Blockscout"
                          >
                            <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                          </a>
                        </div>
                        <div className="flex items-center justify-between gap-1 text-[10px] text-[#525866]">
                          <span>{truncateAddress(t.address)}</span>
                          <button
                            type="button"
                            onClick={() => handleCopyText(t.key, t.address)}
                            className="underline hover:text-[#111318] cursor-pointer"
                          >
                            {copiedKey === t.key ? "Copied" : "Copy"}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Full-Bleed Periwinkle Closing Banner */}
        <div className="w-full bg-gradient-to-r from-[#9482FF] to-[#7BA8FF] border-t border-[#111318] text-[#FFFFFF]">
          <div className="max-w-[1320px] mx-auto px-5 sm:px-8 lg:px-10 py-14 sm:py-16 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
            <div className="space-y-3 max-w-[680px]">
              <div className="inline-flex items-center gap-2 px-2.5 py-1 border border-[#FFFFFF]/80 bg-[#FFFFFF]/12 font-mono text-[11px] uppercase tracking-[0.12em]">
                <span className="w-2 h-2 bg-[#B8F83B]" />
                <span>
                  INK MAINNET · 57073
                  {chainStatus
                    ? ` · BLOCK #${chainStatus.blockNumber.toLocaleString("en-US")} · ${chainStatus.gasPriceGwei} GWEI`
                    : " · LIVE TELEMETRY"}
                </span>
              </div>
              <Decode
                as="h2"
                text="READY TO TRADE SLIPS?"
                className="font-pixel text-[30px] sm:text-[46px] leading-[1.06] text-[#FFFFFF] uppercase"
              />
              <p className="font-mono text-[13px] text-[#FFFFFF]/90 leading-relaxed">
                Buy fractional NVDA, TSLA, and SPY (wNVDAx, wTSLAx, wSPYx)
                option slips directly with USDT0, deploy permissionless tranches
                for 25% of fees, or stake for real USDT0 yield and up to 50% fee
                discounts.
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
              <Link
                href="/stake"
                className="inline-flex items-center justify-center gap-1.5 px-5 py-3.5 bg-[#FFFFFF] hover:bg-[#111318] hover:text-[#FFFFFF] text-[#111318] border-2 border-[#111318] font-mono text-[12px] font-semibold uppercase tracking-[0.08em] transition-colors"
              >
                STAKE &amp; YIELD
                <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.75} />
              </Link>
            </div>
          </div>
        </div>

        {/* Ink Bottom Telemetry & Agent Bar */}
        <footer className="w-full bg-[#111318] text-[#FFFFFF] border-t border-[#111318]">
          <div className="max-w-[1320px] mx-auto px-5 sm:px-8 lg:px-10 py-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-pixel text-[18px] leading-none">
                  <span className="text-[#9482FF]">SLIPS</span> MARKET.
                </span>
                <span className="inline-flex items-center gap-2 px-2.5 py-1 border border-[#FFFFFF]/30 font-mono text-[11px] text-[#B8F83B]">
                  <span
                    className={`w-2 h-2 ${
                      chainStatus ? "bg-[#B8F83B]" : "bg-[#D93838]"
                    }`}
                  />
                  INK 57073
                  {chainStatus
                    ? ` · #${chainStatus.blockNumber.toLocaleString(
                        "en-US"
                      )} · ${chainStatus.gasPriceGwei} GWEI`
                    : " · RPC UNAVAILABLE"}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                <a
                  href={SLIPS_GITHUB_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-1.5 border border-[#FFFFFF]/40 hover:border-[#B8F83B] text-[#FFFFFF]"
                >
                  GitHub
                  <ArrowUpRight className="w-3 h-3" strokeWidth={1.75} />
                </a>
                {SLIPS_X_URL && (
                  <a
                    href={SLIPS_X_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 border border-[#FFFFFF]/40 hover:border-[#B8F83B] text-[#FFFFFF]"
                  >
                    X
                    <ArrowUpRight className="w-3 h-3" strokeWidth={1.75} />
                  </a>
                )}
                <a
                  href="/api/proof.json"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-1.5 border border-[#FFFFFF]/40 hover:border-[#B8F83B] text-[#FFFFFF]"
                >
                  /api/proof.json
                  <ArrowUpRight className="w-3 h-3" strokeWidth={1.75} />
                </a>
                <a
                  href="/api/mcp"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#B8F83B] hover:bg-[#CCFF66] text-[#111318] font-semibold"
                >
                  <Terminal className="w-3 h-3" strokeWidth={1.75} />
                  /api/mcp (JSON-RPC)
                </a>
                <Link
                  href="/docs"
                  className="inline-flex items-center gap-1 px-3 py-1.5 border border-[#FFFFFF]/40 hover:border-[#B8F83B] text-[#FFFFFF]"
                >
                  /docs
                  <ArrowUpRight className="w-3 h-3" strokeWidth={1.75} />
                </Link>
                <Link
                  href="/stake"
                  className="inline-flex items-center gap-1 px-3 py-1.5 border border-[#FFFFFF]/40 hover:border-[#B8F83B] text-[#FFFFFF]"
                >
                  /stake
                  <ArrowUpRight className="w-3 h-3" strokeWidth={1.75} />
                </Link>
                <Link
                  href="/desk"
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#9482FF] hover:bg-[#7BA8FF] text-[#FFFFFF] font-semibold"
                >
                  OPEN /DESK
                  <ArrowUpRight className="w-3 h-3" strokeWidth={1.75} />
                </Link>
              </div>
            </div>
          </div>
        </footer>
      </section>

      <SlipsTradeDrawer
        open={drawerOpen}
        onClose={handleCloseDrawer}
        params={drawerParams}
        activeOnChainTranche={drawerCustomDraft ? null : activeOnChainTranche}
        customDraft={drawerCustomDraft}
        onChainTranches={onChainTranches}
        vaultSnapshot={vaultSnapshot}
        walletAddress={walletAddress}
        onConnectWallet={handleConnectWallet}
        initialTab={drawerInitialTab}
        onTxConfirmed={handleDrawerTxConfirmed}
      />
    </div>
  );
}
