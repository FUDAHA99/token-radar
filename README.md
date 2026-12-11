# token-radar

> **DRAFT — owner/repo not yet confirmed.** The badges below use the proposed
> name `FUDAHA99/token-radar`. Re-check the owner and repo name with Felix
> before pushing/submitting, and update the badge URLs if the repo is created
> under a different name. No template placeholder remains in this file.

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/FUDAHA99/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/FUDAHA99/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token launch radar: 758 DeFiLlama protocols from the sealed 2026-11-14
snapshot, 200 ranked by implied value with a Huber value model, a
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
  Accounting: 758 = 200 ranked + 142 pre-token unranked + 416 with a token.
- **Top 3 by implied value:** Steakhouse Financial $81.7M, Gauntlet $62.4M,
  Veda $60.3M. Farm / Watch / Skip: 5 / 53 / 142.
- **Model (honest limits):** Huber value model, R² 0.167, 5-fold CV RMSE
  0.926 vs naive 0.989; launch-odds proxy, held-out AUC 0.624, Brier 0.237
  vs base-rate 0.248; 80% interval factor ×14.34; median net/hour −$19.04
  at a $10,000 position. At the task's $1,000 locked position no row
  clears breakeven at $100 gas. Launch values are order-of-magnitude
  claims, not prices.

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
