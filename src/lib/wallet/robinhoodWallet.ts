"use client";

import {
  createPublicClient,
  createWalletClient,
  custom,
  defineChain,
  formatUnits,
  http,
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

export const ROBINHOOD_CHAIN_ID_DEC = 4663;
export const ROBINHOOD_CHAIN_ID_HEX = "0x1237";
export const ROBINHOOD_RPC_PUBLIC = "https://rpc.mainnet.chain.robinhood.com";
export const ROBINHOOD_EXPLORER_PUBLIC = "https://robinhoodchain.blockscout.com";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as const;

export const robinhoodClientChain = defineChain({
  id: ROBINHOOD_CHAIN_ID_DEC,
  name: "Robinhood Chain",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: [ROBINHOOD_RPC_PUBLIC] },
  },
  blockExplorers: {
    default: { name: "Blockscout", url: ROBINHOOD_EXPLORER_PUBLIC },
  },
  contracts: {
    multicall3: {
      address: "0xcA11bde05977b3631167028862bE2a173976CA11",
    },
  },
});

export interface Eip1193Provider {
  request(args: { method: string; params?: unknown[] | Record<string, unknown> }): Promise<unknown>;
  on?(event: string, listener: (...args: unknown[]) => void): void;
  removeListener?(event: string, listener: (...args: unknown[]) => void): void;
}

declare global {
  interface Window {
    ethereum?: Eip1193Provider;
  }
}

const readClient = createPublicClient({
  chain: robinhoodClientChain,
  transport: http(ROBINHOOD_RPC_PUBLIC, {
    timeout: 10_000,
    retryCount: 1,
  }),
});

export function getEthereumProvider(): Eip1193Provider | null {
  if (typeof window === "undefined") return null;
  return window.ethereum ?? null;
}

export function truncateAddress(address: string): string {
  if (address.length < 12) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function formatWalletError(err: unknown): string {
  if (err && typeof err === "object") {
    const anyErr = err as {
      shortMessage?: string;
      message?: string;
      details?: string;
    };
    const msg = anyErr.shortMessage || anyErr.details || anyErr.message;
    if (msg) {
      if (msg.toLowerCase().includes("user rejected")) {
        return "Transaction cancelled in wallet.";
      }
      return msg.length > 180 ? `${msg.slice(0, 177)}...` : msg;
    }
  }
  return "On-chain transaction failed on Robinhood Chain (4663).";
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
      "No EIP-1193 wallet detected. Install MetaMask, Rabby, or Robinhood Wallet to connect on Chain 4663."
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

async function getReadyWalletClient() {
  const provider = getEthereumProvider();
  if (!provider) {
    throw new Error(
      "No EIP-1193 wallet detected. Connect MetaMask, Rabby, or Robinhood Wallet."
    );
  }
  await switchOrAddRobinhoodChain(provider);

  const accounts = (await provider.request({
    method: "eth_accounts",
  })) as string[];
  const account = (
    accounts?.[0]
      ? accounts[0]
      : ((await provider.request({
          method: "eth_requestAccounts",
        })) as string[])[0]
  ) as `0x${string}` | undefined;

  if (!account) {
    throw new Error("No wallet account authorized.");
  }

  const walletClient = createWalletClient({
    account,
    chain: robinhoodClientChain,
    transport: custom(provider),
  });

  return { walletClient, account, provider };
}

export interface UserProtocolState {
  ethBalanceWei: bigint;
  ethBalanceFormatted: number;
  usdgBalanceRaw: bigint;
  usdgBalanceFormatted: number;
  usdgVaultAllowanceRaw: bigint;
  lpSharesRaw: bigint;
  claimableCreatorFeesRaw: bigint;
  claimableCreatorFeesUsd: number;
  stakingTokenAddress: `0x${string}` | null;
  stakingTokenBalanceRaw: bigint;
  stakingTokenBalanceFormatted: number;
  stakingTokenAllowanceRaw: bigint;
  stakedBalanceRaw: bigint;
  stakedBalanceFormatted: number;
  earnedUsdgRaw: bigint;
  earnedUsdgFormatted: number;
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
          address: SLIPS_CONTRACTS.usdg,
          abi: ERC20_ABI,
          functionName: "balanceOf",
          args: [userAddress],
        },
        {
          address: SLIPS_CONTRACTS.usdg,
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

  const usdgBalanceRaw = getBig(0);
  const claimableCreatorFeesRaw = getBig(3);
  const stakedBalanceRaw = getBig(5);
  const earnedUsdgRaw = getBig(6);
  const feeDiscountPct =
    baseCalls[7]?.status === "success" ? Number(baseCalls[7].result) : 0;

  return {
    ethBalanceWei,
    ethBalanceFormatted: Number(formatUnits(ethBalanceWei, 18)),
    usdgBalanceRaw,
    usdgBalanceFormatted: Number(formatUnits(usdgBalanceRaw, 6)),
    usdgVaultAllowanceRaw: getBig(1),
    lpSharesRaw: getBig(2),
    claimableCreatorFeesRaw,
    claimableCreatorFeesUsd: Number(formatUnits(claimableCreatorFeesRaw, 6)),
    stakingTokenAddress,
    stakingTokenBalanceRaw,
    stakingTokenBalanceFormatted: Number(formatUnits(stakingTokenBalanceRaw, 18)),
    stakingTokenAllowanceRaw,
    stakedBalanceRaw,
    stakedBalanceFormatted: Number(formatUnits(stakedBalanceRaw, 18)),
    earnedUsdgRaw,
    earnedUsdgFormatted: Number(formatUnits(earnedUsdgRaw, 6)),
    feeDiscountPct,
    slipBalances,
  };
}

export async function fetchMaxBuyableUsdg(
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

export async function fetchLiveWethPriceUsd(): Promise<number | null> {
  try {
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/tokens/${SLIPS_CONTRACTS.weth}`,
      { headers: { accept: "application/json" }, cache: "no-store" }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      pairs?: Array<{
        chainId?: string;
        baseToken?: { symbol?: string };
        quoteToken?: { symbol?: string };
        priceUsd?: string;
        liquidity?: { usd?: number };
      }>;
    };
    const pairs = Array.isArray(data.pairs) ? data.pairs : [];
    const rhPairs = pairs.filter((pair) => {
      if (pair.chainId !== "robinhood") return false;
      const base = pair.baseToken?.symbol?.trim().toUpperCase();
      const price = Number(pair.priceUsd);
      return (base === "WETH" || base === "ETH") && Number.isFinite(price) && price > 0;
    });
    if (rhPairs.length === 0) return null;
    const usdgPairs = rhPairs.filter(
      (p) => p.quoteToken?.symbol?.trim().toUpperCase() === "USDG"
    );
    const pool = usdgPairs.length > 0 ? usdgPairs : rhPairs;
    pool.sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));
    const best = Number(pool[0]?.priceUsd);
    return Number.isFinite(best) && best > 0 ? best : null;
  } catch {
    return null;
  }
}

export async function quoteOnChainBuy(
  trancheId: `0x${string}`,
  usdgAmount6: bigint,
  buyer: `0x${string}` = ZERO_ADDRESS
): Promise<{
  slipsOut: bigint;
  feeUsdg: bigint;
  netUsdg: bigint;
  reserveNeeded: bigint;
  discountPct: number;
}> {
  const [slipsOut, feeUsdg, netUsdg, reserveNeeded, discountPct] =
    await readClient.readContract({
      address: SLIPS_CONTRACTS.slipsVault,
      abi: SLIPS_VAULT_ABI,
      functionName: "quoteBuySlips",
      args: [trancheId, usdgAmount6, buyer],
    });
  return {
    slipsOut,
    feeUsdg,
    netUsdg,
    reserveNeeded,
    discountPct: Number(discountPct),
  };
}

export async function quoteOnChainCashOut(
  trancheId: `0x${string}`,
  slipAmount18: bigint,
  seller: `0x${string}` = ZERO_ADDRESS
): Promise<{
  usdgOut: bigint;
  spreadUsdg: bigint;
  feeUsdg: bigint;
  discountPct: number;
}> {
  const [usdgOut, spreadUsdg, feeUsdg, discountPct] =
    await readClient.readContract({
      address: SLIPS_CONTRACTS.slipsVault,
      abi: SLIPS_VAULT_ABI,
      functionName: "quoteCashOut",
      args: [trancheId, slipAmount18, seller],
    });
  return {
    usdgOut,
    spreadUsdg,
    feeUsdg,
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
  usdgAmount6: bigint,
  minSlipsOut18: bigint
): Promise<TxResult> {
  const approvalTxHash = await ensureErc20Allowance(
    SLIPS_CONTRACTS.usdg,
    SLIPS_CONTRACTS.slipsVault,
    usdgAmount6
  );

  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsVault,
    abi: SLIPS_VAULT_ABI,
    functionName: "buySlips",
    args: [trancheId, usdgAmount6, minSlipsOut18],
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
  return { txHash, receipt, approvalTxHash };
}

export async function buySlipsWithEth(
  trancheId: `0x${string}`,
  ethWei: bigint,
  minUsdgOut6: bigint,
  minSlipsOut18: bigint
): Promise<TxResult> {
  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsVault,
    abi: SLIPS_VAULT_ABI,
    functionName: "buySlipsWithEth",
    args: [trancheId, minUsdgOut6, minSlipsOut18],
    value: ethWei,
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
  return { txHash, receipt };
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
    SLIPS_CONTRACTS.usdg,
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
  minUsdgOut6: bigint
): Promise<TxResult> {
  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsVault,
    abi: SLIPS_VAULT_ABI,
    functionName: "cashOutSlips",
    args: [trancheId, slipAmount18, minUsdgOut6],
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
  return { txHash, receipt };
}

export async function exerciseSlips(
  trancheId: `0x${string}`,
  slipAmount18: bigint
): Promise<TxResult> {
  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsVault,
    abi: SLIPS_VAULT_ABI,
    functionName: "exercise",
    args: [trancheId, slipAmount18],
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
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
  usdgAmount6: bigint
): Promise<TxResult> {
  const approvalTxHash = await ensureErc20Allowance(
    SLIPS_CONTRACTS.usdg,
    SLIPS_CONTRACTS.slipsVault,
    usdgAmount6
  );

  const { walletClient, account } = await getReadyWalletClient();
  const txHash = await walletClient.writeContract({
    address: SLIPS_CONTRACTS.slipsVault,
    abi: SLIPS_VAULT_ABI,
    functionName: "depositLiquidity",
    args: [usdgAmount6],
    account,
  });
  const receipt = await readClient.waitForTransactionReceipt({ hash: txHash });
  return { txHash, receipt, approvalTxHash };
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
  await switchOrAddRobinhoodChain(provider);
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
