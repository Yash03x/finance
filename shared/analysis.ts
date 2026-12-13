// ============================================================================
// Pure analysis engine: recurring-payment detection and trip clustering.
// Works on the raw ledger; shared by the server and (via tests) Vitest.
// ============================================================================

import type { Account, Transaction } from './types';
import { round2 } from './calc';

// ---- helpers ---------------------------------------------------------------

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}
function addDays(iso: string, days: number): string {
  return new Date(Date.parse(iso) + days * 86_400_000).toISOString().slice(0, 10);
}
function medianOf(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
}
function monthSpan(a: string, b: string): number {
  const [ya, ma] = a.split('-').map(Number);
  const [yb, mb] = b.split('-').map(Number);
  return yb * 12 + mb - (ya * 12 + ma) + 1;
}
function mode<T>(xs: (T | null)[]): T | null {
  const counts = new Map<T, number>();
  for (const x of xs) if (x != null) counts.set(x, (counts.get(x) ?? 0) + 1);
  let best: T | null = null;
  let n = 0;
  for (const [x, c] of counts) if (c > n) ((best = x), (n = c));
  return best;
}

// ---- recurring payments ----------------------------------------------------

export type Cadence = 'weekly' | 'monthly' | 'quarterly' | 'yearly' | 'irregular';

export interface PriceStep {
  from: number; // previous stable price level
  to: number; // new stable price level
  sinceDate: string; // first charge at the new level
}

export interface RecurringGroup {
  key: string;
  label: string;
  category: string | null;
  count: number;
  months: number;
  medianAmount: number;
  currentAmount: number; // most recent charge (matters when the price changed)
  minAmount: number;
  maxAmount: number;
  amountChanged: boolean; // price varied over time (e.g. tier upgrade)
  cadence: Cadence;
  avgIntervalDays: number; // median gap between charges (robust to skipped months)
  amountVariation: number;
  regular: boolean; // recurs ~once per period on a regular cadence (a subscription/bill)
  forced: boolean; // user manually marked this recurring (overrides the auto-heuristic)
  candidate: boolean; // fails the regular test but looks subscription-like (near-miss to confirm/dismiss)
  nextExpectedDate: string | null; // lastDate + median gap (null when the cadence is unusable)
  overdue: boolean; // reference date passed nextExpectedDate by >1.5x the median gap
  lapsed: boolean; // overdue by >2 intervals — probably cancelled/dead
  priceSteps: PriceStep[]; // detected step changes between stable price levels
  monthlyCost: number; // effective average per month
  annualCost: number;
  total: number;
  firstDate: string;
  lastDate: string;
  accountIds: number[];
  transactions: Transaction[];
}

const NOISE =
  /kartenzahlung|echtzeit|sepa[- ]?lastschrift(einzug)?|lastschrifteinzug|dauerauftrag|(ueber|über)weisung|gutschrift|paypal ?\*?|www\.|\.com|\.co\b|\bgmbh\b|deutschland|\beurope\b|\bs\.?a\.?\b|\bag\b|\bkg\b|\bmbh\b|filialen|filiale|sagt danke|abo\b/gi;

/** Best merchant string for a row, unwrapping Wise "Card transaction … issued by X". */
function rawMerchant(t: Transaction): string {
  const s = t.counterparty || t.description || '';
  const iss = s.match(/issued by\s+(.+)$/i);
  return (iss ? iss[1] : s).trim();
}

function merchantKey(t: Transaction): string {
  let s = rawMerchant(t).toLowerCase();
  s = s.replace(NOISE, ' ');
  s = s.replace(/[0-9]/g, ' ').replace(/[^a-zäöüß ]/g, ' ').replace(/\s+/g, ' ').trim();
  return s
    .split(' ')
    .filter((w) => w.length > 1)
    .slice(0, 2)
    .join(' ');
}

function merchantLabel(ts: Transaction[]): string {
  const counts = new Map<string, number>();
  for (const t of ts) {
    const c = rawMerchant(t);
    if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  let best = '';
  let n = 0;
  for (const [c, cnt] of counts) if (cnt > n) ((best = c), (n = cnt));
  return best.replace(/\s+/g, ' ').slice(0, 42);
}

function classifyCadence(avgGap: number): Cadence {
  if (avgGap <= 0) return 'irregular';
  if (avgGap <= 10) return 'weekly';
  if (avgGap <= 45) return 'monthly';
  if (avgGap <= 135) return 'quarterly';
  if (avgGap <= 500) return 'yearly';
  return 'irregular';
}

/**
 * Price step changes: consecutive charges are grouped into runs of similar
 * amounts (each charge within 5% of its run's median level); two adjacent
 * STABLE runs (2+ charges each) whose levels differ by >15% — or by at least
 * €3 per charge, so a modest hike on a bigger bill still registers (the
 * Deutschlandticket's 58 → 63 is only +8.6%) — form a step. One-off outliers
 * (a deposit, a double-bill month) form a 1-charge run and never produce a step.
 */
function detectPriceSteps(ts: Transaction[]): PriceStep[] {
  const runs: { amounts: number[]; start: string }[] = [];
  for (const t of ts) {
    const a = Math.abs(t.amount);
    const cur = runs[runs.length - 1];
    const level = cur ? medianOf(cur.amounts) : 0;
    if (cur && level > 0 && Math.abs(a - level) / level <= 0.05) cur.amounts.push(a);
    else runs.push({ amounts: [a], start: t.date });
  }
  const steps: PriceStep[] = [];
  for (let i = 1; i < runs.length; i++) {
    if (runs[i - 1].amounts.length < 2 || runs[i].amounts.length < 2) continue;
    const from = medianOf(runs[i - 1].amounts);
    const to = medianOf(runs[i].amounts);
    if (from > 0 && (Math.abs(to - from) / from > 0.15 || Math.abs(to - from) >= 3)) {
      steps.push({ from: round2(from), to: round2(to), sinceDate: runs[i].start });
    }
  }
  return steps;
}

/**
 * Detect merchants charged repeatedly (>=3 times across >=3 distinct months).
 * `regular` marks true subscriptions/bills (stable amount + regular cadence);
 * variable-but-frequent merchants (groceries, Amazon) come back with regular=false.
 * Near-misses that fail that bar but look subscription-like come back with
 * candidate=true (e.g. a 2-charge, just-started subscription).
 *
 * `referenceDate` is "today" for the overdue/lapsed checks; it defaults to the
 * newest transaction date in the input (NOT the wall clock) so pure calls and
 * tests stay deterministic — the server threads the real date through.
 */
export function detectRecurring(
  transactions: Transaction[],
  forcedKeys: Set<string> = new Set(),
  referenceDate?: string,
): RecurringGroup[] {
  const groups = new Map<string, Transaction[]>();
  let refDate = referenceDate ?? '';
  for (const t of transactions) {
    if (!referenceDate && t.date > refDate) refDate = t.date;
    if (t.type !== 'expense' || t.amount >= 0) continue; // real charges only
    const k = merchantKey(t);
    if (!k || k.length < 3) continue;
    const arr = groups.get(k) ?? [];
    arr.push(t);
    groups.set(k, arr);
  }
  const out: RecurringGroup[] = [];
  for (const [key, tsRaw] of groups) {
    const ts = [...tsRaw].sort((a, b) => (a.date < b.date ? -1 : 1));
    const months = new Set(ts.map((t) => t.date.slice(0, 7)));
    const forced = forcedKeys.has(key);
    // Normally a merchant needs 3+ charges over 3+ months; a user-forced one is
    // surfaced regardless (e.g. a just-started subscription), and a 2+ charge
    // near-miss may still surface as a candidate (checked below, needs stats).
    const meetsBar = ts.length >= 3 && months.size >= 3;
    if (!meetsBar && !forced && ts.length < 2) continue;
    const amounts = ts.map((t) => Math.abs(t.amount));
    const median = medianOf(amounts);
    const mean = amounts.reduce((a, b) => a + b, 0) / amounts.length;
    const stdev = Math.sqrt(amounts.reduce((s, a) => s + (a - mean) ** 2, 0) / amounts.length);
    const cv = mean ? stdev / mean : 0;
    const gaps: number[] = [];
    for (let i = 1; i < ts.length; i++) gaps.push(daysBetween(ts[i - 1].date, ts[i].date));
    const medianGap = medianOf(gaps);
    const gapMean = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0;
    const gapStd = gaps.length ? Math.sqrt(gaps.reduce((s, g) => s + (g - gapMean) ** 2, 0) / gaps.length) : 0;
    const gapCV = gapMean ? gapStd / gapMean : 1; // spacing regularity (0 = perfectly even)
    const span = monthSpan(ts[0].date, ts[ts.length - 1].date);
    const chargesPerMonth = ts.length / Math.max(span, 1);
    const total = round2(amounts.reduce((a, b) => a + b, 0));
    const monthlyCost = round2(total / Math.max(span, 1));
    const cadence = classifyCadence(medianGap);
    // A subscription/bill recurs ~once per period at REGULARLY-SPACED intervals —
    // regardless of amount changes (tier upgrades / usage-based API bills like
    // Claude/ChatGPT vary a lot), so we judge by SPACING, not amount. Groceries &
    // dining are places you visit whenever, not fixed bills, so they're never
    // "regular" no matter how evenly spaced. Longer cadences need more evidence.
    const cat = mode(ts.map((t) => t.category)) ?? '';
    const neverRecurring = cat === 'Groceries' || cat === 'Dining';
    const cadenceRegular =
      cadence === 'monthly'
        ? gapCV < 0.6
        : (cadence === 'quarterly' || cadence === 'yearly') && gapCV < 0.4 && ts.length >= 4;
    const regular = forced || (meetsBar && chargesPerMonth <= 1.3 && cadenceRegular && !neverRecurring);
    const minAmount = round2(Math.min(...amounts));
    const maxAmount = round2(Math.max(...amounts));
    // Candidate: fails the regular test but smells like a subscription — the
    // HBO-class near-miss. Roughly monthly spacing (25–40 days; a lone gap for
    // the 2-charge case), amounts within 30%, and not a "never recurring" category.
    const spacingOk =
      gaps.length === 1
        ? gaps[0] >= 25 && gaps[0] <= 40
        : gaps.length >= 2 && medianGap >= 25 && medianGap <= 40 && gapCV < 0.8;
    const candidate = !regular && !neverRecurring && ts.length >= 2 && spacingOk && maxAmount <= minAmount * 1.3;
    if (!meetsBar && !forced && !candidate) continue;
    // Next expected charge + overdue state, judged against `refDate` ("today").
    const nextExpectedDate =
      medianGap > 0 && !(cadence === 'irregular' && ts.length < 3)
        ? addDays(ts[ts.length - 1].date, medianGap)
        : null;
    const daysLate = nextExpectedDate && refDate ? daysBetween(nextExpectedDate, refDate) : 0;
    const overdue = nextExpectedDate != null && medianGap > 0 && daysLate > 1.5 * medianGap;
    const lapsed = overdue && daysLate > 2 * medianGap;
    out.push({
      key,
      label: merchantLabel(ts),
      category: mode(ts.map((t) => t.category)),
      count: ts.length,
      months: months.size,
      medianAmount: round2(median),
      currentAmount: round2(Math.abs(ts[ts.length - 1].amount)),
      minAmount,
      maxAmount,
      amountChanged: maxAmount > minAmount * 1.25,
      cadence,
      avgIntervalDays: Math.round(medianGap),
      amountVariation: round2(cv),
      regular,
      forced,
      candidate,
      nextExpectedDate,
      overdue,
      lapsed,
      priceSteps: detectPriceSteps(ts),
      monthlyCost,
      annualCost: round2(monthlyCost * 12),
      total,
      firstDate: ts[0].date,
      lastDate: ts[ts.length - 1].date,
      accountIds: [...new Set(ts.map((t) => t.account_id))],
      transactions: ts,
    });
  }
  out.sort((a, b) => b.monthlyCost - a.monthlyCost);
  return out;
}

// ---- trips -----------------------------------------------------------------

const CURRENCY_COUNTRY: Record<string, string> = {
  CZK: 'Czechia', CHF: 'Switzerland', HUF: 'Hungary', JPY: 'Japan', RON: 'Romania',
  ALL: 'Albania', GBP: 'United Kingdom', PLN: 'Poland', HRK: 'Croatia', TRY: 'Türkiye',
  AED: 'UAE', SEK: 'Sweden', NOK: 'Norway', DKK: 'Denmark', THB: 'Thailand', BGN: 'Bulgaria',
  RSD: 'Serbia', MKD: 'N. Macedonia', ISK: 'Iceland', MAD: 'Morocco', EGP: 'Egypt',
};
const CODE_COUNTRY: Record<string, string> = {
  NLD: 'Netherlands', NL: 'Netherlands', AUT: 'Austria', AT: 'Austria', FRA: 'France', FR: 'France',
  ITA: 'Italy', IT: 'Italy', ESP: 'Spain', ES: 'Spain', CHE: 'Switzerland', CZE: 'Czechia',
  HUN: 'Hungary', JPN: 'Japan', ROU: 'Romania', ALB: 'Albania', MLT: 'Malta', GBR: 'United Kingdom',
  POL: 'Poland', HRV: 'Croatia', GRC: 'Greece', PRT: 'Portugal', BEL: 'Belgium', TUR: 'Türkiye',
  BGR: 'Bulgaria', SRB: 'Serbia', DNK: 'Denmark', SWE: 'Sweden', NOR: 'Norway',
};
// Online / SaaS / e-commerce merchants that are billed from abroad but are NOT travel.
const ONLINE =
  /amazon|apple\.?com|paypal|revolut|wise|claude|openai|cursor|netflix|spotify|mubi|nintendo|google|microsoft|github|steam|uber|bolt|booking\.com flight|ryanair|wizz ?air|easyjet|omio|trainline/i;

/** Returns the foreign country for a transaction that physically happened abroad, else null. */
export function foreignCountry(t: Transaction): string | null {
  const d = t.description || '';
  if (ONLINE.test(d)) return null; // online SaaS/e-commerce is never a trip, even in USD/foreign currency
  if (t.fx_currency && t.fx_currency !== 'EUR' && t.fx_currency !== 'INR') {
    return CURRENCY_COUNTRY[t.fx_currency] ?? null; // unknown foreign currency (e.g. USD) isn't a reliable trip signal
  }
  // EUR spend physically abroad: a trailing ISO location code, e.g. "…, CZE" or "Amsterdam NL"
  const m3 = d.match(/,\s*([A-Z]{3})\s*$/);
  if (m3 && m3[1] !== 'DEU' && CODE_COUNTRY[m3[1]]) return CODE_COUNTRY[m3[1]];
  const m2 = d.match(/[,\s]([A-Z]{2})\s*$/);
  if (m2 && m2[1] !== 'DE' && CODE_COUNTRY[m2[1]]) return CODE_COUNTRY[m2[1]];
  return null;
}

export interface Trip {
  id: string;
  label: string;
  country: string;
  countries: string[]; // always [country]; kept for the badge component
  start: string;
  end: string;
  days: number;
  total: number;
  count: number;
  byCurrency: { currency: string; amount: number }[];
  byCategory: { category: string; amount: number; count: number }[];
  transactions: Transaction[];
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Cluster "abroad" spending into trips: transactions physically made abroad
 * (foreign currency, or a foreign location that isn't an online merchant),
 * grouped by gaps of more than `gapDays`. Small stray clusters are dropped.
 */
export function detectTrips(transactions: Transaction[], gapDays = 5): Trip[] {
  const abroad = transactions
    .filter((t) => t.type === 'expense' && t.amount < 0 && foreignCountry(t) !== null)
    .map((t) => ({ t, country: foreignCountry(t)! }));

  // One trip PER country PER time-cluster: never merge countries, and the same
  // country visited twice yields two separate trips.
  const byCountry = new Map<string, typeof abroad>();
  for (const r of abroad) {
    const arr = byCountry.get(r.country) ?? [];
    arr.push(r);
    byCountry.set(r.country, arr);
  }

  const trips: Trip[] = [];
  for (const [country, rowsRaw] of byCountry) {
    const rows = [...rowsRaw].sort((a, b) => (a.t.date < b.t.date ? -1 : 1));
    const clusters: (typeof abroad)[] = [];
    for (const row of rows) {
      const last = clusters[clusters.length - 1];
      if (last && daysBetween(last[last.length - 1].t.date, row.t.date) <= gapDays) last.push(row);
      else clusters.push([row]);
    }
    for (const items of clusters) {
      const total = round2(items.reduce((s, r) => s + Math.abs(r.t.amount), 0));
      if (items.length < 3 || total < 40) continue;
      const start = items[0].t.date;
      const end = items[items.length - 1].t.date;
      const curMap = new Map<string, number>();
      const catMap = new Map<string, { amount: number; count: number }>();
      for (const r of items) {
        const cur = r.t.fx_currency && r.t.fx_currency !== 'EUR' ? r.t.fx_currency : 'EUR';
        curMap.set(cur, round2((curMap.get(cur) ?? 0) + Math.abs(r.t.amount)));
        const cat = r.t.category || 'Uncategorized';
        const prev = catMap.get(cat) ?? { amount: 0, count: 0 };
        catMap.set(cat, { amount: round2(prev.amount + Math.abs(r.t.amount)), count: prev.count + 1 });
      }
      const [y, m] = start.split('-').map(Number);
      trips.push({
        id: `trip-${country.toLowerCase().replace(/\s+/g, '-')}-${start}`,
        label: `${country} · ${MONTH_NAMES[m - 1]} ${y}`,
        country,
        countries: [country],
        start,
        end,
        days: daysBetween(start, end) + 1,
        total,
        count: items.length,
        byCurrency: [...curMap.entries()].sort((a, b) => b[1] - a[1]).map(([currency, amount]) => ({ currency, amount })),
        byCategory: [...catMap.entries()]
          .map(([category, v]) => ({ category, amount: v.amount, count: v.count }))
          .sort((a, b) => b.amount - a.amount),
        transactions: items.map((r) => r.t),
      });
    }
  }
  trips.sort((a, b) => (a.start < b.start ? 1 : -1)); // most recent first
  return trips;
}

// ---- cash advances ----------------------------------------------------------

/** Wallet top-up patterns on a credit-card statement line (Revolut card-load,
 *  Apple Pay deposit, generic "top-up"). */
const CASH_ADVANCE_RX = /revolut\*\*|apple pay deposit|top.?up/i;

/**
 * Ids of transfer legs OUT of a credit-card account that look like wallet
 * top-ups — i.e. cash advances (fee + interest from day 1, no grace period) —
 * but are not flagged `is_cash_advance` yet. Two signals:
 *   - the credit-card leg's description matches a top-up pattern, or
 *   - the leg's transfer group also has a leg on a wallet account.
 * Only money LEAVING the card counts (amount < 0): a wallet→card repayment is
 * the opposite direction and must never be flagged.
 */
export function detectCashAdvances(transactions: Transaction[], accounts: Account[]): number[] {
  const creditIds = new Set(accounts.filter((a) => a.type === 'credit_card').map((a) => a.id));
  const walletIds = new Set(accounts.filter((a) => a.type === 'wallet' && !a.is_liability).map((a) => a.id));
  // Groups that have at least one leg on a wallet account.
  const walletGroups = new Set<string>();
  for (const t of transactions) {
    if (t.type === 'transfer' && t.transfer_group_id && walletIds.has(t.account_id)) {
      walletGroups.add(t.transfer_group_id);
    }
  }
  const out: number[] = [];
  for (const t of transactions) {
    if (t.type !== 'transfer' || t.is_cash_advance) continue;
    if (!creditIds.has(t.account_id) || t.amount >= 0) continue;
    const looksLikeTopUp = CASH_ADVANCE_RX.test(t.description ?? '');
    const pairedWithWallet = t.transfer_group_id != null && walletGroups.has(t.transfer_group_id);
    if (looksLikeTopUp || pairedWithWallet) out.push(t.id);
  }
  return out;
}

// ---- "where did my money go" helpers --------------------------------------

/** The N largest single expense transactions (optionally for one month). */
export function topExpenses(txns: Transaction[], ym: string | undefined, n = 8): Transaction[] {
  return txns
    .filter((t) => t.type === 'expense' && t.amount < 0 && (!ym || t.date.slice(0, 7) === ym))
    .sort((a, b) => a.amount - b.amount)
    .slice(0, n);
}

/** Spend aggregated by merchant (optionally for one month), largest first. */
export function topMerchants(
  txns: Transaction[],
  ym: string | undefined,
  n = 8,
): { merchant: string; amount: number; count: number }[] {
  const map = new Map<string, { merchant: string; amount: number; count: number }>();
  for (const t of txns) {
    if (t.type !== 'expense' || t.amount >= 0) continue;
    if (ym && t.date.slice(0, 7) !== ym) continue;
    const key = merchantKey(t) || rawMerchant(t) || 'Other';
    const cur = map.get(key) ?? { merchant: rawMerchant(t) || 'Other', amount: 0, count: 0 };
    cur.amount = round2(cur.amount + Math.abs(t.amount));
    cur.count += 1;
    map.set(key, cur);
  }
  return [...map.values()].sort((a, b) => b.amount - a.amount).slice(0, n);
}

/** Per-month multiplier for a given cadence (used to normalise the charge amount). */
const CADENCE_TO_MONTHLY: Record<Cadence, number> = {
  weekly: 52 / 12,
  monthly: 1,
  quarterly: 1 / 3,
  yearly: 1 / 12,
  irregular: 1,
};

export function recurringSummary(groups: RecurringGroup[]) {
  // Lapsed groups (overdue by >2 intervals — probably cancelled) still get
  // listed, but no longer count towards the monthly total.
  const regular = groups.filter((g) => g.regular && !g.lapsed);
  // Sum the actual current charge amount (normalised to per-month by cadence),
  // NOT the historical average — one-off deposits / annual settlements shouldn't
  // inflate "recurring per month".
  const monthlyTotal = round2(
    regular.reduce((s, g) => s + g.currentAmount * CADENCE_TO_MONTHLY[g.cadence], 0),
  );
  return { monthlyTotal, annualTotal: round2(monthlyTotal * 12), count: regular.length };
}
