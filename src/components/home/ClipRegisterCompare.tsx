"use client";

import { useState } from "react";
import { Decode } from "@/components/motion/Decode";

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
  const [splitPct, setSplitPct] = useState(50);

  return (
    <section
      id="compare"
      className="w-full border-t border-[#111318] bg-[#F2F3F5] py-14 sm:py-16 scroll-mt-4"
    >
      <div className="max-w-[1320px] mx-auto px-5 sm:px-8 lg:px-10">
        {/* Section Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[#111318] rule-endcap">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#7C69FF] font-semibold">
              01 · WHY CLIP
            </div>
            <Decode
              as="h2"
              text="OFF-REGISTER STALLS VS *ERC-20 SLIPS.*"
              className="font-pixel text-[24px] sm:text-[34px] leading-[1.1] text-[#111318] mt-1.5 uppercase"
            />
          </div>
          <p className="font-mono text-[12px] text-[#525866] max-w-[420px]">
            Drag the register plate to compare fragmented P2P option stalls
            against fungible Clip ERC-20 slips routed into Uniswap v4.
          </p>
        </div>

        {/* Draggable Daylight Register Compare Frame */}
        <div className="mt-7 relative border border-[#111318] bg-[#FFFFFF] h-[300px] sm:h-[340px] select-none overflow-hidden">
          {/* RIGHT PLATE (Full background — In-Register / Liquid CLIP ERC-20 SLIPS) */}
          <div className="absolute inset-0 bg-[#FFFFFF] flex flex-col justify-between p-5 sm:p-7">
            <div className="flex items-start justify-between">
              <div />
              <div className="text-right">
                <div className="font-mono text-[9px] sm:text-[10px] uppercase tracking-[0.12em] text-[#7C69FF] font-semibold">
                  IN REGISTER · 4663
                </div>
                <div className="font-pixel text-[13px] sm:text-[24px] leading-tight text-[#111318] mt-0.5">
                  CLIP ERC-20 SLIPS
                </div>
              </div>
            </div>

            {/* Clean in-register geometric AMM schematic */}
            <svg
              viewBox="0 0 920 180"
              className="w-full h-[175px] sm:h-[205px]"
              aria-hidden="true"
            >
              {/* Crisp periwinkle/paper dot grid */}
              <defs>
                <pattern
                  id="clip-grid-right"
                  width="18"
                  height="18"
                  patternUnits="userSpaceOnUse"
                >
                  <circle cx="9" cy="9" r="1.1" fill="#9482FF" fillOpacity="0.35" />
                </pattern>
              </defs>
              <rect width="920" height="180" fill="url(#clip-grid-right)" />

              {/* Left-to-right aligned clearing pipeline */}
              <g transform="translate(460, 14)">
                {/* Locked collateral box */}
                <rect
                  x="0"
                  y="24"
                  width="120"
                  height="96"
                  fill="#F2F3F5"
                  stroke="#111318"
                  strokeWidth="1.5"
                />
                <rect x="0" y="24" width="120" height="22" fill="#9482FF" stroke="#111318" strokeWidth="1.5" />
                <text x="10" y="39" fill="#FFFFFF" fontSize="10" fontFamily="monospace" fontWeight="700">
                  1 NVDA LOCK
                </text>
                <text x="10" y="68" fill="#111318" fontSize="11" fontFamily="monospace" fontWeight="600">
                  1,000 SLIPS
                </text>
                <text x="10" y="88" fill="#525866" fontSize="10" fontFamily="monospace">
                  cNVDA-131
                </text>
                <rect x="10" y="98" width="96" height="14" fill="#B8F83B" stroke="#111318" strokeWidth="1" />
                <text x="58" y="109" textAnchor="middle" fill="#111318" fontSize="9" fontFamily="monospace" fontWeight="700">
                  FUNGIBLE ERC-20
                </text>

                {/* Crisp connector */}
                <line x1="120" y1="72" x2="178" y2="72" stroke="#111318" strokeWidth="2" />
                <polygon points="178,66 190,72 178,78" fill="#B8F83B" stroke="#111318" strokeWidth="1.2" />

                {/* Uniswap v4 Continuous Pool */}
                <rect
                  x="194"
                  y="14"
                  width="246"
                  height="118"
                  fill="#FFFFFF"
                  stroke="#111318"
                  strokeWidth="1.75"
                />
                <rect x="194" y="14" width="246" height="24" fill="#111318" />
                <text x="206" y="30" fill="#B8F83B" fontSize="10.5" fontFamily="monospace" fontWeight="700">
                  UNISWAP V4 · CONTINUOUS AMM
                </text>
                {/* x*y=k curve */}
                <line x1="214" y1="112" x2="320" y2="112" stroke="#111318" strokeWidth="1" />
                <line x1="214" y1="48" x2="214" y2="112" stroke="#111318" strokeWidth="1" />
                <path
                  d="M222 52 Q238 98 314 106"
                  fill="none"
                  stroke="#7C69FF"
                  strokeWidth="3"
                />
                <circle cx="256" cy="91" r="5" fill="#B8F83B" stroke="#111318" strokeWidth="1.5" />
                <text x="334" y="66" fill="#111318" fontSize="11" fontFamily="monospace" fontWeight="700">
                  x · y = k
                </text>
                <text x="334" y="84" fill="#0E9F6E" fontSize="10" fontFamily="monospace" fontWeight="600">
                  SWAP ANY BLOCK
                </text>
                <text x="334" y="102" fill="#525866" fontSize="10" fontFamily="monospace">
                  1/1000 SHARE UNIT
                </text>
                <rect x="434" y="11" width="9" height="9" fill="#B8F83B" stroke="#111318" strokeWidth="1.2" />
              </g>
            </svg>

            <div className="flex items-center justify-end gap-3 font-mono text-[11px] text-[#111318]">
              <span className="px-2 py-0.5 bg-[#B8F83B] border border-[#111318] font-semibold">
                1 SHARE = 1,000 SLIPS
              </span>
              <span className="hidden sm:inline text-[#525866]">
                24/7 AMM EXIT · ROUTER COMPOSABLE
              </span>
            </div>
          </div>

          {/* LEFT PLATE (Clipped by splitPct — Off-Register / Fragmented DEAD OTC OPTION STALLS) */}
          <div
            className="absolute inset-0 bg-[#E8E9EE] flex flex-col justify-between p-5 sm:p-7"
            style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
          >
            <div className="flex items-start justify-between">
              <div>
                <div className="font-mono text-[9px] sm:text-[10px] uppercase tracking-[0.12em] text-[#D93838] font-semibold">
                  OFF REGISTER
                </div>
                <div className="font-pixel text-[13px] sm:text-[24px] leading-tight text-[#111318] mt-0.5">
                  DEAD OTC STALLS
                </div>
              </div>
              <div />
            </div>

            {/* Misaligned charcoal/crimson wireframe showing fragmented P2P stalls */}
            <svg
              viewBox="0 0 920 180"
              className="w-full h-[175px] sm:h-[205px]"
              aria-hidden="true"
            >
              {/* Off-register crimson ghost layer shifted (+5, -4) */}
              <g
                transform="translate(26, 12)"
                stroke="#D93838"
                strokeOpacity="0.65"
                strokeWidth="1.25"
                fill="none"
                strokeDasharray="4 3"
              >
                <rect x="5" y="10" width="124" height="58" />
                <rect x="155" y="22" width="124" height="58" />
                <rect x="302" y="8" width="124" height="58" />
                <rect x="70" y="96" width="290" height="44" />
              </g>

              {/* Primary charcoal fragmented order boxes */}
              <g transform="translate(20, 16)" fontFamily="monospace">
                <rect x="0" y="10" width="124" height="58" fill="#F2F3F5" stroke="#111318" strokeWidth="1.4" />
                <text x="10" y="28" fill="#D93838" fontSize="10" fontWeight="700">ORDER #14 · STALE</text>
                <text x="10" y="44" fill="#111318" fontSize="10">ASK: +18% SPREAD</text>
                <text x="10" y="58" fill="#525866" fontSize="9">0 FILLS · LOCKED</text>

                <rect x="150" y="22" width="124" height="58" fill="#F2F3F5" stroke="#111318" strokeWidth="1.4" />
                <text x="160" y="40" fill="#D93838" fontSize="10" fontWeight="700">100-SHARE WALL</text>
                <text x="160" y="56" fill="#111318" fontSize="10">NO FRACTIONALS</text>
                <text x="160" y="70" fill="#525866" fontSize="9">ILLIQUID LOT</text>

                <rect x="296" y="8" width="124" height="58" fill="#F2F3F5" stroke="#111318" strokeWidth="1.4" />
                <text x="306" y="26" fill="#D93838" fontSize="10" fontWeight="700">NO AMM ROUTE</text>
                <text x="306" y="42" fill="#111318" fontSize="10">NON-FUNGIBLE ID</text>
                <text x="306" y="56" fill="#525866" fontSize="9">WAIT FOR EXPIRY</text>

                {/* Broken X marks between isolated boxes */}
                <path d="M132 34 L142 44 M142 34 L132 44" stroke="#D93838" strokeWidth="2" />
                <path d="M281 36 L291 46 M291 36 L281 46" stroke="#D93838" strokeWidth="2" />

                <rect x="64" y="96" width="290" height="44" fill="#FCECEC" stroke="#D93838" strokeWidth="1.4" />
                <text x="209" y="116" textAnchor="middle" fill="#D93838" fontSize="11" fontWeight="700">
                  FRAGMENTED BILATERAL BOOK
                </text>
                <text x="209" y="131" textAnchor="middle" fill="#111318" fontSize="9.5">
                  ZERO UNISWAP POOL · NO EARLY EXIT
                </text>
              </g>
            </svg>

            <div className="flex items-center justify-start gap-3 font-mono text-[11px] text-[#D93838]">
              <span className="px-2 py-0.5 bg-[#FCECEC] border border-[#D93838] font-semibold">
                UNFILLED P2P SLOTS
              </span>
              <span className="hidden sm:inline text-[#525866]">
                MANUAL QUOTES · ZERO COMPOSABILITY
              </span>
            </div>
          </div>

          {/* Vertical Split Line & Acid-Lime Drag Handle */}
          <div
            className="pointer-events-none absolute top-0 bottom-0 z-20"
            style={{ left: `${splitPct}%` }}
          >
            <div className="w-[2px] h-full -ml-[1px] bg-[#111318]" />
            <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex flex-col items-center gap-1">
              <div className="px-2.5 py-1.5 bg-[#B8F83B] border border-[#111318] font-mono text-[11px] font-semibold text-[#111318] whitespace-nowrap">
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
            onChange={(e) => setSplitPct(Number(e.target.value))}
            aria-label="Compare Dead OTC Option Stalls on left with Clip ERC-20 Slips on right"
            className="absolute inset-0 z-30 w-full h-full opacity-0 cursor-ew-resize"
          />
        </div>

        {/* Crisp 1px Solid #111318 Comparison Matrix */}
        <div className="mt-6 hidden md:block border border-[#111318] bg-[#FFFFFF]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#111318] bg-[#F2F3F5] font-mono text-[11px] uppercase tracking-[0.1em]">
                <th className="py-3 px-4 text-[#525866] w-[22%]">Dimension</th>
                <th className="py-3 px-4 text-[#D93838] w-[39%] border-l border-[#111318]">
                  Dead OTC Option Stalls
                </th>
                <th className="py-3 px-4 text-[#111318] w-[39%] border-l border-[#111318] bg-[#B8F83B]/35">
                  Clip ERC-20 Slips
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#111318] text-[13.5px]">
              {MATRIX_ROWS.map((row) => (
                <tr key={row.dimension}>
                  <td className="py-3 px-4 font-mono text-[12px] font-semibold text-[#111318]">
                    {row.dimension}
                  </td>
                  <td className="py-3 px-4 text-[#525866] border-l border-[#111318]">
                    {row.otc}
                  </td>
                  <td className="py-3 px-4 text-[#111318] font-medium border-l border-[#111318] bg-[#B8F83B]/10">
                    {row.clip}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile Stacked Comparison Cards */}
        <div className="mt-5 md:hidden space-y-2.5">
          {MATRIX_ROWS.map((row) => (
            <div
              key={row.dimension}
              className="border border-[#111318] bg-[#FFFFFF]"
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
    </section>
  );
}
