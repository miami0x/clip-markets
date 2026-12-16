"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatUnits, parseEther, parseUnits } from "viem";
import {
  Check,
  Copy,
  ExternalLink,
  PlusCircle,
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
  fetchUserProtocolState,
  formatWalletError,
  quoteOnChainBuy,
  quoteOnChainCashOut,
  ROBINHOOD_EXPLORER_PUBLIC,
  truncateAddress,
  watchSlipAsset,
  type UserProtocolState,
} from "@/lib/wallet/robinhoodWallet";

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
}

type TradeTab = "buy" | "write" | "manage" | "create";

export function SlipsTradeDrawer({
  open,
  onClose,
  params,
  activeOnChainTranche = null,
  vaultSnapshot = null,
  walletAddress,
  onConnectWallet,
  onTxConfirmed,
}: SlipsTradeDrawerProps) {
  const [tab, setTab] = useState<TradeTab>("buy");
  const [payAsset, setPayAsset] = useState<"ETH" | "USDG">("ETH");
  const [ethInput, setEthInput] = useState<string>("0.0005");
  const [usdgInput, setUsdgInput] = useState<string>("0.25");
  const [writeSharesInput, setWriteSharesInput] = useState<string>("0.1");
  const [cashOutInput, setCashOutInput] = useState<string>("");
  const [lpDepositInput, setLpDepositInput] = useState<string>("5");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quoteData, setQuoteData] = useState<QuoteResponse | null>(null);
  const [userState, setUserState] = useState<UserProtocolState | null>(null);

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

  const refreshUserState = useCallback(async () => {
    if (!walletAddress) {
      setUserState(null);
      return;
    }
    try {
      const tranchesList = liveTranche
        ? [{ trancheId: liveTranche.trancheId, slipToken: liveTranche.slipToken }]
        : [];
      const st = await fetchUserProtocolState(walletAddress, tranchesList);
      setUserState(st);
    } catch {
      // Keep previous user state on transient RPC timeout
    }
  }, [walletAddress, liveTranche]);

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
          throw new Error(data.error || `Quote API returned HTTP ${res.status}`);
        }
        if (!cancelled) {
          const parsed = data as QuoteResponse;
          setQuoteData(parsed);
          const hasLive = Boolean(
            activeOnChainTranche ?? parsed.matchingOnChainTranche
          );
          setTab(hasLive ? "buy" : "create");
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
  }, [open, params, activeOnChainTranche, onClose]);

  useEffect(() => {
    if (!open || !walletAddress) return;
    let cancelled = false;
    void (async () => {
      try {
        const tranchesList = liveTranche
          ? [{ trancheId: liveTranche.trancheId, slipToken: liveTranche.slipToken }]
          : [];
        const st = await fetchUserProtocolState(walletAddress, tranchesList);
        if (!cancelled) setUserState(st);
      } catch {
        // Keep previous user state on transient RPC timeout
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, walletAddress, liveTranche]);

  // Live on-chain USDG buy quote from SlipsVault.quoteBuySlips
  useEffect(() => {
    if (!open || !liveTranche || payAsset !== "USDG") return;
    const parsedNum = Number(usdgInput);
    if (!Number.isFinite(parsedNum) || parsedNum <= 0) return;

    let cancelled = false;
    const run = async () => {
      try {
        const usdg6 = parseUnits(parsedNum.toFixed(6), 6);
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
  }, [open, liveTranche, payAsset, usdgInput, walletAddress]);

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
      // Clipboard blocked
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

      if (payAsset === "ETH") {
        const ethNum = Number(ethInput);
        if (!Number.isFinite(ethNum) || ethNum <= 0) {
          throw new Error("Enter a positive ETH amount.");
        }
        const ethWei = parseEther(ethInput.trim());
        setTxStep("Swapping ETH -> USDG & minting ERC-20 slips on Chain 4663…");
        const res = await buySlipsWithEth(liveTranche.trancheId, ethWei, BigInt(1), BigInt(1));
        setTxSuccess({
          label: `Purchased ${liveTranche.symbol} with ${ethInput} ETH`,
          txHash: res.txHash,
        });
      } else {
        const usdgNum = Number(usdgInput);
        if (!Number.isFinite(usdgNum) || usdgNum <= 0) {
          throw new Error("Enter a positive USDG amount.");
        }
        const usdg6 = parseUnits(usdgNum.toFixed(6), 6);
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
          label: `Purchased ${liveTranche.symbol} with $${usdgNum.toFixed(2)} USDG`,
          txHash: res.txHash,
          approvalTxHash: res.approvalTxHash,
        });
      }

      await refreshUserState();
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
      await refreshUserState();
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
      await refreshUserState();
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
      await refreshUserState();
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
              {liveTranche ? liveTranche.symbol : quoteData?.quote.slipTicker ?? "Slips Trade Desk"}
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
              { key: "write", label: "2. Write" },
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
                <div className="text-[9.5px] uppercase text-[#525866]">ETH (4663)</div>
                <div className="font-semibold text-[#111318]">
                  {userState.ethBalanceFormatted.toFixed(4)}
                </div>
              </div>
              <div className="border-l border-[#D6D9E0] pl-2.5">
                <div className="text-[9.5px] uppercase text-[#525866]">USDG Bal</div>
                <div className="font-semibold text-[#111318]">
                  ${userState.usdgBalanceFormatted.toFixed(2)}
                </div>
              </div>
              <div className="border-l border-[#D6D9E0] pl-2.5">
                <div className="text-[9.5px] uppercase text-[#525866]">Fee Tier</div>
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
                  <span className="font-mono text-[9.5px] px-1.5 py-0.5 bg-[#B8F83B] text-[#111318] font-semibold">
                    LIVE ON 4663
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
                    ${liveTranche.strikeUsd.toFixed(0)} · {liveTranche.expiryLabel}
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
                    Vault Avail. Liquidity
                  </div>
                  <div className="font-semibold text-[#7C69FF] mt-0.5">
                    $
                    {(vaultSnapshot?.availableLiquidityUsdg ?? 0).toFixed(2)}{" "}
                    USDG
                  </div>
                </div>
              </div>
            </div>
          )}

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
                <div className="text-[10.5px] text-[#525866]">{watchStatus}</div>
              )}
            </div>
          )}

          {/* TAB 1: MODE A — BUY SLIPS */}
          {!loading && tab === "buy" && (
            <div className="border border-[#111318] bg-[#FFFFFF] p-4 space-y-3.5">
              {!liveTranche ? (
                <div className="space-y-3 font-mono text-[12px]">
                  <p className="text-[#525866]">
                    No deployed on-chain tranche matches{" "}
                    <strong className="text-[#111318]">
                      {params.symbol} {params.side.toUpperCase()} ${params.strike}
                    </strong>{" "}
                    yet. Deploy it permissionlessly on Chain 4663 to earn 25% of
                    all USDG fees generated by this tranche.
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
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] font-semibold uppercase text-[#111318]">
                      Mode A · 1-Click Buy
                    </span>
                    <div className="inline-flex border border-[#111318] font-mono text-[10.5px] font-semibold">
                      <button
                        type="button"
                        onClick={() => setPayAsset("ETH")}
                        className={`px-2.5 py-1 cursor-pointer ${
                          payAsset === "ETH"
                            ? "bg-[#111318] text-[#B8F83B]"
                            : "bg-[#F2F3F5] text-[#525866]"
                        }`}
                      >
                        ETH (1-Tx)
                      </button>
                      <button
                        type="button"
                        onClick={() => setPayAsset("USDG")}
                        className={`px-2.5 py-1 border-l border-[#111318] cursor-pointer ${
                          payAsset === "USDG"
                            ? "bg-[#111318] text-[#B8F83B]"
                            : "bg-[#F2F3F5] text-[#525866]"
                        }`}
                      >
                        USDG
                      </button>
                    </div>
                  </div>

                  {payAsset === "ETH" ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between font-mono text-[10.5px] text-[#525866]">
                        <span>Pay in Native ETH (auto-swaps via SwapRouter02)</span>
                        <div className="flex gap-1">
                          {["0.0001", "0.0005", "0.002"].map((amt) => (
                            <button
                              key={amt}
                              type="button"
                              onClick={() => setEthInput(amt)}
                              className="px-1.5 py-0.5 border border-[#111318] bg-[#F2F3F5] hover:bg-[#B8F83B] text-[#111318] cursor-pointer"
                            >
                              {amt}
                            </button>
                          ))}
                        </div>
                      </div>
                      <input
                        type="number"
                        step="0.0001"
                        min="0.00001"
                        value={ethInput}
                        onChange={(e) => setEthInput(e.target.value)}
                        className="w-full h-10 px-3 border border-[#111318] bg-[#F2F3F5] focus:bg-[#FFFFFF] font-mono text-[14px] font-semibold text-[#111318] focus:outline-none"
                      />
                      <div className="font-mono text-[10.5px] text-[#525866] bg-[#F2F3F5] border border-[#111318] p-2.5">
                        Routes through{" "}
                        <code className="text-[#111318] font-semibold">
                          SwapRouter02 (0.01% WETH/USDG)
                        </code>{" "}
                        and mints{" "}
                        <strong className="text-[#111318]">
                          {liveTranche.symbol}
                        </strong>{" "}
                        straight to your wallet in a single transaction.
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between font-mono text-[10.5px] text-[#525866]">
                        <span>Pay in USDG (6 decimals)</span>
                        <div className="flex gap-1">
                          {["0.05", "0.10", "0.25"].map((amt) => (
                            <button
                              key={amt}
                              type="button"
                              onClick={() => setUsdgInput(amt)}
                              className="px-1.5 py-0.5 border border-[#111318] bg-[#F2F3F5] hover:bg-[#B8F83B] text-[#111318] cursor-pointer"
                            >
                              ${amt}
                            </button>
                          ))}
                        </div>
                      </div>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={usdgInput}
                        onChange={(e) => setUsdgInput(e.target.value)}
                        className="w-full h-10 px-3 border border-[#111318] bg-[#F2F3F5] focus:bg-[#FFFFFF] font-mono text-[14px] font-semibold text-[#111318] focus:outline-none"
                      />
                      {onChainBuyQuote && (
                        <div className="border border-[#111318] bg-[#F2F3F5] p-2.5 space-y-1 font-mono text-[11px]">
                          <div className="flex justify-between">
                            <span className="text-[#525866]">Est. Slips Out</span>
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
                              ).toFixed(5)}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-[#525866]">
                              Vault Reserve Required
                            </span>
                            <span className="font-semibold text-[#111318]">
                              $
                              {Number(
                                formatUnits(onChainBuyQuote.reserveNeeded, 6)
                              ).toFixed(4)}{" "}
                              USDG
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={txPending}
                    onClick={() => void handleBuySlips()}
                    className="w-full py-3 px-4 bg-[#B8F83B] hover:bg-[#CCFF66] disabled:opacity-50 border border-[#111318] font-mono text-[12px] font-semibold uppercase tracking-[0.08em] text-[#111318] cursor-pointer"
                  >
                    {txPending
                      ? "Broadcasting on Chain 4663…"
                      : walletAddress
                        ? payAsset === "ETH"
                          ? `Buy ${liveTranche.symbol} with ${ethInput} ETH`
                          : `Buy ${liveTranche.symbol} with $${usdgInput} USDG`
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
                      Get up to 50% Fee Discount →
                    </Link>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 2: MODE B — WRITER MINT (100% ISOLATED COLLATERAL) */}
          {!loading && tab === "write" && (
            <div className="border border-[#111318] bg-[#FFFFFF] p-4 space-y-3.5">
              {!liveTranche ? (
                <div className="font-mono text-[12px] text-[#525866]">
                  Deploy this tranche on the Create tab first before minting
                  writer-collateralized slips.
                </div>
              ) : (
                <>
                  <div>
                    <div className="font-mono text-[11px] font-semibold uppercase text-[#111318]">
                      Mode B · Writer Mint (100% Isolated USDG Collateral)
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
                      ? "Minting Writer Slips…"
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
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] font-semibold uppercase text-[#111318]">
                      {liveTranche.settled
                        ? "Exercise Settled Slips"
                        : "Early Cash-Out to USDG"}
                    </span>
                    <span className="font-mono text-[11px] text-[#7C69FF] font-semibold">
                      Bal: {userSlipBal.formatted.toLocaleString("en-US", { maximumFractionDigits: 2 })}
                    </span>
                  </div>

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

                  {onChainCashOutQuote && !liveTranche.settled && (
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
                        <span className="text-[#525866]">Spread + Fee</span>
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
                    disabled={txPending}
                    onClick={() => void handleCashOutOrExercise()}
                    className="w-full py-2.5 bg-[#111318] hover:bg-[#7C69FF] disabled:opacity-50 text-[#FFFFFF] font-mono text-[11.5px] font-semibold uppercase tracking-[0.08em] cursor-pointer transition-colors"
                  >
                    {liveTranche.settled
                      ? `Exercise ${liveTranche.symbol}`
                      : `Cash Out ${liveTranche.symbol} for USDG`}
                  </button>
                </div>
              )}

              {/* LP Vault Liquidity Seed Box */}
              <div className="border border-[#111318] bg-[#FFFFFF] p-4 space-y-3">
                <div>
                  <div className="font-mono text-[11px] font-semibold uppercase text-[#111318]">
                    Supply Vault USDG Liquidity (LP)
                  </div>
                  <p className="text-[12px] text-[#525866] mt-1">
                    Deposit USDG into{" "}
                    <code className="font-mono text-[11px] text-[#111318]">
                      SlipsVault
                    </code>{" "}
                    to back retail Mode A buys and capture option premiums &amp;
                    cash-out spreads.
                  </p>
                </div>
                <div className="flex gap-2">
                  <input
                    type="number"
                    step="1"
                    min="0.1"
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
                  <div className="font-mono text-[11px] font-semibold uppercase text-[#7C69FF]">
                    Permissionless Factory · Earn 25% of USDG Fees
                  </div>
                  <p className="text-[12px] text-[#525866] mt-1">
                    Deploy{" "}
                    <strong className="text-[#111318]">
                      {quoteData.calldataPreview.args.symbol}
                    </strong>{" "}
                    directly through{" "}
                    <code className="font-mono text-[11px] text-[#111318]">
                      SlipsFactory.createTranche
                    </code>{" "}
                    on Robinhood Chain (4663). The deploying wallet is recorded
                    as creator and earns 25% of all protocol fees on this
                    tranche.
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
                      ? `Deploy ${quoteData.calldataPreview.args.symbol} on Chain 4663`
                      : "Connect 4663 Wallet & Deploy Tranche"}
                </button>
              </div>

              {/* Raw Calldata Inspector */}
              <div className="border border-[#111318] bg-[#FFFFFF]">
                <div className="flex items-center justify-between px-3.5 py-2 border-b border-[#111318] bg-[#F2F3F5]">
                  <div>
                    <div className="font-mono text-[11px] font-semibold text-[#111318]">
                      SlipsFactory.createTranche(...)
                    </div>
                    <div className="font-mono text-[10px] text-[#525866]">
                      {truncateAddress(SLIPS_CONTRACTS.slipsFactory)} · Chain 4663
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
                        <Check className="w-3 h-3 text-[#0E9F6E]" strokeWidth={2} />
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
