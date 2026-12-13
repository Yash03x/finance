// Rank insights within one book. Require enough observations for each comparison.
import { analyticsProfile } from '../analyticsProfile';
import type { Db } from '../db';
import type { Transaction, Remittance } from '../../shared/types';
import { bookedRemittanceFees } from '../../shared/financing';
import { round2 } from '../../shared/calc';
import { detectRecurring, recurringSummary, type Cadence } from '../../shared/analysis';
import { getTransactions } from './core';
import { getAccounts } from './accounts';

export type InsightTone = 'good' | 'bad' | 'neutral';
/** Section the UI can group by: momentum, habits, fixed commitments, composition. */
export type InsightGroup = 'trend' | 'rhythm' | 'commitment' | 'shape';

export interface Insight {
  /** Stable id so the UI can pick icons/order without string-matching the title. */
  key: string;
  title: string;
  /** The headline figure, pre-formatted by the client (raw value + unit here). */
  value: number;
  unit: 'money' | 'count' | 'percent' | 'days';
  /** One sentence explaining what it means — this is the actual insight. */
  detail: string;
  /** Optional supporting line (dates, runner-up, comparison). */
  sub?: string;
  /** Whether this is a good thing, a bad thing, or just a fact. */
  tone?: InsightTone;
  /** Which section this belongs to. */
  group?: InsightGroup;
}

/** How many insights the UI gets. Everything is computed; only the best are returned. */
const MAX_INSIGHTS = 16;

// Exclude both sides of reimbursable spending from consumption.
const NOT_CONSUMPTION = new Set([
  'Family Support', 'Friend transfer', 'Person transfer', 'Reimbursement',
  'Reconciliation', 'Refund', 'Repaid by friend', 'Investments', analyticsProfile.educationCategory,
  'Friend spend (fronted)',
]);

/** Committed expenses. */
const FIXED_CATEGORIES = new Set([
  'Rent/Housing', analyticsProfile.rentCategory, 'Utilities', 'Subscriptions', 'Loan/EMI', 'Insurance',
]);

/** Money that only exists because of borrowing or moving money, not because of buying. */
const FINANCING_CATEGORIES = new Set(['Interest Paid', 'Bank/Card Fees']);

// Some statement exports insert spaces between fixed-width text columns.
function unwrap(description: string): string {
  const width = analyticsProfile.statementWrapWidth;
  if (!width || description.length <= width + 1 || description[width] !== ' ') return description;
  const stride = width + 1;
  return Array.from({ length: Math.ceil(description.length / stride) }, (_, i) =>
    description.slice(i * stride, i * stride + width),
  ).join('');
}

/**
 * Identify a merchant by its payment handle where possible — small shops register
 * under the proprietor's personal name, so one shop otherwise looks like several people.
 */
function merchantKey(t: Transaction): string {
  const cp = (t.counterparty || '').trim();
  if (cp) return cp;
  const d = unwrap(t.description || '');
  const vpa = d.match(/-([A-Za-z0-9._-]{3,})@[A-Za-z]+/);
  if (vpa) return vpa[1].toLowerCase();
  const upi = d.match(/^UPI-([A-Za-z][A-Za-z .&]{2,30}?)-/);
  if (upi) return upi[1].trim();
  return d.slice(0, 28).trim() || '(unknown)';
}

/**
 * A merchant key is built for grouping, not for reading: statement lines carry
 * masked card numbers and terminal ids. Strip those before putting one in a sentence.
 */
function prettyMerchant(k: string): string {
  const s = k
    .replace(/\b\d{2,6}X{2,}\d{2,6}\b/gi, ' ')          // masked card numbers
    .replace(/\b\d{5,}\b/g, ' ')                         // terminal / reference ids
    .trim()
    // Strip channel prefixes with a separator.
    .replace(/^[/\\]?(?:CCA|CC|POS|VPS|MPS|IPS|UPI|NWD|ATW)[\s/-]+/i, '')
    // Without a separator, require a leading slash and an uppercase merchant name.
    .replace(/^[/\\](?:CCA|CC|POS|VPS)(?=[A-Z]{4,})/, '')
    .replace(/[\s/-]+\d{1,4}$/, '')                      // trailing terminal number
    .replace(/\s+/g, ' ')
    .trim();
  return s.length >= 3 ? s : k;
}

const monthOf = (d: string) => d.slice(0, 7);

/** Money inside an insight sentence, in the book's own currency and grouping. */
function money(v: number, book: 'EU' | 'IN'): string {
  const n = Math.round(v * 100) / 100;
  return book === 'IN'
    ? '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 0 })
    : '€' + n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const DAY_MS = 86400000;
const dayNum = (d: string) => Date.parse(d + 'T00:00:00Z') / DAY_MS;
const dayStr = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
// Omit the repeated year for a range within one calendar year.
function rangeLabel(ms: string[]): string {
  if (!ms.length) return '';
  const a = ms[0], b = ms[ms.length - 1];
  if (a === b) return monthLabel(a);
  return a.slice(0, 4) === b.slice(0, 4)
    ? `${MONTHS[Number(a.slice(5, 7)) - 1]}–${MONTHS[Number(b.slice(5, 7)) - 1]} ${a.slice(0, 4)}`
    : `${monthLabel(a)}–${monthLabel(b)}`;
}
function monthSeq(from: string, to: string): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const ty = Number(to.slice(0, 4));
  const tm = Number(to.slice(5, 7));
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}
const prevMonth = (ym: string) => {
  const t = Number(ym.slice(0, 4)) * 12 + (Number(ym.slice(5, 7)) - 1) - 1;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};

const magnitude = (t: Transaction) => -t.amount;
const total = (ts: Transaction[]) => ts.reduce((s, t) => s + -t.amount, 0);
const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);
const plural = (n: number, one: string, many = one + 's') => (n === 1 ? one : many);

/** Per-month multiplier so a quarterly price step isn't priced like a monthly one. */
const PER_YEAR: Record<Cadence, number> = { weekly: 52, monthly: 12, quarterly: 4, yearly: 1, irregular: 0 };

export function getInsights(db: Db, book: 'EU' | 'IN' = 'IN'): { book: string; insights: Insight[]; span: { from: string; to: string } | null } {
  const txns = getTransactions(db, { book });
  const spend = txns.filter((t) => t.type === 'expense' && t.amount < 0);
  const own = spend.filter((t) => !NOT_CONSUMPTION.has(t.category ?? ''));
  if (spend.length === 0) return { book, insights: [], span: null };

  // Ranked pool: everything gets computed, the best MAX_INSIGHTS get returned.
  const pool: { pri: number; i: Insight }[] = [];
  const add = (pri: number, i: Insight) => { pool.push({ pri, i }); };

  const dates = spend.map((t) => t.date).sort();
  const span = { from: dates[0], to: dates[dates.length - 1] };
  const totalSpend = total(spend);
  const ownTotal = total(own);

  // For dormant books, prefer historical extremes over changes in habits.
  // Estimate activity from consumption so ongoing transfers do not mask inactivity.
  const last90 = total(own.filter((t) => dayNum(t.date) > dayNum(span.to) - 90));
  const spanDaysAll = Math.max(1, dayNum(span.to) - dayNum(span.from) + 1);
  const dormant = spanDaysAll > 400 && last90 < (ownTotal / spanDaysAll) * 90 * 0.1;
  /** Promote the "ever" superlatives on a closed book; leave a live book's ranking alone. */
  const historic = (pri: number) => (dormant ? pri + 26 : pri);

  // ---- the barbell: tiny payments dominate the log but not the money ----
  const smallCut = book === 'IN' ? 100 : 5;
  const small = spend.filter((t) => -t.amount <= smallCut);
  if (small.length > 10) {
    const smallVal = total(small);
    add(67, {
      key: 'barbell',
      title: 'Your ledger is mostly small change',
      value: pct(small.length, spend.length),
      unit: 'percent',
      group: 'shape',
      tone: 'neutral',
      detail: `${small.length} of ${spend.length} payments were ${smallCut === 100 ? '₹100' : '€5'} or less — but together they moved only ${pct(smallVal, totalSpend).toFixed(1)}% of your money.`,
      sub: `Median payment ${money(median(spend.map(magnitude)), book)}`,
    });
  }

  // ---- top 1% concentration ----
  const sorted = [...spend].map(magnitude).sort((a, b) => b - a);
  const onePct = Math.max(1, Math.floor(sorted.length * 0.01));
  const topVal = sorted.slice(0, onePct).reduce((s, v) => s + v, 0);
  add(92, {
    key: 'top1pct',
    title: 'A handful of payments are most of the money',
    value: pct(topVal, totalSpend),
    unit: 'percent',
    group: 'shape',
    tone: 'neutral',
    detail: `Your biggest ${onePct} payment${onePct === 1 ? '' : 's'} (the top 1%) account for ${pct(topVal, totalSpend).toFixed(0)}% of everything you have spent.`,
  });

  // ---- merchant table, built once and reused by half the insights below ----
  const byMerchant = new Map<string, { n: number; v: number; days: Set<string>; first: string; last: string; named: boolean }>();
  for (const t of own) {
    const k = merchantKey(t);
    const e = byMerchant.get(k) ?? { n: 0, v: 0, days: new Set<string>(), first: t.date, last: t.date, named: false };
    e.n += 1; e.v += -t.amount; e.days.add(t.date);
    // `named` = the key came from a real counterparty, not a sliced statement line.
    if ((t.counterparty || '').trim()) e.named = true;
    if (t.date < e.first) e.first = t.date;
    if (t.date > e.last) e.last = t.date;
    byMerchant.set(k, e);
  }
  const merchants = [...byMerchant.entries()];

  // ---- most-visited vs biggest merchant (they are rarely the same) ----
  if (merchants.length > 3) {
    const byVisits = [...merchants].sort((a, b) => b[1].n - a[1].n)[0];
    const byValue = [...merchants].sort((a, b) => b[1].v - a[1].v)[0];
    add(76, {
      key: 'most_visited',
      title: 'The place you went most',
      value: byVisits[1].n,
      unit: 'count',
      group: 'rhythm',
      tone: 'neutral',
      detail: `${prettyMerchant(byVisits[0])} — ${byVisits[1].n} visits across ${byVisits[1].days.size} different days, averaging ${money(byVisits[1].v / byVisits[1].n, book)} a time.`,
      sub: `Total ${money(byVisits[1].v, book)}`,
    });
    if (byValue[0] !== byVisits[0]) {
      add(75, {
        key: 'biggest_merchant',
        title: 'Where the money actually went',
        value: round2(byValue[1].v),
        unit: 'money',
        group: 'shape',
        tone: 'neutral',
        detail: `${prettyMerchant(byValue[0])} took ${money(byValue[1].v, book)} in only ${byValue[1].n} transaction${byValue[1].n === 1 ? '' : 's'} — your most-visited place cost you far less.`,
      });
    }
    // concentration
    const top10 = [...merchants].sort((a, b) => b[1].v - a[1].v).slice(0, 10).reduce((s, m) => s + m[1].v, 0);
    const onceOnly = merchants.filter((m) => m[1].n === 1);
    add(69, {
      key: 'concentration',
      title: 'How spread out your spending is',
      value: pct(top10, ownTotal),
      unit: 'percent',
      group: 'shape',
      tone: 'neutral',
      detail: `Your top 10 places are only ${pct(top10, ownTotal).toFixed(0)}% of your spending, across ${merchants.length} different merchants.`,
      sub: `${onceOnly.length} of them you visited exactly once`,
    });

    // ---- loyalty: regulars versus one-offs ----
    const loyal = merchants.filter((m) => m[1].n >= 5);
    const loyalV = loyal.reduce((s, m) => s + m[1].v, 0);
    const onceV = onceOnly.reduce((s, m) => s + m[1].v, 0);
    if (loyal.length >= 3 && onceOnly.length >= 3) {
      add(80, {
        key: 'loyalty',
        title: 'Regulars versus one-offs',
        value: pct(loyalV, ownTotal),
        unit: 'percent',
        group: 'rhythm',
        tone: 'neutral',
        detail: `${money(loyalV, book)} (${pct(loyalV, ownTotal).toFixed(0)}%) went to the ${loyal.length} places you have used five times or more. The ${onceOnly.length} places you used exactly once took ${money(onceV, book)}.`,
        sub: `${(loyal.reduce((s, m) => s + m[1].n, 0) / Math.max(loyal.length, 1)).toFixed(0)} visits each, on average, to the regulars`,
      });
    }
  }

  // ---- longest streak of consecutive days with any transaction ----
  const dayset = [...new Set(spend.map((t) => t.date))].sort();
  let best = 1, cur = 1, bestEnd = dayset[0];
  for (let i = 1; i < dayset.length; i++) {
    const gap = dayNum(dayset[i]) - dayNum(dayset[i - 1]);
    if (gap === 1) { cur += 1; if (cur > best) { best = cur; bestEnd = dayset[i]; } }
    else cur = 1;
  }
  if (best > 3) {
    const start = dayStr(dayNum(bestEnd) - (best - 1));
    add(historic(55), {
      key: 'streak',
      title: 'Longest daily spending streak',
      value: best,
      unit: 'days',
      group: 'rhythm',
      tone: 'neutral',
      detail: `${best} days in a row with at least one payment.`,
      sub: `${start} → ${bestEnd}`,
    });
  }

  // ---- day-of-week: which day actually costs you ----
  const byDow = new Array(7).fill(0).map(() => ({ v: 0, days: new Set<string>() }));
  for (const t of own) {
    const d = new Date(t.date + 'T00:00:00Z').getUTCDay();
    byDow[d].v += -t.amount; byDow[d].days.add(t.date);
  }
  const perDay = byDow.map((b, i) => ({ i, avg: b.days.size ? b.v / b.days.size : 0 }));
  const dear = [...perDay].sort((a, b) => b.avg - a.avg)[0];
  const cheap = [...perDay].filter((p) => p.avg > 0).sort((a, b) => a.avg - b.avg)[0];
  if (dear && cheap && dear.avg > 0) {
    add(50, {
      key: 'dayofweek',
      title: `${DAYS[dear.i]} is your most expensive day`,
      value: round2(dear.avg),
      unit: 'money',
      group: 'rhythm',
      tone: 'neutral',
      detail: `You spend ${(dear.avg / Math.max(cheap.avg, 1)).toFixed(1)}× more on an average ${DAYS[dear.i]} than on a ${DAYS[cheap.i]}, your cheapest day.`,
    });
  }

  // ---- weekend share of money vs share of the calendar ----
  const weekendMoney = own.filter((t) => {
    const d = new Date(t.date + 'T00:00:00Z').getUTCDay();
    return d === 0 || d === 6;
  });
  const spanDays = dayNum(span.to) - dayNum(span.from) + 1;
  let weekendDays = 0;
  for (let d = dayNum(span.from); d <= dayNum(span.to); d++) {
    const w = new Date(d * DAY_MS).getUTCDay();
    if (w === 0 || w === 6) weekendDays += 1;
  }
  if (own.length > 40 && weekendDays > 0 && ownTotal > 0) {
    const wv = total(weekendMoney);
    const share = pct(wv, ownTotal);
    const calShare = pct(weekendDays, spanDays);
    const perWeekend = wv / weekendDays;
    const perWeekday = (ownTotal - wv) / Math.max(spanDays - weekendDays, 1);
    add(78, {
      key: 'weekend',
      title: share > calShare ? 'Weekends cost more than their share' : 'Weekends are your cheap days',
      value: share,
      unit: 'percent',
      group: 'rhythm',
      tone: 'neutral',
      detail: `Saturdays and Sundays are ${calShare.toFixed(0)}% of the calendar but ${share.toFixed(0)}% of your spending — ${money(perWeekend, book)} on an average weekend day against ${money(perWeekday, book)} on a weekday.`,
    });
  }

  // ---- most and least expensive month ----
  // Exclude transfers when comparing consumption across months.
  const byMonth = new Map<string, number>();
  for (const t of own) byMonth.set(monthOf(t.date), (byMonth.get(monthOf(t.date)) ?? 0) + -t.amount);
  const monthsRanked = [...byMonth.entries()].sort((a, b) => b[1] - a[1]);
  if (monthsRanked.length > 2) {
    const [dearM, dearV] = monthsRanked[0];
    const [quietM, quietV] = monthsRanked[monthsRanked.length - 1];
    const topOfMonth = own
      .filter((t) => monthOf(t.date) === dearM)
      .sort((a, b) => a.amount - b.amount)[0];
    add(historic(63), {
      key: 'dearest_month',
      title: 'Your most expensive month ever',
      value: round2(dearV),
      unit: 'money',
      group: 'trend',
      tone: 'neutral',
      detail: `${monthLabel(dearM)} cost you ${money(dearV, book)} — ${(dearV / (quietV || 1)).toFixed(0)}× your quietest month (${monthLabel(quietM)}, ${money(quietV, book)}).`,
      sub: topOfMonth ? `Its single largest payment was ${prettyMerchant(merchantKey(topOfMonth))} at ${money(-topOfMonth.amount, book)}` : undefined,
    });
  }

  // ---- biggest single payment ----
  const biggest = [...own].sort((a, b) => a.amount - b.amount)[0];
  if (biggest) {
    add(historic(58), {
      key: 'biggest_single',
      title: 'Biggest single thing you bought',
      value: round2(-biggest.amount),
      unit: 'money',
      group: 'shape',
      tone: 'neutral',
      detail: `${prettyMerchant(merchantKey(biggest))} on ${biggest.date}${biggest.category ? `, filed under ${biggest.category}` : ''}.`,
      sub: `${(pct(-biggest.amount, ownTotal)).toFixed(1)}% of everything you have ever spent in this book`,
    });
  }

  // ---- how much of the log has no merchant attached (the honest blind spot) ----
  const blind = spend.filter((t) => /wallet|add ?money|addmoney|^NWD-|^ATW-|\bATM\b|cash w/i.test(unwrap(t.description || '')));
  if (blind.length > 5) {
    const bv = total(blind);
    add(65, {
      key: 'blindspot',
      title: 'Spending with no merchant attached',
      value: round2(bv),
      unit: 'money',
      group: 'shape',
      tone: 'neutral',
      detail: `${blind.length} wallet top-ups and cash withdrawals. Your bank never sees what these bought, so they are missing from every category above.`,
    });
  }

  // ========================= TREND / MOMENTUM ================================
  // Estimate the cutoff from recent activity across the whole book.
  const newest = txns.reduce((mx, t) => (t.date > mx ? t.date : mx), '');
  const completeThrough = Number(newest.slice(8, 10)) >= 28 ? monthOf(newest) : prevMonth(monthOf(newest));
  const allMonths = monthSeq(monthOf(span.from), completeThrough);
  const ownIn = (ms: string[]) => own.filter((t) => ms.includes(monthOf(t.date)));

  const recent3 = allMonths.slice(-3);
  const prior3 = allMonths.slice(-6, -3);
  if (recent3.length === 3 && prior3.length === 3) {
    const rTx = ownIn(recent3), pTx = ownIn(prior3);
    const r = total(rTx), p = total(pTx);
    // Only compare when the earlier window has real substance to compare against.
    if (pTx.length >= 5 && p > 0) {
      const change = ((r - p) / p) * 100;
      const up = change > 0;
      const big = Math.abs(change) >= 50; // a swing this size is usually structural
      add(100 + Math.min(Math.abs(change) / 10, 10), {
        key: 'momentum',
        title: Math.abs(change) < 10 ? 'Spending is holding steady'
          : big ? (up ? 'Spending has jumped' : 'Spending has all but stopped')
          : up ? 'Spending is speeding up' : 'Spending is easing off',
        value: Math.abs(change),
        unit: 'percent',
        group: 'trend',
        // A change that large says the shape of life changed, not that a habit did —
        // don't score it as a win or a failure.
        tone: Math.abs(change) < 10 || big ? 'neutral' : up ? 'bad' : 'good',
        detail: `${money(r, book)} across ${rangeLabel(recent3)} against ${money(p, book)} over ${rangeLabel(prior3)} — ${up ? 'up' : 'down'} ${Math.abs(change).toFixed(0)}%.`,
        sub: `${pTx.length} payments in the earlier window, ${rTx.length} in the later one`,
      });

      // ---- which category moved the most money, in each direction ----
      const catDelta = new Map<string, { r: number; p: number }>();
      for (const t of rTx) {
        const k = t.category ?? 'Uncategorized';
        const e = catDelta.get(k) ?? { r: 0, p: 0 }; e.r += -t.amount; catDelta.set(k, e);
      }
      for (const t of pTx) {
        const k = t.category ?? 'Uncategorized';
        const e = catDelta.get(k) ?? { r: 0, p: 0 }; e.p += -t.amount; catDelta.set(k, e);
      }
      const deltas = [...catDelta.entries()].map(([c, e]) => ({ c, d: e.r - e.p, ...e })).sort((a, b) => b.d - a.d);
      const grew = deltas[0];
      const shrank = deltas[deltas.length - 1];
      const floor = Math.max(p, r) * 0.08; // ignore rounding-level moves
      if (grew && grew.d > floor) {
        add(86, {
          key: 'category_growth',
          title: 'The category that grew most',
          value: round2(grew.d),
          unit: 'money',
          group: 'trend',
          tone: 'bad',
          detail: grew.p === 0
            ? `${grew.c} went from nothing to ${money(grew.r, book)} between those two windows.`
            : `${grew.c} went from ${money(grew.p, book)} to ${money(grew.r, book)} — ${money(grew.d, book)} more in three months.`,
        });
      }
      // When the whole book has gone quiet, "the category that shrank most" is just
      // the momentum insight again in a smaller hat — don't say it twice.
      if (shrank && -shrank.d > floor && change > -50) {
        add(68, {
          key: 'category_shrink',
          title: 'The category that shrank most',
          value: round2(-shrank.d),
          unit: 'money',
          group: 'trend',
          tone: 'good',
          detail: shrank.r === 0
            ? `${shrank.c} went quiet: ${money(shrank.p, book)} over ${rangeLabel(prior3)}, then nothing at all in the three months after.`
            : `${shrank.c} fell from ${money(shrank.p, book)} to ${money(shrank.r, book)} — ${money(-shrank.d, book)} less.`,
        });
      }

      // ---- fastest-growing merchant (needs a real habit on both sides) ----
      const mDelta = new Map<string, { rn: number; rv: number; pn: number; pv: number }>();
      const bump = (t: Transaction, side: 'r' | 'p') => {
        const k = merchantKey(t);
        const e = mDelta.get(k) ?? { rn: 0, rv: 0, pn: 0, pv: 0 };
        if (side === 'r') { e.rn += 1; e.rv += -t.amount; } else { e.pn += 1; e.pv += -t.amount; }
        mDelta.set(k, e);
      };
      for (const t of rTx) bump(t, 'r');
      for (const t of pTx) bump(t, 'p');
      // A bill that went up is price creep, not a growing habit — those are covered
      // by the commitment insights, so keep fixed-cost merchants out of this one.
      const fixedMerchants = new Set(
        own.filter((t) => FIXED_CATEGORIES.has(t.category ?? '')).map(merchantKey),
      );
      const climbers = [...mDelta.entries()]
        .filter(([k, e]) => e.rn >= 3 && e.pn >= 3 && e.rv > e.pv && !fixedMerchants.has(k))
        .sort((a, b) => (b[1].rv - b[1].pv) - (a[1].rv - a[1].pv));
      if (climbers.length) {
        const [name, e] = climbers[0];
        add(70, {
          key: 'merchant_growth',
          title: 'The place growing fastest',
          value: pct(e.rv - e.pv, e.pv),
          unit: 'percent',
          group: 'trend',
          tone: 'bad',
          detail: `${prettyMerchant(name)} took ${money(e.pv, book)} over ${e.pn} visits in ${rangeLabel(prior3)}, then ${money(e.rv, book)} over ${e.rn} visits in ${rangeLabel(recent3)}.`,
        });
      }
    }
  }

  // ========================= RHYTHM / BEHAVIOUR ==============================

  // ---- payday effect: the three days after the money lands vs the three before ----
  const income = txns.filter((t) => t.type === 'income' && t.amount > 0);
  const incomeByCat = new Map<string, Transaction[]>();
  for (const t of income) {
    const k = t.category ?? 'Income';
    const a = incomeByCat.get(k) ?? []; a.push(t); incomeByCat.set(k, a);
  }
  const payStream = [...incomeByCat.entries()]
    .filter(([, ts]) => ts.length >= 6)
    .sort((a, b) => b[1].reduce((s, t) => s + t.amount, 0) - a[1].reduce((s, t) => s + t.amount, 0))[0];
  if (payStream) {
    const paydays = [...new Set(payStream[1].map((t) => t.date))];
    const ownByDay = new Map<string, number>();
    for (const t of own) ownByDay.set(t.date, (ownByDay.get(t.date) ?? 0) + -t.amount);
    let after = 0, before = 0;
    for (const d of paydays) {
      const n = dayNum(d);
      for (let k = 1; k <= 3; k++) after += ownByDay.get(dayStr(n + k)) ?? 0;
      for (let k = 1; k <= 3; k++) before += ownByDay.get(dayStr(n - k)) ?? 0;
    }
    if (after > 0 && before > 0) {
      const ratio = after / before;
      add(82, {
        key: 'payday',
        title: ratio >= 1 ? 'The three days after payday' : 'Money lands and nothing happens',
        value: round2(after / paydays.length),
        unit: 'money',
        group: 'rhythm',
        tone: ratio > 1.5 ? 'bad' : 'neutral',
        detail: `“${payStream[0]}” lands ${paydays.length} times in this book. In the three days after, you spend ${money(after / paydays.length, book)} on average; in the three days before, ${money(before / paydays.length, book)} — ${ratio >= 1 ? `${ratio.toFixed(1)}× more` : `${(1 / ratio).toFixed(1)}× less`}.`,
      });
    }
  }

  // ---- busiest and most expensive single days ----
  const dayAgg = new Map<string, { n: number; v: number }>();
  for (const t of own) {
    const e = dayAgg.get(t.date) ?? { n: 0, v: 0 };
    e.n += 1; e.v += -t.amount; dayAgg.set(t.date, e);
  }
  const dayRows = [...dayAgg.entries()];
  const busiest = [...dayRows].sort((a, b) => b[1].n - a[1].n)[0];
  const priciest = [...dayRows].sort((a, b) => b[1].v - a[1].v)[0];
  if (priciest) {
    const topItem = own.filter((t) => t.date === priciest[0]).sort((a, b) => a.amount - b.amount)[0];
    add(historic(62), {
      key: 'priciest_day',
      title: 'Your most expensive day ever',
      value: round2(priciest[1].v),
      unit: 'money',
      group: 'rhythm',
      tone: 'neutral',
      detail: `${money(priciest[1].v, book)} on ${priciest[0]} across ${priciest[1].n} ${plural(priciest[1].n, 'payment')} — the largest was ${prettyMerchant(merchantKey(topItem))} at ${money(-topItem.amount, book)}.`,
    });
  }
  if (busiest && busiest[1].n >= 5 && (!priciest || busiest[0] !== priciest[0])) {
    add(historic(52), {
      key: 'busiest_day',
      title: 'Your busiest day ever',
      value: busiest[1].n,
      unit: 'count',
      group: 'rhythm',
      tone: 'neutral',
      detail: `${busiest[1].n} separate payments on ${busiest[0]}, ${money(busiest[1].v, book)} in total.`,
    });
  }

  // ---- longest stretch with nothing at all ----
  const ownDays = [...dayAgg.keys()].sort();
  if (ownDays.length > 5) {
    let gap = 0, gapFrom = ownDays[0], gapTo = ownDays[0];
    for (let i = 1; i < ownDays.length; i++) {
      const g = dayNum(ownDays[i]) - dayNum(ownDays[i - 1]) - 1;
      if (g > gap) { gap = g; gapFrom = ownDays[i - 1]; gapTo = ownDays[i]; }
    }
    // Gaps in a dormant book do not describe spending habits.
    if (gap >= 7 && !dormant) {
      add(64, {
        key: 'longest_gap',
        title: 'Longest stretch with no spending',
        value: gap,
        unit: 'days',
        group: 'rhythm',
        tone: 'neutral',
        detail: `${gap} days without a single payment of your own.`,
        sub: `${gapFrom} → ${gapTo}`,
      });
    }
    // ---- how often money leaves at all ----
    const gaps: number[] = [];
    for (let i = 1; i < ownDays.length; i++) gaps.push(dayNum(ownDays[i]) - dayNum(ownDays[i - 1]));
    const medGap = median(gaps);
    add(64, {
      key: 'cadence',
      title: 'How often money actually leaves',
      value: pct(ownDays.length, spanDays),
      unit: 'percent',
      group: 'rhythm',
      tone: 'neutral',
      detail: `You paid for something on ${ownDays.length} of the ${spanDays} days in your ledger. The median gap between spending days is ${medGap} ${plural(medGap, 'day')}.`,
      sub: `${(own.length / Math.max(ownDays.length, 1)).toFixed(1)} payments on a day you spend at all`,
    });
  }

  // ========================= COMMITMENT / STRUCTURE ==========================

  // Reuse the app's own recurring detector (and the user's confirm/dismiss choices
  // from the Recurring page) rather than inventing a second definition of "a bill".
  const forced = new Set(
    (db.prepare('SELECT merchant_key FROM recurring_forced').all() as { merchant_key: string }[]).map((r) => r.merchant_key),
  );
  const ignored = new Set(
    (db.prepare('SELECT merchant_key FROM recurring_ignores').all() as { merchant_key: string }[]).map((r) => r.merchant_key),
  );
  const today = new Date().toISOString().slice(0, 10);
  const groups = detectRecurring(txns, forced, today)
    .filter((g) => !ignored.has(g.key) && (g.forced || (g.count >= 3 && g.months >= 3)));
  const live = groups.filter((g) => g.regular && !g.lapsed);
  const recur = recurringSummary(groups);

  // Average month over the last year of complete months — a stable denominator for
  // "how much of a month is already decided".
  const recentMonths = allMonths.slice(-12);
  const monthlyOwn = recentMonths.length ? total(ownIn(recentMonths)) / recentMonths.length : 0;

  if (live.length >= 3 && monthlyOwn > 0) {
    add(89, {
      key: 'recurring_share',
      title: 'What recurs whether you look or not',
      value: pct(recur.monthlyTotal, monthlyOwn),
      unit: 'percent',
      group: 'commitment',
      tone: pct(recur.monthlyTotal, monthlyOwn) > 50 ? 'bad' : 'neutral',
      detail: `${recur.count} bills and subscriptions repeat on a schedule and charge ${money(recur.monthlyTotal, book)} a month — ${pct(recur.monthlyTotal, monthlyOwn).toFixed(0)}% of a typical ${money(monthlyOwn, book)} month.`,
      sub: `${money(recur.annualTotal, book)} a year at today's prices, before you buy anything`,
    });
  }

  // ---- price creep: bills that are charging more now than they used to ----
  // The detector's priceSteps only fire when both price levels are stable for 2+
  // charges, so a bill still climbing (a usage-priced API plan) never registers one.
  // Compare the level of the last three charges to everything before them instead,
  // on the same "15% or a meaningful absolute jump" bar the step detector uses.
  const creepFloor = book === 'IN' ? 100 : 3;
  const creepers = live
    .map((g) => {
      const amts = [...g.transactions].sort((a, b) => (a.date < b.date ? -1 : 1)).map((t) => Math.abs(t.amount));
      const perYear = PER_YEAR[g.cadence];
      if (amts.length < 4 || perYear === 0) return null;
      const now = median(amts.slice(-3));
      const was = median(amts.slice(0, -3));
      const rise = now - was;
      if (was <= 0 || rise <= 0 || (rise / was <= 0.15 && rise < creepFloor)) return null;
      return { g, was, now, annual: rise * perYear };
    })
    .filter((x): x is { g: (typeof live)[number]; was: number; now: number; annual: number } => x !== null)
    .sort((a, b) => b.annual - a.annual);
  if (creepers.length) {
    const annual = creepers.reduce((s, c) => s + c.annual, 0);
    const worst = creepers[0];
    const since = worst.g.priceSteps[worst.g.priceSteps.length - 1]?.sinceDate;
    add(71, {
      key: 'price_creep',
      title: 'Bills that quietly went up',
      value: round2(annual),
      unit: 'money',
      group: 'commitment',
      tone: 'bad',
      detail: `${creepers.length} recurring ${plural(creepers.length, 'charge')} now ${plural(creepers.length, 'costs', 'cost')} more than ${plural(creepers.length, 'it', 'they')} used to. At the current levels that is ${money(annual, book)} a year more than the old ones.`,
      sub: `Biggest: ${worst.g.label} ${money(worst.was, book)} → ${money(worst.now, book)}${since ? ` since ${since}` : ''}`,
    });
  }

  // ---- fixed versus variable, per typical month ----
  if (recentMonths.length >= 3 && monthlyOwn > 0) {
    const fixedTx = ownIn(recentMonths).filter((t) => FIXED_CATEGORIES.has(t.category ?? ''));
    const fixedPerMonth = total(fixedTx) / recentMonths.length;
    const share0 = pct(fixedPerMonth, monthlyOwn);
    if (share0 >= 8) {
      const share = share0;
      add(90, {
        key: 'fixed_variable',
        title: 'Committed before you decide anything',
        value: share,
        unit: 'percent',
        group: 'commitment',
        tone: share > 60 ? 'bad' : 'neutral',
        detail: `${money(fixedPerMonth, book)} of a typical month is rent, utilities, subscriptions and loan payments — ${share.toFixed(0)}% of ${money(monthlyOwn, book)}. The other ${money(monthlyOwn - fixedPerMonth, book)} is decisions you make.`,
        sub: `By category, averaged over ${rangeLabel(recentMonths)}`,
      });
    }
  }

  // ---- what borrowing and moving money costs on top of what was bought ----
  const financing = own.filter((t) => FINANCING_CATEGORIES.has(t.category ?? ''));
  const remits = book === 'EU' ? db.prepare('SELECT * FROM remittances').all() as Remittance[] : [];
  const remitFees = remits.reduce((sum, r) => sum + r.fee, 0);
  const bookedFees = [...bookedRemittanceFees(financing, remits).values()].reduce((sum, f) => sum + f, 0);
  const finCost = total(financing) + remitFees - bookedFees;
  const bought = ownTotal - total(financing);
  if (finCost > 0 && bought > 0) {
    // Per card, because one card usually carries all of it.
    const cards = getAccounts(db, book).filter((a) => a.type === 'credit_card');
    const cardRows = cards.map((a) => {
      const ts = own.filter((t) => t.account_id === a.id);
      const fin = total(ts.filter((t) => FINANCING_CATEGORIES.has(t.category ?? '')));
      const buy = total(ts.filter((t) => !FINANCING_CATEGORIES.has(t.category ?? '')));
      return { name: a.name, fin, buy, rate: pct(fin, buy) };
    }).filter((c) => c.buy > 0 && c.fin > 0).sort((a, b) => b.rate - a.rate);
    const worstCard = cardRows[0];
    const rate = pct(finCost, bought);
    add(worstCard && worstCard.rate >= 5 ? 96 : 73, {
      key: 'financing_cost',
      title: 'What borrowing costs you',
      value: rate,
      unit: 'percent',
      group: 'commitment',
      tone: rate >= 5 ? 'bad' : 'good',
      detail: `Interest${remitFees > 0 ? ', fees and transfer charges' : ' and fees'} came to ${money(finCost, book)} on top of ${money(bought, book)} of things you actually bought — a ${rate.toFixed(1)}% surcharge on the whole book.`,
      sub: worstCard && worstCard.rate >= 5
        ? `${worstCard.name} alone: ${money(worstCard.fin, book)} on ${money(worstCard.buy, book)} of purchases — a ${worstCard.rate.toFixed(0)}% surcharge on everything put on that card`
        : undefined,
    });
  }

  // ========================= SHAPE ===========================================

  // ---- the single biggest category ----
  const byCat = new Map<string, number>();
  for (const t of own) byCat.set(t.category ?? 'Uncategorized', (byCat.get(t.category ?? 'Uncategorized') ?? 0) + -t.amount);
  const cats = [...byCat.entries()].sort((a, b) => b[1] - a[1]);
  if (cats.length >= 3) {
    const next2 = cats[1][1] + cats[2][1];
    const dominant = cats[0][1] > next2;
    add(88, {
      key: 'top_category',
      title: dominant ? 'One category carries the book' : 'No single category dominates',
      value: pct(cats[0][1], ownTotal),
      unit: 'percent',
      group: 'shape',
      tone: 'neutral',
      detail: `${cats[0][0]} is your biggest at ${money(cats[0][1], book)}, ${pct(cats[0][1], ownTotal).toFixed(0)}% of your own spending — ${dominant ? 'more' : 'still less'} than ${cats[1][0]} and ${cats[2][0]} put together (${money(next2, book)}).`,
    });
  }

  // ---- breadth of life: how many different places a month, and is it moving ----
  if (allMonths.length >= 12) {
    const distinctPerMonth = (ms: string[]) => {
      const seen = ms.map(() => new Set<string>());
      const idx = new Map(ms.map((m, i) => [m, i]));
      for (const t of own) {
        const i = idx.get(monthOf(t.date));
        if (i !== undefined) seen[i].add(merchantKey(t));
      }
      return seen.reduce((s, x) => s + x.size, 0) / ms.length;
    };
    const recent6 = allMonths.slice(-6);
    const prior6 = allMonths.slice(-12, -6);
    const rB = distinctPerMonth(recent6);
    const pB = distinctPerMonth(prior6);
    if (rB >= 1 && pB >= 1 && !dormant) {
      const wider = rB >= pB;
      add(72, {
        key: 'merchant_breadth',
        title: wider ? 'Your world is getting wider' : 'Your world is getting narrower',
        value: Math.round(rB),
        unit: 'count',
        group: 'shape',
        tone: 'neutral',
        detail: `${rB.toFixed(0)} different places a month over ${rangeLabel(recent6)}, against ${pB.toFixed(0)} a month over ${rangeLabel(prior6)}.`,
      });
    }
  }

  // ---- merchants absent for at least six months ----
  const cutoff = dayStr(dayNum(span.to) - 183);
  const abandoned = merchants
    .filter(([, e]) => e.n >= 4 && e.last < cutoff)
    .map(([k, e]) => {
      const activeMonths = Math.max(1, (dayNum(e.last) - dayNum(e.first)) / 30.4);
      return { k, e, perMonth: e.v / activeMonths };
    })
    .sort((a, b) => b.perMonth - a.perMonth);
  if (abandoned.length >= 2 && !dormant) {
    // Prefer a named counterparty over a truncated statement description.
    const top = abandoned.find((a) => a.e.named) ?? abandoned[0];
    add(84, {
      key: 'stopped',
      title: 'Things you stopped buying',
      value: abandoned.length,
      unit: 'count',
      group: 'shape',
      tone: 'neutral',
      detail: `${abandoned.length} merchants you used at least four times have not appeared in six months. The biggest was ${prettyMerchant(top.k)} at ${money(top.perMonth, book)} a month while it ran — last seen ${top.e.last}.`,
      sub: `Together they were ${money(abandoned.reduce((s, a) => s + a.perMonth, 0), book)} a month of habit that has simply stopped`,
    });
  }

  // ---- round numbers: the fingerprint of paying a person, not a shop ----
  const unit = book === 'IN' ? 500 : 50;
  const isRound = (t: Transaction) => -t.amount >= unit && Math.abs((-t.amount % unit)) < 0.005;
  const roundTx = spend.filter(isRound);
  // Needs a real sample: a person/merchant split off a dozen payments is noise.
  if (roundTx.length >= 25) {
    const person = (t: Transaction) => NOT_CONSUMPTION.has(t.category ?? '');
    const rest = spend.filter((t) => !isRound(t));
    const roundPerson = pct(roundTx.filter(person).length, roundTx.length);
    const restPerson = pct(rest.filter(person).length, rest.length);
    // Only worth saying when the two populations really do differ.
    if (roundPerson > restPerson * 1.5) {
      add(79, {
        key: 'round_numbers',
        title: 'Round numbers mean people',
        value: roundPerson,
        unit: 'percent',
        group: 'shape',
        tone: 'neutral',
        detail: `${roundPerson.toFixed(0)}% of the ${roundTx.length} payments that are exact multiples of ${money(unit, book)} went to a person rather than a merchant, against ${restPerson.toFixed(0)}% of every other payment — shop prices are rarely round.`,
        sub: `${money(total(roundTx), book)} moved in round numbers, ${pct(roundTx.length, spend.length).toFixed(0)}% of all payments`,
      });
    }
  }

  const insights = pool.sort((a, b) => b.pri - a.pri).slice(0, MAX_INSIGHTS).map((p) => p.i);
  return { book, insights, span };
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
}
