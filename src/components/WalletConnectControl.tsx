"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, LogOut, RefreshCw, Wallet } from "lucide-react";
import {
  getActiveWalletMeta,
  listInjectedWallets,
  requestEip6963Providers,
  subscribeDiscoveredWallets,
  truncateAddress,
  type InjectedWalletOption,
} from "@/lib/wallet/inkWallet";

interface WalletConnectControlProps {
  walletAddress: `0x${string}` | null;
  walletName?: string | null;
  connecting?: boolean;
  onConnect: (preferredRdns?: string) => Promise<`0x${string}` | null>;
  onDisconnect: () => void;
  connectLabel?: string;
  variant?: "hero-right" | "header";
}

export function WalletConnectControl({
  walletAddress,
  walletName = null,
  connecting = false,
  onConnect,
  onDisconnect,
  connectLabel = "Connect Wallet",
  variant = "header",
}: WalletConnectControlProps) {
  const [open, setOpen] = useState(false);
  const [wallets, setWallets] = useState<InjectedWalletOption[]>([]);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const sync = () => {
      setWallets(listInjectedWallets());
    };
    const unsubscribe = subscribeDiscoveredWallets(sync);
    requestEip6963Providers();
    const timer = window.setTimeout(sync, 0);
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const activeRdns = getActiveWalletMeta().rdns;

  const refreshWallets = () => {
    requestEip6963Providers();
    setWallets(listInjectedWallets());
  };

  const handlePrimaryClick = () => {
    if (connecting) return;

    if (walletAddress) {
      refreshWallets();
      setOpen((prev) => !prev);
      return;
    }

    requestEip6963Providers();
    const discovered = listInjectedWallets();
    setWallets(discovered);

    const metaMask = discovered.find((w) => w.isMetaMask);
    if (metaMask) {
      // MetaMask-first immediate connect
      setOpen(false);
      void onConnect(metaMask.rdns);
      return;
    }

    if (discovered.length > 1) {
      setOpen((prev) => !prev);
      return;
    }

    setOpen(false);
    void onConnect(discovered[0]?.rdns);
  };

  const handleSelectWallet = (rdns: string) => {
    setOpen(false);
    void onConnect(rdns);
  };

  const handleDisconnect = () => {
    setOpen(false);
    onDisconnect();
  };

  const isHero = variant === "hero-right";
  const baseBtnClass = walletAddress
    ? "bg-[#B8F83B] text-[#111318] hover:bg-[#CCFF66]"
    : isHero
      ? "bg-[#FFFFFF] hover:bg-[#B8F83B] text-[#111318]"
      : "bg-[#FFFFFF] hover:bg-[#111318] hover:text-[#FFFFFF] text-[#111318]";

  const showDisconnectedCaret = !walletAddress && wallets.length > 1;

  return (
    <div ref={containerRef} className="relative inline-flex items-stretch">
      <button
        type="button"
        disabled={connecting}
        onClick={handlePrimaryClick}
        className={`inline-flex items-center gap-1.5 ${
          isHero ? "px-3.5" : "px-3"
        } py-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] border border-[#111318] transition-colors cursor-pointer disabled:opacity-65 ${baseBtnClass}`}
      >
        <Wallet className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
        <span>
          {connecting
            ? "Connecting…"
            : walletAddress
              ? truncateAddress(walletAddress)
              : connectLabel}
        </span>
        {walletAddress && !connecting && (
          <ChevronDown className="w-3 h-3 shrink-0" strokeWidth={2} />
        )}
      </button>

      {showDisconnectedCaret && (
        <button
          type="button"
          disabled={connecting}
          onClick={() => {
            refreshWallets();
            setOpen((prev) => !prev);
          }}
          aria-label="Choose wallet provider"
          aria-expanded={open}
          title="Choose injected wallet"
          className={`inline-flex items-center justify-center px-2 border-y border-r border-[#111318] transition-colors cursor-pointer disabled:opacity-65 ${
            isHero
              ? "bg-[#FFFFFF] hover:bg-[#B8F83B] text-[#111318]"
              : "bg-[#F2F3F5] hover:bg-[#B8F83B] text-[#111318]"
          }`}
        >
          <ChevronDown className="w-3.5 h-3.5" strokeWidth={2} />
        </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-label="Select EVM Wallet"
          className="absolute right-0 top-full mt-2 z-50 w-[272px] border-2 border-[#111318] bg-[#FFFFFF] text-[#111318] shadow-[4px_4px_0px_#111318]"
        >
          <div className="px-3 py-2 border-b border-[#111318] bg-[#111318] text-[#FFFFFF] flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#B8F83B]">
              {walletAddress ? "Connected · Ink 57073" : "Select EVM Wallet"}
            </span>
            <button
              type="button"
              onClick={refreshWallets}
              title="Rescan EIP-6963 wallets"
              className="text-[#FFFFFF]/80 hover:text-[#B8F83B] cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" strokeWidth={2} />
            </button>
          </div>

          {walletAddress && (
            <div className="px-3 py-2.5 border-b border-[#111318] bg-[#F2F3F5] font-mono text-[11px] space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#111318] truncate">
                  {walletName ?? "EVM Wallet"}
                </span>
                <span className="px-1.5 py-0.5 bg-[#B8F83B] border border-[#111318] text-[9px] font-semibold uppercase">
                  57073
                </span>
              </div>
              <div className="text-[10.5px] text-[#525866]">
                {truncateAddress(walletAddress)}
              </div>
            </div>
          )}

          <div className="p-2 space-y-1.5">
            <div className="px-1 font-mono text-[9.5px] uppercase tracking-[0.1em] text-[#525866] font-semibold">
              {walletAddress ? "Switch Wallet (EIP-6963)" : "Detected Wallets"}
            </div>

            {wallets.length > 0 ? (
              wallets.map((w) => {
                const isActive =
                  Boolean(walletAddress) &&
                  activeRdns !== null &&
                  activeRdns.toLowerCase() === w.rdns.toLowerCase();
                return (
                  <button
                    key={w.rdns}
                    type="button"
                    disabled={connecting}
                    onClick={() => handleSelectWallet(w.rdns)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 border border-[#111318] text-left font-mono text-[11px] transition-colors cursor-pointer disabled:opacity-50 ${
                      isActive
                        ? "bg-[#B8F83B]/35 font-semibold"
                        : "bg-[#F2F3F5] hover:bg-[#B8F83B]"
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {w.icon ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={w.icon}
                          alt=""
                          className="w-4 h-4 shrink-0 object-contain"
                        />
                      ) : (
                        <Wallet className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                      )}
                      <span className="truncate font-semibold text-[#111318]">
                        {w.name}
                      </span>
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      {w.isRecommended && (
                        <span className="px-1.5 py-0.5 bg-[#B8F83B] border border-[#111318] text-[8.5px] font-semibold uppercase text-[#111318]">
                          Recommended
                        </span>
                      )}
                      {isActive && (
                        <span className="px-1.5 py-0.5 bg-[#111318] text-[#B8F83B] text-[8.5px] font-semibold uppercase">
                          Active
                        </span>
                      )}
                    </span>
                  </button>
                );
              })
            ) : (
              <div className="px-2.5 py-2 border border-[#111318] bg-[#F2F3F5] font-mono text-[10.5px] text-[#525866]">
                No EIP-6963 EVM wallet detected. Install MetaMask or Rabby to
                connect on Ink Mainnet (57073).
              </div>
            )}
          </div>

          {walletAddress && (
            <div className="px-2 pb-2 pt-1 border-t border-[#D6D9E0]">
              <button
                type="button"
                onClick={handleDisconnect}
                className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 border border-[#111318] bg-[#FFFFFF] hover:bg-[#FCECEC] hover:text-[#D93838] font-mono text-[10.5px] font-semibold uppercase text-[#111318] cursor-pointer transition-colors"
              >
                <LogOut className="w-3 h-3" strokeWidth={1.75} />
                Disconnect Wallet
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
