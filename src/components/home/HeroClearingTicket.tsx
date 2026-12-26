"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import type { ReferenceTranche } from "@/lib/protocol/types";
import { Odometer } from "@/components/motion/Odometer";

interface HeroClearingTicketProps {
  tranche: ReferenceTranche | null;
  anchorNowMs: number;
  onOpenTrade: () => void;
}

function formatSlipPrice(val: number): string {
  if (val < 0.01) return `$${val.toFixed(4)}`;
  if (val < 1) return `$${val.toFixed(4)}`;
  return `$${val.toFixed(3)}`;
}

function formatCountdown(expiryTimestampSec: number, nowMs: number): string {
  const diffSec = Math.max(0, expiryTimestampSec - Math.floor(nowMs / 1000));
  const days = Math.floor(diffSec / 86_400);
  const hours = Math.floor((diffSec % 86_400) / 3_600);
  const mins = Math.floor((diffSec % 3_600) / 60);
  return `${String(days).padStart(2, "0")}d : ${String(hours).padStart(
    2,
    "0"
  )}h : ${String(mins).padStart(2, "0")}m`;
}

export function HeroClearingTicket({
  tranche,
  anchorNowMs,
  onOpenTrade,
}: HeroClearingTicketProps) {
  const [nowMs, setNowMs] = useState(anchorNowMs);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  if (!tranche) {
    return (
      <div className="relative border border-[#FFFFFF] bg-[#FFFFFF]/10 p-4 text-[#FFFFFF] font-mono text-[12px]">
        <span
          aria-hidden="true"
          className="absolute -top-[3px] -right-[3px] w-[6px] h-[6px] bg-[#FFFFFF]"
        />
        Live Ink (57073) option slip quotes currently unavailable.
      </div>
    );
  }

  const countdown = formatCountdown(tranche.expiryTimestamp, nowMs);
  const slipPriceStr = formatSlipPrice(tranche.pricePerSlip);
  const spotStr = `$${tranche.spotUsd.toFixed(2)}`;
  const deltaStr = `${tranche.delta >= 0 ? "+" : ""}${tranche.delta.toFixed(2)}`;

  return (
    <div className="relative border border-[#FFFFFF] bg-[#FFFFFF]/12 backdrop-blur-[2px] text-[#FFFFFF]">
      {/* Signature 6x6 solid white square end-cap top-right */}
      <span
        aria-hidden="true"
        className="absolute -top-[3px] -right-[3px] w-[6px] h-[6px] bg-[#FFFFFF]"
      />

      {/* Row 1: Slip Ticker + LIVE ON-CHAIN / CALL-PUT Badge */}
      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[#FFFFFF]/75">
        <div className="font-pixel text-[18px] sm:text-[21px] leading-none tracking-tight text-[#FFFFFF] truncate">
          {tranche.slipTicker}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {tranche.isLiveOnChain && (
            <span className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.1em] px-1.5 py-0.5 bg-[#111318] text-[#B8F83B] border border-[#FFFFFF]/40">
              ON-CHAIN
            </span>
          )}
          <span
            className={`font-mono text-[10px] font-semibold uppercase tracking-[0.12em] px-2 py-0.5 ${
              tranche.side === "call"
                ? "bg-[#B8F83B] text-[#111318]"
                : "bg-[#D93838] text-[#FFFFFF]"
            }`}
          >
            {tranche.side}
          </span>
        </div>
      </div>

      {/* Row 2: 2-Column Split — Fair Slip Price & Expiry Countdown */}
      <div className="grid grid-cols-2 border-b border-[#FFFFFF]/75">
        <div className="px-4 py-3 border-r border-[#FFFFFF]/75">
          <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#FFFFFF]/80">
            Fair Slip Price
          </div>
          <div className="font-mono text-[20px] sm:text-[22px] font-semibold text-[#FFFFFF] mt-1">
            <Odometer value={slipPriceStr} />
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#FFFFFF]/80">
            Expiry Countdown
          </div>
          <div className="font-mono text-[15px] sm:text-[17px] font-semibold text-[#FFFFFF] mt-1.5 whitespace-nowrap">
            <Odometer value={countdown} />
          </div>
        </div>
      </div>

      {/* Row 3: Live Ink 57073 Spot + Delta | Acid-Lime CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <div className="font-mono text-[11.5px] font-medium text-[#FFFFFF] flex items-center gap-1.5 flex-wrap">
            <span>{tranche.symbol}</span>
            <Odometer value={spotStr} className="font-semibold" />
            <span className="text-[#FFFFFF]/70">·</span>
            <span className="text-[#B8F83B] font-semibold">Δ {deltaStr}</span>
          </div>
          <Link
            href={`/desk?symbol=${encodeURIComponent(tranche.symbol)}`}
            className="inline-flex items-center gap-1 font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#FFFFFF]/90 hover:text-[#B8F83B] underline underline-offset-4 mt-1 transition-colors"
          >
            Open Full Desk
            <ArrowUpRight className="w-3 h-3" strokeWidth={1.75} />
          </Link>
        </div>

        <button
          type="button"
          onClick={onOpenTrade}
          className="px-4 py-2.5 bg-[#B8F83B] hover:bg-[#CCFF66] text-[#111318] font-mono text-[11.5px] font-semibold uppercase tracking-[0.08em] border border-[#111318] transition-colors cursor-pointer shrink-0"
        >
          {tranche.isLiveOnChain ? "BUY / TRADE SLIPS" : "DEPLOY & TRADE"}
        </button>
      </div>
    </div>
  );
}
