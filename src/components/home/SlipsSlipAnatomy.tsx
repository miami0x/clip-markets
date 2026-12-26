"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowUpRight } from "lucide-react";
import type { ReferenceTranche } from "@/lib/protocol/types";
import { SLIPS_CONTRACTS } from "@/lib/contracts/abis";
import { truncateAddress } from "@/lib/wallet/inkWallet";
import { Decode } from "@/components/motion/Decode";
import { Odometer } from "@/components/motion/Odometer";
import { ScrollHalftonePlate } from "@/components/motion/ScrollHalftonePlate";

gsap.registerPlugin(ScrollTrigger);

interface SlipsSlipAnatomyProps {
  activeSlip: ReferenceTranche | null;
  onOpenTrade: () => void;
}

const LAYER_BRACKETS = [
  {
    id: 0,
    code: "01 SHELL",
    topPct: 6,
    heightPct: 30,
    scale: 1.05,
    yShift: 6,
  },
  {
    id: 1,
    code: "02 STRIKE CORE",
    topPct: 34,
    heightPct: 24,
    scale: 1.08,
    yShift: 1,
  },
  {
    id: 2,
    code: "03 VAULT LOGIC",
    topPct: 52,
    heightPct: 24,
    scale: 1.08,
    yShift: -4,
  },
  {
    id: 3,
    code: "04 SETTLEMENT PINS",
    topPct: 72,
    heightPct: 23,
    scale: 1.06,
    yShift: -8,
  },
] as const;

export function SlipsSlipAnatomy({
  activeSlip,
  onOpenTrade,
}: SlipsSlipAnatomyProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const imgStageRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [activeLayer, setActiveLayer] = useState(0);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;

    const ctx = gsap.context(() => {
      cardRefs.current.forEach((card, idx) => {
        if (!card) return;
        ScrollTrigger.create({
          trigger: card,
          start: "top 62%",
          end: "bottom 38%",
          onEnter: () => setActiveLayer(idx),
          onEnterBack: () => setActiveLayer(idx),
        });
      });
    }, section);

    return () => ctx.revert();
  }, []);

  useEffect(() => {
    const stage = imgStageRef.current;
    if (!stage) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const spec = LAYER_BRACKETS[activeLayer] ?? LAYER_BRACKETS[0];
    gsap.to(stage, {
      scale: spec.scale,
      yPercent: spec.yShift,
      duration: 0.65,
      ease: "power3.out",
      overwrite: "auto",
    });
  }, [activeLayer]);

  const bracket = LAYER_BRACKETS[activeLayer] ?? LAYER_BRACKETS[0];
  const sym = activeSlip?.symbol ?? "NVDA";
  const ticker = activeSlip?.slipTicker ?? "cNVDA-145C";
  const spotStr = activeSlip ? `$${activeSlip.spotUsd.toFixed(2)}` : "N/A";
  const strikeStr = activeSlip ? `$${activeSlip.strike.toFixed(2)}` : "N/A";
  const fairSlipStr = activeSlip
    ? `$${activeSlip.pricePerSlip.toFixed(4)}`
    : "N/A";
  const backingText = activeSlip?.maxPayoutPerShareUsd
    ? `$${activeSlip.maxPayoutPerShareUsd.toFixed(0)} USDT0 max payout / share`
    : "100% USDT0-reserved collateral";

  const layers = [
    {
      num: "01",
      tag: "ERC-20 SHELL",
      title: "Zero-Tax Standard Token Wrapper",
      desc: `Every minted slip (${ticker}) conforms strictly to OpenZeppelin ERC-20 with zero transfer tax and zero hooks. Trade directly on SlipsVault, custody in MetaMask, Rabby, or Coinbase Wallet, or list optional single-sided Uniswap V3 asks while SlipsVault guarantees the cash-out floor.`,
      readout: (
        <div className="mt-3 flex flex-wrap items-center gap-2 font-mono text-[11px]">
          <span className="px-2 py-0.5 bg-[#111318] text-[#B8F83B] font-semibold">
            {ticker}
          </span>
          <span className="px-2 py-0.5 border border-[#111318] bg-[#F2F3F5] text-[#111318]">
            ERC-20 · 18 DECIMALS
          </span>
          {activeSlip?.slipToken && (
            <span className="px-2 py-0.5 border border-[#111318] bg-[#FFFFFF] text-[#7C69FF] font-semibold">
              {truncateAddress(activeSlip.slipToken)}
            </span>
          )}
        </div>
      ),
    },
    {
      num: "02",
      tag: "STRIKE & EXPIRY CORE",
      title: "Live On-Chain & Black-Scholes Pricing",
      desc: "Each slip encodes an immutable strike (8-decimal uint256) and block.timestamp expiry. Quotes track live Ink Mainnet (57073) xStock V3 pool prices with built-in staleness guards.",
      readout: (
        <div className="mt-3 grid grid-cols-3 border border-[#111318] bg-[#F2F3F5] divide-x divide-[#111318] font-mono text-[11px]">
          <div className="p-2">
            <div className="text-[9px] text-[#525866] uppercase">Spot</div>
            <div className="font-semibold text-[#111318] mt-0.5">
              <Odometer value={spotStr} />
            </div>
          </div>
          <div className="p-2">
            <div className="text-[9px] text-[#525866] uppercase">Strike</div>
            <div className="font-semibold text-[#7C69FF] mt-0.5">
              <Odometer value={strikeStr} />
            </div>
          </div>
          <div className="p-2">
            <div className="text-[9px] text-[#525866] uppercase">Mark Slip</div>
            <div className="font-semibold text-[#0E9F6E] mt-0.5">
              <Odometer value={fairSlipStr} />
            </div>
          </div>
        </div>
      ),
    },
    {
      num: "03",
      tag: "1:1,000 FRACTIONAL MATH",
      title: "Sub-Cent Retail Sizing & Solvency",
      desc: "One option share equals 1,000 slips, cutting minimum ticket size by 1,000x while keeping 100% of maximum USDT0 payout reserved inside SlipsVault on Ink Mainnet (57073).",
      readout: (
        <div className="mt-3 border border-[#111318] bg-[#F2F3F5] px-3 py-2 font-mono text-[11px] flex flex-wrap items-center justify-between gap-2">
          <span className="text-[#525866]">SOLVENCY BACKING:</span>
          <span className="font-semibold text-[#111318]">{backingText}</span>
        </div>
      ),
    },
    {
      num: "04",
      tag: "INK 57073 SETTLEMENT PINS",
      title: "Live SlipsVault & SlipsStaking Router",
      desc: "Buy directly in USDT0 (zero swap slippage), exit early via cashOutSlips, or exercise after settlement. Protocol fees stream 25% to tranche creators and 75% in real USDT0 to SlipsStaking.",
      readout: (
        <div className="mt-3 border border-[#111318] bg-[#111318] text-[#B8F83B] px-3 py-2 font-mono text-[11px] flex items-center justify-between gap-2">
          <span>SlipsVault ({truncateAddress(SLIPS_CONTRACTS.slipsVault)})</span>
          <span className="text-[#FFFFFF] shrink-0">INK 57073</span>
        </div>
      ),
    },
  ];

  return (
    <section
      ref={sectionRef}
      id="anatomy"
      className="w-full bg-gradient-to-b from-[#9482FF] to-[#7BA8FF] text-[#FFFFFF] py-16 sm:py-24 scroll-mt-4"
    >
      <div className="max-w-[1320px] mx-auto px-5 sm:px-8 lg:px-10">
        {/* Section Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[#FFFFFF]/80 relative">
          <span
            aria-hidden="true"
            className="absolute right-0 -bottom-[3px] w-[6px] h-[6px] bg-[#FFFFFF]"
          />
          <div>
            <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#B8F83B] font-semibold">
              03 · ANATOMY OF A SLIP
            </div>
            <Decode
              as="h2"
              text={"INSIDE ONE\nFRACTIONAL OPTION."}
              className="font-pixel text-[24px] sm:text-[36px] leading-[1.08] text-[#FFFFFF] mt-1.5 uppercase"
            />
          </div>
          <p className="font-mono text-[12px] text-[#FFFFFF]/90 max-w-[430px]">
            Scroll or select any cartridge layer to inspect how an ERC-20 option
            slip encapsulates solvency reserves, live quotes, and Ink 57073
            settlement pins.
          </p>
        </div>

        {/* Mobile Quick Layer Selector */}
        <div className="lg:hidden mt-6 grid grid-cols-4 gap-1.5">
          {LAYER_BRACKETS.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setActiveLayer(b.id)}
              className={`py-2 px-1 font-mono text-[9.5px] font-semibold uppercase border cursor-pointer ${
                activeLayer === b.id
                  ? "bg-[#B8F83B] text-[#111318] border-[#111318]"
                  : "bg-[#FFFFFF]/15 text-[#FFFFFF] border-[#FFFFFF]/70"
              }`}
            >
              {b.code.split(" ")[0]} {b.code.split(" ")[1]}
            </button>
          ))}
        </div>

        {/* 2-Column Sticky Architectural Dissection */}
        <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Sticky Visual Stage */}
          <div className="lg:col-span-6 lg:sticky lg:top-10">
            <div className="relative border border-[#FFFFFF] bg-[#FFFFFF]/12 p-3">
              <span
                aria-hidden="true"
                className="absolute -top-[3px] -right-[3px] w-[6px] h-[6px] bg-[#FFFFFF]"
              />

              <div className="flex items-center justify-between pb-2.5 px-1 font-mono text-[10.5px] uppercase tracking-[0.12em]">
                <span className="text-[#FFFFFF] font-semibold">
                  DISSECTION // {bracket.code}
                </span>
                <span className="px-2 py-0.5 bg-[#B8F83B] text-[#111318] font-semibold">
                  LAYER 0{activeLayer + 1} / 04
                </span>
              </div>

              <div className="relative overflow-hidden border border-[#FFFFFF]/80 bg-[#C7C4FA]">
                <div
                  ref={imgStageRef}
                  className="w-full h-full will-change-transform"
                >
                  <ScrollHalftonePlate
                    src="/plates/slip-anatomy.jpeg"
                    alt="Exploded four-layer isometric voxel anatomy of a Slips Market ERC-20 option slip cartridge"
                    aspectClass="aspect-[4/3]"
                    tone="periwinkle"
                  />
                </div>

                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-[12%] right-[12%] border-2 border-[#B8F83B] transition-all duration-500 ease-out"
                  style={{
                    top: `${bracket.topPct}%`,
                    height: `${bracket.heightPct}%`,
                  }}
                >
                  <span className="absolute -top-[5px] -left-[5px] w-2.5 h-2.5 bg-[#B8F83B] border border-[#111318]" />
                  <span className="absolute -top-[5px] -right-[5px] w-2.5 h-2.5 bg-[#B8F83B] border border-[#111318]" />
                  <span className="absolute -bottom-[5px] -left-[5px] w-2.5 h-2.5 bg-[#B8F83B] border border-[#111318]" />
                  <span className="absolute -bottom-[5px] -right-[5px] w-2.5 h-2.5 bg-[#B8F83B] border border-[#111318]" />
                  <span className="absolute -top-6 right-0 bg-[#111318] text-[#B8F83B] font-mono text-[9.5px] font-semibold px-2 py-0.5 tracking-[0.1em]">
                    {bracket.code}
                  </span>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={onOpenTrade}
                  disabled={!activeSlip}
                  className="px-4 py-2.5 bg-[#B8F83B] hover:bg-[#CCFF66] disabled:opacity-50 border border-[#111318] font-mono text-[11.5px] font-semibold uppercase tracking-[0.08em] text-[#111318] cursor-pointer"
                >
                  TRADE OR MINT SLIPS
                </button>
                <Link
                  href={`/desk?symbol=${encodeURIComponent(sym)}`}
                  className="inline-flex items-center gap-1 px-3.5 py-2.5 border border-[#FFFFFF] hover:bg-[#FFFFFF] hover:text-[#111318] font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#FFFFFF] transition-colors"
                >
                  OPEN /DESK
                  <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                </Link>
              </div>
            </div>
          </div>

          {/* Right Column: 4 Interactive / Scroll-Synced Layer Readout Cards */}
          <div className="lg:col-span-6 space-y-5 lg:py-4">
            {layers.map((layer, idx) => {
              const isActive = idx === activeLayer;
              return (
                <button
                  key={layer.num}
                  ref={(el) => {
                    cardRefs.current[idx] = el;
                  }}
                  type="button"
                  onClick={() => setActiveLayer(idx)}
                  aria-current={isActive ? "step" : undefined}
                  className={`w-full text-left border transition-all p-5 sm:p-6 cursor-pointer ${
                    isActive
                      ? "border-2 border-[#111318] bg-[#FFFFFF] text-[#111318] shadow-[6px_6px_0px_#111318]"
                      : "border-[#FFFFFF]/75 bg-[#FFFFFF]/15 hover:bg-[#FFFFFF]/25 text-[#FFFFFF]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] px-2 py-0.5 border ${
                        isActive
                          ? "bg-[#B8F83B] text-[#111318] border-[#111318]"
                          : "bg-transparent text-[#FFFFFF] border-[#FFFFFF]/70"
                      }`}
                    >
                      {layer.num} · {layer.tag}
                    </span>
                    <span
                      className={`font-pixel text-[18px] leading-none ${
                        isActive ? "text-[#7C69FF]" : "text-[#FFFFFF]/65"
                      }`}
                    >
                      {layer.num}
                    </span>
                  </div>

                  <h3
                    className={`font-pixel text-[17px] sm:text-[20px] uppercase mt-3 ${
                      isActive ? "text-[#111318]" : "text-[#FFFFFF]"
                    }`}
                  >
                    {layer.title}
                  </h3>
                  <p
                    className={`text-[13.5px] mt-2 leading-relaxed ${
                      isActive ? "text-[#525866]" : "text-[#FFFFFF]/90"
                    }`}
                  >
                    {layer.desc}
                  </p>

                  {isActive && layer.readout}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
