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

The journal lives in the browser and is mirrored to `data/journal.json` when that file can be written. A hosted demo does not depend on a writable disk.

Sizing is deterministic: `notional = equity * riskPct / (abs(entry - invalidation) / entry)`, with `riskPct` as a fraction of equity (the form collects risk percent and divides by 100). Jupiter price impact and 8h funding, times three prints, are attached when those sources return. Without `LLM_API_KEY`, rules, sizing, and the journal still run. With a key, the model may only write an adversarial memo from the packet. The citation checker rejects any number that is not in the cited evidence, retries once, then fails closed and withholds the memo.

## Host

Live app: https://thesis-guard-beta.vercel.app

The watch rechecks while the report is open. It pauses when the tab is hidden and stops when the tab closes. `COINGECKO_API_KEY` stays on the host. Set `LLM_API_KEY` and `LLM_MODEL` there only if you want the memo.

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

1. Tap **Crossed stop**. The long is entered at 500 with the stop at 400, so live spot is already through the invalidation.
2. Run guard. The verdict is Block, and **Sign the reduce** is on the report. Signing does not send the transaction. The memo appears only when a model key is set and the citation check passes.
3. Leave this with the agent. The watch rechecks about once a minute while this report is open. It pauses when the tab is hidden and stops when the tab closes. Check now. An unchanged market does not add a journal row.

## Screenshots

Add 2–4 captures under `docs/` before submission:

- `docs/01-thesis-form.png`
- `docs/02-rules-and-sizing.png`
- `docs/03-evidence-memo.png`
- `docs/04-journal.png`
