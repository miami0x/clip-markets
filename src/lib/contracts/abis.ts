import { isAddress } from "viem";

function parseOptionalAddress(value: string | undefined): `0x${string}` | null {
  if (!value) return null;
  const trimmed = value.trim();
  return isAddress(trimmed) ? (trimmed as `0x${string}`) : null;
}

/**
 * PHASE 2: Populate NEXT_PUBLIC_CLIP_FACTORY_ADDRESS and NEXT_PUBLIC_CLIP_TOKEN_ADDRESS
 * once Foundry deployment to Robinhood Chain (4663) is live.
 * Both resolve cleanly to null in Phase 1 so no fake addresses are ever rendered.
 */
export const CLIP_CONTRACTS = {
  chainId: 4663 as const,
  explorerBaseUrl: "https://robinhoodchain.blockscout.com",
  // PHASE 2: Deployed ClipFactory.sol address on Robinhood Chain (4663)
  clipFactory: parseOptionalAddress(process.env.NEXT_PUBLIC_CLIP_FACTORY_ADDRESS),
  // PHASE 2: Deployed $CLIP governance/protocol ERC-20 address on Robinhood Chain (4663)
  clipToken: parseOptionalAddress(process.env.NEXT_PUBLIC_CLIP_TOKEN_ADDRESS),
} as const;

export const CLIP_FACTORY_ABI = [
  {
    type: "function",
    name: "mintTranche",
    stateMutability: "nonpayable",
    inputs: [
      { name: "underlying", type: "address" },
      { name: "isCall", type: "bool" },
      { name: "strikeE8", type: "uint256" },
      { name: "expiry", type: "uint64" },
      { name: "shareAmount", type: "uint256" },
    ],
    outputs: [
      { name: "trancheId", type: "bytes32" },
      { name: "slipToken", type: "address" },
      { name: "slipsMinted", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "exercise",
    stateMutability: "nonpayable",
    inputs: [
      { name: "slipToken", type: "address" },
      { name: "slipAmount", type: "uint256" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "redeemCollateral",
    stateMutability: "nonpayable",
    inputs: [{ name: "trancheId", type: "address" }],
    outputs: [],
  },
  {
    type: "function",
    name: "getTranche",
    stateMutability: "view",
    inputs: [{ name: "trancheId", type: "bytes32" }],
    outputs: [
      {
        name: "tranche",
        type: "tuple",
        components: [
          { name: "underlying", type: "address" },
          { name: "isCall", type: "bool" },
          { name: "strikeE8", type: "uint256" },
          { name: "expiry", type: "uint64" },
          { name: "slipToken", type: "address" },
          { name: "lockedCollateral", type: "uint256" },
          { name: "settled", type: "bool" },
        ],
      },
    ],
  },
] as const;

export const OPTION_SLIP_ERC20_ABI = [
  {
    type: "function",
    name: "name",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "string" }],
  },
  {
    type: "function",
    name: "symbol",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "string" }],
  },
  {
    type: "function",
    name: "decimals",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
  },
  {
    type: "function",
    name: "totalSupply",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "transfer",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "transferFrom",
    stateMutability: "nonpayable",
    inputs: [
      { name: "from", type: "address" },
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "trancheId",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "bytes32" }],
  },
] as const;

export const ERC20_METADATA_ABI = [
  {
    type: "function",
    name: "symbol",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "string" }],
  },
  {
    type: "function",
    name: "decimals",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
  },
  {
    type: "function",
    name: "totalSupply",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;
