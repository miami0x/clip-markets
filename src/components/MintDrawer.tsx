"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, ShieldCheck, X } from "lucide-react";
import type { OptionSide, QuoteResponse } from "@/lib/protocol/types";
import {
  signAndVerifyMintIntent,
  truncateAddress,
} from "@/lib/wallet/robinhoodWallet";

interface MintDrawerProps {
  open: boolean;
  onClose: () => void;
  params: {
    symbol: string;
    spotUsd: number;
    side: OptionSide;
    strike: number;
    expiryDays: number;
    ivPct: number;
    shares: number;
  };
  walletAddress: `0x${string}` | null;
  onConnectWallet: () => Promise<`0x${string}` | null>;
}

export function MintDrawer({
  open,
  onClose,
  params,
  walletAddress,
  onConnectWallet,
}: MintDrawerProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quoteData, setQuoteData] = useState<QuoteResponse | null>(null);
  const [copiedCalldata, setCopiedCalldata] = useState(false);
  const [copiedSig, setCopiedSig] = useState(false);

  const [signing, setSigning] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);
  const [signedResult, setSignedResult] = useState<{
    signature: `0x${string}`;
    recoveredSigner: `0x${string}`;
    verified: boolean;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    const loadQuote = async () => {
      setLoading(true);
      setError(null);
      setSignedResult(null);
      setSignError(null);
      try {
        const res = await fetch("/api/quote", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(params),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || `Quote API returned HTTP ${res.status}`);
        }
        if (!cancelled) {
          setQuoteData(data as QuoteResponse);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Unable to load quote preview"
          );
          setQuoteData(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadQuote();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelled = true;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, params, onClose]);

  if (!open) return null;

  const handleCopy = async (text: string, which: "calldata" | "sig") => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === "calldata") {
        setCopiedCalldata(true);
        setTimeout(() => setCopiedCalldata(false), 1800);
      } else {
        setCopiedSig(true);
        setTimeout(() => setCopiedSig(false), 1800);
      }
    } catch {
      // Clipboard blocked
    }
  };

  const handleSignIntent = async () => {
    if (!quoteData) return;
    setSigning(true);
    setSignError(null);
    try {
      let account = walletAddress;
      if (!account) {
        account = await onConnectWallet();
      }
      if (!account) {
        setSigning(false);
        return;
      }
      const res = await signAndVerifyMintIntent(account, quoteData.eip712Intent);
      setSignedResult(res);
    } catch (err) {
      setSignError(
        err instanceof Error
          ? err.message
          : "EIP-712 signature was cancelled or failed."
      );
    } finally {
      setSigning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#111318]/55"
      role="dialog"
      aria-modal="true"
      aria-label="Mint and Calldata Clearing Preview"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[560px] h-full bg-[#F2F3F5] border-l-2 border-[#111318] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#111318] bg-gradient-to-r from-[#9482FF] to-[#7BA8FF] text-[#FFFFFF]">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#FFFFFF]/90">
              Clearing Ticket · Robinhood Chain 4663
            </div>
            <h3 className="font-pixel text-[20px] leading-tight text-[#FFFFFF] mt-1 uppercase">
              Mint &amp; Calldata Preview
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 border border-[#111318] bg-[#FFFFFF] hover:bg-[#B8F83B] text-[#111318] cursor-pointer"
            aria-label="Close clearing preview drawer"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {loading && (
            <div className="border border-[#111318] bg-[#FFFFFF] p-6 text-center font-mono text-[12px] text-[#525866]">
              Encoding ClipFactory.mintTranche calldata &amp; EIP-712 MintIntent…
            </div>
          )}

          {error && (
            <div className="border border-[#D93838] bg-[#FCECEC] p-4 font-mono text-[12px] text-[#D93838]">
              {error}
            </div>
          )}

          {quoteData && !loading && (
            <>
              {/* Tranche Specification */}
              <div className="border border-[#111318] bg-[#FFFFFF]">
                <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-[#111318] bg-[#111318] text-[#FFFFFF]">
                  <span className="font-pixel text-[14px]">
                    {quoteData.quote.slipTicker}
                  </span>
                  <span
                    className={`font-mono text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 ${
                      quoteData.quote.side === "call"
                        ? "bg-[#B8F83B] text-[#111318]"
                        : "bg-[#D93838] text-[#FFFFFF]"
                    }`}
                  >
                    {quoteData.quote.side === "call"
                      ? "Covered Call Slip"
                      : "Secured Put Slip"}
                  </span>
                </div>
                <div className="grid grid-cols-2 divide-x divide-y divide-[#111318] font-mono text-[12px]">
                  <div className="p-3">
                    <div className="text-[10px] uppercase text-[#525866]">
                      Underlying Spot
                    </div>
                    <div className="font-semibold text-[#111318] mt-0.5">
                      {quoteData.quote.symbol} · $
                      {quoteData.quote.spotUsd.toFixed(2)}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-[10px] uppercase text-[#525866]">
                      Strike / Expiry
                    </div>
                    <div className="font-semibold text-[#111318] mt-0.5">
                      ${quoteData.quote.strike.toFixed(2)} ·{" "}
                      {quoteData.quote.expiryLabel} ({quoteData.quote.expiryDays}D)
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-[10px] uppercase text-[#525866]">
                      Fractional Output
                    </div>
                    <div className="font-semibold text-[#0E9F6E] mt-0.5">
                      {quoteData.quote.slipsMinted.toLocaleString("en-US")} slips
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-[10px] uppercase text-[#525866]">
                      Fair Price / Slip
                    </div>
                    <div className="font-semibold text-[#111318] mt-0.5">
                      ${quoteData.quote.pricePerSlip.toFixed(5)} ($
                      {quoteData.quote.totalOptionValue.toFixed(2)})
                    </div>
                  </div>
                  <div className="p-3 col-span-2 bg-[#F2F3F5]">
                    <div className="text-[10px] uppercase text-[#525866]">
                      Collateral Required (100% Escrowed)
                    </div>
                    <div className="font-semibold text-[#111318] mt-0.5">
                      {quoteData.quote.collateralRequired.amount.toLocaleString(
                        "en-US",
                        { maximumFractionDigits: 4 }
                      )}{" "}
                      {quoteData.quote.collateralRequired.assetLabel}{" "}
                      <span className="text-[#525866] font-normal">
                        (~$
                        {quoteData.quote.collateralRequired.usdValue.toLocaleString(
                          "en-US",
                          { maximumFractionDigits: 2 }
                        )}
                        )
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Verified 4663 Links + Full Desk Link */}
              {quoteData.market && (
                <div className="border border-[#111318] bg-[#FFFFFF] p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#7C69FF] font-semibold">
                      Live 4663 Underlying &amp; DEX Pool
                    </span>
                    <Link
                      href={`/desk?symbol=${encodeURIComponent(
                        quoteData.market.symbol
                      )}`}
                      onClick={onClose}
                      className="font-mono text-[10.5px] uppercase font-semibold text-[#111318] underline hover:text-[#7C69FF]"
                    >
                      Open Full Desk →
                    </Link>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="text-[#525866]">
                      Token CA:{" "}
                      <span className="text-[#111318] font-semibold">
                        {truncateAddress(quoteData.market.address)}
                      </span>
                    </span>
                    <div className="flex items-center gap-3">
                      <a
                        href={quoteData.market.blockscoutTokenUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#0E9F6E] font-semibold hover:underline"
                      >
                        Blockscout{" "}
                        <ExternalLink className="w-3 h-3" strokeWidth={1.75} />
                      </a>
                      <a
                        href={quoteData.market.pairUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#111318] font-semibold hover:underline"
                      >
                        {quoteData.market.dexId} Pool{" "}
                        <ExternalLink className="w-3 h-3" strokeWidth={1.75} />
                      </a>
                    </div>
                  </div>
                </div>
              )}

              {/* ABI-Encoded Calldata Block */}
              <div className="border border-[#111318] bg-[#FFFFFF]">
                <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-[#111318] bg-[#F2F3F5]">
                  <div>
                    <div className="font-mono text-[11px] font-semibold text-[#111318]">
                      ClipFactory.mintTranche(...)
                    </div>
                    <div className="font-mono text-[10px] text-[#525866]">
                      {quoteData.calldataPreview.targetLabel}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(quoteData.calldataPreview.calldata, "calldata")
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[#111318] bg-[#FFFFFF] hover:bg-[#B8F83B] font-mono text-[11px] font-semibold text-[#111318] cursor-pointer"
                  >
                    {copiedCalldata ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#0E9F6E]" strokeWidth={2} />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                        Copy Hex
                      </>
                    )}
                  </button>
                </div>

                <div className="px-3.5 py-2.5 border-b border-[#111318] font-mono text-[11px] space-y-1 text-[#525866]">
                  <div className="flex justify-between gap-2">
                    <span>underlying:</span>
                    <span className="text-[#111318] truncate font-semibold">
                      {quoteData.calldataPreview.args.underlying}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>isCall:</span>
                    <span className="text-[#111318] font-semibold">
                      {String(quoteData.calldataPreview.args.isCall)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>strikeE8:</span>
                    <span className="text-[#111318] font-semibold">
                      {quoteData.calldataPreview.args.strikeE8}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>expiry (uint64):</span>
                    <span className="text-[#111318] font-semibold">
                      {quoteData.calldataPreview.args.expiry}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>shareAmount (1e18):</span>
                    <span className="text-[#111318] font-semibold">
                      {quoteData.calldataPreview.args.shareAmount}
                    </span>
                  </div>
                </div>

                <div className="p-3 bg-[#111318] text-[#B8F83B]">
                  <pre className="font-mono text-[10.5px] leading-relaxed break-all whitespace-pre-wrap select-all">
                    {quoteData.calldataPreview.calldata}
                  </pre>
                </div>
              </div>

              {/* Phase 1 Real EIP-712 Signing Box */}
              <div className="border border-[#111318] bg-[#FFFFFF] p-4 space-y-3">
                <div>
                  <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#111318]">
                    EIP-712 Off-Chain Mint Intent
                  </div>
                  <p className="text-[12px] text-[#525866] mt-1 leading-relaxed">
                    Sign a structured{" "}
                    <code className="font-mono text-[11px] text-[#111318]">
                      MintIntent
                    </code>{" "}
                    on Chain ID{" "}
                    <code className="font-mono text-[11px] text-[#111318]">
                      4663
                    </code>
                    . Phase 1 produces a cryptographically verified off-chain
                    quote intent prior to Phase 2{" "}
                    <code className="font-mono text-[11px] text-[#111318]">
                      ClipFactory.sol
                    </code>{" "}
                    deployment.
                  </p>
                </div>

                <div className="font-mono text-[10.5px] bg-[#F2F3F5] border border-[#111318] p-2.5 text-[#525866] space-y-0.5">
                  <div>
                    domain:{" "}
                    <span className="text-[#111318] font-semibold">
                      Clip Markets · v1 · chainId 4663
                    </span>
                  </div>
                  <div>
                    verifyingContract:{" "}
                    <span className="text-[#111318] font-semibold">
                      {quoteData.eip712Intent.domain.verifyingContract}
                    </span>
                  </div>
                </div>

                {signError && (
                  <div className="border border-[#D93838] bg-[#FCECEC] px-3 py-2 font-mono text-[11px] text-[#D93838]">
                    {signError}
                  </div>
                )}

                {signedResult ? (
                  <div className="border border-[#111318] bg-[#E6F7F0] p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#0E9F6E]">
                        <ShieldCheck className="w-4 h-4" strokeWidth={1.75} />
                        {signedResult.verified
                          ? "Verified Phase 1 EIP-712 Signature"
                          : "Signature Recovered (Address Mismatch)"}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(signedResult.signature, "sig")}
                        className="font-mono text-[10.5px] underline text-[#111318] cursor-pointer"
                      >
                        {copiedSig ? "Copied" : "Copy Sig"}
                      </button>
                    </div>
                    <div className="font-mono text-[10.5px] text-[#111318] break-all">
                      <span className="text-[#525866]">Recovered Signer: </span>
                      {signedResult.recoveredSigner}
                    </div>
                    <div className="font-mono text-[10px] text-[#111318] break-all bg-[#FFFFFF] border border-[#111318] p-2">
                      {signedResult.signature}
                    </div>
                    <div className="font-mono text-[10px] text-[#525866]">
                      Status: Off-chain signed quote/intent preview (no tx
                      broadcast; Phase 2 ClipFactory.sol pending deployment).
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={signing}
                    onClick={handleSignIntent}
                    className="w-full py-2.5 px-4 bg-[#B8F83B] hover:bg-[#CCFF66] disabled:opacity-60 border border-[#111318] text-[#111318] font-mono font-semibold uppercase tracking-[0.06em] text-[12px] transition-colors cursor-pointer"
                  >
                    {signing
                      ? "Awaiting Wallet Signature…"
                      : walletAddress
                      ? `Sign EIP-712 Mint Intent (${truncateAddress(walletAddress)})`
                      : "Connect 4663 Wallet & Sign EIP-712 Intent"}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
