"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import {
  SLIPS_GITHUB_URL,
  SLIPS_TOKEN_CA,
  SLIPS_X_URL,
} from "@/lib/siteConfig";

interface TopbarSocialClusterProps {
  variant?: "hero-right" | "header";
}

function truncateCa(ca: string): string {
  if (ca.length <= 12) return ca;
  return `${ca.slice(0, 6)}…${ca.slice(-4)}`;
}

function GitHubMark({ className = "w-3.5 h-3.5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 0.5C5.37 0.5 0 5.87 0 12.5c0 5.3 3.44 9.8 8.21 11.39.6.11.82-.26.82-.58 0-.29-.01-1.05-.02-2.06-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.33-1.76-1.33-1.76-1.09-.74.08-.73.08-.73 1.2.09 1.84 1.24 1.84 1.24 1.07 1.84 2.81 1.31 3.49 1 .11-.78.42-1.31.76-1.61-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.12-.3-.54-1.52.12-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6.01 0c2.29-1.55 3.3-1.23 3.3-1.23.66 1.66.24 2.88.12 3.18.77.84 1.24 1.91 1.24 3.22 0 4.61-2.81 5.62-5.48 5.92.43.37.81 1.1.81 2.22 0 1.61-.01 2.9-.01 3.3 0 .32.22.7.83.58C20.57 22.3 24 17.8 24 12.5 24 5.87 18.63 0.5 12 0.5Z" />
    </svg>
  );
}

function XMark({ className = "w-3.5 h-3.5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

export function TopbarSocialCluster({
  variant = "header",
}: TopbarSocialClusterProps) {
  const [copied, setCopied] = useState(false);

  const hasCa = SLIPS_TOKEN_CA.length > 0;
  const hasX = SLIPS_X_URL.length > 0;

  const handleCopyCa = async () => {
    if (!hasCa) return;
    try {
      await navigator.clipboard.writeText(SLIPS_TOKEN_CA);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Copy unavailable
    }
  };

  const isHero = variant === "hero-right";
  const pillBase = isHero
    ? "bg-[#FFFFFF] text-[#111318] border-[#111318]"
    : "bg-[#F2F3F5] text-[#111318] border-[#111318]";

  const iconBtnBase =
    "inline-flex items-center justify-center w-[30px] h-[30px] border border-[#111318] bg-[#FFFFFF] hover:bg-[#B8F83B] text-[#111318] transition-colors shrink-0";

  return (
    <div className="inline-flex items-center gap-1.5 shrink-0">
      {/* 1. CA Pill */}
      {hasCa ? (
        <button
          type="button"
          onClick={() => void handleCopyCa()}
          title={`Copy token contract address: ${SLIPS_TOKEN_CA}`}
          className={`inline-flex items-center gap-1.5 h-[30px] px-2.5 border font-mono text-[10px] sm:text-[10.5px] font-semibold uppercase tracking-[0.04em] transition-colors cursor-pointer whitespace-nowrap ${
            copied
              ? "bg-[#B8F83B] text-[#111318] border-[#111318]"
              : `${pillBase} hover:bg-[#B8F83B]`
          }`}
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 shrink-0" strokeWidth={2.25} />
              <span>COPIED ✓</span>
            </>
          ) : (
            <>
              <span>CA: {truncateCa(SLIPS_TOKEN_CA)}</span>
              <Copy className="w-3 h-3 shrink-0 text-[#525866]" strokeWidth={1.75} />
            </>
          )}
        </button>
      ) : (
        <span
          title="Token contract address coming soon"
          className={`inline-flex items-center h-[30px] px-2 sm:px-2.5 border font-mono text-[9.5px] sm:text-[10.5px] font-semibold uppercase tracking-[0.04em] whitespace-nowrap select-none ${pillBase}`}
        >
          <span className="hidden sm:inline">CA: COMING SOON</span>
          <span className="sm:hidden">CA: SOON</span>
        </span>
      )}

      {/* 2. GitHub Icon Button */}
      <a
        href={SLIPS_GITHUB_URL}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Slips Market GitHub"
        title="Slips Market GitHub"
        className={iconBtnBase}
      >
        <GitHubMark className="w-3.5 h-3.5" />
      </a>

      {/* 3. X Icon Button */}
      {hasX ? (
        <a
          href={SLIPS_X_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Slips Market on X"
          title="Slips Market on X"
          className={iconBtnBase}
        >
          <XMark className="w-3 h-3" />
        </a>
      ) : (
        <span
          role="img"
          aria-label="X coming soon"
          title="X coming soon"
          className={`inline-flex items-center justify-center w-[30px] h-[30px] border shrink-0 cursor-default ${
            isHero
              ? "border-[#111318]/45 bg-[#FFFFFF]/65 text-[#111318]/45"
              : "border-[#111318]/35 bg-[#F2F3F5] text-[#525866]/55"
          }`}
        >
          <XMark className="w-3 h-3" />
        </span>
      )}
    </div>
  );
}
