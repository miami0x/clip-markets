"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, Copy, Play, Terminal } from "lucide-react";
import type { ReferenceTranche } from "@/lib/protocol/types";
import { Decode } from "@/components/motion/Decode";
import { ScrollHalftonePlate } from "@/components/motion/ScrollHalftonePlate";

interface SlipsRoutingHubProps {
  nvdaTranche: ReferenceTranche | null;
}

type ToolPresetKey =
  | "get_chain_status"
  | "list_robinhood_stock_markets"
  | "price_option_slip";

export function SlipsRoutingHub({ nvdaTranche }: SlipsRoutingHubProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const autoRanRef = useRef(false);

  const [activeTool, setActiveTool] =
    useState<ToolPresetKey>("get_chain_status");
  const [running, setRunning] = useState(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [httpStatus, setHttpStatus] = useState<number | null>(null);
  const [outputText, setOutputText] = useState<string>(
    "// Ready to query live POST /api/mcp (JSON-RPC 2.0) on Robinhood Chain 4663..."
  );
  const [copied, setCopied] = useState(false);

  const runTool = useCallback(
    async (tool: ToolPresetKey) => {
      setActiveTool(tool);
      setRunning(true);
      const started = performance.now();

      const args =
        tool === "price_option_slip"
          ? {
              symbol: "NVDA",
              side: "call",
              strike: nvdaTranche?.strike ?? 142,
              expiryDays: 30,
              ivPct: nvdaTranche?.ivPct ?? 58,
              shares: 1,
            }
          : {};

      try {
        const res = await fetch("/api/mcp", {
          method: "POST",
          headers: { "content-type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: Date.now(),
            method: "tools/call",
            params: {
              name: tool,
              arguments: args,
            },
          }),
        });

        const elapsed = Math.max(1, Math.round(performance.now() - started));
        setLatencyMs(elapsed);
        setHttpStatus(res.status);

        const data = await res.json();
        const structured = data?.result?.structuredContent;

        if (tool === "list_robinhood_stock_markets" && structured?.markets) {
          const concise = {
            chainId: structured.chainId,
            executionMode: structured.executionMode,
            activeOnChainTranches: structured.onChainTranches?.length ?? 0,
            vaultBackingUsdg: structured.vaultSnapshot?.vaultBackingUsdg ?? 0,
            availableLiquidityUsdg:
              structured.vaultSnapshot?.availableLiquidityUsdg ?? 0,
            liveEquities: structured.markets.length,
            markets: structured.markets.map(
              (m: {
                symbol: string;
                priceUsd: number;
                liquidityUsd: number;
                address: string;
              }) => ({
                symbol: m.symbol,
                priceUsd: m.priceUsd,
                liquidityUsd: Math.round(m.liquidityUsd),
                address: m.address,
              })
            ),
          };
          setOutputText(JSON.stringify(concise, null, 2));
        } else if (tool === "price_option_slip" && structured?.quote) {
          const q = structured.quote;
          const concise = {
            executionMode: structured.executionMode,
            slipTicker: q.slipTicker,
            symbol: q.symbol,
            spotUsd: q.spotUsd,
            strike: q.strike,
            expiryLabel: q.expiryLabel,
            slipsMinted: q.slipsMinted,
            pricePerSlip: Number(q.pricePerSlip.toFixed(6)),
            delta: Number(q.delta.toFixed(4)),
            breakeven: Number(q.breakeven.toFixed(2)),
            matchingOnChainSlipToken:
              structured.matchingOnChainTranche?.slipToken ?? null,
          };
          setOutputText(JSON.stringify(concise, null, 2));
        } else {
          setOutputText(JSON.stringify(structured ?? data, null, 2));
        }
      } catch (err) {
        setLatencyMs(Math.max(1, Math.round(performance.now() - started)));
        setHttpStatus(503);
        setOutputText(
          JSON.stringify(
            {
              error:
                err instanceof Error
                  ? err.message
                  : "Unable to reach /api/mcp endpoint",
            },
            null,
            2
          )
        );
      } finally {
        setRunning(false);
      }
    },
    [nvdaTranche]
  );

  useEffect(() => {
    const triggerOnce = () => {
      if (autoRanRef.current) return;
      autoRanRef.current = true;
      void runTool("get_chain_status");
    };

    const timer = window.setTimeout(triggerOnce, 350);
    const el = sectionRef.current;
    if (!el) return () => window.clearTimeout(timer);

    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          io.disconnect();
          triggerOnce();
        }
      },
      { threshold: 0.1 }
    );
    io.observe(el);
    return () => {
      window.clearTimeout(timer);
      io.disconnect();
    };
  }, [runTool]);

  const handleCopyOutput = async () => {
    try {
      await navigator.clipboard.writeText(outputText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Copy unavailable
    }
  };

  return (
    <section
      ref={sectionRef}
      id="routing"
      className="w-full border-t border-[#111318] bg-[#FFFFFF] py-16 sm:py-24 scroll-mt-4"
    >
      <div className="max-w-[1320px] mx-auto px-5 sm:px-8 lg:px-10">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[#111318] rule-endcap">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#7C69FF] font-semibold">
              05 · ROUTING &amp; LIVE MCP PLAYGROUND
            </div>
            <Decode
              as="h2"
              text={"WALLETS, AMMS, AND *AI AGENTS.*"}
              className="font-pixel text-[24px] sm:text-[36px] leading-[1.08] text-[#111318] mt-1.5 uppercase"
            />
          </div>
          <p className="font-mono text-[12px] text-[#525866] max-w-[440px]">
            One clearing hub connects retail EVM wallets, SwapRouter02 WETH/USDG
            liquidity, and autonomous agents querying live 4663 options via
            keyless JSON-RPC 2.0 MCP.
          </p>
        </div>

        {/* 12-Col Architectural Split */}
        <div className="mt-9 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column (6 cols): Routing Hub Voxel Plate + 3 Node Legend Chips */}
          <div className="lg:col-span-6 space-y-4">
            <div className="relative border border-[#111318] bg-[#F2F3F5] p-2.5 shadow-[6px_6px_0px_#111318]">
              <span
                aria-hidden="true"
                className="absolute -top-[3px] -left-[3px] w-[6px] h-[6px] bg-[#111318]"
              />
              <span
                aria-hidden="true"
                className="absolute -bottom-[3px] -right-[3px] w-[6px] h-[6px] bg-[#B8F83B] border border-[#111318]"
              />

              <div className="flex items-center justify-between px-2 pb-2 font-mono text-[10px] uppercase tracking-[0.12em] text-[#525866]">
                <span>FIG 05 // 4663 MULTI-RAIL ROUTING HUB</span>
                <span className="text-[#111318] font-semibold">
                  JSON-RPC 2.0
                </span>
              </div>

              <div className="border border-[#111318]">
                <ScrollHalftonePlate
                  src="/plates/routing-hub.jpeg"
                  alt="Isometric voxel architecture showing wallets, Slips Market clearing vault, Uniswap liquidity rail, and floating AI agent MCP nodes"
                  aspectClass="aspect-[16/9]"
                  tone="paper"
                  interactiveTilt
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 font-mono text-[10.5px]">
              <div className="border border-[#111318] bg-[#F2F3F5] p-3">
                <div className="flex items-center gap-1.5 font-semibold text-[#111318]">
                  <span className="w-2 h-2 bg-[#111318]" />
                  DIRECT VAULT
                </div>
                <div className="text-[#525866] mt-1">
                  Primary execution on SlipsVault at live stock-linked quotes
                </div>
              </div>
              <div className="border border-[#111318] bg-[#F2F3F5] p-3">
                <div className="flex items-center gap-1.5 font-semibold text-[#7C69FF]">
                  <span className="w-2 h-2 bg-[#9482FF]" />
                  ETH ROUTE &amp; ERC-20
                </div>
                <div className="text-[#525866] mt-1">
                  0.01% WETH/USDG swap-in + optional single-sided V3 asks
                </div>
              </div>
              <div className="border border-[#111318] bg-[#B8F83B]/30 p-3">
                <div className="flex items-center gap-1.5 font-semibold text-[#111318]">
                  <span className="w-2 h-2 bg-[#B8F83B] border border-[#111318]" />
                  AI AGENTS · MCP
                </div>
                <div className="text-[#111318] mt-1">
                  4 live keyless JSON-RPC tools
                </div>
              </div>
            </div>

            {/* How Slips Trade Callout */}
            <div className="border border-[#111318] bg-[#F2F3F5] p-4 space-y-2">
              <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#7C69FF] font-semibold">
                HOW SLIPS TRADE · SLIPS MARKET VS. GMGN / UNISWAP
              </div>
              <p className="text-[12.5px] text-[#111318] leading-relaxed">
                <strong>Primary execution is directly on Slips Market</strong>{" "}
                (<code className="font-mono text-[11px]">SlipsVault</code>) at
                live stock-linked Black-Scholes pricing refreshed by the
                on-chain keeper — avoiding stale DEX pool arbitrage and OTM
                expiry bleed.
              </p>
              <p className="text-[12px] text-[#525866] leading-relaxed">
                Slips live in your wallet as standard ERC-20s: transfer freely,
                hold to expiry, or list{" "}
                <strong className="text-[#111318]">
                  single-sided slip asks
                </strong>{" "}
                on Uniswap V3 (zero USDG LP at risk) to surface on aggregators
                like GMGN while{" "}
                <code className="font-mono text-[11px] text-[#111318]">
                  SlipsVault
                </code>{" "}
                guarantees the cash-out and expiry floor.
              </p>
            </div>
          </div>

          {/* Right Column (6 cols): Live Interactive MCP Terminal */}
          <div className="lg:col-span-6">
            <div className="border-2 border-[#111318] bg-[#111318] text-[#FFFFFF] shadow-[6px_6px_0px_#9482FF]">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[#FFFFFF]/20 bg-[#111318]">
                <div className="flex items-center gap-2 font-mono text-[11px]">
                  <span className="w-2.5 h-2.5 bg-[#B8F83B]" />
                  <Terminal
                    className="w-3.5 h-3.5 text-[#9482FF]"
                    strokeWidth={1.75}
                  />
                  <span className="font-semibold text-[#FFFFFF]">
                    POST /api/mcp
                  </span>
                  <span className="text-[#FFFFFF]/60 hidden sm:inline">
                    · LIVE JSON-RPC 2.0
                  </span>
                </div>

                <div className="flex items-center gap-2 font-mono text-[10.5px]">
                  {httpStatus !== null && (
                    <span
                      className={`px-1.5 py-0.5 font-semibold ${
                        httpStatus === 200
                          ? "bg-[#B8F83B] text-[#111318]"
                          : "bg-[#D93838] text-[#FFFFFF]"
                      }`}
                    >
                      HTTP {httpStatus}
                    </span>
                  )}
                  {latencyMs !== null && (
                    <span className="text-[#B8F83B]">{latencyMs}ms</span>
                  )}
                </div>
              </div>

              <div className="p-3 border-b border-[#FFFFFF]/20 bg-[#1A1D26] flex flex-wrap gap-2">
                {(
                  [
                    {
                      key: "get_chain_status",
                      label: "get_chain_status",
                    },
                    {
                      key: "list_robinhood_stock_markets",
                      label: "list_robinhood_stock_markets",
                    },
                    {
                      key: "price_option_slip",
                      label: "price_option_slip (NVDA)",
                    },
                  ] as const
                ).map((item) => {
                  const isSelected = activeTool === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      disabled={running}
                      onClick={() => void runTool(item.key)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 font-mono text-[10.5px] font-semibold border transition-colors cursor-pointer disabled:opacity-60 ${
                        isSelected
                          ? "bg-[#B8F83B] text-[#111318] border-[#B8F83B]"
                          : "bg-[#111318] text-[#FFFFFF] border-[#FFFFFF]/35 hover:border-[#9482FF]"
                      }`}
                    >
                      <Play className="w-3 h-3" strokeWidth={2} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="relative bg-[#F2F3F5] text-[#111318] p-4 min-h-[270px] max-h-[340px] overflow-y-auto">
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#111318]/20 font-mono text-[10px] text-[#525866]">
                  <span>
                    {running
                      ? `Executing ${activeTool} against Chain 4663…`
                      : `Live response · tools/call → ${activeTool}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyOutput()}
                    className="inline-flex items-center gap-1 px-2 py-0.5 border border-[#111318] bg-[#FFFFFF] hover:bg-[#B8F83B] text-[#111318] font-semibold cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check
                          className="w-3 h-3 text-[#0E9F6E]"
                          strokeWidth={2}
                        />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" strokeWidth={1.5} />
                        Copy JSON
                      </>
                    )}
                  </button>
                </div>

                <pre className="font-mono text-[11px] leading-relaxed text-[#111318] whitespace-pre-wrap break-words">
                  {outputText}
                </pre>
              </div>

              <div className="px-4 py-2.5 border-t border-[#FFFFFF]/20 flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] text-[#FFFFFF]/80">
                <span>Keyless HTTP POST · Compatible with Claude &amp; Cursor</span>
                <div className="flex items-center gap-3">
                  <a
                    href="/api/mcp"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 text-[#B8F83B] hover:underline font-semibold"
                  >
                    Manifest
                    <ArrowUpRight className="w-3 h-3" strokeWidth={1.75} />
                  </a>
                  <a
                    href="/api/proof.json"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 text-[#9482FF] hover:underline font-semibold"
                  >
                    Proof JSON
                    <ArrowUpRight className="w-3 h-3" strokeWidth={1.75} />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
