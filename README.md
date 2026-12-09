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

## How CoinGecko API is used

| Endpoint | Why |
| --- | --- |
| `/simple/price` | Spot + 24h change |
| `/derivatives` | Funding + OI; cross-sectional OI percentile |
| `/insights` | CoinGecko AI coin insights (quoted, not invented) |
| `/onchain/networks/solana/tokens/{mint}/info` | Security / GT metadata |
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
