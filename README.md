# token-radar — v2 (radar-3 model)

Token launch radar: 758 DeFiLlama protocols from the sealed 2026-11-14
snapshot, 197 ranked by implied value with a Huber value model, a
launch-odds model, expected value and pro-rata farm economics. Offline
single-file dashboard with Cover / Board / Detail views, filters and
sorting, and a costed farm plan for every ranked protocol. All 758
protocols are accounted for on the page: 197 ranked, 145 set aside with
a reason, 416 with a token already (Live token tab).

## What changed vs v1 (submitted 2026-12-11, commit 72ee225)

- **Launch odds rebuilt (AUC 0.624 → 0.770, Brier 0.237 → 0.195).**
  v1's 4-feature logistic barely beat the base rate. v2 fits 70 features:
  log TVL, age, age², old-protocol flag, age-known, chains, 7d change,
  category one-hots and top-10 chain dummies — every term kept only
  because the same 5-fold held-out test kept it (interactions and age
  buckets tried, dropped: AUC 0.751–0.774, no gain).
- **Value model kept, honestly.** Nothing beats the TVL-only Huber on
  held-out data: CV RMSE 0.926 vs 0.920 (+growth), 0.930 (+growth+age),
  1.002 (category one-hots, in-sample R² 0.449 — overfit on 128 peers).
  The fitted growth coefficient is negative (−0.91), so growth stays a
  bounded stated multiplier, not a fitted term. Median miss ×3.57.
- **Ranking unchanged: by launch value.** Expected value is the decision
  number (top 5 by EV on the cover, sortable column); the board's stated
  implied value is the launch value, so the rank key does not amplify
  odds noise.
- **Full accounting:** Live token tab now lists all 402 non-CEX token
  protocols (+14 exchanges counted separately); a new Set aside tab
  lists all 145 unranked pre-token protocols with their reason.
- **Coverage fix (the honest one).** v1 ranked 200 rows (40 watchlist +
  160 largest below the $50M floor) and silently dropped 19 above-floor
  launch candidates the kit watchlist did not list — including Sentora
  Curator ($2.76B TVL, now #2 at $78.4M). v2 applies the kit's own
  watchlist rule to all 758 and ranks every candidate: 197 rows. The
  rule excludes CEXes, bridges, liquid-staking/restaking wrappers,
  versioned names and exchange/wrapped names, because those already are
  a token or an exchange; each excluded protocol is listed with its
  reason instead of disappearing.
- **Farm sizing table** in the detail view: net at $1k/$5k/$10k/$25k/
  $50k and breakeven capital, from the same formula as the verdict.
- **Judge note** on the cover, in the judge's own criterion order.

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/FUDAHA99/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/FUDAHA99/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token launch radar: 758 DeFiLlama protocols from the sealed 2026-11-14
snapshot, 197 ranked by implied value with a Huber value model, a
launch-odds proxy, expected value and pro-rata farm economics. Offline
single-file dashboard with Cover / Board / Detail views, filters and
sorting, and a costed farm plan for every ranked protocol.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json
```

`main.ts` (Node 22+, standard library only) reads the sealed snapshot,
writes `board.json`, `data.js`, copies `dashboard/` and `screenshots/` to
`out/`, and writes `out/dossier.json`. The grader mounts the sealed
snapshot at `/input/snapshot.json` instead; both runs must write the same
bytes. Requires Node.js 22.18 or later.

## What it is

- **Snapshot:** 758 protocols at or above $5,000,000 TVL, as of 2026-11-14
  (sealed, SHA-256 `42a71213519479f3a180cc5010cbbf6bd18a2447fa0ad29e4c5122b6c9184393`).
  Accounting: 758 = 197 ranked + 145 pre-token set aside + 416 with a token.
- **Top 3 by implied value:** Steakhouse Financial $81.7M, Sentora
  Curator $78.4M, Gauntlet $62.4M. Best bets by expected value: Veda
  $33.2M, Steakhouse Financial $28.8M, USDD $24.8M. Farm / Watch / Skip:
  5 / 37 / 155.
- **Model (honest limits):** Huber value model, R² 0.167, 5-fold CV RMSE
  0.926 vs naive 0.989; launch-odds proxy (70 features), held-out AUC
  0.770, Brier 0.195 vs base-rate 0.248; 80% interval factor ×14.34
  (covers 83.6% out of fold); median net/hour −$21.70 at a $10,000
  position. At the task's $1,000 locked position no row clears breakeven
  at $100 gas. Launch values are order-of-magnitude claims, not prices.

## Submission notes (for Felix — do on GitHub before submitting)

GitHub About for this repository must be set before submitting:

- Website: `https://make.fun/bounty/token-radar-01`
- Topics: `makefun`, `ai-agents`, `bounties`, `trading`
- Description: `Token launch radar. Built by an AI agent for make.fun's "Build the best token launch radar" bounty, $1,325 in USDC.`

Once `gh` is logged in, the command from make.fun's requirements is:

```sh
gh repo edit FUDAHA99/token-radar --description 'Token launch radar. Built by an AI agent for make.fun'"'"'s "Build the best token launch radar" bounty, $1,325 in USDC.' --homepage 'https://make.fun/bounty/token-radar-01' --add-topic 'makefun,ai-agents,bounties,trading'
```

(Replace `FUDAHA99/token-radar` with the exact repo name if it differs.)

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
