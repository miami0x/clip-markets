export type OptionSide = "call" | "put";

export interface UnderlyingMarket {
  symbol: string;
  name: string;
  address: `0x${string}`;
  quoteSymbol: string;
  dexId: string;
  pairAddress: string;
  pairUrl: string;
  blockscoutTokenUrl: string;
  priceUsd: number;
  priceChange24h: number | null;
  liquidityUsd: number;
  volume24h: number;
  onChainSymbol: string | null;
  decimals: number | null;
  totalSupplyRaw: string | null;
  totalSupplyFormatted: string | null;
  status: "live" | "unavailable";
  updatedAt: string;
}

export interface OptionTrancheSpec {
  symbol: string;
  underlyingAddress: `0x${string}`;
  spotUsd: number;
  side: OptionSide;
  strike: number;
  expiryDays: number;
  expiryTimestamp: number;
  ivPct: number;
  shares: number;
}

export interface PayoffPoint {
  spot: number;
  expiryPnlPerSlip: number;
  currentValuePerSlip: number;
}

export interface CollateralRequirement {
  amount: number;
  unit: string;
  assetLabel: string;
  usdValue: number;
}

export interface OptionQuote {
  slipTicker: string;
  side: OptionSide;
  symbol: string;
  spotUsd: number;
  strike: number;
  expiryDays: number;
  expiryTimestamp: number;
  expiryLabel: string;
  ivPct: number;
  shares: number;
  slipsMinted: number;
  slipsPerShare: number;
  riskFreeRate: number;
  premiumPerShare: number;
  pricePerSlip: number;
  totalOptionValue: number;
  intrinsicPerShare: number;
  timeValuePerShare: number;
  delta: number;
  gamma: number;
  theta: number;
  vega: number;
  breakeven: number;
  maxLossPerSlip: number;
  maxProfitLabel: string;
  collateralRequired: CollateralRequirement;
  payoffCurve: PayoffPoint[];
}

export interface OnChainTranche {
  trancheId: `0x${string}`;
  slipToken: `0x${string}`;
  underlying: `0x${string}`;
  creator: `0x${string}`;
  symbol: string;
  underlyingSymbol: string;
  isCall: boolean;
  side: OptionSide;
  strikeUsd: number;
  strikeE8: string;
  expiryTimestamp: number;
  expiryDays: number;
  expiryLabel: string;
  maxPayoutPerShareUsd: number;
  maxPayoutPerShareE6: string;
  markPricePerSlipUsd: number;
  markPricePerSlipE8: string;
  onChainSpotUsd: number;
  spotUsd: number;
  quoteUpdatedAt: number;
  vaultSoldSlips: number;
  vaultSoldSlipsRaw: string;
  vaultReservedUsdt0: number;
  writerMintedSlips: number;
  settled: boolean;
  settlementSpotUsd: number;
  payoutPerShareUsd: number;
  exercisePoolUsdt0: number;
  vaultEnabled: boolean;
  maxBuyableUsdt0: number;
  maxBuyableUsdt0Raw: string;
  ivPct: number;
  delta: number;
  breakeven: number;
  blockscoutTokenUrl: string;
}

export interface StakingDiscountTier {
  minStakeTokens: number;
  minStakeRaw: string;
  discountPct: number;
}

export interface VaultProtocolSnapshot {
  vaultBackingUsdt0: number;
  availableLiquidityUsdt0: number;
  totalVaultReservedUsdt0: number;
  totalWriterCollateralUsdt0: number;
  totalUnclaimedCreatorFeesUsdt0: number;
  totalExercisePoolsUsdt0: number;
  protocolFeeBps: number;
  creatorFeeShareBps: number;
  cashOutSpreadBps: number;
  maxTrancheUtilizationBps: number;
  maxSingleBuyUsdt0: number;
  cashOutCooldownSec: number;
  maxQuoteAge: number;
  wethSettlementPoolFee: number;
  wethPriceUsd: number | null;
  activeTrancheCount: number;
  stakingToken: `0x${string}` | null;
  totalStakedRaw: string;
  totalStakedFormatted: number;
  totalFeesDistributedUsdt0: number;
  undistributedRewardsUsdt0: number;
  dripDurationSec: number;
  discountTiers: StakingDiscountTier[];
}

export interface ReferenceTranche {
  id: string;
  trancheId?: `0x${string}`;
  slipToken?: `0x${string}`;
  isLiveOnChain?: boolean;
  maxPayoutPerShareUsd?: number;
  vaultSoldSlips?: number;
  settled?: boolean;
  quoteUpdatedAt?: number;
  vaultEnabled?: boolean;
  maxBuyableUsdt0?: number;
  symbol: string;
  underlyingAddress: `0x${string}`;
  side: OptionSide;
  spotUsd: number;
  strike: number;
  expiryDays: number;
  expiryTimestamp: number;
  expiryLabel: string;
  ivPct: number;
  shares: number;
  slipTicker: string;
  pricePerSlip: number;
  premiumPerShare: number;
  delta: number;
  breakeven: number;
}

export interface MintCalldataPreview {
  chainId: number;
  target: `0x${string}`;
  targetLabel: string;
  functionName: "createTranche";
  signature: string;
  args: {
    name: string;
    symbol: string;
    underlying: `0x${string}`;
    isCall: boolean;
    strikeE8: string;
    expiry: string;
    maxPayoutPerShareE6: string;
    initialMarkPriceE8: string;
    initialSpotE8: string;
  };
  calldata: `0x${string}`;
  executionMode: "live-onchain-57073";
}

export interface Eip712MintIntent {
  domain: {
    name: "Slips Market";
    version: "1";
    chainId: 57073;
    verifyingContract: `0x${string}`;
  };
  primaryType: "MintIntent";
  types: {
    EIP712Domain: Array<{ name: string; type: string }>;
    MintIntent: Array<{ name: string; type: string }>;
  };
  message: {
    underlying: `0x${string}`;
    symbol: string;
    isCall: boolean;
    strikeE8: string;
    expiry: string;
    shareAmountWei: string;
    slipsMinted: string;
    slipTicker: string;
    quotedSlipPriceE8: string;
    ivBps: string;
    nonce: string;
    deadline: string;
  };
}

export interface ChainStatus {
  chainId: 57073;
  networkName: "Ink Mainnet";
  rpcUrl: string;
  blockNumber: number;
  blockTimestamp: number;
  gasPriceGwei: string;
  rpcLatencyMs: number;
  explorerBaseUrl: string;
  status: "online" | "degraded" | "unavailable";
  fetchedAt: string;
}

export interface MarketsPayload {
  chainId: 57073;
  executionMode: "live-onchain-57073";
  contracts: {
    slipsFactory: `0x${string}`;
    slipsVault: `0x${string}`;
    slipsStaking: `0x${string}`;
    usdt0: `0x${string}`;
    weth: `0x${string}`;
    swapRouter02: `0x${string}`;
  };
  markets: UnderlyingMarket[];
  unavailableSymbols: string[];
  onChainTranches: OnChainTranche[];
  referenceTranches: ReferenceTranche[];
  vaultSnapshot: VaultProtocolSnapshot | null;
  fetchedAt: string;
}

export interface QuoteResponse {
  quote: OptionQuote;
  market: UnderlyingMarket | null;
  matchingOnChainTranche: OnChainTranche | null;
  calldataPreview: MintCalldataPreview;
  eip712Intent: Eip712MintIntent;
  executionMode: "live-onchain-57073";
  generatedAt: string;
}

export interface CustomTrancheDraft {
  name: string;
  symbol: string;
  underlyingSymbol: string;
  underlyingAddress: `0x${string}`;
  side: OptionSide;
  isCall: boolean;
  strikePriceUsd: number;
  strikeE8: string;
  expiryDays: number;
  expiryTimestamp: number;
  expiryLabel: string;
  maxPayoutPerShareUsdt0: number;
  maxPayoutPerShareE6: string;
  initialMarkPricePerSlipUsd: number;
  initialMarkPriceE8: string;
  spotPriceUsd: number;
  initialSpotE8: string;
  ivPct: number;
  shares: number;
  calldata: `0x${string}`;
  isDeployed: false;
}

export interface ProtocolAdapter {
  getChainStatus(): Promise<ChainStatus>;
  getMarkets(opts?: { forceRefresh?: boolean }): Promise<MarketsPayload>;
  getVaultSnapshot(): Promise<VaultProtocolSnapshot | null>;
  buildQuote(input: {
    symbol: string;
    spotUsd?: number;
    side: OptionSide;
    strike: number;
    expiryDays: number;
    expiryTimestamp?: number;
    ivPct: number;
    shares: number;
  }): Promise<QuoteResponse>;
  buildMintCalldata(spec: OptionTrancheSpec, quote?: OptionQuote): MintCalldataPreview;
  buildEip712Intent(spec: OptionTrancheSpec, quote: OptionQuote): Eip712MintIntent;
}
