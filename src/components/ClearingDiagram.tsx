"use client";

interface ClearingDiagramProps {
  activeSymbol?: string;
  activeSlipTicker?: string;
}

export function ClearingDiagram({
  activeSymbol = "NVDA",
  activeSlipTicker = "cNVDA-130-JAN27",
}: ClearingDiagramProps) {
  const shortSlipPrefix = activeSlipTicker.split("-")[0] || `c${activeSymbol}`;

  return (
    <div className="w-full border-y border-[#DDD9CE] bg-[#F7F6F1]">
      <div className="border-b border-[#DDD9CE]/70 py-1.5 px-3">
        {/* Desktop 4-stage horizontal mechanical clearing schematic */}
        <svg
          viewBox="0 0 1120 152"
          className="hidden md:block w-full h-auto max-w-[1120px] mx-auto select-none"
          role="img"
          aria-label="Clip Markets clearing pipeline: lock 1 underlying stock share into Clip Vault, fractionalize into 1,000 ERC-20 option slips, and route to Uniswap v4 pool."
        >
          {/* Baseline registration rule */}
          <line
            x1="12"
            y1="142"
            x2="1108"
            y2="142"
            stroke="#DDD9CE"
            strokeWidth="1"
          />
          <line
            x1="12"
            y1="146"
            x2="1108"
            y2="146"
            stroke="#0D1B2A"
            strokeWidth="1.25"
            strokeOpacity="0.35"
          />

          {/* Stage 1: Underlying Share Certificate */}
          <g transform="translate(20, 18)">
            <rect
              x="0"
              y="0"
              width="206"
              height="108"
              rx="3"
              fill="#FCFBF8"
              stroke="#0D1B2A"
              strokeWidth="1.25"
            />
            <rect
              x="6"
              y="6"
              width="194"
              height="96"
              rx="1"
              fill="none"
              stroke="#DDD9CE"
              strokeWidth="1"
            />
            <text
              x="16"
              y="26"
              fill="#718096"
              fontSize="9.5"
              fontFamily="var(--font-mono), monospace"
              letterSpacing="1.1"
            >
              01 · COLLATERAL
            </text>
            <text
              x="16"
              y="49"
              fill="#0D1B2A"
              fontSize="14.5"
              fontWeight="600"
              fontFamily="var(--font-mono), monospace"
            >
              1 {activeSymbol} SHARE
            </text>
            {/* Certificate engraved lines */}
            <line x1="16" y1="62" x2="148" y2="62" stroke="#0D1B2A" strokeWidth="1" strokeOpacity="0.45" />
            <line x1="16" y1="70" x2="118" y2="70" stroke="#DDD9CE" strokeWidth="1.25" />
            <line x1="16" y1="78" x2="132" y2="78" stroke="#DDD9CE" strokeWidth="1.25" />
            {/* RWA stamp */}
            <rect
              x="16"
              y="84"
              width="82"
              height="14"
              rx="2"
              fill="#EFECE4"
              stroke="#DDD9CE"
              strokeWidth="1"
            />
            <text
              x="57"
              y="94"
              textAnchor="middle"
              fill="#0D1B2A"
              fontSize="8.5"
              fontWeight="600"
              fontFamily="var(--font-mono), monospace"
            >
              ERC-20 RWA
            </text>
            {/* Seal emblem */}
            <circle
              cx="176"
              cy="76"
              r="14"
              fill="#F7F6F1"
              stroke="#0D1B2A"
              strokeWidth="1.25"
            />
            <circle
              cx="176"
              cy="76"
              r="9"
              fill="none"
              stroke="#0E9F6E"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
            <text
              x="176"
              y="79"
              textAnchor="middle"
              fill="#0D1B2A"
              fontSize="8"
              fontWeight="600"
              fontFamily="var(--font-mono), monospace"
            >
              1×
            </text>
          </g>

          {/* Connector 1 -> 2: LOCK */}
          <g>
            <line
              x1="226"
              y1="72"
              x2="294"
              y2="72"
              stroke="#0D1B2A"
              strokeWidth="1.25"
            />
            <path
              d="M289 67 L296 72 L289 77"
              fill="none"
              stroke="#0D1B2A"
              strokeWidth="1.25"
            />
            <text
              x="260"
              y="62"
              textAnchor="middle"
              fill="#4A5568"
              fontSize="9.5"
              fontWeight="600"
              fontFamily="var(--font-mono), monospace"
              letterSpacing="1"
            >
              LOCK
            </text>
          </g>

          {/* Stage 2: CLIP VAULT (Die-stamp vault) */}
          <g transform="translate(300, 18)">
            <rect
              x="0"
              y="0"
              width="216"
              height="108"
              rx="3"
              fill="#EFECE4"
              stroke="#0D1B2A"
              strokeWidth="1.25"
            />
            {/* Corner die ticks */}
            <path d="M8 14 V8 H14 M202 8 H208 V14 M8 94 V100 H14 M202 100 H208 V94" fill="none" stroke="#0D1B2A" strokeWidth="1" />
            <text
              x="16"
              y="26"
              fill="#718096"
              fontSize="9.5"
              fontFamily="var(--font-mono), monospace"
              letterSpacing="1.1"
            >
              02 · ESCROW VAULT
            </text>
            <text
              x="16"
              y="49"
              fill="#0D1B2A"
              fontSize="14.5"
              fontWeight="600"
              fontFamily="var(--font-mono), monospace"
            >
              CLIP VAULT
            </text>
            <text
              x="16"
              y="66"
              fill="#4A5568"
              fontSize="10.5"
              fontFamily="var(--font-mono), monospace"
            >
              ClipFactory · 4663
            </text>
            {/* Vault lock mechanism icon */}
            <g transform="translate(154, 48)">
              <rect
                x="0"
                y="14"
                width="42"
                height="32"
                rx="3"
                fill="#FCFBF8"
                stroke="#0D1B2A"
                strokeWidth="1.25"
              />
              <path
                d="M11 14 V8 A10 10 0 0 1 31 8 V14"
                fill="none"
                stroke="#0D1B2A"
                strokeWidth="1.25"
              />
              <circle cx="21" cy="28" r="3.5" fill="#0E9F6E" />
              <line x1="21" y1="31.5" x2="21" y2="38" stroke="#0E9F6E" strokeWidth="1.5" />
            </g>
            <text
              x="16"
              y="93"
              fill="#0E9F6E"
              fontSize="9"
              fontWeight="600"
              fontFamily="var(--font-mono), monospace"
            >
              100% COLLATERALIZED
            </text>
          </g>

          {/* Connector 2 -> 3: 1 -> 1,000 FRACTIONALIZE */}
          <g>
            <line
              x1="516"
              y1="72"
              x2="606"
              y2="72"
              stroke="#0E9F6E"
              strokeWidth="1.5"
            />
            <path
              d="M600 67 L608 72 L600 77"
              fill="none"
              stroke="#0E9F6E"
              strokeWidth="1.5"
            />
            <text
              x="561"
              y="56"
              textAnchor="middle"
              fill="#0E9F6E"
              fontSize="9.5"
              fontWeight="600"
              fontFamily="var(--font-mono), monospace"
            >
              1 → 1,000
            </text>
            <text
              x="561"
              y="67"
              textAnchor="middle"
              fill="#4A5568"
              fontSize="8.5"
              fontWeight="600"
              fontFamily="var(--font-mono), monospace"
              letterSpacing="0.8"
            >
              FRACTIONALIZE
            </text>
          </g>

          {/* Stage 3: 1,000 ERC-20 Slips (Stacked clearing tickets) */}
          <g transform="translate(612, 14)">
            {/* Back tickets */}
            <rect
              x="12"
              y="0"
              width="210"
              height="100"
              rx="3"
              fill="#FCFBF8"
              stroke="#0E9F6E"
              strokeWidth="1"
              strokeOpacity="0.45"
            />
            <rect
              x="6"
              y="6"
              width="210"
              height="100"
              rx="3"
              fill="#E6F5EF"
              stroke="#0E9F6E"
              strokeWidth="1"
              strokeOpacity="0.7"
            />
            {/* Front slip ticket */}
            <rect
              x="0"
              y="12"
              width="210"
              height="100"
              rx="3"
              fill="#E6F5EF"
              stroke="#0E9F6E"
              strokeWidth="1.35"
            />
            {/* Perforation line */}
            <line
              x1="158"
              y1="14"
              x2="158"
              y2="110"
              stroke="#0E9F6E"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            <text
              x="14"
              y="33"
              fill="#0E9F6E"
              fontSize="9"
              fontWeight="600"
              fontFamily="var(--font-mono), monospace"
              letterSpacing="1"
            >
              03 · ERC-20 SLIPS
            </text>
            <text
              x="14"
              y="54"
              fill="#0D1B2A"
              fontSize="13.5"
              fontWeight="600"
              fontFamily="var(--font-mono), monospace"
            >
              1,000 {shortSlipPrefix}
            </text>
            <rect
              x="14"
              y="64"
              width="134"
              height="20"
              rx="2"
              fill="#FCFBF8"
              stroke="#0E9F6E"
              strokeWidth="1"
            />
            <text
              x="81"
              y="77.5"
              textAnchor="middle"
              fill="#0D1B2A"
              fontSize="10"
              fontWeight="600"
              fontFamily="var(--font-mono), monospace"
            >
              {activeSlipTicker}
            </text>
            <text
              x="14"
              y="101"
              fill="#4A5568"
              fontSize="8.5"
              fontFamily="var(--font-mono), monospace"
            >
              STANDARD ERC-20
            </text>
            {/* Right stub */}
            <text
              x="184"
              y="58"
              textAnchor="middle"
              fill="#0E9F6E"
              fontSize="9"
              fontWeight="600"
              fontFamily="var(--font-mono), monospace"
            >
              CLIP
            </text>
            <text
              x="184"
              y="73"
              textAnchor="middle"
              fill="#0D1B2A"
              fontSize="10"
              fontWeight="600"
              fontFamily="var(--font-mono), monospace"
            >
              1/1000
            </text>
          </g>

          {/* Connector 3 -> 4: ROUTE */}
          <g>
            <line
              x1="836"
              y1="72"
              x2="898"
              y2="72"
              stroke="#0D1B2A"
              strokeWidth="1.25"
            />
            <path
              d="M893 67 L900 72 L893 77"
              fill="none"
              stroke="#0D1B2A"
              strokeWidth="1.25"
            />
            <text
              x="867"
              y="62"
              textAnchor="middle"
              fill="#4A5568"
              fontSize="9.5"
              fontWeight="600"
              fontFamily="var(--font-mono), monospace"
              letterSpacing="1"
            >
              ROUTE
            </text>
          </g>

          {/* Stage 4: UNISWAP v4 POOL (x*y=k AMM curve) */}
          <g transform="translate(904, 18)">
            <rect
              x="0"
              y="0"
              width="196"
              height="108"
              rx="3"
              fill="#FCFBF8"
              stroke="#0D1B2A"
              strokeWidth="1.25"
            />
            <text
              x="14"
              y="24"
              fill="#718096"
              fontSize="9.5"
              fontFamily="var(--font-mono), monospace"
              letterSpacing="1"
            >
              04 · LIQUID MARKET
            </text>
            <text
              x="14"
              y="44"
              fill="#0D1B2A"
              fontSize="13.5"
              fontWeight="600"
              fontFamily="var(--font-mono), monospace"
            >
              UNISWAP v4 POOL
            </text>
            {/* AMM axes + hyperbola x*y=k */}
            <g transform="translate(14, 52)">
              <line x1="0" y1="36" x2="72" y2="36" stroke="#DDD9CE" strokeWidth="1" />
              <line x1="0" y1="2" x2="0" y2="36" stroke="#DDD9CE" strokeWidth="1" />
              <path
                d="M 8 5 Q 16 28 66 32"
                fill="none"
                stroke="#0E9F6E"
                strokeWidth="1.75"
              />
              <circle cx="29" cy="24" r="3" fill="#0D1B2A" />
              <text
                x="44"
                y="14"
                fill="#4A5568"
                fontSize="8.5"
                fontFamily="var(--font-mono), monospace"
              >
                x·y = k
              </text>
            </g>
            {/* Action pills */}
            <rect
              x="98"
              y="56"
              width="84"
              height="16"
              rx="2"
              fill="#E6F5EF"
              stroke="#0E9F6E"
              strokeWidth="1"
            />
            <text
              x="140"
              y="67"
              textAnchor="middle"
              fill="#0E9F6E"
              fontSize="8.5"
              fontWeight="600"
              fontFamily="var(--font-mono), monospace"
            >
              SWAP 24/7
            </text>
            <rect
              x="98"
              y="78"
              width="84"
              height="16"
              rx="2"
              fill="#EFECE4"
              stroke="#DDD9CE"
              strokeWidth="1"
            />
            <text
              x="140"
              y="89"
              textAnchor="middle"
              fill="#0D1B2A"
              fontSize="8.5"
              fontWeight="600"
              fontFamily="var(--font-mono), monospace"
            >
              EXERCISE
            </text>
          </g>
        </svg>

        {/* Compact Mobile 2x2 Mechanical Flow */}
        <div className="md:hidden grid grid-cols-2 gap-2 py-1.5">
          <div className="border border-[#DDD9CE] bg-[#FCFBF8] px-2.5 py-2 rounded-[3px]">
            <div className="font-mono text-[9px] uppercase tracking-wider text-[#718096]">
              01 · Lock
            </div>
            <div className="font-mono text-[12px] font-semibold text-[#0D1B2A] mt-0.5">
              1 {activeSymbol} Share
            </div>
            <div className="font-mono text-[10px] text-[#4A5568]">ERC-20 RWA</div>
          </div>
          <div className="border border-[#DDD9CE] bg-[#EFECE4] px-2.5 py-2 rounded-[3px]">
            <div className="font-mono text-[9px] uppercase tracking-wider text-[#718096]">
              02 · Vault
            </div>
            <div className="font-mono text-[12px] font-semibold text-[#0D1B2A] mt-0.5">
              Clip Vault
            </div>
            <div className="font-mono text-[10px] text-[#0E9F6E]">
              ClipFactory · 4663
            </div>
          </div>
          <div className="border border-[#0E9F6E] bg-[#E6F5EF] px-2.5 py-2 rounded-[3px]">
            <div className="font-mono text-[9px] uppercase tracking-wider text-[#0E9F6E]">
              03 · 1 → 1,000
            </div>
            <div className="font-mono text-[11px] font-semibold text-[#0D1B2A] mt-0.5 truncate">
              {activeSlipTicker}
            </div>
            <div className="font-mono text-[10px] text-[#4A5568]">ERC-20 Slips</div>
          </div>
          <div className="border border-[#DDD9CE] bg-[#FCFBF8] px-2.5 py-2 rounded-[3px]">
            <div className="font-mono text-[9px] uppercase tracking-wider text-[#718096]">
              04 · Route
            </div>
            <div className="font-mono text-[12px] font-semibold text-[#0D1B2A] mt-0.5">
              Uniswap v4 Pool
            </div>
            <div className="font-mono text-[10px] text-[#0E9F6E]">
              x·y=k · Swap / Exercise
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
