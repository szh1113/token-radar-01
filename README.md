# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/szh1113/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/szh1113/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: it reads a frozen snapshot of the protocol universe, ranks every
pre-token protocol by an implied token value, and hands each one a concrete farm plan.

The board ranks all 198 rankable pre-token protocols in the snapshot — the 40 on the
watchlist plus every other pre-token protocol the rankable rule keeps, above and below
the floor. A protocol is rankable when it records no token and is not a wrapped, staked
or bridged product of a token that already trades, not an exchange, and its name carries
no version marker. The value model is `radar-3.0`: for each category, the base multiple is the median
market-cap-to-TVL ratio of the live-token protocols in that category (the global median
when a category has fewer than 3 live peers), clamped to [0.05, 5]; the implied value is
TVL x peer multiple x growth x maturity x chain breadth, all from the snapshot's own
figures. No protocol name is ever special-cased. Each protocol gets a seven-step farm
plan with a cost and a time per step, ending in a risk check for its own family; the
detail view shows the live-token comparables behind its multiple — the same peer set the
multiple comes from, with a global fallback when the category has no qualifying peer.
The dashboard is a static page — a sortable, filterable board, a detail view with the model's breakdown and a full farm
plan per protocol, and a separate Live-token tab for the tokens that already trade.

## Run it

Requires Node.js 22.18 or later. No install, no network: `main.ts` uses the standard
library only.

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

That writes `out/board.json` (the ranked board), `out/data.js` (the dashboard's
dataset), `out/dashboard/` and `out/screenshots/` (copied from this repository), and
`out/dossier.json` (the dossier `buildDossier` writes from them). The dashboard opens
from `out/dashboard/index.html` and reads `out/data.js` beside it.

## Layout

- `main.ts` — the entrypoint: reads the snapshot, validates the board, writes the outputs.
- `lib/model.ts` — the `radar-3.0` model, the farm plans, and the dashboard dataset.
- `vendor/makefun-board.ts` — make.fun's dossier library (the kit's own file).
- `dashboard/` — the static page: `index.html`, `app.css`, `app.js`.
- `screenshots/` — the board, a detail view, and a filtered view.

Built for [make.fun](https://make.fun/bounty/token-radar-01) — the token-radar-01 bounty.
