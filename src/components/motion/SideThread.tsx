"use client";

import { useEffect, useState } from "react";

const SECTIONS = [
  { id: "hero", label: "HERO" },
  { id: "press", label: "01 PRESS" },
  { id: "compare", label: "02 COMPARE" },
  { id: "anatomy", label: "03 ANATOMY" },
  { id: "mechanics", label: "04 FLOW" },
  { id: "routing", label: "05 AGENTS" },
  { id: "agent", label: "06 MARKETS" },
] as const;

export function SideThread() {
  const [activeIdx, setActiveIdx] = useState(0);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let rafId = 0;

    const update = () => {
      rafId = 0;
      const scrollY = window.scrollY;
      const maxScroll = Math.max(
        1,
        document.documentElement.scrollHeight - window.innerHeight
      );
      setProgress(Math.max(0, Math.min(1, scrollY / maxScroll)));

      let current = 0;
      for (let i = 0; i < SECTIONS.length; i++) {
        const el = document.getElementById(SECTIONS[i].id);
        if (el && el.getBoundingClientRect().top <= window.innerHeight * 0.42) {
          current = i;
        }
      }
      setActiveIdx(current);
    };

    const schedule = () => {
      if (!rafId) rafId = requestAnimationFrame(update);
    };

    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  return (
    <aside
      aria-label="Section progress navigation"
      className="hidden 2xl:flex fixed right-3 top-1/2 -translate-y-1/2 z-30 flex-col items-center gap-3 bg-[#FFFFFF]/92 border border-[#111318] px-2 py-3"
    >
      <div className="relative w-[1px] h-40 bg-[#D6D9E0]">
        <div
          className="absolute top-0 left-0 w-[1px] bg-[#111318] transition-[height] duration-150"
          style={{ height: `${progress * 100}%` }}
        />
        <div className="absolute inset-0 flex flex-col justify-between items-center">
          {SECTIONS.map((sec, idx) => {
            const isActive = idx === activeIdx;
            const isPast = idx < activeIdx;
            return (
              <a
                key={sec.id}
                href={`#${sec.id}`}
                title={sec.label}
                aria-label={`Jump to ${sec.label}`}
                className={`block w-2 h-2 border border-[#111318] transition-colors ${
                  isActive
                    ? "bg-[#B8F83B] scale-125"
                    : isPast
                    ? "bg-[#111318]"
                    : "bg-[#FFFFFF]"
                }`}
              />
            );
          })}
        </div>
      </div>

      <span className="font-mono text-[9px] font-semibold tracking-[0.12em] text-[#111318] [writing-mode:vertical-rl] rotate-180 select-none">
        {SECTIONS[activeIdx].label}
      </span>
    </aside>
  );
}
