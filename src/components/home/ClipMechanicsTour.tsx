"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowUpRight } from "lucide-react";
import {
  priceOptionSlip,
  resolveExpiryTimestamp,
} from "@/lib/pricing/blackScholes";
import type { OptionSide, ReferenceTranche } from "@/lib/protocol/types";
import { Decode } from "@/components/motion/Decode";
import { PayoffChart } from "@/components/PayoffChart";

gsap.registerPlugin(ScrollTrigger);

interface ClipMechanicsTourProps {
  selectedTranche: ReferenceTranche | null;
  anchorNowMs: number;
  onOpenMint: () => void;
}

const MECHANIC_STEPS = [
  {
    num: "01",
    tag: "ESCROW",
    title: "Lock Stock Collateral",
    desc: "Deposit 100% collateral into the non-custodial ClipFactory vault on Robinhood Chain 4663: tokenized RWA shares for covered calls, or USDC/USDG for cash-secured puts.",
    formulaA: "Collateral_call = Shares · Stock_4663",
    formulaB: "Collateral_put  = K × Shares (USDG)",
  },
  {
    num: "02",
    tag: "FRACTIONALIZE",
    title: "Mint 1,000 ERC-20 Slips",
    desc: "Every 1 locked share mints exactly 1,000 fungible OptionSlipERC20 tokens deterministically keyed to (underlying, isCall, strike, expiry) so liquidity merges into one ticker.",
    formulaA: "Slips_minted = Shares × 1,000",
    formulaB: "Price_slip   = Premium_BS / 1,000",
  },
  {
    num: "03",
    tag: "AMM LIQUIDITY",
    title: "Trade 24/7 on Uniswap v4",
    desc: "Because slips are standard ERC-20 tokens, traders buy or sell fractional exposure on continuous Uniswap v4 pools at any 4663 block — zero bilateral lock-in.",
    formulaA: "Pool Curve = x · y = k (Slip / USDG)",
    formulaB: "Early Exit = Swap any block < Expiry",
  },
  {
    num: "04",
    tag: "SETTLEMENT",
    title: "Cash / Physical Exercise",
    desc: "Holders of in-the-money slips exercise at UTC 21:00 settlement for exact intrinsic stock or strike value; out-of-the-money writers reclaim 100% of locked collateral.",
    formulaA: "Payoff_call    = max(S_T - K, 0) / 1000",
    formulaB: "Breakeven_call = K + (Slip × 1000)",
  },
] as const;

function roundStrikeClean(val: number): number {
  if (val >= 200) return Math.round(val / 5) * 5;
  if (val >= 50) return Math.round(val);
  return Number((Math.round(val * 2) / 2).toFixed(2));
}

export function ClipMechanicsTour({
  selectedTranche,
  anchorNowMs,
  onOpenMint,
}: ClipMechanicsTourProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const stepRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [activeStep, setActiveStep] = useState(0);
  const [sideOverride, setSideOverride] = useState<OptionSide | null>(null);
  const [strikeOffsetPct, setStrikeOffsetPct] = useState<number | null>(null);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;

    const ctx = gsap.context(() => {
      stepRefs.current.forEach((node, idx) => {
        if (!node) return;
        ScrollTrigger.create({
          trigger: node,
          start: "top 60%",
          end: "bottom 40%",
          onEnter: () => setActiveStep(idx),
          onEnterBack: () => setActiveStep(idx),
        });
      });

      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        gsap.from(".mech-step-card", {
          x: -12,
          duration: 0.42,
          stagger: 0.08,
          ease: "power2.out",
          immediateRender: false,
          clearProps: "transform",
          scrollTrigger: {
            trigger: section,
            start: "top 80%",
            once: true,
          },
        });
      }
    }, section);

    return () => ctx.revert();
  }, []);

  const effectiveSide: OptionSide =
    sideOverride ?? selectedTranche?.side ?? "call";

  const liveQuote = useMemo(() => {
    if (!selectedTranche) return null;
    const strike =
      strikeOffsetPct !== null
        ? roundStrikeClean(selectedTranche.spotUsd * (1 + strikeOffsetPct))
        : selectedTranche.strike;

    return priceOptionSlip({
      symbol: selectedTranche.symbol,
      spotUsd: selectedTranche.spotUsd,
      side: effectiveSide,
      strike,
      expiryDays: selectedTranche.expiryDays,
      expiryTimestamp: resolveExpiryTimestamp(
        selectedTranche.expiryDays,
        anchorNowMs
      ),
      ivPct: selectedTranche.ivPct,
      shares: 1,
    });
  }, [selectedTranche, effectiveSide, strikeOffsetPct, anchorNowMs]);

  const currentStep = MECHANIC_STEPS[activeStep];

  return (
    <section
      ref={sectionRef}
      id="mechanics"
      className="w-full border-t border-[#111318] bg-[#F2F3F5] py-16 sm:py-24 scroll-mt-4"
    >
      <div className="max-w-[1320px] mx-auto px-5 sm:px-8 lg:px-10">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[#111318] rule-endcap">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#7C69FF] font-semibold">
              04 · HOW IT WORKS
            </div>
            <Decode
              as="h2"
              text="FROM SHARE TO *UNISWAP V4 SLIP.*"
              className="font-pixel text-[24px] sm:text-[36px] leading-[1.08] text-[#111318] mt-1.5 uppercase"
            />
          </div>
          <Link
            href={
              selectedTranche
                ? `/desk?symbol=${encodeURIComponent(selectedTranche.symbol)}`
                : "/desk"
            }
            className="inline-flex items-center gap-1.5 px-4 py-2.5 border border-[#111318] bg-[#B8F83B] hover:bg-[#CCFF66] font-mono text-[11.5px] font-semibold uppercase tracking-[0.08em] text-[#111318] transition-colors"
          >
            OPEN FULL PRICING DESK
            <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.75} />
          </Link>
        </div>

        {/* 2-Column Sticky Mechanics Tour */}
        <div className="mt-9 grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
          {/* Left Column: 4 Interactive / GSAP ScrollTrigger-Synced Steps */}
          <div className="lg:col-span-5 space-y-3.5">
            {MECHANIC_STEPS.map((step, idx) => {
              const isActive = idx === activeStep;
              return (
                <button
                  key={step.num}
                  ref={(el) => {
                    stepRefs.current[idx] = el;
                  }}
                  type="button"
                  onClick={() => setActiveStep(idx)}
                  aria-current={isActive ? "step" : undefined}
                  className={`mech-step-card w-full text-left border p-4 sm:p-5 transition-all cursor-pointer ${
                    isActive
                      ? "border-2 border-[#111318] bg-[#FFFFFF] shadow-[5px_5px_0px_#111318]"
                      : "border-[#111318]/45 bg-[#FFFFFF]/75 hover:border-[#111318] hover:bg-[#FFFFFF]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] px-2 py-0.5 border border-[#111318] ${
                        isActive
                          ? "bg-[#B8F83B] text-[#111318]"
                          : "bg-[#F2F3F5] text-[#525866]"
                      }`}
                    >
                      {step.num} · {step.tag}
                    </span>
                    <span
                      className={`font-pixel text-[14px] ${
                        isActive ? "text-[#7C69FF]" : "text-[#525866]/50"
                      }`}
                    >
                      {step.num}/04
                    </span>
                  </div>

                  <h3 className="font-pixel text-[17px] sm:text-[19px] text-[#111318] mt-3 uppercase">
                    {step.title}
                  </h3>
                  <p className="text-[13.5px] text-[#525866] mt-2 leading-relaxed">
                    {step.desc}
                  </p>

                  <div className="mt-3.5 border border-[#111318] bg-[#F2F3F5] px-3 py-2 font-mono text-[11px] text-[#111318] space-y-0.5">
                    <div>{step.formulaA}</div>
                    <div className="text-[#525866]">{step.formulaB}</div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Sticky Stage: Daylight Risograph Dot Grid + Active Formula + Interactive Live PayoffChart */}
          <div className="lg:col-span-7 lg:sticky lg:top-8">
            <div
              className="relative border-2 border-[#111318] bg-[#FFFFFF] shadow-[6px_6px_0px_#111318] overflow-hidden"
              style={{
                backgroundImage:
                  "radial-gradient(rgba(148,130,255,0.28) 1.25px, transparent 1.25px), radial-gradient(rgba(17,19,24,0.12) 1px, transparent 1px)",
                backgroundSize: "18px 18px, 18px 18px",
                backgroundPosition: "0 0, 9px 9px",
              }}
            >
              {/* Corner Registration Marks */}
              <span
                aria-hidden="true"
                className="absolute top-0 left-0 w-2.5 h-2.5 bg-[#111318] z-10"
              />
              <span
                aria-hidden="true"
                className="absolute top-0 right-0 w-2.5 h-2.5 bg-[#B8F83B] border-l border-b border-[#111318] z-10"
              />

              {/* Foreground Interactive Stage Content */}
              <div className="relative z-10 p-4 sm:p-6 space-y-4">
                {/* Active Step HUD Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border border-[#111318] bg-[#FFFFFF] px-3.5 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="font-pixel text-[16px] px-2 py-0.5 bg-[#111318] text-[#B8F83B]">
                      {currentStep.num}
                    </span>
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#7C69FF] font-semibold">
                        ACTIVE STAGE // {currentStep.tag}
                      </div>
                      <div className="font-mono text-[12px] font-semibold text-[#111318]">
                        {currentStep.formulaA}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenMint}
                    disabled={!liveQuote}
                    className="px-3 py-1.5 bg-[#B8F83B] hover:bg-[#CCFF66] disabled:opacity-40 border border-[#111318] font-mono text-[11px] font-semibold uppercase text-[#111318] cursor-pointer"
                  >
                    Inspect Calldata
                  </button>
                </div>

                {/* Quick Call/Put & Strike Tweak Controls */}
                {selectedTranche && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border border-[#111318] bg-[#FFFFFF] px-3.5 py-2">
                    <div className="inline-flex border border-[#111318]">
                      <button
                        type="button"
                        onClick={() => setSideOverride("call")}
                        className={`px-3 py-1 font-mono text-[11px] font-semibold uppercase cursor-pointer ${
                          effectiveSide === "call"
                            ? "bg-[#0E9F6E] text-[#FFFFFF]"
                            : "bg-[#FFFFFF] text-[#525866]"
                        }`}
                      >
                        Call
                      </button>
                      <button
                        type="button"
                        onClick={() => setSideOverride("put")}
                        className={`px-3 py-1 font-mono text-[11px] font-semibold uppercase border-l border-[#111318] cursor-pointer ${
                          effectiveSide === "put"
                            ? "bg-[#D93838] text-[#FFFFFF]"
                            : "bg-[#FFFFFF] text-[#525866]"
                        }`}
                      >
                        Put
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 font-mono text-[10.5px]">
                      <span className="text-[#525866] uppercase mr-1 hidden sm:inline">
                        Strike:
                      </span>
                      {(effectiveSide === "call"
                        ? [
                            { label: "ATM", offset: 0 },
                            { label: "+5%", offset: 0.05 },
                            { label: "+10%", offset: 0.1 },
                          ]
                        : [
                            { label: "ATM", offset: 0 },
                            { label: "-5%", offset: -0.05 },
                            { label: "-10%", offset: -0.1 },
                          ]
                      ).map((preset) => {
                        const active = strikeOffsetPct === preset.offset;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => setStrikeOffsetPct(preset.offset)}
                            className={`px-2 py-1 border border-[#111318] cursor-pointer ${
                              active
                                ? "bg-[#9482FF] text-[#FFFFFF] font-semibold"
                                : "bg-[#F2F3F5] hover:bg-[#E5E7EE] text-[#111318]"
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Live Interactive PayoffChart */}
                {liveQuote ? (
                  <PayoffChart quote={liveQuote} />
                ) : (
                  <div className="border border-[#111318] bg-[#FFFFFF] p-8 text-center font-mono text-[12px] text-[#525866]">
                    Live 4663 payoff curve unavailable until upstream DEX quotes
                    load.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
