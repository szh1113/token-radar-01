// The token radar's model, radar-3.0: one snapshot of the protocol universe in, one ranked
// board out. Written fresh for this entry.
//
// radar-3.0 keeps radar-2.1's value arithmetic and changes what the reader sees around it:
// the comparables a detail view shows are the same peer set the multiple comes from
// (wrapped, staked and bridged products never count, and a category with no qualifying peer
// falls back to the closest live-token protocols by TVL, labelled as global), each row
// carries the peer count behind its multiple so the page can say when the global median
// sets it, and every farm plan ends in a risk check for its own family.
//
// The board ranks every rankable pre-token protocol: it records no token (no market cap,
// no CoinGecko id, no symbol), and it is not a wrapped, staked or bridged product of a token
// that already trades, not an exchange, and its name carries no version marker — the same
// rule the house used to draw the watchlist. The watchlist is the floor, never the ceiling:
// every watchlist slug is rankable, so the board covers it, and the rest of the board is
// the early radar the list leaves out.
//
// Implied value follows only from the snapshot's own figures, never from a hardcoded list
// of names. For each category, the base multiple is the median market-cap-to-TVL ratio of
// the live-token protocols in that category, where the category has at least 3 live peers
// (the global median otherwise), clamped to [0.05, 5]. Wrapped, staked and bridged products
// never count as peers: their ratios are backing, not valuation.
//
//   peerMultiple  = clamp(median(mcap_usd / tvl_usd over live peers in the category), 0.05, 5)
//   growthMult    = 1 + clamp(change_7d, -60, 120) / 100 x 0.5        (change_7d null: 0)
//   maturityMult  = 0.6 + min(age_days, 1095) / 1095 x 0.4            (age null: 365 days)
//   breadthMult   = 1 + min(chains - 1, 4) x 0.03
//   implied       = max(1, round(tvl_usd x peerMultiple x growthMult x maturityMult x breadthMult))
//
// A protocol's age is the days from the day DefiLlama began tracking it to the snapshot's
// as_of date. A live-token protocol is one that records a token; the board never ranks one,
// and the dashboard shows the live set apart, at the market's own values.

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

/** The radar-3.0 constants, as the dashboard states them. */
export interface ModelConstants {
  version: string;
  peer_clamp_low: number;
  peer_clamp_high: number;
  peer_min_count: number;
  growth_floor: number;
  growth_cap: number;
  growth_weight: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  breadth_step: number;
  breadth_max_extra: number;
}

export const MODEL: ModelConstants = {
  version: 'radar-3.0',
  peer_clamp_low: 0.05,
  peer_clamp_high: 5,
  peer_min_count: 3,
  growth_floor: -60,
  growth_cap: 120,
  growth_weight: 0.5,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  breadth_step: 0.03,
  breadth_max_extra: 4,
};

/** How many live-token protocols the Live tab carries, by market cap. */
export const LIVE_ROWS = 24;

/** One comparable: a live-token protocol in the same category, by TVL — or, when the category
 * has no qualifying peer, one of the closest live-token protocols by TVL, marked global. */
export interface Comparable {
  name: string;
  mcap_usd: number | null;
  tvl_usd: number;
  scope: 'category' | 'global';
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
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
    age_days: number | null;
    /** Live-token peers with a usable ratio in this row's category (0 when the category has none). */
    peer_count: number;
    /** Whether the base multiple is the category's own median or the global median. */
    peer_source: 'category' | 'global';
  };
  comparables: Comparable[];
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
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
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  live_size: number;
  peer_global: number;
  watchlist: string[];
  rows: BoardRow[];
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

/** Four-decimal rounding for the multipliers the board reports. */
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a non-empty list of numbers; the mean of the two middles when even. */
export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Categories the house's watchlist rule leaves out: wrapped, staked and bridged products of a token that already trades, and exchanges. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** A whole word `wrapped`, `staked` or `staking` in a name, in any case. */
const WRAPPED_WORD = /\bwrapped\b|\bstaked\b|\bstaking\b/i;

/** A name that begins with an exchange's name. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/** Whether a protocol is a wrapped, staked or bridged product of a token that already trades, or an exchange: never a protocol waiting on a launch of its own. */
export function isWrappedProduct(p: SnapshotProtocol): boolean {
  return (
    (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) ||
    WRAPPED_WORD.test(p.name) ||
    EXCHANGE_PREFIX.test(p.name)
  );
}

/** Whether a protocol is one the board may rank: pre-token, not a wrapped, staked or bridged product, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !isWrappedProduct(p) && !VERSIONED.test(p.name);
}

/** Whether a protocol records a token (live-token), whatever its market cap says. */
function isLiveToken(p: SnapshotProtocol): boolean {
  return p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null;
}

/**
 * The peer multiples: for each category, the median mcap/TVL of its live-token protocols
 * with a usable ratio, clamped to the model's band; and the global median over all of them,
 * which a category with fewer than peer_min_count live peers falls back to. Wrapped, staked
 * and bridged products never count as peers. A category key is the category string, or ''
 * when DefiLlama names none. `counts` is the live-peer count behind each category's median,
 * so the board can say when the global median sets a row's multiple.
 */
export function peerMultiples(snapshot: Snapshot): {
  byCategory: Map<string, number>;
  global: number;
  counts: Map<string, number>;
} {
  const ratios = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (isWrappedProduct(p)) continue;
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    const key = p.category ?? '';
    const group = ratios.get(key);
    if (group === undefined) ratios.set(key, [ratio]);
    else group.push(ratio);
    all.push(ratio);
  }
  const clamp = (v: number): number =>
    Math.min(MODEL.peer_clamp_high, Math.max(MODEL.peer_clamp_low, v));
  const byCategory = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const [key, group] of ratios) {
    counts.set(key, group.length);
    if (group.length >= MODEL.peer_min_count) byCategory.set(key, clamp(median(group)));
  }
  const global = all.length > 0 ? clamp(median(all)) : 1;
  return { byCategory, global, counts };
}

/** The peer multiple a category takes: its own median when it has at least peer_min_count live peers, or the global median otherwise. */
export function peerMultipleFor(category: string | null, peers: { byCategory: Map<string, number>; global: number }): number {
  return peers.byCategory.get(category ?? '') ?? peers.global;
}

/** The multipliers and the implied value one protocol gets under radar-3.0. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  peerMultiple: number,
): { implied: number; growthMult: number; maturityMult: number; breadthMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * MODEL.growth_weight;
  const ageForModel = age ?? MODEL.unknown_age_days;
  const maturityMult =
    MODEL.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), MODEL.maturity_days) / MODEL.maturity_days) * MODEL.maturity_range;
  const breadthMult =
    1 + Math.min((protocol.chains?.length ?? 0) - 1, MODEL.breadth_max_extra) * MODEL.breadth_step;
  const implied = Math.max(
    1,
    Math.round(protocol.tvl_usd * peerMultiple * growthMult * maturityMult * breadthMult),
  );
  return { implied, growthMult, maturityMult, breadthMult, age };
}

/** The top live-token protocols in the same category, by TVL: what the market already pays for a peer.
 * Only peers that record a market cap count: a peer without one has no price to compare. Wrapped,
 * staked and bridged products never count: they are backing, not valuation, the same rule the peer
 * multiples use — so a detail view never shows as a peer what the model refused as one. When the
 * category holds no qualifying peer, the closest live-token protocols by TVL stand in, marked global,
 * so the section is never empty and never pretends they are category peers. */
export function comparables(protocol: SnapshotProtocol, snapshot: Snapshot): Comparable[] {
  const byTvl = (a: SnapshotProtocol, b: SnapshotProtocol): number =>
    b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
  const usable = (p: SnapshotProtocol): boolean =>
    p.slug !== protocol.slug && isLiveToken(p) && p.mcap_usd !== null && !isWrappedProduct(p);
  const inCategory = snapshot.protocols
    .filter((p) => usable(p) && p.category === protocol.category)
    .sort(byTvl)
    .slice(0, 3);
  if (inCategory.length > 0) {
    return inCategory.map((p) => ({ name: p.name, mcap_usd: p.mcap_usd, tvl_usd: p.tvl_usd, scope: 'category' as const }));
  }
  return snapshot.protocols
    .filter(usable)
    .sort(byTvl)
    .slice(0, 3)
    .map((p) => ({ name: p.name, mcap_usd: p.mcap_usd, tvl_usd: p.tvl_usd, scope: 'global' as const }));
}

// ---------------------------------------------------------------- farm plans

/** A farm step: the action, what it costs, and how long it takes. */
interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
function stepText(step: FarmStep): string {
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

/** The protocol's family, from its category's words: what a farmer actually does there. */
function familyOf(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (/lend|cdp|collateral|uncollateralized/.test(c)) return 'lending';
  if (/dex|liquidity manager/.test(c)) return 'dex';
  if (/bridge/.test(c)) return 'bridge';
  if (/stak|restak/.test(c)) return 'staking';
  if (/derivative|perpetual|basis|prediction|option/.test(c)) return 'perps';
  if (/rwa/.test(c)) return 'rwa';
  if (/stable|anchor|decentralized btc/.test(c)) return 'stablecoin';
  if (/yield|farm|leverag|allocat|curator|index|manager/.test(c)) return 'yield';
  if (/payment/.test(c)) return 'payments';
  return 'generic';
}

/** The family's core action: one concrete move with the capital, the chain and the name. */
function actionFor(family: string, p: SnapshotProtocol, capital: number, chain: string): string {
  const name = p.name;
  switch (family) {
    case 'lending':
      return `Supply $${capital} of USDC to ${name} on ${chain} as a lender, and leave the deposit earning.`;
    case 'dex':
      return `Add $${capital} of liquidity to ${name}'s largest pool on ${chain} and hold the LP position.`;
    case 'bridge':
      return `Bridge $${capital} of USDC into ${chain} through ${name}, then put the bridged funds to work in its app.`;
    case 'staking':
      return `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the receipt token.`;
    case 'perps':
      return `Deposit $${capital} of USDC as margin on ${name} on ${chain} and open one small hedged position.`;
    case 'rwa':
      return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it in your wallet.`;
    case 'stablecoin':
      return `Mint or deposit $${capital} of the pegged asset through ${name} on ${chain} and hold it.`;
    case 'yield':
      return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares.`;
    case 'payments':
      return `Fund $${capital} through ${name} on ${chain} and make one real payment with it.`;
    default:
      return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
  }
}

/** The family's weekly action: the small repeat move that keeps the position counted. */
function weeklyFor(family: string): string {
  switch (family) {
    case 'lending':
      return 'Do one qualifying action a week: add a little collateral, borrow a small amount, or vote when a proposal is live.';
    case 'dex':
      return 'Do one qualifying action a week: swap a small amount, add or remove a little liquidity, or vote when a proposal is live.';
    case 'bridge':
      return 'Do one qualifying action a week: bridge a small amount across, or use the bridged funds in the app.';
    case 'staking':
      return 'Do one qualifying action a week: stake a little more, restake rewards, or vote when a proposal is live.';
    case 'perps':
      return 'Do one qualifying action a week: open or close a small position, or add a little margin.';
    case 'rwa':
      return 'Do one qualifying action a week: mint a little more, claim yield, or vote when a proposal is live.';
    case 'stablecoin':
      return 'Do one qualifying action a week: mint or redeem a small amount, or use the asset in the app.';
    case 'yield':
      return 'Do one qualifying action a week: deposit a little more, claim rewards, or vote when a proposal is live.';
    case 'payments':
      return 'Do one qualifying action a week: make a payment, or move funds through the app.';
    default:
      return 'Do one qualifying action a week: a deposit, a swap, a vote, or another transaction the app counts.';
  }
}

/** The family's risk check: the one thing that can break this kind of farm, named before the reader commits more capital. */
function riskFor(family: string): FarmStep {
  switch (family) {
    case 'lending':
      return {
        text: 'Check your health factor every week: if the collateral ratio slips, a liquidation closes the position and the farm with it.',
        cost: 'nothing to check',
        time: '5 minutes a week',
      };
    case 'dex':
      return {
        text: 'Watch impermanent loss: if the pool price ratio moves far, the LP position is worth less than holding the two assets.',
        cost: 'nothing to check',
        time: '5 minutes a week',
      };
    case 'bridge':
      return {
        text: 'Bridges carry the highest risk in this plan: only bridge funds you can afford to lose if the bridge is exploited, and never bridge from a link in a chat message.',
        cost: 'nothing to check',
        time: '5 minutes',
      };
    case 'staking':
      return {
        text: 'Check the unstaking delay before you commit: some receipt tokens take days to exit, so leave time before any snapshot.',
        cost: 'nothing to check',
        time: '5 minutes',
      };
    case 'perps':
      return {
        text: 'Funding rates can flip: a position held for weeks can pay more in funding than it earns in points, so check the rate weekly.',
        cost: 'nothing to check',
        time: '5 minutes a week',
      };
    case 'rwa':
      return {
        text: "The yield is only as good as the issuer's reserves: read the latest attestation before you mint more.",
        cost: 'nothing to check',
        time: '10 minutes',
      };
    case 'stablecoin':
      return {
        text: 'Watch the peg: if the asset slips off $1 for days, the plan breaks, so check it weekly.',
        cost: 'nothing to check',
        time: '5 minutes a week',
      };
    case 'yield':
      return {
        text: "Vault strategies change: check the vault's current strategy and fees before adding more capital.",
        cost: 'nothing to check',
        time: '10 minutes',
      };
    case 'payments':
      return {
        text: 'Keep a record of every payment: if the program asks for proof of use, the transaction hashes are the proof.',
        cost: 'nothing but the log',
        time: '5 minutes',
      };
    default:
      return {
        text: "Read the protocol's own docs for its points rules before you commit more capital: the rules, not the rumors, decide what counts.",
        cost: 'nothing to check',
        time: '10 minutes',
      };
  }
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category family, chains, TVL, age), never from a hand-written
 * list of names. The last steps send the reader to the protocol's own points page, never to pay
 * to claim, to check the risk of its own family, and to keep a farm log.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const family = familyOf(p);
  const gas = capital >= 150 ? 8 : 4;
  const steps: FarmStep[] = [
    {
      text: 'Open a fresh wallet that holds only the funds you plan to farm with, and keep its seed phrase offline on paper.',
      cost: 'no cost to create the wallet',
      time: '5 minutes',
    },
    {
      text: actionFor(family, p, capital, chain),
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: weeklyFor(family),
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days, so your activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open ${p.name}'s own points or rewards page and claim only from the link it publishes there.`,
      cost: 'nothing to check; never pay a fee to claim',
      time: '10 minutes',
    },
    riskFor(family),
    {
      text: 'Write the wallet address, the dates, and every transaction hash in a farm log, so you can repeat or unwind the position.',
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
  return steps.map(stepText);
}

// ---------------------------------------------------------------- the board

/** The live-token protocols, by market cap, for the dashboard's Live tab. Exchange tokens are set aside. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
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

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const peers = peerMultiples(snapshot);
  const scored = snapshot.protocols
    .filter(isRankable)
    .map((p) => {
      const peer = peerMultipleFor(p.category, peers);
      const { implied, growthMult, maturityMult, breadthMult, age } = impliedValue(p, snapshot.as_of, peer);
      return { p, implied, growthMult, maturityMult, breadthMult, age, peer };
    });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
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
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      base_multiple: round4(s.peer),
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      breadth_multiplier: round4(s.breadthMult),
      age_days: s.age,
      peer_count: peers.counts.get(s.p.category ?? '') ?? 0,
      peer_source: peers.byCategory.has(s.p.category ?? '') ? ('category' as const) : ('global' as const),
    },
    comparables: comparables(s.p, snapshot),
    farm_steps: farmSteps(s.p, s.age),
  }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    model: MODEL,
    model_version: MODEL.version,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    live_size: live.length,
    peer_global: peerMultiples(snapshot).global,
    watchlist: [...snapshot.watchlist],
    rows: board,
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
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new SnapshotError('snapshot.json is not a JSON object');
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) {
    throw new SnapshotError('snapshot.json has no as_of date');
  }
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) {
    throw new SnapshotError('snapshot.json has no floor_usd');
  }
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) {
    throw new SnapshotError('snapshot.json has no watchlist of slugs');
  }
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    }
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
  if (slugs.size !== board.length) return 'the board names a slug twice';
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) {
    return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  }
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) {
    if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  }
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) {
      return `row ${i + 1} outranks row ${i} on implied value`;
    }
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
    if (r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value over the cap`;
    const steps = r.farm_steps;
    if (!Array.isArray(steps) || steps.length < 3 || steps.length > 12) {
      return `${r.slug} has ${Array.isArray(steps) ? steps.length : 'no'} farm steps`;
    }
    for (const s of steps) {
      const t = typeof s === 'string' ? s.trim() : '';
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
