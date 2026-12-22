import type { Book, Transaction } from './types';
import { addMonths, monthKey } from './calc';

// Signed minor units in the account book. 'trip' is the allocated share of
// the original posting, including partial repayments and multi-trip splits.
export type Posting = Pick<Transaction, 'id' | 'type' | 'date' | 'amount'> & {
  label: string;
  account: string;
  book: Book;
  category: string;
  trip: number;
  scheduled: boolean;
  investment?: boolean;
};
export type Send = { id: number; date: string; cost: number; received: number; fee: number | null };
export type Evidence = {
  sample?: boolean;
  rows: Posting[];
  sends: Send[];
  months: string[];
  through: Record<Book, string>;
};
export const sumOf = <T>(items: T[], read: (item: T) => number) => items.reduce((s, t) => s + read(t), 0);
const spent = (rows: Posting[]) => sumOf(rows, (t) => -t.amount);
export function quantile(values: number[], fraction = 0.5) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const x = (sorted.length - 1) * fraction;
  const left = Math.floor(x);
  return Math.round(sorted[left] + (sorted[Math.ceil(x)] - sorted[left]) * (x - left));
}
export function shiftDay(iso: string, count: number) {
  return new Date(Date.parse(iso) + count * 86400000).toISOString().slice(0, 10);
}
export const shiftMonth = (m: string, offset: number) => monthKey(addMonths(m + '-01', offset));
export const inMonths = (t: { date: string }, months: string[]) => months.includes(monthKey(t.date));

const fixed = new Set([
  'Rent/Housing',
  'Rent',
  'Utilities',
  'Loan/EMI',
  'Interest Paid',
  'Subscriptions',
  'Insurance',
  'Bank/Card Fees',
]);
const separate = new Set([
  'Reimbursement',
  'Friend spend (fronted)',
  'Reconciliation',
  'Family Support',
  'Investments',
  'Person transfer',
  'Friend transfer',
  'Repaid by friend',
  'India Remittance',
]);
export function outsideTrips(rows: Posting[]) {
  return rows
    .filter((t) => t.type === 'expense' && t.book === 'EU' && t.amount !== t.trip && !separate.has(t.category))
    .map((t) => ({ ...t, amount: t.amount - t.trip, trip: 0 }));
}
export function discretionary(t: Posting) {
  return !t.scheduled && !fixed.has(t.category);
}

export function buildHistory(rows: Posting[], months: string[], sends: Send[]) {
  const personal = outsideTrips(rows).filter(discretionary);
  return months.map((month) => {
    const sample = personal.filter((t) => monthKey(t.date) === month);
    const shopping = spent(sample.filter((t) => t.category === 'Shopping'));
    const variable = spent(sample);
    const sent = sumOf(
      sends.filter((t) => monthKey(t.date) === month),
      (t) => t.cost
    );
    return { month, variable, shopping, sent };
  });
}
export type Past = ReturnType<typeof buildHistory>;
export function estimate(data: Past, window: number) {
  const backtest: { month: string; predicted: number; actual: number }[] = [];
  let sample: Past = [];
  for (let i = window; i <= data.length; i++) {
    sample = data.slice(i - window, i);
    if (shiftMonth(sample[0].month, window - 1) !== sample.at(-1)!.month) {
      sample = [];
      continue;
    }
    const test = data[i];
    if (test && shiftMonth(test.month, -1) === sample.at(-1)!.month) {
      backtest.push({
        month: test.month,
        predicted: Math.max(0, quantile(sample.map((m) => m.variable))!),
        actual: test.variable,
      });
    }
  }
  const total = sample.map((m) => m.variable);
  const error = backtest.length
    ? Math.round(sumOf(backtest, (t) => Math.abs(t.predicted - t.actual)) / backtest.length)
    : null;
  const median = quantile(total);
  return {
    backtest,
    error,
    median: median == null ? null : Math.max(0, median),
    low: quantile(total, 0.25),
    high: quantile(total, 0.75),
    shopping: quantile(sample.map((m) => m.shopping)),
    sent: quantile(sample.map((m) => m.sent)),
    sample,
  };
}

export function lifestyle(rows: Posting[], earlier: string[], later: string[]) {
  const items = outsideTrips(rows).filter((t) => !['Bank/Card Fees', 'Interest Paid'].includes(t.category));
  const left = items.filter((t) => inMonths(t, earlier));
  const right = items.filter((t) => inMonths(t, later));
  const avg = (list: Posting[], period: string[]) => Math.round(spent(list) / Math.max(1, period.length));
  const categories = [...new Set([...left, ...right].map((t) => t.category))]
    .map((category) => {
      const a = left.filter((t) => t.category === category),
        b = right.filter((t) => t.category === category);
      const before = avg(a, earlier),
        after = avg(b, later);
      return { category, before, after, change: after - before, rows: [...b, ...a] };
    })
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  return { before: avg(left, earlier), after: avg(right, later), categories };
}

export function habits(rows: Posting[], months: string[]) {
  const posted = rows.filter((t) => t.book === 'EU' && inMonths(t, months));
  const items = outsideTrips(posted).filter(discretionary);
  const purchases = items.filter((t) => t.amount < 0);
  const dates = [
    ...new Set(
      posted.filter((t) => t.type === 'income' && t.amount > 0 && t.category === 'Salary').map((t) => t.date)
    ),
  ].filter((date) => [-3, 3].every((n) => months.includes(monthKey(shiftDay(date, n)))));
  const perPayday = (side: number) =>
    dates.length
      ? Math.round(
          -sumOf(dates, (date) => {
            const days = [1, 2, 3].map((n) => shiftDay(date, n * side));
            return sumOf(
              items.filter((t) => days.includes(t.date)),
              (t) => t.amount
            );
          }) / dates.length
        ) || 0
      : null;
  const shopping = items.filter((t) => t.category === 'Shopping');
  const bought = spent(shopping.filter((t) => t.amount < 0));
  const refunded = sumOf(
    shopping.filter((t) => t.amount > 0),
    (t) => t.amount
  );
  const vendors = new Map<string, Posting[]>();
  for (const t of purchases) {
    const key = t.label.toLowerCase().trim().replace(/\s+/g, ' ');
    if (key) vendors.set(key, [...(vendors.get(key) ?? []), t]);
  }
  const repeat = [...vendors.values()]
    .filter((r) => r.length > 1)
    .map((r) => ({ label: r[0].label, count: r.length, cost: spent(r), rows: r }))
    .sort((a, b) => b.count - a.count || b.cost - a.cost);
  const small = purchases.filter((t) => t.amount >= -1000);
  const weekdays = Array.from({ length: 7 }, (_, i) => {
    const day = (i + 1) % 7;
    const days = months
      .flatMap((m) =>
        Array.from({ length: Number(addMonths(m + '-31', 0).slice(-2)) }, (_, j) => shiftDay(m + '-01', j))
      )
      .filter((d) => new Date(d).getUTCDay() === day).length;
    const group = items.filter((t) => new Date(t.date).getUTCDay() === day);
    return { day, days, average: days ? Math.round(spent(group) / days) : 0 };
  });
  return {
    paydays: dates.length,
    before: perPayday(-1),
    after: perPayday(1),
    bought,
    refunded,
    shopping,
    repeat,
    weekdays,
    small,
    smallCost: spent(small),
    smallCount: small.length,
    count: purchases.length,
  };
}

// Show proximity as evidence. Never assign a family expense to a particular
// transfer merely because it followed the receipt in a pooled bank account.
export function indiaTrail(rows: Posting[], sends: Send[], months: string[]) {
  const india = rows.filter((t) => t.book === 'IN');
  const inbound = india.filter((t) => t.type === 'income' && t.category === 'From Germany');
  const near = (t: Posting, s: Send) =>
    t.amount === s.received && Math.abs(Date.parse(t.date) - Date.parse(s.date)) <= 3 * 86400000;
  const matches = sends
    .filter((s) => inMonths(s, months))
    .map((s) => {
      const hits = inbound.filter((t) => near(t, s));
      const receipt =
        hits.length === 1 && sends.filter((other) => near(hits[0], other)).length === 1 ? hits[0] : null;
      return { send: s, receipt };
    });
  const selected = india.filter((t) => inMonths(t, months));
  const expenses = selected.filter((t) => t.type === 'expense');
  const family = expenses.filter((t) => t.category === 'Family Support');
  const costs = expenses.filter((t) => ['Bank/Card Fees', 'Interest Paid'].includes(t.category));
  const friends = expenses.filter((t) => ['Person transfer', 'Friend transfer'].includes(t.category));
  const personal = expenses.filter(
    (t) => !family.includes(t) && !costs.includes(t) && !friends.includes(t) && t.category !== 'Investments'
  );
  const investments = selected.filter(
    (t) => (t.investment && t.type === 'transfer') || (t.type === 'expense' && t.category === 'Investments')
  );
  return {
    matches,
    cost: sumOf(matches, (m) => m.send.cost),
    received: sumOf(matches, (m) => m.send.received),
    fees: sumOf(matches, (m) => m.send.fee ?? 0),
    pendingFees: matches.filter((m) => m.send.fee === null).length,
    family: spent(family),
    investments: sumOf(investments, (t) => (t.type === 'transfer' ? t.amount : -t.amount)),
    personal: spent(personal),
    friends: spent(friends),
    costs: spent(costs),
    groups: { family, personal, investments, costs, friends },
  };
}
