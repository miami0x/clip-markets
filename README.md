<p align="center">
  <img src="./public/github-banner.svg" alt="Slips Market — Fractional ERC-20 xStock Option Slips on Ink Mainnet 57073" width="100%" />
</p>

<p align="center">
  <a href="https://slipsmarket.ink"><strong>Live App: slipsmarket.ink</strong></a>
  &nbsp;·&nbsp;
  <a href="https://slipsmarket.ink/docs"><strong>Protocol Docs</strong></a>
  &nbsp;·&nbsp;
  <a href="https://x.com/SlipsMarket"><strong>X: @SlipsMarket</strong></a>
  &nbsp;·&nbsp;
  <a href="https://explorer.inkonchain.com"><strong>Chain: Ink Mainnet 57073</strong></a>
  &nbsp;·&nbsp;
  <strong>Settlement: USDT0 (6 dec)</strong>
</p>

---

## What Is Slips Market

**Mint stock options and trade them as slips.**

Slips Market is a non-custodial fractional xStock option protocol live on **Ink Mainnet (`57073`)**. Each xStock option share (`wNVDAx`, `wTSLAx`, `wSPYx`) mints into **1,000 standard zero-tax ERC-20 slips** (`OptionSlipERC20`) backed by 100% solvent 6-decimal **USDT0** reserves, live Black-Scholes keeper pricing from Ink Uniswap V3 xStock oracle pools, direct USDT0 settlement (zero swap slippage), early cash-outs, expiry exercise, and real USDT0 staking yield.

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
      <img src="./public/plates/slips-pool-plate.jpeg" alt="SlipsVault Solvent USDT0 Reserves" width="100%" /><br/>
      <sub><strong>03 · SOLVENT VAULT LP</strong> — 100% max-payout USDT0 reservation &amp; direct LP withdrawal</sub>
    </td>
    <td width="50%" align="center">
      <img src="./public/plates/routing-hub.jpeg" alt="Ink 57073 Clearing, Staking & MCP Routing Hub" width="100%" /><br/>
      <sub><strong>04 · INK 57073 CLEARING &amp; MCP HUB</strong> — Live quotes, 75% USDT0 staking yield &amp; keyless JSON-RPC</sub>
    </td>
  </tr>
</table>

---

## Core Mechanics (Direct Vault vs. Uniswap V3)

Slips are standard ERC-20 tokens in your wallet, but expiring options behave differently from perpetual spot tokens. Slips Market separates primary option pricing from optional external DEX distribution:

| Venue | How It Works | Why / When to Use It |
| --- | --- | --- |
| **Slips Market (`SlipsVault`)** — *Primary Venue* | Buy directly with 6-decimal **USDT0** (zero swap slippage on Ink), cash out early (`4%` spread, `15m` cooldown), or exercise ITM at expiry directly against `SlipsVault`. | Always tracks live Ink (`57073`) xStock V3 oracle pool prices and time decay via the on-chain keeper, preventing stale AMM arbitrage and guaranteeing 100% solvent USDT0 payouts. |
| **Standard Slip/USDT0 AMM Pool** — *Not Default* | Two-sided 50/50 Slip + USDT0 constant-product pool on a DEX. | Avoided by design: stale AMM prices get arbitraged whenever `wNVDAx`/`wTSLAx`/`wSPYx` move, and two-sided LPs lose 100% of USDT0 if an option expires OTM at `$0`. |
| **Single-Sided Uniswap V3 Asks** — *Optional* | Holders or Mode B minters deposit **only slip tokens** into a concentrated V3 range above current price (zero USDT0 LP deposited). | Enables secondary discovery on Uniswap V3 &amp; external DEXs with zero USDT0 LP risk while `SlipsVault` acts as the guaranteed cash-out and expiry floor. |

### Dual-Mode Collateral Isolation & Yield

- **Mode A (Canonical Vault LP):** Retail buys execute directly in **USDT0** against `SlipsVault` with capped ~3x spreads so 100% of maximum USDT0 payout is reserved on-chain.
- **Mode B (Permissionless Self-Backed Mint Strikes):** Anyone can deploy custom strikes via `SlipsFactory.createTranche`, minting slips on the **Mint** tab against 100% isolated USDT0 collateral without touching canonical LP — earning **25%** of all USDT0 protocol fees generated on that tranche.
- **Real USDT0 Staking Yield (`/stake`):** **75%** of all protocol fees route directly to `SlipsStaking` in 6-decimal USDT0 (zero lockup), paired with automatic trading fee discounts at `1M` (`15%`), `5M` (`30%`), and `10M` (`50%`).
- **Live API & Agent Surface:** Keyless REST endpoints (`/api/chain-status`, `/api/markets`, `/api/quote`, `/api/staking`, `/api/proof.json`) and a JSON-RPC 2.0 MCP server at `/api/mcp`.

---

## On-Chain v2 Guardrails

| Guardrail | Parameter / Function | Purpose |
| --- | --- | --- |
| Canonical LP Isolation | `vaultEnabled` per tranche | Permissionless Mode B strikes never draw from shared canonical LP reserves |
| Per-Tranche Utilization Cap | `maxTrancheUtilizationBps` (`3500` = `35%`) | Caps any single canonical strike to 35% of total vault backing |
| Single-Order Size Cap | `$50 USDT0` max single buy | Enforced on-chain and surfaced dynamically per tranche |
| Early Cash-Out Protection | `cashOutSpreadBps` (`4%`) + `cashOutCooldown` (`15m`) | Protects vault LPs against rapid quote latency scalping |
| Quote Staleness Cutoff | `maxQuoteAge` (`1800s`) | Reverts vault execution if keeper quotes become stale |
| Non-Custodial Emergency Freeze | `pause()` / `unpause()` | Halts new buys immediately if needed; LP `withdrawLiquidity()` &amp; expiry `exercise()` remain open |

---

## Verified Ink Mainnet (`57073`) Contract Registry

All core v2 contracts and all 5 canonical `OptionSlipERC20` tokens are deployed on **Ink Mainnet (`57073`)** (`RPC: https://rpc-gel.inkonchain.com`, `Explorer: https://explorer.inkonchain.com`, `Live App: https://slipsmarket.ink`):

### Core Protocol Contracts

| Contract | Address | Role |
| --- | --- | --- |
| `SlipsFactory` | [`0xf597883f0C1217f5F1fB199a83796270d04522d4`](https://explorer.inkonchain.com/address/0xf597883f0C1217f5F1fB199a83796270d04522d4) | Deploys canonical and permissionless Mode B `OptionSlipERC20` tranches |
| `SlipsVault` | [`0xD0e6fA26Bfb177c2bD36FbC499bDF15BED8C848C`](https://explorer.inkonchain.com/address/0xD0e6fA26Bfb177c2bD36FbC499bDF15BED8C848C) | Holds LP USDT0 reserves, isolated writer collateral, direct USDT0 buys, early cash-outs, and expiry payouts |
| `SlipsStaking` | [`0x3813bF58d453A2785DacdC9FD971468279c2fB8D`](https://explorer.inkonchain.com/address/0x3813bF58d453A2785DacdC9FD971468279c2fB8D) | Streams 75% of protocol fees in real USDT0 and enforces `1M / 5M / 10M` fee discounts |
| `USDT0` (6 dec) | [`0x0200C29006150606B650577BBE7B6248F58470c1`](https://explorer.inkonchain.com/token/0x0200C29006150606B650577BBE7B6248F58470c1) | Settlement stablecoin for vault reserves, direct buys, collateral, and staking yield |
| `WETH` (18 dec) | [`0x4200000000000000000000000000000000000006`](https://explorer.inkonchain.com/token/0x4200000000000000000000000000000000000006) | Canonical OP-stack wrapped ETH |
| `SwapRouter02` | [`0x177778F19E89dD1012BdBe603F144088A95C4B53`](https://explorer.inkonchain.com/address/0x177778F19E89dD1012BdBe603F144088A95C4B53) | Uniswap V3 router on Ink (direct USDT0 settlement is default on Ink) |

### Ink xStock Underlyings & Read-Only V3 Oracle Pools (`0.05%` fee)

| Ticker | xStock Token (18 dec) | Live V3 Oracle Pool |
| --- | --- | --- |
| `NVDA` (`wNVDAx`) | [`0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5`](https://explorer.inkonchain.com/address/0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5) | [`0x01951DDb43A451500bfAF652d40C07309fAD4727`](https://explorer.inkonchain.com/address/0x01951DDb43A451500bfAF652d40C07309fAD4727) |
| `TSLA` (`wTSLAx`) | [`0xc3FdBe3A68EE5dE461D30415a8165cf9Aefe1171`](https://explorer.inkonchain.com/address/0xc3FdBe3A68EE5dE461D30415a8165cf9Aefe1171) | [`0x09444CbDfF5CD4437150a1f26865a3Ed85D8ED5E`](https://explorer.inkonchain.com/address/0x09444CbDfF5CD4437150a1f26865a3Ed85D8ED5E) |
| `SPY` (`wSPYx`) | [`0xE7E553Cd128F0011777323A0b44a7b96EA1CB540`](https://explorer.inkonchain.com/address/0xE7E553Cd128F0011777323A0b44a7b96EA1CB540) | [`0x06fB000Fe9C6505Eb3b2CdF52445d8C7d5690F47`](https://explorer.inkonchain.com/address/0x06fB000Fe9C6505Eb3b2CdF52445d8C7d5690F47) |

### Canonical `OptionSlipERC20` Tokens (30D Expiry: `1800864581`)

| Ticker | Side | Token Contract (Blockscout) | Tranche ID |
| --- | --- | --- | --- |
| `cNVDA-145C` | Call | [`0x11Ea5d9E6D2d94484d888ABe922723455bf2fF2c`](https://explorer.inkonchain.com/token/0x11Ea5d9E6D2d94484d888ABe922723455bf2fF2c) | `0x10630e6991972406e08b59982e3d3f25a29b6924b60e936761e32542dede05d7` |
| `pNVDA-132P` | Put | [`0x6297835616Ff75affd8569d2712666A3bb9DC74E`](https://explorer.inkonchain.com/token/0x6297835616Ff75affd8569d2712666A3bb9DC74E) | `0x03a401c9c8825690671c954e3d793bae0a86b458ba88ab6e8394bb85c6f4d5d2` |
| `cTSLA-410C` | Call | [`0x3b06b639942e377Cc752BB644364716083998cAA`](https://explorer.inkonchain.com/token/0x3b06b639942e377Cc752BB644364716083998cAA) | `0x34f37ce630e020374c171ace3f7694fc771c92de5dbc05de7641aaf26f66e7d1` |
| `pTSLA-370P` | Put | [`0xDd8502EB545094473526A52a7bC301F291Fb0Aa7`](https://explorer.inkonchain.com/token/0xDd8502EB545094473526A52a7bC301F291Fb0Aa7) | `0xa142e951b2487163825ef1a011933c54c4e197c3fac63777c314081c3a5ce0d1` |
| `cSPY-760C` | Call | [`0xC9A0Ea771065aE877F9F37833b807b8d1056F699`](https://explorer.inkonchain.com/token/0xC9A0Ea771065aE877F9F37833b807b8d1056F699) | `0x5d2a29fc932912e9b610afd9468dedcb0f719a9647202aa91dbf95cdbdc22e48` |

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
