# Slips Market

**Mint stock options and trade them as slips.**

Fractional ERC-20 stock option slips on **Robinhood Chain (`4663`)**. One stock option share mints into **1,000 standard ERC-20 slips** backed by 100% solvent USDG reserves, live Black-Scholes keeper pricing, 1-tx ETH or USDG execution, and real USDG staking yield.

- **Live App:** [https://www.slipsmarket.xyz](https://www.slipsmarket.xyz)
- **Docs:** [https://www.slipsmarket.xyz/docs](https://www.slipsmarket.xyz/docs)
- **Network:** Robinhood Chain (`Chain ID: 4663`)
- **RPC:** `https://rpc.mainnet.chain.robinhood.com`
- **Explorer:** [https://robinhoodchain.blockscout.com](https://robinhoodchain.blockscout.com)

---

## Verified v2 Contracts (Chain `4663`)

All core protocol contracts and canonical option slip tokens are live and Sourcify-verified on Robinhood Chain (`4663`):

| Contract | Address | Role |
| --- | --- | --- |
| `SlipsFactory` | `0x65c2e96A2d3CcF992572116DBe8607eab77b98fC` | Deploys canonical and permissionless Mode B `OptionSlipERC20` tranches |
| `SlipsVault` | `0x4d238c5832E63618b592BF491314d6571f1D9570` | Holds LP USDG reserves, isolated writer collateral, 1-tx ETH buys, early cash-outs, and expiry payouts |
| `SlipsStaking` | `0x13cA0dD3457F0E7FaB506DD8DCE5270496eb35e2` | Streams 75% of protocol fees in real USDG (zero lockup) and enforces `1M / 5M / 10M` fee discounts (`15% / 30% / 50%`) |
| `USDG` (6 dec) | `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` | Settlement stablecoin for reserves, collateral, and yield |
| `WETH` (18 dec) | `0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73` | Auto-routed through `SwapRouter02` for 1-tx ETH buys |
| `SwapRouter02` | `0xCaf681a66D020601342297493863E78C959E5cb2` | 0.01% WETH/USDG swap router used by `buySlipsWithEth` |

### Canonical `OptionSlipERC20` Tranches

| Ticker | Side | Token Address | Tranche ID |
| --- | --- | --- | --- |
| `cNVDA-142C` | Call | `0xE91854e3e24d6D9bFbA0c7342D911c0e74eaa022` | `0xc9a780e9061478797a2f1cb4998c4dcb244d3e574b404ec5c55312b38ffc4a9f` |
| `pNVDA-130P` | Put | `0x1A484BAf740f53AF6c16785c40C04B1bD689C7f4` | `0x8c2e09734c8b8cf1dc386bc0399db443d0591ee7a9105d2265e2c4110841f890` |
| `cTSLA-395C` | Call | `0xCAfeDbad2C14a1e936D321d33C5633E97F066Eb1` | `0x31d48caacfdb312c927495bc0c1939db3b3d62b8ea7ed08836f673f80e5418a3` |
| `pTSLA-360P` | Put | `0x0b3B0feDBd84A4Ad5222c79B9B2Df1c9b7709E53` | `0xd8ba62b71df112f769836942db76d5e6ca54d834fc7a2175a2eb1739b3dd5b0d` |
| `cMSTR-64C` | Call | `0xcaad4CB942A7f429580Cc3Dc28d8ae3935D5fd1E` | `0x86069fb3f3f9e7cfbbf008962ef03171278d2ad179b1ec891844fb12fba74cc` |

---

## Protocol Architecture

- **Fractional ERC-20 Slips (`1 share = 1,000 slips`):** Each tranche deploys a zero-tax OpenZeppelin ERC-20 (`OptionSlipERC20`) keyed deterministically by `(underlying, isCall, strikeE8, expiry)`.
- **Dual-Mode Collateral Isolation:**
  - **Mode A (Canonical Vault LP):** Retail buys execute directly against `SlipsVault` in USDG or 1-tx ETH at live keeper-refreshed Black-Scholes quotes with capped ~3x spreads so 100% of maximum USDG payout is reserved on-chain.
  - **Mode B (Permissionless Writer-Backed Strikes):** Anyone can deploy custom strikes via `SlipsFactory.createTranche`, minting slips against 100% isolated writer USDG collateral without touching shared canonical LP, and earning **25%** of all USDG fees on that strike.
- **v2 Security Guardrails:**
  - `vaultEnabled` canonical LP isolation
  - `35%` per-tranche LP utilization cap (`maxTrancheUtilizationBps`)
  - `$50` single-buy cap enforced dynamically via `maxBuyableUsdg(trancheId)`
  - `4%` early cash-out spread + `15-minute` post-buy exit cooldown (`cashOutCooldown`, `lastBuyTimestamp`)
  - Automated keeper quote staleness cutoff (`maxQuoteAge`)
- **Real USDG Staking Yield:** `75%` of all protocol fees flow to `SlipsStaking` in 6-decimal USDG, paired with automatic `1M` (`15%`), `5M` (`30%`), and `10M` (`50%`) trading fee discounts.
- **Agent & API Surface:** Live REST endpoints (`/api/chain-status`, `/api/markets`, `/api/quote`, `/api/staking`, `/api/proof.json`) and a keyless JSON-RPC 2.0 MCP server at `/api/mcp`.

---

## Repository Structure

```text
├── contracts/          # Foundry Solidity v2 contracts, deployment scripts, and unit/fork tests
├── public/             # Static visual plates and brand assets
└── src/
    ├── app/            # Next.js App Router pages (/, /desk, /stake, /docs) and API routes
    ├── components/     # Daylight pixel-brutalist UI, trade drawer, wallet picker, and docs
    └── lib/            # Compiled v2 ABIs, Black-Scholes pricer, 4663 adapter, EIP-6963 wallet client
```

---

## Local Development & Verification

### Frontend & API (Next.js 16 + TypeScript)

```bash
npm install
npm run dev
```

Run full static checks and production build:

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
