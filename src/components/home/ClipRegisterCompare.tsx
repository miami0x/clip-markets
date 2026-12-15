"use client";

import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { Decode } from "@/components/motion/Decode";

gsap.registerPlugin(ScrollTrigger);

const MATRIX_ROWS = [
  {
    dimension: "Liquidity Model",
    otc: "Isolated bilateral P2P order slots waiting for single counterparties.",
    clip: "Fungible ERC-20 tranches pooled in continuous Uniswap v4 AMMs.",
  },
  {
    dimension: "Minimum Ticket Size",
    otc: "Locked to full-share maker lots or rigid 100-share contract walls.",
    clip: "1 share = 1,000 slips — enter or exit down to fractional cents.",
  },
  {
    dimension: "Pricing & Discovery",
    otc: "Stale manual asks with wide bid-ask gaps between updates.",
    clip: "Continuous x·y=k curve pricing plus arbitrageur Black-Scholes convergence.",
  },
  {
    dimension: "DeFi Composability",
    otc: "Non-fungible desk order IDs trapped inside a closed clearing contract.",
    clip: "Standard ERC-20 transfers, LP positions, routers, vaults, and wallets.",
  },
  {
    dimension: "Exit Before Expiry",
    otc: "Hold to expiry or beg for a secondary OTC fill on your exact slot.",
    clip: "Swap slips back into USDG/USDC on Uniswap at any 4663 block.",
  },
] as const;

export function ClipRegisterCompare() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const userTouchedRef = useRef(false);
  const demoTlRef = useRef<gsap.core.Timeline | null>(null);
  const [splitPct, setSplitPct] = useState(50);

  const stopDemoSweep = () => {
    userTouchedRef.current = true;
    if (demoTlRef.current) {
      demoTlRef.current.kill();
      demoTlRef.current = null;
    }
  };

  useEffect(() => {
    const section = sectionRef.current;
    const stage = stageRef.current;
    if (!section || !stage) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const ctx = gsap.context(() => {
      // One-shot interactive demo sweep on first viewport entry (50% -> 28% -> 68% -> 50%)
      const proxy = { val: 50 };
      ScrollTrigger.create({
        trigger: stage,
        start: "top 72%",
        once: true,
        onEnter: () => {
          if (userTouchedRef.current) return;
          const tl = gsap.timeline();
          demoTlRef.current = tl;
          tl.to(proxy, {
            val: 28,
            duration: 0.75,
            ease: "power2.inOut",
            onUpdate: () => {
              if (!userTouchedRef.current) setSplitPct(Math.round(proxy.val));
            },
          })
            .to(proxy, {
              val: 68,
              duration: 1.05,
              ease: "power2.inOut",
              onUpdate: () => {
                if (!userTouchedRef.current) setSplitPct(Math.round(proxy.val));
              },
            })
            .to(proxy, {
              val: 50,
              duration: 0.75,
              ease: "power2.out",
              onUpdate: () => {
                if (!userTouchedRef.current) setSplitPct(Math.round(proxy.val));
              },
            });
        },
      });

      // Staggered matrix row reveals (visible by default; subtle kinetic lift on scroll)
      gsap.from(".cmp-matrix-row", {
        y: 12,
        duration: 0.42,
        stagger: 0.06,
        ease: "power2.out",
        immediateRender: false,
        clearProps: "transform",
        scrollTrigger: {
          trigger: ".cmp-matrix-wrap",
          start: "top 85%",
          once: true,
        },
      });
    }, section);

    return () => {
      demoTlRef.current?.kill();
      ctx.revert();
    };
  }, []);

  return (
    <section
      ref={sectionRef}
      id="compare"
      className="w-full border-t border-[#111318] bg-[#FFFFFF] py-16 sm:py-24 scroll-mt-4"
    >
      <div className="max-w-[1320px] mx-auto px-5 sm:px-8 lg:px-10">
        {/* Section Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[#111318] rule-endcap">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#7C69FF] font-semibold">
              02 · WHY CLIP
            </div>
            <Decode
              as="h2"
              text="OFF-REGISTER STALLS VS *ERC-20 SLIPS.*"
              className="font-pixel text-[24px] sm:text-[36px] leading-[1.08] text-[#111318] mt-1.5 uppercase"
            />
          </div>
          <p className="font-mono text-[12px] text-[#525866] max-w-[440px]">
            Drag the plate to compare locked, illiquid P2P option stalls on the
            left against fungible Clip ERC-20 slips pouring into Uniswap v4
            liquidity on the right.
          </p>
        </div>

        {/* Draggable Dual Isometric Voxel Plate Compare Stage */}
        <div
          ref={stageRef}
          className="mt-8 relative border-2 border-[#111318] bg-[#F2F3F5] aspect-[16/9] min-h-[260px] max-h-[580px] w-full select-none overflow-hidden shadow-[6px_6px_0px_#111318]"
        >
          {/* RIGHT PLATE (Full background — In-Register / CLIP ERC-20 SLIPS · UNISWAP V4 LIQUID) */}
          <div className="absolute inset-0 bg-[#F2F3F5]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/plates/clip-pool-plate.jpeg"
              alt="Clip ERC-20 option slips pouring into continuous Uniswap v4 liquidity basin"
              loading="eager"
              decoding="sync"
              className="w-full h-full object-cover block"
            />

            {/* Razor-sharp periwinkle/acid-lime framing accents */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 border-4 border-[#9482FF]/35"
            />

            {/* Top-Right Badge */}
            <div className="pointer-events-none absolute top-3 right-3 sm:top-5 sm:right-5 bg-[#FFFFFF]/95 border border-[#111318] px-2.5 py-1.5 sm:px-3.5 sm:py-2 text-right shadow-[3px_3px_0px_#111318]">
              <div className="font-mono text-[8.5px] sm:text-[10px] uppercase tracking-[0.12em] text-[#7C69FF] font-semibold">
                IN REGISTER · UNISWAP V4 LIQUID
              </div>
              <div className="font-pixel text-[12px] sm:text-[19px] leading-tight text-[#111318] mt-0.5">
                CLIP ERC-20 SLIPS
              </div>
            </div>

            {/* Bottom-Right Chip */}
            <div className="pointer-events-none absolute bottom-3 right-3 sm:bottom-5 sm:right-5 flex items-center gap-2 font-mono text-[9.5px] sm:text-[11px]">
              <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 bg-[#B8F83B] border border-[#111318] font-semibold text-[#111318]">
                1 SHARE = 1,000 SLIPS
              </span>
              <span className="hidden md:inline px-2.5 py-1 bg-[#FFFFFF]/95 border border-[#111318] text-[#111318]">
                24/7 AMM EXIT · ROUTER COMPOSABLE
              </span>
            </div>
          </div>

          {/* LEFT PLATE (Clipped by splitPct — Off-Register / DEAD OTC OPTION STALLS · ILLIQUID) */}
          <div
            className="absolute inset-0 bg-[#E8E9EE]"
            style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/plates/otc-stall-plate.jpeg"
              alt="Fragmented illiquid OTC option stalls with padlocked crates and broken conveyors"
              loading="eager"
              decoding="sync"
              className="w-full h-full object-cover block saturate-[0.82] contrast-[1.06]"
            />

            {/* Subtle off-register crimson/charcoal scanline overlay */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundImage:
                  "repeating-linear-gradient(0deg, rgba(217,56,56,0.06) 0px, rgba(217,56,56,0.06) 1px, transparent 1px, transparent 5px)",
              }}
            />

            {/* Top-Left Badge */}
            <div className="pointer-events-none absolute top-3 left-3 sm:top-5 sm:left-5 bg-[#FFFFFF]/95 border border-[#D93838] px-2.5 py-1.5 sm:px-3.5 sm:py-2 shadow-[3px_3px_0px_#D93838]">
              <div className="font-mono text-[8.5px] sm:text-[10px] uppercase tracking-[0.12em] text-[#D93838] font-semibold">
                OFF REGISTER · ILLIQUID
              </div>
              <div className="font-pixel text-[12px] sm:text-[19px] leading-tight text-[#111318] mt-0.5">
                DEAD OTC OPTION STALLS
              </div>
            </div>

            {/* Bottom-Left Chip */}
            <div className="pointer-events-none absolute bottom-3 left-3 sm:bottom-5 sm:left-5 flex items-center gap-2 font-mono text-[9.5px] sm:text-[11px]">
              <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 bg-[#FCECEC] border border-[#D93838] font-semibold text-[#D93838]">
                UNFILLED P2P SLOTS
              </span>
              <span className="hidden md:inline px-2.5 py-1 bg-[#FFFFFF]/95 border border-[#111318] text-[#525866]">
                100-SHARE LOT WALLS · STALE QUOTES
              </span>
            </div>
          </div>

          {/* Vertical Split Line & Acid-Lime Drag Handle */}
          <div
            className="pointer-events-none absolute top-0 bottom-0 z-20"
            style={{ left: `${splitPct}%` }}
          >
            <div className="w-[2px] h-full -ml-[1px] bg-[#111318]" />
            <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex flex-col items-center">
              <div className="px-3 py-1.5 bg-[#B8F83B] border-2 border-[#111318] font-mono text-[11px] font-semibold text-[#111318] whitespace-nowrap shadow-[2px_2px_0px_#111318]">
                ◂ DRAG ▸
              </div>
            </div>
          </div>

          {/* Accessible Range Input Overlay (Mouse + Touch + Keyboard) */}
          <input
            type="range"
            min={6}
            max={94}
            step={1}
            value={splitPct}
            onPointerDown={stopDemoSweep}
            onTouchStart={stopDemoSweep}
            onChange={(e) => {
              stopDemoSweep();
              setSplitPct(Number(e.target.value));
            }}
            aria-label="Compare Dead OTC Option Stalls on left with Clip ERC-20 Slips on right"
            className="absolute inset-0 z-30 w-full h-full opacity-0 cursor-ew-resize"
          />
        </div>

        {/* Crisp 1px Solid #111318 5-Row Comparison Matrix */}
        <div className="cmp-matrix-wrap mt-8">
          <div className="hidden md:block border border-[#111318] bg-[#FFFFFF]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#111318] bg-[#F2F3F5] font-mono text-[11px] uppercase tracking-[0.1em]">
                  <th className="py-3.5 px-4 text-[#525866] w-[22%]">
                    Dimension
                  </th>
                  <th className="py-3.5 px-4 text-[#D93838] w-[39%] border-l border-[#111318]">
                    Dead OTC Option Stalls
                  </th>
                  <th className="py-3.5 px-4 text-[#111318] w-[39%] border-l border-[#111318] bg-[#B8F83B]/40">
                    Clip ERC-20 Slips
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111318] text-[13.5px]">
                {MATRIX_ROWS.map((row) => (
                  <tr key={row.dimension} className="cmp-matrix-row">
                    <td className="py-3.5 px-4 font-mono text-[12px] font-semibold text-[#111318]">
                      {row.dimension}
                    </td>
                    <td className="py-3.5 px-4 text-[#525866] border-l border-[#111318]">
                      {row.otc}
                    </td>
                    <td className="py-3.5 px-4 text-[#111318] font-medium border-l border-[#111318] bg-[#B8F83B]/10">
                      {row.clip}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Comparison Cards */}
          <div className="md:hidden space-y-2.5">
            {MATRIX_ROWS.map((row) => (
              <div
                key={row.dimension}
                className="cmp-matrix-row border border-[#111318] bg-[#FFFFFF]"
              >
                <div className="px-3.5 py-2 border-b border-[#111318] bg-[#F2F3F5] font-mono text-[11px] font-semibold uppercase tracking-wider text-[#111318]">
                  {row.dimension}
                </div>
                <div className="p-3.5 space-y-2 text-[13px]">
                  <div>
                    <div className="font-mono text-[9.5px] uppercase text-[#D93838] font-semibold">
                      OTC Option Stalls
                    </div>
                    <div className="text-[#525866] mt-0.5">{row.otc}</div>
                  </div>
                  <div className="pt-2 border-t border-[#111318] bg-[#B8F83B]/18 -mx-3.5 -mb-3.5 px-3.5 py-2.5">
                    <div className="font-mono text-[9.5px] uppercase text-[#111318] font-semibold">
                      Clip ERC-20 Slips
                    </div>
                    <div className="text-[#111318] font-medium mt-0.5">
                      {row.clip}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
