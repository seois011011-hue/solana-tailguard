# TAILGUARD — Solana Long-Tail Pool Risk & Autonomous Policy Agent

Real-time **Solana long-tail token risk intelligence terminal + autonomous dry-run policy agent**, powered by **CoinGecko / GeckoTerminal market telemetry** cross-verified against **live Solana Mainnet RPC (`getAccountInfo` `jsonParsed` SPL & Token-2022 state)** and **read-only Jupiter quote depth checks**.

Built from scratch starting **December 5, 2026** for the **Superteam x CoinGecko: Long Tail Hackathon** (**AI Agents** & **Analytics, Data & Media** tracks).

- **Live Web Terminal:** https://seois011011-hue.github.io/solana-tailguard/
- **HD Walkthrough Video (1080p, 50s):** https://youtu.be/kV5s7YS5LZ8 (source file: [`demo/tailguard-demo.mp4`](./demo/tailguard-demo.mp4) & Release `v1.0.0`)

> **Data by CoinGecko API** — Every market-data screen and CLI report visibly credits [CoinGecko API](https://www.coingecko.com/en/api).

---

## Screenshots

![TailGuard Overview](./docs/screenshots/01-overview.png)
![Live Token-2022 On-Chain Inspector & Risk Radar](./docs/screenshots/02-live-pools.png)
![Autonomous Agent CLI & Automated Tests](./docs/screenshots/03-token2022-agent.png)

---

## How CoinGecko API is Used

- **Market Benchmarks (`src/coingecko.mjs`):** Fetches live Solana USD pricing (`api/v3/simple/price`) for SOL/USDC benchmarks alongside CoinGecko / GeckoTerminal Solana on-chain feeds.
- **Long-Tail Pool Discovery (`src/coingecko.mjs`):** Queries `onchain/networks/solana/trending_pools`, `onchain/networks/solana/new_pools`, `onchain/networks/solana/tokens/{mint}/info`, and `onchain/networks/solana/tokens/{mint}/pools` (`include=base_token,quote_token,dex`) with 45-second TTL caching, optional runtime `x-cg-demo-api-key` / `x-cg-pro-api-key` support (never committed), and a clearly labeled fallback snapshot when rate-limited.
- **Microstructure Risk Signals (`src/scoring.mjs`):** Derives `FDV / Liquidity` overhang (`> 60x` / `> 200x`), 24h wash-trade churn (`Vol / Reserve`), top-10 holder concentration (`>= 50%`), one-sided orderflow imbalance, and off-chain vs on-chain authority drift.
- **Attribution:** Every web panel and CLI output displays **"Data by CoinGecko API"** linked to CoinGecko API.

---

## How Solana is Used

- **Live On-Chain Mint & Token-2022 Verification (`src/solana-rpc.mjs`):** Calls Solana Mainnet JSON-RPC (`getAccountInfo` with `jsonParsed` encoding across multi-RPC failover) directly for every audited mint, inspecting `mintAuthority`, `freezeAuthority`, and **Token-2022 (`TokenzQd...`) extensions** (`permanentDelegate`, `transferHook`, `transferFeeConfig`, `defaultAccountState`, `confidentialTransferMint`, `mintCloseAuthority`).
- **Execution Safety & Slippage Guardrails (`src/solana-rpc.mjs`):** Performs read-only **Jupiter quote API** depth/price-impact checks so the autonomous policy agent (`agent/tailguard-agent.mjs`) outputs deterministic verdicts (`PASS_CANDIDATE`, `HOLD_WATCH`, `REJECT_RISK`) before a wallet signs any swap.

---

## Why TailGuard?

Long-tail Solana pools move faster than static blocklists. Tokens with identical names can hide:
- Active `mintAuthority` or `freezeAuthority` accounts contradicted by stale caches
- **Token-2022 (`TokenzQd...`) dangerous extensions**: `permanentDelegate` (arbitrary holder debit/burn), `transferHook` (external swap-time program call), `transferFeeConfig`, or `defaultAccountState`
- Extreme `FDV / Liquidity` overhang (`> 60x` / `> 200x`), wash-trade turnover spikes (`24h Vol / Reserve`), Top-10 holder concentration (`>= 50%`), or one-sided honeypot orderflow

TailGuard combines **CoinGecko's Solana pool, holder distribution, and price endpoints** with **direct live Solana RPC verification** in one zero-build-dependency codebase shared by both an interactive Web Terminal and an autonomous Node.js CLI agent.

---

## Architecture

| Component | Path | Responsibility |
|---|---|---|
| **Risk & Policy Engine** | `src/scoring.mjs` | Pure deterministic scoring (`0–100`), anomaly & Token-2022 flags, off-chain vs on-chain authority mismatch checks, and configurable autonomous agent verdicts (`PASS_CANDIDATE`, `HOLD_WATCH`, `REJECT_RISK`) |
| **CoinGecko Client** | `src/coingecko.mjs` | Fetches CoinGecko `simple/price` + GeckoTerminal `trending_pools`, `new_pools`, `tokens/{mint}/info`, `tokens/{mint}/pools` with 45s TTL caching, optional runtime Demo/Pro key headers (`x-cg-demo-api-key` / `x-cg-pro-api-key`), and labeled fallback snapshot |
| **Solana On-Chain Inspector** | `src/solana-rpc.mjs` | Direct `getAccountInfo` (`jsonParsed`) across SPL & Token-2022 mints with multi-RPC fallback plus read-only Jupiter quote price-impact checks |
| **Autonomous Agent CLI** | `agent/tailguard-agent.mjs` | Scans trending/new pools or specific mints, runs on-chain verification + policy filtering, emits Markdown/JSON triage reports |
| **Web Terminal UI** | `index.html`, `styles.css`, `app.js` | Live ticker, 5-axis SVG Risk Radar, sortable matrix, Token-2022 extension inspector, real-time policy drawer, JSON export |
| **Unit Tests** | `tests/engine.test.mjs` | Native `node:test` coverage for mint/freeze authority, Token-2022 extensions, FDV/Liq, wash churn, concentration, and policy thresholds |

---

## Quick Start

### 1. Run Unit Tests (Node 20+, Zero External Dependencies)
```bash
node --test tests/engine.test.mjs
```

### 2. Run the Autonomous Agent CLI
```bash
# Scan live trending Solana long-tail pools against default risk guardrails
node agent/tailguard-agent.mjs --mode trending --limit 5

# Strict scan for new Solana pool launches
node agent/tailguard-agent.mjs --mode new --limit 5 --min-liq 50000 --max-top10 35

# Audit a specific mint (e.g., Token-2022 PYUSD or SPL BONK)
node agent/tailguard-agent.mjs --mint 2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo
```

### 3. Launch the Interactive Web Terminal
```bash
python -m http.server 8080
```
Open `http://127.0.0.1:8080/`. Optional CoinGecko Demo/Pro API keys or custom Solana RPC URLs can be entered in the **API / RPC** modal (stored strictly in session memory — never written to disk or committed).

---

## Security & Privacy Notes

- Strictly read-only: the agent never requests, stores, or signs with wallet private keys.
- Zero committed API keys or credentials (`.env` is gitignored; `.env.example` holds blanks only).
- MIT License — attribution: **Data by CoinGecko API**.
