[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/zlin101/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/zlin101/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Built for the make.fun bounty: https://make.fun/bounty/token-radar-01

# Token Radar: the pre-token board

Token Radar answers one question: among the protocols that have no token yet, which ones look
like the biggest launches, and what would a farmer actually do about each of them? It reads a
frozen snapshot of the protocol universe, scores every protocol with no token on record, ranks
the strongest 226 by an implied value, and pairs each row with a concrete farm plan. The board
is a static page: it sorts, filters, and opens a detail view for every row, and it recomputes
every number from the snapshot figures so the page and the data agree.

## What goes in

The input is a single frozen file, `snapshot.json`, fetched once from DefiLlama's public
protocol index. It holds 758 protocols at or above $5,000,000 of TVL, each with a slug, a name,
a category, the chains it runs on, its TVL, its seven-day TVL change, its token's market cap
when it has one, the day it was first listed, and its token's CoinGecko id and ticker when it
has one.

Forty of those protocols sit on the watchlist: at least $50,000,000 of TVL, no token on record,
not a versioned pool, and not a wrapped, staked, or bridged product of something else. The
watchlist is a floor, not a ceiling. The board carries all forty, then adds the strongest
pre-token protocols below the floor, by TVL, until it holds 226 rows. The 24 protocols whose
token already trades are set aside in their own view, shown with their real market caps instead
of a model number, because a price that exists beats a price that is guessed.

## The value model: radar-2

Implied value is one function of the snapshot's own figures, applied the same way to every row.
No protocol name is ever special-cased. The formula is:

    implied = round(TVL x 0.30 x growth x maturity x breadth x dominance)

Each factor has a job:

- **Base, 0.30.** A token launch is worth a fraction of the value already locked in the
  protocol, so the starting point is thirty percent of TVL.
- **Growth.** The seven-day TVL change, pinned to the range -50% to +150%, feeds a multiplier
  of `1 + change / 100 x 0.6`. A protocol growing fast is worth more than one the same size
  standing still; a shrinking one is worth less.
- **Maturity.** Age is the time since the protocol was first listed, the best record of how
  long it has run with no token. The multiplier runs from 0.65 for a brand-new protocol to 1.00
  at three years, so a protocol that has survived a long time without launching counts for more
  than one that appeared last month. A missing listing date is read as 300 days.
- **Breadth.** One plus 0.04 for each extra chain, up to four extra chains. A protocol live on
  more chains reaches more farmers.
- **Dominance.** One plus up to 0.25 for the protocol's share of its own category's TVL, capped
  at a 40% share. Leading a category counts; the cap keeps a single giant from swallowing the
  scale.

The result is rounded to whole dollars and never below $1. Ranks run 1 to 226, and implied value
never rises as the rank falls: the board is a ranking, not a list.

## Momentum: a separate gauge

Momentum is deliberately not part of implied value. It reads the same seven-day change a second
time, rescaled to a 0..100 index: a 50% fall reads 0, a flat week reads 25, a 50% rise reads 50,
a 100% rise reads 75, and a 150% rise reads 100, with moves beyond that window pinned to its
ends. A missing reading stays missing instead of pretending to be flat.

The index is grouped into five bands: surging past +25%, climbing past +5%, flat within 5%
either way, fading past -5%, and no data. In this snapshot the board splits 7 surging, 18
climbing, 93 flat, 106 fading, and 2 with no reading. The dashboard shows the band and the
index on every row, sorts by the index, filters by band, and explains the band on the detail
view. Momentum says which rows are hot; it never rewrites the ranking.

## Farm plans

Every row carries seven steps, each an action with a cost and a time. The steps are derived
from the protocol's own record, never from a hand-written list of names:

- The category picks the action: lending protocols get a supply-and-borrow pair, exchanges get
  liquidity and a swap, vaults get a deposit and a move, bridges get a two-way crossing, and so
  on through eighteen category families, with a plain deposit as the fallback.
- TVL picks the capital: $250 for protocols over $5B, $150 over $1B, $100 over $100M, $50 below
  that. The second step always uses a fifth of the capital, at least $10.
- Age picks the hold: 60 days for protocols younger than six months, 45 days under a year,
  30 days beyond that, so a younger protocol gets a longer qualifying window.

The remaining steps are the same for every row on purpose: a fresh wallet kept apart from other
funds, one qualifying action a week, a check of the protocol's own rewards page before
withdrawing, and a written log of the wallet, the dates, and every transaction. Each step is
between 20 and 600 characters, costs and gas included.

## Running it

The program needs Node 22 and nothing else: standard library only, no packages, no network.

    mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json

It reads the snapshot, writes `board.json` (the ranked rows), `data.js` (the dashboard's whole
dataset as one script), copies `dashboard/` and `screenshots/` into the output, and writes
`dossier.json` last, built with the vendored make.fun library. Run it twice into two directories
and the outputs are byte-identical: no clock, no randomness, no absolute paths in anything it
writes. Outside the grader's container, `MAKEFUN_OUTPUT_DIR` stands in for `/output`; inside
it, the program reads `/input/snapshot.json` and writes `/output` by default.

## The dashboard

`dashboard/` is three files and nothing else: `index.html`, `app.css`, and `app.js`, 39,038
bytes together. It loads `data.js` from beside it and needs no network, no framework, and no
fetch.

- The board: 226 rows, strongest implied value first, with rank, TVL, seven-day change,
  momentum badge, age, implied value, and a watchlist-or-early pill on every row.
- Search by name, slug, category, or chain; filter by category and by momentum band; sort by
  rank, name, TVL, seven-day change, momentum, or age.
- A detail view for every row: the model's inputs and multipliers, a recompute check that
  re-derives the implied value from the snapshot figures and compares it with the board's
  number, the momentum band explained in one sentence, and the seven-step farm plan.
- A live-token view: the 24 protocols whose token already trades, with market caps, kept apart
  from the ranking.
- A model panel that states the formula in full and reports its own check: 226 of 226 rows
  recompute to the board.

## Verification

- Two full runs into separate directories produce byte-identical output (`diff -r` clean).
- The board holds 226 rows; ranks are exactly 1..226; implied values fall from $918,019,405 to
  $919,176 and never rise with rank; all 40 watchlist slugs are present; every row carries 7
  farm steps of 110-184 characters each.
- Momentum scores recompute cleanly for all 226 rows, and the band counts in the dashboard
  match the board.
- The dashboard is 3 files, 39,038 bytes, with no `http` or `https` string anywhere in it.
- The dossier is 636,111 bytes, at most the 1,572,864-byte cap, and byte-identical to an
  independent rebuild with the vendored `buildDossier`.
- The three screenshots are real renders of the dashboard in headless Chromium: the board, a
  protocol detail view, and a filtered view, each under the 512 KiB cap.

## Limits, stated plainly

Implied value is a model, not a promise: it says what a token would be worth if the protocol's
record stayed as it is. A protocol recording no token is DefiLlama's record, not proof it has
none, and nothing here says a token is coming at all. The farm plans describe what a farmer
would do, not what anyone should do: capital at risk, gas, and time are stated on every step so
the reader can judge for themselves.
