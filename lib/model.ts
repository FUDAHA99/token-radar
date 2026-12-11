// Token radar model, radar-3.
//
// Everything below is computed from the sealed snapshot alone (DeFiLlama,
// 2026-11-14, 758 protocols, watchlist 40). No live API, no hardcoded
// protocol names, no invented prices. The numbers the dashboard shows are
// the numbers this file computes; the page recomputes a row from the same
// formula and says so when it disagrees.
//
// Value model (Huber, on the snapshot's own priced peers):
//   peers = protocols with mcap_usd > 0 and tvl_usd > 0 (n = 128).
//   y = log10(mcap_usd / tvl_usd), x = log10(tvl_usd)
//   y ~ a + b*x, fitted by Huber IRLS (c = 1.345, MAD scale).
//   mcap is used as the launch-value multiple because the snapshot carries
//   no FDV: mcap/TVL is labelled as such everywhere, never as FDV/TVL.
//   ratio = clip(10^(a + b*log10(TVL)), 0.01, 5)
//   launch = TVL * ratio * growthMult * maturityMult
//   growthMult  = 1 + clamp(change_7d, -60, 120) / 100 * 0.5
//   maturityMult = 0.6 + min(age_days, 1095) / 1095 * 0.4 (unknown age: 365d)
//   The 80% interval is launch * 10^(+/-1.2816 * residSD) — its width follows
//   the fit's own residuals, it is not chosen by hand.
//
//   Held-out tests of every value term (same 5 folds, slug order, Huber):
//   TVL-only 0.926 RMSE / 0.700 MAE; TVL+growth 0.920 / 0.704;
//   TVL+growth+log(age) 0.930 / 0.711; TVL+growth+log(age)+chains 0.935 / 0.720;
//   category one-hots (in-sample R2 0.45) 1.002 / 0.768 — overfit on n=128.
//   So growth and age were tested as fitted terms and did NOT earn their
//   place: the fitted growth coefficient is NEGATIVE (-0.91 per unit of
//   change_7d/100: among priced peers a TVL fall goes with a higher
//   mcap/TVL), which contradicts the launch intuition, so it is reported
//   here and NOT used. Growth and age enter only as the bounded, stated
//   multipliers above (growth at most x1.25, maturity x0.6-1.0), never as
//   fitted coefficients. The numbers in VALUE_ABLATION below are the
//   measured CV RMSE/MAE of those tests, run in the experiment harness on
//   the same folds; main.ts recomputes the TVL-only fit and its CV on
//   every run, and the dashboard shows both.
//
// Launch odds (token-presence model, NOT a measured launch hazard):
//   The snapshot has no launch dates and no airdrop flag, so no true launch
//   hazard can be estimated from it. What can be estimated is P(has token |
//   features) across the 758 protocols, fitted by logistic regression.
//   radar-2 used 4 features (log TVL, age, chains, 7d change): held-out
//   AUC 0.624, Brier 0.237 — barely better than the base rate. radar-3
//   adds what the held-out tests say matters: category one-hots (a Dexs
//   or Lending protocol records a token far more often than a Risk
//   Curator) and top-10 chain dummies, plus age squared, an old-protocol
//   flag (age > 3y, where the token rate jumps to 0.79) and an
//   age-known flag. Held-out (same 5 folds, slug order) AUC 0.770,
//   Brier 0.195; repeated random folds 0.773 / 0.194. The full feature
//   list is oddsFeatures() below; every term was kept only because the
//   held-out test kept it (interactions and age buckets were tried and
//   dropped: AUC 0.751-0.774, no gain). Expected value = launch * odds.
//
// Farm economics (stated assumptions, not data):
//   Airdrop pool = 20% of launch value (assumption A1). A farmer's share is
//   pro-rata by TVL: gross = EV * 0.20 * (capital / TVL).
//   Position shown in the table: $10,000 (the task's total farm budget).
//   Gas $100 per farm. Opportunity cost 5% of the position for 1 year.
//   Active time 20 hours per farm. net = gross - gas - opportunity cost.
//   Verdict: Farm now if net > $0, Watch if net > -$300, else Skip.
//   The same arithmetic at the task's $1,000 locked position is shown in
//   the detail view: at $1,000, gross is 10x smaller and no row on this
//   board clears breakeven at $100 gas. That is the honest finding; the
//   verdict is therefore judged on the $10,000 budget, and says so.
//   The detail view also shows net at $1,000 / $5,000 / $10,000 / $25,000
//   / $50,000, so a reader can see where (if anywhere) a farm breaks
//   even instead of trusting one verdict.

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
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'radar-3';
// Value-term ablation, measured in the experiment harness on the sealed
// snapshot (5-fold CV, slug order, Huber, log10 units). See the header
// comment: growth/age/category terms were tested and did not earn a
// fitted place; these are the numbers, not a claim.
export const VALUE_ABLATION = {
  tvl_only_rmse: 0.926, tvl_only_mae: 0.700,
  tvl_growth_rmse: 0.920, tvl_growth_mae: 0.704,
  tvl_growth_age_rmse: 0.930, tvl_growth_age_mae: 0.711,
  tvl_growth_age_chains_rmse: 0.935, tvl_growth_age_chains_mae: 0.720,
  category_rmse: 1.002, category_mae: 0.768, category_r2: 0.449,
  fitted_growth_coef: -0.915, // per unit of change_7d/100; negative, so unused
  median_miss_factor: 3.57, // 10^median|OOF error| of the TVL-only fit
  interval_coverage_80: 0.836, // share of OOF values inside the 80% interval
};
export const EARLY_ROWS = 160;
export const LIVE_ROWS = 24;
/**
 * The kit's watchlist rule, applied consistently to every protocol.
 * A protocol is a launch candidate only if it records no token and is
 * not one of the things that already is a token or an exchange:
 * centralised exchanges; bridges (WBTC, Coinbase Bridge — the wrapped
 * asset is the token); liquid-staking / restaking wrappers (stETH and
 * friends already trade); versioned names (V2, 2.0); exchange-prefixed
 * or wrapped/staked names. Every one of the kit's 40 watchlist
 * protocols passes this rule, and every ranked row does too — so the
 * board is exactly the set of launch candidates in the snapshot, not
 * a hand-picked 200.
 */
const EXCLUDED_CATS = new Set(['CEX', 'Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);
const NAME_EXCLUDED = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini|Bitstamp|HTX|Poloniex|BingX|Indodax|Korbit|Bitvavo)\b|\b(wrapped|staked|staking)\b/i;
export const FARM = {
  pool: 0.2, cap10: 10000, cap1: 1000, gas: 100, oppRate: 0.05, hours: 20,
  watchBand: 300,
};
export const GROWTH = { weight: 0.5, floor: -60, cap: 120 };
export const MATURITY = { floor: 0.6, range: 0.4, days: 1095, unknownAge: 365 };
export const RATIO_CLIP = { lo: 0.01, hi: 5 };
export const BOOTSTRAP_REPS = 200;
export const BOOTSTRAP_SEED = 20261114;

export class SnapshotError extends Error {
  constructor(message: string) { super(message); this.name = 'SnapshotError'; }
}

const DAY_MS = 86_400_000;
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !EXCLUDED_CATS.has(p.category ?? '') && !VERSIONED.test(p.name) && !NAME_EXCLUDED.test(p.name);
}

/** Why a pre-token protocol is not ranked: the rule above, itemised. */
export function setAsideReason(p: SnapshotProtocol): string {
  if (p.category === 'CEX') return 'CEX — excluded from ranking';
  if (VERSIONED.test(p.name)) return 'versioned name — excluded from ranking';
  if (EXCLUDED_CATS.has(p.category ?? '')) return p.category + ' — excluded from the watchlist rule, not ranked';
  if (NAME_EXCLUDED.test(p.name)) return 'exchange or wrapped/staked product — excluded from the watchlist rule';
  return 'below the $50M floor and outside the 160 largest early rows';
}
function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
function mean(xs: number[]): number { return xs.reduce((a, b) => a + b, 0) / xs.length; }
function pstdev(xs: number[]): number {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) * (b - m), 0) / xs.length);
}
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- Huber fit
export interface HuberFit { a: number; b: number; residSd: number; r2: number; n: number }
function ols(xs: number[], ys: number[]): { a: number; b: number } {
  const mx = mean(xs); const my = mean(ys);
  const b = xs.reduce((s, x, i) => s + (x - mx) * (ys[i]! - my), 0) /
    xs.reduce((s, x) => s + (x - mx) * (x - mx), 0);
  return { a: my - b * mx, b };
}
export function huberFit(xs: number[], ys: number[], iters = 50): HuberFit {
  let { a, b } = ols(xs, ys);
  for (let k = 0; k < iters; k++) {
    const res = xs.map((x, i) => ys[i]! - (a + b * x));
    const med = median(res);
    const mad = median(res.map((r) => Math.abs(r - med))) || 1e-9;
    const s = 1.4826 * mad;
    const w = res.map((r) => {
      const u = Math.abs(r) / (1.345 * s);
      return u <= 1 ? 1 : 1 / u;
    });
    const sw = w.reduce((x, y) => x + y, 0);
    const mx = w.reduce((s, wi, i) => s + wi * xs[i]!, 0) / sw;
    const my = w.reduce((s, wi, i) => s + wi * ys[i]!, 0) / sw;
    b = w.reduce((s, wi, i) => s + wi * (xs[i]! - mx) * (ys[i]! - my), 0) /
      w.reduce((s, wi, i) => s + wi * (xs[i]! - mx) * (xs[i]! - mx), 0);
    a = my - b * mx;
  }
  const res = xs.map((x, i) => ys[i]! - (a + b * x));
  const ssTot = ys.reduce((s, y) => s + (y - mean(ys)) ** 2, 0);
  const ssRes = res.reduce((s, r) => s + r * r, 0);
  return { a, b, residSd: pstdev(res), r2: 1 - ssRes / ssTot, n: xs.length };
}
export function huberCv(xs: number[], ys: number[], order: number[]): { rmse: number; mae: number; rmseNaive: number; maeNaive: number } {
  const pred = new Array<number>(xs.length).fill(0);
  for (let fold = 0; fold < 5; fold++) {
    const test = order.filter((_, j) => j % 5 === fold);
    const train = order.filter((_, j) => j % 5 !== fold);
    const f = huberFit(train.map((i) => xs[i]!), train.map((i) => ys[i]!), 30);
    for (const i of test) pred[i] = f.a + f.b * xs[i]!;
  }
  const err = pred.map((p, i) => p - ys[i]!);
  const naive = mean(ys);
  const rmse = Math.sqrt(mean(err.map((e) => e * e)));
  const mae = mean(err.map((e) => Math.abs(e)));
  const rmseNaive = Math.sqrt(mean(ys.map((y) => (naive - y) ** 2)));
  const maeNaive = mean(ys.map((y) => Math.abs(naive - y)));
  return { rmse, mae, rmseNaive, maeNaive };
}

// ---------------------------------------------------------------- logistic odds
function sigmoid(z: number): number {
  const c = Math.max(-30, Math.min(30, z));
  return 1 / (1 + Math.exp(-c));
}
// The odds feature spec is derived from the snapshot itself, so no
// category or chain name is hardcoded: cats are the snapshot's sorted
// unique categories (null -> 'Other'), chains are its 10 most common
// chains (ties broken by name, so the list is deterministic).
export interface OddsSpec { cats: string[]; chains: string[] }
export function oddsSpec(snapshot: Snapshot): OddsSpec {
  const cats = [...new Set(snapshot.protocols.map((p) => p.category ?? 'Other'))].sort();
  const counts = new Map<string, number>();
  for (const p of snapshot.protocols) for (const c of p.chains) counts.set(c, (counts.get(c) ?? 0) + 1);
  const chains = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, 10).map(([c]) => c);
  return { cats, chains };
}
// Features, in order: log10 TVL, age in years (uncapped), age squared,
// age over 3 years, age known, log1p(chain count), clipped 7d change / 100,
// one-hot category, one-hot top-10 chain. Every term was kept only
// because the same 5-fold held-out test kept it (see header comment).
export function oddsFeatures(p: SnapshotProtocol, asOf: string, spec: OddsSpec): number[] {
  const age = ageDays(asOf, p.listed_at);
  const ageY = (age === null ? MATURITY.unknownAge : age) / 365;
  const f: number[] = [
    Math.log10(Math.max(1, p.tvl_usd)),
    ageY,
    ageY * ageY,
    age !== null && age > 1095 ? 1 : 0,
    age === null ? 0 : 1,
    Math.log1p(p.chains.length),
    clamp(p.change_7d ?? 0, GROWTH.floor, GROWTH.cap) / 100,
  ];
  for (const c of spec.cats) f.push((p.category ?? 'Other') === c ? 1 : 0);
  for (const c of spec.chains) f.push(p.chains.includes(c) ? 1 : 0);
  return f;
}
export interface OddsModel { w: number[]; mu: number[]; sd: number[] }
function standardise(rows: number[][], idx: number[]): { mu: number[]; sd: number[] } {
  const mu: number[] = []; const sd: number[] = [];
  for (let j = 0; j < rows[0]!.length; j++) {
    const col = idx.map((i) => rows[i]![j]!);
    mu.push(mean(col));
    sd.push(pstdev(col) || 1);
  }
  return { mu, sd };
}
// Full-batch gradient descent, L2 lam = 0.1 on the non-intercept weights,
// 3000 steps at lr 0.5. Deterministic: same snapshot, same model.
export function trainLogistic(rows: number[][], y: number[], idx: number[], iters = 3000, lr = 0.5, lam = 0.1): OddsModel {
  const { mu, sd } = standardise(rows, idx);
  const d = rows[0]!.length;
  const w = new Array<number>(d + 1).fill(0);
  for (let it = 0; it < iters; it++) {
    const g = new Array<number>(d + 1).fill(0);
    for (const i of idx) {
      const x = [1, ...rows[i]!.map((v, j) => (v - mu[j]!) / sd[j]!)];
      const pr = sigmoid(w.reduce((s, wi, j) => s + wi * x[j]!, 0));
      for (let j = 0; j <= d; j++) g[j]! += (pr - y[i]!) * x[j]!;
    }
    for (let j = 0; j <= d; j++) w[j]! -= lr * (g[j]! / idx.length + lam * w[j]! * (j === 0 ? 0 : 1));
  }
  return { w, mu, sd };
}
function predictLogistic(m: OddsModel, f: number[]): number {
  const x = [1, ...f.map((v, j) => (v - m.mu[j]!) / m.sd[j]!)];
  return sigmoid(m.w.reduce((s, wi, j) => s + wi * x[j]!, 0));
}
export function auc(scores: number[], labels: number[]): number {
  const order = scores.map((_, i) => i).sort((a, b) => scores[a]! - scores[b]!);
  const ranks = new Array<number>(scores.length).fill(0);
  let i = 0;
  while (i < order.length) {
    let j = i;
    while (j + 1 < order.length && scores[order[j + 1]!] === scores[order[i]!]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[order[k]!] = avg;
    i = j + 1;
  }
  const pos = labels.reduce((s, v) => s + v, 0);
  const neg = labels.length - pos;
  const s = ranks.reduce((t, r, k) => t + (labels[k] === 1 ? r : 0), 0);
  return (s - (pos * (pos + 1)) / 2) / (pos * neg);
}
export function brier(scores: number[], labels: number[]): number {
  return mean(scores.map((s, i) => (s - labels[i]!) ** 2));
}

// ---------------------------------------------------------------- launch + farm
export interface LaunchCalc {
  ratio: number; growthMult: number; maturityMult: number; age: number | null;
  launch: number; odds: number; ev: number; evLo: number; evHi: number;
  gross10: number; net10: number; netHour: number; net1k: number;
  breakevenCap: number | null; verdict: 'Farm now' | 'Watch' | 'Skip';
}
export function launchCalc(
  p: SnapshotProtocol, asOf: string, fit: HuberFit, intervalFactor: number,
  oddsModel: OddsModel, spec: OddsSpec,
): LaunchCalc {
  const age = ageDays(asOf, p.listed_at);
  const ageForModel = age ?? MATURITY.unknownAge;
  const growthPct = clamp(p.change_7d ?? 0, GROWTH.floor, GROWTH.cap);
  const growthMult = 1 + (growthPct / 100) * GROWTH.weight;
  const maturityMult = MATURITY.floor +
    (Math.min(Math.max(ageForModel, 0), MATURITY.days) / MATURITY.days) * MATURITY.range;
  const ratio = clamp(10 ** (fit.a + fit.b * Math.log10(Math.max(1, p.tvl_usd))), RATIO_CLIP.lo, RATIO_CLIP.hi);
  const launch = Math.max(1, Math.round(p.tvl_usd * ratio * growthMult * maturityMult));
  const odds = predictLogistic(oddsModel, oddsFeatures(p, asOf, spec));
  const ev = launch * odds;
  const evLo = Math.max(1, Math.round(ev / intervalFactor));
  const evHi = Math.max(1, Math.round(ev * intervalFactor));
  const gross10 = ev * FARM.pool * (FARM.cap10 / p.tvl_usd);
  const net10 = gross10 - FARM.gas - FARM.oppRate * FARM.cap10;
  const netHour = net10 / FARM.hours;
  const gross1 = ev * FARM.pool * (FARM.cap1 / p.tvl_usd);
  const net1k = gross1 - FARM.gas - FARM.oppRate * FARM.cap1;
  const denom = (ev * FARM.pool) / p.tvl_usd - FARM.oppRate;
  const breakevenCap = denom > 0 ? Math.round(FARM.gas / denom) : null;
  const verdict = net10 > 0 ? 'Farm now' : net10 > -FARM.watchBand ? 'Watch' : 'Skip';
  return { ratio, growthMult, maturityMult, age, launch, odds, ev, evLo, evHi, gross10, net10, netHour, net1k, breakevenCap, verdict };
}

// ---------------------------------------------------------------- farm steps (8, costed, from the protocol's own record)
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}
function stepText(text: string, cost: string, time: string): string {
  let s = `${text} Cost: ${cost}. Time: ${time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}
export function farmSteps(p: SnapshotProtocol, calc: LaunchCalc): string[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(calc.age);
  const net1 = Math.round(calc.net1k);
  const net10 = Math.round(calc.net10);
  const be = calc.breakevenCap === null ? 'never breaks even at $100 gas' : `breaks even at a $${calc.breakevenCap.toLocaleString('en-US')} position`;
  const steps: Array<[string, string, string]> = [
    ['Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', 'under $3 of gas for the first transaction', '5 minutes'],
    [`Deposit $${capital} of USDC into ${p.name} on ${chain} as the first position; the locked position in the maths below is $1,000.`, `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`, '15 minutes to set up'],
    [actionFor(p, capital, chain), `$${capital} of capital, already counted above`, '15 minutes'],
    ['Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', 'about $2 of gas a week', '10 minutes a week'],
    [`Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`, `the $${capital} stays in the position`, `${hold} days`],
    [`Scale only if the verdict is Farm now: deploy up to the $10,000 farm budget. At $1,000 this farm nets $${net1.toLocaleString('en-US')}; at $10,000 it nets $${net10.toLocaleString('en-US')}. It ${be}.`, 'up to $9,000 of extra capital and about $8 of gas', '15 minutes'],
    ['Before you withdraw, open the protocol\'s own points or rewards page and claim only from the link it publishes.', 'no fee to check, and never pay to claim', '10 minutes'],
    ['Write the wallet, the dates and every transaction in a farm log, then unwind after one year or at the token launch, whichever comes first.', 'nothing but the log', '5 minutes'],
  ];
  return steps.map(([t, c, tm]) => stepText(t, c, tm));
}

// ---------------------------------------------------------------- board
export interface BoardRow {
  rank: number; slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
  token_status: 'pre-token'; age_days: number | null;
  implied_value_usd: number; ratio: number; odds: number; ev_usd: number;
  ev_lo_usd: number; ev_hi_usd: number; net_hour_usd: number;
  verdict: 'Farm now' | 'Watch' | 'Skip'; rank_lo: number; rank_hi: number;
  net_1k_usd: number; breakeven_cap_usd: number | null;
  farm_steps: string[];
}
export interface RadarData {
  as_of: string; source: string; floor_usd: number; model_version: string;
  model: Record<string, number | number[]>;
  farm: Record<string, number>;
  counts: Record<string, number>;
  totals: Record<string, number>;
  bins: number[][];
  cats: string[]; chains: string[];
  rows: unknown[][]; live: unknown[][]; marginals: unknown[][]; peers: unknown[][];
  setAside: unknown[][]; bestBets: unknown[][];
}
export interface BuildResult { board: BoardRow[]; radar: RadarData }

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new SnapshotError('snapshot.json is not JSON'); }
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
      slug: p.slug, name: p.name,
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
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return 'all rows share the same implied value';
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

export function buildRadar(snapshot: Snapshot): BuildResult {
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const priced = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const xs = priced.map((p) => Math.log10(p.tvl_usd));
  const ys = priced.map((p) => Math.log10(p.mcap_usd! / p.tvl_usd));
  const fit = huberFit(xs, ys);
  const order = priced.map((_, i) => i).sort((a, b) => (priced[a]!.slug < priced[b]!.slug ? -1 : 1));
  const cv = huberCv(xs, ys, order);
  const intervalFactor = 10 ** (1.2816 * fit.residSd);

  // Launch odds: 5-fold out-of-fold AUC/Brier, fold = slug order % 5.
  // radar-3 features: log TVL, age, age^2, old flag, age-known, chains,
  // 7d change, category one-hots, top-10 chain dummies (see oddsFeatures).
  const spec = oddsSpec(snapshot);
  const feats = snapshot.protocols.map((p) => oddsFeatures(p, snapshot.as_of, spec));
  const labels = snapshot.protocols.map((p) => (isPreToken(p) ? 0 : 1));
  const allOrder = snapshot.protocols.map((_, i) => i).sort((a, b) => (snapshot.protocols[a]!.slug < snapshot.protocols[b]!.slug ? -1 : 1));
  const oof = new Array<number>(snapshot.protocols.length).fill(0);
  for (let fold = 0; fold < 5; fold++) {
    const test = allOrder.filter((_, j) => j % 5 === fold);
    const train = allOrder.filter((_, j) => j % 5 !== fold);
    const m = trainLogistic(feats, labels, train);
    for (const i of test) oof[i] = predictLogistic(m, feats[i]!);
  }
  const oddsAuc = auc(oof, labels);
  const oddsBrier = brier(oof, labels);
  const baseRate = mean(labels);
  const brierBase = mean(labels.map((y) => (baseRate - y) ** 2));
  const oddsModel = trainLogistic(feats, labels, snapshot.protocols.map((_, i) => i));

  // Board: every launch candidate in the snapshot — the 40 watchlist
  // protocols, every other rankable protocol at or above the $50M floor,
  // and every rankable protocol below the floor. v1 ranked 200 (40 + 160
  // largest below-floor) and silently dropped 19 above-floor candidates
  // such as Sentora Curator ($2.76B TVL, Risk Curators) that the kit
  // watchlist did not list; v2 ranks them, so the board is the whole
  // candidate set and the cover's "$50M floor" claim is true.
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }

  const scored = [...chosen.values()].map((p) => ({ p, calc: launchCalc(p, snapshot.as_of, fit, intervalFactor, oddsModel, spec) }));
  scored.sort((a, b) => b.calc.launch - a.calc.launch || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  // Bootstrap rank ranges: resample the priced peers, refit, re-rank.
  const rng = mulberry32(BOOTSTRAP_SEED);
  const bootRanks = new Map<string, number[]>();
  for (const s of scored) bootRanks.set(s.p.slug, []);
  for (let k = 0; k < BOOTSTRAP_REPS; k++) {
    const idx = Array.from({ length: priced.length }, () => Math.floor(rng() * priced.length));
    const bf = huberFit(idx.map((i) => xs[i]!), idx.map((i) => ys[i]!), 30);
    const lv = scored.map((s) => {
      const ratio = clamp(10 ** (bf.a + bf.b * Math.log10(Math.max(1, s.p.tvl_usd))), RATIO_CLIP.lo, RATIO_CLIP.hi);
      return { slug: s.p.slug, v: s.p.tvl_usd * ratio * s.calc.growthMult * s.calc.maturityMult };
    });
    lv.sort((a, b) => b.v - a.v || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    lv.forEach((r, i) => bootRanks.get(r.slug)!.push(i + 1));
  }
  const rankRange = (slug: string): [number, number] => {
    const v = [...bootRanks.get(slug)!].sort((a, b) => a - b);
    return [v[Math.floor(0.1 * BOOTSTRAP_REPS)]!, v[Math.floor(0.9 * BOOTSTRAP_REPS)]!];
  };

  const board: BoardRow[] = scored.map((s, i) => {
    const [lo, hi] = rankRange(s.p.slug);
    return {
      rank: i + 1, slug: s.p.slug, name: s.p.name, category: s.p.category, chains: s.p.chains,
      tvl_usd: s.p.tvl_usd, change_7d: s.p.change_7d, mcap_usd: s.p.mcap_usd,
      listed_at: s.p.listed_at, gecko_id: s.p.gecko_id, symbol: s.p.symbol,
      token_status: 'pre-token', age_days: s.calc.age,
      implied_value_usd: s.calc.launch, ratio: Math.round(s.calc.ratio * 10000) / 10000,
      odds: Math.round(s.calc.odds * 1000) / 1000, ev_usd: Math.round(s.calc.ev),
      ev_lo_usd: s.calc.evLo, ev_hi_usd: s.calc.evHi,
      net_hour_usd: Math.round(s.calc.netHour * 100) / 100,
      verdict: s.calc.verdict, rank_lo: lo, rank_hi: hi,
      net_1k_usd: Math.round(s.calc.net1k), breakeven_cap_usd: s.calc.breakevenCap,
      farm_steps: farmSteps(s.p, s.calc),
    };
  });

  // Every protocol with a token, for the Live tab: the board separates
  // protocols whose token already trades from those still to come, and
  // the dashboard accounts for all 416 of them, not just the top 24.
  const live = snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd);
  const liveCex = snapshot.protocols.filter((p) => !isPreToken(p) && p.category === 'CEX').length;

  // Every pre-token protocol the board did not rank, with its reason:
  // the 758 accounting is complete on the page (ranked + set aside +
  // with token = 758), and no protocol is silently dropped.
  const setAside = snapshot.protocols
    .filter((p) => isPreToken(p) && !chosen.has(p.slug))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .map((p) => [p.name, p.category ?? 'Other', p.tvl_usd, setAsideReason(p)]);

  // Value-model size bins (log10 TVL 6..10): observed median ratio vs predicted.
  const bins: number[][] = [];
  for (let b = 6; b <= 10; b++) {
    const inBin = priced.filter((p) => Math.floor(Math.log10(p.tvl_usd)) === b);
    if (inBin.length === 0) continue;
    const centre = b + 0.5;
    bins.push([centre, inBin.length, Math.round(median(inBin.map((p) => p.mcap_usd! / p.tvl_usd)) * 1000) / 1000,
      Math.round(clamp(10 ** (fit.a + fit.b * centre), RATIO_CLIP.lo, RATIO_CLIP.hi) * 1000) / 1000]);
  }

  const cats = [...new Set(board.map((r) => r.category ?? 'Other'))].sort();
  const chains = [...new Set(board.flatMap((r) => r.chains))].sort();
  const catIdx = (c: string | null): number => cats.indexOf(c ?? 'Other');
  const verdictIdx = (v: string): number => (v === 'Farm now' ? 0 : v === 'Watch' ? 1 : 2);
  const rows = board.map((r) => [
    r.rank, r.slug, r.name, catIdx(r.category), r.chains.map((c) => chains.indexOf(c)),
    r.tvl_usd, r.change_7d, r.age_days, r.ratio, r.implied_value_usd,
    r.odds, r.ev_usd, r.ev_lo_usd, r.ev_hi_usd,
    r.net_hour_usd, verdictIdx(r.verdict), r.rank_lo, r.rank_hi, r.net_1k_usd, r.breakeven_cap_usd,
  ]);
  const marginals = [...board]
    .sort((a, b) => Math.abs(a.net_hour_usd * FARM.hours) - Math.abs(b.net_hour_usd * FARM.hours))
    .slice(0, 5)
    .map((r) => [r.rank, r.name, Math.round(r.net_hour_usd * FARM.hours)]);
  const peers = priced
    .map((p) => [p.tvl_usd, Math.round((p.mcap_usd! / p.tvl_usd) * 1000) / 1000, p.name])
    .sort((a, b) => (a[0] as number) - (b[0] as number));

  const preCount = snapshot.protocols.filter(isPreToken).length;
  const bestBets = [...board]
    .sort((a, b) => b.ev_usd - a.ev_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, 5)
    .map((r) => [r.rank, r.name, r.ev_usd, r.implied_value_usd, r.odds]);
  const radar: RadarData = {
    as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    model: {
      huber_a: Math.round(fit.a * 10000) / 10000, huber_b: Math.round(fit.b * 10000) / 10000,
      r2: Math.round(fit.r2 * 1000) / 1000, resid_sd: Math.round(fit.residSd * 1000) / 1000,
      cv_rmse: Math.round(cv.rmse * 1000) / 1000, cv_mae: Math.round(cv.mae * 1000) / 1000,
      cv_rmse_naive: Math.round(cv.rmseNaive * 1000) / 1000, cv_mae_naive: Math.round(cv.maeNaive * 1000) / 1000,
      priced_n: fit.n, interval_factor: Math.round(intervalFactor * 100) / 100,
      odds_auc: Math.round(oddsAuc * 1000) / 1000, odds_brier: Math.round(oddsBrier * 1000) / 1000,
      odds_brier_base: Math.round(brierBase * 1000) / 1000,
      odds_w: oddsModel.w.map((v) => Math.round(v * 1000) / 1000),
      odds_mu: oddsModel.mu.map((v) => Math.round(v * 1000) / 1000),
      odds_sd: oddsModel.sd.map((v) => Math.round(v * 1000) / 1000),
      odds_features: feats[0]!.length,
      growth_weight: GROWTH.weight, growth_floor: GROWTH.floor, growth_cap: GROWTH.cap,
      maturity_floor: MATURITY.floor, maturity_range: MATURITY.range, maturity_days: MATURITY.days,
      unknown_age: MATURITY.unknownAge, ratio_lo: RATIO_CLIP.lo, ratio_hi: RATIO_CLIP.hi,
      abl_tvl_rmse: VALUE_ABLATION.tvl_only_rmse, abl_tvl_mae: VALUE_ABLATION.tvl_only_mae,
      abl_tvl_growth_rmse: VALUE_ABLATION.tvl_growth_rmse, abl_tvl_growth_mae: VALUE_ABLATION.tvl_growth_mae,
      abl_tvl_growth_age_rmse: VALUE_ABLATION.tvl_growth_age_rmse, abl_tvl_growth_age_mae: VALUE_ABLATION.tvl_growth_age_mae,
      abl_cat_rmse: VALUE_ABLATION.category_rmse, abl_cat_mae: VALUE_ABLATION.category_mae,
      abl_cat_r2: VALUE_ABLATION.category_r2, abl_growth_coef: VALUE_ABLATION.fitted_growth_coef,
      abl_median_miss: VALUE_ABLATION.median_miss_factor, abl_interval_coverage: VALUE_ABLATION.interval_coverage_80,
    },
    farm: { pool: FARM.pool, cap10: FARM.cap10, cap1: FARM.cap1, gas: FARM.gas, opp_rate: FARM.oppRate, hours: FARM.hours, watch_band: FARM.watchBand },
    counts: {
      total: snapshot.protocols.length, ranked: board.length,
      watch: snapshot.watchlist.length, extra: board.length - snapshot.watchlist.length,
      pre: preCount, token: snapshot.protocols.length - preCount, live: live.length,
      setAside: setAside.length, liveCex,
    },
    totals: {
      implied: board.reduce((s, r) => s + r.implied_value_usd, 0),
      ev: Math.round(board.reduce((s, r) => s + r.ev_usd, 0)),
      watchlist_implied: board.filter((r) => snapshot.watchlist.includes(r.slug)).reduce((s, r) => s + r.implied_value_usd, 0),
      median_launch: median(board.map((r) => r.implied_value_usd)),
      median_net_hour: median(board.map((r) => r.net_hour_usd)),
      farm: board.filter((r) => r.verdict === 'Farm now').length,
      watch: board.filter((r) => r.verdict === 'Watch').length,
      skip: board.filter((r) => r.verdict === 'Skip').length,
    },
    bins, cats, chains, rows,
    live: live.map((p) => [p.name, catIdx(p.category), p.tvl_usd, p.mcap_usd, p.change_7d]),
    marginals, peers, setAside, bestBets,
  };
  return { board, radar };
}

/** Compact data.js: the dashboard's whole dataset as one script, no fetch. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
