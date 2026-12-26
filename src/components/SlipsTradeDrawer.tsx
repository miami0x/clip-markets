"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatUnits, parseUnits } from "viem";
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  Info,
  PlusCircle,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { SLIPS_CONTRACTS } from "@/lib/contracts/abis";
import {
  formatExpiryShort,
  resolveExpiryTimestamp,
} from "@/lib/pricing/blackScholes";
import {
  buildCustomTrancheDraft,
  findMatchingOnChainTranche,
} from "@/lib/protocol/customDraft";
import type {
  CustomTrancheDraft,
  OnChainTranche,
  OptionSide,
  VaultProtocolSnapshot,
} from "@/lib/protocol/types";
import {
  approveAndBuySlips,
  approveAndDepositVaultLiquidity,
  approveAndMintSlips,
  cashOutSlips,
  createOnChainTranche,
  exerciseSlips,
  fetchMaxBuyableUsdt0,
  fetchTrancheWalletSnapshot,
  fetchUserLastBuyTimestamp,
  fetchUserOpenPositions,
  fetchUserProtocolState,
  formatWalletError,
  INK_EXPLORER_PUBLIC,
  quoteOnChainBuy,
  quoteOnChainCashOut,
  reclaimWriterCollateral,
  truncateAddress,
  watchSlipAsset,
  type TrancheWalletSnapshot,
  type UserOpenPosition,
  type UserProtocolState,
} from "@/lib/wallet/inkWallet";

export type TradeTab = "buy" | "write" | "manage" | "create";

interface SlipsTradeDrawerProps {
  open: boolean;
  onClose: () => void;
  params: {
    symbol: string;
    spotUsd: number;
    side: OptionSide;
    strike: number;
    expiryDays: number;
    expiryTimestamp?: number;
    ivPct: number;
    shares: number;
  };
  activeOnChainTranche?: OnChainTranche | null;
  customDraft?: CustomTrancheDraft | null;
  onChainTranches?: OnChainTranche[];
  vaultSnapshot?: VaultProtocolSnapshot | null;
  walletAddress: `0x${string}` | null;
  onConnectWallet: () => Promise<`0x${string}` | null>;
  onTxConfirmed?: (forceFresh?: boolean) => void;
  initialTab?: TradeTab;
  openPosition?: UserOpenPosition | null;
}

const QUICK_USD_CHIPS = [5, 10, 25, 50, 100] as const;
const CREATE_EXPIRY_OPTIONS = [7, 14, 30, 60, 90] as const;
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as const;
const SLIPS_PER_SHARE_WEI = BigInt("1000000000000000000000");

function formatCooldownRemaining(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

function formatExpiryCountdown(secondsRemaining: number): string {
  if (secondsRemaining <= 0) return "Expired · Awaiting Settlement";
  const days = Math.floor(secondsRemaining / 86_400);
  const hours = Math.floor((secondsRemaining % 86_400) / 3_600);
  const mins = Math.floor((secondsRemaining % 3_600) / 60);
  const secs = secondsRemaining % 60;
  if (days > 0) {
    return `${days}d ${hours}h ${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
  }
  return `${hours}h ${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
}

function formatExpiryDateTimeUtc(expirySec: number): string {
  if (!Number.isFinite(expirySec) || expirySec <= 0) return "—";
  const d = new Date(expirySec * 1000);
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const mon = months[d.getUTCMonth()];
  const day = String(d.getUTCDate()).padStart(2, "0");
  const yr = d.getUTCFullYear();
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${mon} ${day}, ${yr} · ${hh}:${mm} UTC`;
}

function roundStrikeClean(val: number): number {
  if (val >= 200) return Math.round(val / 5) * 5;
  if (val >= 50) return Math.round(val);
  return Number((Math.round(val * 2) / 2).toFixed(2));
}

export function SlipsTradeDrawer({
  open,
  onClose,
  params,
  activeOnChainTranche = null,
  customDraft = null,
  onChainTranches = [],
  vaultSnapshot = null,
  walletAddress,
  onConnectWallet,
  onTxConfirmed,
  initialTab,
  openPosition = null,
}: SlipsTradeDrawerProps) {
  // Never fall back to a canonical tranche when opened with a custom draft
  const liveTranche: OnChainTranche | null = customDraft
    ? null
    : activeOnChainTranche;
  const liveTrancheId = liveTranche?.trancheId ?? null;
  const liveSlipToken = liveTranche?.slipToken ?? null;

  // Stable primitive identity key — immune to object reference churn from background polls
  const drawerSessionKey = !open
    ? "closed"
    : customDraft
      ? `draft:${customDraft.underlyingSymbol}:${customDraft.isCall ? "C" : "P"}:${customDraft.strikePriceUsd}:${customDraft.expiryTimestamp}`
      : liveTrancheId
        ? `tranche:${liveTrancheId}`
        : `custom:${params.symbol}:${params.side}:${params.strike}:${params.expiryTimestamp ?? params.expiryDays}`;

  const [tab, setTab] = useState<TradeTab>(initialTab ?? "buy");
  const [fetchedDrawerPosition, setFetchedDrawerPosition] =
    useState<UserOpenPosition | null>(null);
  const [orderUsdInput, setOrderUsdInput] = useState<string>("10");
  const [writeSharesInput, setWriteSharesInput] = useState<string>("0.1");
  const [cashOutInput, setCashOutInput] = useState<string>("");
  const [lpDepositInput, setLpDepositInput] = useState<string>("25");

  // Inline custom Create tab controls (initialized once per drawerSessionKey)
  const [createSide, setCreateSide] = useState<OptionSide>(
    customDraft?.side ?? liveTranche?.side ?? params.side
  );
  const [createStrikeInput, setCreateStrikeInput] = useState<string>(
    String(
      customDraft?.strikePriceUsd ?? liveTranche?.strikeUsd ?? params.strike
    )
  );
  const [createExpiryDays, setCreateExpiryDays] = useState<number>(
    customDraft?.expiryDays ?? liveTranche?.expiryDays ?? params.expiryDays
  );
  const [createPinnedExpiryTs, setCreatePinnedExpiryTs] = useState<
    number | null
  >(
    customDraft?.expiryTimestamp ??
      liveTranche?.expiryTimestamp ??
      params.expiryTimestamp ??
      null
  );

  const [userState, setUserState] = useState<UserProtocolState | null>(null);

  // Cache last good on-chain maxBuyable & tranche wallet snapshot so transient RPC blips never reset UI
  const [liveMaxBuyableByTranche, setLiveMaxBuyableByTranche] = useState<
    Record<string, number>
  >({});
  const [trancheSnapshotByKey, setTrancheSnapshotByKey] = useState<
    Record<string, TrancheWalletSnapshot>
  >({});
  const [lastBuyTimestampSec, setLastBuyTimestampSec] = useState<number>(0);
  const [nowSec, setNowSec] = useState<number>(() =>
    Math.floor(Date.now() / 1000)
  );

  const [onChainBuyQuote, setOnChainBuyQuote] = useState<{
    slipsOut: bigint;
    feeUsdt0: bigint;
    netUsdt0: bigint;
    reserveNeeded: bigint;
    discountPct: number;
  } | null>(null);

  const [onChainCashOutQuote, setOnChainCashOutQuote] = useState<{
    usdt0Out: bigint;
    spreadUsdt0: bigint;
    feeUsdt0: bigint;
    discountPct: number;
  } | null>(null);

  const [txPending, setTxPending] = useState(false);
  const [txStep, setTxStep] = useState<string | null>(null);
  const [txError, setTxError] = useState<string | null>(null);
  const [txSuccess, setTxSuccess] = useState<{
    label: string;
    txHash: `0x${string}`;
    approvalTxHash?: `0x${string}`;
  } | null>(null);

  const [copiedCalldata, setCopiedCalldata] = useState(false);
  const [watchStatus, setWatchStatus] = useState<string | null>(null);

  // Keep latest values in refs for stable session-keyed initialization
  const onCloseRef = useRef(onClose);
  const initSnapshotRef = useRef({
    customDraft,
    liveTranche,
    params,
    initialTab,
  });
  const initializedOrderKeyRef = useRef<string | null>(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    initSnapshotRef.current = {
      customDraft,
      liveTranche,
      params,
      initialTab,
    };
  });

  // Escape key listener — decoupled from quote/data effects
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // ONE-TIME session initialization keyed strictly on stable primitive `drawerSessionKey`.
  // Background `/api/markets` polls update live numbers in-place without resetting `tab`,
  // flashing a loading screen, or wiping user inputs/tx receipts.
  useEffect(() => {
    if (!open || drawerSessionKey === "closed") return;
    const snap = initSnapshotRef.current;

    const targetTab: TradeTab = snap.initialTab
      ? snap.initialTab
      : snap.customDraft
        ? "create"
        : snap.liveTranche
          ? snap.liveTranche.vaultEnabled
            ? "buy"
            : "write"
          : "create";

    setTab(targetTab);
    setTxError(null);
    setTxSuccess(null);
    setWatchStatus(null);
    initializedOrderKeyRef.current = null;

    // Seed inline Create controls from the exact opened draft / tranche / params
    setCreateSide(
      snap.customDraft?.side ?? snap.liveTranche?.side ?? snap.params.side
    );
    setCreateStrikeInput(
      String(
        snap.customDraft?.strikePriceUsd ??
          snap.liveTranche?.strikeUsd ??
          snap.params.strike
      )
    );
    setCreateExpiryDays(
      snap.customDraft?.expiryDays ??
        snap.liveTranche?.expiryDays ??
        snap.params.expiryDays
    );
    setCreatePinnedExpiryTs(
      snap.customDraft?.expiryTimestamp ??
        snap.liveTranche?.expiryTimestamp ??
        snap.params.expiryTimestamp ??
        null
    );
  }, [open, drawerSessionKey, initialTab]);

  // Known deployed tranches for duplicate detection on `4. Create`
  const knownOnChainTranches = useMemo(() => {
    if (onChainTranches.length > 0) return onChainTranches;
    return liveTranche ? [liveTranche] : [];
  }, [onChainTranches, liveTranche]);

  const parsedCreateStrike = useMemo(() => {
    const n = Number(createStrikeInput);
    if (Number.isFinite(n) && n > 0) return n;
    return customDraft?.strikePriceUsd ?? liveTranche?.strikeUsd ?? params.strike;
  }, [createStrikeInput, customDraft, liveTranche, params.strike]);

  const effectiveCreateExpiryTs = useMemo(() => {
    if (createPinnedExpiryTs !== null) return createPinnedExpiryTs;
    return resolveExpiryTimestamp(createExpiryDays);
  }, [createPinnedExpiryTs, createExpiryDays]);

  const effectiveCreateDraft: CustomTrancheDraft = useMemo(() => {
    const sym =
      customDraft?.underlyingSymbol ??
      liveTranche?.underlyingSymbol ??
      params.symbol;
    const underlyingAddr =
      customDraft?.underlyingAddress ?? liveTranche?.underlying ?? null;
    const spot =
      params.spotUsd > 0
        ? params.spotUsd
        : customDraft?.spotPriceUsd ?? liveTranche?.spotUsd ?? 100;
    const iv = customDraft?.ivPct ?? liveTranche?.ivPct ?? params.ivPct;
    const sh = customDraft?.shares ?? params.shares;

    return buildCustomTrancheDraft({
      symbol: sym,
      underlyingAddress: underlyingAddr,
      spotUsd: spot,
      side: createSide,
      strikeUsd: parsedCreateStrike,
      expiryDays: createExpiryDays,
      expiryTimestamp: effectiveCreateExpiryTs,
      ivPct: iv,
      shares: sh,
    });
  }, [
    customDraft,
    liveTranche,
    params.symbol,
    params.spotUsd,
    params.ivPct,
    params.shares,
    createSide,
    parsedCreateStrike,
    createExpiryDays,
    effectiveCreateExpiryTs,
  ]);

  // Detect if the exact (underlying, side, strike, expiry) in `4. Create` is already deployed on-chain
  const duplicateOnChainTranche: OnChainTranche | null = useMemo(() => {
    return findMatchingOnChainTranche(knownOnChainTranches, {
      symbol: effectiveCreateDraft.underlyingSymbol,
      side: effectiveCreateDraft.side,
      strikeUsd: effectiveCreateDraft.strikePriceUsd,
      expiryTimestamp: effectiveCreateDraft.expiryTimestamp,
    });
  }, [
    knownOnChainTranches,
    effectiveCreateDraft.underlyingSymbol,
    effectiveCreateDraft.side,
    effectiveCreateDraft.strikePriceUsd,
    effectiveCreateDraft.expiryTimestamp,
  ]);

  const cachedLiveMaxBuyable = liveTrancheId
    ? liveMaxBuyableByTranche[liveTrancheId.toLowerCase()]
    : undefined;

  const effectiveMaxBuyableUsd =
    cachedLiveMaxBuyable !== undefined
      ? cachedLiveMaxBuyable
      : liveTranche?.maxBuyableUsdt0 ?? 0;

  const vaultBackingUsdt0 = vaultSnapshot?.vaultBackingUsdt0 ?? 0;
  const maxSingleBuyUsdt0 = vaultSnapshot?.maxSingleBuyUsdt0 ?? 50;
  const cashOutSpreadPct = (vaultSnapshot?.cashOutSpreadBps ?? 400) / 100;
  const cashOutCooldownSec = vaultSnapshot?.cashOutCooldownSec ?? 900;
  const maxTrancheUtilPct = Math.round(
    (vaultSnapshot?.maxTrancheUtilizationBps ?? 3500) / 100
  );

  const activeSnapshotKey = liveTrancheId
    ? `${liveTrancheId.toLowerCase()}:${(walletAddress ?? "anon").toLowerCase()}`
    : null;
  const liveSnapshot: TrancheWalletSnapshot | null = activeSnapshotKey
    ? trancheSnapshotByKey[activeSnapshotKey] ?? null
    : null;

  const effectiveVaultEnabled = liveSnapshot
    ? liveSnapshot.vaultEnabled
    : liveTranche
      ? liveTranche.vaultEnabled
      : false;
  const effectiveSettled = liveSnapshot
    ? liveSnapshot.settled
    : liveTranche
      ? liveTranche.settled
      : false;
  const effectiveExpirySec = liveSnapshot
    ? liveSnapshot.expiry
    : liveTranche
      ? liveTranche.expiryTimestamp
      : 0;
  const effectivePayoutPerShareE6 = liveSnapshot
    ? liveSnapshot.payoutPerShareE6
    : BigInt(Math.round((liveTranche?.payoutPerShareUsd ?? 0) * 1e6));
  const effectiveMaxPayoutPerShareE6 = liveSnapshot
    ? liveSnapshot.maxPayoutPerShareE6
    : BigInt(Math.round((liveTranche?.maxPayoutPerShareUsd ?? 0) * 1e6));
  const effectiveSettlementSpotUsd = liveSnapshot
    ? liveSnapshot.settlementSpotUsd
    : 0;
  const effectiveProtocolFeeBps = liveSnapshot?.protocolFeeBps ?? 40;
  const writerSharesRaw = liveSnapshot?.writerCollateralSharesRaw ?? BigInt(0);
  const writerSharesFormatted =
    liveSnapshot?.writerCollateralSharesFormatted ?? 0;
  const lockedWriterCollateralUsdt0 =
    liveSnapshot?.lockedWriterCollateralUsdt0 ?? 0;
  const reclaimableWriterCollateralUsdt0 =
    liveSnapshot?.reclaimableWriterCollateralUsdt0 ?? 0;

  const isVaultEnabled = effectiveVaultEnabled;
  const hasVaultCapacity =
    Boolean(liveTranche) &&
    isVaultEnabled &&
    !effectiveSettled &&
    vaultBackingUsdt0 > 0 &&
    effectiveMaxBuyableUsd > 0;

  const sliderMinUsd = hasVaultCapacity
    ? Math.min(5, Number(effectiveMaxBuyableUsd.toFixed(2)))
    : 5;
  const sliderMaxUsd = hasVaultCapacity
    ? Number(effectiveMaxBuyableUsd.toFixed(2))
    : maxSingleBuyUsdt0;

  const parsedOrderUsd = Number(orderUsdInput);
  const clampedOrderUsd =
    Number.isFinite(parsedOrderUsd) && parsedOrderUsd > 0
      ? hasVaultCapacity
        ? Math.min(Math.max(parsedOrderUsd, sliderMinUsd), sliderMaxUsd)
        : parsedOrderUsd
      : sliderMinUsd;

  const cooldownExpiresAtSec =
    lastBuyTimestampSec > 0 ? lastBuyTimestampSec + cashOutCooldownSec : 0;
  const cooldownRemainingSec =
    !effectiveSettled && cooldownExpiresAtSec > nowSec
      ? cooldownExpiresAtSec - nowSec
      : 0;
  const isCooldownActive = cooldownRemainingSec > 0;
  const expiryRemainingSec =
    effectiveExpirySec > 0 ? effectiveExpirySec - nowSec : 0;
  const needsLiveTick =
    isCooldownActive ||
    (tab === "manage" &&
      Boolean(liveTranche) &&
      !effectiveSettled &&
      !effectiveVaultEnabled);

  // Live 1-second tick for cooldown & Mode B expiry countdown while drawer is open
  useEffect(() => {
    if (!open || !needsLiveTick) return;
    const id = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, needsLiveTick]);

  // Silent stale-while-revalidate refresh of on-chain guards & writer collateral snapshot
  const refreshLiveTrancheGuards = useCallback(async () => {
    if (!liveTrancheId) {
      setLastBuyTimestampSec(0);
      return;
    }
    const snapKey = `${liveTrancheId.toLowerCase()}:${(walletAddress ?? "anon").toLowerCase()}`;
    try {
      const [maxBuy, lastTs, trancheSnap] = await Promise.all([
        fetchMaxBuyableUsdt0(liveTrancheId),
        walletAddress
          ? fetchUserLastBuyTimestamp(liveTrancheId, walletAddress)
          : Promise.resolve(0),
        fetchTrancheWalletSnapshot(liveTrancheId, walletAddress),
      ]);
      setLiveMaxBuyableByTranche((prev) => ({
        ...prev,
        [liveTrancheId.toLowerCase()]: maxBuy.formatted,
      }));
      setTrancheSnapshotByKey((prev) => ({
        ...prev,
        [snapKey]: trancheSnap,
      }));
      setLastBuyTimestampSec(lastTs);
      setNowSec(Math.floor(Date.now() / 1000));
    } catch {
      // Keep last good values silently on transient RPC timeout
    }
  }, [liveTrancheId, walletAddress]);

  const refreshUserState = useCallback(async () => {
    if (!walletAddress) {
      setUserState(null);
      return;
    }
    try {
      const tranchesList =
        liveTrancheId && liveSlipToken
          ? [{ trancheId: liveTrancheId, slipToken: liveSlipToken }]
          : [];
      const st = await fetchUserProtocolState(walletAddress, tranchesList);
      setUserState(st);
    } catch {
      // Keep previous user state silently on transient RPC timeout
    }
  }, [walletAddress, liveTrancheId, liveSlipToken]);

  // Silent background refresh of user state + live guards keyed on PRIMITIVE IDs only
  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    void (async () => {
      if (liveTrancheId) {
        const snapKey = `${liveTrancheId.toLowerCase()}:${(walletAddress ?? "anon").toLowerCase()}`;
        try {
          const [maxBuy, lastTs, trancheSnap] = await Promise.all([
            fetchMaxBuyableUsdt0(liveTrancheId),
            walletAddress
              ? fetchUserLastBuyTimestamp(liveTrancheId, walletAddress)
              : Promise.resolve(0),
            fetchTrancheWalletSnapshot(liveTrancheId, walletAddress),
          ]);
          if (!cancelled) {
            setLiveMaxBuyableByTranche((prev) => ({
              ...prev,
              [liveTrancheId.toLowerCase()]: maxBuy.formatted,
            }));
            setTrancheSnapshotByKey((prev) => ({
              ...prev,
              [snapKey]: trancheSnap,
            }));
            setLastBuyTimestampSec(lastTs);
            setNowSec(Math.floor(Date.now() / 1000));
            // Only auto-clamp default orderUsdInput once per opened drawer session
            if (
              maxBuy.formatted > 0 &&
              initializedOrderKeyRef.current !== drawerSessionKey
            ) {
              initializedOrderKeyRef.current = drawerSessionKey;
              setOrderUsdInput((prev) => {
                const num = Number(prev);
                const minAllowed = Math.min(
                  5,
                  Number(maxBuy.formatted.toFixed(2))
                );
                if (!Number.isFinite(num) || num <= 0) {
                  return String(
                    Math.min(10, Number(maxBuy.formatted.toFixed(2)))
                  );
                }
                if (num > maxBuy.formatted) {
                  return String(Number(maxBuy.formatted.toFixed(2)));
                }
                if (num < minAllowed) {
                  return String(minAllowed);
                }
                return prev;
              });
            }
          }
        } catch {
          // Preserve last good value on transient RPC failure
        }
      }

      if (walletAddress) {
        try {
          const tranchesList =
            liveTrancheId && liveSlipToken
              ? [{ trancheId: liveTrancheId, slipToken: liveSlipToken }]
              : [];
          const st = await fetchUserProtocolState(walletAddress, tranchesList);
          if (!cancelled) setUserState(st);
        } catch {
          // Keep previous user state on transient RPC timeout
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, drawerSessionKey, walletAddress, liveTrancheId, liveSlipToken]);

  // Fetch single-tranche live PnL position silently when not supplied via openPosition prop
  const hasMatchingOpenPositionProp = Boolean(
    openPosition &&
      liveTrancheId &&
      openPosition.tranche.trancheId.toLowerCase() ===
        liveTrancheId.toLowerCase()
  );
  const spreadBpsForPosition = vaultSnapshot?.cashOutSpreadBps ?? 400;

  useEffect(() => {
    if (
      !open ||
      !walletAddress ||
      !liveTrancheId ||
      hasMatchingOpenPositionProp
    ) {
      return;
    }
    const targetTranche = initSnapshotRef.current.liveTranche;
    if (!targetTranche) return;
    let cancelled = false;
    void fetchUserOpenPositions(walletAddress, [targetTranche], {
      cashOutSpreadBps: spreadBpsForPosition,
      spotBySymbol:
        params.spotUsd > 0 ? { [params.symbol]: params.spotUsd } : undefined,
    })
      .then((list) => {
        if (!cancelled) {
          setFetchedDrawerPosition(list[0] ?? null);
        }
      })
      .catch(() => {
        // Keep previous position silently on transient RPC issue
      });
    return () => {
      cancelled = true;
    };
  }, [
    open,
    walletAddress,
    liveTrancheId,
    hasMatchingOpenPositionProp,
    spreadBpsForPosition,
    params.symbol,
    params.spotUsd,
  ]);

  const drawerPosition: UserOpenPosition | null = hasMatchingOpenPositionProp
    ? openPosition
    : fetchedDrawerPosition &&
        liveTrancheId &&
        fetchedDrawerPosition.tranche.trancheId.toLowerCase() ===
          liveTrancheId.toLowerCase()
      ? fetchedDrawerPosition
      : null;

  // Live on-chain buy quote from SlipsVault.quoteBuySlips (direct USDT0 execution on Ink)
  useEffect(() => {
    if (!open || !liveTrancheId || !hasVaultCapacity) return;
    if (!Number.isFinite(clampedOrderUsd) || clampedOrderUsd <= 0) return;

    let cancelled = false;
    const run = async () => {
      try {
        const usdt06 = parseUnits(clampedOrderUsd.toFixed(6), 6);
        const q = await quoteOnChainBuy(
          liveTrancheId,
          usdt06,
          walletAddress ?? ZERO_ADDRESS
        );
        if (!cancelled) setOnChainBuyQuote(q);
      } catch {
        // Keep previous quote silently on transient RPC blip
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [open, liveTrancheId, hasVaultCapacity, clampedOrderUsd, walletAddress]);

  // Live on-chain cash-out quote from SlipsVault.quoteCashOut (Mode A unsettled only)
  useEffect(() => {
    if (
      !open ||
      !liveTrancheId ||
      tab !== "manage" ||
      !effectiveVaultEnabled ||
      effectiveSettled
    ) {
      return;
    }
    const parsedNum = Number(cashOutInput);
    if (!Number.isFinite(parsedNum) || parsedNum <= 0) return;

    let cancelled = false;
    const run = async () => {
      try {
        const slips18 = parseUnits(parsedNum.toFixed(6), 18);
        const q = await quoteOnChainCashOut(
          liveTrancheId,
          slips18,
          walletAddress ?? ZERO_ADDRESS
        );
        if (!cancelled) setOnChainCashOutQuote(q);
      } catch {
        // Keep previous cash-out quote silently
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [
    open,
    liveTrancheId,
    tab,
    effectiveVaultEnabled,
    effectiveSettled,
    cashOutInput,
    walletAddress,
  ]);

  if (!open) return null;

  const userSlipBal = liveTrancheId
    ? userState?.slipBalances[liveTrancheId.toLowerCase()] ?? {
        raw: BigInt(0),
        formatted: 0,
      }
    : { raw: BigInt(0), formatted: 0 };

  const ensureConnected = async (): Promise<`0x${string}` | null> => {
    if (walletAddress) return walletAddress;
    return onConnectWallet();
  };

  const handleCopyCalldata = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCalldata(true);
      setTimeout(() => setCopiedCalldata(false), 1800);
    } catch {
      // Copy unavailable
    }
  };

  const handleWatchToken = async () => {
    if (!liveTranche) return;
    setWatchStatus(null);
    try {
      const added = await watchSlipAsset(
        liveTranche.slipToken,
        liveTranche.symbol
      );
      setWatchStatus(
        added
          ? `Added ${liveTranche.symbol} to wallet.`
          : "Wallet dismissed token import."
      );
    } catch (err) {
      setWatchStatus(formatWalletError(err));
    }
  };

  const handleBuySlips = async () => {
    if (!liveTranche || !hasVaultCapacity) return;
    setTxPending(true);
    setTxError(null);
    setTxSuccess(null);
    try {
      const acct = await ensureConnected();
      if (!acct) {
        setTxPending(false);
        return;
      }

      if (
        !Number.isFinite(parsedOrderUsd) ||
        parsedOrderUsd <= 0 ||
        parsedOrderUsd > effectiveMaxBuyableUsd + 0.0001
      ) {
        throw new Error(
          `Order size must be between $${sliderMinUsd.toFixed(2)} and $${effectiveMaxBuyableUsd.toFixed(2)}.`
        );
      }

      const usdt06 = parseUnits(clampedOrderUsd.toFixed(6), 6);
      const minSlips = onChainBuyQuote
        ? (onChainBuyQuote.slipsOut * BigInt(98)) / BigInt(100)
        : BigInt(1);
      setTxStep("Approving USDT0 (if needed) & buying slips from SlipsVault…");
      const res = await approveAndBuySlips(
        liveTranche.trancheId,
        usdt06,
        minSlips > BigInt(0) ? minSlips : BigInt(1)
      );
      setTxSuccess({
        label: `Purchased ${liveTranche.symbol} with $${clampedOrderUsd.toFixed(2)} USDT0`,
        txHash: res.txHash,
        approvalTxHash: res.approvalTxHash,
      });

      await Promise.all([refreshUserState(), refreshLiveTrancheGuards()]);
      onTxConfirmed?.(true);
    } catch (err) {
      setTxError(formatWalletError(err));
    } finally {
      setTxPending(false);
      setTxStep(null);
    }
  };

  const handleWriteMint = async () => {
    if (!liveTranche) return;
    setTxPending(true);
    setTxError(null);
    setTxSuccess(null);
    try {
      const acct = await ensureConnected();
      if (!acct) {
        setTxPending(false);
        return;
      }
      const shareNum = Number(writeSharesInput);
      if (!Number.isFinite(shareNum) || shareNum <= 0) {
        throw new Error("Enter a positive share amount to mint.");
      }
      const share18 = parseUnits(shareNum.toFixed(6), 18);
      setTxStep("Approving isolated USDT0 collateral & minting slips…");
      const res = await approveAndMintSlips(liveTranche.trancheId, share18);
      setTxSuccess({
        label: `Minted ${(shareNum * 1000).toLocaleString("en-US")} ${liveTranche.symbol} slips`,
        txHash: res.txHash,
        approvalTxHash: res.approvalTxHash,
      });
      await Promise.all([refreshUserState(), refreshLiveTrancheGuards()]);
      onTxConfirmed?.(true);
    } catch (err) {
      setTxError(formatWalletError(err));
    } finally {
      setTxPending(false);
      setTxStep(null);
    }
  };

  const handleCashOutEarly = async () => {
    if (!liveTranche || !effectiveVaultEnabled || effectiveSettled) return;
    if (isCooldownActive) return;
    setTxPending(true);
    setTxError(null);
    setTxSuccess(null);
    try {
      const acct = await ensureConnected();
      if (!acct) {
        setTxPending(false);
        return;
      }
      const slipNum = Number(cashOutInput);
      if (!Number.isFinite(slipNum) || slipNum <= 0) {
        throw new Error("Enter a positive slip quantity.");
      }
      const parsed18 = parseUnits(slipNum.toFixed(6), 18);
      const slips18 =
        userSlipBal.raw > BigInt(0) && parsed18 > userSlipBal.raw
          ? userSlipBal.raw
          : parsed18;
      const minUsdt0 = onChainCashOutQuote
        ? (onChainCashOutQuote.usdt0Out * BigInt(98)) / BigInt(100)
        : BigInt(1);
      setTxStep("Cashing out slips directly against SlipsVault…");
      const res = await cashOutSlips(
        liveTranche.trancheId,
        slips18,
        minUsdt0 > BigInt(0) ? minUsdt0 : BigInt(1)
      );
      setTxSuccess({
        label: `Cashed out ${slipNum.toLocaleString("en-US")} ${liveTranche.symbol}`,
        txHash: res.txHash,
      });
      setCashOutInput("");
      await Promise.all([refreshUserState(), refreshLiveTrancheGuards()]);
      onTxConfirmed?.(true);
    } catch (err) {
      setTxError(formatWalletError(err));
    } finally {
      setTxPending(false);
      setTxStep(null);
    }
  };

  const handleExerciseSettled = async () => {
    if (!liveTranche || !effectiveSettled) return;
    if (userSlipBal.raw <= BigInt(0) || effectivePayoutPerShareE6 <= BigInt(0)) {
      return;
    }
    setTxPending(true);
    setTxError(null);
    setTxSuccess(null);
    try {
      const acct = await ensureConnected();
      if (!acct) {
        setTxPending(false);
        return;
      }
      const trimmed = cashOutInput.trim();
      let slips18 = userSlipBal.raw;
      if (trimmed.length > 0) {
        const slipNum = Number(trimmed);
        if (!Number.isFinite(slipNum) || slipNum <= 0) {
          throw new Error("Enter a positive slip quantity to exercise.");
        }
        const parsed18 = parseUnits(slipNum.toFixed(6), 18);
        slips18 = parsed18 > userSlipBal.raw ? userSlipBal.raw : parsed18;
      }
      if (slips18 <= BigInt(0)) {
        throw new Error("No slips available to exercise.");
      }
      setTxStep("Exercising settled slips for USDT0 payout…");
      const res = await exerciseSlips(liveTranche.trancheId, slips18);
      const exercisedFormatted = Number(formatUnits(slips18, 18));
      setTxSuccess({
        label: `Exercised ${exercisedFormatted.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${liveTranche.symbol} for USDT0`,
        txHash: res.txHash,
      });
      setCashOutInput("");
      await Promise.all([refreshUserState(), refreshLiveTrancheGuards()]);
      onTxConfirmed?.(true);
    } catch (err) {
      setTxError(formatWalletError(err));
    } finally {
      setTxPending(false);
      setTxStep(null);
    }
  };

  const handleReclaimWriterCollateral = async () => {
    if (!liveTranche || !effectiveSettled || writerSharesRaw <= BigInt(0)) {
      return;
    }
    setTxPending(true);
    setTxError(null);
    setTxSuccess(null);
    try {
      const acct = await ensureConnected();
      if (!acct) {
        setTxPending(false);
        return;
      }
      setTxStep("Reclaiming residual writer USDT0 collateral from SlipsVault…");
      const res = await reclaimWriterCollateral(liveTranche.trancheId);
      setTxSuccess({
        label: `Reclaimed $${reclaimableWriterCollateralUsdt0.toFixed(2)} USDT0 writer collateral on ${liveTranche.symbol}`,
        txHash: res.txHash,
      });
      await Promise.all([refreshUserState(), refreshLiveTrancheGuards()]);
      onTxConfirmed?.(true);
    } catch (err) {
      setTxError(formatWalletError(err));
    } finally {
      setTxPending(false);
      setTxStep(null);
    }
  };

  const handleDepositLp = async () => {
    setTxPending(true);
    setTxError(null);
    setTxSuccess(null);
    try {
      const acct = await ensureConnected();
      if (!acct) {
        setTxPending(false);
        return;
      }
      const amt = Number(lpDepositInput);
      if (!Number.isFinite(amt) || amt <= 0) {
        throw new Error("Enter a positive USDT0 deposit amount.");
      }
      const usdt06 = parseUnits(amt.toFixed(6), 6);
      setTxStep("Approving USDT0 & depositing LP liquidity into SlipsVault…");
      const res = await approveAndDepositVaultLiquidity(usdt06);
      setTxSuccess({
        label: `Deposited $${amt.toFixed(2)} USDT0 LP liquidity`,
        txHash: res.txHash,
        approvalTxHash: res.approvalTxHash,
      });
      await Promise.all([refreshUserState(), refreshLiveTrancheGuards()]);
      onTxConfirmed?.(true);
    } catch (err) {
      setTxError(formatWalletError(err));
    } finally {
      setTxPending(false);
      setTxStep(null);
    }
  };

  const handleCreateTranche = async () => {
    if (duplicateOnChainTranche) {
      setTxError(
        `${duplicateOnChainTranche.symbol} is already live on-chain. Adjust Strike or Expiry before deploying.`
      );
      return;
    }

    const d = effectiveCreateDraft;
    if (d.underlyingAddress.toLowerCase() === ZERO_ADDRESS) {
      setTxError("Unsupported underlying token address.");
      return;
    }

    const nowTs = Math.floor(Date.now() / 1000);
    const strikeE8 = BigInt(d.strikeE8);
    const expiry = BigInt(d.expiryTimestamp);
    const maxPayoutPerShareE6 = BigInt(d.maxPayoutPerShareE6);
    const initialMarkPriceE8 = BigInt(d.initialMarkPriceE8);
    const initialSpotE8 = BigInt(d.initialSpotE8);
    const maxSlipPriceE8 = (maxPayoutPerShareE6 * BigInt(100)) / BigInt(1000);

    // Pre-flight exact SlipsFactory.sol invariants
    if (expiry < BigInt(nowTs + 3_600)) {
      setTxError("Expiry must be at least 1 hour in the future.");
      return;
    }
    if (
      strikeE8 <= BigInt(0) ||
      maxPayoutPerShareE6 <= BigInt(0) ||
      initialSpotE8 <= BigInt(0) ||
      initialMarkPriceE8 <= BigInt(0) ||
      initialMarkPriceE8 >= maxSlipPriceE8
    ) {
      setTxError(
        "Invalid option parameters — verify strike price and expiry horizon."
      );
      return;
    }

    setTxPending(true);
    setTxError(null);
    setTxSuccess(null);
    try {
      const acct = await ensureConnected();
      if (!acct) {
        setTxPending(false);
        return;
      }
      setTxStep(
        `Deploying ${d.symbol} (${d.expiryLabel}) via SlipsFactory on Ink…`
      );
      const res = await createOnChainTranche({
        name: d.name,
        symbol: d.symbol,
        underlying: d.underlyingAddress,
        isCall: d.isCall,
        strikeE8,
        expiry,
        maxPayoutPerShareE6,
        initialMarkPriceE8,
        initialSpotE8,
      });
      setTxSuccess({
        label: `Deployed ${d.symbol} on Ink Mainnet (57073) — refreshing Tranche Board`,
        txHash: res.txHash,
      });
      // Immediately force-refresh /api/markets?fresh=1 so the new tranche appears on the board
      onTxConfirmed?.(true);
    } catch (err) {
      setTxError(formatWalletError(err));
    } finally {
      setTxPending(false);
      setTxStep(null);
    }
  };

  const writeSharesNum = Number(writeSharesInput);
  const estWriterCollateral =
    liveTranche && Number.isFinite(writeSharesNum) && writeSharesNum > 0
      ? writeSharesNum * liveTranche.maxPayoutPerShareUsd
      : 0;

  const buyDisabled = txPending || !hasVaultCapacity;

  const headerTitle =
    tab === "create"
      ? effectiveCreateDraft.symbol
      : liveTranche
        ? liveTranche.symbol
        : effectiveCreateDraft.symbol;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#111318]/55"
      role="dialog"
      aria-modal="true"
      aria-label="Slips Market On-Chain Execution Drawer"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[580px] h-full bg-[#F2F3F5] border-l-2 border-[#111318] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#111318] bg-gradient-to-r from-[#9482FF] to-[#7BA8FF] text-[#FFFFFF]">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#FFFFFF]/90">
              {tab === "create" && !duplicateOnChainTranche
                ? "Custom Mode B Deploy · Ink Mainnet (57073)"
                : "Live Execution · Ink Mainnet (57073)"}
            </div>
            <h3 className="font-pixel text-[20px] leading-tight text-[#FFFFFF] mt-1 uppercase">
              {headerTitle}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 border border-[#111318] bg-[#FFFFFF] hover:bg-[#B8F83B] text-[#111318] cursor-pointer"
            aria-label="Close trade drawer"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* 4 Execution Mode Tabs */}
        <div className="grid grid-cols-4 border-b border-[#111318] bg-[#FFFFFF] font-mono text-[10.5px] font-semibold uppercase">
          {(
            [
              { key: "buy", label: "1. Buy" },
              { key: "write", label: "2. Mint" },
              { key: "manage", label: "3. Exit / LP" },
              { key: "create", label: "4. Create" },
            ] as const
          ).map((item, idx) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setTab(item.key);
                setTxError(null);
                setTxSuccess(null);
              }}
              className={`py-2.5 px-2 cursor-pointer transition-colors ${
                idx > 0 ? "border-l border-[#111318]" : ""
              } ${
                tab === item.key
                  ? "bg-[#111318] text-[#B8F83B]"
                  : "bg-[#F2F3F5] text-[#525866] hover:text-[#111318]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Wallet Balance & Discount Telemetry Strip */}
          {walletAddress && userState && (
            <div className="border border-[#111318] bg-[#FFFFFF] px-3.5 py-2.5 grid grid-cols-3 gap-2 font-mono text-[11px]">
              <div>
                <div className="text-[9.5px] uppercase text-[#525866]">
                  ETH (Ink)
                </div>
                <div className="font-semibold text-[#111318]">
                  {userState.ethBalanceFormatted.toFixed(4)}
                </div>
              </div>
              <div className="border-l border-[#D6D9E0] pl-2.5">
                <div className="text-[9.5px] uppercase text-[#525866]">
                  USDT0 Bal
                </div>
                <div className="font-semibold text-[#111318]">
                  ${userState.usdt0BalanceFormatted.toFixed(2)}
                </div>
              </div>
              <div className="border-l border-[#D6D9E0] pl-2.5">
                <div className="text-[9.5px] uppercase text-[#525866]">
                  Fee Tier
                </div>
                <div className="font-semibold text-[#0E9F6E]">
                  {userState.feeDiscountPct > 0
                    ? `${userState.feeDiscountPct}% OFF`
                    : "0.40% std"}
                </div>
              </div>
            </div>
          )}

          {/* Live Tranche Header Card (shown on tabs 1–3 when viewing a deployed tranche) */}
          {liveTranche && tab !== "create" && (
            <div className="border border-[#111318] bg-[#FFFFFF]">
              <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-[#111318] bg-[#111318] text-[#FFFFFF]">
                <div className="flex items-center gap-2">
                  <span className="font-pixel text-[14px]">
                    {liveTranche.symbol}
                  </span>
                  <span
                    className={`font-mono text-[9.5px] px-1.5 py-0.5 font-semibold ${
                      liveTranche.vaultEnabled
                        ? "bg-[#B8F83B] text-[#111318]"
                        : "bg-[#9482FF] text-[#FFFFFF]"
                    }`}
                  >
                    {liveTranche.vaultEnabled
                      ? "CANONICAL LP"
                      : "SELF-BACKED MINT"}
                  </span>
                </div>
                <a
                  href={liveTranche.blockscoutTokenUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-[10.5px] text-[#B8F83B] hover:underline"
                >
                  {truncateAddress(liveTranche.slipToken)}
                  <ExternalLink className="w-3 h-3" strokeWidth={1.75} />
                </a>
              </div>
              <div className="grid grid-cols-2 divide-x divide-y divide-[#111318] font-mono text-[11.5px]">
                <div className="p-2.5">
                  <div className="text-[9.5px] uppercase text-[#525866]">
                    Mark Price / Slip
                  </div>
                  <div className="font-semibold text-[#0E9F6E] mt-0.5">
                    ${liveTranche.markPricePerSlipUsd.toFixed(6)}
                  </div>
                </div>
                <div className="p-2.5">
                  <div className="text-[9.5px] uppercase text-[#525866]">
                    Strike / Expiry
                  </div>
                  <div className="font-semibold text-[#111318] mt-0.5">
                    ${liveTranche.strikeUsd.toFixed(0)} ·{" "}
                    {liveTranche.expiryLabel}
                  </div>
                </div>
                <div className="p-2.5">
                  <div className="text-[9.5px] uppercase text-[#525866]">
                    Max Payout / Share
                  </div>
                  <div className="font-semibold text-[#111318] mt-0.5">
                    ${liveTranche.maxPayoutPerShareUsd.toFixed(2)} USDT0
                  </div>
                </div>
                <div className="p-2.5">
                  <div className="text-[9.5px] uppercase text-[#525866]">
                    Live Max Buy Cap
                  </div>
                  <div className="font-semibold text-[#7C69FF] mt-0.5">
                    ${effectiveMaxBuyableUsd.toFixed(2)} USDT0
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Live Open Position + PnL Strip (shown when user holds this tranche) */}
          {liveTranche &&
            tab !== "create" &&
            walletAddress &&
            (drawerPosition || userSlipBal.raw > BigInt(0)) &&
            (() => {
              const pos = drawerPosition;
              const heldSlips = pos?.slipBalanceFormatted ?? userSlipBal.formatted;
              const liveSpot =
                pos?.spotUsd ??
                (params.spotUsd > 0 ? params.spotUsd : liveTranche.spotUsd);
              const isItm =
                pos?.isItm ??
                (liveTranche.side === "call"
                  ? liveSpot > liveTranche.strikeUsd
                  : liveSpot < liveTranche.strikeUsd);
              const netCashOut = effectiveSettled
                ? heldSlips * (Number(effectivePayoutPerShareE6) / 1e9)
                : !effectiveVaultEnabled
                  ? heldSlips * liveTranche.markPricePerSlipUsd
                  : pos?.liveNetCashOutUsdt0 ??
                    heldSlips *
                      liveTranche.markPricePerSlipUsd *
                      (1 - cashOutSpreadPct / 100);
              const valueColLabel = effectiveSettled
                ? "Settlement Val"
                : effectiveVaultEnabled
                  ? "Net Cash-Out"
                  : "Mark Value";
              const pnlUsd = pos?.unrealizedPnlUsdt0 ?? null;
              const pnlPct = pos?.unrealizedPnlPct ?? null;
              const isPositive = pnlUsd !== null && pnlUsd >= 0;

              return (
                <div className="border-2 border-[#111318] bg-[#FFFFFF] shadow-[3px_3px_0px_#111318]">
                  <div className="px-3.5 py-2 border-b border-[#111318] bg-[#F2F3F5] flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px]">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold uppercase text-[#111318]">
                        Your Position
                      </span>
                      <span
                        className={`px-1.5 py-0.5 text-[9.5px] font-semibold uppercase ${
                          liveTranche.side === "call"
                            ? "bg-[#0E9F6E] text-[#FFFFFF]"
                            : "bg-[#D93838] text-[#FFFFFF]"
                        }`}
                      >
                        {liveTranche.side}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 text-[9.5px] font-semibold uppercase border border-[#111318] ${
                          isItm
                            ? "bg-[#B8F83B] text-[#111318]"
                            : "bg-[#FFFFFF] text-[#525866]"
                        }`}
                      >
                        {isItm ? "ITM" : "OTM"}
                      </span>
                    </div>
                    {tab !== "manage" && (
                      <button
                        type="button"
                        onClick={() => setTab("manage")}
                        className="px-2 py-0.5 bg-[#B8F83B] hover:bg-[#CCFF66] border border-[#111318] font-semibold uppercase text-[10px] text-[#111318] cursor-pointer"
                      >
                        {effectiveSettled
                          ? "Settle / Exercise →"
                          : effectiveVaultEnabled
                            ? "Cash Out →"
                            : "Position / Exit →"}
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-[#111318] font-mono text-[11px]">
                    <div className="p-2.5">
                      <div className="text-[9px] uppercase text-[#525866]">
                        Slips Held
                      </div>
                      <div className="font-semibold text-[#111318] mt-0.5">
                        {heldSlips.toLocaleString("en-US", {
                          maximumFractionDigits: 2,
                        })}
                      </div>
                    </div>
                    <div className="p-2.5">
                      <div className="text-[9px] uppercase text-[#525866]">
                        Avg Entry → Mark
                      </div>
                      <div className="font-semibold text-[#111318] mt-0.5 truncate">
                        {pos?.hasBuyCostBasis && pos.avgEntryPriceUsd !== null
                          ? `$${pos.avgEntryPriceUsd.toFixed(4)} → $${liveTranche.markPricePerSlipUsd.toFixed(4)}`
                          : `Mint / Transfer`}
                      </div>
                    </div>
                    <div className="p-2.5">
                      <div className="text-[9px] uppercase text-[#525866]">
                        {valueColLabel}
                      </div>
                      <div className="font-semibold text-[#111318] mt-0.5">
                        ${netCashOut.toFixed(2)}
                      </div>
                    </div>
                    <div className="p-2.5">
                      <div className="text-[9px] uppercase text-[#525866]">
                        Unrealized PnL
                      </div>
                      {pnlUsd !== null && pnlPct !== null ? (
                        <div
                          className={`font-bold mt-0.5 ${
                            isPositive ? "text-[#0E9F6E]" : "text-[#D93838]"
                          }`}
                        >
                          {isPositive ? "+" : "-"}$
                          {Math.abs(pnlUsd).toFixed(2)} (
                          {isPositive ? "+" : ""}
                          {pnlPct.toFixed(1)}%)
                        </div>
                      ) : (
                        <div className="font-semibold text-[#525866] mt-0.5">
                          Mint / Transfer
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}

          {/* TX Status Banner */}
          {txPending && txStep && (
            <div className="border border-[#7C69FF] bg-[#F5F3FF] p-3 font-mono text-[11.5px] text-[#111318]">
              {txStep}
            </div>
          )}

          {txError && (
            <div className="border border-[#D93838] bg-[#FCECEC] p-3 font-mono text-[11.5px] text-[#D93838]">
              {txError}
            </div>
          )}

          {txSuccess && (
            <div className="border-2 border-[#111318] bg-[#E6F7F0] p-3.5 space-y-2 font-mono text-[11.5px]">
              <div className="flex items-center gap-1.5 font-semibold text-[#0E9F6E]">
                <ShieldCheck className="w-4 h-4 shrink-0" strokeWidth={2} />
                <span>{txSuccess.label}</span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px]">
                <a
                  href={`${INK_EXPLORER_PUBLIC}/tx/${txSuccess.txHash}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#111318] underline font-semibold"
                >
                  View Tx on Blockscout
                  <ExternalLink className="w-3 h-3" strokeWidth={1.75} />
                </a>
                {liveTranche && (
                  <button
                    type="button"
                    onClick={() => void handleWatchToken()}
                    className="inline-flex items-center gap-1 px-2 py-0.5 border border-[#111318] bg-[#B8F83B] text-[#111318] font-semibold cursor-pointer"
                  >
                    <PlusCircle className="w-3 h-3" strokeWidth={2} />
                    Add {liveTranche.symbol} to Wallet
                  </button>
                )}
              </div>
              {watchStatus && (
                <div className="text-[10.5px] text-[#525866]">
                  {watchStatus}
                </div>
              )}
            </div>
          )}

          {/* TAB 1: MODE A — BUY SLIPS */}
          {tab === "buy" && (
            <div className="space-y-4">
              <div className="border border-[#111318] bg-[#FFFFFF] p-4 space-y-3.5">
                {!liveTranche ? (
                  <div className="space-y-3 font-mono text-[12px]">
                    <p className="text-[#525866]">
                      No deployed on-chain tranche matches{" "}
                      <strong className="text-[#111318]">
                        {effectiveCreateDraft.symbol} (
                        {effectiveCreateDraft.underlyingSymbol}{" "}
                        {effectiveCreateDraft.side.toUpperCase()} $
                        {effectiveCreateDraft.strikePriceUsd} ·{" "}
                        {effectiveCreateDraft.expiryLabel})
                      </strong>{" "}
                      yet. Deploy it permissionlessly as a Self-Backed Mint
                      (Mode B) strike on Ink Mainnet (57073) to earn 25% of
                      USDT0 fees.
                    </p>
                    <button
                      type="button"
                      onClick={() => setTab("create")}
                      className="w-full py-2.5 bg-[#B8F83B] border border-[#111318] font-semibold uppercase text-[#111318] cursor-pointer"
                    >
                      Deploy {effectiveCreateDraft.symbol} on 4. Create →
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold uppercase text-[#111318]">
                        Mode A · Direct Vault Buy
                      </span>
                      <span className="px-2.5 py-1 border border-[#111318] bg-[#111318] text-[#B8F83B] font-mono text-[10.5px] font-semibold uppercase">
                        USDT0 Direct
                      </span>
                    </div>

                    <div className="border border-[#111318] bg-[#F2F3F5] px-3 py-2 font-mono text-[10.5px] text-[#111318] flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <span className="w-2 h-2 bg-[#0E9F6E] shrink-0" />
                        Direct USDT0 settlement on Ink · zero swap slippage
                      </span>
                    </div>

                    {/* Empty Vault / Non-Canonical Capacity Guard Banners */}
                    {!isVaultEnabled ? (
                      <div className="border border-[#7C69FF] bg-[#F5F3FF] p-3.5 space-y-2 font-mono text-[11.5px]">
                        <div className="flex items-center gap-1.5 font-semibold text-[#7C69FF] uppercase">
                          <ShieldAlert
                            className="w-4 h-4 shrink-0"
                            strokeWidth={2}
                          />
                          <span>Self-Backed Custom Strike (Mode B Only)</span>
                        </div>
                        <p className="text-[#525866] leading-relaxed">
                          This custom strike is isolated from the shared
                          canonical LP vault (<code>vaultEnabled = false</code>).
                          Switch to the <strong>2. Mint (Mode B)</strong> tab to
                          mint self-backed slips with isolated USDT0 collateral.
                        </p>
                        <button
                          type="button"
                          onClick={() => setTab("write")}
                          className="px-3 py-1.5 bg-[#111318] text-[#B8F83B] font-semibold uppercase text-[10.5px] cursor-pointer"
                        >
                          Switch to Mint (Mode B) →
                        </button>
                      </div>
                    ) : vaultBackingUsdt0 === 0 ||
                      effectiveMaxBuyableUsd === 0 ? (
                      <div className="border-2 border-[#111318] bg-[#FFFBEB] p-3.5 space-y-2.5 font-mono text-[11.5px]">
                        <div className="flex items-center gap-1.5 font-semibold text-[#111318] uppercase">
                          <ShieldAlert
                            className="w-4 h-4 text-[#D93838] shrink-0"
                            strokeWidth={2}
                          />
                          <span>
                            {vaultBackingUsdt0 === 0
                              ? "Canonical Vault LP at $0.00"
                              : `Tranche Capacity Reached (${maxTrancheUtilPct}% Cap)`}
                          </span>
                        </div>
                        <p className="text-[#525866] leading-relaxed">
                          {vaultBackingUsdt0 === 0
                            ? "Canonical vault LP is currently at $0.00 — deposit USDT0 LP in the Exit / LP tab or /stake to activate instant vault buys, or switch to Mint (Mode B) to mint self-backed slips."
                            : `Live buy capacity for ${liveTranche.symbol} is currently $0.00 under the ${maxTrancheUtilPct}% per-tranche LP cap. Deposit more USDT0 LP in Exit / LP or /stake, or switch to Mint (Mode B) to mint self-backed slips.`}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setTab("manage")}
                            className="px-3 py-1.5 bg-[#B8F83B] border border-[#111318] text-[#111318] font-semibold uppercase text-[10.5px] cursor-pointer"
                          >
                            Deposit LP in Exit / LP
                          </button>
                          <Link
                            href="/stake"
                            onClick={onClose}
                            className="px-3 py-1.5 bg-[#FFFFFF] border border-[#111318] text-[#111318] font-semibold uppercase text-[10.5px]"
                          >
                            Open /stake
                          </Link>
                          <button
                            type="button"
                            onClick={() => setTab("write")}
                            className="px-3 py-1.5 bg-[#111318] text-[#FFFFFF] font-semibold uppercase text-[10.5px] cursor-pointer"
                          >
                            Mint (Mode B)
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {/* Dynamic Capacity-Clamped USD Range Slider & Quick-Snap Chips */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2 font-mono text-[10.5px]">
                        <span className="text-[#525866] uppercase">
                          Order Size (USD)
                        </span>
                        <span className="text-[#111318] font-semibold">
                          Live Cap: ${effectiveMaxBuyableUsd.toFixed(2)} (
                          {maxTrancheUtilPct}% LP / ${maxSingleBuyUsdt0} max)
                        </span>
                      </div>

                      {/* Quick-Snap Chips */}
                      <div className="grid grid-cols-5 gap-1.5 font-mono text-[11px] font-semibold">
                        {QUICK_USD_CHIPS.map((chip) => {
                          const chipDisabled =
                            !hasVaultCapacity || chip > effectiveMaxBuyableUsd;
                          const isSelected =
                            hasVaultCapacity &&
                            Math.abs(clampedOrderUsd - chip) < 0.01;
                          return (
                            <button
                              key={chip}
                              type="button"
                              disabled={chipDisabled}
                              onClick={() => setOrderUsdInput(String(chip))}
                              className={`py-1.5 border border-[#111318] transition-colors ${
                                isSelected
                                  ? "bg-[#111318] text-[#B8F83B]"
                                  : "bg-[#F2F3F5] hover:bg-[#B8F83B] text-[#111318]"
                              } disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer`}
                              title={
                                chipDisabled
                                  ? `Exceeds live capacity ($${effectiveMaxBuyableUsd.toFixed(2)})`
                                  : `Set order to $${chip}`
                              }
                            >
                              ${chip}
                            </button>
                          );
                        })}
                      </div>

                      {/* Continuous USD Range Slider */}
                      <div className="pt-1">
                        <input
                          type="range"
                          min={sliderMinUsd}
                          max={Math.max(sliderMinUsd, sliderMaxUsd)}
                          step={sliderMaxUsd - sliderMinUsd >= 10 ? 1 : 0.25}
                          disabled={!hasVaultCapacity}
                          value={Math.min(
                            Math.max(clampedOrderUsd, sliderMinUsd),
                            Math.max(sliderMinUsd, sliderMaxUsd)
                          )}
                          onChange={(e) => setOrderUsdInput(e.target.value)}
                          aria-label="Order size in USD"
                          className="slips-range disabled:opacity-40"
                        />
                        <div className="flex justify-between font-mono text-[9.5px] text-[#525866] mt-1">
                          <span>${sliderMinUsd.toFixed(0)}</span>
                          <span>Max ${sliderMaxUsd.toFixed(2)}</span>
                        </div>
                      </div>

                      {/* Direct Numeric USD Input */}
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[13px] font-semibold text-[#525866]">
                            $
                          </span>
                          <input
                            type="number"
                            step="1"
                            min={sliderMinUsd}
                            max={sliderMaxUsd}
                            disabled={!hasVaultCapacity}
                            value={orderUsdInput}
                            onChange={(e) => setOrderUsdInput(e.target.value)}
                            className="w-full h-10 pl-7 pr-14 border border-[#111318] bg-[#F2F3F5] focus:bg-[#FFFFFF] disabled:opacity-50 font-mono text-[14px] font-semibold text-[#111318] focus:outline-none"
                          />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[10.5px] font-semibold text-[#525866]">
                            USD
                          </span>
                        </div>
                        {hasVaultCapacity && (
                          <button
                            type="button"
                            onClick={() =>
                              setOrderUsdInput(
                                String(Number(effectiveMaxBuyableUsd.toFixed(2)))
                              )
                            }
                            className="h-10 px-3 border border-[#111318] bg-[#F2F3F5] hover:bg-[#B8F83B] font-mono text-[11px] font-semibold uppercase text-[#111318] cursor-pointer"
                          >
                            Max
                          </button>
                        )}
                      </div>

                      {/* Live On-Chain Buy Quote Breakdown */}
                      {onChainBuyQuote && hasVaultCapacity && (
                        <div className="border border-[#111318] bg-[#F2F3F5] p-2.5 space-y-1 font-mono text-[11px]">
                          <div className="flex justify-between">
                            <span className="text-[#525866]">
                              Est. Slips Out
                            </span>
                            <span className="font-semibold text-[#0E9F6E]">
                              {Number(
                                formatUnits(onChainBuyQuote.slipsOut, 18)
                              ).toLocaleString("en-US", {
                                maximumFractionDigits: 2,
                              })}{" "}
                              {liveTranche.symbol}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-[#525866]">
                              Protocol Fee ({onChainBuyQuote.discountPct}% off)
                            </span>
                            <span className="font-semibold text-[#111318]">
                              $
                              {Number(
                                formatUnits(onChainBuyQuote.feeUsdt0, 6)
                              ).toFixed(4)}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-[#525866]">
                              Vault Reserve Locked
                            </span>
                            <span className="font-semibold text-[#111318]">
                              $
                              {Number(
                                formatUnits(onChainBuyQuote.reserveNeeded, 6)
                              ).toFixed(2)}{" "}
                              USDT0
                            </span>
                          </div>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={buyDisabled}
                      onClick={() => void handleBuySlips()}
                      className="w-full py-3 px-4 bg-[#B8F83B] hover:bg-[#CCFF66] disabled:opacity-45 disabled:cursor-not-allowed border border-[#111318] font-mono text-[12px] font-semibold uppercase tracking-[0.08em] text-[#111318] cursor-pointer"
                    >
                      {txPending
                        ? "Broadcasting on Ink (57073)…"
                        : !hasVaultCapacity
                          ? vaultBackingUsdt0 === 0
                            ? "Vault LP Unseeded ($0.00)"
                            : "Live Capacity Reached ($0.00)"
                          : walletAddress
                            ? `Buy ${liveTranche.symbol} with $${clampedOrderUsd.toFixed(2)} USDT0`
                            : "Connect Ink Wallet to Buy"}
                    </button>

                    <div className="flex items-center justify-between pt-1 font-mono text-[10.5px] text-[#525866]">
                      <button
                        type="button"
                        onClick={() => void handleWatchToken()}
                        className="inline-flex items-center gap-1 text-[#7C69FF] hover:text-[#111318] font-semibold cursor-pointer"
                      >
                        <PlusCircle
                          className="w-3.5 h-3.5"
                          strokeWidth={1.75}
                        />
                        Add {liveTranche.symbol} to Wallet
                      </button>
                      <Link
                        href="/stake"
                        onClick={onClose}
                        className="underline hover:text-[#111318]"
                      >
                        Up to 50% Fee Discount →
                      </Link>
                    </div>
                  </>
                )}
              </div>

              {/* How Slips Trade Callout */}
              <div className="border border-[#111318] bg-[#FFFFFF] p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.1em] text-[#7C69FF] font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5" strokeWidth={2} />
                    HOW SLIPS TRADE (SLIPS MARKET VS. UNISWAP)
                  </span>
                  <Link
                    href="/docs#tradability"
                    onClick={onClose}
                    className="underline text-[#111318]"
                  >
                    Docs
                  </Link>
                </div>
                <p className="text-[11.5px] text-[#525866] leading-relaxed">
                  Primary execution happens directly on{" "}
                  <strong className="text-[#111318]">
                    Slips Market (SlipsVault)
                  </strong>{" "}
                  at live keeper-synced Black-Scholes quotes — avoiding stale
                  DEX pool arbitrage and OTM expiry bleed. Slips are standard
                  ERC-20s in your wallet: transfer freely, hold to expiry, or
                  list{" "}
                  <strong className="text-[#111318]">
                    single-sided slip asks
                  </strong>{" "}
                  on Uniswap V3 (no USDT0 LP at risk) for secondary DEX
                  discovery while{" "}
                  <code className="font-mono text-[10.5px] text-[#111318]">
                    SlipsVault
                  </code>{" "}
                  guarantees the cash-out &amp; expiry floor.
                </p>
              </div>
            </div>
          )}

          {/* TAB 2: MODE B — SELF-BACKED MINT (100% ISOLATED COLLATERAL) */}
          {tab === "write" && (
            <div className="border border-[#111318] bg-[#FFFFFF] p-4 space-y-3.5">
              {!liveTranche ? (
                <div className="space-y-3 font-mono text-[12px] text-[#525866]">
                  <p>
                    Deploy{" "}
                    <strong className="text-[#111318]">
                      {effectiveCreateDraft.symbol}
                    </strong>{" "}
                    on the <strong>4. Create</strong> tab first before minting
                    self-backed slips.
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab("create")}
                    className="w-full py-2.5 bg-[#B8F83B] border border-[#111318] font-semibold uppercase text-[#111318] cursor-pointer"
                  >
                    Go to 4. Create →
                  </button>
                </div>
              ) : (
                <>
                  <div>
                    <div className="font-mono text-[11px] font-semibold uppercase text-[#111318]">
                      Mode B · Self-Backed Mint (100% Isolated USDT0 Collateral)
                    </div>
                    <p className="text-[12px] text-[#525866] mt-1">
                      Lock exact USDT0 max-payout collateral isolated from LP
                      reserves to mint 1,000 fungible{" "}
                      <strong className="text-[#111318]">
                        {liveTranche.symbol}
                      </strong>{" "}
                      slips per share. Reclaim unused collateral after expiry.
                    </p>
                  </div>

                  <div>
                    <label className="font-mono text-[10.5px] uppercase text-[#525866] block mb-1">
                      Share Quantity (1 share = 1,000 slips)
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      min="0.01"
                      value={writeSharesInput}
                      onChange={(e) => setWriteSharesInput(e.target.value)}
                      className="w-full h-10 px-3 border border-[#111318] bg-[#F2F3F5] focus:bg-[#FFFFFF] font-mono text-[14px] font-semibold text-[#111318] focus:outline-none"
                    />
                  </div>

                  <div className="border border-[#111318] bg-[#F2F3F5] p-3 space-y-1 font-mono text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-[#525866]">Slips Minted</span>
                      <span className="font-semibold text-[#0E9F6E]">
                        {Number.isFinite(writeSharesNum) && writeSharesNum > 0
                          ? (writeSharesNum * 1000).toLocaleString("en-US")
                          : "0"}{" "}
                        {liveTranche.symbol}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#525866]">
                        Isolated Collateral Required
                      </span>
                      <span className="font-semibold text-[#111318]">
                        ${estWriterCollateral.toFixed(2)} USDT0
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={txPending}
                    onClick={() => void handleWriteMint()}
                    className="w-full py-3 px-4 bg-[#B8F83B] hover:bg-[#CCFF66] disabled:opacity-50 border border-[#111318] font-mono text-[12px] font-semibold uppercase tracking-[0.08em] text-[#111318] cursor-pointer"
                  >
                    {txPending
                      ? "Minting Slips…"
                      : walletAddress
                        ? `Approve & Mint ${liveTranche.symbol}`
                        : "Connect Ink Wallet to Mint"}
                  </button>
                </>
              )}
            </div>
          )}

          {/* TAB 3: MODE C — EXIT / EXERCISE / MODE B POSITION / LP LIQUIDITY */}
          {tab === "manage" && (
            <div className="space-y-4">
              {liveTranche && effectiveSettled && (() => {
                const payoutPerShareUsd =
                  Number(effectivePayoutPerShareE6) / 1e6;
                const maxPayoutPerShareUsd =
                  Number(effectiveMaxPayoutPerShareE6) / 1e6;
                const trimmedExercise = cashOutInput.trim();
                let exerciseAmountRaw = userSlipBal.raw;
                if (trimmedExercise.length > 0) {
                  const parsedNum = Number(trimmedExercise);
                  if (Number.isFinite(parsedNum) && parsedNum > 0) {
                    const parsed18 = parseUnits(parsedNum.toFixed(6), 18);
                    exerciseAmountRaw =
                      parsed18 > userSlipBal.raw ? userSlipBal.raw : parsed18;
                  } else {
                    exerciseAmountRaw = BigInt(0);
                  }
                }
                const grossExerciseE6 =
                  (exerciseAmountRaw * effectivePayoutPerShareE6) /
                  SLIPS_PER_SHARE_WEI;
                const baseFeeE6 =
                  (grossExerciseE6 * BigInt(effectiveProtocolFeeBps)) /
                  BigInt(10_000);
                const discountPct = userState?.feeDiscountPct ?? 0;
                const exerciseFeeE6 =
                  baseFeeE6 - (baseFeeE6 * BigInt(discountPct)) / BigInt(100);
                const netExerciseE6 =
                  grossExerciseE6 > exerciseFeeE6
                    ? grossExerciseE6 - exerciseFeeE6
                    : BigInt(0);

                const canExercise =
                  !txPending &&
                  userSlipBal.raw > BigInt(0) &&
                  effectivePayoutPerShareE6 > BigInt(0) &&
                  exerciseAmountRaw > BigInt(0);
                const canReclaim = !txPending && writerSharesRaw > BigInt(0);

                return (
                  <div className="border-2 border-[#111318] bg-[#FFFFFF] p-4 space-y-4 shadow-[3px_3px_0px_#111318]">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#111318]">
                      <div>
                        <div className="font-mono text-[11px] font-semibold uppercase text-[#111318]">
                          Post-Expiry Settlement · {liveTranche.symbol}
                        </div>
                        <div className="font-mono text-[10px] text-[#525866] mt-0.5">
                          {effectiveVaultEnabled
                            ? "Canonical Mode A"
                            : "Custom Mode B"}
                          {effectiveSettlementSpotUsd > 0
                            ? ` · Settled at $${effectiveSettlementSpotUsd.toFixed(2)}`
                            : " · Settled on Ink (57073)"}
                        </div>
                      </div>
                      <span className="px-2 py-0.5 bg-[#B8F83B] border border-[#111318] font-mono text-[10px] font-semibold uppercase text-[#111318]">
                        Settled
                      </span>
                    </div>

                    {/* Settlement Summary Grid */}
                    <div className="grid grid-cols-3 border border-[#111318] divide-x divide-[#111318] bg-[#F2F3F5] font-mono text-[11px]">
                      <div className="p-2.5">
                        <div className="text-[9.5px] uppercase text-[#525866]">
                          Final Payout / Share
                        </div>
                        <div className="font-semibold text-[#0E9F6E] mt-0.5">
                          ${payoutPerShareUsd.toFixed(4)}
                        </div>
                        <div className="text-[9px] text-[#525866]">
                          Max ${maxPayoutPerShareUsd.toFixed(2)} USDT0
                        </div>
                      </div>
                      <div className="p-2.5">
                        <div className="text-[9.5px] uppercase text-[#525866]">
                          Slips Held
                        </div>
                        <div className="font-semibold text-[#111318] mt-0.5">
                          {userSlipBal.formatted.toLocaleString("en-US", {
                            maximumFractionDigits: 2,
                          })}
                        </div>
                        <div className="text-[9px] text-[#525866]">
                          {liveTranche.symbol}
                        </div>
                      </div>
                      <div className="p-2.5">
                        <div className="text-[9.5px] uppercase text-[#525866]">
                          Writer Shares
                        </div>
                        <div className="font-semibold text-[#7C69FF] mt-0.5">
                          {writerSharesFormatted.toLocaleString("en-US", {
                            maximumFractionDigits: 4,
                          })}
                        </div>
                        <div className="text-[9px] text-[#525866]">
                          Reclaimable
                        </div>
                      </div>
                    </div>

                    {/* 1. Exercise Slips for USDT0 */}
                    <div className="border border-[#111318] bg-[#F2F3F5] p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 font-mono text-[10.5px]">
                        <span className="font-semibold uppercase text-[#111318]">
                          1. Exercise ITM Slips
                        </span>
                        <span className="text-[#525866]">
                          ${(payoutPerShareUsd / 1_000).toFixed(6)} / slip
                        </span>
                      </div>

                      <div className="flex gap-2">
                        <input
                          type="number"
                          step="1"
                          min="0"
                          placeholder={
                            userSlipBal.formatted > 0
                              ? `All (${userSlipBal.formatted.toFixed(4)})`
                              : "0.0000"
                          }
                          value={cashOutInput}
                          onChange={(e) => setCashOutInput(e.target.value)}
                          className="flex-1 h-9 px-3 border border-[#111318] bg-[#FFFFFF] font-mono text-[12.5px] font-semibold text-[#111318] focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={userSlipBal.formatted <= 0}
                          onClick={() =>
                            setCashOutInput(userSlipBal.formatted.toFixed(4))
                          }
                          className="px-3 border border-[#111318] bg-[#FFFFFF] hover:bg-[#B8F83B] font-mono text-[10.5px] font-semibold uppercase cursor-pointer disabled:opacity-40"
                        >
                          Max
                        </button>
                      </div>

                      <div className="space-y-1 font-mono text-[11px] bg-[#FFFFFF] border border-[#111318] p-2.5">
                        <div className="flex justify-between">
                          <span className="text-[#525866]">
                            Est. Net USDT0 Out
                          </span>
                          <span className="font-semibold text-[#0E9F6E]">
                            ${Number(formatUnits(netExerciseE6, 6)).toFixed(4)}{" "}
                            USDT0
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#525866]">
                            Protocol Fee ({(effectiveProtocolFeeBps / 100).toFixed(2)}%
                            {discountPct > 0 ? ` · ${discountPct}% off` : ""})
                          </span>
                          <span className="text-[#111318]">
                            ${Number(formatUnits(exerciseFeeE6, 6)).toFixed(4)}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={!canExercise}
                        onClick={() => void handleExerciseSettled()}
                        className="w-full py-2.5 bg-[#B8F83B] hover:bg-[#CCFF66] disabled:opacity-45 disabled:cursor-not-allowed border border-[#111318] font-mono text-[11.5px] font-semibold uppercase tracking-[0.08em] text-[#111318] cursor-pointer"
                      >
                        {txPending
                          ? "Exercising Slips…"
                          : effectivePayoutPerShareE6 <= BigInt(0)
                            ? "Expired OTM · $0.00 Exercise Payout"
                            : userSlipBal.raw <= BigInt(0)
                              ? "No Slips Held to Exercise"
                              : `Exercise Slips for USDT0`}
                      </button>
                    </div>

                    {/* 2. Reclaim Writer Collateral */}
                    <div className="border border-[#111318] bg-[#F2F3F5] p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 font-mono text-[10.5px]">
                        <span className="font-semibold uppercase text-[#111318]">
                          2. Reclaim Writer Collateral
                        </span>
                        <span className="text-[#7C69FF] font-semibold">
                          ${reclaimableWriterCollateralUsdt0.toFixed(4)} USDT0
                        </span>
                      </div>
                      <p className="text-[11.5px] text-[#525866] leading-relaxed">
                        Residual collateral returned ={" "}
                        <span className="font-mono text-[#111318]">
                          {writerSharesFormatted.toFixed(4)} shares × ($
                          {maxPayoutPerShareUsd.toFixed(2)} − $
                          {payoutPerShareUsd.toFixed(4)})
                        </span>{" "}
                        ={" "}
                        <strong className="text-[#0E9F6E] font-mono">
                          ${reclaimableWriterCollateralUsdt0.toFixed(4)} USDT0
                        </strong>
                        .
                      </p>
                      <button
                        type="button"
                        disabled={!canReclaim}
                        onClick={() => void handleReclaimWriterCollateral()}
                        className="w-full py-2.5 bg-[#111318] hover:bg-[#7C69FF] disabled:opacity-45 disabled:cursor-not-allowed text-[#FFFFFF] font-mono text-[11.5px] font-semibold uppercase tracking-[0.08em] cursor-pointer transition-colors"
                      >
                        {txPending
                          ? "Reclaiming Collateral…"
                          : writerSharesRaw > BigInt(0)
                            ? `Reclaim Writer Collateral ($${reclaimableWriterCollateralUsdt0.toFixed(2)} USDT0)`
                            : "No Writer Collateral to Reclaim"}
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* Custom Mode B Unsettled — Self-Backed Position Panel (Early Cash-Out Disabled) */}
              {liveTranche && !effectiveSettled && !effectiveVaultEnabled && (
                <div className="border-2 border-[#111318] bg-[#FFFFFF] p-4 space-y-3.5 shadow-[3px_3px_0px_#111318]">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#111318]">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-semibold uppercase text-[#111318]">
                        Mode B Self-Backed Position
                      </span>
                      <span className="px-1.5 py-0.5 bg-[#9482FF] text-[#FFFFFF] font-mono text-[9.5px] font-semibold uppercase">
                        Isolated Collateral
                      </span>
                    </div>
                    <span className="font-mono text-[10px] text-[#525866] uppercase">
                      {liveTranche.symbol}
                    </span>
                  </div>

                  {/* Position Telemetry Grid */}
                  <div className="grid grid-cols-2 border border-[#111318] divide-x divide-[#111318] bg-[#F2F3F5] font-mono text-[11px]">
                    <div className="p-3">
                      <div className="text-[9.5px] uppercase text-[#525866]">
                        Held Slip Balance
                      </div>
                      <div className="font-semibold text-[13px] text-[#111318] mt-0.5">
                        {userSlipBal.formatted.toLocaleString("en-US", {
                          maximumFractionDigits: 2,
                        })}{" "}
                        <span className="text-[10.5px] text-[#7C69FF]">
                          {liveTranche.symbol}
                        </span>
                      </div>
                    </div>
                    <div className="p-3">
                      <div className="text-[9.5px] uppercase text-[#525866]">
                        Locked Writer Collateral
                      </div>
                      <div className="font-semibold text-[13px] text-[#0E9F6E] mt-0.5">
                        ${lockedWriterCollateralUsdt0.toFixed(2)} USDT0
                      </div>
                      <div className="text-[9.5px] text-[#525866] mt-0.5">
                        {writerSharesFormatted.toLocaleString("en-US", {
                          maximumFractionDigits: 4,
                        })}{" "}
                        shares × $
                        {(
                          Number(effectiveMaxPayoutPerShareE6) / 1e6
                        ).toFixed(2)}
                      </div>
                    </div>
                  </div>

                  {/* Expiry Countdown & Exact Settlement Timestamp */}
                  <div className="border border-[#111318] bg-[#F5F3FF] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                    <div className="flex items-center gap-1.5 font-semibold text-[#7C69FF]">
                      <Clock className="w-4 h-4 shrink-0" strokeWidth={2} />
                      <span>{formatExpiryCountdown(expiryRemainingSec)}</span>
                    </div>
                    <div className="text-[10.5px] text-[#111318] font-semibold">
                      {formatExpiryDateTimeUtc(effectiveExpirySec)}
                    </div>
                  </div>

                  {/* Clear Mode B Explanation */}
                  <div className="border border-[#111318] bg-[#FFFBEB] p-3 space-y-1.5">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase text-[#111318]">
                      <Info className="w-3.5 h-3.5 text-[#7C69FF]" strokeWidth={2} />
                      <span>Early Vault Cash-Out Disabled on Mode B</span>
                    </div>
                    <p className="text-[11.5px] text-[#525866] leading-relaxed">
                      Custom Mode B slips are backed by{" "}
                      <strong className="text-[#111318]">
                        isolated writer collateral
                      </strong>{" "}
                      (not shared canonical LP), so early vault Cash Out is
                      disabled. You can trade or transfer{" "}
                      <strong className="text-[#111318]">
                        {liveTranche.symbol}
                      </strong>{" "}
                      P2P (or list single-sided asks on Uniswap V3), and locked
                      collateral plus any ITM payout unlock automatically via{" "}
                      <strong className="text-[#111318]">
                        Exercise &amp; Reclaim
                      </strong>{" "}
                      right after expiry settlement.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleWatchToken()}
                      className="flex-1 py-2 px-3 border border-[#111318] bg-[#F2F3F5] hover:bg-[#B8F83B] font-mono text-[10.5px] font-semibold uppercase text-[#111318] cursor-pointer inline-flex items-center justify-center gap-1"
                    >
                      <PlusCircle className="w-3.5 h-3.5" strokeWidth={1.75} />
                      Add {liveTranche.symbol} to Wallet
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab("write")}
                      className="flex-1 py-2 px-3 border border-[#111318] bg-[#111318] text-[#B8F83B] font-mono text-[10.5px] font-semibold uppercase cursor-pointer"
                    >
                      Mint More (Mode B) →
                    </button>
                  </div>
                </div>
              )}

              {/* Canonical Mode A Unsettled — Early Cash-Out + Optional Locked Writer Collateral */}
              {liveTranche && !effectiveSettled && effectiveVaultEnabled && (
                <div className="border border-[#111318] bg-[#FFFFFF] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold uppercase text-[#111318]">
                      Early Cash-Out to USDT0
                    </span>
                    <span className="font-mono text-[11px] text-[#7C69FF] font-semibold">
                      Bal:{" "}
                      {userSlipBal.formatted.toLocaleString("en-US", {
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>

                  {/* Live 4.0% Early Cash-Out Spread & Cooldown Info */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border border-[#111318] bg-[#F2F3F5] px-3 py-2 font-mono text-[10.5px]">
                    <span className="text-[#525866]">
                      Early Cash-Out Spread:{" "}
                      <strong className="text-[#111318]">
                        {cashOutSpreadPct.toFixed(1)}%
                      </strong>
                    </span>
                    <span className="text-[#525866]">
                      Exit Cooldown:{" "}
                      <strong className="text-[#111318]">
                        {Math.round(cashOutCooldownSec / 60)}m
                      </strong>
                    </span>
                  </div>

                  {/* Active Cooldown Countdown Banner */}
                  {isCooldownActive && (
                    <div className="border border-[#D93838] bg-[#FCECEC] p-3 flex items-center justify-between gap-2 font-mono text-[11.5px] text-[#D93838]">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <Clock className="w-4 h-4 shrink-0" strokeWidth={2} />
                        Cooldown active:{" "}
                        {formatCooldownRemaining(cooldownRemainingSec)} remaining
                      </span>
                      <span className="text-[10px] uppercase">Anti-Arb</span>
                    </div>
                  )}

                  <div className="flex gap-2">
                    <input
                      type="number"
                      step="1"
                      min="0"
                      placeholder="Slip amount"
                      value={cashOutInput}
                      onChange={(e) => setCashOutInput(e.target.value)}
                      className="flex-1 h-10 px-3 border border-[#111318] bg-[#F2F3F5] focus:bg-[#FFFFFF] font-mono text-[13px] font-semibold text-[#111318] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={userSlipBal.formatted <= 0}
                      onClick={() =>
                        setCashOutInput(userSlipBal.formatted.toFixed(4))
                      }
                      className="px-3 border border-[#111318] bg-[#F2F3F5] hover:bg-[#B8F83B] font-mono text-[11px] font-semibold uppercase cursor-pointer disabled:opacity-40"
                    >
                      Max
                    </button>
                  </div>

                  {onChainCashOutQuote && Number(cashOutInput) > 0 && (
                    <div className="border border-[#111318] bg-[#F2F3F5] p-2.5 space-y-1 font-mono text-[11px]">
                      <div className="flex justify-between">
                        <span className="text-[#525866]">Net USDT0 Out</span>
                        <span className="font-semibold text-[#0E9F6E]">
                          $
                          {Number(
                            formatUnits(onChainCashOutQuote.usdt0Out, 6)
                          ).toFixed(4)}{" "}
                          USDT0
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#525866]">
                          Spread ({cashOutSpreadPct.toFixed(1)}%) + Fee
                        </span>
                        <span className="text-[#111318]">
                          $
                          {Number(
                            formatUnits(
                              onChainCashOutQuote.spreadUsdt0 +
                                onChainCashOutQuote.feeUsdt0,
                              6
                            )
                          ).toFixed(4)}
                        </span>
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={txPending || isCooldownActive}
                    onClick={() => void handleCashOutEarly()}
                    className="w-full py-2.5 bg-[#111318] hover:bg-[#7C69FF] disabled:opacity-45 disabled:cursor-not-allowed text-[#FFFFFF] font-mono text-[11.5px] font-semibold uppercase tracking-[0.08em] cursor-pointer transition-colors"
                  >
                    {isCooldownActive
                      ? `Cooldown Active (${formatCooldownRemaining(cooldownRemainingSec)})`
                      : `Cash Out ${liveTranche.symbol} for USDT0`}
                  </button>

                  {/* Show Locked Writer Collateral if user also minted Mode B slips on this canonical tranche */}
                  {writerSharesRaw > BigInt(0) && (
                    <div className="border border-[#7C69FF] bg-[#F5F3FF] p-3 space-y-1 font-mono text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold uppercase text-[#7C69FF]">
                          Locked Writer Collateral
                        </span>
                        <span className="font-semibold text-[#111318]">
                          ${lockedWriterCollateralUsdt0.toFixed(2)} USDT0 (
                          {writerSharesFormatted.toFixed(4)} sh)
                        </span>
                      </div>
                      <p className="text-[10.5px] text-[#525866] font-sans leading-relaxed">
                        Your isolated Mode B writer collateral unlocks
                        automatically after expiry (
                        {formatExpiryDateTimeUtc(effectiveExpirySec)}) via{" "}
                        <strong className="text-[#111318]">Reclaim</strong>.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* LP Vault Liquidity Seed Box */}
              <div className="border border-[#111318] bg-[#FFFFFF] p-4 space-y-3">
                <div>
                  <div className="font-mono text-[11px] font-semibold uppercase text-[#111318]">
                    Supply Canonical Vault USDT0 Liquidity (LP)
                  </div>
                  <p className="text-[12px] text-[#525866] mt-1">
                    Deposit USDT0 into{" "}
                    <code className="font-mono text-[11px] text-[#111318]">
                      SlipsVault
                    </code>{" "}
                    to back canonical Mode A buys ({maxTrancheUtilPct}%
                    per-tranche cap · ${maxSingleBuyUsdt0} max single order ·{" "}
                    {cashOutSpreadPct.toFixed(0)}% early exit spread).
                  </p>
                </div>
                <div className="flex gap-2">
                  <input
                    type="number"
                    step="5"
                    min="1"
                    value={lpDepositInput}
                    onChange={(e) => setLpDepositInput(e.target.value)}
                    className="flex-1 h-10 px-3 border border-[#111318] bg-[#F2F3F5] focus:bg-[#FFFFFF] font-mono text-[13px] font-semibold text-[#111318] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={txPending}
                    onClick={() => void handleDepositLp()}
                    className="px-4 bg-[#B8F83B] hover:bg-[#CCFF66] disabled:opacity-50 border border-[#111318] font-mono text-[11.5px] font-semibold uppercase text-[#111318] cursor-pointer"
                  >
                    Deposit USDT0
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: PERMISSIONLESS CREATE TRANCHE & CALLDATA */}
          {tab === "create" && (
            <div className="space-y-4">
              {/* Duplicate Detection Banner if exact strike & expiry is already live on-chain */}
              {duplicateOnChainTranche && (
                <div className="border-2 border-[#111318] bg-[#FFFBEB] p-3.5 space-y-2.5 font-mono text-[11.5px]">
                  <div className="flex items-center gap-1.5 font-semibold text-[#111318] uppercase">
                    <ShieldAlert
                      className="w-4 h-4 text-[#D93838] shrink-0"
                      strokeWidth={2}
                    />
                    <span>
                      Already Live On-Chain ({duplicateOnChainTranche.symbol})
                    </span>
                  </div>
                  <p className="text-[#525866] leading-relaxed">
                    This exact strike (${duplicateOnChainTranche.strikeUsd}) and
                    expiry ({duplicateOnChainTranche.expiryLabel}) is already
                    deployed on Ink Mainnet (57073). Adjust the strike or expiry
                    below to deploy a new custom strike, or trade the existing
                    tranche directly.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const bumped = roundStrikeClean(
                          duplicateOnChainTranche.strikeUsd *
                            (createSide === "call" ? 1.05 : 0.95)
                        );
                        setCreateStrikeInput(String(bumped));
                      }}
                      className="px-2.5 py-1 bg-[#B8F83B] border border-[#111318] text-[#111318] font-semibold uppercase text-[10px] cursor-pointer"
                    >
                      Adjust Strike ({createSide === "call" ? "+5%" : "-5%"})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const nextDays = createExpiryDays === 90 ? 60 : 90;
                        setCreatePinnedExpiryTs(null);
                        setCreateExpiryDays(nextDays);
                      }}
                      className="px-2.5 py-1 bg-[#FFFFFF] border border-[#111318] text-[#111318] font-semibold uppercase text-[10px] cursor-pointer"
                    >
                      Switch to {createExpiryDays === 90 ? "60D" : "90D"} Expiry
                    </button>
                    {liveTranche && (
                      <button
                        type="button"
                        onClick={() =>
                          setTab(liveTranche.vaultEnabled ? "buy" : "write")
                        }
                        className="px-2.5 py-1 bg-[#111318] text-[#B8F83B] font-semibold uppercase text-[10px] cursor-pointer"
                      >
                        Go to{" "}
                        {liveTranche.vaultEnabled ? "1. Buy" : "2. Mint"} →
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="border border-[#111318] bg-[#FFFFFF] p-4 space-y-3.5">
                <div>
                  <div className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-[#9482FF] text-[#FFFFFF] font-mono text-[10px] font-semibold uppercase mb-1.5">
                    Self-Backed Mint (Mode B · Earn 25% USDT0 Fees)
                  </div>
                  <p className="text-[12px] text-[#525866] leading-relaxed">
                    Deploy{" "}
                    <strong className="text-[#111318]">
                      {effectiveCreateDraft.symbol}
                    </strong>{" "}
                    permissionlessly through{" "}
                    <code className="font-mono text-[11px] text-[#111318]">
                      SlipsFactory.createTranche
                    </code>{" "}
                    on Ink Mainnet (57073). Custom strikes are{" "}
                    <strong className="text-[#111318]">
                      self-backed (isolated collateral)
                    </strong>{" "}
                    and never draw from the shared canonical LP vault. The
                    deploying wallet earns 25% of all USDT0 protocol fees on
                    this strike.
                  </p>
                </div>

                {/* Inline Strike, Side & Expiry Horizon Controls */}
                <div className="border border-[#111318] bg-[#F2F3F5] p-3 space-y-2.5">
                  <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.08em] text-[#525866] font-semibold">
                    <span>
                      Custom Strike Spec ({effectiveCreateDraft.underlyingSymbol})
                    </span>
                    <span className="text-[#111318]">
                      Spot ${effectiveCreateDraft.spotPriceUsd.toFixed(2)}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {/* Side Toggle */}
                    <div className="grid grid-cols-2 border border-[#111318] bg-[#FFFFFF] font-mono text-[10.5px] font-semibold uppercase">
                      <button
                        type="button"
                        onClick={() => setCreateSide("call")}
                        className={`py-2 cursor-pointer ${
                          createSide === "call"
                            ? "bg-[#0E9F6E] text-[#FFFFFF]"
                            : "text-[#525866]"
                        }`}
                      >
                        Call
                      </button>
                      <button
                        type="button"
                        onClick={() => setCreateSide("put")}
                        className={`py-2 border-l border-[#111318] cursor-pointer ${
                          createSide === "put"
                            ? "bg-[#D93838] text-[#FFFFFF]"
                            : "text-[#525866]"
                        }`}
                      >
                        Put
                      </button>
                    </div>

                    {/* Strike Input */}
                    <div className="relative">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-[12px] text-[#525866]">
                        $
                      </span>
                      <input
                        type="number"
                        step="0.5"
                        min="0.5"
                        aria-label="Custom strike price in USD"
                        value={createStrikeInput}
                        onChange={(e) => setCreateStrikeInput(e.target.value)}
                        className="w-full h-full min-h-[36px] pl-6 pr-2.5 border border-[#111318] bg-[#FFFFFF] font-mono text-[12.5px] font-semibold text-[#111318] focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Expiry Horizon Selector */}
                  <div className="grid grid-cols-5 gap-1">
                    {CREATE_EXPIRY_OPTIONS.map((days) => {
                      const targetTs = resolveExpiryTimestamp(days);
                      const isSelected =
                        createPinnedExpiryTs === null &&
                        createExpiryDays === days;
                      return (
                        <button
                          key={days}
                          type="button"
                          onClick={() => {
                            setCreatePinnedExpiryTs(null);
                            setCreateExpiryDays(days);
                          }}
                          className={`py-1 px-1 border border-[#111318] font-mono text-center cursor-pointer transition-colors ${
                            isSelected
                              ? "bg-[#9482FF] text-[#FFFFFF]"
                              : "bg-[#FFFFFF] hover:bg-[#B8F83B] text-[#111318]"
                          }`}
                        >
                          <div className="text-[10.5px] font-semibold leading-tight">
                            {days}D
                          </div>
                          <div
                            className={`text-[8.5px] leading-tight ${
                              isSelected ? "text-[#FFFFFF]/90" : "text-[#525866]"
                            }`}
                          >
                            {formatExpiryShort(targetTs)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Exact On-Chain Parameters Summary */}
                <div className="border border-[#111318] bg-[#F2F3F5] p-3 font-mono text-[11px] space-y-1.5 text-[#525866]">
                  <div className="flex justify-between gap-2">
                    <span>symbol / name:</span>
                    <span className="text-[#111318] font-semibold text-right">
                      {effectiveCreateDraft.symbol} ({effectiveCreateDraft.name})
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>underlying:</span>
                    <span className="text-[#111318] font-semibold truncate">
                      {truncateAddress(effectiveCreateDraft.underlyingAddress)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>strikeE8:</span>
                    <span className="text-[#111318] font-semibold">
                      ${effectiveCreateDraft.strikePriceUsd.toFixed(2)} (
                      {effectiveCreateDraft.strikeE8})
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>expiry:</span>
                    <span className="text-[#111318] font-semibold">
                      {effectiveCreateDraft.expiryLabel} (
                      {effectiveCreateDraft.expiryTimestamp})
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>maxPayoutPerShareE6:</span>
                    <span className="text-[#111318] font-semibold">
                      ${effectiveCreateDraft.maxPayoutPerShareUsdt0.toFixed(2)}{" "}
                      USDT0 ({effectiveCreateDraft.maxPayoutPerShareE6})
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>initialMarkPriceE8:</span>
                    <span className="text-[#0E9F6E] font-semibold">
                      $
                      {effectiveCreateDraft.initialMarkPricePerSlipUsd.toFixed(
                        6
                      )}{" "}
                      ({effectiveCreateDraft.initialMarkPriceE8})
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={txPending || Boolean(duplicateOnChainTranche)}
                  onClick={() => void handleCreateTranche()}
                  className="w-full py-3 px-4 bg-[#B8F83B] hover:bg-[#CCFF66] disabled:opacity-45 disabled:cursor-not-allowed border border-[#111318] font-mono text-[12px] font-semibold uppercase tracking-[0.08em] text-[#111318] cursor-pointer"
                >
                  {txPending
                    ? `Deploying ${effectiveCreateDraft.symbol} on Ink…`
                    : duplicateOnChainTranche
                      ? `${duplicateOnChainTranche.symbol} Already Deployed`
                      : walletAddress
                        ? `Deploy ${effectiveCreateDraft.symbol} on Ink`
                        : `Connect Ink Wallet & Deploy ${effectiveCreateDraft.symbol}`}
                </button>
              </div>

              {/* How Slips Trade Callout for Creators */}
              <div className="border border-[#111318] bg-[#FFFFFF] p-3.5 space-y-1.5">
                <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#7C69FF] font-semibold">
                  HOW CUSTOM STRIKES TRADE AFTER DEPLOYMENT
                </div>
                <p className="text-[11.5px] text-[#525866] leading-relaxed">
                  Custom strikes do not auto-create a Uniswap USDT0 pool. After
                  deploying, mint slips on the{" "}
                  <strong className="text-[#111318]">2. Mint (Mode B)</strong>{" "}
                  tab using isolated USDT0 collateral — then transfer them, sell
                  peer-to-peer, or list{" "}
                  <strong className="text-[#111318]">
                    single-sided slip asks
                  </strong>{" "}
                  on Uniswap V3 for secondary DEX liquidity without risking
                  USDT0 LP.
                </p>
              </div>

              {/* Raw Calldata Inspector */}
              <div className="border border-[#111318] bg-[#FFFFFF]">
                <div className="flex items-center justify-between px-3.5 py-2 border-b border-[#111318] bg-[#F2F3F5]">
                  <div>
                    <div className="font-mono text-[11px] font-semibold text-[#111318]">
                      SlipsFactory.createTranche(...)
                    </div>
                    <div className="font-mono text-[10px] text-[#525866]">
                      {truncateAddress(SLIPS_CONTRACTS.slipsFactory)} · Ink
                      57073
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyCalldata(effectiveCreateDraft.calldata)
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 border border-[#111318] bg-[#FFFFFF] hover:bg-[#B8F83B] font-mono text-[10.5px] font-semibold text-[#111318] cursor-pointer"
                  >
                    {copiedCalldata ? (
                      <>
                        <Check
                          className="w-3 h-3 text-[#0E9F6E]"
                          strokeWidth={2}
                        />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" strokeWidth={1.5} />
                        Copy Hex
                      </>
                    )}
                  </button>
                </div>
                <div className="p-3 bg-[#111318] text-[#B8F83B]">
                  <pre className="font-mono text-[10px] leading-relaxed break-all whitespace-pre-wrap select-all">
                    {effectiveCreateDraft.calldata}
                  </pre>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
