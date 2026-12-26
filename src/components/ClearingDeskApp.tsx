"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Copy,
  RefreshCw,
  Terminal,
} from "lucide-react";
import {
  formatExpiryShort,
  priceOptionSlip,
  resolveExpiryTimestamp,
  SLIPS_PER_SHARE,
} from "@/lib/pricing/blackScholes";
import type {
  ChainStatus,
  CustomTrancheDraft,
  MarketsPayload,
  OnChainTranche,
  OptionSide,
  ReferenceTranche,
  UnderlyingMarket,
} from "@/lib/protocol/types";
import {
  buildCustomTrancheDraft,
  findMatchingOnChainTranche,
} from "@/lib/protocol/customDraft";
import {
  connectInkWallet,
  disconnectInkWallet,
  fetchUserOpenPositions,
  formatWalletError,
  getEthereumProvider,
  restoreConnectedWallet,
  type UserOpenPosition,
} from "@/lib/wallet/inkWallet";
import { SLIPS_GITHUB_URL, SLIPS_X_URL } from "@/lib/siteConfig";
import { TopbarSocialCluster } from "@/components/TopbarSocialCluster";
import { WalletConnectControl } from "@/components/WalletConnectControl";
import { SlipsTradeDrawer, type TradeTab } from "@/components/SlipsTradeDrawer";
import { PayoffChart } from "@/components/PayoffChart";
import { Odometer } from "@/components/motion/Odometer";

const DEFAULT_IV: Record<string, number> = {
  NVDA: 58,
  TSLA: 68,
  SPY: 22,
};

const EXPIRY_OPTIONS = [7, 14, 30, 60, 90] as const;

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
  initialSymbol?: string;
}

export function ClearingDeskApp({
  initialChainStatus,
  initialMarkets,
  initialChainError = null,
  initialMarketsError = null,
  anchorNowMs,
  initialSymbol,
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

  const markets = useMemo(() => marketsData?.markets ?? [], [marketsData]);
  const onChainTranches = useMemo(
    () => marketsData?.onChainTranches ?? [],
    [marketsData]
  );
  const referenceTranches = useMemo(
    () => marketsData?.referenceTranches ?? [],
    [marketsData]
  );
  const vaultSnapshot = marketsData?.vaultSnapshot ?? null;

  const defaultMarket = useMemo(() => {
    if (markets.length === 0) return null;
    if (initialSymbol) {
      const matched = markets.find((m) => m.symbol === initialSymbol);
      if (matched) return matched;
    }
    return markets[0];
  }, [markets, initialSymbol]);

  const defaultTranche = useMemo(() => {
    const sym = defaultMarket?.symbol ?? initialSymbol ?? "NVDA";
    return (
      referenceTranches.find((t) => t.symbol === sym && t.isLiveOnChain) ??
      referenceTranches.find((t) => t.symbol === sym) ??
      referenceTranches[0] ??
      null
    );
  }, [referenceTranches, defaultMarket, initialSymbol]);

  const [selectedSymbol, setSelectedSymbol] = useState<string>(
    defaultTranche?.symbol ?? defaultMarket?.symbol ?? initialSymbol ?? "NVDA"
  );
  const [side, setSide] = useState<OptionSide>(defaultTranche?.side ?? "call");
  const [strikeInput, setStrikeInput] = useState<string>(() =>
    defaultTranche
      ? String(defaultTranche.strike)
      : defaultMarket
        ? String(roundStrikeClean(defaultMarket.priceUsd * 1.05))
        : "145"
  );
  const [expiryDays, setExpiryDays] = useState<number>(
    defaultTranche?.expiryDays ?? 30
  );
  const [pinnedExpiryTimestamp, setPinnedExpiryTimestamp] = useState<
    number | null
  >(defaultTranche?.isLiveOnChain ? defaultTranche.expiryTimestamp : null);
  const [ivPct, setIvPct] = useState<number>(
    defaultTranche?.ivPct ??
      (defaultMarket ? DEFAULT_IV[defaultMarket.symbol] ?? 55 : 58)
  );
  const [sharesInput, setSharesInput] = useState<string>("1");
  const [trancheFilter, setTrancheFilter] = useState<"all" | "call" | "put">(
    "all"
  );
  const [activeTrancheId, setActiveTrancheId] = useState<string | null>(
    defaultTranche?.id ?? null
  );

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerInitialTab, setDrawerInitialTab] = useState<
    TradeTab | undefined
  >(undefined);
  const [drawerCustomDraft, setDrawerCustomDraft] =
    useState<CustomTrancheDraft | null>(null);
  const [drawerTrancheId, setDrawerTrancheId] = useState<string | null>(null);
  const hasSeededMarketRef = useRef<boolean>(markets.length > 0);
  const [walletAddress, setWalletAddress] = useState<`0x${string}` | null>(null);
  const [walletName, setWalletName] = useState<string | null>(null);
  const [walletConnecting, setWalletConnecting] = useState(false);
  const [walletNotice, setWalletNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [openPositions, setOpenPositions] = useState<UserOpenPosition[]>([]);
  const [positionsLoading, setPositionsLoading] = useState(false);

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

  const selectedExpiryTimestamp = useMemo(() => {
    if (pinnedExpiryTimestamp !== null) return pinnedExpiryTimestamp;
    return resolveExpiryTimestamp(expiryDays, anchorNowMs);
  }, [pinnedExpiryTimestamp, expiryDays, anchorNowMs]);

  // Match an existing deployed on-chain tranche ONLY when ALL FOUR align:
  // 1) underlying symbol, 2) call vs put, 3) strike ($0.01 tol), 4) expiry (+/- 18h)
  const matchedOnChainTranche: OnChainTranche | null = useMemo(() => {
    return findMatchingOnChainTranche(onChainTranches, {
      symbol: selectedSymbol,
      side,
      strikeUsd: parsedStrike,
      expiryTimestamp: selectedExpiryTimestamp,
    });
  }, [
    onChainTranches,
    selectedSymbol,
    side,
    parsedStrike,
    selectedExpiryTimestamp,
  ]);

  const effectiveExpiryTimestamp = matchedOnChainTranche
    ? matchedOnChainTranche.expiryTimestamp
    : selectedExpiryTimestamp;

  const liveQuote = useMemo(() => {
    if (!activeMarket) return null;
    return priceOptionSlip({
      symbol: activeMarket.symbol,
      spotUsd: activeMarket.priceUsd,
      side,
      strike: parsedStrike,
      expiryDays,
      expiryTimestamp: effectiveExpiryTimestamp,
      ivPct,
      shares: parsedShares,
    });
  }, [
    activeMarket,
    side,
    parsedStrike,
    expiryDays,
    effectiveExpiryTimestamp,
    ivPct,
    parsedShares,
  ]);

  const currentCustomDraft: CustomTrancheDraft | null = useMemo(() => {
    if (!activeMarket || matchedOnChainTranche) return null;
    return buildCustomTrancheDraft({
      symbol: activeMarket.symbol,
      underlyingAddress: activeMarket.address,
      spotUsd: activeMarket.priceUsd,
      side,
      strikeUsd: parsedStrike,
      expiryDays,
      expiryTimestamp: selectedExpiryTimestamp,
      ivPct,
      shares: parsedShares,
      nowMs: anchorNowMs,
    });
  }, [
    activeMarket,
    matchedOnChainTranche,
    side,
    parsedStrike,
    expiryDays,
    selectedExpiryTimestamp,
    ivPct,
    parsedShares,
    anchorNowMs,
  ]);

  const filteredTranches = useMemo(() => {
    if (trancheFilter === "all") return referenceTranches;
    return referenceTranches.filter((t) => t.side === trancheFilter);
  }, [referenceTranches, trancheFilter]);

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
          // Seed initial selection ONLY once if SSR loaded with empty markets —
          // NEVER reset user-selected ticket inputs during periodic background polls.
          if (m.markets.length > 0 && !hasSeededMarketRef.current) {
            hasSeededMarketRef.current = true;
            const picked =
              (initialSymbol
                ? m.markets.find((x) => x.symbol === initialSymbol)
                : null) ?? m.markets[0];
            setSelectedSymbol(picked.symbol);
            setStrikeInput(String(roundStrikeClean(picked.priceUsd * 1.05)));
            setIvPct(DEFAULT_IV[picked.symbol] ?? 55);
          }
        } else {
          setMarketsError(`Market feed unavailable (HTTP ${marketsRes.status})`);
        }
      } catch {
        setChainError("Live telemetry request failed");
      } finally {
        if (showSpinner) setRefreshing(false);
      }
    },
    [initialSymbol]
  );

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

  const handleSelectUnderlying = (
    symbol: string,
    nextSide: OptionSide = side,
    scrollToTop = false
  ) => {
    const found = markets.find((m) => m.symbol === symbol);
    const liveMatch = onChainTranches.find(
      (t) => t.underlyingSymbol === symbol && t.side === nextSide
    );
    setSelectedSymbol(symbol);
    if (liveMatch) {
      setActiveTrancheId(liveMatch.trancheId);
      setStrikeInput(String(liveMatch.strikeUsd));
      setExpiryDays(liveMatch.expiryDays);
      setPinnedExpiryTimestamp(liveMatch.expiryTimestamp);
      setIvPct(liveMatch.ivPct);
    } else {
      setActiveTrancheId(null);
      setPinnedExpiryTimestamp(null);
      if (found) {
        const mult = nextSide === "call" ? 1.05 : 0.95;
        setStrikeInput(String(roundStrikeClean(found.priceUsd * mult)));
        setIvPct(DEFAULT_IV[found.symbol] ?? 50);
      }
    }
    if (scrollToTop) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleLoadTranche = (tranche: ReferenceTranche) => {
    setActiveTrancheId(tranche.id);
    setSelectedSymbol(tranche.symbol);
    setSide(tranche.side);
    setStrikeInput(String(tranche.strike));
    setExpiryDays(tranche.expiryDays);
    setPinnedExpiryTimestamp(
      tranche.isLiveOnChain ? tranche.expiryTimestamp : null
    );
    setIvPct(tranche.ivPct);
    setSharesInput(String(tranche.shares));
  };

  const handleSideToggle = (nextSide: OptionSide) => {
    setSide(nextSide);
    const targetExp = resolveExpiryTimestamp(expiryDays, anchorNowMs);
    const liveMatch = onChainTranches.find(
      (t) =>
        t.underlyingSymbol === selectedSymbol &&
        t.side === nextSide &&
        Math.abs(t.expiryTimestamp - targetExp) <= 18 * 3600
    );
    if (liveMatch) {
      setActiveTrancheId(liveMatch.trancheId);
      setStrikeInput(String(liveMatch.strikeUsd));
      setPinnedExpiryTimestamp(liveMatch.expiryTimestamp);
    } else {
      setActiveTrancheId(null);
      setPinnedExpiryTimestamp(null);
      if (activeMarket) {
        const mult = nextSide === "call" ? 1.05 : 0.95;
        setStrikeInput(String(roundStrikeClean(activeMarket.priceUsd * mult)));
      }
    }
  };

  const handleQuickStrike = (pctOffset: number) => {
    if (!activeMarket) return;
    setActiveTrancheId(null);
    setStrikeInput(
      String(roundStrikeClean(activeMarket.priceUsd * (1 + pctOffset)))
    );
  };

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
    setOpenPositions([]);
  }, []);

  const spotBySymbol = useMemo(() => {
    const map: Record<string, number> = {};
    for (const m of markets) {
      map[m.symbol] = m.priceUsd;
    }
    return map;
  }, [markets]);

  const cashOutSpreadBps = vaultSnapshot?.cashOutSpreadBps ?? 400;

  const refreshOpenPositions = useCallback(async () => {
    if (!walletAddress || onChainTranches.length === 0) {
      setOpenPositions([]);
      return;
    }
    setPositionsLoading(true);
    try {
      const list = await fetchUserOpenPositions(
        walletAddress,
        onChainTranches,
        {
          cashOutSpreadBps,
          spotBySymbol,
        }
      );
      setOpenPositions(list);
    } catch {
      // Keep last known positions silently on transient RPC issue
    } finally {
      setPositionsLoading(false);
    }
  }, [walletAddress, onChainTranches, cashOutSpreadBps, spotBySymbol]);

  useEffect(() => {
    if (!walletAddress || onChainTranches.length === 0) return;
    let cancelled = false;
    void fetchUserOpenPositions(walletAddress, onChainTranches, {
      cashOutSpreadBps,
      spotBySymbol,
    })
      .then((list) => {
        if (!cancelled) setOpenPositions(list);
      })
      .catch(() => {
        // Keep last known positions silently on transient RPC issue
      });
    return () => {
      cancelled = true;
    };
  }, [walletAddress, onChainTranches, cashOutSpreadBps, spotBySymbol]);

  const visibleOpenPositions = useMemo(
    () => (walletAddress && onChainTranches.length > 0 ? openPositions : []),
    [walletAddress, onChainTranches.length, openPositions]
  );

  const activeOpenPosition = useMemo(() => {
    if (!matchedOnChainTranche) return null;
    return (
      visibleOpenPositions.find(
        (p) =>
          p.tranche.trancheId.toLowerCase() ===
          matchedOnChainTranche.trancheId.toLowerCase()
      ) ?? null
    );
  }, [visibleOpenPositions, matchedOnChainTranche]);

  const handleCashOutPosition = (pos: UserOpenPosition) => {
    const t = pos.tranche;
    setActiveTrancheId(t.trancheId);
    setSelectedSymbol(t.underlyingSymbol);
    setSide(t.side);
    setStrikeInput(String(t.strikeUsd));
    setExpiryDays(Math.max(1, t.expiryDays));
    setPinnedExpiryTimestamp(t.expiryTimestamp);
    setDrawerCustomDraft(null);
    setDrawerTrancheId(t.trancheId);
    setDrawerInitialTab("manage");
    setDrawerOpen(true);
  };

  const handleOpenFromTicket = () => {
    if (!activeMarket || !liveQuote) return;
    if (matchedOnChainTranche) {
      setDrawerCustomDraft(null);
      setDrawerTrancheId(matchedOnChainTranche.trancheId);
      setDrawerInitialTab(
        matchedOnChainTranche.vaultEnabled ? "buy" : "write"
      );
      setDrawerOpen(true);
    } else {
      const draft =
        currentCustomDraft ??
        buildCustomTrancheDraft({
          symbol: activeMarket.symbol,
          underlyingAddress: activeMarket.address,
          spotUsd: activeMarket.priceUsd,
          side,
          strikeUsd: parsedStrike,
          expiryDays,
          expiryTimestamp: selectedExpiryTimestamp,
          ivPct,
          shares: parsedShares,
          nowMs: anchorNowMs,
        });
      setDrawerCustomDraft(draft);
      setDrawerTrancheId(null);
      setDrawerInitialTab("create");
      setDrawerOpen(true);
    }
  };

  const handleOpenFromBoardRow = (tranche: ReferenceTranche) => {
    handleLoadTranche(tranche);
    if (tranche.isLiveOnChain && tranche.trancheId) {
      setDrawerCustomDraft(null);
      setDrawerTrancheId(tranche.trancheId);
      setDrawerInitialTab(tranche.vaultEnabled === false ? "write" : "buy");
      setDrawerOpen(true);
    } else {
      const marketForRow = markets.find((m) => m.symbol === tranche.symbol);
      const draft = buildCustomTrancheDraft({
        symbol: tranche.symbol,
        underlyingAddress: marketForRow?.address ?? tranche.underlyingAddress,
        spotUsd: marketForRow?.priceUsd ?? tranche.spotUsd,
        side: tranche.side,
        strikeUsd: tranche.strike,
        expiryDays: tranche.expiryDays,
        expiryTimestamp: tranche.expiryTimestamp,
        ivPct: tranche.ivPct,
        shares: tranche.shares,
        nowMs: anchorNowMs,
      });
      setDrawerCustomDraft(draft);
      setDrawerTrancheId(null);
      setDrawerInitialTab("create");
      setDrawerOpen(true);
    }
  };

  const handleCloseDrawer = useCallback(() => {
    setDrawerOpen(false);
    setDrawerCustomDraft(null);
    setDrawerTrancheId(null);
  }, []);

  const handleDrawerTxConfirmed = useCallback(
    (forceFresh = false) => {
      void refreshLiveTelemetry(false, forceFresh);
      void refreshOpenPositions();
    },
    [refreshLiveTelemetry, refreshOpenPositions]
  );

  const drawerActiveTranche: OnChainTranche | null = useMemo(() => {
    if (drawerCustomDraft) return null;
    if (drawerTrancheId) {
      return (
        onChainTranches.find(
          (t) => t.trancheId.toLowerCase() === drawerTrancheId.toLowerCase()
        ) ?? null
      );
    }
    return matchedOnChainTranche;
  }, [
    drawerCustomDraft,
    drawerTrancheId,
    onChainTranches,
    matchedOnChainTranche,
  ]);

  const handleCopyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Copy unavailable
    }
  };

  const drawerParams = useMemo(
    () => ({
      symbol: drawerCustomDraft?.underlyingSymbol ?? activeMarket?.symbol ?? selectedSymbol,
      spotUsd: drawerCustomDraft?.spotPriceUsd ?? activeMarket?.priceUsd ?? 0,
      side: drawerCustomDraft?.side ?? side,
      strike: drawerCustomDraft?.strikePriceUsd ?? parsedStrike,
      expiryDays: drawerCustomDraft?.expiryDays ?? expiryDays,
      expiryTimestamp:
        drawerCustomDraft?.expiryTimestamp ?? effectiveExpiryTimestamp,
      ivPct: drawerCustomDraft?.ivPct ?? ivPct,
      shares: drawerCustomDraft?.shares ?? parsedShares,
    }),
    [
      drawerCustomDraft,
      activeMarket,
      selectedSymbol,
      side,
      parsedStrike,
      expiryDays,
      effectiveExpiryTimestamp,
      ivPct,
      parsedShares,
    ]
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
    <div className="min-h-screen flex flex-col bg-[#F2F3F5] text-[#111318]">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-[#FFFFFF] border-b border-[#111318]">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 h-[56px] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 sm:gap-4">
            <Link
              href="/"
              className="font-pixel text-[18px] sm:text-[20px] leading-none tracking-tight shrink-0"
            >
              <span className="text-[#7C69FF]">SLIPS</span> MARKET.
            </Link>
            <Link
              href="/"
              className="hidden sm:inline-flex items-center gap-1 font-mono text-[11px] uppercase tracking-[0.08em] text-[#525866] hover:text-[#111318] border border-[#111318] px-2.5 py-1 bg-[#F2F3F5]"
            >
              <ArrowLeft className="w-3 h-3" strokeWidth={1.75} />
              Home
            </Link>
            <Link
              href="/stake"
              className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#111318] hover:text-[#7C69FF] font-semibold"
            >
              Stake
            </Link>
            <Link
              href="/docs"
              className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#111318] hover:text-[#7C69FF] font-semibold"
            >
              Docs
            </Link>
            <span className="hidden md:inline font-mono text-[11px] uppercase tracking-[0.12em] px-2 py-0.5 bg-[#B8F83B] border border-[#111318] font-semibold">
              CLEARING DESK
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {chainStatus ? (
              <a
                href={`${chainStatus.explorerBaseUrl}/block/${chainStatus.blockNumber}`}
                target="_blank"
                rel="noopener noreferrer"
                className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-[#111318] bg-[#F2F3F5] hover:border-[#7C69FF] font-mono text-[11px] text-[#111318]"
              >
                <span className="w-2 h-2 bg-[#0E9F6E]" />
                <span>
                  INK 57073 · #{chainStatus.blockNumber.toLocaleString("en-US")}{" "}
                  · {chainStatus.gasPriceGwei} gwei
                </span>
              </a>
            ) : (
              <span className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-[#111318] bg-[#F2F3F5] font-mono text-[11px] text-[#525866]">
                <span className="w-2 h-2 bg-[#D93838]" />
                {chainError ? "57073 · unavailable" : "57073 · syncing"}
              </span>
            )}

            <TopbarSocialCluster variant="header" />

            <WalletConnectControl
              walletAddress={walletAddress}
              walletName={walletName}
              connecting={walletConnecting}
              onConnect={handleConnectWallet}
              onDisconnect={handleDisconnectWallet}
              connectLabel="Connect Ink"
              variant="header"
            />
          </div>
        </div>

        {walletNotice && (
          <div className="border-t border-[#111318] bg-[#FCECEC] px-4 py-1.5">
            <div className="max-w-[1320px] mx-auto flex items-center justify-between gap-2 font-mono text-[11px] text-[#D93838]">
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
        {/* Periwinkle-accented Desk Subheader */}
        <section className="border-b border-[#111318] bg-gradient-to-r from-[#9482FF] to-[#7BA8FF] text-[#FFFFFF]">
          <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#FFFFFF]/90">
                INK MAINNET (57073) · 1 SHARE = 1,000 ERC-20 SLIPS · DIRECT USDT0
              </div>
              <h1 className="font-pixel text-[22px] sm:text-[28px] leading-tight uppercase mt-0.5">
                FRACTIONAL OPTION CLEARING DESK
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
              <span className="px-2.5 py-1 bg-[#111318] text-[#B8F83B] border border-[#FFFFFF]/40 font-semibold">
                {onChainTranches.length} ON-CHAIN TRANCHES
              </span>
              {vaultSnapshot && (
                <span className="px-2.5 py-1 bg-[#FFFFFF]/15 text-[#FFFFFF] border border-[#FFFFFF]/60 font-semibold">
                  VAULT TVL: ${vaultSnapshot.vaultBackingUsdt0.toFixed(2)} USDT0
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  void refreshLiveTelemetry(true, true);
                  void refreshOpenPositions();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#FFFFFF] text-[#111318] border border-[#111318] hover:bg-[#B8F83B] font-semibold cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`}
                  strokeWidth={1.75}
                />
                REFRESH
              </button>
            </div>
          </div>
        </section>

        {/* Main Clearing Desk Workspace */}
        <section className="py-6">
          <div className="max-w-[1320px] mx-auto px-4 sm:px-6">
            {marketsError && markets.length === 0 && (
              <div className="mb-5 border border-[#D93838] bg-[#FCECEC] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="font-mono text-[12px] text-[#D93838]">
                  Live Ink Mainnet (57073) xStock feeds are currently
                  unavailable ({marketsError}).
                </div>
                <button
                  type="button"
                  onClick={() => void refreshLiveTelemetry(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 border border-[#D93838] bg-[#FFFFFF] text-[#D93838] font-mono text-[11px] cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Retry Feed
                </button>
              </div>
            )}

            {/* Live On-Chain "MY OPEN POSITIONS" Bar (shown when connected wallet holds >= 1 slip position) */}
            {walletAddress && visibleOpenPositions.length > 0 && (
              <div className="mb-5 border-2 border-[#111318] bg-[#FFFFFF] shadow-[4px_4px_0px_#111318]">
                <div className="px-4 py-2.5 border-b border-[#111318] bg-[#111318] text-[#FFFFFF] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 bg-[#B8F83B]" />
                    <h2 className="font-pixel text-[14px] uppercase">
                      MY OPEN POSITIONS
                    </h2>
                    <span className="font-mono text-[10px] px-2 py-0.5 bg-[#7C69FF] text-[#FFFFFF] font-semibold">
                      {visibleOpenPositions.length} ACTIVE ON INK
                    </span>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-[11px]">
                    <span className="text-[#FFFFFF]/80">
                      Net Value:{" "}
                      <strong className="text-[#B8F83B]">
                        $
                        {visibleOpenPositions
                          .reduce((acc, p) => acc + p.liveNetCashOutUsdt0, 0)
                          .toFixed(2)}{" "}
                        USDT0
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => void refreshOpenPositions()}
                      className="inline-flex items-center gap-1 px-2 py-0.5 border border-[#FFFFFF]/35 hover:border-[#B8F83B] text-[#FFFFFF] text-[10px] uppercase cursor-pointer"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${
                          positionsLoading ? "animate-spin" : ""
                        }`}
                        strokeWidth={1.75}
                      />
                      Sync
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse font-mono text-[11.5px]">
                    <thead>
                      <tr className="border-b border-[#111318] bg-[#F2F3F5] text-[9.5px] uppercase tracking-[0.08em] text-[#525866]">
                        <th className="py-2 pl-4 pr-2 font-semibold">
                          Tranche
                        </th>
                        <th className="py-2 px-2 font-semibold">Status</th>
                        <th className="py-2 px-2 font-semibold text-right">
                          Slips Held
                        </th>
                        <th className="py-2 px-2 font-semibold text-right">
                          Avg Entry → Mark
                        </th>
                        <th className="py-2 px-2 font-semibold text-right">
                          Net Cash-Out
                        </th>
                        <th className="py-2 px-2 font-semibold text-right">
                          Unrealized PnL
                        </th>
                        <th className="py-2 pl-2 pr-4 font-semibold text-right">
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#111318]">
                      {visibleOpenPositions.map((pos) => {
                        const isPos =
                          pos.unrealizedPnlUsdt0 !== null &&
                          pos.unrealizedPnlUsdt0 >= 0;
                        return (
                          <tr
                            key={pos.tranche.trancheId}
                            className="hover:bg-[#F5F3FF]/60 transition-colors"
                          >
                            <td className="py-2.5 pl-4 pr-2 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-[#111318]">
                                  {pos.tranche.symbol}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 text-[9.5px] font-semibold uppercase ${
                                    pos.tranche.side === "call"
                                      ? "bg-[#0E9F6E] text-[#FFFFFF]"
                                      : "bg-[#D93838] text-[#FFFFFF]"
                                  }`}
                                >
                                  {pos.tranche.side}
                                </span>
                              </div>
                            </td>
                            <td className="py-2.5 px-2 whitespace-nowrap">
                              <span
                                className={`inline-block px-1.5 py-0.5 text-[9.5px] font-semibold uppercase border border-[#111318] ${
                                  pos.isItm
                                    ? "bg-[#B8F83B] text-[#111318]"
                                    : "bg-[#F2F3F5] text-[#525866]"
                                }`}
                              >
                                {pos.isItm ? "ITM" : "OTM"}
                              </span>
                            </td>
                            <td className="py-2.5 px-2 text-right font-semibold text-[#111318] whitespace-nowrap">
                              {pos.slipBalanceFormatted.toLocaleString(
                                "en-US",
                                { maximumFractionDigits: 2 }
                              )}
                            </td>
                            <td className="py-2.5 px-2 text-right whitespace-nowrap text-[#525866]">
                              {pos.hasBuyCostBasis &&
                              pos.avgEntryPriceUsd !== null ? (
                                <span>
                                  {formatSlipPrice(pos.avgEntryPriceUsd)}{" "}
                                  <span className="text-[#111318]">→</span>{" "}
                                  <strong className="text-[#111318]">
                                    {formatSlipPrice(pos.liveMarkPriceUsd)}
                                  </strong>
                                </span>
                              ) : (
                                <span>
                                  Mint / Transfer →{" "}
                                  <strong className="text-[#111318]">
                                    {formatSlipPrice(pos.liveMarkPriceUsd)}
                                  </strong>
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-2 text-right font-semibold text-[#111318] whitespace-nowrap">
                              ${pos.liveNetCashOutUsdt0.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-2 text-right whitespace-nowrap">
                              {pos.unrealizedPnlUsdt0 !== null &&
                              pos.unrealizedPnlPct !== null ? (
                                <span
                                  className={`font-bold ${
                                    isPos ? "text-[#0E9F6E]" : "text-[#D93838]"
                                  }`}
                                >
                                  {isPos ? "+" : "-"}$
                                  {Math.abs(pos.unrealizedPnlUsdt0).toFixed(2)} (
                                  {isPos ? "+" : ""}
                                  {pos.unrealizedPnlPct.toFixed(1)}%)
                                </span>
                              ) : (
                                <span className="text-[10.5px] text-[#525866]">
                                  Mint / Transfer
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => handleCashOutPosition(pos)}
                                className="px-3 py-1 bg-[#B8F83B] hover:bg-[#111318] hover:text-[#B8F83B] border border-[#111318] text-[#111318] font-semibold uppercase text-[10.5px] cursor-pointer transition-colors"
                              >
                                {pos.tranche.settled ? "Exercise" : "Cash Out"}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* RIGHT COLUMN: Pricer & Live Execution Ticket */}
              <div className="order-1 lg:order-none lg:col-start-8 lg:col-span-5 lg:row-start-1 lg:row-span-2 lg:sticky lg:top-[72px]">
                <div className="border-2 border-[#111318] bg-[#FFFFFF] shadow-[4px_4px_0px_#111318]">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-[#111318] bg-[#111318] text-[#FFFFFF]">
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#B8F83B]">
                        {matchedOnChainTranche
                          ? matchedOnChainTranche.vaultEnabled
                            ? "LIVE CANONICAL TRANCHE · INK 57073"
                            : "CUSTOM MODE B TRANCHE · INK 57073"
                          : "CUSTOM STRIKE · DEPLOYABLE ON INK 57073"}
                      </div>
                      <h2 className="font-pixel text-[17px] leading-tight mt-0.5 uppercase">
                        Trade &amp; Price Ticket
                      </h2>
                    </div>
                    {(matchedOnChainTranche || currentCustomDraft || liveQuote) && (
                      <span
                        className={`font-mono text-[11px] px-2 py-0.5 font-semibold ${
                          matchedOnChainTranche
                            ? "bg-[#9482FF] text-[#FFFFFF]"
                            : "bg-[#B8F83B] text-[#111318]"
                        }`}
                      >
                        {matchedOnChainTranche?.symbol ??
                          currentCustomDraft?.symbol ??
                          liveQuote?.slipTicker}
                      </span>
                    )}
                  </div>

                  <div className="p-4 space-y-3.5">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label
                          htmlFor="desk-underlying-select"
                          className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#525866] font-semibold"
                        >
                          Underlying xStock (Ink 57073)
                        </label>
                        {activeMarket && (
                          <span className="font-mono text-[10.5px] text-[#7C69FF] font-semibold">
                            {activeMarket.onChainSymbol ?? activeMarket.symbol}{" "}
                            · V3 Oracle
                          </span>
                        )}
                      </div>
                      <select
                        id="desk-underlying-select"
                        value={activeMarket?.symbol ?? ""}
                        disabled={markets.length === 0}
                        onChange={(e) => handleSelectUnderlying(e.target.value)}
                        className="w-full h-10 px-3 border border-[#111318] bg-[#F2F3F5] font-mono text-[13px] font-semibold text-[#111318] focus:outline-none focus:bg-[#FFFFFF]"
                      >
                        {markets.length === 0 ? (
                          <option value="">Live Ink 57073 feed unavailable</option>
                        ) : (
                          markets.map((m) => (
                            <option key={m.symbol} value={m.symbol}>
                              {m.symbol} ({m.onChainSymbol ?? m.symbol}) — $
                              {m.priceUsd.toFixed(2)} (V3 Oracle)
                            </option>
                          ))
                        )}
                      </select>
                    </div>

                    <div
                      className="grid grid-cols-2 border border-[#111318] bg-[#F2F3F5]"
                      role="group"
                      aria-label="Option side"
                    >
                      <button
                        type="button"
                        onClick={() => handleSideToggle("call")}
                        className={`py-2 font-mono text-[12px] font-semibold uppercase transition-colors cursor-pointer ${
                          side === "call"
                            ? "bg-[#0E9F6E] text-[#FFFFFF]"
                            : "text-[#525866] hover:text-[#111318]"
                        }`}
                      >
                        Call (Upside)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSideToggle("put")}
                        className={`py-2 font-mono text-[12px] font-semibold uppercase border-l border-[#111318] transition-colors cursor-pointer ${
                          side === "put"
                            ? "bg-[#D93838] text-[#FFFFFF]"
                            : "text-[#525866] hover:text-[#111318]"
                        }`}
                      >
                        Put (Downside)
                      </button>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label
                          htmlFor="desk-strike-input"
                          className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#525866] font-semibold"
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
                              className="px-2 py-0.5 border border-[#111318] bg-[#F2F3F5] hover:bg-[#B8F83B] font-mono text-[10px] font-semibold text-[#111318] cursor-pointer disabled:opacity-40"
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[13px] text-[#525866]">
                          $
                        </span>
                        <input
                          id="desk-strike-input"
                          type="number"
                          step="0.5"
                          min="0.5"
                          value={strikeInput}
                          onChange={(e) => {
                            setActiveTrancheId(null);
                            setStrikeInput(e.target.value);
                          }}
                          className="w-full h-10 pl-7 pr-3 border border-[#111318] bg-[#F2F3F5] focus:bg-[#FFFFFF] font-mono text-[13.5px] font-semibold text-[#111318] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#525866] font-semibold">
                          Expiry Horizon
                        </span>
                        <span className="font-mono text-[10.5px] font-semibold text-[#111318]">
                          {formatExpiryShort(effectiveExpiryTimestamp)}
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
                                setPinnedExpiryTimestamp(null);
                                setExpiryDays(days);
                              }}
                              className={`py-1.5 px-1 border border-[#111318] text-center transition-colors cursor-pointer ${
                                active
                                  ? "bg-[#9482FF] text-[#FFFFFF]"
                                  : "bg-[#F2F3F5] hover:bg-[#FFFFFF] text-[#111318]"
                              }`}
                            >
                              <div className="font-mono text-[11.5px] font-semibold leading-tight">
                                {days}D
                              </div>
                              <div
                                className={`font-mono text-[9px] leading-tight mt-0.5 ${
                                  active ? "text-[#FFFFFF]/90" : "text-[#525866]"
                                }`}
                              >
                                {shortDate}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="desk-iv-slider"
                          className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#525866] font-semibold"
                        >
                          Implied Volatility (IV)
                        </label>
                        <span className="font-mono text-[12px] font-semibold text-[#111318]">
                          {ivPct}%
                        </span>
                      </div>
                      <input
                        id="desk-iv-slider"
                        type="range"
                        min={20}
                        max={150}
                        step={1}
                        value={ivPct}
                        onChange={(e) => {
                          setIvPct(Number(e.target.value));
                        }}
                        className="slips-range"
                      />
                      <div className="flex justify-between font-mono text-[9.5px] text-[#525866] mt-1">
                        <span>20%</span>
                        <span>85%</span>
                        <span>150%</span>
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label
                          htmlFor="desk-shares-input"
                          className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#525866] font-semibold"
                        >
                          Shares (0.1 – 100)
                        </label>
                        <span className="font-mono text-[11px] font-semibold text-[#7C69FF]">
                          {parsedShares.toFixed(1)} →{" "}
                          {Math.round(
                            parsedShares * SLIPS_PER_SHARE
                          ).toLocaleString("en-US")}{" "}
                          slips
                        </span>
                      </div>
                      <input
                        id="desk-shares-input"
                        type="number"
                        step="0.1"
                        min="0.1"
                        max="100"
                        value={sharesInput}
                        onChange={(e) => setSharesInput(e.target.value)}
                        className="w-full h-10 px-3 border border-[#111318] bg-[#F2F3F5] focus:bg-[#FFFFFF] font-mono text-[13.5px] font-semibold text-[#111318] focus:outline-none"
                      />
                    </div>

                    {liveQuote ? (
                      <div className="border border-[#111318] bg-[#F2F3F5] p-3 space-y-2">
                        <div className="flex items-center justify-between border-b border-[#111318] pb-2">
                          <span className="font-mono text-[10.5px] uppercase text-[#525866]">
                            {matchedOnChainTranche
                              ? "On-Chain Mark / Slip"
                              : "Fair Price / Slip"}
                          </span>
                          <span className="font-mono text-[16px] font-semibold text-[#0E9F6E]">
                            <Odometer
                              value={formatSlipPrice(
                                matchedOnChainTranche?.markPricePerSlipUsd ??
                                  liveQuote.pricePerSlip
                              )}
                            />
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-y-1.5 gap-x-3 font-mono text-[11.5px]">
                          <div className="text-[#525866]">Total Option Value</div>
                          <div className="text-right font-semibold text-[#111318]">
                            ${liveQuote.totalOptionValue.toFixed(2)}
                          </div>

                          <div className="text-[#525866]">Max Payout / Share</div>
                          <div className="text-right font-semibold text-[#111318]">
                            $
                            {(
                              matchedOnChainTranche?.maxPayoutPerShareUsd ??
                              Math.round(activeMarket!.priceUsd * 0.35)
                            ).toFixed(2)}{" "}
                            USDT0
                          </div>

                          <div className="text-[#525866]">Breakeven</div>
                          <div className="text-right font-semibold text-[#111318]">
                            ${liveQuote.breakeven.toFixed(2)}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="border border-[#111318] bg-[#F2F3F5] p-3 font-mono text-[11.5px] text-[#525866]">
                        Awaiting live Ink (57073) underlying spot quote…
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={!activeMarket || !liveQuote}
                      onClick={handleOpenFromTicket}
                      className="w-full py-3 px-4 bg-[#B8F83B] hover:bg-[#CCFF66] disabled:opacity-50 border border-[#111318] text-[#111318] font-mono font-semibold uppercase tracking-[0.08em] text-[12.5px] transition-colors cursor-pointer"
                    >
                      {matchedOnChainTranche
                        ? matchedOnChainTranche.vaultEnabled
                          ? `Buy / Trade ${matchedOnChainTranche.symbol} on Ink`
                          : `Mint / Exit ${matchedOnChainTranche.symbol} (Mode B)`
                        : `Deploy ${currentCustomDraft?.symbol ?? liveQuote?.slipTicker ?? "Custom Strike"} on Ink`}
                    </button>

                    {!matchedOnChainTranche && currentCustomDraft && (
                      <div className="border border-[#7C69FF] bg-[#F5F3FF] px-3 py-1.5 font-mono text-[10.5px] text-[#7C69FF] flex items-center justify-between gap-2">
                        <span className="font-semibold">
                          Permissionless Mode B · Earn 25% USDT0 fees
                        </span>
                        <span className="text-[#111318] font-semibold">
                          {currentCustomDraft.expiryLabel}
                        </span>
                      </div>
                    )}

                    {/* Staker Fee Discount Strip (1M / 5M / 10M) */}
                    <div className="border border-[#111318] bg-[#F2F3F5] px-3 py-2 font-mono text-[10.5px] flex items-center justify-between gap-2">
                      <span className="text-[#525866]">
                        Staker Fees:{" "}
                        <strong className="text-[#111318]">
                          1M (15%) · 5M (30%) · 10M (50%)
                        </strong>
                      </span>
                      <Link
                        href="/stake"
                        className="text-[#7C69FF] hover:text-[#111318] font-semibold underline shrink-0"
                      >
                        /stake
                      </Link>
                    </div>
                  </div>
                </div>

                {/* How Slips Trade Callout */}
                <div className="mt-4 border border-[#111318] bg-[#FFFFFF] p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.1em] text-[#7C69FF] font-semibold">
                    <span>HOW SLIPS TRADE · DIRECT VAULT VS. UNISWAP</span>
                    <Link
                      href="/docs#tradability"
                      className="underline text-[#111318]"
                    >
                      Full Guide →
                    </Link>
                  </div>
                  <p className="text-[12px] text-[#525866] leading-relaxed">
                    Primary execution runs directly on{" "}
                    <strong className="text-[#111318]">
                      Slips Market (SlipsVault)
                    </strong>{" "}
                    at live keeper-refreshed Black-Scholes quotes (
                    {Math.round(
                      (vaultSnapshot?.maxTrancheUtilizationBps ?? 3500) / 100
                    )}
                    % per-tranche cap · $
                    {Math.round(vaultSnapshot?.maxSingleBuyUsdt0 ?? 50)} max
                    order ·{" "}
                    {((vaultSnapshot?.cashOutSpreadBps ?? 400) / 100).toFixed(0)}
                    % exit spread ·{" "}
                    {Math.round(
                      (vaultSnapshot?.cashOutCooldownSec ?? 900) / 60
                    )}
                    m cooldown). Slips are standard ERC-20s — transfer freely,
                    hold to expiry, or list{" "}
                    <strong className="text-[#111318]">
                      single-sided slip asks
                    </strong>{" "}
                    on Uniswap V3 or external DEXs (no USDT0 LP at risk) while{" "}
                    <code className="font-mono text-[11px] text-[#111318]">
                      SlipsVault
                    </code>{" "}
                    acts as the cash-out and expiry floor.
                  </p>
                </div>
              </div>

              {/* LEFT TOP: Live Tranche Board */}
              <div className="order-3 lg:order-none lg:col-start-1 lg:col-span-7 lg:row-start-1">
                <div className="border border-[#111318] bg-[#FFFFFF]">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[#111318] bg-[#F2F3F5]">
                    <div>
                      <h2 className="font-pixel text-[13px] uppercase text-[#111318]">
                        Live Ink (57073) Tranche Board
                      </h2>
                      <p className="font-mono text-[10.5px] text-[#525866]">
                        Deployed OptionSlipERC20 tranches lead · Click any row
                        to trade or price
                      </p>
                    </div>
                    <div
                      className="inline-flex border border-[#111318] bg-[#FFFFFF]"
                      role="group"
                      aria-label="Filter tranches"
                    >
                      {(["all", "call", "put"] as const).map((tab, i) => (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => setTrancheFilter(tab)}
                          className={`px-2.5 py-1 font-mono text-[10.5px] uppercase font-semibold transition-colors cursor-pointer ${
                            i > 0 ? "border-l border-[#111318]" : ""
                          } ${
                            trancheFilter === tab
                              ? "bg-[#111318] text-[#B8F83B]"
                              : "text-[#525866] hover:text-[#111318]"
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
                          <tr className="border-b border-[#111318] font-mono text-[10px] uppercase tracking-[0.08em] text-[#525866] bg-[#FFFFFF]">
                            <th className="py-2 pl-4 pr-2 font-semibold">
                              Slip Ticker
                            </th>
                            <th className="hidden sm:table-cell py-2 px-2 font-semibold text-right">
                              Spot
                            </th>
                            <th className="py-2 px-2 font-semibold text-right">
                              Strike
                            </th>
                            <th className="hidden sm:table-cell py-2 px-2 font-semibold text-right">
                              Expiry
                            </th>
                            <th className="py-2 px-2 font-semibold text-right">
                              Slip Price
                            </th>
                            <th className="py-2 px-2 font-semibold text-right">
                              Δ
                            </th>
                            <th className="py-2 pl-2 pr-4 font-semibold text-right">
                              Action
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#D6D9E0] font-mono text-[12px]">
                          {filteredTranches.map((tranche) => {
                            const isSelected = activeTrancheId === tranche.id;
                            return (
                              <tr
                                key={tranche.id}
                                onClick={() => handleLoadTranche(tranche)}
                                className={`cursor-pointer transition-colors ${
                                  isSelected
                                    ? "bg-[#B8F83B]/25"
                                    : "hover:bg-[#F2F3F5]"
                                }`}
                              >
                                <td className="py-2.5 pl-4 pr-2 whitespace-nowrap">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className={`w-2 h-2 shrink-0 ${
                                        tranche.side === "call"
                                          ? "bg-[#0E9F6E]"
                                          : "bg-[#D93838]"
                                      }`}
                                    />
                                    <span className="font-semibold text-[#111318]">
                                      {tranche.slipTicker}
                                    </span>
                                    {tranche.isLiveOnChain &&
                                      tranche.vaultEnabled !== false && (
                                        <span className="px-1.5 py-0.5 bg-[#B8F83B] border border-[#111318] text-[9px] font-semibold text-[#111318]">
                                          LIVE
                                        </span>
                                      )}
                                    {tranche.isLiveOnChain &&
                                      tranche.vaultEnabled === false && (
                                        <span className="px-1.5 py-0.5 bg-[#9482FF] border border-[#111318] text-[9px] font-semibold text-[#FFFFFF]">
                                          CUSTOM · MODE B
                                        </span>
                                      )}
                                  </div>
                                </td>
                                <td className="hidden sm:table-cell py-2.5 px-2 text-right text-[#525866] whitespace-nowrap">
                                  ${tranche.spotUsd.toFixed(2)}
                                </td>
                                <td className="py-2.5 px-2 text-right text-[#111318] whitespace-nowrap">
                                  ${tranche.strike.toFixed(0)}
                                </td>
                                <td className="hidden sm:table-cell py-2.5 px-2 text-right text-[#525866] whitespace-nowrap">
                                  {tranche.expiryLabel}
                                </td>
                                <td className="py-2.5 px-2 text-right font-semibold text-[#111318] whitespace-nowrap">
                                  {formatSlipPrice(tranche.pricePerSlip)}
                                </td>
                                <td
                                  className={`py-2.5 px-2 text-right font-semibold whitespace-nowrap ${
                                    tranche.delta >= 0
                                      ? "text-[#0E9F6E]"
                                      : "text-[#D93838]"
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
                                      handleOpenFromBoardRow(tranche);
                                    }}
                                    className={`px-2 py-0.5 border border-[#111318] text-[10.5px] font-semibold cursor-pointer ${
                                      tranche.isLiveOnChain &&
                                      tranche.vaultEnabled !== false
                                        ? "bg-[#B8F83B] hover:bg-[#CCFF66] text-[#111318]"
                                        : tranche.isLiveOnChain
                                          ? "bg-[#9482FF] hover:bg-[#7C69FF] text-[#FFFFFF]"
                                          : "bg-[#FFFFFF] hover:bg-[#B8F83B] text-[#111318]"
                                    }`}
                                  >
                                    {tranche.isLiveOnChain
                                      ? tranche.vaultEnabled === false
                                        ? "Mint"
                                        : "Trade"
                                      : "Deploy"}
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="p-6 text-center font-mono text-[12px] text-[#525866]">
                      Loading live Ink Mainnet (57073) tranches…
                    </div>
                  )}
                </div>
              </div>

              {/* LEFT BOTTOM: Payoff Curve & Greeks Strip */}
              <div className="order-2 lg:order-none lg:col-start-1 lg:col-span-7 lg:row-start-2">
                {liveQuote ? (
                  <PayoffChart quote={liveQuote} />
                ) : (
                  <div className="border border-[#111318] bg-[#FFFFFF] p-8 text-center font-mono text-[12px] text-[#525866]">
                    Payoff curve requires a live Ink (57073) spot quote.
                  </div>
                )}
              </div>
            </div>

            {/* Live Underlying Switcher Grid */}
            {markets.length > 0 && (
              <div className="mt-8">
                <div className="flex items-center justify-between border-b border-[#111318] pb-2 mb-4 rule-endcap">
                  <h2 className="font-pixel text-[16px] uppercase text-[#111318]">
                    Live Ink xStock Underlyings ({markets.length})
                  </h2>
                  <span className="font-mono text-[11px] text-[#525866]">
                    Click tile to load pricer
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {markets.map((m) => {
                    const isActive = activeMarket?.symbol === m.symbol;
                    const chg = m.priceChange24h;
                    return (
                      <div
                        key={m.symbol}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleSelectUnderlying(m.symbol, side, true)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            handleSelectUnderlying(m.symbol, side, true);
                          }
                        }}
                        className={`border p-3 transition-all cursor-pointer ${
                          isActive
                            ? "border-2 border-[#111318] bg-[#B8F83B]/20 shadow-[3px_3px_0px_#111318]"
                            : "border-[#111318] bg-[#FFFFFF] hover:bg-[#F7F8FA]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="font-pixel text-[15px] text-[#111318]">
                              {m.symbol}
                            </span>
                            {m.onChainSymbol && (
                              <span className="font-mono text-[10px] px-1.5 py-0.5 bg-[#F2F3F5] border border-[#111318] text-[#7C69FF] font-semibold">
                                {m.onChainSymbol}
                              </span>
                            )}
                          </div>
                          {chg !== null && (
                            <span
                              className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 border border-[#111318] ${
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
                        <div className="font-mono text-[18px] font-semibold text-[#111318] mt-1.5">
                          ${m.priceUsd.toFixed(2)}
                        </div>
                        <div className="mt-2 pt-2 border-t border-[#D6D9E0] flex items-center justify-between font-mono text-[10px] text-[#525866]">
                          <span>{formatCompactUsd(m.liquidityUsd)}</span>
                          <a
                            href={m.blockscoutTokenUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-0.5 text-[#7C69FF] font-semibold hover:underline"
                          >
                            Blockscout
                            <ArrowUpRight className="w-3 h-3" strokeWidth={1.75} />
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Bottom Telemetry Bar */}
      <footer className="bg-[#111318] text-[#FFFFFF] border-t border-[#111318] mt-8">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 font-mono text-[11px]">
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/" className="font-pixel text-[16px]">
              <span className="text-[#9482FF]">SLIPS</span> MARKET.
            </Link>
            <span className="text-[#B8F83B]">
              INK 57073
              {chainStatus
                ? ` · #${chainStatus.blockNumber.toLocaleString("en-US")} · ${
                    chainStatus.gasPriceGwei
                  } gwei`
                : " · RPC unavailable"}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={SLIPS_GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1 border border-[#FFFFFF]/35 hover:border-[#B8F83B]"
            >
              GitHub
            </a>
            {SLIPS_X_URL && (
              <a
                href={SLIPS_X_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1 border border-[#FFFFFF]/35 hover:border-[#B8F83B]"
              >
                X
              </a>
            )}
            <Link
              href="/stake"
              className="px-2.5 py-1 border border-[#FFFFFF]/35 hover:border-[#B8F83B]"
            >
              /stake
            </Link>
            <Link
              href="/docs"
              className="px-2.5 py-1 border border-[#FFFFFF]/35 hover:border-[#B8F83B]"
            >
              /docs
            </Link>
            <a
              href="/api/proof.json"
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1 border border-[#FFFFFF]/35 hover:border-[#B8F83B]"
            >
              /api/proof.json
            </a>
            <a
              href="/api/mcp"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#B8F83B] text-[#111318] font-semibold"
            >
              <Terminal className="w-3 h-3" strokeWidth={1.75} />
              /api/mcp
            </a>
            <button
              type="button"
              onClick={() =>
                handleCopyText(
                  "mcp",
                  `curl -s -X POST ${window.location.origin}/api/mcp -H "content-type: application/json" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 border border-[#FFFFFF]/35 cursor-pointer"
            >
              {copiedKey === "mcp" ? (
                <Check className="w-3 h-3 text-[#B8F83B]" strokeWidth={2} />
              ) : (
                <Copy className="w-3 h-3" strokeWidth={1.5} />
              )}
              Copy MCP curl
            </button>
          </div>
        </div>
      </footer>

      <SlipsTradeDrawer
        open={drawerOpen}
        onClose={handleCloseDrawer}
        params={drawerParams}
        activeOnChainTranche={drawerActiveTranche}
        customDraft={drawerCustomDraft}
        onChainTranches={onChainTranches}
        vaultSnapshot={vaultSnapshot}
        walletAddress={walletAddress}
        onConnectWallet={handleConnectWallet}
        initialTab={drawerInitialTab}
        openPosition={activeOpenPosition}
        onTxConfirmed={handleDrawerTxConfirmed}
      />
    </div>
  );
}
