"use client";

import { recoverTypedDataAddress } from "viem";
import type { Eip712MintIntent } from "@/lib/protocol/types";

export const ROBINHOOD_CHAIN_ID_DEC = 4663;
export const ROBINHOOD_CHAIN_ID_HEX = "0x1237";
export const ROBINHOOD_RPC_PUBLIC = "https://rpc.mainnet.chain.robinhood.com";
export const ROBINHOOD_EXPLORER_PUBLIC = "https://robinhoodchain.blockscout.com";

export interface Eip1193Provider {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
  on?(event: string, listener: (...args: unknown[]) => void): void;
  removeListener?(event: string, listener: (...args: unknown[]) => void): void;
}

declare global {
  interface Window {
    ethereum?: Eip1193Provider;
  }
}

export function getEthereumProvider(): Eip1193Provider | null {
  if (typeof window === "undefined") return null;
  return window.ethereum ?? null;
}

export function truncateAddress(address: string): string {
  if (address.length < 12) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export async function switchOrAddRobinhoodChain(
  provider: Eip1193Provider
): Promise<void> {
  try {
    await provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: ROBINHOOD_CHAIN_ID_HEX }],
    });
  } catch (err: unknown) {
    const code =
      typeof err === "object" && err !== null && "code" in err
        ? (err as { code?: number }).code
        : undefined;
    if (code === 4902) {
      await provider.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: ROBINHOOD_CHAIN_ID_HEX,
            chainName: "Robinhood Chain",
            nativeCurrency: {
              name: "Ether",
              symbol: "ETH",
              decimals: 18,
            },
            rpcUrls: [ROBINHOOD_RPC_PUBLIC],
            blockExplorerUrls: [ROBINHOOD_EXPLORER_PUBLIC],
          },
        ],
      });
    } else {
      throw err;
    }
  }
}

export async function connectRobinhoodWallet(): Promise<{
  address: `0x${string}`;
  chainId: number;
}> {
  const provider = getEthereumProvider();
  if (!provider) {
    throw new Error(
      "No EIP-1193 wallet detected. Install MetaMask, Rabby, or Coinbase Wallet to connect on Chain 4663."
    );
  }

  const accounts = (await provider.request({
    method: "eth_requestAccounts",
  })) as string[];

  if (!accounts || accounts.length === 0) {
    throw new Error("Wallet returned no authorized accounts.");
  }

  await switchOrAddRobinhoodChain(provider);

  const chainHex = (await provider.request({
    method: "eth_chainId",
  })) as string;
  const chainId = Number.parseInt(chainHex, 16);

  return {
    address: accounts[0] as `0x${string}`,
    chainId,
  };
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

  await switchOrAddRobinhoodChain(provider);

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
