<p align="center">
  <img src="./public/github-banner.svg" alt="Slips Market — Fractional ERC-20 xStock Option Slips on Ink Mainnet 57073" width="100%" />
</p>

<p align="center">
  <a href="https://explorer.inkonchain.com/address/0xBC21e7c0dFB00042eb3AED605d91CaaFFcBFd50B"><strong>SlipsVault on Blockscout</strong></a>
  &nbsp;·&nbsp;
  <a href="https://x.com/SlipsMarket"><strong>X: @SlipsMarket</strong></a>
  &nbsp;·&nbsp;
  <a href="https://explorer.inkonchain.com"><strong>Chain: Ink Mainnet 57073</strong></a>
  &nbsp;·&nbsp;
  <strong>xStocks: wNVDAx · wTSLAx · wSPYx</strong>
</p>

---

## What Is Slips Market

**Mint stock options and trade them as slips.**

Slips Market is a non-custodial fractional xStock option protocol live on **Ink Mainnet (`57073`)**. Each xStock option share (`wNVDAx`, `wTSLAx`, `wSPYx`) mints into **1,000 standard zero-tax ERC-20 slips** (`OptionSlipERC20`) backed by 100% solvent 6-decimal USDG reserves, live Black-Scholes keeper pricing from Ink Uniswap V3 USDG pools, direct USDG settlement (zero swap slippage), early cash-outs, expiry exercise, and real USDG staking yield.

<table width="100%">
  <tr>
    <td width="50%" align="center">
      <img src="./public/plates/vault-press.jpeg" alt="Fractional Slip Press — 1 Share to 1,000 Slips" width="100%" /><br/>
      <sub><strong>01 · FRACTIONAL MINTING</strong> — <code>1 share = 1,000</code> standard ERC-20 option slips</sub>
    </td>
    <td width="50%" align="center">
      <img src="./public/plates/slip-anatomy.jpeg" alt="OptionSlipERC20 Contract Anatomy" width="100%" /><br/>
      <sub><strong>02 · ZERO-TAX ERC-20 ANATOMY</strong> — Deterministic <code>OptionSlipERC20</code> per strike &amp; expiry</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./public/plates/slips-pool-plate.jpeg" alt="SlipsVault Solvent USDG Reserves" width="100%" /><br/>
      <sub><strong>03 · SOLVENT VAULT LP</strong> — 100% max-payout USDG reservation &amp; direct LP withdrawal</sub>
    </td>
    <td width="50%" align="center">
      <img src="./public/plates/routing-hub.jpeg" alt="Ink 57073 Clearing, Staking & MCP Routing Hub" width="100%" /><br/>
      <sub><strong>04 · INK 57073 CLEARING &amp; MCP HUB</strong> — Live quotes, 75% USDG staking yield &amp; keyless JSON-RPC</sub>
    </td>
  </tr>
</table>

---

## Core Mechanics (Direct Vault vs. Uniswap V3)

Slips are standard ERC-20 tokens in your wallet, but expiring options behave differently from perpetual spot tokens. Slips Market separates primary option pricing from optional external DEX distribution:

| Venue | How It Works | Why / When to Use It |
| --- | --- | --- |
| **Slips Market (`SlipsVault`)** — *Primary Venue* | Buy directly with 6-decimal USDG (zero swap slippage on Ink), cash out early (`4%` spread, `15m` cooldown), or exercise ITM at expiry directly against `SlipsVault`. | Always tracks live Ink (`57073`) xStock V3 USDG pool prices and time decay via the on-chain keeper, preventing stale AMM arbitrage and guaranteeing 100% solvent USDG payouts. |
| **Standard Slip/USDG AMM Pool** — *Not Default* | Two-sided 50/50 Slip + USDG constant-product pool on a DEX. | Avoided by design: stale AMM prices get arbitraged whenever `wNVDAx`/`wTSLAx`/`wSPYx` move, and two-sided LPs lose 100% of USDG if an option expires OTM at `$0`. |
| **Single-Sided Uniswap V3 Asks** — *Optional* | Holders or Mode B minters deposit **only slip tokens** into a concentrated V3 range above current price (zero USDG LP deposited). | Enables secondary discovery on Uniswap V3 &amp; external DEXs with zero USDG LP risk while `SlipsVault` acts as the guaranteed cash-out and expiry floor. |

### Dual-Mode Collateral Isolation & Yield

- **Mode A (Canonical Vault LP):** Retail buys execute directly in USDG against `SlipsVault` with capped ~3x spreads so 100% of maximum USDG payout is reserved on-chain.
- **Mode B (Permissionless Self-Backed Mint Strikes):** Anyone can deploy custom strikes via `SlipsFactory.createTranche`, minting slips on the **Mint** tab against 100% isolated USDG collateral without touching canonical LP — earning **25%** of all USDG protocol fees generated on that tranche.
- **Real USDG Staking Yield (`/stake`):** **75%** of all protocol fees route directly to `SlipsStaking` in 6-decimal USDG (zero lockup), paired with automatic trading fee discounts at `1M` (`15%`), `5M` (`30%`), and `10M` (`50%`).
- **Live API & Agent Surface:** Keyless REST endpoints (`/api/chain-status`, `/api/markets`, `/api/quote`, `/api/staking`, `/api/proof.json`) and a JSON-RPC 2.0 MCP server at `/api/mcp`.

---

## On-Chain v2 Guardrails

| Guardrail | Parameter / Function | Purpose |
| --- | --- | --- |
| Canonical LP Isolation | `vaultEnabled` per tranche | Permissionless Mode B strikes never draw from shared canonical LP reserves |
| Per-Tranche Utilization Cap | `maxTrancheUtilizationBps` (`3500` = `35%`) | Caps any single canonical strike to 35% of `vaultBackingUsdg` |
| Single-Order Size Cap | `maxSingleBuyUsdg` (`$50 USDG`) | Enforced on-chain and surfaced dynamically via `maxBuyableUsdg(trancheId)` |
| Early Cash-Out Protection | `cashOutSpreadBps` (`4%`) + `cashOutCooldown` (`15m`) | Protects vault LPs against rapid quote latency scalping |
| Quote Staleness Cutoff | `maxQuoteAge` (`1800s`) | Reverts vault execution if keeper quotes become stale |
| Non-Custodial Emergency Freeze | `pause()` / `unpause()` | Halts new buys immediately if needed; LP `withdrawLiquidity()` &amp; expiry `exercise()` remain open |

---

## Verified Ink Mainnet (`57073`) Contract Registry

All core v2 contracts and all 5 canonical `OptionSlipERC20` tokens are deployed on **Ink Mainnet (`57073`)** (`RPC: https://rpc-gel.inkonchain.com`, `Explorer: https://explorer.inkonchain.com`):

### Core Protocol Contracts

| Contract | Address | Role |
| --- | --- | --- |
| `SlipsFactory` | [`0xF265b5F49AEaE801f3525e4B4Ed7AE22aFA92e27`](https://explorer.inkonchain.com/address/0xF265b5F49AEaE801f3525e4B4Ed7AE22aFA92e27) | Deploys canonical and permissionless Mode B `OptionSlipERC20` tranches |
| `SlipsVault` | [`0xBC21e7c0dFB00042eb3AED605d91CaaFFcBFd50B`](https://explorer.inkonchain.com/address/0xBC21e7c0dFB00042eb3AED605d91CaaFFcBFd50B) | Holds LP USDG reserves, isolated writer collateral, direct USDG buys, early cash-outs, and expiry payouts |
| `SlipsStaking` | [`0x1d08e89e138768101251Dfc3F0DEDF5A728948Ba`](https://explorer.inkonchain.com/address/0x1d08e89e138768101251Dfc3F0DEDF5A728948Ba) | Streams 75% of protocol fees in real USDG and enforces `1M / 5M / 10M` fee discounts |
| `USDG` (6 dec) | [`0xe343167631d89B6Ffc58B88d6b7fB0228795491D`](https://explorer.inkonchain.com/address/0xe343167631d89B6Ffc58B88d6b7fB0228795491D) | Settlement stablecoin for reserves, direct buys, collateral, and staking yield |
| `WETH` (18 dec) | [`0x4200000000000000000000000000000000000006`](https://explorer.inkonchain.com/address/0x4200000000000000000000000000000000000006) | Canonical OP-stack wrapped ETH |
| `SwapRouter02` | [`0x177778F19E89dD1012BdBe603F144088A95C4B53`](https://explorer.inkonchain.com/address/0x177778F19E89dD1012BdBe603F144088A95C4B53) | Uniswap V3 router on Ink (direct USDG settlement is default on Ink) |

### Ink xStock Underlyings & Live V3 USDG Pools (`0.05%` fee)

| Ticker | xStock Token (18 dec) | Live V3 USDG Pool |
| --- | --- | --- |
| `NVDA` (`wNVDAx`) | [`0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5`](https://explorer.inkonchain.com/address/0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5) | [`0x01951DDb43A451500bfAF652d40C07309fAD4727`](https://explorer.inkonchain.com/address/0x01951DDb43A451500bfAF652d40C07309fAD4727) |
| `TSLA` (`wTSLAx`) | [`0xc3FdBe3A68EE5dE461D30415a8165cf9Aefe1171`](https://explorer.inkonchain.com/address/0xc3FdBe3A68EE5dE461D30415a8165cf9Aefe1171) | [`0x09444CbDfF5CD4437150a1f26865a3Ed85D8ED5E`](https://explorer.inkonchain.com/address/0x09444CbDfF5CD4437150a1f26865a3Ed85D8ED5E) |
| `SPY` (`wSPYx`) | [`0xE7E553Cd128F0011777323A0b44a7b96EA1CB540`](https://explorer.inkonchain.com/address/0xE7E553Cd128F0011777323A0b44a7b96EA1CB540) | [`0x06fB000Fe9C6505Eb3b2CdF52445d8C7d5690F47`](https://explorer.inkonchain.com/address/0x06fB000Fe9C6505Eb3b2CdF52445d8C7d5690F47) |

### Canonical `OptionSlipERC20` Tokens (30D Expiry: `1800861281`)

| Ticker | Side | Token Contract (Blockscout) | Tranche ID |
| --- | --- | --- | --- |
| `cNVDA-145C` | Call | [`0xc1ecbf07e994C66FA44AbE7DBa5B4aDed7b0BEa7`](https://explorer.inkonchain.com/address/0xc1ecbf07e994C66FA44AbE7DBa5B4aDed7b0BEa7) | `0xba7ee5484032980dbd3e302f56809c03e4a386feb386e94cd5a080ac2655e611` |
| `pNVDA-132P` | Put | [`0x4fA714449BA234E73187Ec8Db01A9950C378490f`](https://explorer.inkonchain.com/address/0x4fA714449BA234E73187Ec8Db01A9950C378490f) | `0x732e08f47b591769ef14837946a11b65fc599753f64f8ecf71872c446682ebe0` |
| `cTSLA-410C` | Call | [`0x7986e2cEEcD730b6096Ca06916a92Bbe7Ad5D7Ca`](https://explorer.inkonchain.com/address/0x7986e2cEEcD730b6096Ca06916a92Bbe7Ad5D7Ca) | `0x2271c8a4e5c5535d7e1e223ff27f0ab935658a01d98e2a06f33913e4bb79dd54` |
| `pTSLA-370P` | Put | [`0x861D7F12c105353BE4F0Bdc99348C1aeb58425AA`](https://explorer.inkonchain.com/address/0x861D7F12c105353BE4F0Bdc99348C1aeb58425AA) | `0x3f9f67138ebfb9576e6661ac678ebd942aa4f0eb09e78af9bf8372b4f3e9af14` |
| `cSPY-760C` | Call | [`0x751f2BA69B8aD5d145748EB03195F7D0F0A725b9`](https://explorer.inkonchain.com/address/0x751f2BA69B8aD5d145748EB03195F7D0F0A725b9) | `0x0ff5eb77689452e02ecab123934c87fb8944774762f4db3467e8c288b02c0141` |

---

## Local Development, Keeper & Foundry Tests

### Frontend & API (Next.js 16 + TypeScript)

```bash
npm install
npm run dev
```

Run static checks and production build:

```bash
npm run typecheck
npm run lint
npm run build
```

### Automated Quote & Settlement Keeper

```bash
node scripts/slips-keeper.mjs --dry-run
```

### Smart Contracts (Foundry)

```bash
cd contracts
forge build
forge test
```

```text
├── contracts/          # Foundry Solidity v2 contracts, deployment scripts & unit/fork tests
├── public/             # Pixel-brutalist SVG banner & isometric voxel plates
├── scripts/            # Ink Mainnet (57073) V3 xStock quote & settlement keeper
└── src/
    ├── app/            # Next.js App Router pages (/, /desk, /stake, /docs) & API routes
    ├── components/     # Daylight pixel-brutalist UI, trade drawer, wallet picker & docs
    └── lib/            # Compiled v2 ABIs, Black-Scholes pricer, Ink 57073 adapter & EIP-6963 client
```
