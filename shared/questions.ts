import type { Book } from './types';
import { monthKey } from './calc';
import { type Posting, shiftMonth, sumOf } from './explore';

const names = 'january february march april may june july august september october november december'.split(' ');
const clean = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\d]+/gu, ' ')
    .trim();
const includesWords = (text: string, words: string) => (' ' + text + ' ').includes(' ' + words + ' ');

// No SQL or free-form generated answers. Unrecognised words must match a
// merchant, category or account. Never silently broaden the scope.
export function ask(rows: Posting[], question: string, book: Book, through: string) {
  let q = clean(question.slice(0, 200));
  if (
    !q ||
    !through ||
    /\b(predict|afford|forecast|expect|future|will|should|would|owe|balance|tomorrow|retire|why|next|between|versus|vs|compare|average)\b/.test(
      q
    )
  )
    return null;
  let month = '',
    year = '';
  const anchor = monthKey(through);
  const years = q.match(/\b(?:19|20)\d{2}\b/g) ?? [];
  if (years.length > 1) return null;
  year = years[0] ?? '';
  if (year) q = q.replace(year, ' ');
  const period = q.match(/\b(last|this) (year|month)\b/);
  const found = names.filter((name) => includesWords(q, name) || includesWords(q, name.slice(0, 3)));
  if (found.length > 1 || (period && (year || found.length))) return null;
  if (period) {
    const back = period[1] === 'last' ? 1 : 0;
    if (period[2] === 'year') year = String(Number(anchor.slice(0, 4)) - back);
    else month = shiftMonth(anchor, -back);
    q = q.replace(period[0], ' ');
  } else if (found.length) {
    const name = found[0],
      mm = String(names.indexOf(name) + 1).padStart(2, '0');
    month = (year || String(Number(anchor.slice(0, 4)) - (mm > anchor.slice(5) ? 1 : 0))) + '-' + mm;
    q = q.replace(new RegExp('\\b(' + name + '|' + name.slice(0, 3) + ')\\b'), ' ');
  }
  const omitTrips = /\b(excluding|without|outside|exclude|non) (my )?(trips?|travel)\b/.test(q);
  if (omitTrips) q = q.replace(/\b(excluding|without|outside|exclude|non) (my )?(trips?|travel)\b/, ' ');
  const trips = /\btrips?\b/.test(q);
  const largest = /\b(biggest|largest|highest|most expensive)\b/.test(q);
  const count = /\b(how many|count|how often)\b/.test(q);
  const refunds = /\b(refunds?|refunded|reimbursements?|reimbursed)\b/.test(q);
  const income = /\b(income|earn|earned|salary|salaries)\b/.test(q);
  const transfer = /\btransfers?\b/.test(q);
  if ([income, refunds, transfer].filter(Boolean).length > 1 || (trips && omitTrips)) return null;
  const category = /\bsalar(y|ies)\b/.test(q) ? 'salary' : /\breimburse/.test(q) ? 'reimbursement' : '';
  const type = income ? 'income' : transfer ? 'transfer' : 'expense';
  const all = /\b(spend|spent|spending|expenses?|purchases?|payments?|paid|pay|buy|bought)\b/.test(q);
  q = q.replace(/\b(buy|bought)\b/g, ' ');
  const text = q
    .replace(
      /\b(how|much|many|often|count|do|does|did|i|my|me|the|of|on|at|was|were|in|from|for|a|what|is|show|list|all|total|this|by|to|during|spend|spent|spending|expenses?|purchases?|payments?|paid|pay|biggest|largest|highest|most expensive|income|earn|earned|salaries|salary|refunds?|refunded|reimbursements?|reimbursed|transfers?|trips?|get|back|receive|received)\b/g,
      ' '
    )
    .trim()
    .replace(/\s+/g, ' ');
  if (!text && !(income || transfer || refunds || trips || all)) return null;
  const aliases: Record<string, string> = {
    groceries: 'groceries',
    grocery: 'groceries',
    restaurants: 'dining',
    'eating out': 'dining',
    food: 'dining',
    subscription: 'subscriptions',
    fees: 'bank card fees',
    interest: 'interest paid',
  };
  const term = Object.hasOwn(aliases, text) ? aliases[text] : text;
  const periodKey = month || year;
  const items = rows
    .filter((t) => t.book === book && t.date <= through && t.date.startsWith(periodKey) && t.type === type)
    .filter((t) => !category || clean(t.category) === category)
    .filter((t) => !term || [t.category, t.label, t.account].some((s) => clean(s).includes(term)))
    .map((t) => ({ ...t, amount: trips ? t.trip : omitTrips ? t.amount - t.trip : t.amount }))
    .filter(
      (t) =>
        t.amount &&
        (refunds
          ? t.amount > 0
          : transfer
            ? t.amount < 0
            : largest || count
              ? income
                ? t.amount > 0
                : t.amount < 0
              : true)
    );
  if (
    !items.length &&
    term &&
    !rows.some((t) => t.book === book && [t.label, t.category, t.account].some((s) => clean(s).includes(term)))
  )
    return null;
  const ranked = largest ? items.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).slice(0, 1) : items;
  const label = income
    ? category
      ? 'Salary'
      : 'Income'
    : transfer
      ? 'Outgoing transfers'
      : category
        ? 'Reimbursements'
        : refunds
          ? 'Expense credits'
          : largest || count
            ? 'Purchases'
            : 'Net expenses';
  const total = sumOf(ranked, (t) => t.amount) * (income || refunds ? 1 : -1);
  return {
    rows: ranked,
    total,
    count,
    label: (largest ? 'Largest · ' : '') + label,
    term,
    scope: trips ? 'Trip shares' : omitTrips ? 'Outside trips' : 'All postings',
    period: periodKey || 'All dates',
  };
}
