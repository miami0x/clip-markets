"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { parseUnits } from "viem";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Copy,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { SLIPS_CONTRACTS } from "@/lib/contracts/abis";
import type { ChainStatus, VaultProtocolSnapshot } from "@/lib/protocol/types";
import {
  approveAndDepositVaultLiquidity,
  claimCreatorFees,
  claimStakingYield,
  connectRobinhoodWallet,
  disconnectRobinhoodWallet,
  fetchUserProtocolState,
  formatWalletError,
  getEthereumProvider,
  restoreConnectedWallet,
  ROBINHOOD_EXPLORER_PUBLIC,
  stakeSlipsToken,
  truncateAddress,
  unstakeSlipsToken,
  type UserProtocolState,
} from "@/lib/wallet/robinhoodWallet";
import { SLIPS_GITHUB_URL } from "@/lib/siteConfig";
import { Odometer } from "@/components/motion/Odometer";
import { TopbarSocialCluster } from "@/components/TopbarSocialCluster";
import { WalletConnectControl } from "@/components/WalletConnectControl";

interface StakeAppProps {
  initialChainStatus: ChainStatus | null;
  initialVaultSnapshot: VaultProtocolSnapshot | null;
}

function formatUsdg(val: number): string {
  if (val >= 1_000) {
    return `$${val.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  }
  if (val >= 1) return `$${val.toFixed(2)}`;
  if (val === 0) return "$0.00";
  return `$${val.toFixed(6)}`;
}

function formatCompactTierTokens(val: number): string {
  if (val >= 1_000_000) {
    const m = val / 1_000_000;
    return Number.isInteger(m) ? `${m}M` : `${m.toFixed(1)}M`;
  }
  if (val >= 1_000) {
    const k = val / 1_000;
    return Number.isInteger(k) ? `${k}K` : `${k.toFixed(1)}K`;
  }
  return val.toLocaleString("en-US");
}

export function StakeApp({
  initialChainStatus,
  initialVaultSnapshot,
}: StakeAppProps) {
  const [chainStatus, setChainStatus] = useState<ChainStatus | null>(
    initialChainStatus
  );
  const [snapshot, setSnapshot] = useState<VaultProtocolSnapshot | null>(
    initialVaultSnapshot
  );
  const [refreshing, setRefreshing] = useState(false);

  const [walletAddress, setWalletAddress] = useState<`0x${string}` | null>(null);
  const [walletName, setWalletName] = useState<string | null>(null);
  const [walletConnecting, setWalletConnecting] = useState(false);
  const [walletNotice, setWalletNotice] = useState<string | null>(null);
  const [userState, setUserState] = useState<UserProtocolState | null>(null);

  const [stakeTab, setStakeTab] = useState<"stake" | "unstake">("stake");
  const [amountInput, setAmountInput] = useState<string>("1000000");
  const [lpInput, setLpInput] = useState<string>("100");

  const [txPending, setTxPending] = useState(false);
  const [txStatus, setTxStatus] = useState<string | null>(null);
  const [txError, setTxError] = useState<string | null>(null);
  const [txSuccess, setTxSuccess] = useState<{
    label: string;
    txHash: `0x${string}`;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const refreshAll = useCallback(
    async (showSpinner = false) => {
      if (showSpinner) setRefreshing(true);
      try {
        const res = await fetch("/api/staking", { cache: "no-store" });
        if (res.ok) {
          const data = (await res.json()) as {
            chainStatus?: ChainStatus;
            vaultSnapshot?: VaultProtocolSnapshot | null;
          };
          if (data.chainStatus) setChainStatus(data.chainStatus);
          if (data.vaultSnapshot !== undefined) setSnapshot(data.vaultSnapshot);
        }
        if (walletAddress) {
          const st = await fetchUserProtocolState(walletAddress, []);
          setUserState(st);
        }
      } catch {
        // Keep last state
      } finally {
        if (showSpinner) setRefreshing(false);
      }
    },
    [walletAddress]
  );

  useEffect(() => {
    const interval = setInterval(() => {
      void refreshAll(false);
    }, 22_000);
    return () => clearInterval(interval);
  }, [refreshAll]);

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
      if (!next) {
        setWalletName(null);
        setUserState(null);
      }
    };
    provider.on("accountsChanged", onAccountsChanged);
    return () => {
      provider.removeListener?.("accountsChanged", onAccountsChanged);
    };
  }, [walletAddress]);

  useEffect(() => {
    if (!walletAddress) return;
    let cancelled = false;
    void (async () => {
      try {
        const st = await fetchUserProtocolState(walletAddress, []);
        if (!cancelled) setUserState(st);
      } catch {
        // Ignore transient read error
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [walletAddress]);

  const handleConnectWallet = useCallback(
    async (preferredRdns?: string): Promise<`0x${string}` | null> => {
      setWalletNotice(null);
      setWalletConnecting(true);
      try {
        const res = await connectRobinhoodWallet(preferredRdns);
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
    disconnectRobinhoodWallet();
    setWalletAddress(null);
    setWalletName(null);
    setUserState(null);
    setWalletNotice(null);
  }, []);

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Copy unavailable
    }
  };

  const tokenBound = Boolean(snapshot?.stakingToken);
  const tiers = snapshot?.discountTiers ?? [
    {
      minStakeTokens: 1_000_000,
      minStakeRaw: "1000000000000000000000000",
      discountPct: 15,
    },
    {
      minStakeTokens: 5_000_000,
      minStakeRaw: "5000000000000000000000000",
      discountPct: 30,
    },
    {
      minStakeTokens: 10_000_000,
      minStakeRaw: "10000000000000000000000000",
      discountPct: 50,
    },
  ];

  const activeDiscount = userState?.feeDiscountPct ?? 0;
  const baseFeePct = (snapshot?.protocolFeeBps ?? 40) / 100;
  const effectiveFeePct = baseFeePct * (1 - activeDiscount / 100);
  const perTrancheCapPct = Math.round(
    (snapshot?.maxTrancheUtilizationBps ?? 3500) / 100
  );
  const maxSingleBuyUsd = snapshot?.maxSingleBuyUsdg ?? 50;
  const cashOutSpreadPct = (snapshot?.cashOutSpreadBps ?? 400) / 100;
  const activeCanonicalCount = snapshot?.activeTrancheCount ?? 5;

  const runTx = async (
    label: string,
    stepMsg: string,
    fn: () => Promise<{ txHash: `0x${string}` }>
  ) => {
    setTxPending(true);
    setTxStatus(stepMsg);
    setTxError(null);
    setTxSuccess(null);
    try {
      const acct = walletAddress ?? (await handleConnectWallet());
      if (!acct) {
        setTxPending(false);
        setTxStatus(null);
        return;
      }
      const res = await fn();
      setTxSuccess({ label, txHash: res.txHash });
      await refreshAll(false);
    } catch (err) {
      setTxError(formatWalletError(err));
    } finally {
      setTxPending(false);
      setTxStatus(null);
    }
  };

  const handleStakeOrUnstake = () => {
    const num = Number(amountInput);
    if (!Number.isFinite(num) || num <= 0) {
      setTxError("Enter a positive token amount.");
      return;
    }
    const amt18 = parseUnits(num.toFixed(6), 18);
    if (stakeTab === "stake") {
      void runTx(
        `Staked ${num.toLocaleString("en-US")} tokens on SlipsStaking`,
        "Approving staking token & depositing into SlipsStaking…",
        () => stakeSlipsToken(amt18)
      );
    } else {
      void runTx(
        `Unstaked ${num.toLocaleString("en-US")} tokens (zero lockup)`,
        "Withdrawing staked tokens from SlipsStaking…",
        () => unstakeSlipsToken(amt18)
      );
    }
  };

  const handleClaimYield = () => {
    void runTx(
      "Claimed real USDG staking yield",
      "Claiming accrued USDG from SlipsStaking…",
      () => claimStakingYield()
    );
  };

  const handleClaimCreatorFees = () => {
    void runTx(
      "Claimed tranche creator USDG fees",
      "Claiming 25% tranche creator fees from SlipsVault…",
      () => claimCreatorFees()
    );
  };

  const handleDepositLp = () => {
    const num = Number(lpInput);
    if (!Number.isFinite(num) || num <= 0) {
      setTxError("Enter a positive USDG deposit amount.");
      return;
    }
    const usdg6 = parseUnits(num.toFixed(6), 6);
    void runTx(
      `Deposited $${num.toFixed(2)} USDG LP liquidity into SlipsVault`,
      "Approving USDG & minting LP vault shares…",
      () => approveAndDepositVaultLiquidity(usdg6)
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F2F3F5] text-[#111318]">
      {/* Header */}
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
              href="/desk"
              className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#111318] hover:text-[#7C69FF] font-semibold"
            >
              Desk
            </Link>
            <Link
              href="/docs"
              className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#111318] hover:text-[#7C69FF] font-semibold"
            >
              Docs
            </Link>
            <span className="hidden md:inline font-mono text-[11px] uppercase tracking-[0.12em] px-2 py-0.5 bg-[#B8F83B] border border-[#111318] font-semibold">
              STAKE &amp; YIELD
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {chainStatus && (
              <a
                href={`${chainStatus.explorerBaseUrl}/block/${chainStatus.blockNumber}`}
                target="_blank"
                rel="noopener noreferrer"
                className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-[#111318] bg-[#F2F3F5] hover:border-[#7C69FF] font-mono text-[11px] text-[#111318]"
              >
                <span className="w-2 h-2 bg-[#0E9F6E]" />
                <span>
                  4663 · #{chainStatus.blockNumber.toLocaleString("en-US")}
                </span>
              </a>
            )}
            <TopbarSocialCluster variant="header" />
            <WalletConnectControl
              walletAddress={walletAddress}
              walletName={walletName}
              connecting={walletConnecting}
              onConnect={handleConnectWallet}
              onDisconnect={handleDisconnectWallet}
              connectLabel="Connect 4663"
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
        {/* Periwinkle Gradient Subheader */}
        <section className="border-b border-[#111318] bg-gradient-to-r from-[#9482FF] to-[#7BA8FF] text-[#FFFFFF]">
          <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#B8F83B] font-semibold">
                ROBINHOOD CHAIN 4663 · 75% REAL USDG PROTOCOL FEES · ZERO LOCKUP
              </div>
              <h1 className="font-pixel text-[24px] sm:text-[34px] leading-tight uppercase mt-1">
                STAKING YIELD &amp; FEE DISCOUNTS
              </h1>
              <p className="font-mono text-[12px] text-[#FFFFFF]/90 mt-1.5 max-w-[660px]">
                Every option buy, writer mint, cash-out, and exercise on
                SlipsVault routes 75% of protocol fees directly into SlipsStaking
                in real 6-decimal USDG and 25% to tranche creators.
              </p>
            </div>

            <button
              type="button"
              onClick={() => void refreshAll(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#FFFFFF] text-[#111318] border border-[#111318] hover:bg-[#B8F83B] font-mono text-[11px] font-semibold uppercase cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`}
                strokeWidth={1.75}
              />
              SYNC 4663
            </button>
          </div>
        </section>

        {/* Top 4 Live Metric Cards */}
        <section className="py-6">
          <div className="max-w-[1320px] mx-auto px-4 sm:px-6 space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="border-2 border-[#111318] bg-[#FFFFFF] p-4 shadow-[4px_4px_0px_#111318]">
                <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#525866]">
                  Cumulative USDG Fees
                </div>
                <div className="font-mono text-[22px] font-semibold text-[#0E9F6E] mt-1">
                  <Odometer
                    value={formatUsdg(snapshot?.totalFeesDistributedUsdg ?? 0)}
                  />
                </div>
                <div className="font-mono text-[10px] text-[#525866] mt-1">
                  75% fee share to SlipsStaking
                </div>
              </div>

              <div className="border-2 border-[#111318] bg-[#FFFFFF] p-4 shadow-[4px_4px_0px_#111318]">
                <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#525866]">
                  Accrued Pool (USDG)
                </div>
                <div className="font-mono text-[22px] font-semibold text-[#7C69FF] mt-1">
                  <Odometer
                    value={formatUsdg(snapshot?.undistributedRewardsUsdg ?? 0)}
                  />
                </div>
                <div className="font-mono text-[10px] text-[#525866] mt-1">
                  Drips over{" "}
                  {Math.round((snapshot?.dripDurationSec ?? 604800) / 86400)}D
                  once staked
                </div>
              </div>

              <div className="border-2 border-[#111318] bg-[#FFFFFF] p-4 shadow-[4px_4px_0px_#111318]">
                <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#525866]">
                  SlipsVault TVL (USDG)
                </div>
                <div className="font-mono text-[22px] font-semibold text-[#111318] mt-1">
                  <Odometer
                    value={formatUsdg(snapshot?.vaultBackingUsdg ?? 0)}
                  />
                </div>
                <div className="font-mono text-[10px] text-[#525866] mt-1">
                  Avail: {formatUsdg(snapshot?.availableLiquidityUsdg ?? 0)}
                </div>
              </div>

              <div className="border-2 border-[#111318] bg-[#FFFFFF] p-4 shadow-[4px_4px_0px_#111318]">
                <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#525866]">
                  Your Active Fee Rate
                </div>
                <div className="font-mono text-[22px] font-semibold text-[#111318] mt-1">
                  {effectiveFeePct.toFixed(2)}%
                </div>
                <div className="font-mono text-[10px] text-[#0E9F6E] font-semibold mt-1">
                  {activeDiscount > 0
                    ? `${activeDiscount}% Staker Discount Active`
                    : "Up to 50% Discount Available"}
                </div>
              </div>
            </div>

            {/* TX Feedback */}
            {txPending && txStatus && (
              <div className="border border-[#7C69FF] bg-[#F5F3FF] px-4 py-3 font-mono text-[12px] text-[#111318]">
                {txStatus}
              </div>
            )}
            {txError && (
              <div className="border border-[#D93838] bg-[#FCECEC] px-4 py-3 font-mono text-[12px] text-[#D93838]">
                {txError}
              </div>
            )}
            {txSuccess && (
              <div className="border-2 border-[#111318] bg-[#E6F7F0] px-4 py-3 flex flex-wrap items-center justify-between gap-2 font-mono text-[12px]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#0E9F6E]">
                  <ShieldCheck className="w-4 h-4" strokeWidth={2} />
                  {txSuccess.label}
                </span>
                <a
                  href={`${ROBINHOOD_EXPLORER_PUBLIC}/tx/${txSuccess.txHash}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#111318] underline font-semibold"
                >
                  View Tx on Blockscout
                  <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.75} />
                </a>
              </div>
            )}

            {/* Main 12-Col Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* LEFT 7 COLS: Tiers + Creator Fees + Verified Contract Info */}
              <div className="lg:col-span-7 space-y-5">
                {/* Discount Tiers Table */}
                <div className="border-2 border-[#111318] bg-[#FFFFFF] shadow-[4px_4px_0px_#111318]">
                  <div className="px-4 py-3 border-b border-[#111318] bg-[#111318] text-[#FFFFFF] flex items-center justify-between">
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#B8F83B]">
                        ON-CHAIN AUTOMATIC DISCOUNTS · 1M / 5M / 10M LADDER
                      </div>
                      <h2 className="font-pixel text-[16px] uppercase mt-0.5">
                        Fee Discount Tiers (Max 50%)
                      </h2>
                    </div>
                    <span className="font-mono text-[10.5px] px-2 py-0.5 bg-[#9482FF] text-[#FFFFFF] font-semibold">
                      BASE {baseFeePct.toFixed(2)}%
                    </span>
                  </div>

                  <div className="divide-y divide-[#111318] font-mono text-[12px]">
                    {tiers.map((tier, idx) => {
                      const eff = baseFeePct * (1 - tier.discountPct / 100);
                      const unlocked =
                        (userState?.stakedBalanceFormatted ?? 0) >=
                        tier.minStakeTokens;
                      return (
                        <div
                          key={tier.minStakeRaw}
                          className={`px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 ${
                            unlocked ? "bg-[#B8F83B]/25" : "bg-[#FFFFFF]"
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <span className="px-2 py-0.5 border border-[#111318] bg-[#F2F3F5] text-[10.5px] font-semibold">
                              TIER 0{idx + 1}
                            </span>
                            <div>
                              <div className="font-semibold text-[#111318]">
                                ≥ {formatCompactTierTokens(tier.minStakeTokens)}{" "}
                                Staked{" "}
                                <span className="font-normal text-[10.5px] text-[#525866]">
                                  ({tier.minStakeTokens.toLocaleString("en-US")})
                                </span>
                              </div>
                              <div className="text-[10.5px] text-[#525866]">
                                Effective protocol fee: {eff.toFixed(2)}%
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="px-2.5 py-1 border border-[#111318] bg-[#B8F83B] text-[#111318] font-semibold">
                              {tier.discountPct}% OFF FEES
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Tranche Creator Fees (25% Cut) */}
                <div className="border border-[#111318] bg-[#FFFFFF] p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#7C69FF] font-semibold">
                        PERMISSIONLESS CREATOR REWARDS · 25% USDG CUT
                      </div>
                      <h3 className="font-pixel text-[17px] text-[#111318] uppercase mt-0.5">
                        Claimable Creator Fees
                      </h3>
                    </div>
                    <div className="font-mono text-[18px] font-semibold text-[#0E9F6E]">
                      {formatUsdg(userState?.claimableCreatorFeesUsd ?? 0)}
                    </div>
                  </div>
                  <p className="text-[13px] text-[#525866] leading-relaxed">
                    Anyone who deploys an{" "}
                    <code className="font-mono text-[11.5px] text-[#111318]">
                      OptionSlipERC20
                    </code>{" "}
                    tranche via{" "}
                    <code className="font-mono text-[11.5px] text-[#111318]">
                      SlipsFactory.createTranche
                    </code>{" "}
                    automatically earns 25% of every USDG protocol fee generated
                    by that tranche.
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={
                        txPending ||
                        (userState?.claimableCreatorFeesRaw ?? BigInt(0)) ===
                          BigInt(0)
                      }
                      onClick={handleClaimCreatorFees}
                      className="px-4 py-2 bg-[#111318] hover:bg-[#7C69FF] disabled:opacity-40 text-[#FFFFFF] font-mono text-[11px] font-semibold uppercase tracking-[0.08em] cursor-pointer transition-colors"
                    >
                      Claim Creator USDG
                    </button>
                    <Link
                      href="/desk"
                      className="inline-flex items-center gap-1 px-3.5 py-2 border border-[#111318] bg-[#F2F3F5] hover:bg-[#B8F83B] font-mono text-[11px] font-semibold uppercase text-[#111318]"
                    >
                      Deploy a Tranche on /desk
                      <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                    </Link>
                  </div>
                </div>

                {/* Verified Staking Contract Info */}
                <div className="border border-[#111318] bg-[#FFFFFF] p-4 space-y-2 font-mono text-[11px]">
                  <div className="text-[10px] uppercase tracking-[0.12em] text-[#525866] font-semibold">
                    VERIFIED 4663 STAKING &amp; REWARD CONTRACTS
                  </div>
                  {[
                    {
                      key: "staking",
                      label: "SlipsStaking",
                      addr: SLIPS_CONTRACTS.slipsStaking,
                    },
                    {
                      key: "usdg",
                      label: "USDG (6 dec)",
                      addr: SLIPS_CONTRACTS.usdg,
                    },
                    {
                      key: "vault",
                      label: "SlipsVault",
                      addr: SLIPS_CONTRACTS.slipsVault,
                    },
                  ].map((row) => (
                    <div
                      key={row.key}
                      className="flex flex-wrap items-center justify-between gap-2 border border-[#111318] bg-[#F2F3F5] px-3 py-2"
                    >
                      <span className="font-semibold text-[#111318]">
                        {row.label}:{" "}
                        <span className="font-normal text-[#525866]">
                          {truncateAddress(row.addr)}
                        </span>
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopy(row.key, row.addr)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 border border-[#111318] bg-[#FFFFFF] hover:bg-[#B8F83B] text-[10px] font-semibold cursor-pointer"
                        >
                          {copiedKey === row.key ? (
                            <Check className="w-3 h-3 text-[#0E9F6E]" strokeWidth={2} />
                          ) : (
                            <Copy className="w-3 h-3" strokeWidth={1.5} />
                          )}
                          {copiedKey === row.key ? "Copied" : "Copy"}
                        </button>
                        <a
                          href={`${ROBINHOOD_EXPLORER_PUBLIC}/address/${row.addr}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-[#7C69FF] hover:text-[#111318] font-semibold"
                        >
                          Blockscout
                          <ArrowUpRight className="w-3 h-3" strokeWidth={1.75} />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* RIGHT 5 COLS: Interactive Stake / Claim / LP Panel */}
              <div className="lg:col-span-5 space-y-5 lg:sticky lg:top-[72px]">
                {/* Staking Action Panel */}
                <div className="border-2 border-[#111318] bg-[#FFFFFF] shadow-[4px_4px_0px_#111318]">
                  <div className="px-4 py-3 border-b border-[#111318] bg-[#111318] text-[#FFFFFF] flex items-center justify-between">
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#B8F83B]">
                        O(1) 1E36 ACCUMULATOR · ZERO LOCKUP
                      </div>
                      <h2 className="font-pixel text-[17px] uppercase mt-0.5">
                        Stake &amp; Claim USDG
                      </h2>
                    </div>
                    <span className="font-mono text-[10px] px-2 py-0.5 bg-[#B8F83B] text-[#111318] font-semibold">
                      {tokenBound ? "LIVE" : "ACCRUING"}
                    </span>
                  </div>

                  <div className="p-4 space-y-4">
                    {/* User Staking Position Readout */}
                    <div className="grid grid-cols-2 border border-[#111318] divide-x divide-[#111318] bg-[#F2F3F5] font-mono">
                      <div className="p-3">
                        <div className="text-[9.5px] uppercase text-[#525866]">
                          Your Staked
                        </div>
                        <div className="text-[16px] font-semibold text-[#111318] mt-0.5">
                          {(userState?.stakedBalanceFormatted ?? 0).toLocaleString(
                            "en-US",
                            { maximumFractionDigits: 2 }
                          )}
                        </div>
                      </div>
                      <div className="p-3">
                        <div className="text-[9.5px] uppercase text-[#525866]">
                          Claimable USDG
                        </div>
                        <div className="text-[16px] font-semibold text-[#0E9F6E] mt-0.5">
                          {formatUsdg(userState?.earnedUsdgFormatted ?? 0)}
                        </div>
                      </div>
                    </div>

                    {!tokenBound ? (
                      <div className="border border-[#7C69FF] bg-[#F5F3FF] p-3.5 space-y-2 font-mono text-[11.5px]">
                        <div className="font-semibold text-[#7C69FF] uppercase">
                          Day-1 Real USDG Fee Accumulation Active
                        </div>
                        <p className="text-[#525866] leading-relaxed">
                          <code className="text-[#111318] font-semibold">
                            SlipsStaking
                          </code>{" "}
                          is live on Robinhood Chain (4663) and currently parking
                          75% of all real USDG fees (
                          <strong className="text-[#111318]">
                            {formatUsdg(snapshot?.undistributedRewardsUsdg ?? 0)}
                          </strong>{" "}
                          accrued so far) into{" "}
                          <code className="text-[#111318] font-semibold">
                            undistributedRewards
                          </code>
                          . Once the governance token is bound via one-time{" "}
                          <code className="text-[#111318] font-semibold">
                            bindStakingToken
                          </code>
                          , parked USDG streams automatically over 7 days to
                          stakers.
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-2 border border-[#111318] font-mono text-[11px] font-semibold uppercase">
                          <button
                            type="button"
                            onClick={() => setStakeTab("stake")}
                            className={`py-2 cursor-pointer ${
                              stakeTab === "stake"
                                ? "bg-[#111318] text-[#B8F83B]"
                                : "bg-[#F2F3F5] text-[#525866]"
                            }`}
                          >
                            Stake
                          </button>
                          <button
                            type="button"
                            onClick={() => setStakeTab("unstake")}
                            className={`py-2 border-l border-[#111318] cursor-pointer ${
                              stakeTab === "unstake"
                                ? "bg-[#111318] text-[#B8F83B]"
                                : "bg-[#F2F3F5] text-[#525866]"
                            }`}
                          >
                            Unstake (0 Lock)
                          </button>
                        </div>

                        <div>
                          <div className="flex justify-between font-mono text-[10.5px] text-[#525866] mb-1">
                            <span>Amount</span>
                            <span>
                              Wallet:{" "}
                              {(
                                userState?.stakingTokenBalanceFormatted ?? 0
                              ).toLocaleString("en-US", {
                                maximumFractionDigits: 2,
                              })}
                            </span>
                          </div>
                          <input
                            type="number"
                            min="1"
                            step="100"
                            value={amountInput}
                            onChange={(e) => setAmountInput(e.target.value)}
                            className="w-full h-10 px-3 border border-[#111318] bg-[#F2F3F5] focus:bg-[#FFFFFF] font-mono text-[14px] font-semibold text-[#111318] focus:outline-none"
                          />
                        </div>

                        <button
                          type="button"
                          disabled={txPending}
                          onClick={handleStakeOrUnstake}
                          className="w-full py-3 bg-[#B8F83B] hover:bg-[#CCFF66] disabled:opacity-50 border border-[#111318] font-mono text-[12px] font-semibold uppercase tracking-[0.08em] text-[#111318] cursor-pointer"
                        >
                          {stakeTab === "stake"
                            ? "Approve & Stake"
                            : "Unstake Immediately"}
                        </button>

                        <button
                          type="button"
                          disabled={
                            txPending ||
                            (userState?.earnedUsdgRaw ?? BigInt(0)) ===
                              BigInt(0)
                          }
                          onClick={handleClaimYield}
                          className="w-full py-2.5 bg-[#111318] hover:bg-[#7C69FF] disabled:opacity-40 text-[#FFFFFF] font-mono text-[11.5px] font-semibold uppercase tracking-[0.08em] cursor-pointer transition-colors"
                        >
                          Claim {formatUsdg(userState?.earnedUsdgFormatted ?? 0)}{" "}
                          USDG Yield
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Live Vault LP Liquidity Yield Box (Active Day-1) */}
                <div className="border-2 border-[#111318] bg-[#FFFFFF] p-4 space-y-3.5 shadow-[4px_4px_0px_#111318]">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#0E9F6E] font-semibold">
                        LIVE TODAY · SLIPSVAULT CANONICAL LP
                      </div>
                      <h3 className="font-pixel text-[16px] uppercase text-[#111318] mt-0.5">
                        Vault LP Liquidity
                      </h3>
                    </div>
                    <span className="px-2 py-0.5 border border-[#111318] bg-[#B8F83B] font-mono text-[10px] font-semibold uppercase text-[#111318]">
                      {activeCanonicalCount} CANONICAL
                    </span>
                  </div>

                  <p className="text-[12.5px] text-[#525866] leading-relaxed">
                    Deposit USDG into{" "}
                    <code className="font-mono text-[11px] text-[#111318]">
                      SlipsVault
                    </code>{" "}
                    to back canonical option buys and capture option premiums +{" "}
                    {cashOutSpreadPct.toFixed(1)}% early cash-out spreads.
                    Permissionless Mode B strikes never touch LP reserves.
                  </p>

                  {/* 6 Live Vault LP Metrics */}
                  <div className="grid grid-cols-2 border border-[#111318] divide-x divide-y divide-[#111318] bg-[#F2F3F5] font-mono text-[11px]">
                    <div className="p-2.5">
                      <div className="text-[9px] uppercase text-[#525866]">
                        Total Vault Backing
                      </div>
                      <div className="font-semibold text-[#111318] text-[13px] mt-0.5">
                        {formatUsdg(snapshot?.vaultBackingUsdg ?? 0)}
                      </div>
                    </div>
                    <div className="p-2.5">
                      <div className="text-[9px] uppercase text-[#525866]">
                        Available Free LP
                      </div>
                      <div className="font-semibold text-[#0E9F6E] text-[13px] mt-0.5">
                        {formatUsdg(snapshot?.availableLiquidityUsdg ?? 0)}
                      </div>
                    </div>
                    <div className="p-2.5">
                      <div className="text-[9px] uppercase text-[#525866]">
                        Reserved for Open Slips
                      </div>
                      <div className="font-semibold text-[#111318] text-[13px] mt-0.5">
                        {formatUsdg(snapshot?.totalVaultReservedUsdg ?? 0)}
                      </div>
                    </div>
                    <div className="p-2.5">
                      <div className="text-[9px] uppercase text-[#525866]">
                        Per-Tranche Cap
                      </div>
                      <div className="font-semibold text-[#7C69FF] text-[13px] mt-0.5">
                        {perTrancheCapPct}% Max Util.
                      </div>
                    </div>
                    <div className="p-2.5">
                      <div className="text-[9px] uppercase text-[#525866]">
                        Max Single Buy
                      </div>
                      <div className="font-semibold text-[#111318] text-[13px] mt-0.5">
                        ${maxSingleBuyUsd.toFixed(0)} USDG
                      </div>
                    </div>
                    <div className="p-2.5">
                      <div className="text-[9px] uppercase text-[#525866]">
                        Active Canonical Tranches
                      </div>
                      <div className="font-semibold text-[#111318] text-[13px] mt-0.5">
                        {activeCanonicalCount} Live on 4663
                      </div>
                    </div>
                  </div>

                  {/* Quick-Snap USDG Deposit Presets */}
                  <div className="grid grid-cols-4 gap-1.5 font-mono text-[10.5px] font-semibold">
                    {["50", "100", "500", "1000"].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setLpInput(preset)}
                        className={`py-1 border border-[#111318] cursor-pointer ${
                          lpInput === preset
                            ? "bg-[#111318] text-[#B8F83B]"
                            : "bg-[#F2F3F5] hover:bg-[#B8F83B] text-[#111318]"
                        }`}
                      >
                        ${Number(preset).toLocaleString("en-US")}
                      </button>
                    ))}
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="number"
                      step="10"
                      min="1"
                      value={lpInput}
                      onChange={(e) => setLpInput(e.target.value)}
                      className="flex-1 h-10 px-3 border border-[#111318] bg-[#F2F3F5] focus:bg-[#FFFFFF] font-mono text-[13.5px] font-semibold text-[#111318] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={txPending}
                      onClick={handleDepositLp}
                      className="px-4 bg-[#B8F83B] hover:bg-[#CCFF66] disabled:opacity-50 border border-[#111318] font-mono text-[11.5px] font-semibold uppercase text-[#111318] cursor-pointer"
                    >
                      Deposit USDG
                    </button>
                  </div>
                  {walletAddress && userState && (
                    <div className="font-mono text-[10.5px] text-[#525866] flex justify-between">
                      <span>
                        Wallet USDG: ${userState.usdgBalanceFormatted.toFixed(2)}
                      </span>
                      <span>
                        LP Shares:{" "}
                        {(Number(userState.lpSharesRaw) / 1e6).toFixed(4)}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="bg-[#111318] text-[#FFFFFF] border-t border-[#111318] mt-8">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 font-mono text-[11px]">
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/" className="font-pixel text-[16px]">
              <span className="text-[#9482FF]">SLIPS</span> MARKET.
            </Link>
            <span className="text-[#B8F83B]">
              4663
              {chainStatus
                ? ` · #${chainStatus.blockNumber.toLocaleString("en-US")} · ${
                    chainStatus.gasPriceGwei
                  } gwei`
                : " · LIVE"}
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
            <Link
              href="/desk"
              className="px-2.5 py-1 border border-[#FFFFFF]/35 hover:border-[#B8F83B]"
            >
              /desk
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
          </div>
        </div>
      </footer>
    </div>
  );
}
