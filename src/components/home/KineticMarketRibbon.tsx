"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import type { UnderlyingMarket } from "@/lib/protocol/types";

gsap.registerPlugin(ScrollTrigger);

interface KineticMarketRibbonProps {
  markets: UnderlyingMarket[];
}

export function KineticMarketRibbon({ markets }: KineticMarketRibbonProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const skewRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const skewEl = skewRef.current;
    if (!wrap || !skewEl) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const proxy = { skew: 0 };
    const setSkew = gsap.quickSetter(skewEl, "skewX", "deg");
    const clamp = gsap.utils.clamp(-8, 8);

    const ctx = gsap.context(() => {
      ScrollTrigger.create({
        trigger: wrap,
        start: "top bottom",
        end: "bottom top",
        onUpdate: (self) => {
          const velocitySkew = clamp(self.getVelocity() / -260);
          if (Math.abs(velocitySkew) > Math.abs(proxy.skew)) {
            proxy.skew = velocitySkew;
            gsap.to(proxy, {
              skew: 0,
              duration: 0.7,
              ease: "power3.out",
              overwrite: true,
              onUpdate: () => setSkew(proxy.skew),
            });
          }
        },
      });
    }, wrap);

    return () => ctx.revert();
  }, []);

  if (markets.length === 0) {
    return (
      <div className="w-full bg-[#111318] text-[#FFFFFF] border-y border-[#111318] py-3.5 px-5 font-mono text-[11px] uppercase tracking-[0.12em] text-center">
        CHAIN 4663 LIVE EQUITY RIBBON · AWAITING UPSTREAM DEX FEED
      </div>
    );
  }

  const renderTrack = (trackKey: string, ariaHidden?: boolean) => (
    <div
      key={trackKey}
      aria-hidden={ariaHidden}
      className="flex items-center shrink-0"
    >
      {markets.map((m) => {
        const chg = m.priceChange24h;
        return (
          <div key={`${trackKey}-${m.symbol}`} className="flex items-center">
            <Link
              href={`/desk?symbol=${encodeURIComponent(m.symbol)}`}
              tabIndex={ariaHidden ? -1 : undefined}
              className="inline-flex items-center gap-2.5 px-4 py-0.5 hover:bg-[#FFFFFF]/10 transition-colors font-mono text-[12px] whitespace-nowrap"
            >
              <span className="font-pixel text-[13px] text-[#FFFFFF]">
                {m.symbol}
              </span>
              <span className="text-[#FFFFFF]/90 font-semibold">
                ${m.priceUsd.toFixed(2)}
              </span>
              {chg !== null && (
                <span
                  className={`font-semibold ${
                    chg >= 0 ? "text-[#B8F83B]" : "text-[#FF6B6B]"
                  }`}
                >
                  {chg >= 0 ? "+" : ""}
                  {chg.toFixed(2)}%
                </span>
              )}
            </Link>
            <span className="font-mono text-[10px] tracking-[0.14em] text-[#9482FF] px-3 select-none">
              ◆ 1,000 SLIPS / SHARE
            </span>
          </div>
        );
      })}
    </div>
  );

  return (
    <div
      ref={wrapRef}
      aria-label="Live Robinhood Chain 4663 tokenized equities ticker"
      className="slips-marquee-wrap w-full bg-[#111318] text-[#FFFFFF] border-y border-[#111318] py-3.5 overflow-hidden"
    >
      <div ref={skewRef} className="will-change-transform">
        <div className="slips-marquee-track">
          {renderTrack("a")}
          {renderTrack("b", true)}
        </div>
      </div>
    </div>
  );
}
