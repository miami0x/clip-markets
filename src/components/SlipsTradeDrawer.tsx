"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatUnits, parseEther, parseUnits } from "viem";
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
import type {
  OnChainTranche,
  OptionSide,
  QuoteResponse,
  VaultProtocolSnapshot,
} from "@/lib/protocol/types";
import {
  approveAndBuySlips,
  approveAndDepositVaultLiquidity,
  approveAndMintSlips,
  buySlipsWithEth,
  cashOutSlips,
  createOnChainTranche,
  exerciseSlips,
  fetchLiveWethPriceUsd,
  fetchMaxBuyableUsdg,
  fetchUserLastBuyTimestamp,
  fetchUserOpenPositions,
  fetchUserProtocolState,
  formatWalletError,
  quoteOnChainBuy,
  quoteOnChainCashOut,
  ROBINHOOD_EXPLORER_PUBLIC,
  truncateAddress,
  watchSlipAsset,
  type UserOpenPosition,
  type UserProtocolState,
} from "@/lib/wallet/robinhoodWallet";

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
    ivPct: number;
    shares: number;
  };
  activeOnChainTranche?: OnChainTranche | null;
  vaultSnapshot?: VaultProtocolSnapshot | null;
  walletAddress: `0x${string}` | null;
  onConnectWallet: () => Promise<`0x${string}` | null>;
  onTxConfirmed?: () => void;
  initialTab?: TradeTab;
  openPosition?: UserOpenPosition | null;
}

const QUICK_USD_CHIPS = [5, 10, 25, 50, 100] as const;

function formatCooldownRemaining(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

export function SlipsTradeDrawer({
  open,
  onClose,
  params,
  activeOnChainTranche = null,
  vaultSnapshot = null,
  walletAddress,
  onConnectWallet,
  onTxConfirmed,
  initialTab,
  openPosition = null,
}: SlipsTradeDrawerProps) {
  const [tab, setTab] = useState<TradeTab>(initialTab ?? "buy");
  const [fetchedDrawerPosition, setFetchedDrawerPosition] =
    useState<UserOpenPosition | null>(null);
  const [payAsset, setPayAsset] = useState<"USDG" | "ETH">("USDG");
  const [orderUsdInput, setOrderUsdInput] = useState<string>("10");
  const [writeSharesInput, setWriteSharesInput] = useState<string>("0.1");
  const [cashOutInput, setCashOutInput] = useState<string>("");
  const [lpDepositInput, setLpDepositInput] = useState<string>("25");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quoteData, setQuoteData] = useState<QuoteResponse | null>(null);
  const [userState, setUserState] = useState<UserProtocolState | null>(null);

  const [liveMaxBuyableUsd, setLiveMaxBuyableUsd] = useState<number | null>(
    null
  );
  const [liveWethUsd, setLiveWethUsd] = useState<number | null>(
    vaultSnapshot?.wethPriceUsd ?? null
  );
  const [lastBuyTimestampSec, setLastBuyTimestampSec] = useState<number>(0);
  const [nowSec, setNowSec] = useState<number>(() =>
    Math.floor(Date.now() / 1000)
  );

  const [onChainBuyQuote, setOnChainBuyQuote] = useState<{
    slipsOut: bigint;
    feeUsdg: bigint;
    netUsdg: bigint;
    reserveNeeded: bigint;
    discountPct: number;
  } | null>(null);

  const [onChainCashOutQuote, setOnChainCashOutQuote] = useState<{
    usdgOut: bigint;
    spreadUsdg: bigint;
    feeUsdg: bigint;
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

  const liveTranche: OnChainTranche | null =
    activeOnChainTranche ?? quoteData?.matchingOnChainTranche ?? null;

  const effectiveMaxBuyableUsd =
    liveMaxBuyableUsd !== null
      ? liveMaxBuyableUsd
      : liveTranche?.maxBuyableUsdg ?? 0;

  const vaultBackingUsdg = vaultSnapshot?.vaultBackingUsdg ?? 0;
  const maxSingleBuyUsdg = vaultSnapshot?.maxSingleBuyUsdg ?? 50;
  const cashOutSpreadPct = (vaultSnapshot?.cashOutSpreadBps ?? 400) / 100;
  const cashOutCooldownSec = vaultSnapshot?.cashOutCooldownSec ?? 900;
  const maxTrancheUtilPct = Math.round(
    (vaultSnapshot?.maxTrancheUtilizationBps ?? 3500) / 100
  );
  const wethPriceUsd = liveWethUsd ?? vaultSnapshot?.wethPriceUsd ?? null;

  const isVaultEnabled = liveTranche ? liveTranche.vaultEnabled : false;
  const hasVaultCapacity =
    Boolean(liveTranche) &&
    isVaultEnabled &&
    vaultBackingUsdg > 0 &&
    effectiveMaxBuyableUsd > 0;

  const sliderMinUsd = hasVaultCapacity
    ? Math.min(5, Number(effectiveMaxBuyableUsd.toFixed(2)))
    : 5;
  const sliderMaxUsd = hasVaultCapacity
    ? Number(effectiveMaxBuyableUsd.toFixed(2))
    : maxSingleBuyUsdg;

  const parsedOrderUsd = Number(orderUsdInput);
  const clampedOrderUsd =
    Number.isFinite(parsedOrderUsd) && parsedOrderUsd > 0
      ? hasVaultCapacity
        ? Math.min(Math.max(parsedOrderUsd, sliderMinUsd), sliderMaxUsd)
        : parsedOrderUsd
      : sliderMinUsd;

  const estimatedEthAmount =
    wethPriceUsd && wethPriceUsd > 0 ? clampedOrderUsd / wethPriceUsd : null;

  const cooldownExpiresAtSec =
    lastBuyTimestampSec > 0 ? lastBuyTimestampSec + cashOutCooldownSec : 0;
  const cooldownRemainingSec =
    !liveTranche?.settled && cooldownExpiresAtSec > nowSec
      ? cooldownExpiresAtSec - nowSec
      : 0;
  const isCooldownActive = cooldownRemainingSec > 0;

  // Live 1-second tick for cooldown timer while drawer is open
  useEffect(() => {
    if (!open || !isCooldownActive) return;
    const id = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, isCooldownActive]);

  const refreshLiveTrancheGuards = useCallback(async () => {
    if (!liveTranche) {
      setLiveMaxBuyableUsd(null);
      setLastBuyTimestampSec(0);
      return;
    }
    try {
      const [maxBuy, lastTs] = await Promise.all([
        fetchMaxBuyableUsdg(liveTranche.trancheId),
        walletAddress
          ? fetchUserLastBuyTimestamp(liveTranche.trancheId, walletAddress)
          : Promise.resolve(0),
      ]);
      setLiveMaxBuyableUsd(maxBuy.formatted);
      setLastBuyTimestampSec(lastTs);
      setNowSec(Math.floor(Date.now() / 1000));
    } catch {
      // Fall back to snapshot maxBuyableUsdg
    }
  }, [liveTranche, walletAddress]);

  const refreshUserState = useCallback(async () => {
    if (!walletAddress) {
      setUserState(null);
      return;
    }
    try {
      const tranchesList = liveTranche
        ? [
            {
              trancheId: liveTranche.trancheId,
              slipToken: liveTranche.slipToken,
            },
          ]
        : [];
      const st = await fetchUserProtocolState(walletAddress, tranchesList);
      setUserState(st);
    } catch {
      // Keep previous user state on transient RPC timeout
    }
  }, [walletAddress, liveTranche]);

  // Fetch quote preview on open / params change
  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    const loadQuote = async () => {
      setLoading(true);
      setError(null);
      setTxError(null);
      setTxSuccess(null);
      setWatchStatus(null);
      try {
        const res = await fetch("/api/quote", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(params),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(
            data.error || `Quote API returned HTTP ${res.status}`
          );
        }
        if (!cancelled) {
          const parsed = data as QuoteResponse;
          setQuoteData(parsed);
          const hasLive = Boolean(
            activeOnChainTranche ?? parsed.matchingOnChainTranche
          );
          if (initialTab) {
            setTab(initialTab);
          } else {
            setTab(hasLive ? "buy" : "create");
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Unable to load quote preview"
          );
          setQuoteData(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadQuote();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelled = true;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, params, activeOnChainTranche, initialTab, onClose]);

  // Fetch single-tranche live PnL position when not supplied via openPosition prop
  const hasMatchingOpenPositionProp = Boolean(
    openPosition &&
      liveTranche &&
      openPosition.tranche.trancheId.toLowerCase() ===
        liveTranche.trancheId.toLowerCase()
  );
  const spreadBpsForPosition = vaultSnapshot?.cashOutSpreadBps ?? 400;

  useEffect(() => {
    if (!open || !walletAddress || !liveTranche || hasMatchingOpenPositionProp) {
      return;
    }
    let cancelled = false;
    void fetchUserOpenPositions(walletAddress, [liveTranche], {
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
    liveTranche,
    hasMatchingOpenPositionProp,
    spreadBpsForPosition,
    params.symbol,
    params.spotUsd,
  ]);

  const drawerPosition: UserOpenPosition | null = hasMatchingOpenPositionProp
    ? openPosition
    : fetchedDrawerPosition &&
        liveTranche &&
        fetchedDrawerPosition.tranche.trancheId.toLowerCase() ===
          liveTranche.trancheId.toLowerCase()
      ? fetchedDrawerPosition
      : null;

  // Refresh live WETH/USDG spot price when drawer opens
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetchLiveWethPriceUsd().then((price) => {
      if (!cancelled && price !== null) {
        setLiveWethUsd(price);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Refresh user state + live maxBuyableUsdg + lastBuyTimestamp asynchronously
  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    void (async () => {
      if (liveTranche) {
        try {
          const [maxBuy, lastTs] = await Promise.all([
            fetchMaxBuyableUsdg(liveTranche.trancheId),
            walletAddress
              ? fetchUserLastBuyTimestamp(liveTranche.trancheId, walletAddress)
              : Promise.resolve(0),
          ]);
          if (!cancelled) {
            setLiveMaxBuyableUsd(maxBuy.formatted);
            setLastBuyTimestampSec(lastTs);
            setNowSec(Math.floor(Date.now() / 1000));
            if (maxBuy.formatted > 0) {
              setOrderUsdInput((prev) => {
                const num = Number(prev);
                const minAllowed = Math.min(5, Number(maxBuy.formatted.toFixed(2)));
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
          // Fall back to snapshot maxBuyableUsdg
        }
      }

      if (walletAddress) {
        try {
          const tranchesList = liveTranche
            ? [
                {
                  trancheId: liveTranche.trancheId,
                  slipToken: liveTranche.slipToken,
                },
              ]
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
  }, [open, walletAddress, liveTranche]);

  // Live on-chain buy quote from SlipsVault.quoteBuySlips (both USDG and ETH modes)
  useEffect(() => {
    if (!open || !liveTranche || !hasVaultCapacity) return;
    if (!Number.isFinite(clampedOrderUsd) || clampedOrderUsd <= 0) return;

    let cancelled = false;
    const run = async () => {
      try {
        const usdg6 = parseUnits(clampedOrderUsd.toFixed(6), 6);
        const q = await quoteOnChainBuy(
          liveTranche.trancheId,
          usdg6,
          walletAddress ?? "0x0000000000000000000000000000000000000000"
        );
        if (!cancelled) setOnChainBuyQuote(q);
      } catch {
        if (!cancelled) setOnChainBuyQuote(null);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [open, liveTranche, hasVaultCapacity, clampedOrderUsd, walletAddress]);

  // Live on-chain cash-out quote from SlipsVault.quoteCashOut
  useEffect(() => {
    if (!open || !liveTranche || tab !== "manage") return;
    const parsedNum = Number(cashOutInput);
    if (!Number.isFinite(parsedNum) || parsedNum <= 0) return;

    let cancelled = false;
    const run = async () => {
      try {
        const slips18 = parseUnits(parsedNum.toFixed(6), 18);
        const q = await quoteOnChainCashOut(
          liveTranche.trancheId,
          slips18,
          walletAddress ?? "0x0000000000000000000000000000000000000000"
        );
        if (!cancelled) setOnChainCashOutQuote(q);
      } catch {
        if (!cancelled) setOnChainCashOutQuote(null);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [open, liveTranche, tab, cashOutInput, walletAddress]);

  if (!open) return null;

  const userSlipBal = liveTranche
    ? userState?.slipBalances[liveTranche.trancheId.toLowerCase()] ?? {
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

      if (payAsset === "ETH") {
        if (!wethPriceUsd || wethPriceUsd <= 0 || !estimatedEthAmount) {
          throw new Error(
            "Live WETH/USDG spot price unavailable. Switch to USDG or retry."
          );
        }
        // Apply a 0.5% safety headroom if user is right at max capacity so swap output stays within maxBuyableUsdg
        const safeUsd =
          clampedOrderUsd >= effectiveMaxBuyableUsd * 0.995
            ? effectiveMaxBuyableUsd * 0.99
            : clampedOrderUsd;
        const ethSend = safeUsd / wethPriceUsd;
        const ethWei = parseEther(ethSend.toFixed(8));
        const minUsdg6 = parseUnits((safeUsd * 0.96).toFixed(6), 6);
        const minSlips = onChainBuyQuote
          ? (onChainBuyQuote.slipsOut * BigInt(95)) / BigInt(100)
          : BigInt(1);

        setTxStep("Swapping ETH -> USDG & minting ERC-20 slips on Chain 4663…");
        const res = await buySlipsWithEth(
          liveTranche.trancheId,
          ethWei,
          minUsdg6 > BigInt(0) ? minUsdg6 : BigInt(1),
          minSlips > BigInt(0) ? minSlips : BigInt(1)
        );
        setTxSuccess({
          label: `Purchased ${liveTranche.symbol} (~$${clampedOrderUsd.toFixed(2)} / ${ethSend.toFixed(5)} ETH)`,
          txHash: res.txHash,
        });
      } else {
        const usdg6 = parseUnits(clampedOrderUsd.toFixed(6), 6);
        const minSlips = onChainBuyQuote
          ? (onChainBuyQuote.slipsOut * BigInt(98)) / BigInt(100)
          : BigInt(1);
        setTxStep("Approving USDG (if needed) & buying slips from SlipsVault…");
        const res = await approveAndBuySlips(
          liveTranche.trancheId,
          usdg6,
          minSlips > BigInt(0) ? minSlips : BigInt(1)
        );
        setTxSuccess({
          label: `Purchased ${liveTranche.symbol} with $${clampedOrderUsd.toFixed(2)} USDG`,
          txHash: res.txHash,
          approvalTxHash: res.approvalTxHash,
        });
      }

      await Promise.all([refreshUserState(), refreshLiveTrancheGuards()]);
      onTxConfirmed?.();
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
      setTxStep("Approving isolated USDG collateral & minting slips…");
      const res = await approveAndMintSlips(liveTranche.trancheId, share18);
      setTxSuccess({
        label: `Minted ${(shareNum * 1000).toLocaleString("en-US")} ${liveTranche.symbol} slips`,
        txHash: res.txHash,
        approvalTxHash: res.approvalTxHash,
      });
      await Promise.all([refreshUserState(), refreshLiveTrancheGuards()]);
      onTxConfirmed?.();
    } catch (err) {
      setTxError(formatWalletError(err));
    } finally {
      setTxPending(false);
      setTxStep(null);
    }
  };

  const handleCashOutOrExercise = async () => {
    if (!liveTranche) return;
    if (!liveTranche.settled && isCooldownActive) return;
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
      const slips18 = parseUnits(slipNum.toFixed(6), 18);
      if (liveTranche.settled) {
        setTxStep("Exercising settled slips for USDG payout…");
        const res = await exerciseSlips(liveTranche.trancheId, slips18);
        setTxSuccess({
          label: `Exercised ${slipNum.toLocaleString("en-US")} ${liveTranche.symbol}`,
          txHash: res.txHash,
        });
      } else {
        const minUsdg = onChainCashOutQuote
          ? (onChainCashOutQuote.usdgOut * BigInt(98)) / BigInt(100)
          : BigInt(1);
        setTxStep("Cashing out slips directly against SlipsVault…");
        const res = await cashOutSlips(
          liveTranche.trancheId,
          slips18,
          minUsdg > BigInt(0) ? minUsdg : BigInt(1)
        );
        setTxSuccess({
          label: `Cashed out ${slipNum.toLocaleString("en-US")} ${liveTranche.symbol}`,
          txHash: res.txHash,
        });
      }
      await Promise.all([refreshUserState(), refreshLiveTrancheGuards()]);
      onTxConfirmed?.();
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
        throw new Error("Enter a positive USDG deposit amount.");
      }
      const usdg6 = parseUnits(amt.toFixed(6), 6);
      setTxStep("Approving USDG & depositing LP liquidity into SlipsVault…");
      const res = await approveAndDepositVaultLiquidity(usdg6);
      setTxSuccess({
        label: `Deposited $${amt.toFixed(2)} USDG LP liquidity`,
        txHash: res.txHash,
        approvalTxHash: res.approvalTxHash,
      });
      await Promise.all([refreshUserState(), refreshLiveTrancheGuards()]);
      onTxConfirmed?.();
    } catch (err) {
      setTxError(formatWalletError(err));
    } finally {
      setTxPending(false);
      setTxStep(null);
    }
  };

  const handleCreateTranche = async () => {
    if (!quoteData) return;
    setTxPending(true);
    setTxError(null);
    setTxSuccess(null);
    try {
      const acct = await ensureConnected();
      if (!acct) {
        setTxPending(false);
        return;
      }
      const a = quoteData.calldataPreview.args;
      setTxStep("Deploying new OptionSlipERC20 tranche via SlipsFactory…");
      const res = await createOnChainTranche({
        name: a.name,
        symbol: a.symbol,
        underlying: a.underlying,
        isCall: a.isCall,
        strikeE8: BigInt(a.strikeE8),
        expiry: BigInt(a.expiry),
        maxPayoutPerShareE6: BigInt(a.maxPayoutPerShareE6),
        initialMarkPriceE8: BigInt(a.initialMarkPriceE8),
        initialSpotE8: BigInt(a.initialSpotE8),
      });
      setTxSuccess({
        label: `Deployed ${a.symbol} on Robinhood Chain 4663`,
        txHash: res.txHash,
      });
      onTxConfirmed?.();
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

  const buyDisabled =
    txPending ||
    !hasVaultCapacity ||
    (payAsset === "ETH" && !estimatedEthAmount);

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
              Live Execution · Robinhood Chain 4663
            </div>
            <h3 className="font-pixel text-[20px] leading-tight text-[#FFFFFF] mt-1 uppercase">
              {liveTranche
                ? liveTranche.symbol
                : quoteData?.quote.slipTicker ?? "Slips Trade Desk"}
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
          {loading && (
            <div className="border border-[#111318] bg-[#FFFFFF] p-6 text-center font-mono text-[12px] text-[#525866]">
              Syncing live Robinhood Chain (4663) quote &amp; vault reserves…
            </div>
          )}

          {error && (
            <div className="border border-[#D93838] bg-[#FCECEC] p-4 font-mono text-[12px] text-[#D93838]">
              {error}
            </div>
          )}

          {/* Wallet Balance & Discount Telemetry Strip */}
          {walletAddress && userState && (
            <div className="border border-[#111318] bg-[#FFFFFF] px-3.5 py-2.5 grid grid-cols-3 gap-2 font-mono text-[11px]">
              <div>
                <div className="text-[9.5px] uppercase text-[#525866]">
                  ETH (4663)
                </div>
                <div className="font-semibold text-[#111318]">
                  {userState.ethBalanceFormatted.toFixed(4)}
                </div>
              </div>
              <div className="border-l border-[#D6D9E0] pl-2.5">
                <div className="text-[9.5px] uppercase text-[#525866]">
                  USDG Bal
                </div>
                <div className="font-semibold text-[#111318]">
                  ${userState.usdgBalanceFormatted.toFixed(2)}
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

          {/* Live Tranche Header Card */}
          {liveTranche && !loading && (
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
                    {liveTranche.vaultEnabled ? "CANONICAL LP" : "SELF-BACKED MINT"}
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
                    ${liveTranche.maxPayoutPerShareUsd.toFixed(2)} USDG
                  </div>
                </div>
                <div className="p-2.5">
                  <div className="text-[9.5px] uppercase text-[#525866]">
                    Live Max Buy Cap
                  </div>
                  <div className="font-semibold text-[#7C69FF] mt-0.5">
                    ${effectiveMaxBuyableUsd.toFixed(2)} USDG
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Live Open Position + PnL Strip (shown when user holds this tranche) */}
          {liveTranche &&
            !loading &&
            walletAddress &&
            (drawerPosition || userSlipBal.raw > BigInt(0)) && (() => {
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
              const netCashOut =
                pos?.liveNetCashOutUsdg ??
                (liveTranche.settled
                  ? heldSlips * (liveTranche.payoutPerShareUsd / 1_000)
                  : heldSlips *
                    liveTranche.markPricePerSlipUsd *
                    (1 - cashOutSpreadPct / 100));
              const pnlUsd = pos?.unrealizedPnlUsdg ?? null;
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
                        Cash Out →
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
                        Net Cash-Out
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
                  href={`${ROBINHOOD_EXPLORER_PUBLIC}/tx/${txSuccess.txHash}`}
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
          {!loading && tab === "buy" && (
            <div className="space-y-4">
              <div className="border border-[#111318] bg-[#FFFFFF] p-4 space-y-3.5">
                {!liveTranche ? (
                  <div className="space-y-3 font-mono text-[12px]">
                    <p className="text-[#525866]">
                      No deployed on-chain tranche matches{" "}
                      <strong className="text-[#111318]">
                        {params.symbol} {params.side.toUpperCase()} $
                        {params.strike}
                      </strong>{" "}
                      yet. Deploy it permissionlessly as a Self-Backed Mint
                      (Mode B) strike on Chain 4663 to earn 25% of USDG fees.
                    </p>
                    <button
                      type="button"
                      onClick={() => setTab("create")}
                      className="w-full py-2.5 bg-[#B8F83B] border border-[#111318] font-semibold uppercase text-[#111318] cursor-pointer"
                    >
                      Go to Create Tranche →
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold uppercase text-[#111318]">
                        Mode A · Direct Vault Buy
                      </span>
                      <div className="inline-flex border border-[#111318] font-mono text-[10.5px] font-semibold">
                        <button
                          type="button"
                          onClick={() => setPayAsset("USDG")}
                          className={`px-2.5 py-1 cursor-pointer ${
                            payAsset === "USDG"
                              ? "bg-[#111318] text-[#B8F83B]"
                              : "bg-[#F2F3F5] text-[#525866]"
                          }`}
                        >
                          USDG
                        </button>
                        <button
                          type="button"
                          onClick={() => setPayAsset("ETH")}
                          className={`px-2.5 py-1 border-l border-[#111318] cursor-pointer ${
                            payAsset === "ETH"
                              ? "bg-[#111318] text-[#B8F83B]"
                              : "bg-[#F2F3F5] text-[#525866]"
                          }`}
                        >
                          ETH (1-Tx)
                        </button>
                      </div>
                    </div>

                    {/* Empty Vault / Non-Canonical Capacity Guard Banners */}
                    {!isVaultEnabled ? (
                      <div className="border border-[#7C69FF] bg-[#F5F3FF] p-3.5 space-y-2 font-mono text-[11.5px]">
                        <div className="flex items-center gap-1.5 font-semibold text-[#7C69FF] uppercase">
                          <ShieldAlert className="w-4 h-4 shrink-0" strokeWidth={2} />
                          <span>Self-Backed Custom Strike (Mode B Only)</span>
                        </div>
                        <p className="text-[#525866] leading-relaxed">
                          This custom strike is isolated from the shared
                          canonical LP vault (<code>vaultEnabled = false</code>).
                          Switch to the <strong>2. Mint (Mode B)</strong> tab to
                          mint self-backed slips with isolated USDG collateral.
                        </p>
                        <button
                          type="button"
                          onClick={() => setTab("write")}
                          className="px-3 py-1.5 bg-[#111318] text-[#B8F83B] font-semibold uppercase text-[10.5px] cursor-pointer"
                        >
                          Switch to Mint (Mode B) →
                        </button>
                      </div>
                    ) : vaultBackingUsdg === 0 || effectiveMaxBuyableUsd === 0 ? (
                      <div className="border-2 border-[#111318] bg-[#FFFBEB] p-3.5 space-y-2.5 font-mono text-[11.5px]">
                        <div className="flex items-center gap-1.5 font-semibold text-[#111318] uppercase">
                          <ShieldAlert
                            className="w-4 h-4 text-[#D93838] shrink-0"
                            strokeWidth={2}
                          />
                          <span>
                            {vaultBackingUsdg === 0
                              ? "Canonical Vault LP at $0.00"
                              : `Tranche Capacity Reached (${maxTrancheUtilPct}% Cap)`}
                          </span>
                        </div>
                        <p className="text-[#525866] leading-relaxed">
                          {vaultBackingUsdg === 0
                            ? "Canonical vault LP is currently at $0.00 — deposit USDG LP in the Exit / LP tab or /stake to activate instant vault buys, or switch to Mint (Mode B) to mint self-backed slips."
                            : `Live maxBuyableUsdg for ${liveTranche.symbol} is currently $0.00 under the ${maxTrancheUtilPct}% per-tranche LP cap. Deposit more USDG LP in Exit / LP or /stake, or switch to Mint (Mode B) to mint self-backed slips.`}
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
                          {maxTrancheUtilPct}% LP / ${maxSingleBuyUsdg} max)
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
                          <span>
                            Max ${sliderMaxUsd.toFixed(2)}
                          </span>
                        </div>
                      </div>

                      {/* Direct Numeric USD Input + Live ETH Auto-Conversion */}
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

                      {/* ETH Payment Mode Auto-Conversion Readout */}
                      {payAsset === "ETH" && (
                        <div className="font-mono text-[11px] bg-[#F2F3F5] border border-[#111318] p-2.5 space-y-1">
                          <div className="flex justify-between items-center">
                            <span className="text-[#525866]">
                              Auto-Converted ETH (SwapRouter02)
                            </span>
                            <span className="font-semibold text-[#111318]">
                              {estimatedEthAmount
                                ? `≈ ${estimatedEthAmount.toFixed(5)} ETH`
                                : "Syncing WETH/USDG…"}
                            </span>
                          </div>
                          <div className="flex justify-between items-center text-[10px] text-[#525866]">
                            <span>Live 4663 WETH/USDG Spot</span>
                            <span>
                              {wethPriceUsd
                                ? `$${wethPriceUsd.toLocaleString("en-US", {
                                    maximumFractionDigits: 2,
                                  })} / ETH`
                                : "Unavailable"}
                            </span>
                          </div>
                        </div>
                      )}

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
                                formatUnits(onChainBuyQuote.feeUsdg, 6)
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
                              USDG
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
                        ? "Broadcasting on Chain 4663…"
                        : !hasVaultCapacity
                          ? vaultBackingUsdg === 0
                            ? "Vault LP Unseeded ($0.00)"
                            : "Live Capacity Reached ($0.00)"
                          : walletAddress
                            ? payAsset === "ETH"
                              ? `Buy ${liveTranche.symbol} (~$${clampedOrderUsd.toFixed(2)} / ${estimatedEthAmount ? estimatedEthAmount.toFixed(5) : "…"} ETH)`
                              : `Buy ${liveTranche.symbol} with $${clampedOrderUsd.toFixed(2)} USDG`
                            : "Connect 4663 Wallet to Buy"}
                    </button>

                    <div className="flex items-center justify-between pt-1 font-mono text-[10.5px] text-[#525866]">
                      <button
                        type="button"
                        onClick={() => void handleWatchToken()}
                        className="inline-flex items-center gap-1 text-[#7C69FF] hover:text-[#111318] font-semibold cursor-pointer"
                      >
                        <PlusCircle className="w-3.5 h-3.5" strokeWidth={1.75} />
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
                  on Uniswap V3 (no USDG LP at risk) for secondary DEX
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
          {!loading && tab === "write" && (
            <div className="border border-[#111318] bg-[#FFFFFF] p-4 space-y-3.5">
              {!liveTranche ? (
                <div className="font-mono text-[12px] text-[#525866]">
                  Deploy this tranche on the Create tab first before minting
                  self-backed slips.
                </div>
              ) : (
                <>
                  <div>
                    <div className="font-mono text-[11px] font-semibold uppercase text-[#111318]">
                      Mode B · Self-Backed Mint (100% Isolated USDG Collateral)
                    </div>
                    <p className="text-[12px] text-[#525866] mt-1">
                      Lock exact USDG max-payout collateral isolated from LP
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
                        ${estWriterCollateral.toFixed(2)} USDG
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
                        : "Connect 4663 Wallet to Mint"}
                  </button>
                </>
              )}
            </div>
          )}

          {/* TAB 3: MODE C — EXIT / EXERCISE / LP LIQUIDITY */}
          {!loading && tab === "manage" && (
            <div className="space-y-4">
              {liveTranche && (
                <div className="border border-[#111318] bg-[#FFFFFF] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold uppercase text-[#111318]">
                      {liveTranche.settled
                        ? "Exercise Settled Slips"
                        : "Early Cash-Out to USDG"}
                    </span>
                    <span className="font-mono text-[11px] text-[#7C69FF] font-semibold">
                      Bal:{" "}
                      {userSlipBal.formatted.toLocaleString("en-US", {
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>

                  {/* Live 4.0% Early Cash-Out Spread & Cooldown Info */}
                  {!liveTranche.settled && (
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
                  )}

                  {/* Active Cooldown Countdown Banner */}
                  {isCooldownActive && !liveTranche.settled && (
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

                  {onChainCashOutQuote &&
                    !liveTranche.settled &&
                    Number(cashOutInput) > 0 && (
                    <div className="border border-[#111318] bg-[#F2F3F5] p-2.5 space-y-1 font-mono text-[11px]">
                      <div className="flex justify-between">
                        <span className="text-[#525866]">Net USDG Out</span>
                        <span className="font-semibold text-[#0E9F6E]">
                          $
                          {Number(
                            formatUnits(onChainCashOutQuote.usdgOut, 6)
                          ).toFixed(4)}{" "}
                          USDG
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
                              onChainCashOutQuote.spreadUsdg +
                                onChainCashOutQuote.feeUsdg,
                              6
                            )
                          ).toFixed(4)}
                        </span>
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={
                      txPending || (!liveTranche.settled && isCooldownActive)
                    }
                    onClick={() => void handleCashOutOrExercise()}
                    className="w-full py-2.5 bg-[#111318] hover:bg-[#7C69FF] disabled:opacity-45 disabled:cursor-not-allowed text-[#FFFFFF] font-mono text-[11.5px] font-semibold uppercase tracking-[0.08em] cursor-pointer transition-colors"
                  >
                    {liveTranche.settled
                      ? `Exercise ${liveTranche.symbol}`
                      : isCooldownActive
                        ? `Cooldown Active (${formatCooldownRemaining(cooldownRemainingSec)})`
                        : `Cash Out ${liveTranche.symbol} for USDG`}
                  </button>
                </div>
              )}

              {/* LP Vault Liquidity Seed Box */}
              <div className="border border-[#111318] bg-[#FFFFFF] p-4 space-y-3">
                <div>
                  <div className="font-mono text-[11px] font-semibold uppercase text-[#111318]">
                    Supply Canonical Vault USDG Liquidity (LP)
                  </div>
                  <p className="text-[12px] text-[#525866] mt-1">
                    Deposit USDG into{" "}
                    <code className="font-mono text-[11px] text-[#111318]">
                      SlipsVault
                    </code>{" "}
                    to back canonical Mode A buys ({maxTrancheUtilPct}%
                    per-tranche cap · ${maxSingleBuyUsdg} max single order ·{" "}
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
                    Deposit USDG
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: PERMISSIONLESS CREATE TRANCHE & CALLDATA */}
          {!loading && tab === "create" && quoteData && (
            <div className="space-y-4">
              <div className="border border-[#111318] bg-[#FFFFFF] p-4 space-y-3">
                <div>
                  <div className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-[#9482FF] text-[#FFFFFF] font-mono text-[10px] font-semibold uppercase mb-1.5">
                    Self-Backed Mint (Mode B · Earn 25% USDG Fees)
                  </div>
                  <p className="text-[12px] text-[#525866] leading-relaxed">
                    Deploy{" "}
                    <strong className="text-[#111318]">
                      {quoteData.calldataPreview.args.symbol}
                    </strong>{" "}
                    permissionlessly through{" "}
                    <code className="font-mono text-[11px] text-[#111318]">
                      SlipsFactory.createTranche
                    </code>{" "}
                    on Robinhood Chain (4663). Custom strikes are{" "}
                    <strong className="text-[#111318]">
                      self-backed (isolated collateral)
                    </strong>{" "}
                    and never draw from the shared canonical LP vault. The
                    deploying wallet earns 25% of all USDG protocol fees on this
                    strike.
                  </p>
                </div>

                <div className="border border-[#111318] bg-[#F2F3F5] p-3 font-mono text-[11px] space-y-1 text-[#525866]">
                  <div className="flex justify-between gap-2">
                    <span>symbol:</span>
                    <span className="text-[#111318] font-semibold">
                      {quoteData.calldataPreview.args.symbol}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>underlying:</span>
                    <span className="text-[#111318] font-semibold truncate">
                      {quoteData.calldataPreview.args.underlying}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>strikeE8 / expiry:</span>
                    <span className="text-[#111318] font-semibold">
                      {quoteData.calldataPreview.args.strikeE8} /{" "}
                      {quoteData.calldataPreview.args.expiry}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>maxPayoutPerShareE6:</span>
                    <span className="text-[#111318] font-semibold">
                      {quoteData.calldataPreview.args.maxPayoutPerShareE6}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>initialMarkPriceE8:</span>
                    <span className="text-[#111318] font-semibold">
                      {quoteData.calldataPreview.args.initialMarkPriceE8}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={txPending}
                  onClick={() => void handleCreateTranche()}
                  className="w-full py-3 px-4 bg-[#B8F83B] hover:bg-[#CCFF66] disabled:opacity-50 border border-[#111318] font-mono text-[12px] font-semibold uppercase tracking-[0.08em] text-[#111318] cursor-pointer"
                >
                  {txPending
                    ? "Deploying OptionSlipERC20 on 4663…"
                    : walletAddress
                      ? `Deploy ${quoteData.calldataPreview.args.symbol} (Mode B)`
                      : "Connect 4663 Wallet & Deploy Strike"}
                </button>
              </div>

              {/* How Slips Trade Callout for Creators */}
              <div className="border border-[#111318] bg-[#FFFFFF] p-3.5 space-y-1.5">
                <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#7C69FF] font-semibold">
                  HOW CUSTOM STRIKES TRADE AFTER DEPLOYMENT
                </div>
                <p className="text-[11.5px] text-[#525866] leading-relaxed">
                  Custom strikes do not auto-create a Uniswap USDG pool. After
                  deploying, mint slips on the{" "}
                  <strong className="text-[#111318]">2. Mint (Mode B)</strong> tab
                  using isolated USDG collateral — then transfer them, sell
                  peer-to-peer, or list{" "}
                  <strong className="text-[#111318]">
                    single-sided slip asks
                  </strong>{" "}
                  on Uniswap V3 for secondary DEX liquidity without risking USDG
                  LP.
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
                      {truncateAddress(SLIPS_CONTRACTS.slipsFactory)} · Chain
                      4663
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyCalldata(quoteData.calldataPreview.calldata)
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
                    {quoteData.calldataPreview.calldata}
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
