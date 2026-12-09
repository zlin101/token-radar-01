// Token Radar's model, version radar-2: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds the
// strongest pre-token protocols below that floor: the early rows the radar exists to find. A protocol
// is pre-token when its record carries no token (no market cap, no CoinGecko id, no symbol); the
// protocols whose token already trades are kept apart and shown with their market caps, never mixed
// into the ranked board.
//
// Implied value follows only from the snapshot's own figures, through five multipliers:
//
//   base        = tvl_usd x 0.30
//   growth      = clamp(change_7d, -50, 150) per cent; growthMult = 1 + growth/100 x 0.6
//   maturity    = 0.65 + min(age_days, 1095) / 1095 x 0.35 (age unknown: 300 days)
//   breadth     = 1 + 0.04 x min(chains - 1, 4): a protocol live on more chains reaches more farmers
//   dominance   = 1 + 0.25 x min(category share, 0.40) / 0.40: its share of its category's TVL
//   implied     = max(1, round(base x growthMult x maturity x breadth x dominance))
//
// Category share is the protocol's TVL over the summed TVL of every protocol in its category (or over
// the whole snapshot when it names none). No protocol name is ever special-cased: one function scores
// every row, and the dashboard recomputes each row from the same figures.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  chains_step: number;
  chains_max_extra: number;
  dominance_weight: number;
  dominance_cap: number;
}

export const MODEL: ModelConstants = {
  base_multiple: 0.3,
  growth_weight: 0.6,
  growth_floor: -50,
  growth_cap: 150,
  maturity_floor: 0.65,
  maturity_range: 0.35,
  maturity_days: 1095,
  unknown_age_days: 300,
  chains_step: 0.04,
  chains_max_extra: 4,
  dominance_weight: 0.25,
  dominance_cap: 0.4,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-2';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 260;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  momentum_score: number | null;
  momentum_band: MomentumBand;
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    chains_multiplier: number;
    dominance_multiplier: number;
    category_share: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  momentum_score: number | null;
  momentum_band: MomentumBand;
  growth_multiplier: number;
  maturity_multiplier: number;
  chains_multiplier: number;
  dominance_multiplier: number;
  category_share: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  momentum_counts: Record<string, number>;
  momentum_notes: Record<string, string>;
  total_tvl: number;
  category_totals: Record<string, number>;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The summed TVL of every protocol in each category, plus the snapshot's total TVL. */
export function categoryTotals(protocols: SnapshotProtocol[]): { byCategory: Map<string, number>; total: number } {
  const byCategory = new Map<string, number>();
  let total = 0;
  for (const p of protocols) {
    total += p.tvl_usd;
    const key = p.category ?? '';
    byCategory.set(key, (byCategory.get(key) ?? 0) + p.tvl_usd);
  }
  return { byCategory, total };
}

/** The five multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  totals: { byCategory: Map<string, number>; total: number },
): {
  implied: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  chainsMult: number;
  domMult: number;
  share: number;
  age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const extraChains = Math.min(Math.max(protocol.chains.length - 1, 0), model.chains_max_extra);
  const chainsMult = 1 + model.chains_step * extraChains;
  const categoryTotal = totals.byCategory.get(protocol.category ?? '') ?? totals.total;
  const share = categoryTotal > 0 ? protocol.tvl_usd / categoryTotal : 0;
  const domMult = 1 + model.dominance_weight * (Math.min(share, model.dominance_cap) / model.dominance_cap);
  const base = protocol.tvl_usd * model.base_multiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * chainsMult * domMult));
  return { implied, growthPct, growthMult, maturityMult, chainsMult, domMult, share, age };
}

/** The momentum bands, from the strongest weekly move to a missing reading. */
export const MOMENTUM_BANDS = ['SURGING', 'CLIMBING', 'FLAT', 'FADING', 'NO DATA'] as const;

/** One of the momentum bands. */
export type MomentumBand = (typeof MOMENTUM_BANDS)[number];

/**
 * A protocol's momentum index, 0 to 100, from its seven-day TVL change alone.
 *
 * The index is a straight rescaling of the weekly move: a 50% fall reads 0, a flat week reads 25,
 * a 50% rise reads 50, a 100% rise reads 75 and a 150% rise reads 100. Moves outside that window
 * are pinned to its ends, so one wild week cannot stretch the scale, and a missing reading stays
 * missing instead of pretending to be flat. The index is a direction gauge, not a second value
 * model: the ranking still comes from implied value, and momentum only says which rows are hot.
 */
export function momentumScore(change7d: number | null): number | null {
  if (change7d === null || !Number.isFinite(change7d)) return null;
  const pinned = Math.min(150, Math.max(-50, change7d));
  return Math.round(((pinned + 50) / 200) * 100);
}

/**
 * The band a protocol's seven-day change puts it in: surging past +25%, climbing past +5%,
 * flat within 5% either way, fading past -5%, and no data when the snapshot carries no reading.
 * The cut points are wide on purpose: a week of ordinary wobble should not flip a label.
 */
export function momentumBand(change7d: number | null): MomentumBand {
  if (change7d === null || !Number.isFinite(change7d)) return 'NO DATA';
  if (change7d >= 25) return 'SURGING';
  if (change7d >= 5) return 'CLIMBING';
  if (change7d > -5) return 'FLAT';
  return 'FADING';
}

/** One plain sentence per band, for the dashboard's detail view. */
export const MOMENTUM_NOTES: Record<MomentumBand, string> = {
  SURGING: 'TVL jumped more than a quarter in a week: farmers are piling in faster than the board expected.',
  CLIMBING: 'TVL is growing steadily this week: the protocol is gaining ground without a spike.',
  FLAT: 'TVL barely moved this week: the protocol is holding its size while the market decides.',
  FADING: 'TVL fell more than five percent this week: farmers are leaving faster than they arrive.',
  'NO DATA': 'The snapshot carries no seven-day reading for this protocol, so there is no momentum to show.',
};

/** How many board rows fall in each momentum band. */
export function momentumCounts(rows: Array<{ momentum_band: MomentumBand }>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const band of MOMENTUM_BANDS) counts[band] = 0;
  for (const row of rows) counts[row.momentum_band] = (counts[row.momentum_band] ?? 0) + 1;
  return counts;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const totals = categoryTotals(snapshot.protocols);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug in it, whether or not it is also early.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: pre-token protocols below the watchlist floor, by TVL, capped.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, model, totals);
    return { p, v };
  });
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    watchlist: snapshot.watchlist.includes(s.p.slug),
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    momentum_score: momentumScore(s.p.change_7d),
    momentum_band: momentumBand(s.p.change_7d),
    model: {
      base_multiple: model.base_multiple,
      growth_pct: s.v.growthPct,
      growth_multiplier: round4(s.v.growthMult),
      maturity_multiplier: round4(s.v.maturityMult),
      chains_multiplier: round4(s.v.chainsMult),
      dominance_multiplier: round4(s.v.domMult),
      category_share: round4(s.v.share),
      age_days: s.v.age,
    },
    farm_steps: farmSteps(s.p, s.v.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** One action template per category family, matched on the category string, never on a name. */
const ACTIONS: Array<{ match: RegExp; action: (name: string, capital: number, chain: string) => string; second: (name: string, capital: number, chain: string) => string }> = [
  {
    match: /lend|cdp|collateral/,
    action: (n, c, ch) => `Supply $${c} of USDC to ${n} on ${ch} and keep the position open.`,
    second: (n, c) => `Borrow $${Math.max(10, Math.round(c / 5))} against the supply position and repay it the same week to register borrowing activity.`,
  },
  {
    match: /dex/,
    action: (n, c, ch) => `Provide $${c} of liquidity to ${n}'s main pool on ${ch} and keep the position open.`,
    second: (n, c) => `Swap $${Math.max(10, Math.round(c / 5))} through the same pool on a second day so the activity spans more than one day.`,
  },
  {
    match: /yield|leveraged farm|aggregator/,
    action: (n, c, ch) => `Deposit $${c} of USDC into ${n}'s highest-TVL vault on ${ch} and keep the shares.`,
    second: (n, c) => `Move the position into a second vault of ${n} for one week, then move it back.`,
  },
  {
    match: /bridge/,
    action: (n, c, ch) => `Bridge $${c} of USDC to ${ch} through ${n} and use the bridged funds in its app.`,
    second: (n, c) => `Bridge a second, smaller amount of $${Math.max(10, Math.round(c / 5))} back to the origin chain to show two-way use.`,
  },
  {
    match: /stak|restak/,
    action: (n, c, ch) => `Stake $${c} of the chain's staking asset through ${n} on ${ch} and keep the receipt.`,
    second: (n) => `Claim or restake the staking rewards from ${n} once so the position compounds.`,
  },
  {
    match: /perpetual|derivative|options/,
    action: (n, c, ch) => `Deposit $${c} of USDC as margin on ${n} on ${ch} and open one small hedge.`,
    second: (n) => `Close the hedge on ${n} and open a fresh one the following week.`,
  },
  {
    match: /rwa/,
    action: (n, c, ch) => `Mint $${c} of the protocol's yield asset on ${ch} and hold it.`,
    second: () => `Hold the yield asset through one full distribution cycle before judging it.`,
  },
  {
    match: /prediction/,
    action: (n, c, ch) => `Fund $${c} and place one market position on ${n} on ${ch}.`,
    second: (n) => `Settle one market on ${n} and place a second position in a different market.`,
  },
  {
    match: /insurance/,
    action: (n, c, ch) => `Buy $${c} of cover from ${n} on ${ch} and keep the policy.`,
    second: (n) => `File a test claim inquiry with ${n} to confirm the policy is active.`,
  },
  {
    match: /stable/,
    action: (n, c, ch) => `Mint or deposit $${c} of the stable asset through ${n} on ${ch}.`,
    second: (n, c) => `Swap $${Math.max(10, Math.round(c / 5))} of the stable asset back to USDC and back through ${n}.`,
  },
  {
    match: /launchpad/,
    action: (n, c, ch) => `Stake $${c} in ${n}'s launch allocation pool on ${ch}.`,
    second: (n) => `Vote or stake in one launch allocation round on ${n}.`,
  },
  {
    match: /curator|allocator/,
    action: (n, c, ch) => `Deposit $${c} into a ${n} vault on ${ch} and keep the shares.`,
    second: (n) => `Rebalance the vault position on ${n} once during the hold.`,
  },
  {
    match: /basis/,
    action: (n, c, ch) => `Open a $${c} basis position on ${n} on ${ch} and hold it.`,
    second: () => `Hold the basis position through one funding cycle.`,
  },
  {
    match: /synthetic|synth/,
    action: (n, c, ch) => `Mint $${c} of a synthetic asset on ${n} on ${ch}.`,
    second: () => `Mint a second small synthetic position on a different asset.`,
  },
  {
    match: /index/,
    action: (n, c, ch) => `Buy $${c} of the index on ${n} on ${ch} and hold it.`,
    second: () => `Hold the index position through one rebalance.`,
  },
  {
    match: /farm/,
    action: (n, c, ch) => `Deposit $${c} of USDC into ${n}'s main farm on ${ch} and keep the position open.`,
    second: (n) => `Harvest the farm rewards from ${n} once and re-deposit them.`,
  },
  {
    match: /liquidity manager/,
    action: (n, c, ch) => `Deposit $${c} into a managed liquidity position on ${n} on ${ch}.`,
    second: (n) => `Let the manager rebalance once, then check the new range.`,
  },
  {
    match: /.*/,
    action: (n, c, ch) => `Deposit $${c} of USDC into ${n} on ${ch} and keep the position open.`,
    second: (n) => `Use ${n} a second way, such as a vote, a second deposit, or a small swap.`,
  },
];

/** The category's pair of actions, in the words a farmer can follow. */
function actionsFor(p: SnapshotProtocol, capital: number, chain: string): { action: string; second: string } {
  const c = (p.category ?? '').toLowerCase();
  for (const a of ACTIONS) {
    if (a.match.test(c)) return { action: a.action(p.name, capital, chain), second: a.second(p.name, capital, chain) };
  }
  const last = ACTIONS[ACTIONS.length - 1]!;
  return { action: last.action(p.name, capital, chain), second: last.second(p.name, capital, chain) };
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const { action, second } = actionsFor(p, capital, chain);
  const small = Math.max(10, Math.round(capital / 5));
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: second,
      cost: `$${small} of capital and about $2 of gas`,
      time: '10 minutes',
    },
    {
      text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    watchlist: row.watchlist,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    momentum_score: row.momentum_score,
    momentum_band: row.momentum_band,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    chains_multiplier: row.model.chains_multiplier,
    dominance_multiplier: row.model.dominance_multiplier,
    category_share: row.model.category_share,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const totals = categoryTotals(snapshot.protocols);
  const categoryTotalsOut: Record<string, number> = {};
  for (const [k, v] of [...totals.byCategory.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) categoryTotalsOut[k] = v;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    momentum_counts: momentumCounts(board),
    momentum_notes: MOMENTUM_NOTES,
    total_tvl: totals.total,
    category_totals: categoryTotalsOut,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100 to 4000`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
