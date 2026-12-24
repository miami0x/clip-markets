<p align="center">
  <img src="./public/github-banner.svg" alt="Slips Market — Fractional ERC-20 Stock Option Slips on Robinhood Chain 4663" width="100%" />
</p>

<p align="center">
  <a href="https://www.slipsmarket.xyz"><strong>Live App: slipsmarket.xyz</strong></a>
  &nbsp;·&nbsp;
  <a href="https://www.slipsmarket.xyz/docs"><strong>Protocol Docs</strong></a>
  &nbsp;·&nbsp;
  <a href="https://x.com/SlipsMarket"><strong>X: @SlipsMarket</strong></a>
  &nbsp;·&nbsp;
  <a href="https://robinhoodchain.blockscout.com"><strong>Chain: Robinhood 4663</strong></a>
  &nbsp;·&nbsp;
  <strong>Sourcify: 8/8 Exact Match</strong>
</p>

---

## What Is Slips Market

**Mint stock options and trade them as slips.**

Slips Market is a non-custodial fractional stock option protocol live on **Robinhood Chain (`4663`)**. Each stock option share mints into **1,000 standard zero-tax ERC-20 slips** (`OptionSlipERC20`) backed by 100% solvent 6-decimal USDG reserves, live Black-Scholes keeper pricing, 1-tx ETH or USDG execution, early cash-outs, expiry exercise, and real USDG staking yield.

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
      <img src="./public/plates/routing-hub.jpeg" alt="4663 Clearing, Staking & MCP Routing Hub" width="100%" /><br/>
      <sub><strong>04 · 4663 CLEARING &amp; MCP HUB</strong> — Live quotes, 75% USDG staking yield &amp; keyless JSON-RPC</sub>
    </td>
  </tr>
</table>

---

## Core Mechanics (Direct Vault vs. Uniswap V3)

Slips are standard ERC-20 tokens in your wallet, but expiring options behave differently from perpetual spot tokens. Slips Market separates primary option pricing from optional external DEX distribution:

| Venue | How It Works | Why / When to Use It |
| --- | --- | --- |
| **Slips Market (`SlipsVault`)** — *Primary Venue* | Buy with USDG or 1-tx ETH (`SwapRouter02`), cash out early (`4%` spread, `15m` cooldown), or exercise ITM at expiry directly against `SlipsVault`. | Always tracks live `4663` stock prices and time decay via the on-chain keeper, preventing stale AMM arbitrage and guaranteeing 100% solvent USDG payouts. |
| **Standard Slip/USDG AMM Pool** — *Not Default* | Two-sided 50/50 Slip + USDG constant-product pool on a DEX. | Avoided by design: stale AMM prices get arbitraged whenever NVDA/TSLA/MSTR move, and two-sided LPs lose 100% of USDG if an option expires OTM at `$0`. |
| **Single-Sided Uniswap V3 Asks** — *Optional* | Holders or Mode B minters deposit **only slip tokens** into a concentrated V3 range above current price (zero USDG LP deposited). | Enables secondary discovery on Uniswap V3 &amp; external DEXs with zero USDG LP risk while `SlipsVault` acts as the guaranteed cash-out and expiry floor. |

### Dual-Mode Collateral Isolation & Yield

- **Mode A (Canonical Vault LP):** Retail buys execute directly against `SlipsVault` with capped ~3x spreads so 100% of maximum USDG payout is reserved on-chain.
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

## Verified `4663` Contract Registry

All core v2 contracts and all 5 canonical `OptionSlipERC20` tokens are deployed on **Robinhood Chain (`4663`)** (`RPC: https://rpc.mainnet.chain.robinhood.com`) and verified **8/8 Exact Match** on Sourcify &amp; Blockscout:

### Core Protocol Contracts

| Contract | Address | Role |
| --- | --- | --- |
| `SlipsFactory` | [`0x65c2e96A2d3CcF992572116DBe8607eab77b98fC`](https://robinhoodchain.blockscout.com/address/0x65c2e96A2d3CcF992572116DBe8607eab77b98fC) | Deploys canonical and permissionless Mode B `OptionSlipERC20` tranches |
| `SlipsVault` | [`0x4d238c5832E63618b592BF491314d6571f1D9570`](https://robinhoodchain.blockscout.com/address/0x4d238c5832E63618b592BF491314d6571f1D9570) | Holds LP USDG reserves, isolated writer collateral, 1-tx ETH buys, early cash-outs, and expiry payouts |
| `SlipsStaking` | [`0x13cA0dD3457F0E7FaB506DD8DCE5270496eb35e2`](https://robinhoodchain.blockscout.com/address/0x13cA0dD3457F0E7FaB506DD8DCE5270496eb35e2) | Streams 75% of protocol fees in real USDG and enforces `1M / 5M / 10M` fee discounts |
| `USDG` (6 dec) | [`0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168`](https://robinhoodchain.blockscout.com/address/0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168) | Settlement stablecoin for reserves, collateral, and yield |
| `WETH` (18 dec) | [`0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73`](https://robinhoodchain.blockscout.com/address/0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73) | Auto-routed via `SwapRouter02` for 1-tx ETH buys |
| `SwapRouter02` | [`0xCaf681a66D020601342297493863E78C959E5cb2`](https://robinhoodchain.blockscout.com/address/0xCaf681a66D020601342297493863E78C959E5cb2) | 0.01% WETH/USDG swap router used by `buySlipsWithEth` |

### Canonical `OptionSlipERC20` Tokens

| Ticker | Side | Token Contract (Blockscout) | Tranche ID |
| --- | --- | --- | --- |
| `cNVDA-142C` | Call | [`0xE91854e3e24d6D9bFbA0c7342D911c0e74eaa022`](https://robinhoodchain.blockscout.com/address/0xE91854e3e24d6D9bFbA0c7342D911c0e74eaa022) | `0xc9a780e9061478797a2f1cb4998c4dcb244d3e574b404ec5c55312b38ffc4a9f` |
| `pNVDA-130P` | Put | [`0x1A484BAf740f53AF6c16785c40C04B1bD689C7f4`](https://robinhoodchain.blockscout.com/address/0x1A484BAf740f53AF6c16785c40C04B1bD689C7f4) | `0x8c2e09734c8b8cf1dc386bc0399db443d0591ee7a9105d2265e2c4110841f890` |
| `cTSLA-395C` | Call | [`0xCAfeDbad2C14a1e936D321d33C5633E97F066Eb1`](https://robinhoodchain.blockscout.com/address/0xCAfeDbad2C14a1e936D321d33C5633E97F066Eb1) | `0x31d48caacfdb312c927495bc0c1939db3b3d62b8ea7ed08836f673f80e5418a3` |
| `pTSLA-360P` | Put | [`0x0b3B0feDBd84A4Ad5222c79B9B2Df1c9b7709E53`](https://robinhoodchain.blockscout.com/address/0x0b3B0feDBd84A4Ad5222c79B9B2Df1c9b7709E53) | `0xd8ba62b71df112f769836942db76d5e6ca54d834fc7a2175a2eb1739b3dd5b0d` |
| `cMSTR-64C` | Call | [`0xcaad4CB942A7f429580Cc3Dc28d8ae3935D5fd1E`](https://robinhoodchain.blockscout.com/address/0xcaad4CB942A7f429580Cc3Dc28d8ae3935D5fd1E) | `0x86069fb3f3f9e7cfbbf008962ef03171278d2ad179b1ec891844fb12fba74cc` |

---

## Local Development & Foundry Tests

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

### Smart Contracts (Foundry)

```bash
cd contracts
forge build
forge test
```

```text
├── contracts/          # Foundry Solidity v2 contracts, deployment scripts & unit/fork tests
├── public/             # Pixel-brutalist SVG banner & isometric voxel plates
└── src/
    ├── app/            # Next.js App Router pages (/, /desk, /stake, /docs) & API routes
    ├── components/     # Daylight pixel-brutalist UI, trade drawer, wallet picker & docs
    └── lib/            # Compiled v2 ABIs, Black-Scholes pricer, 4663 adapter & EIP-6963 client
```
