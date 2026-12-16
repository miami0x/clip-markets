import { isAddress } from "viem";

function parseAddressOrDefault(
  value: string | undefined,
  fallback: `0x${string}`
): `0x${string}` {
  if (!value) return fallback;
  const trimmed = value.trim();
  return isAddress(trimmed) ? (trimmed as `0x${string}`) : fallback;
}

function parseOptionalAddress(value: string | undefined): `0x${string}` | null {
  if (!value) return null;
  const trimmed = value.trim();
  return isAddress(trimmed) ? (trimmed as `0x${string}`) : null;
}

export const SLIPS_CONTRACTS = {
  chainId: 4663 as const,
  explorerBaseUrl: "https://robinhoodchain.blockscout.com",
  slipsFactory: parseAddressOrDefault(
    process.env.NEXT_PUBLIC_SLIPS_FACTORY_ADDRESS,
    "0xF265b5F49AEaE801f3525e4B4Ed7AE22aFA92e27"
  ),
  slipsVault: parseAddressOrDefault(
    process.env.NEXT_PUBLIC_SLIPS_VAULT_ADDRESS,
    "0xBC21e7c0dFB00042eb3AED605d91CaaFFcBFd50B"
  ),
  slipsStaking: parseAddressOrDefault(
    process.env.NEXT_PUBLIC_SLIPS_STAKING_ADDRESS,
    "0x1d08e89e138768101251Dfc3F0DEDF5A728948Ba"
  ),
  usdg: parseAddressOrDefault(
    process.env.NEXT_PUBLIC_USDG_ADDRESS,
    "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168"
  ),
  weth: parseAddressOrDefault(
    process.env.NEXT_PUBLIC_WETH_ADDRESS,
    "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73"
  ),
  swapRouter02: parseAddressOrDefault(
    process.env.NEXT_PUBLIC_SWAP_ROUTER02_ADDRESS,
    "0xCaf681a66D020601342297493863E78C959E5cb2"
  ),
  // Optional governance/staking token address once bound on SlipsStaking
  slipsToken: parseOptionalAddress(process.env.NEXT_PUBLIC_SLIPS_TOKEN_ADDRESS),
  seededTranches: [
    {
      symbol: "cNVDA-126C",
      underlyingSymbol: "NVDA",
      side: "call" as const,
      slipToken: "0xc1ecbf07e994C66FA44AbE7DBa5B4aDed7b0BEa7" as `0x${string}`,
    },
    {
      symbol: "pTSLA-345P",
      underlyingSymbol: "TSLA",
      side: "put" as const,
      slipToken: "0x4fA714449BA234E73187Ec8Db01A9950C378490f" as `0x${string}`,
    },
    {
      symbol: "cMSTR-56C",
      underlyingSymbol: "MSTR",
      side: "call" as const,
      slipToken: "0x7986e2cEEcD730b6096Ca06916a92Bbe7Ad5D7Ca" as `0x${string}`,
    },
  ],
} as const;

export const SLIPS_FACTORY_ABI = [
  {
    type: "function",
    name: "MIN_EXPIRY_LEAD_TIME",
    inputs: [],
    outputs: [{ name: "", type: "uint64", internalType: "uint64" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "createTranche",
    inputs: [
      { name: "name", type: "string", internalType: "string" },
      { name: "symbol", type: "string", internalType: "string" },
      { name: "underlying", type: "address", internalType: "address" },
      { name: "isCall", type: "bool", internalType: "bool" },
      { name: "strikeE8", type: "uint256", internalType: "uint256" },
      { name: "expiry", type: "uint64", internalType: "uint64" },
      { name: "maxPayoutPerShareE6", type: "uint256", internalType: "uint256" },
      { name: "initialMarkPriceE8", type: "uint256", internalType: "uint256" },
      { name: "initialSpotE8", type: "uint256", internalType: "uint256" },
    ],
    outputs: [
      { name: "trancheId", type: "bytes32", internalType: "bytes32" },
      { name: "slipToken", type: "address", internalType: "address" },
    ],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "getAllTrancheIds",
    inputs: [],
    outputs: [{ name: "", type: "bytes32[]", internalType: "bytes32[]" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getTrancheCount",
    inputs: [],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getTrancheToken",
    inputs: [{ name: "trancheId", type: "bytes32", internalType: "bytes32" }],
    outputs: [{ name: "", type: "address", internalType: "address" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "vault",
    inputs: [],
    outputs: [{ name: "", type: "address", internalType: "contract ISlipsVault" }],
    stateMutability: "view",
  },
] as const;

export const SLIPS_VAULT_ABI = [
  {
    type: "function",
    name: "SLIPS_PER_SHARE",
    inputs: [],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "availableLiquidity",
    inputs: [],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "buySlips",
    inputs: [
      { name: "trancheId", type: "bytes32", internalType: "bytes32" },
      { name: "usdgAmount", type: "uint256", internalType: "uint256" },
      { name: "minSlipsOut", type: "uint256", internalType: "uint256" },
    ],
    outputs: [{ name: "slipsOut", type: "uint256", internalType: "uint256" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "buySlipsWithEth",
    inputs: [
      { name: "trancheId", type: "bytes32", internalType: "bytes32" },
      { name: "minUsdgOut", type: "uint256", internalType: "uint256" },
      { name: "minSlipsOut", type: "uint256", internalType: "uint256" },
    ],
    outputs: [{ name: "slipsOut", type: "uint256", internalType: "uint256" }],
    stateMutability: "payable",
  },
  {
    type: "function",
    name: "cashOutSlips",
    inputs: [
      { name: "trancheId", type: "bytes32", internalType: "bytes32" },
      { name: "slipAmount", type: "uint256", internalType: "uint256" },
      { name: "minUsdgOut", type: "uint256", internalType: "uint256" },
    ],
    outputs: [{ name: "usdgOut", type: "uint256", internalType: "uint256" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "cashOutSpreadBps",
    inputs: [],
    outputs: [{ name: "", type: "uint16", internalType: "uint16" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "claimCreatorFees",
    inputs: [],
    outputs: [{ name: "amount", type: "uint256", internalType: "uint256" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "claimableCreatorFees",
    inputs: [{ name: "", type: "address", internalType: "address" }],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "creatorFeeShareBps",
    inputs: [],
    outputs: [{ name: "", type: "uint16", internalType: "uint16" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "depositLiquidity",
    inputs: [{ name: "usdgAmount", type: "uint256", internalType: "uint256" }],
    outputs: [{ name: "shares", type: "uint256", internalType: "uint256" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "exercise",
    inputs: [
      { name: "trancheId", type: "bytes32", internalType: "bytes32" },
      { name: "slipAmount", type: "uint256", internalType: "uint256" },
    ],
    outputs: [{ name: "usdgPayout", type: "uint256", internalType: "uint256" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "getTranche",
    inputs: [{ name: "trancheId", type: "bytes32", internalType: "bytes32" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        internalType: "struct SlipsVault.TrancheData",
        components: [
          { name: "trancheId", type: "bytes32", internalType: "bytes32" },
          { name: "slipToken", type: "address", internalType: "address" },
          { name: "underlying", type: "address", internalType: "address" },
          { name: "creator", type: "address", internalType: "address" },
          { name: "symbol", type: "string", internalType: "string" },
          { name: "isCall", type: "bool", internalType: "bool" },
          { name: "strikeE8", type: "uint256", internalType: "uint256" },
          { name: "expiry", type: "uint64", internalType: "uint64" },
          { name: "maxPayoutPerShareE6", type: "uint256", internalType: "uint256" },
          { name: "markPricePerSlipE8", type: "uint256", internalType: "uint256" },
          { name: "spotPriceE8", type: "uint256", internalType: "uint256" },
          { name: "quoteUpdatedAt", type: "uint64", internalType: "uint64" },
          { name: "vaultSoldSlips", type: "uint256", internalType: "uint256" },
          { name: "vaultReservedUsdg", type: "uint256", internalType: "uint256" },
          { name: "writerMintedSlips", type: "uint256", internalType: "uint256" },
          { name: "settled", type: "bool", internalType: "bool" },
          { name: "settlementSpotE8", type: "uint256", internalType: "uint256" },
          { name: "payoutPerShareE6", type: "uint256", internalType: "uint256" },
          { name: "exercisePoolUsdg", type: "uint256", internalType: "uint256" },
        ],
      },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "lpShares",
    inputs: [{ name: "", type: "address", internalType: "address" }],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "maxQuoteAge",
    inputs: [],
    outputs: [{ name: "", type: "uint64", internalType: "uint64" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "mintSlips",
    inputs: [
      { name: "trancheId", type: "bytes32", internalType: "bytes32" },
      { name: "shareAmountE18", type: "uint256", internalType: "uint256" },
    ],
    outputs: [{ name: "slipsMinted", type: "uint256", internalType: "uint256" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "protocolFeeBps",
    inputs: [],
    outputs: [{ name: "", type: "uint16", internalType: "uint16" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "quoteBuySlips",
    inputs: [
      { name: "trancheId", type: "bytes32", internalType: "bytes32" },
      { name: "usdgAmount", type: "uint256", internalType: "uint256" },
      { name: "buyer", type: "address", internalType: "address" },
    ],
    outputs: [
      { name: "slipsOut", type: "uint256", internalType: "uint256" },
      { name: "feeUsdg", type: "uint256", internalType: "uint256" },
      { name: "netUsdg", type: "uint256", internalType: "uint256" },
      { name: "reserveNeeded", type: "uint256", internalType: "uint256" },
      { name: "discountPct", type: "uint8", internalType: "uint8" },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "quoteCashOut",
    inputs: [
      { name: "trancheId", type: "bytes32", internalType: "bytes32" },
      { name: "slipAmount", type: "uint256", internalType: "uint256" },
      { name: "seller", type: "address", internalType: "address" },
    ],
    outputs: [
      { name: "usdgOut", type: "uint256", internalType: "uint256" },
      { name: "spreadUsdg", type: "uint256", internalType: "uint256" },
      { name: "feeUsdg", type: "uint256", internalType: "uint256" },
      { name: "discountPct", type: "uint8", internalType: "uint8" },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "reclaimWriterCollateral",
    inputs: [{ name: "trancheId", type: "bytes32", internalType: "bytes32" }],
    outputs: [{ name: "usdgReturned", type: "uint256", internalType: "uint256" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "totalExercisePoolsUsdg",
    inputs: [],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "totalLpShares",
    inputs: [],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "totalUnclaimedCreatorFees",
    inputs: [],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "totalVaultReservedUsdg",
    inputs: [],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "totalVaultUsdg",
    inputs: [],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "totalWriterCollateralUsdg",
    inputs: [],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "vaultBackingUsdg",
    inputs: [],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "wethUsdgPoolFee",
    inputs: [],
    outputs: [{ name: "", type: "uint24", internalType: "uint24" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "withdrawLiquidity",
    inputs: [{ name: "shares", type: "uint256", internalType: "uint256" }],
    outputs: [{ name: "usdgOut", type: "uint256", internalType: "uint256" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "writerCollateralShares",
    inputs: [
      { name: "", type: "bytes32", internalType: "bytes32" },
      { name: "", type: "address", internalType: "address" },
    ],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
] as const;

export const SLIPS_STAKING_ABI = [
  {
    type: "function",
    name: "claimYield",
    inputs: [],
    outputs: [{ name: "claimed", type: "uint256", internalType: "uint256" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "dripDuration",
    inputs: [],
    outputs: [{ name: "", type: "uint64", internalType: "uint64" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "earned",
    inputs: [{ name: "account", type: "address", internalType: "address" }],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getDiscountTiers",
    inputs: [],
    outputs: [
      {
        name: "",
        type: "tuple[]",
        internalType: "struct SlipsStaking.DiscountTier[]",
        components: [
          { name: "minStake", type: "uint256", internalType: "uint256" },
          { name: "discountPct", type: "uint8", internalType: "uint8" },
        ],
      },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getFeeDiscountPct",
    inputs: [{ name: "user", type: "address", internalType: "address" }],
    outputs: [{ name: "discountPct", type: "uint8", internalType: "uint8" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "stake",
    inputs: [{ name: "amount", type: "uint256", internalType: "uint256" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "stakedBalance",
    inputs: [{ name: "", type: "address", internalType: "address" }],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "stakingToken",
    inputs: [],
    outputs: [{ name: "", type: "address", internalType: "contract IERC20" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "totalFeesDistributed",
    inputs: [],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "totalStaked",
    inputs: [],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "undistributedRewards",
    inputs: [],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "unstake",
    inputs: [{ name: "amount", type: "uint256", internalType: "uint256" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "usdg",
    inputs: [],
    outputs: [{ name: "", type: "address", internalType: "contract IERC20" }],
    stateMutability: "view",
  },
] as const;

export const OPTION_SLIP_ERC20_ABI = [
  {
    type: "function",
    name: "name",
    inputs: [],
    outputs: [{ name: "", type: "string" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "symbol",
    inputs: [],
    outputs: [{ name: "", type: "string" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "decimals",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "totalSupply",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "balanceOf",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "allowance",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "approve",
    inputs: [
      { name: "spender", type: "address" },
      { name: "value", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "transfer",
    inputs: [
      { name: "to", type: "address" },
      { name: "value", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "trancheId",
    inputs: [],
    outputs: [{ name: "", type: "bytes32" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "underlying",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "isCall",
    inputs: [],
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "strikeE8",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "expiry",
    inputs: [],
    outputs: [{ name: "", type: "uint64" }],
    stateMutability: "view",
  },
] as const;

export const ERC20_ABI = [
  {
    type: "function",
    name: "name",
    inputs: [],
    outputs: [{ name: "", type: "string" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "symbol",
    inputs: [],
    outputs: [{ name: "", type: "string" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "decimals",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "totalSupply",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "balanceOf",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "allowance",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "approve",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "transfer",
    inputs: [
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "nonpayable",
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
