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

export interface ReferenceTranche {
  id: string;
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
  target: `0x${string}` | null;
  targetLabel: string;
  functionName: "mintTranche";
  signature: string;
  args: {
    underlying: `0x${string}`;
    isCall: boolean;
    strikeE8: string;
    expiry: string;
    shareAmount: string;
  };
  calldata: `0x${string}`;
  executionMode: "phase-1-dry-run-calldata" | "phase-2-live-onchain";
}

export interface Eip712MintIntent {
  domain: {
    name: "Clip Markets";
    version: "1";
    chainId: 4663;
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
  chainId: 4663;
  networkName: "Robinhood Chain";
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
  chainId: 4663;
  markets: UnderlyingMarket[];
  unavailableSymbols: string[];
  referenceTranches: ReferenceTranche[];
  fetchedAt: string;
}

export interface QuoteResponse {
  quote: OptionQuote;
  market: UnderlyingMarket | null;
  calldataPreview: MintCalldataPreview;
  eip712Intent: Eip712MintIntent;
  generatedAt: string;
}

export interface ProtocolAdapter {
  getChainStatus(): Promise<ChainStatus>;
  getMarkets(): Promise<MarketsPayload>;
  buildQuote(input: {
    symbol: string;
    spotUsd?: number;
    side: OptionSide;
    strike: number;
    expiryDays: number;
    ivPct: number;
    shares: number;
  }): Promise<QuoteResponse>;
  buildMintCalldata(spec: OptionTrancheSpec): MintCalldataPreview;
  buildEip712Intent(spec: OptionTrancheSpec, quote: OptionQuote): Eip712MintIntent;
}
