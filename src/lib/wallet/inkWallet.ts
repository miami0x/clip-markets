"use client";

import {
  createPublicClient,
  createWalletClient,
  custom,
  defineChain,
  formatUnits,
  http,
  parseAbiItem,
  recoverTypedDataAddress,
  type TransactionReceipt,
} from "viem";
import {
  ERC20_ABI,
  OPTION_SLIP_ERC20_ABI,
  SLIPS_CONTRACTS,
  SLIPS_FACTORY_ABI,
  SLIPS_STAKING_ABI,
  SLIPS_VAULT_ABI,
} from "@/lib/contracts/abis";
import type { Eip712MintIntent, OnChainTranche } from "@/lib/protocol/types";

export const INK_CHAIN_ID_DEC = 57073;
export const INK_CHAIN_ID_HEX = "0xdef1";
export const INK_RPC_PUBLIC = "https://rpc-gel.inkonchain.com";
export const INK_EXPLORER_PUBLIC = "https://explorer.inkonchain.com";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as const;
export const SLIPS_WALLET_RDNS_STORAGE_KEY = "slips_wallet_rdns";
const WALLET_REQUEST_TIMEOUT_MS = 25_000;
export const SLIPS_VAULT_DEPLOY_BLOCK = BigInt(64774170);

const SLIPS_PURCHASED_EVENT = parseAbiItem(
  "event SlipsPurchased(bytes32 indexed trancheId, address indexed buyer, uint256 usdgIn, uint256 feeUsdg, uint256 slipsOut, uint256 reserveAdded, bool paidInEth)"
);

export const inkClientChain = defineChain({
  id: INK_CHAIN_ID_DEC,
  name: "Ink Mainnet",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: [INK_RPC_PUBLIC] },
  },
  blockExplorers: {
    default: { name: "Blockscout", url: INK_EXPLORER_PUBLIC },
  },
  contracts: {
    multicall3: {
      address: "0xcA11bde05977b3631167028862bE2a173976CA11",
    },
  },
});

export interface Eip1193Provider {
  request(args: {
    method: string;
    params?: unknown[] | Record<string, unknown>;
  }): Promise<unknown>;
  on?(event: string, listener: (...args: unknown[]) => void): void;
  removeListener?(event: string, listener: (...args: unknown[]) => void): void;
  isMetaMask?: boolean;
  isTronLink?: boolean;
  isRabby?: boolean;
  isCoinbaseWallet?: boolean;
  isBraveWallet?: boolean;
  isPhantom?: boolean;
  providers?: Eip1193Provider[];
}

export interface EIP6963ProviderInfo {
  uuid: string;
  name: string;
  icon: string;
  rdns: string;
}

export interface EIP6963ProviderDetail {
  info: EIP6963ProviderInfo;
  provider: Eip1193Provider;
}

export interface InjectedWalletOption {
  rdns: string;
  name: string;
  icon?: string;
  isMetaMask: boolean;
  isRecommended: boolean;
  provider: Eip1193Provider;
}

interface EIP6963AnnounceProviderEvent extends Event {
  detail: EIP6963ProviderDetail;
}

declare global {
  interface Window {
    ethereum?: Eip1193Provider;
  }
}

const readClient = createPublicClient({
  chain: inkClientChain,
  transport: http(INK_RPC_PUBLIC, {
    timeout: 10_000,
    retryCount: 1,
  }),
});

// Module-level EIP-6963 registry & selected provider state
const discoveredProviders = new Map<string, EIP6963ProviderDetail>();
const discoveryListeners = new Set<() => void>();
let discoveryInitialized = false;
let activeProvider: Eip1193Provider | null = null;
let activeWalletRdns: string | null = null;
let activeWalletName: string | null = null;

const LEGACY_METAMASK_RDNS = "legacy:io.metamask";
const LEGACY_INJECTED_RDNS = "legacy:injected";

const WALLET_PRIORITY_RDNS: Record<string, number> = {
  "io.metamask": 0,
  "io.metamask.flask": 1,
  "io.rabby": 2,
  "com.coinbase.wallet": 3,
  "me.rainbow": 4,
  "app.phantom": 5,
  "com.kraken.wallet": 6,
  "com.trustwallet.app": 7,
  "com.okex.wallet": 8,
};

function notifyDiscoveryListeners(): void {
  discoveryListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  });
}

function readSavedWalletRdns(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const val = window.localStorage.getItem(SLIPS_WALLET_RDNS_STORAGE_KEY);
    return val && val.trim().length > 0 ? val.trim() : null;
  } catch {
    return null;
  }
}

function writeSavedWalletRdns(rdns: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (rdns) {
      window.localStorage.setItem(SLIPS_WALLET_RDNS_STORAGE_KEY, rdns);
    } else {
      window.localStorage.removeItem(SLIPS_WALLET_RDNS_STORAGE_KEY);
    }
  } catch {
    // Storage unavailable
  }
}

export function isTronLinkProvider(
  provider: Eip1193Provider | null | undefined,
  info?: Pick<EIP6963ProviderInfo, "rdns" | "name">
): boolean {
  if (provider?.isTronLink === true) return true;
  if (info?.rdns && info.rdns.toLowerCase().includes("tronlink")) return true;
  if (info?.name && info.name.toLowerCase().includes("tronlink")) return true;
  return false;
}

function isEip6963MetaMask(detail: EIP6963ProviderDetail): boolean {
  if (isTronLinkProvider(detail.provider, detail.info)) return false;
  const rdns = detail.info.rdns.toLowerCase();
  const name = detail.info.name.trim().toLowerCase();
  return (
    rdns === "io.metamask" ||
    rdns === "io.metamask.flask" ||
    name === "metamask"
  );
}

function isPureLegacyMetaMask(provider: Eip1193Provider): boolean {
  return Boolean(
    provider.isMetaMask &&
      !provider.isTronLink &&
      !provider.isRabby &&
      !provider.isCoinbaseWallet &&
      !provider.isBraveWallet &&
      !provider.isPhantom
  );
}

function getWalletPriority(detail: EIP6963ProviderDetail): number {
  const rdns = detail.info.rdns.toLowerCase();
  if (rdns in WALLET_PRIORITY_RDNS) {
    return WALLET_PRIORITY_RDNS[rdns];
  }
  if (isEip6963MetaMask(detail)) return 1;
  return 20;
}

function findLegacyMetaMaskProvider(): Eip1193Provider | null {
  if (typeof window === "undefined" || !window.ethereum) return null;
  const providers = Array.isArray(window.ethereum.providers)
    ? window.ethereum.providers
    : [];
  const pureInArray = providers.find((p) => isPureLegacyMetaMask(p));
  if (pureInArray) return pureInArray;
  if (isPureLegacyMetaMask(window.ethereum)) return window.ethereum;
  return null;
}

export function initEip6963Discovery(): void {
  if (typeof window === "undefined" || discoveryInitialized) return;
  discoveryInitialized = true;

  const onAnnounce = (event: Event) => {
    const customEvent = event as EIP6963AnnounceProviderEvent;
    const detail = customEvent?.detail;
    if (
      !detail ||
      !detail.info ||
      typeof detail.info.rdns !== "string" ||
      !detail.info.rdns.trim() ||
      !detail.provider ||
      typeof detail.provider.request !== "function"
    ) {
      return;
    }

    const rdns = detail.info.rdns.trim();
    const existing = discoveredProviders.get(rdns);
    discoveredProviders.set(rdns, {
      info: { ...detail.info, rdns },
      provider: detail.provider,
    });
    if (!existing || existing.provider !== detail.provider) {
      notifyDiscoveryListeners();
    }
  };

  window.addEventListener("eip6963:announceProvider", onAnnounce);
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}

// Kick off EIP-6963 discovery immediately on browser load
if (typeof window !== "undefined") {
  initEip6963Discovery();
}

export function requestEip6963Providers(): void {
  if (typeof window === "undefined") return;
  initEip6963Discovery();
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}

export function subscribeDiscoveredWallets(listener: () => void): () => void {
  initEip6963Discovery();
  discoveryListeners.add(listener);
  return () => {
    discoveryListeners.delete(listener);
  };
}

export function listInjectedWallets(): InjectedWalletOption[] {
  if (typeof window === "undefined") return [];
  initEip6963Discovery();

  const eip6963Evm = Array.from(discoveredProviders.values())
    .filter((detail) => !isTronLinkProvider(detail.provider, detail.info))
    .sort((a, b) => {
      const pa = getWalletPriority(a);
      const pb = getWalletPriority(b);
      if (pa !== pb) return pa - pb;
      return a.info.name.localeCompare(b.info.name);
    });

  if (eip6963Evm.length > 0) {
    return eip6963Evm.map((detail) => {
      const mm = isEip6963MetaMask(detail);
      return {
        rdns: detail.info.rdns,
        name: detail.info.name,
        icon: detail.info.icon,
        isMetaMask: mm,
        isRecommended: mm,
        provider: detail.provider,
      };
    });
  }

  // Fallback when no EIP-6963 wallets announced yet
  const legacyList: InjectedWalletOption[] = [];
  const legacyMm = findLegacyMetaMaskProvider();
  if (legacyMm) {
    legacyList.push({
      rdns: LEGACY_METAMASK_RDNS,
      name: "MetaMask",
      isMetaMask: true,
      isRecommended: true,
      provider: legacyMm,
    });
  } else if (window.ethereum && !isTronLinkProvider(window.ethereum)) {
    legacyList.push({
      rdns: LEGACY_INJECTED_RDNS,
      name: window.ethereum.isRabby
        ? "Rabby Wallet"
        : window.ethereum.isCoinbaseWallet
          ? "Coinbase Wallet"
          : "Browser Wallet",
      isMetaMask: false,
      isRecommended: false,
      provider: window.ethereum,
    });
  }

  return legacyList;
}

function findDiscoveredByRdns(rdns: string): EIP6963ProviderDetail | null {
  const exact = discoveredProviders.get(rdns);
  if (exact) return exact;
  const target = rdns.toLowerCase();
  for (const [key, detail] of discoveredProviders.entries()) {
    if (key.toLowerCase() === target) return detail;
  }
  return null;
}

export interface ResolvedWalletProvider {
  provider: Eip1193Provider;
  rdns: string | null;
  name: string;
  isMetaMask: boolean;
}

export function getPreferredProvider(
  preferredRdns?: string
): ResolvedWalletProvider | null {
  if (typeof window === "undefined") return null;
  initEip6963Discovery();

  const resolveByRdns = (
    rdns: string,
    allowTronLink: boolean
  ): ResolvedWalletProvider | null => {
    const found = findDiscoveredByRdns(rdns);
    if (
      found &&
      (allowTronLink || !isTronLinkProvider(found.provider, found.info))
    ) {
      return {
        provider: found.provider,
        rdns: found.info.rdns,
        name: found.info.name,
        isMetaMask: isEip6963MetaMask(found),
      };
    }
    if (rdns === LEGACY_METAMASK_RDNS) {
      const legacyMm = findLegacyMetaMaskProvider();
      if (legacyMm) {
        return {
          provider: legacyMm,
          rdns: LEGACY_METAMASK_RDNS,
          name: "MetaMask",
          isMetaMask: true,
        };
      }
    }
    if (
      rdns === LEGACY_INJECTED_RDNS &&
      window.ethereum &&
      !isTronLinkProvider(window.ethereum)
    ) {
      return {
        provider: window.ethereum,
        rdns: LEGACY_INJECTED_RDNS,
        name: "Browser Wallet",
        isMetaMask: false,
      };
    }
    return null;
  };

  // 1. Explicitly passed preferredRdns (or saved slips_wallet_rdns if still installed)
  if (preferredRdns) {
    const explicit = resolveByRdns(preferredRdns, false);
    if (explicit) return explicit;
  } else {
    const savedRdns = readSavedWalletRdns();
    if (savedRdns) {
      const saved = resolveByRdns(savedRdns, false);
      if (saved) return saved;
    }
  }

  // 2. EIP-6963 MetaMask (io.metamask / io.metamask.flask / name "MetaMask" without isTronLink)
  const eip6963NonTron = Array.from(discoveredProviders.values()).filter(
    (d) => !isTronLinkProvider(d.provider, d.info)
  );
  const metaMaskDetail =
    eip6963NonTron.find((d) => d.info.rdns.toLowerCase() === "io.metamask") ??
    eip6963NonTron.find(
      (d) => d.info.rdns.toLowerCase() === "io.metamask.flask"
    ) ??
    eip6963NonTron.find((d) => isEip6963MetaMask(d));

  if (metaMaskDetail) {
    return {
      provider: metaMaskDetail.provider,
      rdns: metaMaskDetail.info.rdns,
      name: metaMaskDetail.info.name,
      isMetaMask: true,
    };
  }

  // 3. Legacy window.ethereum.providers pure MetaMask entry
  const legacyMm = findLegacyMetaMaskProvider();
  if (legacyMm) {
    return {
      provider: legacyMm,
      rdns: LEGACY_METAMASK_RDNS,
      name: "MetaMask",
      isMetaMask: true,
    };
  }

  // 4. Other reputable EIP-6963 EVM wallets (Rabby, Coinbase, Rainbow, Phantom, Kraken, etc.)
  if (eip6963NonTron.length > 0) {
    eip6963NonTron.sort((a, b) => getWalletPriority(a) - getWalletPriority(b));
    const best = eip6963NonTron[0];
    return {
      provider: best.provider,
      rdns: best.info.rdns,
      name: best.info.name,
      isMetaMask: false,
    };
  }

  // 5. Raw window.ethereum ONLY as final fallback if !window.ethereum.isTronLink
  if (window.ethereum && !isTronLinkProvider(window.ethereum)) {
    return {
      provider: window.ethereum,
      rdns: LEGACY_INJECTED_RDNS,
      name: window.ethereum.isRabby
        ? "Rabby Wallet"
        : window.ethereum.isCoinbaseWallet
          ? "Coinbase Wallet"
          : "Browser Wallet",
      isMetaMask: false,
    };
  }

  if (window.ethereum) {
    return {
      provider: window.ethereum,
      rdns: null,
      name: "Injected Wallet",
      isMetaMask: false,
    };
  }

  return null;
}

export function getEthereumProvider(
  preferredRdns?: string
): Eip1193Provider | null {
  if (typeof window === "undefined") return null;
  if (!preferredRdns && activeProvider) {
    return activeProvider;
  }
  return getPreferredProvider(preferredRdns)?.provider ?? null;
}

export function getActiveWalletMeta(): {
  rdns: string | null;
  name: string | null;
  provider: Eip1193Provider | null;
} {
  return {
    rdns: activeWalletRdns,
    name: activeWalletName,
    provider: activeProvider,
  };
}

export function disconnectInkWallet(): void {
  activeProvider = null;
  activeWalletRdns = null;
  activeWalletName = null;
  writeSavedWalletRdns(null);
  notifyDiscoveryListeners();
}

function extractErrorCode(err: unknown): number | undefined {
  if (!err || typeof err !== "object") return undefined;
  const obj = err as {
    code?: unknown;
    cause?: { code?: unknown };
    data?: { code?: unknown };
  };
  if (typeof obj.code === "number") return obj.code;
  if (typeof obj.cause?.code === "number") return obj.cause.code;
  if (typeof obj.data?.code === "number") return obj.data.code;
  return undefined;
}

async function requestWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs = WALLET_REQUEST_TIMEOUT_MS,
  timeoutMessage = "Wallet popup closed or timed out — open your wallet extension or click Connect again."
): Promise<T> {
  let timerId: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timerId = setTimeout(() => {
      reject(new Error(timeoutMessage));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  }
}

export function truncateAddress(address: string): string {
  if (address.length < 12) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function formatWalletError(err: unknown): string {
  const code = extractErrorCode(err);
  if (code === -32002) {
    return "Wallet popup already open — open MetaMask extension to approve, or click Connect again.";
  }
  if (code === 4001) {
    return "Request cancelled in wallet.";
  }
  if (err && typeof err === "object") {
    const anyErr = err as {
      shortMessage?: string;
      message?: string;
      details?: string;
    };
    const msg = anyErr.shortMessage || anyErr.details || anyErr.message;
    if (msg) {
      const lower = msg.toLowerCase();
      if (lower.includes("-32002") || lower.includes("already pending")) {
        return "Wallet popup already open — open MetaMask extension to approve, or click Connect again.";
      }
      if (lower.includes("user rejected") || lower.includes("user denied")) {
        return "Transaction cancelled in wallet.";
      }
      if (lower.includes("tranchevaultdisabled")) {
        return "Early vault cash-out is disabled on custom Mode B tranches — wait for expiry settlement to exercise or reclaim collateral.";
      }
      if (lower.includes("tranchenotsettled")) {
        return "Tranche has not been settled yet — wait for the keeper to settle after expiry.";
      }
      if (lower.includes("nothingtoexercise")) {
        return "Nothing to exercise — final settlement payout is $0.00 (OTM).";
      }
      if (lower.includes("nothingtoreclaim")) {
        return "No locked writer collateral remaining to reclaim on this tranche.";
      }
      if (lower.includes("cashoutcooldownactive")) {
        return "Early cash-out cooldown is still active for your wallet.";
      }
      if (lower.includes("exceedsvaultsoldslips")) {
        return "Cash-out amount exceeds vault-sold slip inventory (writer-minted slips settle at expiry).";
      }
      return msg.length > 180 ? `${msg.slice(0, 177)}...` : msg;
    }
  }
  return "On-chain transaction failed on Ink Mainnet (57073).";
}

export async function switchOrAddInkChain(
  provider: Eip1193Provider
): Promise<void> {
  try {
    await requestWithTimeout(
      provider.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: INK_CHAIN_ID_HEX }],
      }),
      WALLET_REQUEST_TIMEOUT_MS,
      "Network switch timed out — open your wallet extension to approve Ink Mainnet (57073)."
    );
  } catch (err: unknown) {
    const code = extractErrorCode(err);
    if (code === 4902) {
      await requestWithTimeout(
        provider.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: INK_CHAIN_ID_HEX,
              chainName: "Ink Mainnet",
              nativeCurrency: {
                name: "Ether",
                symbol: "ETH",
                decimals: 18,
              },
              rpcUrls: [INK_RPC_PUBLIC],
              blockExplorerUrls: [INK_EXPLORER_PUBLIC],
            },
          ],
        }),
        WALLET_REQUEST_TIMEOUT_MS,
        "Add network request timed out — open your wallet extension to approve Ink Mainnet (57073)."
      );
    } else if (code === -32002) {
      throw new Error(
        "Wallet popup already open — open MetaMask extension to approve, or click Connect again."
      );
    } else {
      throw err;
    }
  }
}

export async function restoreConnectedWallet(): Promise<{
  address: `0x${string}`;
  rdns: string | null;
  walletName: string;
} | null> {
  if (typeof window === "undefined") return null;
  initEip6963Discovery();

  const savedRdns = readSavedWalletRdns();
  if (!savedRdns && !activeProvider) return null;

  const resolved = savedRdns
    ? getPreferredProvider(savedRdns)
    : activeProvider
      ? {
          provider: activeProvider,
          rdns: activeWalletRdns,
          name: activeWalletName ?? "Wallet",
          isMetaMask: activeWalletRdns === "io.metamask",
        }
      : null;

  if (!resolved) return null;

  try {
    const accounts = (await requestWithTimeout(
      resolved.provider.request({ method: "eth_accounts" }),
      5_000
    )) as string[];
    if (Array.isArray(accounts) && accounts[0]) {
      activeProvider = resolved.provider;
      activeWalletRdns = resolved.rdns;
      activeWalletName = resolved.name;
      return {
        address: accounts[0] as `0x${string}`,
        rdns: resolved.rdns,
        walletName: resolved.name,
      };
    }
  } catch {
    // Silent restore failed
  }
  return null;
}

export async function connectInkWallet(preferredRdns?: string): Promise<{
  address: `0x${string}`;
  chainId: number;
  rdns: string | null;
  walletName: string;
}> {
  requestEip6963Providers();

  // If switching explicitly, clear previous active binding first
  if (preferredRdns && preferredRdns !== activeWalletRdns) {
    activeProvider = null;
    activeWalletRdns = null;
    activeWalletName = null;
  }

  const resolved = getPreferredProvider(preferredRdns);
  if (!resolved) {
    throw new Error(
      "No EVM wallet detected. Install MetaMask, Rabby, or Coinbase Wallet to connect on Ink Mainnet (57073)."
    );
  }

  const { provider, rdns, name } = resolved;

  let accounts: string[];
  try {
    accounts = (await requestWithTimeout(
      provider.request({ method: "eth_requestAccounts" }),
      WALLET_REQUEST_TIMEOUT_MS,
      "Wallet popup closed or timed out — click Connect again to reopen."
    )) as string[];
  } catch (err: unknown) {
    const code = extractErrorCode(err);
    const msg =
      err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
    if (
      code === -32002 ||
      msg.includes("-32002") ||
      msg.includes("already pending")
    ) {
      throw new Error(
        "Wallet popup already open — open MetaMask extension to approve, or click Connect again."
      );
    }
    if (
      code === 4001 ||
      msg.includes("user rejected") ||
      msg.includes("user denied")
    ) {
      throw new Error("Connection cancelled in wallet.");
    }
    throw err;
  }

  if (!accounts || accounts.length === 0) {
    throw new Error("Wallet returned no authorized accounts.");
  }

  // Persist exact selected provider so all follow-up RPC & tx calls stay pinned to it
  activeProvider = provider;
  activeWalletRdns = rdns;
  activeWalletName = name;
  if (rdns) {
    writeSavedWalletRdns(rdns);
  }
  notifyDiscoveryListeners();

  await switchOrAddInkChain(provider);

  const chainHex = (await requestWithTimeout(
    provider.request({ method: "eth_chainId" }),
    10_000
  )) as string;
  const chainId = Number.parseInt(chainHex, 16);

  return {
    address: accounts[0] as `0x${string}`,
    chainId,
    rdns,
    walletName: name,
  };
}

async function getReadyWalletClient() {
  const provider = getEthereumProvider();
  if (!provider) {
    throw new Error(
      "No EVM wallet detected. Connect MetaMask, Rabby, or Coinbase Wallet."
    );
  }
  await switchOrAddInkChain(provider);

  const accounts = (await requestWithTimeout(
    provider.request({ method: "eth_accounts" }),
    10_000
  )) as string[];
  const account = (
    accounts?.[0]
      ? accounts[0]
      : ((await requestWithTimeout(
          provider.request({ method: "eth_requestAccounts" }),
          WALLET_REQUEST_TIMEOUT_MS,
          "Wallet popup closed or timed out — click Connect again."
        )) as string[])[0]
  ) as `0x${string}` | undefined;

  if (!account) {
    throw new Error("No wallet account authorized.");
  }

  const walletClient = createWalletClient({
    account,
    chain: inkClientChain,
    transport: custom(provider),
  });

  return { walletClient, account, provider };
}

export interface UserProtocolState {
  ethBalanceWei: bigint;
  ethBalanceFormatted: number;
  usdt0BalanceRaw: bigint;
  usdt0BalanceFormatted: number;
  usdt0VaultAllowanceRaw: bigint;
  lpSharesRaw: bigint;
  totalLpSharesRaw: bigint;
  vaultBackingUsdt0Raw: bigint;
  availableLiquidityRaw: bigint;
  vaultOwner: `0x${string}` | null;
  vaultPaused: boolean;
  vaultMaxSingleBuyUsdt0Raw: bigint;
  vaultMaxTrancheUtilizationBps: number;
  claimableCreatorFeesRaw: bigint;
  claimableCreatorFeesUsd: number;
  stakingTokenAddress: `0x${string}` | null;
  stakingTokenBalanceRaw: bigint;
  stakingTokenBalanceFormatted: number;
  stakingTokenAllowanceRaw: bigint;
  stakedBalanceRaw: bigint;
  stakedBalanceFormatted: number;
  earnedUsdt0Raw: bigint;
  earnedUsdt0Formatted: number;
  feeDiscountPct: number;
  slipBalances: Record<string, { raw: bigint; formatted: number }>;
}

export async function fetchUserProtocolState(
  userAddress: `0x${string}`,
  tranches: Pick<OnChainTranche, "trancheId" | "slipToken">[] = []
): Promise<UserProtocolState> {
  const [ethBalanceWei, baseCalls, slipCalls] = await Promise.all([
    readClient.getBalance({ address: userAddress }),
    readClient.multicall({
      allowFailure: true,
      contracts: [
        {
          address: SLIPS_CONTRACTS.usdt0,
          abi: ERC20_ABI,
          functionName: "balanceOf",
          args: [userAddress],
        },
        {
          address: SLIPS_CONTRACTS.usdt0,
          abi: ERC20_ABI,
          functionName: "allowance",
          args: [userAddress, SLIPS_CONTRACTS.slipsVault],
        },
        {
          address: SLIPS_CONTRACTS.slipsVault,
          abi: SLIPS_VAULT_ABI,
          functionName: "lpShares",
          args: [userAddress],
        },
        {
          address: SLIPS_CONTRACTS.slipsVault,
          abi: SLIPS_VAULT_ABI,
          functionName: "claimableCreatorFees",
          args: [userAddress],
        },
        {
          address: SLIPS_CONTRACTS.slipsStaking,
          abi: SLIPS_STAKING_ABI,
          functionName: "stakingToken",
        },
        {
          address: SLIPS_CONTRACTS.slipsStaking,
          abi: SLIPS_STAKING_ABI,
          functionName: "stakedBalance",
          args: [userAddress],
        },
        {
          address: SLIPS_CONTRACTS.slipsStaking,
          abi: SLIPS_STAKING_ABI,
          functionName: "earned",
          args: [userAddress],
        },
        {
          address: SLIPS_CONTRACTS.slipsStaking,
          abi: SLIPS_STAKING_ABI,
          functionName: "getFeeDiscountPct",
          args: [userAddress],
        },
        {
          address: SLIPS_CONTRACTS.slipsVault,
          abi: SLIPS_VAULT_ABI,
          functionName: "totalLpShares",
        },
        {
          address: SLIPS_CONTRACTS.slipsVault,
          abi: SLIPS_VAULT_ABI,
          functionName: "vaultBackingUsdg",
        },
        {
          address: SLIPS_CONTRACTS.slipsVault,
          abi: SLIPS_VAULT_ABI,
          functionName: "availableLiquidity",
        },
        {
          address: SLIPS_CONTRACTS.slipsVault,
          abi: SLIPS_VAULT_ABI,
          functionName: "owner",
        },
        {
          address: SLIPS_CONTRACTS.slipsVault,
          abi: SLIPS_VAULT_ABI,
          functionName: "paused",
        },
        {
          address: SLIPS_CONTRACTS.slipsVault,
          abi: SLIPS_VAULT_ABI,
          functionName: "maxSingleBuyUsdg",
        },
        {
          address: SLIPS_CONTRACTS.slipsVault,
          abi: SLIPS_VAULT_ABI,
          functionName: "maxTrancheUtilizationBps",
        },
      ],
    }),
    tranches.length > 0
      ? readClient.multicall({
          allowFailure: true,
          contracts: tranches.map((t) => ({
            address: t.slipToken,
            abi: OPTION_SLIP_ERC20_ABI,
            functionName: "balanceOf" as const,
            args: [userAddress] as const,
          })),
        })
      : Promise.resolve([]),
  ]);

  const getBig = (idx: number): bigint =>
    baseCalls[idx]?.status === "success"
      ? (baseCalls[idx].result as bigint)
      : BigInt(0);

  const rawStakingToken =
    baseCalls[4]?.status === "success"
      ? (baseCalls[4].result as `0x${string}`)
      : ZERO_ADDRESS;
  const stakingTokenAddress =
    rawStakingToken.toLowerCase() === ZERO_ADDRESS ? null : rawStakingToken;

  let stakingTokenBalanceRaw = BigInt(0);
  let stakingTokenAllowanceRaw = BigInt(0);

  if (stakingTokenAddress) {
    const tokenCalls = await readClient.multicall({
      allowFailure: true,
      contracts: [
        {
          address: stakingTokenAddress,
          abi: ERC20_ABI,
          functionName: "balanceOf",
          args: [userAddress],
        },
        {
          address: stakingTokenAddress,
          abi: ERC20_ABI,
          functionName: "allowance",
          args: [userAddress, SLIPS_CONTRACTS.slipsStaking],
        },
      ],
    });
    if (tokenCalls[0]?.status === "success") {
      stakingTokenBalanceRaw = tokenCalls[0].result as bigint;
    }
    if (tokenCalls[1]?.status === "success") {
      stakingTokenAllowanceRaw = tokenCalls[1].result as bigint;
    }
  }

  const slipBalances: Record<string, { raw: bigint; formatted: number }> = {};
  for (let i = 0; i < tranches.length; i++) {
    const res = slipCalls[i];
    const raw =
      res && res.status === "success" ? (res.result as bigint) : BigInt(0);
    slipBalances[tranches[i].trancheId.toLowerCase()] = {
      raw,
      formatted: Number(formatUnits(raw, 18)),
    };
  }

  const usdt0BalanceRaw = getBig(0);
  const claimableCreatorFeesRaw = getBig(3);
  const stakedBalanceRaw = getBig(5);
  const earnedUsdt0Raw = getBig(6);
  const feeDiscountPct =
    baseCalls[7]?.status === "success" ? Number(baseCalls[7].result) : 0;

  const rawVaultOwner =
    baseCalls[11]?.status === "success"
      ? (baseCalls[11].result as `0x${string}`)
      : ZERO_ADDRESS;
  const vaultOwner =
    rawVaultOwner.toLowerCase() === ZERO_ADDRESS ? null : rawVaultOwner;
  const vaultPaused =
    baseCalls[12]?.status === "success" ? Boolean(baseCalls[12].result) : false;
  const vaultMaxSingleBuyUsdt0Raw = getBig(13);
  const vaultMaxTrancheUtilizationBps =
    baseCalls[14]?.status === "success" ? Number(baseCalls[14].result) : 0;

  return {
    ethBalanceWei,
    ethBalanceFormatted: Number(formatUnits(ethBalanceWei, 18)),
    usdt0BalanceRaw,
    usdt0BalanceFormatted: Number(formatUnits(usdt0BalanceRaw, 6)),
    usdt0VaultAllowanceRaw: getBig(1),
    lpSharesRaw: getBig(2),
    totalLpSharesRaw: getBig(8),
    vaultBackingUsdt0Raw: getBig(9),
    availableLiquidityRaw: getBig(10),
    vaultOwner,
    vaultPaused,
    vaultMaxSingleBuyUsdt0Raw,
    vaultMaxTrancheUtilizationBps,
    claimableCreatorFeesRaw,
    claimableCreatorFeesUsd: Number(formatUnits(claimableCreatorFeesRaw, 6)),
    stakingTokenAddress,
    stakingTokenBalanceRaw,
    stakingTokenBalanceFormatted: Number(
      formatUnits(stakingTokenBalanceRaw, 18)
    ),
    stakingTokenAllowanceRaw,
    stakedBalanceRaw,
    stakedBalanceFormatted: Number(formatUnits(stakedBalanceRaw, 18)),
    earnedUsdt0Raw,
    earnedUsdt0Formatted: Number(formatUnits(earnedUsdt0Raw, 6)),
    feeDiscountPct,
    slipBalances,
  };
}

export interface UserOpenPosition {
  tranche: OnChainTranche;
  slipBalanceRaw: bigint;
  slipBalanceFormatted: number;
  hasBuyCostBasis: boolean;
  entrySourceLabel: "Vault Buy" | "Mint / Transfer";
  avgEntryPriceUsd: number | null;
  costBasisUsdt0: number | null;
  liveMarkPriceUsd: number;
  liveGrossValueUsdt0: number;
  liveNetCashOutUsdt0: number;
  unrealizedPnlUsdt0: number | null;
  unrealizedPnlPct: number | null;
  spotUsd: number;
  isItm: boolean;
  buyLogCount: number;
}

interface SlipsPurchasedLogSummary {
  totalUsdgInRaw: bigint;
  totalSlipsOutRaw: bigint;
  count: number;
}

async function fetchSlipsPurchasedLogsForBuyer(
  buyer: `0x${string}`,
  fromBlock: bigint = SLIPS_VAULT_DEPLOY_BLOCK
): Promise<Map<string, SlipsPurchasedLogSummary>> {
  const byTranche = new Map<string, SlipsPurchasedLogSummary>();

  let latestBlock: bigint;
  try {
    latestBlock = await readClient.getBlockNumber();
  } catch {
    return byTranche;
  }

  if (latestBlock < fromBlock) {
    return byTranche;
  }

  const accumulate = (
    logs: ReadonlyArray<{
      args: {
        trancheId?: `0x${string}`;
        usdgIn?: bigint;
        slipsOut?: bigint;
      };
    }>
  ) => {
    for (const log of logs) {
      const tid = log.args.trancheId?.toLowerCase();
      const usdgIn = log.args.usdgIn ?? BigInt(0);
      const slipsOut = log.args.slipsOut ?? BigInt(0);
      if (!tid || slipsOut === BigInt(0)) continue;
      const existing = byTranche.get(tid) ?? {
        totalUsdgInRaw: BigInt(0),
        totalSlipsOutRaw: BigInt(0),
        count: 0,
      };
      existing.totalUsdgInRaw += usdgIn;
      existing.totalSlipsOutRaw += slipsOut;
      existing.count += 1;
      byTranche.set(tid, existing);
    }
  };

  const span = latestBlock - fromBlock;
  if (span <= BigInt(250_000)) {
    try {
      const logs = await readClient.getLogs({
        address: SLIPS_CONTRACTS.slipsVault,
        event: SLIPS_PURCHASED_EVENT,
        args: { buyer },
        fromBlock,
        toBlock: latestBlock,
      });
      accumulate(logs);
      return byTranche;
    } catch {
      // Fall through to chunked query if RPC enforces a stricter block span
    }
  }

  let chunkSize = BigInt(50_000);
  let cursor = fromBlock;
  while (cursor <= latestBlock) {
    const end =
      cursor + chunkSize - BigInt(1) > latestBlock
        ? latestBlock
        : cursor + chunkSize - BigInt(1);
    try {
      const logs = await readClient.getLogs({
        address: SLIPS_CONTRACTS.slipsVault,
        event: SLIPS_PURCHASED_EVENT,
        args: { buyer },
        fromBlock: cursor,
        toBlock: end,
      });
      accumulate(logs);
      cursor = end + BigInt(1);
    } catch {
      if (chunkSize > BigInt(10_000)) {
        chunkSize = chunkSize / BigInt(2);
      } else {
        // Skip failing chunk gracefully rather than breaking the positions UI
        cursor = end + BigInt(1);
      }
    }
  }

  return byTranche;
}

export async function fetchUserOpenPositions(
  userAddress: `0x${string}`,
  tranches: OnChainTranche[],
  opts: {
    cashOutSpreadBps?: number;
    spotBySymbol?: Record<string, number>;
  } = {}
): Promise<UserOpenPosition[]> {
  if (tranches.length === 0) return [];

  const balanceCalls = await readClient.multicall({
    allowFailure: true,
    contracts: tranches.map((t) => ({
      address: t.slipToken,
      abi: OPTION_SLIP_ERC20_ABI,
      functionName: "balanceOf" as const,
      args: [userAddress] as const,
    })),
  });

  const held: Array<{ tranche: OnChainTranche; raw: bigint }> = [];
  for (let i = 0; i < tranches.length; i++) {
    const res = balanceCalls[i];
    const raw =
      res && res.status === "success" ? (res.result as bigint) : BigInt(0);
    if (raw > BigInt(0)) {
      held.push({ tranche: tranches[i], raw });
    }
  }

  if (held.length === 0) return [];

  const buyLogsByTranche = await fetchSlipsPurchasedLogsForBuyer(userAddress);
  const spreadBps = opts.cashOutSpreadBps ?? 400;
  const spreadFactor = Math.max(0, 1 - spreadBps / 10_000);

  const positions: UserOpenPosition[] = held.map(({ tranche, raw }) => {
    const slipBalanceFormatted = Number(formatUnits(raw, 18));
    const liveMarkPriceUsd = tranche.markPricePerSlipUsd;
    const spotUsd =
      opts.spotBySymbol?.[tranche.underlyingSymbol] ??
      tranche.spotUsd ??
      tranche.onChainSpotUsd;
    const isItm =
      tranche.side === "call"
        ? spotUsd > tranche.strikeUsd
        : spotUsd < tranche.strikeUsd;

    const liveGrossValueUsdt0 = slipBalanceFormatted * liveMarkPriceUsd;
    const liveNetCashOutUsdt0 = tranche.settled
      ? slipBalanceFormatted * (tranche.payoutPerShareUsd / 1_000)
      : liveGrossValueUsdt0 * spreadFactor;

    const logSummary = buyLogsByTranche.get(tranche.trancheId.toLowerCase());
    let avgEntryPriceUsd: number | null = null;
    let costBasisUsdt0: number | null = null;
    let unrealizedPnlUsdt0: number | null = null;
    let unrealizedPnlPct: number | null = null;
    let hasBuyCostBasis = false;

    if (logSummary && logSummary.totalSlipsOutRaw > BigInt(0)) {
      const totalSpentUsdt0 = Number(formatUnits(logSummary.totalUsdgInRaw, 6));
      const totalSlipsOut = Number(
        formatUnits(logSummary.totalSlipsOutRaw, 18)
      );
      if (totalSlipsOut > 0 && Number.isFinite(totalSpentUsdt0)) {
        avgEntryPriceUsd = totalSpentUsdt0 / totalSlipsOut;
        costBasisUsdt0 = avgEntryPriceUsd * slipBalanceFormatted;
        unrealizedPnlUsdt0 = liveNetCashOutUsdt0 - costBasisUsdt0;
        unrealizedPnlPct =
          costBasisUsdt0 > 0 ? (unrealizedPnlUsdt0 / costBasisUsdt0) * 100 : 0;
        hasBuyCostBasis = true;
      }
    }

    return {
      tranche,
      slipBalanceRaw: raw,
      slipBalanceFormatted,
      hasBuyCostBasis,
      entrySourceLabel: hasBuyCostBasis ? "Vault Buy" : "Mint / Transfer",
      avgEntryPriceUsd,
      costBasisUsdt0,
      liveMarkPriceUsd,
      liveGrossValueUsdt0,
      liveNetCashOutUsdt0,
      unrealizedPnlUsdt0,
      unrealizedPnlPct,
      spotUsd,
      isItm,
      buyLogCount: logSummary?.count ?? 0,
    };
  });

  positions.sort((a, b) => b.liveNetCashOutUsdt0 - a.liveNetCashOutUsdt0);
  return positions;
}

export async function fetchMaxBuyableUsdt0(
  trancheId: `0x${string}`
): Promise<{ raw: bigint; formatted: number }> {
  const raw = await readClient.readContract({
    address: SLIPS_CONTRACTS.slipsVault,
    abi: SLIPS_VAULT_ABI,
    functionName: "maxBuyableUsdg",
    args: [trancheId],
  });
  return {
    raw,
    formatted: Number(formatUnits(raw, 6)),
  };
}

export async function fetchUserLastBuyTimestamp(
  trancheId: `0x${string}`,
  userAddress: `0x${string}`
): Promise<number> {
  const ts = await readClient.readContract({
    address: SLIPS_CONTRACTS.slipsVault,
    abi: SLIPS_VAULT_ABI,
    functionName: "lastBuyTimestamp",
    args: [trancheId, userAddress],
  });
  return Number(ts);
}

export interface TrancheWalletSnapshot {
  trancheId: `0x${string}`;
  vaultEnabled: boolean;
  settled: boolean;
  expiry: number;
  payoutPerShareE6: bigint;
  payoutPerShareUsd: number;
  maxPayoutPerShareE6: bigint;
  maxPayoutPerShareUsd: number;
  vaultSoldSlipsRaw: bigint;
  vaultSoldSlipsFormatted: number;
  settlementSpotE8: bigint;
  settlementSpotUsd: number;
  protocolFeeBps: number;
  writerCollateralSharesRaw: bigint;
  writerCollateralSharesFormatted: number;
  lockedWriterCollateralUsdt0Raw: bigint;
  lockedWriterCollateralUsdt0: number;
  reclaimableWriterCollateralUsdt0Raw: bigint;
  reclaimableWriterCollateralUsdt0: number;
}

const ONE_E18 = BigInt("1000000000000000000");

export async function fetchTrancheWalletSnapshot(
  trancheId: `0x${string}`,
  userAddress?: `0x${string}` | null
): Promise<TrancheWalletSnapshot> {
  const [tranche, protocolFeeBpsRaw, writerSharesRaw] = await Promise.all([
    readClient.readContract({
      address: SLIPS_CONTRACTS.slipsVault,
      abi: SLIPS_VAULT_ABI,
      functionName: "getTranche",
      args: [trancheId],
    }),
    readClient.readContract({
      address: SLIPS_CONTRACTS.slipsVault,
      abi: SLIPS_VAULT_ABI,
      functionName: "protocolFeeBps",
    }),
    userAddress
      ? readClient.readContract({
          address: SLIPS_CONTRACTS.slipsVault,
          abi: SLIPS_VAULT_ABI,
          functionName: "writerCollateralShares",
          args: [trancheId, userAddress],
        })
      : Promise.resolve(BigInt(0)),
  ]);

  const maxPayoutPerShareE6 = tranche.maxPayoutPerShareE6;
  const payoutPerShareE6 = tranche.payoutPerShareE6;
  const lockedWriterCollateralUsdt0Raw =
    (writerSharesRaw * maxPayoutPerShareE6) / ONE_E18;
  const residualPerShareE6 =
    maxPayoutPerShareE6 > payoutPerShareE6
      ? maxPayoutPerShareE6 - payoutPerShareE6
      : BigInt(0);
  const reclaimableWriterCollateralUsdt0Raw =
    (writerSharesRaw * residualPerShareE6) / ONE_E18;

  return {
    trancheId,
    vaultEnabled: Boolean(tranche.vaultEnabled),
    settled: Boolean(tranche.settled),
    expiry: Number(tranche.expiry),
    payoutPerShareE6,
    payoutPerShareUsd: Number(formatUnits(payoutPerShareE6, 6)),
    maxPayoutPerShareE6,
    maxPayoutPerShareUsd: Number(formatUnits(maxPayoutPerShareE6, 6)),
    vaultSoldSlipsRaw: tranche.vaultSoldSlips,
    vaultSoldSlipsFormatted: Number(formatUnits(tranche.vaultSoldSlips, 18)),
    settlementSpotE8: tranche.settlementSpotE8,
    settlementSpotUsd: Number(formatUnits(tranche.settlementSpotE8, 8)),
    protocolFeeBps: Number(protocolFeeBpsRaw),
    writerCollateralSharesRaw: writerSharesRaw,
    writerCollateralSharesFormatted: Number(formatUnits(writerSharesRaw, 18)),
    lockedWriterCollateralUsdt0Raw,
    lockedWriterCollateralUsdt0: Number(
      formatUnits(lockedWriterCollateralUsdt0Raw, 6)
    ),
    reclaimableWriterCollateralUsdt0Raw,
    reclaimableWriterCollateralUsdt0: Number(
      formatUnits(reclaimableWriterCollateralUsdt0Raw, 6)
    ),
  };
}

export async function quoteOnChainBuy(
  trancheId: `0x${string}`,
  usdt0Amount6: bigint,
  buyer: `0x${string}` = ZERO_ADDRESS
): Promise<{
  slipsOut: bigint;
  feeUsdt0: bigint;
  netUsdt0: bigint;
  reserveNeeded: bigint;
  discountPct: number;
}> {
  const [slipsOut, feeUsdt0, netUsdt0, reserveNeeded, discountPct] =
    await readClient.readContract({
      address: SLIPS_CONTRACTS.slipsVault,
      abi: SLIPS_VAULT_ABI,
      functionName: "quoteBuySlips",
      args: [trancheId, usdt0Amount6, buyer],
    });
  return {
    slipsOut,
    feeUsdt0,
    netUsdt0,
    reserveNeeded,
    discountPct: Number(discountPct),
  };
}

export async function quoteOnChainCashOut(
  trancheId: `0x${string}`,
  slipAmount18: bigint,
  seller: `0x${string}` = ZERO_ADDRESS
): Promise<{
  usdt0Out: bigint;
  spreadUsdt0: bigint;
  feeUsdt0: bigint;
  discountPct: number;
}> {
  const [usdt0Out, spreadUsdt0, feeUsdt0, discountPct] =
    await readClient.readContract({
      address: SLIPS_CONTRACTS.slipsVault,
      abi: SLIPS_VAULT_ABI,
      functionName: "quoteCashOut",
      args: [trancheId, slipAmount18, seller],
    });
  return {
    usdt0Out,
    spreadUsdt0,
    feeUsdt0,
    discountPct: Number(discountPct),
  };
}

export interface TxResult {
  txHash: `0x${string}`;
  receipt: TransactionReceipt;
  approvalTxHash?: `0x${string}`;
}

async function ensureErc20Allowance(
  token: `0x${string}`,
  spender: `0x${string}`,
  requiredAmount: bigint
): Promise<`0x${string}` | undefined> {
  const { walletClient, account } = await getReadyWalletClient();
  const currentAllowance = await readClient.readContract({
    address: token,
    abi: ERC20_ABI,
    functionName: "allowance",
    args: [account, spender],
  });

  if (currentAllowance >= requiredAmount) {
    return undefined;
  }

  const approvalTxHash = await walletClient.writeContract({
    address: token,
    abi: ERC20_ABI,
    functionName: "approve",
    args: [spender, requiredAmount],
    account,
  });

  await readClient.waitForTransactionReceipt({ hash: approvalTxHash });
  return approvalTxHash;
}

export async function approveAndBuySlips(
  trancheId: `0x${string}`,
  usdt0Amount6: bigint,
  minSlipsOut18: bigint
): Promise<TxResult> {
  const approvalTxHash = await ensureErc20Allowance(
    SLIPS_CONTRACTS.usdt0,
    SLIPS_CONTRACTS.slipsVault,
    usdt0Amount6
  );

  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsVault,
    abi: SLIPS_VAULT_ABI,
    functionName: "buySlips",
    args: [trancheId, usdt0Amount6, minSlipsOut18],
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
  return { txHash, receipt, approvalTxHash };
}

export async function approveAndMintSlips(
  trancheId: `0x${string}`,
  shareAmount18: bigint
): Promise<TxResult> {
  const [tranche, protocolFeeBps] = await Promise.all([
    readClient.readContract({
      address: SLIPS_CONTRACTS.slipsVault,
      abi: SLIPS_VAULT_ABI,
      functionName: "getTranche",
      args: [trancheId],
    }),
    readClient.readContract({
      address: SLIPS_CONTRACTS.slipsVault,
      abi: SLIPS_VAULT_ABI,
      functionName: "protocolFeeBps",
    }),
  ]);

  const maxPayoutE6 = tranche.maxPayoutPerShareE6;
  const oneE18 = BigInt("1000000000000000000");
  const collateral =
    (shareAmount18 * maxPayoutE6 + (oneE18 - BigInt(1))) / oneE18;
  const maxFee =
    (collateral * BigInt(protocolFeeBps) + BigInt(9_999)) / BigInt(10_000);
  const totalRequired = collateral + maxFee;

  const approvalTxHash = await ensureErc20Allowance(
    SLIPS_CONTRACTS.usdt0,
    SLIPS_CONTRACTS.slipsVault,
    totalRequired
  );

  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsVault,
    abi: SLIPS_VAULT_ABI,
    functionName: "mintSlips",
    args: [trancheId, shareAmount18],
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
  return { txHash, receipt, approvalTxHash };
}

export async function createOnChainTranche(params: {
  name: string;
  symbol: string;
  underlying: `0x${string}`;
  isCall: boolean;
  strikeE8: bigint;
  expiry: bigint;
  maxPayoutPerShareE6: bigint;
  initialMarkPriceE8: bigint;
  initialSpotE8: bigint;
}): Promise<TxResult> {
  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsFactory,
    abi: SLIPS_FACTORY_ABI,
    functionName: "createTranche",
    args: [
      params.name,
      params.symbol,
      params.underlying,
      params.isCall,
      params.strikeE8,
      params.expiry,
      params.maxPayoutPerShareE6,
      params.initialMarkPriceE8,
      params.initialSpotE8,
    ],
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
  return { txHash, receipt };
}

export async function cashOutSlips(
  trancheId: `0x${string}`,
  slipAmount18: bigint,
  minUsdt0Out6: bigint
): Promise<TxResult> {
  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsVault,
    abi: SLIPS_VAULT_ABI,
    functionName: "cashOutSlips",
    args: [trancheId, slipAmount18, minUsdt0Out6],
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
  return { txHash, receipt };
}

export async function exerciseSlips(
  trancheId: `0x${string}`,
  slipAmountWei: bigint
): Promise<TxResult> {
  if (slipAmountWei <= BigInt(0)) {
    throw new Error("Enter a positive slip amount to exercise.");
  }
  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsVault,
    abi: SLIPS_VAULT_ABI,
    functionName: "exercise",
    args: [trancheId, slipAmountWei],
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
  if (receipt.status === "reverted") {
    throw new Error("Exercise transaction reverted on Ink Mainnet (57073).");
  }
  return { txHash, receipt };
}

export async function reclaimWriterCollateral(
  trancheId: `0x${string}`
): Promise<TxResult> {
  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsVault,
    abi: SLIPS_VAULT_ABI,
    functionName: "reclaimWriterCollateral",
    args: [trancheId],
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
  if (receipt.status === "reverted") {
    throw new Error(
      "Reclaim writer collateral transaction reverted on Ink Mainnet (57073)."
    );
  }
  return { txHash, receipt };
}

export async function claimCreatorFees(): Promise<TxResult> {
  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsVault,
    abi: SLIPS_VAULT_ABI,
    functionName: "claimCreatorFees",
    args: [],
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
  return { txHash, receipt };
}

export async function approveAndDepositVaultLiquidity(
  usdt0Amount6: bigint
): Promise<TxResult> {
  const approvalTxHash = await ensureErc20Allowance(
    SLIPS_CONTRACTS.usdt0,
    SLIPS_CONTRACTS.slipsVault,
    usdt0Amount6
  );

  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsVault,
    abi: SLIPS_VAULT_ABI,
    functionName: "depositLiquidity",
    args: [usdt0Amount6],
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
  return { txHash, receipt, approvalTxHash };
}

export async function withdrawVaultLiquidity(
  shares: bigint
): Promise<TxResult> {
  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsVault,
    abi: SLIPS_VAULT_ABI,
    functionName: "withdrawLiquidity",
    args: [shares],
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
  return { txHash, receipt };
}

export async function pauseVault(): Promise<TxResult> {
  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsVault,
    abi: SLIPS_VAULT_ABI,
    functionName: "pause",
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
  return { txHash, receipt };
}

export async function unpauseVault(): Promise<TxResult> {
  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsVault,
    abi: SLIPS_VAULT_ABI,
    functionName: "unpause",
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
  return { txHash, receipt };
}

export async function setVaultMaxSingleBuyUsdt0(
  maxSingleBuyUsdt06: bigint
): Promise<TxResult> {
  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsVault,
    abi: SLIPS_VAULT_ABI,
    functionName: "setMaxSingleBuyUsdg",
    args: [maxSingleBuyUsdt06],
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
  return { txHash, receipt };
}

export async function setVaultMaxTrancheUtilizationBps(
  bps: number
): Promise<TxResult> {
  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsVault,
    abi: SLIPS_VAULT_ABI,
    functionName: "setMaxTrancheUtilizationBps",
    args: [bps],
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
  return { txHash, receipt };
}

export const DEFAULT_VAULT_MAX_SINGLE_BUY_USDT0 = BigInt(50_000_000); // $50 USDT0 (6 decimals)
export const DEFAULT_VAULT_MAX_TRANCHE_UTILIZATION_BPS = 3500; // 35%

export async function restoreVaultNormalLimits(): Promise<TxResult> {
  const [isPaused, currentMaxBuy, currentUtilBps] = await Promise.all([
    readClient.readContract({
      address: SLIPS_CONTRACTS.slipsVault,
      abi: SLIPS_VAULT_ABI,
      functionName: "paused",
    }),
    readClient.readContract({
      address: SLIPS_CONTRACTS.slipsVault,
      abi: SLIPS_VAULT_ABI,
      functionName: "maxSingleBuyUsdg",
    }),
    readClient.readContract({
      address: SLIPS_CONTRACTS.slipsVault,
      abi: SLIPS_VAULT_ABI,
      functionName: "maxTrancheUtilizationBps",
    }),
  ]);

  let lastResult: TxResult | null = null;

  if (currentMaxBuy !== DEFAULT_VAULT_MAX_SINGLE_BUY_USDT0) {
    lastResult = await setVaultMaxSingleBuyUsdt0(
      DEFAULT_VAULT_MAX_SINGLE_BUY_USDT0
    );
  }

  if (Number(currentUtilBps) !== DEFAULT_VAULT_MAX_TRANCHE_UTILIZATION_BPS) {
    lastResult = await setVaultMaxTrancheUtilizationBps(
      DEFAULT_VAULT_MAX_TRANCHE_UTILIZATION_BPS
    );
  }

  if (isPaused) {
    lastResult = await unpauseVault();
  }

  if (!lastResult) {
    throw new Error(
      "SlipsVault is already active with normal limits ($50 max buy · 35% cap)."
    );
  }

  return lastResult;
}

export async function stakeSlipsToken(amount18: bigint): Promise<TxResult> {
  const stakingToken = await readClient.readContract({
    address: SLIPS_CONTRACTS.slipsStaking,
    abi: SLIPS_STAKING_ABI,
    functionName: "stakingToken",
  });
  if (stakingToken.toLowerCase() === ZERO_ADDRESS) {
    throw new Error("Staking token is not bound yet on SlipsStaking.");
  }

  const approvalTxHash = await ensureErc20Allowance(
    stakingToken,
    SLIPS_CONTRACTS.slipsStaking,
    amount18
  );

  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsStaking,
    abi: SLIPS_STAKING_ABI,
    functionName: "stake",
    args: [amount18],
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
  return { txHash, receipt, approvalTxHash };
}

export async function unstakeSlipsToken(amount18: bigint): Promise<TxResult> {
  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsStaking,
    abi: SLIPS_STAKING_ABI,
    functionName: "unstake",
    args: [amount18],
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
  return { txHash, receipt };
}

export async function claimStakingYield(): Promise<TxResult> {
  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsStaking,
    abi: SLIPS_STAKING_ABI,
    functionName: "claimYield",
    args: [],
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
  return { txHash, receipt };
}

export async function watchSlipAsset(
  tokenAddress: `0x${string}`,
  symbol: string
): Promise<boolean> {
  const provider = getEthereumProvider();
  if (!provider) {
    throw new Error("No EIP-1193 wallet detected.");
  }
  await switchOrAddInkChain(provider);
  const safeSymbol = symbol.slice(0, 11);
  const result = await provider.request({
    method: "wallet_watchAsset",
    params: {
      type: "ERC20",
      options: {
        address: tokenAddress,
        symbol: safeSymbol,
        decimals: 18,
      },
    },
  });
  return Boolean(result);
}

export async function signAndVerifyMintIntent(
  account: `0x${string}`,
  intent: Eip712MintIntent
): Promise<{
  signature: `0x${string}`;
  recoveredSigner: `0x${string}`;
  verified: boolean;
}> {
  const provider = getEthereumProvider();
  if (!provider) {
    throw new Error("No EIP-1193 wallet provider found.");
  }

  await switchOrAddInkChain(provider);

  const signature = (await provider.request({
    method: "eth_signTypedData_v4",
    params: [account, JSON.stringify(intent)],
  })) as `0x${string}`;

  const recoveredSigner = await recoverTypedDataAddress({
    domain: intent.domain,
    types: {
      MintIntent: intent.types.MintIntent,
    },
    primaryType: "MintIntent",
    message: {
      underlying: intent.message.underlying,
      symbol: intent.message.symbol,
      isCall: intent.message.isCall,
      strikeE8: BigInt(intent.message.strikeE8),
      expiry: BigInt(intent.message.expiry),
      shareAmountWei: BigInt(intent.message.shareAmountWei),
      slipsMinted: BigInt(intent.message.slipsMinted),
      slipTicker: intent.message.slipTicker,
      quotedSlipPriceE8: BigInt(intent.message.quotedSlipPriceE8),
      ivBps: BigInt(intent.message.ivBps),
      nonce: BigInt(intent.message.nonce),
      deadline: BigInt(intent.message.deadline),
    },
    signature,
  });

  return {
    signature,
    recoveredSigner,
    verified: recoveredSigner.toLowerCase() === account.toLowerCase(),
  };
}
