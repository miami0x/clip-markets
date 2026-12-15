"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowUpRight } from "lucide-react";
import type { ReferenceTranche, UnderlyingMarket } from "@/lib/protocol/types";
import { Decode } from "@/components/motion/Decode";
import { Odometer } from "@/components/motion/Odometer";
import { ScrollHalftonePlate } from "@/components/motion/ScrollHalftonePlate";

gsap.registerPlugin(ScrollTrigger);

interface ClipFractionalPressProps {
  activeSlip: ReferenceTranche | null;
  activeMarket: UnderlyingMarket | null;
  onOpenMint: () => void;
}

type SpecTabKey = "collateral" | "ticker" | "settlement";

export function ClipFractionalPress({
  activeSlip,
  activeMarket,
  onOpenMint,
}: ClipFractionalPressProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [tab, setTab] = useState<SpecTabKey>("collateral");

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const ctx = gsap.context(() => {
      gsap.from(".press-pin", {
        y: 10,
        scale: 0.96,
        duration: 0.45,
        stagger: 0.12,
        ease: "power2.out",
        immediateRender: false,
        clearProps: "transform",
        scrollTrigger: {
          trigger: ".press-frame",
          start: "top 80%",
          once: true,
        },
      });
    }, el);

    return () => ctx.revert();
  }, []);

  const sym = activeSlip?.symbol ?? activeMarket?.symbol ?? "NVDA";
  const spotUsd = activeSlip?.spotUsd ?? activeMarket?.priceUsd ?? null;
  const slipTicker = activeSlip?.slipTicker ?? null;
  const slipPrice = activeSlip?.pricePerSlip ?? null;
  const strike = activeSlip?.strike ?? null;

  const specTabs: Array<{
    key: SpecTabKey;
    label: string;
    metricLabel: string;
    metricValue: string;
    detail: string;
  }> = [
    {
      key: "collateral",
      label: "COLLATERAL RATIO",
      metricLabel: "100% ESCROWED PER SHARE",
      metricValue:
        spotUsd !== null
          ? `1.00 ${sym} ($${spotUsd.toFixed(2)})`
          : "LIVE FEED UNAVAILABLE",
      detail:
        activeSlip?.side === "put" && strike !== null
          ? `Put writers lock $${strike.toFixed(
              2
            )} USDG per share in ClipFactory to stamp 1,000 fungible ${slipTicker} slips.`
          : `Call writers lock 1.00 tokenized ${sym} share on Chain 4663 to stamp 1,000 fungible ${
              slipTicker ?? "ERC-20"
            } slips — zero under-collateralized leverage.`,
    },
    {
      key: "ticker",
      label: "TICKER SCHEMA",
      metricLabel: "DETERMINISTIC ERC-20 SYMBOL",
      metricValue: slipTicker ?? "AWAITING LIVE QUOTE",
      detail:
        slipPrice !== null
          ? `Keyed to (underlying, isCall, strikeE8, expiry). Every writer targeting the same tranche mints the exact same ERC-20 priced near $${slipPrice.toFixed(
              4
            )} / slip.`
          : "Keyed to (underlying, isCall, strikeE8, expiry) so every writer pools into one liquid Uniswap v4 token.",
    },
    {
      key: "settlement",
      label: "4663 SETTLEMENT",
      metricLabel: "EUROPEAN EXPIRY · 21:00 UTC",
      metricValue:
        activeSlip !== null
          ? `${activeSlip.expiryLabel} · K $${activeSlip.strike.toFixed(0)}`
          : "CHAIN ID 4663",
      detail:
        "Exit early at any 4663 block by swapping slips on Uniswap v4, or exercise in-the-money slips at UTC 21:00 settlement for exact intrinsic value.",
    },
  ];

  const activeSpec = specTabs.find((t) => t.key === tab) ?? specTabs[0];

  return (
    <section
      ref={sectionRef}
      id="press"
      className="w-full border-t border-[#111318] bg-[#F2F3F5] py-16 sm:py-24 scroll-mt-4"
    >
      <div className="max-w-[1320px] mx-auto px-5 sm:px-8 lg:px-10">
        {/* Section Header Bar */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[#111318] rule-endcap">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#7C69FF] font-semibold">
              01 · THE FRACTIONAL PRESS
            </div>
            <Decode
              as="h2"
              text={"ONE SHARE IN.\n*1,000 COINS OUT.*"}
              className="font-pixel text-[24px] sm:text-[36px] leading-[1.08] text-[#111318] mt-1.5 uppercase"
            />
          </div>
          <div className="font-mono text-[11.5px] text-[#525866] max-w-[380px]">
            Standard options trap capital inside whole-lot contracts. The Clip
            press stamps one Robinhood Chain share into 1,000 liquid ERC-20
            option slips.
          </div>
        </div>

        {/* 12-Col Editorial-Architectural Split */}
        <div className="mt-9 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Left Column (5 cols): Breakdown + 3 Clickable Live Spec Tabs */}
          <div className="lg:col-span-5 space-y-5">
            <div className="border border-[#111318] bg-[#FFFFFF] p-4 sm:p-5">
              <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#525866]">
                LIVE CONVERSION RATIO · ROBINHOOD CHAIN 4663
              </div>
              <div className="mt-2 flex flex-wrap items-baseline gap-2 font-mono">
                <span className="text-[20px] sm:text-[22px] font-semibold text-[#111318]">
                  1.00 {sym}
                </span>
                <span className="text-[#7C69FF] font-bold">→</span>
                <span className="text-[20px] sm:text-[22px] font-semibold px-2 py-0.5 bg-[#B8F83B] border border-[#111318] text-[#111318]">
                  1,000 SLIPS
                </span>
              </div>
              <p className="mt-3 text-[14px] text-[#525866] leading-relaxed">
                {spotUsd !== null && slipPrice !== null && slipTicker ? (
                  <>
                    At live 4663 spot{" "}
                    <strong className="font-mono text-[#111318]">
                      <Odometer value={`$${spotUsd.toFixed(2)}`} />
                    </strong>
                    , one fractional{" "}
                    <code className="font-mono text-[12px] text-[#7C69FF] font-semibold">
                      {slipTicker}
                    </code>{" "}
                    slip prices at{" "}
                    <strong className="font-mono text-[#0E9F6E]">
                      <Odometer value={`$${slipPrice.toFixed(4)}`} />
                    </strong>
                    — making stock option exposure tradeable down to sub-cent
                    sizing in any EVM wallet.
                  </>
                ) : (
                  "One locked RWA stock token mints 1,000 fungible ERC-20 option slips tradeable down to sub-cent sizing in any EVM wallet."
                )}
              </p>
            </div>

            {/* 3 Clickable Live Spec Tabs */}
            <div className="border border-[#111318] bg-[#FFFFFF]">
              <div
                className="grid grid-cols-3 border-b border-[#111318]"
                role="tablist"
                aria-label="Fractional press specifications"
              >
                {specTabs.map((item, idx) => {
                  const active = item.key === tab;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setTab(item.key)}
                      className={`py-2.5 px-2 font-mono text-[10px] sm:text-[10.5px] font-semibold uppercase tracking-[0.06em] transition-colors cursor-pointer ${
                        idx > 0 ? "border-l border-[#111318]" : ""
                      } ${
                        active
                          ? "bg-[#111318] text-[#B8F83B]"
                          : "bg-[#F2F3F5] text-[#525866] hover:text-[#111318]"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <div className="p-4 space-y-2">
                <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#7C69FF] font-semibold">
                  {activeSpec.metricLabel}
                </div>
                <div className="font-pixel text-[17px] sm:text-[19px] text-[#111318]">
                  {activeSpec.metricValue}
                </div>
                <p className="text-[13.5px] text-[#525866] leading-relaxed">
                  {activeSpec.detail}
                </p>
              </div>
            </div>

            {/* Action Row */}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onOpenMint}
                disabled={!activeSlip}
                className="px-4 py-2.5 bg-[#B8F83B] hover:bg-[#CCFF66] disabled:opacity-40 border border-[#111318] font-mono text-[11.5px] font-semibold uppercase tracking-[0.08em] text-[#111318] cursor-pointer"
              >
                INSPECT MINT CALLDATA
              </button>
              <Link
                href={`/desk?symbol=${encodeURIComponent(sym)}`}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#FFFFFF] hover:bg-[#111318] hover:text-[#FFFFFF] border border-[#111318] font-mono text-[11.5px] font-semibold uppercase tracking-[0.08em] text-[#111318] transition-colors"
              >
                PRICE {sym} ON DESK
                <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.75} />
              </Link>
            </div>
          </div>

          {/* Right Column (7 cols): Vault Press Voxel Plate + 3 Coordinate Callout Pins */}
          <div className="lg:col-span-7">
            <div className="press-frame relative border border-[#111318] bg-[#FFFFFF] p-2.5 shadow-[6px_6px_0px_#111318]">
              {/* Plate header strip */}
              <div className="flex items-center justify-between px-2 pb-2 font-mono text-[10px] uppercase tracking-[0.12em] text-[#525866]">
                <span>FIG 01 // CLIPFACTORY DIE PRESS</span>
                <span className="text-[#111318] font-semibold">
                  1 : 1,000 RATIO
                </span>
              </div>

              <div className="relative border border-[#111318]">
                <ScrollHalftonePlate
                  src="/plates/vault-press.jpeg"
                  alt="Isometric voxel diagram of ClipFactory fractional press converting one silver stock share into 1,000 acid-lime ERC-20 option slips"
                  aspectClass="aspect-[16/9]"
                  tone="paper"
                  interactiveTilt
                />

                {/* Pin 01: RWA Share In (top-left over silver share cube) */}
                <div className="press-pin hidden sm:flex items-center gap-1.5 absolute top-[8%] left-[4%] bg-[#FFFFFF]/95 border border-[#111318] px-2.5 py-1 shadow-[2px_2px_0px_#111318]">
                  <span className="w-2 h-2 bg-[#111318]" />
                  <Decode
                    as="span"
                    speed={22}
                    text="01 · RWA SHARE IN"
                    className="font-mono text-[10px] font-semibold uppercase text-[#111318]"
                  />
                </div>

                {/* Pin 02: Clip Factory Die (top-right over periwinkle hydraulic press) */}
                <div className="press-pin hidden sm:flex items-center gap-1.5 absolute top-[14%] right-[4%] bg-[#9482FF] border border-[#111318] px-2.5 py-1 shadow-[2px_2px_0px_#111318]">
                  <span className="w-2 h-2 bg-[#FFFFFF]" />
                  <Decode
                    as="span"
                    speed={22}
                    delay={120}
                    text="02 · CLIP FACTORY DIE"
                    className="font-mono text-[10px] font-semibold uppercase text-[#FFFFFF]"
                  />
                </div>

                {/* Pin 03: 1,000 ERC-20 Slips (bottom-right over lime slip conveyor) */}
                <div className="press-pin hidden sm:flex items-center gap-1.5 absolute bottom-[8%] right-[4%] bg-[#B8F83B] border border-[#111318] px-2.5 py-1 shadow-[2px_2px_0px_#111318]">
                  <span className="w-2 h-2 bg-[#111318]" />
                  <Decode
                    as="span"
                    speed={22}
                    delay={220}
                    text="03 · 1,000 ERC-20 SLIPS"
                    className="font-mono text-[10px] font-semibold uppercase text-[#111318]"
                  />
                </div>
              </div>

              {/* Mobile Legend Row (keeps plate completely clean on narrow viewports) */}
              <div className="sm:hidden mt-2 grid grid-cols-3 gap-1.5 font-mono text-[9px] font-semibold uppercase">
                <div className="border border-[#111318] bg-[#F2F3F5] px-1.5 py-1 text-center">
                  01 SHARE IN
                </div>
                <div className="border border-[#111318] bg-[#9482FF] text-[#FFFFFF] px-1.5 py-1 text-center">
                  02 DIE PRESS
                </div>
                <div className="border border-[#111318] bg-[#B8F83B] text-[#111318] px-1.5 py-1 text-center">
                  03 1K SLIPS
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
