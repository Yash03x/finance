import { addMonths, monthKey, monthlySummary, netExpensesByCategory, round2, sum } from './calc';
import type { Account, Transaction } from './types';

const nextMonth = (month: string) => monthKey(addMonths(month + '-01', 1));

/** Posted EUR balances only, following the dashboard's net liquid definition. */
export function monthlyHistory(accounts: Account[], transactions: Transaction[], completeThrough: string | null) {
  const liquid = accounts.filter(a => a.book !== 'IN' && a.currency === 'EUR' && a.liquid);
  const ids = new Set(liquid.map(a => a.id));
  const debt = new Set(liquid.filter(a => a.type === 'credit_card' || a.is_liability).map(a => a.id));
  const groups = new Map<string, Transaction[]>();
  let first = '';
  let through = '';
  for (const a of liquid) if (a.data_through && a.data_through > through) through = a.data_through;
  for (const t of transactions) {
    if (!ids.has(t.account_id)) continue;
    if (!first || first > t.date) first = t.date;
    if (t.date > through) through = t.date;
    const month = monthKey(t.date);
    const group = groups.get(month) ?? [];
    group.push(t);
    groups.set(month, group);
  }

  let cash = sum(liquid.filter(a => !debt.has(a.id)).map(a => a.opening_balance));
  let credit = sum(liquid.filter(a => debt.has(a.id)).map(a => a.opening_balance));
  const rows = [];
  for (let month = monthKey(first); month && month <= monthKey(through); month = nextMonth(month)) {
    const txns = groups.get(month) ?? [];
    const openingCash = cash;
    const openingCredit = credit;
    const opening = round2(cash + credit);
    let transfers = 0;
    for (const t of txns) {
      if (debt.has(t.account_id)) credit += t.amount;
      else cash += t.amount;
      if (t.type === 'transfer') transfers += t.amount;
    }
    cash = round2(cash);
    credit = round2(credit);
    const closing = round2(cash + credit);
    const { income, spending, net } = monthlySummary(txns);
    const partial = !completeThrough || month > completeThrough || (month === monthKey(first) && !first.endsWith('-01'));
    const status: 'gap' | 'partial' | 'full' = !txns.length ? 'gap' : partial ? 'partial' : 'full';
    rows.push({
      month, status, opening, openingCash, openingCredit, income, spending, net,
      transfers: round2(transfers), closing, cash, credit, change: round2(closing - opening),
      categories: netExpensesByCategory(txns),
    });
  }
  return { first, through, rows };
}

export type History = ReturnType<typeof monthlyHistory>;
export type HistoryRow = History['rows'][number];

function median(values: number[]) {
  values.sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  return round2((values[mid] + values[values.length - 1 - mid]) / 2);
}

/** Predict each month using only the preceding consecutive full months. */
export function monthlyForecast(rows: HistoryRow[], window: 3 | 6 | 12) {
  const estimates = new Map<string, { income: number; spending: number; net: number }>();
  const errors: number[] = [];
  for (let i = window; i <= rows.length; i++) {
    const prior = rows.slice(i - window, i);
    if (!prior.every(r => r.status === 'full')) continue;
    const month = nextMonth(prior[window - 1].month);
    const income = median(prior.map(r => r.income));
    const spending = median(prior.map(r => r.spending));
    estimates.set(month, { income, spending, net: round2(income - spending) });
    if (rows[i]?.status === 'full') errors.push(Math.abs(rows[i].spending - spending));
  }
  const last = rows.at(-1);
  const target = last?.status === 'full' ? nextMonth(last.month) : last?.month;
  return {
    target, prediction: target ? estimates.get(target) : undefined, estimates,
    tested: errors.length, meanError: errors.length ? round2(sum(errors) / errors.length) : null,
  };
}
