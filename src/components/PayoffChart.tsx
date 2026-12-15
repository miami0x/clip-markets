"use client";

import { useMemo, useState } from "react";
import type { OptionQuote } from "@/lib/protocol/types";

interface PayoffChartProps {
  quote: OptionQuote;
}

const CHART_W = 640;
const CHART_H = 228;
const PAD_L = 58;
const PAD_R = 18;
const PAD_T = 24;
const PAD_B = 30;
const INNER_W = CHART_W - PAD_L - PAD_R;
const INNER_H = CHART_H - PAD_T - PAD_B;

function formatSlipUsd(val: number): string {
  const sign = val < 0 ? "-" : "";
  const abs = Math.abs(val);
  if (abs === 0) return "$0.0000";
  if (abs < 0.01) return `${sign}$${abs.toFixed(5)}`;
  if (abs < 1) return `${sign}$${abs.toFixed(4)}`;
  return `${sign}$${abs.toFixed(3)}`;
}

function formatPriceUsd(val: number): string {
  if (val >= 1000) return `$${val.toLocaleString("en-US", { maximumFractionDigits: 1 })}`;
  return `$${val.toFixed(2)}`;
}

interface Pt {
  x: number;
  y: number;
  pnl: number;
}

export function PayoffChart({ quote }: PayoffChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const geometry = useMemo(() => {
    const pts = quote.payoffCurve;
    const minSpot = pts[0]?.spot ?? quote.spotUsd * 0.55;
    const maxSpot = pts[pts.length - 1]?.spot ?? quote.spotUsd * 1.45;
    const spotSpan = Math.max(maxSpot - minSpot, 0.0001);

    const allPnl = pts.map((p) => p.expiryPnlPerSlip);
    const currentPnl = pts.map((p) => p.currentValuePerSlip - quote.pricePerSlip);

    const rawMinY = Math.min(...allPnl, ...currentPnl, -quote.pricePerSlip);
    const rawMaxY = Math.max(...allPnl, ...currentPnl, quote.pricePerSlip * 1.5);
    const padY = Math.max((rawMaxY - rawMinY) * 0.14, 0.0002);
    const minY = rawMinY - padY;
    const maxY = rawMaxY + padY;
    const ySpan = Math.max(maxY - minY, 0.0001);

    const xOf = (spot: number) => PAD_L + ((spot - minSpot) / spotSpan) * INNER_W;
    const yOf = (val: number) => PAD_T + ((maxY - val) / ySpan) * INNER_H;
    const zeroY = yOf(0);

    // Build expiry points with exact zero-crossing interpolation so green/crimson split is surgical
    const expiryPts: Pt[] = [];
    for (let i = 0; i < pts.length; i++) {
      const curr = pts[i];
      const currPt: Pt = {
        x: xOf(curr.spot),
        y: yOf(curr.expiryPnlPerSlip),
        pnl: curr.expiryPnlPerSlip,
      };
      if (i > 0) {
        const prev = pts[i - 1];
        if (
          (prev.expiryPnlPerSlip < 0 && curr.expiryPnlPerSlip > 0) ||
          (prev.expiryPnlPerSlip > 0 && curr.expiryPnlPerSlip < 0)
        ) {
          const t =
            -prev.expiryPnlPerSlip /
            (curr.expiryPnlPerSlip - prev.expiryPnlPerSlip);
          const crossSpot = prev.spot + t * (curr.spot - prev.spot);
          expiryPts.push({
            x: xOf(crossSpot),
            y: zeroY,
            pnl: 0,
          });
        }
      }
      expiryPts.push(currPt);
    }

    const posSegments: string[] = [];
    const negSegments: string[] = [];
    const posAreaPaths: string[] = [];
    const negAreaPaths: string[] = [];

    let curPos: Pt[] = [];
    let curNeg: Pt[] = [];

    const flushPos = () => {
      if (curPos.length >= 2) {
        posSegments.push(
          curPos.map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")
        );
        const first = curPos[0];
        const last = curPos[curPos.length - 1];
        posAreaPaths.push(
          `M${first.x.toFixed(1)},${zeroY.toFixed(1)} ` +
            curPos.map((p) => `L${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ") +
            ` L${last.x.toFixed(1)},${zeroY.toFixed(1)} Z`
        );
      }
      curPos = [];
    };

    const flushNeg = () => {
      if (curNeg.length >= 2) {
        negSegments.push(
          curNeg.map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")
        );
        const first = curNeg[0];
        const last = curNeg[curNeg.length - 1];
        negAreaPaths.push(
          `M${first.x.toFixed(1)},${zeroY.toFixed(1)} ` +
            curNeg.map((p) => `L${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ") +
            ` L${last.x.toFixed(1)},${zeroY.toFixed(1)} Z`
        );
      }
      curNeg = [];
    };

    for (const p of expiryPts) {
      if (p.pnl > 0) {
        curPos.push(p);
        flushNeg();
      } else if (p.pnl < 0) {
        curNeg.push(p);
        flushPos();
      } else {
        // Exact zero crossing belongs to both adjacent segments
        curPos.push(p);
        curNeg.push(p);
      }
    }
    flushPos();
    flushNeg();

    const mtmPath = pts
      .map((p, idx) => {
        const x = xOf(p.spot);
        const y = yOf(p.currentValuePerSlip - quote.pricePerSlip);
        return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");

    const yTicks = [maxY - padY * 0.4, 0, minY + padY * 0.4];
    const xTicks = [
      minSpot,
      minSpot + spotSpan * 0.25,
      quote.spotUsd,
      minSpot + spotSpan * 0.75,
      maxSpot,
    ];

    const markers = [
      {
        key: "spot",
        label: "Spot",
        x: xOf(quote.spotUsd),
        color: "#0D1B2A",
        visible: quote.spotUsd >= minSpot && quote.spotUsd <= maxSpot,
      },
      {
        key: "strike",
        label: "Strike",
        x: xOf(quote.strike),
        color: "#4A5568",
        visible: quote.strike >= minSpot && quote.strike <= maxSpot,
      },
      {
        key: "breakeven",
        label: "B/E",
        x: xOf(quote.breakeven),
        color: quote.side === "call" ? "#0E9F6E" : "#C93636",
        visible: quote.breakeven >= minSpot && quote.breakeven <= maxSpot,
      },
    ]
      .filter((m) => m.visible)
      .sort((a, b) => a.x - b.x);

    // Avoid label collision at top edge (handles 2 or 3 closely spaced markers)
    const placedMarkers = markers.reduce<
      Array<(typeof markers)[number] & { yOffset: number; labelX: number }>
    >((acc, m) => {
      const prev = acc.length > 0 ? acc[acc.length - 1] : null;
      const prev2 = acc.length > 1 ? acc[acc.length - 2] : null;
      let yOffset = 0;
      let labelX = m.x;
      if (prev && Math.abs(m.x - prev.labelX) < 38) {
        yOffset = prev.yOffset === 0 ? 11 : 0;
        if (prev2 && yOffset === prev2.yOffset && Math.abs(m.x - prev2.labelX) < 38) {
          labelX = Math.min(CHART_W - PAD_R - 14, m.x + 14);
        }
      }
      acc.push({ ...m, yOffset, labelX });
      return acc;
    }, []);

    return {
      minSpot,
      maxSpot,
      xOf,
      yOf,
      zeroY,
      posSegments,
      negSegments,
      posAreaPaths,
      negAreaPaths,
      mtmPath,
      yTicks,
      xTicks,
      placedMarkers,
    };
  }, [quote]);

  const activePoint =
    hoverIdx !== null ? quote.payoffCurve[hoverIdx] ?? null : null;

  const handlePointerMove = (clientX: number, rect: DOMRect) => {
    const svgX = ((clientX - rect.left) / rect.width) * CHART_W;
    const clampedX = Math.max(PAD_L, Math.min(CHART_W - PAD_R, svgX));
    const ratio = (clampedX - PAD_L) / INNER_W;
    const idx = Math.round(ratio * (quote.payoffCurve.length - 1));
    setHoverIdx(Math.max(0, Math.min(quote.payoffCurve.length - 1, idx)));
  };

  return (
    <div className="border border-[#DDD9CE] bg-[#FCFBF8] rounded-[4px]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[#DDD9CE]">
        <div className="flex items-center gap-2.5">
          <h2 className="text-[12px] font-semibold uppercase tracking-[0.1em] text-[#0D1B2A]">
            Payoff Curve / Slip
          </h2>
          <span className="font-mono text-[11px] px-1.5 py-0.5 border border-[#DDD9CE] bg-[#EFECE4] text-[#0D1B2A] rounded-[2px]">
            {quote.slipTicker}
          </span>
        </div>

        {/* Live hover readout or legend */}
        <div className="font-mono text-[11px] flex items-center gap-3 text-[#4A5568]">
          {activePoint ? (
            <>
              <span>
                Spot{" "}
                <strong className="text-[#0D1B2A]">
                  {formatPriceUsd(activePoint.spot)}
                </strong>
              </span>
              <span>
                Expiry P&amp;L{" "}
                <strong
                  className={
                    activePoint.expiryPnlPerSlip >= 0
                      ? "text-[#0E9F6E]"
                      : "text-[#C93636]"
                  }
                >
                  {activePoint.expiryPnlPerSlip >= 0 ? "+" : ""}
                  {formatSlipUsd(activePoint.expiryPnlPerSlip)}
                </strong>
              </span>
              <span className="hidden sm:inline">
                T0 Val{" "}
                <strong className="text-[#0D1B2A]">
                  {formatSlipUsd(activePoint.currentValuePerSlip)}
                </strong>
              </span>
            </>
          ) : (
            <div className="flex items-center gap-3 text-[10.5px]">
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-2.5 h-[2px] bg-[#0E9F6E]" />
                Profit
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-2.5 h-[2px] bg-[#C93636]" />
                Loss
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-2.5 border-t border-dashed border-[#0D1B2A]/60" />
                T0 Curve
              </span>
            </div>
          )}
        </div>
      </div>

      {/* SVG Plot */}
      <div className="px-2 pt-2 pb-1">
        <svg
          viewBox={`0 0 ${CHART_W} ${CHART_H}`}
          className="w-full h-auto block cursor-crosshair touch-none select-none"
          role="img"
          aria-label={`Payoff curve for ${quote.slipTicker} from ${formatPriceUsd(
            geometry.minSpot
          )} to ${formatPriceUsd(geometry.maxSpot)}`}
          onMouseMove={(e) =>
            handlePointerMove(e.clientX, e.currentTarget.getBoundingClientRect())
          }
          onMouseLeave={() => setHoverIdx(null)}
          onTouchMove={(e) => {
            if (e.touches[0]) {
              handlePointerMove(
                e.touches[0].clientX,
                e.currentTarget.getBoundingClientRect()
              );
            }
          }}
          onTouchEnd={() => setHoverIdx(null)}
        >
          {/* Plot frame */}
          <rect
            x={PAD_L}
            y={PAD_T}
            width={INNER_W}
            height={INNER_H}
            fill="#F7F6F1"
            fillOpacity="0.5"
            stroke="#DDD9CE"
            strokeWidth="1"
          />

          {/* Horizontal ticks */}
          {geometry.yTicks.map((val, idx) => {
            const y = geometry.yOf(val);
            const isZero = Math.abs(val) < 1e-9;
            return (
              <g key={idx}>
                <line
                  x1={PAD_L}
                  y1={y}
                  x2={CHART_W - PAD_R}
                  y2={y}
                  stroke={isZero ? "#0D1B2A" : "#DDD9CE"}
                  strokeOpacity={isZero ? 0.55 : 0.7}
                  strokeWidth={isZero ? "1" : "0.75"}
                  strokeDasharray={isZero ? "4 3" : undefined}
                />
                <text
                  x={PAD_L - 6}
                  y={y + 3.5}
                  textAnchor="end"
                  fill={isZero ? "#0D1B2A" : "#718096"}
                  fontSize="9.5"
                  fontFamily="var(--font-mono), monospace"
                >
                  {isZero ? "$0.00" : formatSlipUsd(val)}
                </text>
              </g>
            );
          })}

          {/* Shaded P&L regions */}
          {geometry.posAreaPaths.map((d, i) => (
            <path key={`pa-${i}`} d={d} fill="#E6F5EF" fillOpacity="0.72" />
          ))}
          {geometry.negAreaPaths.map((d, i) => (
            <path key={`na-${i}`} d={d} fill="#FBECEC" fillOpacity="0.72" />
          ))}

          {/* Vertical Spot / Strike / Breakeven markers */}
          {geometry.placedMarkers.map((m) => (
            <g key={m.key}>
              <line
                x1={m.x}
                y1={PAD_T}
                x2={m.x}
                y2={CHART_H - PAD_B}
                stroke={m.color}
                strokeOpacity="0.45"
                strokeWidth="1"
                strokeDasharray={m.key === "spot" ? "2 2" : "3 3"}
              />
              <text
                x={m.labelX}
                y={PAD_T - 6 + m.yOffset}
                textAnchor="middle"
                fill={m.color}
                fontSize="9"
                fontWeight="600"
                fontFamily="var(--font-mono), monospace"
              >
                {m.label}
              </text>
            </g>
          ))}

          {/* Current (T0) Black-Scholes P&L curve */}
          <path
            d={geometry.mtmPath}
            fill="none"
            stroke="#0D1B2A"
            strokeOpacity="0.45"
            strokeWidth="1.25"
            strokeDasharray="3 3"
          />

          {/* Expiry P&L segments */}
          {geometry.posSegments.map((d, i) => (
            <path
              key={`ps-${i}`}
              d={d}
              fill="none"
              stroke="#0E9F6E"
              strokeWidth="2.1"
              strokeLinejoin="round"
            />
          ))}
          {geometry.negSegments.map((d, i) => (
            <path
              key={`ns-${i}`}
              d={d}
              fill="none"
              stroke="#C93636"
              strokeWidth="2.1"
              strokeLinejoin="round"
            />
          ))}

          {/* X-axis spot labels */}
          {geometry.xTicks.map((spotVal, idx) => {
            const x = geometry.xOf(spotVal);
            return (
              <text
                key={idx}
                x={x}
                y={CHART_H - 10}
                textAnchor={
                  idx === 0
                    ? "start"
                    : idx === geometry.xTicks.length - 1
                    ? "end"
                    : "middle"
                }
                fill="#718096"
                fontSize="9.5"
                fontFamily="var(--font-mono), monospace"
              >
                {formatPriceUsd(spotVal)}
              </text>
            );
          })}

          {/* Interactive Crosshair */}
          {activePoint && (
            <g>
              <line
                x1={geometry.xOf(activePoint.spot)}
                y1={PAD_T}
                x2={geometry.xOf(activePoint.spot)}
                y2={CHART_H - PAD_B}
                stroke="#0D1B2A"
                strokeWidth="1"
                strokeOpacity="0.65"
              />
              <circle
                cx={geometry.xOf(activePoint.spot)}
                cy={geometry.yOf(activePoint.expiryPnlPerSlip)}
                r="4"
                fill={
                  activePoint.expiryPnlPerSlip >= 0 ? "#0E9F6E" : "#C93636"
                }
                stroke="#FCFBF8"
                strokeWidth="1.5"
              />
            </g>
          )}
        </svg>
      </div>

      {/* 5-cell Tabular Greeks & Risk Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 border-t border-[#DDD9CE] divide-y sm:divide-y-0 sm:divide-x divide-[#DDD9CE]">
        <div className="px-3 py-2">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[#718096]">
            Delta
          </div>
          <div
            className={`font-mono text-[13px] font-semibold mt-0.5 ${
              quote.delta >= 0 ? "text-[#0E9F6E]" : "text-[#C93636]"
            }`}
          >
            {quote.delta >= 0 ? "+" : ""}
            {quote.delta.toFixed(3)}
          </div>
        </div>
        <div className="px-3 py-2">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[#718096]">
            Gamma
          </div>
          <div className="font-mono text-[13px] font-semibold text-[#0D1B2A] mt-0.5">
            {quote.gamma.toFixed(4)}
          </div>
        </div>
        <div className="px-3 py-2">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[#718096]">
            Theta /d
          </div>
          <div className="font-mono text-[13px] font-semibold text-[#0D1B2A] mt-0.5">
            {quote.theta >= 0 ? "+" : "-"}${Math.abs(quote.theta).toFixed(3)}
          </div>
        </div>
        <div className="px-3 py-2">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[#718096]">
            Breakeven
          </div>
          <div className="font-mono text-[13px] font-semibold text-[#0D1B2A] mt-0.5">
            {formatPriceUsd(quote.breakeven)}
          </div>
        </div>
        <div className="px-3 py-2 col-span-2 sm:col-span-1">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[#718096]">
            Max Loss / Slip
          </div>
          <div className="font-mono text-[13px] font-semibold text-[#C93636] mt-0.5">
            -{formatSlipUsd(quote.maxLossPerSlip)}
          </div>
        </div>
      </div>
    </div>
  );
}
