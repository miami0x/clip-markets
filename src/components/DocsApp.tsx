"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Check,
  Copy,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { SLIPS_CONTRACTS } from "@/lib/contracts/abis";
import { SLIPS_GITHUB_URL, SLIPS_X_URL } from "@/lib/siteConfig";
import type { ChainStatus, MarketsPayload } from "@/lib/protocol/types";
import {
  connectInkWallet,
  disconnectInkWallet,
  formatWalletError,
  getEthereumProvider,
  INK_EXPLORER_PUBLIC,
  restoreConnectedWallet,
  truncateAddress,
} from "@/lib/wallet/inkWallet";
import { TopbarSocialCluster } from "@/components/TopbarSocialCluster";
import { WalletConnectControl } from "@/components/WalletConnectControl";

interface DocsAppProps {
  initialChainStatus: ChainStatus | null;
  initialMarkets: MarketsPayload | null;
}

const TOC_ITEMS = [
  { id: "what-is-slips", num: "01", label: "What Is Slips Market?" },
  { id: "how-to-buy", num: "02", label: "How to Buy Slips" },
  { id: "pricing-expiry", num: "03", label: "Pricing, Cashing Out & Expiry" },
  { id: "tradability", num: "04", label: "Tradability (Vault vs. Uniswap)" },
  { id: "earn", num: "05", label: "3 Ways to Earn" },
  { id: "security-contracts", num: "06", label: "Guardrails & Ink 57073 Contracts" },
] as const;

export function DocsApp({ initialChainStatus, initialMarkets }: DocsAppProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [walletAddress, setWalletAddress] = useState<`0x${string}` | null>(null);
  const [walletName, setWalletName] = useState<string | null>(null);
  const [walletConnecting, setWalletConnecting] = useState(false);
  const [walletNotice, setWalletNotice] = useState<string | null>(null);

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

  const vaultSnapshot = initialMarkets?.vaultSnapshot ?? null;
  const onChainTranches = initialMarkets?.onChainTranches ?? [];

  const maxUtilPct = Math.round(
    (vaultSnapshot?.maxTrancheUtilizationBps ?? 3500) / 100
  );
  const maxOrderUsd = Math.round(vaultSnapshot?.maxSingleBuyUsdt0 ?? 50);
  const exitSpreadPct = (vaultSnapshot?.cashOutSpreadBps ?? 400) / 100;
  const cooldownMins = Math.round(
    (vaultSnapshot?.cashOutCooldownSec ?? 900) / 60
  );
  const quoteMaxAgeMins = Math.round((vaultSnapshot?.maxQuoteAge ?? 1800) / 60);

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Copy unavailable
    }
  };

  const coreContracts = [
    {
      key: "factory",
      name: "SlipsFactory",
      role: "Deploys canonical & permissionless Mode B OptionSlipERC20 tranches",
      address: SLIPS_CONTRACTS.slipsFactory,
      type: "CORE",
      url: `${INK_EXPLORER_PUBLIC}/address/${SLIPS_CONTRACTS.slipsFactory}`,
    },
    {
      key: "vault",
      name: "SlipsVault",
      role: "Holds LP USDT0, writer collateral, direct USDT0 buys, early exits & expiry payouts",
      address: SLIPS_CONTRACTS.slipsVault,
      type: "CORE",
      url: `${INK_EXPLORER_PUBLIC}/address/${SLIPS_CONTRACTS.slipsVault}`,
    },
    {
      key: "staking",
      name: "SlipsStaking",
      role: "Streams 75% of protocol fees in USDT0 + enforces 1M / 5M / 10M discounts",
      address: SLIPS_CONTRACTS.slipsStaking,
      type: "CORE",
      url: `${INK_EXPLORER_PUBLIC}/address/${SLIPS_CONTRACTS.slipsStaking}`,
    },
    {
      key: "usdt0",
      name: "USDT0 (6 dec)",
      role: "Settlement stablecoin for vault reserves, direct buys, collateral & staking yield",
      address: SLIPS_CONTRACTS.usdt0,
      type: "ASSET",
      url: `${INK_EXPLORER_PUBLIC}/token/${SLIPS_CONTRACTS.usdt0}`,
    },
    {
      key: "weth",
      name: "WETH (18 dec)",
      role: "Canonical OP-stack wrapped ETH configured on SlipsVault",
      address: SLIPS_CONTRACTS.weth,
      type: "ASSET",
      url: `${INK_EXPLORER_PUBLIC}/token/${SLIPS_CONTRACTS.weth}`,
    },
    {
      key: "router",
      name: "SwapRouter02",
      role: "Uniswap V3 router on Ink (direct USDT0 settlement is default on Ink)",
      address: SLIPS_CONTRACTS.swapRouter02,
      type: "ROUTER",
      url: `${INK_EXPLORER_PUBLIC}/address/${SLIPS_CONTRACTS.swapRouter02}`,
    },
  ];

  const trancheContracts =
    onChainTranches.length > 0
      ? onChainTranches.map((t) => ({
          key: t.trancheId,
          symbol: t.symbol,
          trancheId: t.trancheId,
          address: t.slipToken,
          side: t.side,
          vaultEnabled: t.vaultEnabled,
          url: `${INK_EXPLORER_PUBLIC}/token/${t.slipToken}`,
        }))
      : SLIPS_CONTRACTS.seededTranches.map((t) => ({
          key: t.trancheId,
          symbol: t.symbol,
          trancheId: t.trancheId,
          address: t.slipToken,
          side: t.side,
          vaultEnabled: true,
          url: `${INK_EXPLORER_PUBLIC}/token/${t.slipToken}`,
        }));

  return (
    <div className="min-h-screen flex flex-col bg-[#F2F3F5] text-[#111318]">
      {/* Top Navbar */}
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
              href="/stake"
              className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#111318] hover:text-[#7C69FF] font-semibold"
            >
              Stake
            </Link>
            <span className="font-mono text-[11px] uppercase tracking-[0.12em] px-2 py-0.5 bg-[#B8F83B] border border-[#111318] font-semibold">
              DOCS
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {initialChainStatus && (
              <a
                href={`${initialChainStatus.explorerBaseUrl}/block/${initialChainStatus.blockNumber}`}
                target="_blank"
                rel="noopener noreferrer"
                className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-[#111318] bg-[#F2F3F5] hover:border-[#7C69FF] font-mono text-[11px] text-[#111318]"
              >
                <span className="w-2 h-2 bg-[#0E9F6E]" />
                <span>
                  INK 57073 · #
                  {initialChainStatus.blockNumber.toLocaleString("en-US")}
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

      {/* Periwinkle Hero Header */}
      <section className="border-b border-[#111318] bg-gradient-to-r from-[#9482FF] to-[#7BA8FF] text-[#FFFFFF]">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 sm:py-10 flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div className="space-y-2 max-w-[740px]">
            <div className="inline-flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#B8F83B] font-semibold">
              <BookOpen className="w-3.5 h-3.5" strokeWidth={2} />
              <span>SLIPS MARKET HANDBOOK · INK MAINNET (57073)</span>
            </div>
            <h1 className="font-pixel text-[26px] sm:text-[38px] leading-[1.08] uppercase">
              PLAIN-ENGLISH PROTOCOL DOCS
            </h1>
            <p className="font-mono text-[12.5px] sm:text-[13px] text-[#FFFFFF]/95 leading-relaxed">
              Everything you need to buy fractional xStock option slips, exit
              early or exercise at expiry, understand how Slips Market interacts
              with Uniswap &amp; external DEXs, earn USDT0 yield, and verify
              every live Ink Mainnet (57073) contract.
            </p>
          </div>

          <div className="flex flex-wrap gap-2 font-mono text-[11px] shrink-0">
            <Link
              href="/desk"
              className="px-4 py-2.5 bg-[#B8F83B] hover:bg-[#CCFF66] text-[#111318] border border-[#111318] font-semibold uppercase"
            >
              Trade on /desk
            </Link>
            <Link
              href="/stake"
              className="px-4 py-2.5 bg-[#FFFFFF] hover:bg-[#111318] hover:text-[#FFFFFF] text-[#111318] border border-[#111318] font-semibold uppercase transition-colors"
            >
              Stake &amp; LP on /stake
            </Link>
          </div>
        </div>
      </section>

      {/* Mobile Anchor Pills */}
      <div className="lg:hidden border-b border-[#111318] bg-[#FFFFFF] px-4 py-2.5 overflow-x-auto">
        <div className="flex items-center gap-2 whitespace-nowrap font-mono text-[10.5px] font-semibold">
          {TOC_ITEMS.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              className="px-2.5 py-1 border border-[#111318] bg-[#F2F3F5] hover:bg-[#B8F83B] text-[#111318]"
            >
              {item.num} · {item.label}
            </a>
          ))}
        </div>
      </div>

      {/* Main 12-Col Docs Layout */}
      <main className="flex-1 py-8 sm:py-10">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Sticky Left TOC on Desktop */}
          <aside className="hidden lg:block lg:col-span-3 lg:sticky lg:top-[76px] space-y-4">
            <div className="border-2 border-[#111318] bg-[#FFFFFF] shadow-[4px_4px_0px_#111318]">
              <div className="px-3.5 py-2.5 border-b border-[#111318] bg-[#111318] text-[#B8F83B] font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em]">
                TABLE OF CONTENTS
              </div>
              <nav aria-label="Documentation sections" className="divide-y divide-[#D6D9E0]">
                {TOC_ITEMS.map((item) => (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    className="flex items-center gap-2.5 px-3.5 py-2.5 font-mono text-[11.5px] text-[#111318] hover:bg-[#B8F83B]/35 transition-colors"
                  >
                    <span className="text-[#7C69FF] font-semibold">
                      {item.num}
                    </span>
                    <span className="font-medium">{item.label}</span>
                  </a>
                ))}
              </nav>
            </div>

            <div className="border border-[#111318] bg-[#FFFFFF] p-3.5 space-y-2 font-mono text-[11px]">
              <div className="text-[10px] uppercase tracking-[0.1em] text-[#525866] font-semibold">
                LIVE V2 PARAMETERS (INK 57073)
              </div>
              <div className="flex justify-between">
                <span className="text-[#525866]">Slips / Share</span>
                <span className="font-semibold text-[#111318]">1,000</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#525866]">Per-Tranche Cap</span>
                <span className="font-semibold text-[#111318]">
                  {maxUtilPct}% LP
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#525866]">Max Single Buy</span>
                <span className="font-semibold text-[#111318]">
                  ${maxOrderUsd} USDT0
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#525866]">Early Exit</span>
                <span className="font-semibold text-[#111318]">
                  {exitSpreadPct.toFixed(0)}% · {cooldownMins}m wait
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#525866]">Staker Discounts</span>
                <span className="font-semibold text-[#0E9F6E]">
                  1M / 5M / 10M
                </span>
              </div>
            </div>
          </aside>

          {/* Right 9 Cols: All 6 Documentation Sections */}
          <div className="lg:col-span-9 space-y-8">
            {/* ============================================================ */}
            {/* SECTION 01: WHAT IS SLIPS MARKET?                            */}
            {/* ============================================================ */}
            <section
              id="what-is-slips"
              className="scroll-mt-20 border-2 border-[#111318] bg-[#FFFFFF] p-5 sm:p-7 shadow-[4px_4px_0px_#111318] space-y-5"
            >
              <div className="border-b border-[#111318] pb-3 rule-endcap">
                <div className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#7C69FF] font-semibold">
                  01 · OVERVIEW
                </div>
                <h2 className="font-pixel text-[22px] sm:text-[26px] uppercase text-[#111318] mt-1">
                  What Is Slips Market?
                </h2>
              </div>

              <p className="text-[14.5px] text-[#111318] leading-relaxed">
                Traditional stock options force you to buy 100-share contracts
                that often cost hundreds or thousands of dollars upfront.{" "}
                <strong>Slips Market</strong> turns xStock options (
                <code className="font-mono text-[12px]">wNVDAx</code>,{" "}
                <code className="font-mono text-[12px]">wTSLAx</code>,{" "}
                <code className="font-mono text-[12px]">wSPYx</code>) on{" "}
                <strong>Ink Mainnet (Chain ID 57073)</strong> into normal,
                bite-sized ERC-20 tokens called <strong>slips</strong>.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                <div className="border border-[#111318] bg-[#F2F3F5] p-4 space-y-1.5">
                  <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#7C69FF] font-semibold">
                    FRACTIONAL SIZING
                  </div>
                  <div className="font-pixel text-[16px] text-[#111318]">
                    1 SHARE = 1,000 SLIPS
                  </div>
                  <p className="text-[13px] text-[#525866] leading-relaxed">
                    Instead of committing to 100 shares at once, each 1-share
                    option is split into 1,000 standard ERC-20 tokens so you can
                    size trades starting from $5.
                  </p>
                </div>

                <div className="border border-[#111318] bg-[#F2F3F5] p-4 space-y-1.5">
                  <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#0E9F6E] font-semibold">
                    DEFINED RISK · ZERO LIQUIDATIONS
                  </div>
                  <div className="font-pixel text-[16px] text-[#111318]">
                    MAX LOSS = EXACT SPEND
                  </div>
                  <p className="text-[13px] text-[#525866] leading-relaxed">
                    No leverage margin calls and no stop-out wicks. If you spend
                    $20 on slips, the absolute most you can ever lose is $20 —
                    even if the stock swings wildly before expiry.
                  </p>
                </div>

                <div className="border border-[#111318] bg-[#F2F3F5] p-4 space-y-1.5">
                  <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#111318] font-semibold">
                    100% SOLVENT PAYOUTS
                  </div>
                  <div className="font-pixel text-[16px] text-[#111318]">
                    ~3× CAPPED SPREADS
                  </div>
                  <p className="text-[13px] text-[#525866] leading-relaxed">
                    Every tranche has an on-chain max payout per share (~3×
                    initial option cost) so SlipsVault locks 100% of your
                    potential winning USDT0 payout the moment you buy.
                  </p>
                </div>
              </div>

              {/* Calls vs Puts */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="border border-[#111318] bg-[#E6F7F0] p-4 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-pixel text-[15px] text-[#0E9F6E]">
                      CALL SLIPS (e.g. cNVDA-145C)
                    </span>
                    <span className="px-2 py-0.5 bg-[#0E9F6E] text-[#FFFFFF] font-mono text-[10px] font-semibold uppercase">
                      BULLISH
                    </span>
                  </div>
                  <p className="text-[13px] text-[#111318] leading-relaxed">
                    You profit when the stock finishes{" "}
                    <strong>above the strike price</strong> at expiry (or rises
                    sharply before expiry). Payout per share is{" "}
                    <code className="font-mono text-[11.5px] bg-[#FFFFFF] px-1 border border-[#111318]">
                      min(max(Spot − Strike, 0), MaxPayout)
                    </code>{" "}
                    divided by 1,000 per slip.
                  </p>
                </div>

                <div className="border border-[#111318] bg-[#FCECEC] p-4 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-pixel text-[15px] text-[#D93838]">
                      PUT SLIPS (e.g. pTSLA-370P)
                    </span>
                    <span className="px-2 py-0.5 bg-[#D93838] text-[#FFFFFF] font-mono text-[10px] font-semibold uppercase">
                      BEARISH
                    </span>
                  </div>
                  <p className="text-[13px] text-[#111318] leading-relaxed">
                    You profit when the stock finishes{" "}
                    <strong>below the strike price</strong> at expiry (or drops
                    sharply before expiry). Payout per share is{" "}
                    <code className="font-mono text-[11.5px] bg-[#FFFFFF] px-1 border border-[#111318]">
                      min(max(Strike − Spot, 0), MaxPayout)
                    </code>{" "}
                    divided by 1,000 per slip.
                  </p>
                </div>
              </div>
            </section>

            {/* ============================================================ */}
            {/* SECTION 02: HOW TO BUY SLIPS                                 */}
            {/* ============================================================ */}
            <section
              id="how-to-buy"
              className="scroll-mt-20 border-2 border-[#111318] bg-[#FFFFFF] p-5 sm:p-7 shadow-[4px_4px_0px_#111318] space-y-5"
            >
              <div className="border-b border-[#111318] pb-3 rule-endcap">
                <div className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#7C69FF] font-semibold">
                  02 · QUICKSTART
                </div>
                <h2 className="font-pixel text-[22px] sm:text-[26px] uppercase text-[#111318] mt-1">
                  How to Buy Slips
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                {[
                  {
                    step: "STEP 01",
                    title: "Connect Wallet",
                    body: "Connect MetaMask, Rabby, or Coinbase Wallet. The app automatically adds and switches your network to Ink Mainnet (57073).",
                  },
                  {
                    step: "STEP 02",
                    title: "Pick a Live Slip",
                    body: "Choose one of the 5 live canonical tranches: cNVDA-145C, pNVDA-132P, cTSLA-410C, pTSLA-370P, or cSPY-760C.",
                  },
                  {
                    step: "STEP 03",
                    title: "Slide USDT0 Size",
                    body: `Pick your dollar size ($5–$${maxOrderUsd}+) on the capacity-clamped slider. Chips above live vault capacity disable automatically.`,
                  },
                  {
                    step: "STEP 04",
                    title: "Direct USDT0 Settlement",
                    body: "Pay directly in 6-decimal USDT0 on Ink Mainnet with zero swap slippage — SlipsVault reserves max payout and mints your slips in one flow.",
                  },
                  {
                    step: "STEP 05",
                    title: "Add to Wallet",
                    body: "Click 'Add to Wallet' right in the trade receipt so your new ERC-20 option slips appear directly inside your wallet token list.",
                  },
                ].map((item) => (
                  <div
                    key={item.step}
                    className="border border-[#111318] bg-[#F2F3F5] p-3.5 flex flex-col gap-1.5"
                  >
                    <span className="font-mono text-[9.5px] font-semibold px-1.5 py-0.5 bg-[#111318] text-[#B8F83B] w-fit">
                      {item.step}
                    </span>
                    <div className="font-pixel text-[13.5px] text-[#111318] uppercase mt-1">
                      {item.title}
                    </div>
                    <p className="text-[12.5px] text-[#525866] leading-relaxed">
                      {item.body}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* ============================================================ */}
            {/* SECTION 03: PRICING, CASHING OUT & EXPIRY                    */}
            {/* ============================================================ */}
            <section
              id="pricing-expiry"
              className="scroll-mt-20 border-2 border-[#111318] bg-[#FFFFFF] p-5 sm:p-7 shadow-[4px_4px_0px_#111318] space-y-5"
            >
              <div className="border-b border-[#111318] pb-3 rule-endcap">
                <div className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#7C69FF] font-semibold">
                  03 · LIFECYCLE
                </div>
                <h2 className="font-pixel text-[22px] sm:text-[26px] uppercase text-[#111318] mt-1">
                  Pricing, Cashing Out &amp; Expiry
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="border border-[#111318] bg-[#F2F3F5] p-4 space-y-2">
                  <div className="font-mono text-[10px] font-semibold uppercase text-[#7C69FF]">
                    LIVE KEEPER QUOTES
                  </div>
                  <h3 className="font-pixel text-[15px] text-[#111318] uppercase">
                    Stock Spot + Time Decay
                  </h3>
                  <p className="text-[13px] text-[#525866] leading-relaxed">
                    An automated keeper tracks live xStock Uniswap V3 oracle
                    pools (wNVDAx, wTSLAx, wSPYx) on Ink Mainnet (57073) and
                    updates each tranche&apos;s on-chain Black-Scholes mark
                    price for both stock moves and time remaining until expiry.
                    If a quote is ever older than{" "}
                    <strong className="text-[#111318]">
                      {quoteMaxAgeMins} minutes
                    </strong>
                    , the vault pauses trades to protect buyers and LPs from
                    stale pricing.
                  </p>
                </div>

                <div className="border border-[#111318] bg-[#F2F3F5] p-4 space-y-2">
                  <div className="font-mono text-[10px] font-semibold uppercase text-[#111318]">
                    EXIT BEFORE EXPIRY
                  </div>
                  <h3 className="font-pixel text-[15px] text-[#111318] uppercase">
                    Early Cash-Out ({exitSpreadPct.toFixed(0)}% Spread)
                  </h3>
                  <p className="text-[13px] text-[#525866] leading-relaxed">
                    You do not have to wait for expiry to lock in profits or cut
                    risk. Open the <strong>Exit / LP</strong> tab to sell slips
                    back to{" "}
                    <code className="font-mono text-[11.5px] text-[#111318]">
                      SlipsVault
                    </code>{" "}
                    for instant USDT0. Early cash-outs carry a{" "}
                    <strong className="text-[#111318]">
                      {exitSpreadPct.toFixed(1)}% spread
                    </strong>{" "}
                    (retained by vault LPs) and a{" "}
                    <strong className="text-[#111318]">
                      {cooldownMins}-minute cooldown
                    </strong>{" "}
                    after each buy to block latency arbitrage.
                  </p>
                </div>

                <div className="border border-[#111318] bg-[#F2F3F5] p-4 space-y-2">
                  <div className="font-mono text-[10px] font-semibold uppercase text-[#0E9F6E]">
                    EXPIRY SETTLEMENT
                  </div>
                  <h3 className="font-pixel text-[15px] text-[#111318] uppercase">
                    Exercise ITM for USDT0
                  </h3>
                  <p className="text-[13px] text-[#525866] leading-relaxed">
                    At expiry, the tranche settles at the final stock spot price
                    and moves the exact winning USDT0 into the tranche&apos;s
                    dedicated exercise pool. Holders of in-the-money (ITM) slips
                    call <strong>Exercise</strong> (zero spread, zero cooldown)
                    to burn slips and receive their locked USDT0 payout.
                    Out-of-the-money (OTM) slips expire worthless ($0.00).
                  </p>
                </div>
              </div>
            </section>

            {/* ============================================================ */}
            {/* SECTION 04: TRADABILITY (SLIPS MARKET VS UNISWAP)            */}
            {/* ============================================================ */}
            <section
              id="tradability"
              className="scroll-mt-20 border-2 border-[#111318] bg-[#FFFFFF] p-5 sm:p-7 shadow-[4px_4px_0px_#111318] space-y-5"
            >
              <div className="border-b border-[#111318] pb-3 rule-endcap">
                <div className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#7C69FF] font-semibold">
                  04 · MARKET STRUCTURE
                </div>
                <h2 className="font-pixel text-[22px] sm:text-[26px] uppercase text-[#111318] mt-1">
                  How Slip Tradability Works (Slips Market vs. Uniswap)
                </h2>
              </div>

              <p className="text-[14px] text-[#111318] leading-relaxed">
                A common question from token traders is:{" "}
                <em>
                  &ldquo;If slips are standard ERC-20 tokens, why don&apos;t I
                  see a default Slip/USDT0 liquidity pool on Uniswap right after
                  buying?&rdquo;
                </em>{" "}
                The short answer: standard constant-product AMM pools are built
                for perpetual spot tokens, not expiring options whose fair value
                tracks a live stock price and decays toward expiry.
              </p>

              {/* Comparison Table */}
              <div className="overflow-x-auto border border-[#111318]">
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="border-b border-[#111318] bg-[#111318] text-[#FFFFFF] font-mono text-[10.5px] uppercase tracking-[0.08em]">
                      <th className="py-3 px-4">Venue</th>
                      <th className="py-3 px-4 border-l border-[#FFFFFF]/25">
                        How It Works
                      </th>
                      <th className="py-3 px-4 border-l border-[#FFFFFF]/25">
                        Why / When to Use It
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#111318]">
                    <tr className="bg-[#B8F83B]/15">
                      <td className="py-3.5 px-4 font-mono font-semibold text-[#111318] whitespace-nowrap">
                        Slips Market
                        <div className="text-[10px] text-[#0E9F6E]">
                          PRIMARY VENUE
                        </div>
                      </td>
                      <td className="py-3.5 px-4 border-l border-[#111318] text-[#111318]">
                        Buy directly with USDT0 (zero swap slippage), cash out
                        early ({exitSpreadPct.toFixed(0)}% spread,{" "}
                        {cooldownMins}m cooldown), or exercise ITM at expiry
                        directly against{" "}
                        <code className="font-mono text-[11.5px]">
                          SlipsVault
                        </code>
                        .
                      </td>
                      <td className="py-3.5 px-4 border-l border-[#111318] text-[#525866]">
                        Always tracks live Ink (57073) xStock V3 pool prices +
                        time decay via the on-chain keeper. Prevents stale DEX
                        arbitrage and guarantees 100% solvent USDT0 payouts.
                      </td>
                    </tr>
                    <tr className="bg-[#FCECEC]/45">
                      <td className="py-3.5 px-4 font-mono font-semibold text-[#D93838] whitespace-nowrap">
                        Standard Slip/USDT0 AMM
                        <div className="text-[10px] text-[#D93838]">
                          NOT DEFAULT
                        </div>
                      </td>
                      <td className="py-3.5 px-4 border-l border-[#111318] text-[#525866]">
                        Two-sided 50/50 Slip + USDT0 liquidity pool on a DEX.
                      </td>
                      <td className="py-3.5 px-4 border-l border-[#111318] text-[#525866]">
                        <strong>Avoided by design:</strong> whenever NVDA, TSLA,
                        or SPY moves, bots drain stale DEX prices, and if an
                        option expires OTM at $0, two-sided LPs lose 100% of
                        their USDT0.
                      </td>
                    </tr>
                    <tr className="bg-[#FFFFFF]">
                      <td className="py-3.5 px-4 font-mono font-semibold text-[#7C69FF] whitespace-nowrap">
                        Single-Sided V3 Asks
                        <div className="text-[10px] text-[#7C69FF]">
                          OPTIONAL · UNISWAP V3
                        </div>
                      </td>
                      <td className="py-3.5 px-4 border-l border-[#111318] text-[#111318]">
                        Holders or Mode B minters deposit{" "}
                        <strong>only slip tokens</strong> into a Uniswap V3
                        concentrated range above current price (zero USDT0 LP
                        deposited).
                      </td>
                      <td className="py-3.5 px-4 border-l border-[#111318] text-[#525866]">
                        Makes a slip discoverable and buyable on{" "}
                        <strong>Uniswap &amp; external DEXs</strong> with zero
                        USDT0 LP risk — while{" "}
                        <code className="font-mono text-[11.5px] text-[#111318]">
                          SlipsVault
                        </code>{" "}
                        acts as the guaranteed cash-out and expiry floor.
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            {/* ============================================================ */}
            {/* SECTION 05: 3 WAYS TO EARN                                   */}
            {/* ============================================================ */}
            <section
              id="earn"
              className="scroll-mt-20 border-2 border-[#111318] bg-[#FFFFFF] p-5 sm:p-7 shadow-[4px_4px_0px_#111318] space-y-5"
            >
              <div className="border-b border-[#111318] pb-3 rule-endcap">
                <div className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#7C69FF] font-semibold">
                  05 · YIELD &amp; INCENTIVES
                </div>
                <h2 className="font-pixel text-[22px] sm:text-[26px] uppercase text-[#111318] mt-1">
                  3 Ways to Earn on Slips Market
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* 1. Create Custom Strikes */}
                <div className="border border-[#111318] bg-[#F2F3F5] p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-2">
                    <span className="px-2 py-0.5 bg-[#9482FF] text-[#FFFFFF] font-mono text-[10px] font-semibold uppercase">
                      01 · CREATORS (25% FEES)
                    </span>
                    <h3 className="font-pixel text-[16px] text-[#111318] uppercase">
                      Create Custom Strikes
                    </h3>
                    <p className="text-[13px] text-[#525866] leading-relaxed">
                      Deploy any custom strike or expiry permissionlessly via{" "}
                      <code className="font-mono text-[11px] text-[#111318]">
                        SlipsFactory.createTranche
                      </code>
                      . Custom strikes run in{" "}
                      <strong className="text-[#111318]">
                        Mode B (Self-Backed Mint)
                      </strong>{" "}
                      with isolated USDT0 collateral — they never touch shared
                      canonical LP, and the creator earns{" "}
                      <strong className="text-[#111318]">
                        25% of all USDT0 protocol fees
                      </strong>{" "}
                      on that strike.
                    </p>
                  </div>
                  <Link
                    href="/desk"
                    className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#111318] underline"
                  >
                    Deploy a strike on /desk
                    <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </Link>
                </div>

                {/* 2. Stake for Real USDT0 Yield */}
                <div className="border border-[#111318] bg-[#F2F3F5] p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-2">
                    <span className="px-2 py-0.5 bg-[#B8F83B] border border-[#111318] text-[#111318] font-mono text-[10px] font-semibold uppercase">
                      02 · STAKERS (75% FEES)
                    </span>
                    <h3 className="font-pixel text-[16px] text-[#111318] uppercase">
                      Stake for Real USDT0 Yield
                    </h3>
                    <p className="text-[13px] text-[#525866] leading-relaxed">
                      <strong className="text-[#111318]">
                        75% of every protocol fee
                      </strong>{" "}
                      flows straight into{" "}
                      <code className="font-mono text-[11px] text-[#111318]">
                        SlipsStaking
                      </code>{" "}
                      in real 6-decimal USDT0 (zero lockup). Staking also unlocks
                      automatic trading fee discounts:
                    </p>
                    <div className="border border-[#111318] bg-[#FFFFFF] p-2.5 font-mono text-[11px] space-y-1">
                      <div className="flex justify-between">
                        <span>≥ 1M Staked</span>
                        <span className="font-semibold text-[#0E9F6E]">
                          15% OFF
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>≥ 5M Staked</span>
                        <span className="font-semibold text-[#0E9F6E]">
                          30% OFF
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>≥ 10M Staked</span>
                        <span className="font-semibold text-[#0E9F6E]">
                          50% OFF
                        </span>
                      </div>
                    </div>
                  </div>
                  <Link
                    href="/stake"
                    className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#111318] underline"
                  >
                    Open /stake dashboard
                    <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </Link>
                </div>

                {/* 3. Provide Vault LP */}
                <div className="border border-[#111318] bg-[#F2F3F5] p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-2">
                    <span className="px-2 py-0.5 bg-[#111318] text-[#B8F83B] font-mono text-[10px] font-semibold uppercase">
                      03 · VAULT LPS (USDT0)
                    </span>
                    <h3 className="font-pixel text-[16px] text-[#111318] uppercase">
                      Provide Canonical Vault LP
                    </h3>
                    <p className="text-[13px] text-[#525866] leading-relaxed">
                      Supply USDT0 into{" "}
                      <code className="font-mono text-[11px] text-[#111318]">
                        SlipsVault
                      </code>{" "}
                      to back the 5 canonical tranches and earn option premiums
                      plus the{" "}
                      <strong className="text-[#111318]">
                        {exitSpreadPct.toFixed(0)}% early cash-out spread
                      </strong>
                      .
                    </p>
                    <div className="border border-[#111318] bg-[#FFFFFF] p-2.5 font-mono text-[10.5px] space-y-1 text-[#525866]">
                      <div>
                        <strong className="text-[#111318]">Reserve Math:</strong>{" "}
                        On ~3× capped spreads, every $1 bought locks ~$2 of free
                        LP alongside the buyer&apos;s $1 premium ($3 max
                        payout).
                      </div>
                      <div>
                        <strong className="text-[#D93838]">LP Risk:</strong>{" "}
                        LPs act as the counterparty to canonical options. If
                        tranches finish deep ITM, reserved USDT0 pays winning
                        holders; if they decay or expire OTM, LPs keep the
                        premiums.
                      </div>
                    </div>
                  </div>
                  <Link
                    href="/stake"
                    className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#111318] underline"
                  >
                    Deposit USDT0 LP on /stake
                    <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </Link>
                </div>
              </div>
            </section>

            {/* ============================================================ */}
            {/* SECTION 06: SECURITY GUARDRAILS & VERIFIED INK 57073 CONTRACTS */}
            {/* ============================================================ */}
            <section
              id="security-contracts"
              className="scroll-mt-20 border-2 border-[#111318] bg-[#FFFFFF] p-5 sm:p-7 shadow-[4px_4px_0px_#111318] space-y-6"
            >
              <div className="border-b border-[#111318] pb-3 rule-endcap">
                <div className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#0E9F6E] font-semibold">
                  06 · SECURITY &amp; ON-CHAIN REGISTRY
                </div>
                <h2 className="font-pixel text-[22px] sm:text-[26px] uppercase text-[#111318] mt-1">
                  Vault Security Guardrails &amp; Verified Ink (57073) Contracts
                </h2>
              </div>

              {/* 5 On-Chain Guardrails */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {[
                  {
                    badge: "GUARD 01",
                    title: "vaultEnabled Isolation",
                    desc: "Only owner-approved canonical tranches can draw from shared vault LP. Permissionless Mode B strikes are strictly collateral-isolated.",
                  },
                  {
                    badge: "GUARD 02",
                    title: `${maxUtilPct}% Per-Tranche LP Cap`,
                    desc: `No single tranche can reserve more than ${maxUtilPct}% of total vault backing (maxTrancheUtilizationBps), preventing one stock move from draining all LP.`,
                  },
                  {
                    badge: "GUARD 03",
                    title: `$${maxOrderUsd} Single-Buy Cap`,
                    desc: `Orders are dynamically clamped on-chain per tranche, enforcing both the $${maxOrderUsd} max single order and live per-tranche capacity.`,
                  },
                  {
                    badge: "GUARD 04",
                    title: `${exitSpreadPct.toFixed(0)}% Spread + ${cooldownMins}m Cooldown`,
                    desc: `Early cash-outs pay a ${exitSpreadPct.toFixed(1)}% spread to LPs and enforce a ${cooldownMins}-minute wait after each buy (lastBuyTimestamp) to block quote-sniping.`,
                  },
                  {
                    badge: "GUARD 05",
                    title: "Keeper Staleness Cutoff",
                    desc: `If keeper quotes are older than maxQuoteAge (${quoteMaxAgeMins}m), SlipsVault automatically halts buys and early exits until fresh stock prices land on-chain.`,
                  },
                ].map((g) => (
                  <div
                    key={g.badge}
                    className="border border-[#111318] bg-[#F2F3F5] p-3.5 space-y-1.5"
                  >
                    <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold text-[#0E9F6E]">
                      <ShieldCheck className="w-3.5 h-3.5" strokeWidth={2} />
                      <span>{g.badge}</span>
                    </div>
                    <div className="font-pixel text-[13.5px] text-[#111318] uppercase">
                      {g.title}
                    </div>
                    <p className="text-[12px] text-[#525866] leading-relaxed">
                      {g.desc}
                    </p>
                  </div>
                ))}
              </div>

              {/* Verified Core Contracts Table */}
              <div className="space-y-2.5">
                <div className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#111318] font-semibold">
                  Verified v2 Core Contracts (Ink Mainnet 57073)
                </div>
                <div className="overflow-x-auto border border-[#111318]">
                  <table className="w-full text-left border-collapse font-mono text-[11.5px]">
                    <thead>
                      <tr className="border-b border-[#111318] bg-[#F2F3F5] text-[10px] uppercase text-[#525866]">
                        <th className="py-2.5 px-3">Contract</th>
                        <th className="py-2.5 px-3">Address</th>
                        <th className="hidden md:table-cell py-2.5 px-3">
                          Purpose
                        </th>
                        <th className="py-2.5 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D6D9E0]">
                      {coreContracts.map((c) => (
                        <tr key={c.key} className="bg-[#FFFFFF]">
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span className="px-1.5 py-0.5 bg-[#111318] text-[#B8F83B] text-[9px] font-semibold">
                                {c.type}
                              </span>
                              <span className="font-semibold text-[#111318]">
                                {c.name}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-[#525866] whitespace-nowrap">
                            <span className="hidden xl:inline">
                              {c.address}
                            </span>
                            <span className="xl:hidden">
                              {truncateAddress(c.address)}
                            </span>
                          </td>
                          <td className="hidden md:table-cell py-2.5 px-3 font-sans text-[12px] text-[#525866]">
                            {c.role}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleCopy(c.key, c.address)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 border border-[#111318] bg-[#F2F3F5] hover:bg-[#B8F83B] text-[10px] font-semibold text-[#111318] cursor-pointer"
                              >
                                {copiedKey === c.key ? (
                                  <Check
                                    className="w-3 h-3 text-[#0E9F6E]"
                                    strokeWidth={2}
                                  />
                                ) : (
                                  <Copy className="w-3 h-3" strokeWidth={1.5} />
                                )}
                                {copiedKey === c.key ? "Copied" : "Copy"}
                              </button>
                              <a
                                href={c.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 text-[#7C69FF] hover:text-[#111318] font-semibold text-[10.5px]"
                              >
                                Blockscout
                                <ArrowUpRight
                                  className="w-3 h-3"
                                  strokeWidth={1.75}
                                />
                              </a>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 5 Canonical OptionSlipERC20 Tokens Table */}
              <div className="space-y-2.5">
                <div className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#111318] font-semibold">
                  Canonical OptionSlipERC20 Tranches ({trancheContracts.length})
                </div>
                <div className="overflow-x-auto border border-[#111318]">
                  <table className="w-full text-left border-collapse font-mono text-[11.5px]">
                    <thead>
                      <tr className="border-b border-[#111318] bg-[#F2F3F5] text-[10px] uppercase text-[#525866]">
                        <th className="py-2.5 px-3">Ticker</th>
                        <th className="py-2.5 px-3">Mode</th>
                        <th className="py-2.5 px-3">Slip ERC-20 Address</th>
                        <th className="hidden lg:table-cell py-2.5 px-3">
                          Tranche ID
                        </th>
                        <th className="py-2.5 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D6D9E0]">
                      {trancheContracts.map((t) => (
                        <tr key={t.key} className="bg-[#FFFFFF]">
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`w-2 h-2 ${
                                  t.side === "call"
                                    ? "bg-[#0E9F6E]"
                                    : "bg-[#D93838]"
                                }`}
                              />
                              <span className="font-pixel text-[12px] text-[#111318]">
                                {t.symbol}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`px-1.5 py-0.5 text-[9.5px] font-semibold border border-[#111318] ${
                                t.vaultEnabled
                                  ? "bg-[#B8F83B] text-[#111318]"
                                  : "bg-[#F2F3F5] text-[#525866]"
                              }`}
                            >
                              {t.vaultEnabled ? "CANONICAL" : "MODE B"}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-[#525866] whitespace-nowrap">
                            {truncateAddress(t.address)}
                          </td>
                          <td className="hidden lg:table-cell py-2.5 px-3 text-[#525866] whitespace-nowrap">
                            {truncateAddress(t.trancheId)}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleCopy(t.key, t.address)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 border border-[#111318] bg-[#F2F3F5] hover:bg-[#B8F83B] text-[10px] font-semibold text-[#111318] cursor-pointer"
                              >
                                {copiedKey === t.key ? (
                                  <Check
                                    className="w-3 h-3 text-[#0E9F6E]"
                                    strokeWidth={2}
                                  />
                                ) : (
                                  <Copy className="w-3 h-3" strokeWidth={1.5} />
                                )}
                                {copiedKey === t.key ? "Copied" : "Copy"}
                              </button>
                              <a
                                href={t.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 text-[#7C69FF] hover:text-[#111318] font-semibold text-[10.5px]"
                              >
                                Blockscout
                                <ArrowUpRight
                                  className="w-3 h-3"
                                  strokeWidth={1.75}
                                />
                              </a>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="bg-[#111318] text-[#FFFFFF] border-t border-[#111318] mt-8">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 font-mono text-[11px]">
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/" className="font-pixel text-[16px]">
              <span className="text-[#9482FF]">SLIPS</span> MARKET.
            </Link>
            <span className="text-[#B8F83B]">
              INK 57073
              {initialChainStatus
                ? ` · #${initialChainStatus.blockNumber.toLocaleString("en-US")} · ${initialChainStatus.gasPriceGwei} gwei`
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
              href="/desk"
              className="px-2.5 py-1 border border-[#FFFFFF]/35 hover:border-[#B8F83B]"
            >
              /desk
            </Link>
            <Link
              href="/stake"
              className="px-2.5 py-1 border border-[#FFFFFF]/35 hover:border-[#B8F83B]"
            >
              /stake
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
