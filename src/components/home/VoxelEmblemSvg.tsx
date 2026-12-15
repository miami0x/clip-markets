"use client";

import type { OptionSide } from "@/lib/protocol/types";

interface VoxelEmblemSvgProps {
  symbol: string;
  side: OptionSide;
  className?: string;
}

/**
 * Crisp isometric 3D voxel/geometric stock emblems — distinct per ticker,
 * with a clean Call (#B8F83B / #0E9F6E) or Put (#D93838) polarity badge voxel.
 */
export function VoxelEmblemSvg({
  symbol,
  side,
  className = "w-full h-full",
}: VoxelEmblemSvgProps) {
  const sym = symbol.toUpperCase();
  const polarityColor = side === "call" ? "#B8F83B" : "#D93838";
  const polarityStroke = "#111318";

  return (
    <svg
      viewBox="0 0 120 96"
      className={className}
      role="img"
      aria-label={`${sym} ${side} isometric voxel emblem`}
    >
      {/* Subtle isometric grid floor */}
      <g stroke="#111318" strokeOpacity="0.12" strokeWidth="0.75" fill="none">
        <path d="M60 82 L100 62 L60 42 L20 62 Z" />
        <path d="M40 72 L80 52 M80 72 L40 52" />
      </g>

      {sym === "NVDA" && (
        /* Green-gold GPU heatsink block */
        <g stroke="#111318" strokeWidth="1.4" strokeLinejoin="round">
          {/* Base PCB slab */}
          <polygon points="60,76 96,58 96,65 60,83" fill="#0A6B4A" />
          <polygon points="60,76 24,58 24,65 60,83" fill="#0E9F6E" />
          <polygon points="60,40 96,58 60,76 24,58" fill="#18B87E" />
          {/* Raised heatsink fins */}
          {[0, 1, 2].map((i) => {
            const dx = i * 9;
            const dy = i * 4.5;
            return (
              <g key={i}>
                <polygon
                  points={`${46 + dx},${46 + dy} ${68 + dx},${35 + dy} ${72 + dx},${37 + dy} ${50 + dx},${48 + dy}`}
                  fill="#F5C438"
                />
                <polygon
                  points={`${50 + dx},${48 + dy} ${72 + dx},${37 + dy} ${72 + dx},${49 + dy} ${50 + dx},${60 + dy}`}
                  fill="#1E242E"
                />
                <polygon
                  points={`${46 + dx},${46 + dy} ${50 + dx},${48 + dy} ${50 + dx},${60 + dy} ${46 + dx},${58 + dy}`}
                  fill="#B8F83B"
                />
              </g>
            );
          })}
          {/* Core die cap */}
          <polygon points="60,22 72,28 60,34 48,28" fill="#B8F83B" />
          <polygon points="48,28 60,34 60,42 48,36" fill="#0E9F6E" />
          <polygon points="72,28 60,34 60,42 72,36" fill="#095C40" />
        </g>
      )}

      {sym === "TSLA" && (
        /* Crimson-silver prism wing */
        <g stroke="#111318" strokeWidth="1.4" strokeLinejoin="round">
          {/* Silver plinth */}
          <polygon points="60,78 92,62 60,46 28,62" fill="#E5E7EB" />
          <polygon points="28,62 60,78 60,84 28,68" fill="#CBD5E1" />
          <polygon points="92,62 60,78 60,84 92,68" fill="#94A3B8" />
          {/* Crimson prism wing */}
          <polygon points="60,16 90,46 60,62" fill="#B91C1C" />
          <polygon points="60,16 30,46 60,62" fill="#EF4444" />
          <polygon points="30,46 60,62 60,72 30,56" fill="#991B1B" />
          <polygon points="90,46 60,62 60,72 90,56" fill="#7F1D1D" />
          {/* Silver crest bar */}
          <polygon points="60,26 76,34 60,42 44,34" fill="#F8FAFC" />
        </g>
      )}

      {sym === "MSTR" && (
        /* Amber-navy vault cube */
        <g stroke="#111318" strokeWidth="1.4" strokeLinejoin="round">
          {/* Main navy vault body */}
          <polygon points="60,22 90,37 60,52 30,37" fill="#334155" />
          <polygon points="30,37 60,52 60,80 30,65" fill="#1E293B" />
          <polygon points="90,37 60,52 60,80 90,65" fill="#0F172A" />
          {/* Amber treasury bars stacked inside top cutout */}
          <polygon points="60,28 76,36 60,44 44,36" fill="#FBBF24" />
          <polygon points="44,36 60,44 60,56 44,48" fill="#F59E0B" />
          <polygon points="76,36 60,44 60,56 76,48" fill="#B45309" />
          {/* Vault dial */}
          <polygon points="71,56 81,51 81,62 71,67" fill="#F59E0B" />
        </g>
      )}

      {sym === "COIN" && (
        /* Stacked cyan-cobalt token coin */
        <g stroke="#111318" strokeWidth="1.4" strokeLinejoin="round">
          {[0, 1, 2].map((tier) => {
            const y = 62 - tier * 13;
            const fillTop = tier === 2 ? "#38BDF8" : tier === 1 ? "#0EA5E9" : "#2563EB";
            const fillL = tier === 2 ? "#0284C7" : "#1D4ED8";
            const fillR = "#1E3A8A";
            return (
              <g key={tier}>
                <polygon points={`60,${y - 14} 86,${y} 60,${y + 14} 34,${y}`} fill={fillTop} />
                <polygon points={`34,${y} 60,${y + 14} 60,${y + 22} 34,${y + 8}`} fill={fillL} />
                <polygon points={`86,${y} 60,${y + 14} 60,${y + 22} 86,${y + 8}`} fill={fillR} />
              </g>
            );
          })}
          {/* Inner C-ring notch */}
          <polygon points="60,28 71,34 60,40 49,34" fill="#FFFFFF" />
        </g>
      )}

      {sym === "SPY" && (
        /* Blue-slate index monolith columns */
        <g stroke="#111318" strokeWidth="1.4" strokeLinejoin="round">
          {/* 3 ascending stepped monolith towers */}
          <polygon points="36,46 50,53 36,60 22,53" fill="#94A3B8" />
          <polygon points="22,53 36,60 36,78 22,71" fill="#64748B" />
          <polygon points="50,53 36,60 36,78 50,71" fill="#475569" />

          <polygon points="60,32 74,39 60,46 46,39" fill="#60A5FA" />
          <polygon points="46,39 60,46 60,78 46,71" fill="#3B82F6" />
          <polygon points="74,39 60,46 60,78 74,71" fill="#1D4ED8" />

          <polygon points="84,18 98,25 84,32 70,25" fill="#93C5FD" />
          <polygon points="70,25 84,32 84,78 70,71" fill="#2563EB" />
          <polygon points="98,25 84,32 84,78 98,71" fill="#1E3A8A" />
        </g>
      )}

      {sym === "AAPL" && (
        /* Silver-graphite core cube */
        <g stroke="#111318" strokeWidth="1.4" strokeLinejoin="round">
          <polygon points="60,20 88,34 60,48 32,34" fill="#F8FAFC" />
          <polygon points="32,34 60,48 60,78 32,64" fill="#CBD5E1" />
          <polygon points="88,34 60,48 60,78 88,64" fill="#64748B" />
          {/* Machined graphite core */}
          <polygon points="60,28 74,35 60,42 46,35" fill="#334155" />
          <polygon points="60,52 72,46 72,62 60,68" fill="#1E293B" />
        </g>
      )}

      {sym === "GOOGL" && (
        /* 4-block chroma cube */
        <g stroke="#111318" strokeWidth="1.4" strokeLinejoin="round">
          {/* Bottom 2x2 chroma blocks */}
          <polygon points="46,44 60,51 46,58 32,51" fill="#4285F4" />
          <polygon points="32,51 46,58 46,74 32,67" fill="#2563EB" />

          <polygon points="74,44 88,51 74,58 60,51" fill="#34A853" />
          <polygon points="88,51 74,58 74,74 88,67" fill="#15803D" />

          <polygon points="60,52 74,59 60,66 46,59" fill="#FBBC05" />
          <polygon points="46,59 60,66 60,82 46,75" fill="#D97706" />
          <polygon points="74,59 60,66 60,82 74,75" fill="#B45309" />

          {/* Top crown block */}
          <polygon points="60,22 76,30 60,38 44,30" fill="#EA4335" />
          <polygon points="44,30 60,38 60,52 44,44" fill="#DC2626" />
          <polygon points="76,30 60,38 60,52 76,44" fill="#991B1B" />
        </g>
      )}

      {sym === "AMD" && (
        /* Obsidian-red chiplet die */
        <g stroke="#111318" strokeWidth="1.4" strokeLinejoin="round">
          <polygon points="60,32 94,49 60,66 26,49" fill="#27272A" />
          <polygon points="26,49 60,66 60,76 26,59" fill="#18181B" />
          <polygon points="94,49 60,66 60,76 94,59" fill="#09090B" />
          {/* Red dual chiplets */}
          <polygon points="52,30 64,36 52,42 40,36" fill="#EF4444" />
          <polygon points="40,36 52,42 52,50 40,44" fill="#DC2626" />
          <polygon points="64,36 52,42 52,50 64,44" fill="#991B1B" />

          <polygon points="70,38 82,44 70,50 58,44" fill="#EF4444" />
          <polygon points="58,44 70,50 70,58 58,52" fill="#DC2626" />
          <polygon points="82,44 70,50 70,58 82,52" fill="#991B1B" />
        </g>
      )}

      {!["NVDA", "TSLA", "MSTR", "COIN", "SPY", "AAPL", "GOOGL", "AMD"].includes(
        sym
      ) && (
        /* Generic isometric voxel block */
        <g stroke="#111318" strokeWidth="1.4" strokeLinejoin="round">
          <polygon points="60,22 88,36 60,50 32,36" fill="#9482FF" />
          <polygon points="32,36 60,50 60,78 32,64" fill="#7BA8FF" />
          <polygon points="88,36 60,50 60,78 88,64" fill="#525866" />
        </g>
      )}

      {/* Floating Call/Put polarity accent voxel */}
      <g stroke={polarityStroke} strokeWidth="1.2" strokeLinejoin="round">
        <polygon
          points="96,14 106,19 96,24 86,19"
          fill={polarityColor}
        />
        <polygon
          points="86,19 96,24 96,31 86,26"
          fill={side === "call" ? "#0E9F6E" : "#991B1B"}
        />
        <polygon
          points="106,19 96,24 96,31 106,26"
          fill={side === "call" ? "#0A6B4A" : "#7F1D1D"}
        />
      </g>
    </svg>
  );
}
