# ThesisGuard

**Long Tail · AI Agents** — manual TA devil's advocate & trade journal. Zero LLM technical analysis: the model may only argue from a deterministic CoinGecko evidence packet with citation checks.

## Quick start

```bash
cp .env.example .env.local
# COINGECKO_API_KEY=…  (optional LLM_* for memo)
npm install
npm run dev
npm test
npm run check-secrets
```

Journal entries live in gitignored `data/journal.json`.

Sizing is deterministic: `notional = equity * riskPct / (abs(entry - invalidation) / entry)`, with `riskPct` as a fraction of equity (the form collects risk percent and divides by 100). Jupiter price impact and 8h funding, times three prints, are attached when those sources return. Without `LLM_API_KEY`, rules, sizing, and the journal still run. With a key, the model may only write an adversarial memo from the packet. The citation checker rejects any number that is not in the cited evidence, retries once, then fails closed and withholds the memo.

## How CoinGecko API is used

| Endpoint | Why |
| --- | --- |
| `/simple/price` | Spot + 24h change |
| `/derivatives` | Funding + OI; cross-sectional OI percentile |
| `/insights` | CoinGecko AI coin insights (quoted, not invented) |
| `/onchain/networks/solana/tokens/{mint}` | Onchain price, reserve, volume |
| `/onchain/networks/solana/tokens/{mint}/info` | Security, holders, categories when present |
| `/onchain/.../top_holders` | Concentration |
| `/onchain/.../pools` + `/trades` | Liquidity + buy/sell imbalance |
| `/onchain/wallets/{address}/pnl` | Journal PnL attach |
| `/onchain/networks/solana/wallets/{address}/trades` | Wallet trades |

## How Solana is used

- Phantom / Solflare connect
- Solana mint/token onchain analytics via CoinGecko
- Wallet PnL & trades for the journal

## Demo script (< 3 min)

1. Enter SOL long thesis with entry/invalidation/risk %.
2. Run stress-test → show sizing (code) + rule-based counterpoints.
3. Show evidence ids; if LLM key set, show citation-linked memo.
4. Open journal entry; optionally attach wallet PnL.

## Screenshots

Add 2–4 captures under `docs/` before submission:

- `docs/01-thesis-form.png`
- `docs/02-rules-and-sizing.png`
- `docs/03-evidence-memo.png`
- `docs/04-journal.png`
