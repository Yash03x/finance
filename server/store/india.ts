// Indian-book transactions and balances, in INR only.
import { analyticsProfile } from '../analyticsProfile';
import type { Db } from '../db';
import type { AccountType, Transaction } from '../../shared/types';
import { accountBalances, monthKey, lastMonths, round2 } from '../../shared/calc';
import { getTransactions } from './core';
import { getAccounts, getBalanceChecks } from './accounts';

// ---- Category vocabulary of the Indian book --------------------------------

const FROM_GERMANY = 'From Germany';
const FROM_FAMILY = 'Money from Family';
const FAMILY_SUPPORT = 'Family Support';
// Both labels represent transfers to people.
const PERSON_TRANSFER_CATS = new Set<string>(['Person transfer', 'Friend transfer']);
const INTEREST_PAID = 'Interest Paid';
const CARD_FEES = 'Bank/Card Fees';

// Unclassified expenses remain in personal spending. Separate transfers and financing costs.
const NOT_OWN_SPENDING = new Set<string>([FAMILY_SUPPORT, ...PERSON_TRANSFER_CATS, INTEREST_PAID, CARD_FEES]);

const LATE_FEE_MATCH = 'late payment fee'; // mirrors SQLite's case-insensitive LIKE

// ---- Response shape --------------------------------------------------------

export interface IndiaAccount {
  id: number;
  name: string;
  type: AccountType;
  /** opening_balance + sum of non-deleted transactions (rule 2). Negative = owed. */
  balance: number;
  /** Only set for the credit card; null everywhere else. */
  credit_limit: number | null;
  /** Newest non-deleted transaction, separate from a later confirmed balance. */
  lastTxnDate: string | null;
  data_through: string | null;
  coverage_note: string | null;
  lastBalanceCheck: { date: string; drift: number } | null;
}

export interface IndiaTotals {
  /** Incoming remittances. */
  fromGermany: number;
  /** Incoming family transfers. */
  fromFamily: number;
  /** Other income. */
  otherIncome: number;
  /** Positive magnitude of 'Family Support' expenses. */
  familySupport: number;
  /** Positive magnitude of 'Person transfer' expenses. */
  personTransfers: number;
  /** Positive magnitude of real consumption (everything not in NOT_OWN_SPENDING). */
  ownSpending: number;
  /** Positive magnitude of 'Interest Paid' + 'Bank/Card Fees', book-wide. */
  interestAndFees: number;
  /** Balance of the investment account. */
  invested: number;
}

export interface IndiaConduit {
  /** The last 12 complete months, ascending YYYY-MM. */
  months: string[];
  /** Money arriving from Germany, per month. */
  fromGermany: number[];
  /** Money passed on to family, per month (positive magnitude). */
  familySupport: number[];
  /** Positive amounts booked on the credit card, per month — debt being paid down. */
  cardPayments: number[];
  /** Monthly investment inflows. */
  invested: number[];
}

export interface IndiaReversal {
  /** Total family transfers received. */
  received: number;
  /** Total family support sent. */
  sent: number;
  /** sent / received; null when nothing was ever received. */
  ratio: number | null;
  firstReceived: string | null;
  lastReceived: string | null;
  firstSent: string | null;
  lastSent: string | null;
}

export interface IndiaCardPoint {
  month: string;
  /** Month-end balance; negative = owed. */
  balance: number;
}

export interface IndiaCard {
  /** Live balance; negative = owed. */
  balance: number;
  /** Credit limit, or null when the card has none recorded. */
  limit: number | null;
  /** owed / limit (0-1); null when there is no limit to divide by. */
  utilisation: number | null;
  interestPaid: number;
  feesPaid: number;
  /** interestPaid + feesPaid — what this card has cost to carry. */
  totalBled: number;
  lateFeeCount: number;
  lateFeeTotal: number;
  /** Deepest the card ever went, as a positive magnitude. 0 if never negative. */
  peakDebt: number;
  peakMonth: string | null;
  /** Running month-end balance across the months the card has activity in. */
  trajectory: IndiaCardPoint[];
}

/** One month of the whole Indian history. All INR, positive magnitudes. */
export interface IndiaMonthHistory {
  month: string;
  spending: number;
  fees: number;
  fromFamily: number;
  salary: number;
  fromGermany: number;
}

export interface IndiaMonthPoint {
  month: string;
  /** Positive magnitude. */
  amount: number;
}

export interface IndiaPerson {
  counterparty: string;
  /** Positive magnitude sent to this person. */
  total: number;
  count: number;
}

export interface IndiaCategorySpend {
  category: string;
  /** Positive magnitude, net of refunds. */
  amount: number;
  count: number;
}

export interface IndiaOverview {
  accounts: IndiaAccount[];
  totals: IndiaTotals;
  conduit: IndiaConduit;
  reversal: IndiaReversal;
  card: IndiaCard;
  /** Last 24 complete months of 'Family Support', gap-filled with zeros. */
  familyMonthly: IndiaMonthPoint[];
  /** Complete monthly history from the first recorded activity. */
  monthlyHistory: IndiaMonthHistory[];

  topPeople: IndiaPerson[];
  spendByCategory: IndiaCategorySpend[];
  /** Last month fully covered by the Indian book (see lastCompleteMonthIN). */
  completeThrough: string | null;
}

// ---- Helpers ---------------------------------------------------------------

const total = (xs: number[]) => round2(xs.reduce((a, b) => a + b, 0));

// Use the latest activity across the book so dormant accounts do not shorten
// the reporting window. Treat activity on or after the 26th as month-end.
function lastCompleteMonthIN(txns: Transaction[]): string | null {
  let newest = '';
  for (const t of txns) if (t.date > newest) newest = t.date;
  if (!newest) return null;
  const ym = newest.slice(0, 7);
  if (Number(newest.slice(8, 10)) >= 26) return ym;
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + (m - 1) - 1;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}

/** Sum a per-month series into a dense array aligned to `months`. */
function bucket(months: string[], rows: Transaction[], value: (t: Transaction) => number): number[] {
  const idx = new Map(months.map((m, i) => [m, i]));
  const out = months.map(() => 0);
  for (const t of rows) {
    const i = idx.get(monthKey(t.date));
    if (i !== undefined) out[i] += value(t);
  }
  return out.map(round2);
}

// ---- The India overview ----------------------------------------------------

/**
 * Everything the India page needs, in one read. All amounts are INR and every
 * figure is computed from book='IN' only — nothing here may be summed with a
 * euro total.
 */
export function getIndiaOverview(db: Db): IndiaOverview {
  const accounts = getAccounts(db, 'IN');
  const txns = getTransactions(db, { book: 'IN' });
  const bal = accountBalances(accounts, txns);
  const complete = lastCompleteMonthIN(txns);

  // ---- accounts ----
  const lastDate = new Map<number, string>();
  for (const t of txns) {
    const cur = lastDate.get(t.account_id);
    if (!cur || t.date > cur) lastDate.set(t.account_id, t.date);
  }
  // Checkpoints are ordered newest first. An inactive account can have a newly
  // confirmed balance without inventing a recent transaction to change its date.
  const latestChecks = new Map<number, { date: string; drift: number }>();
  for (const check of getBalanceChecks(db)) {
    if (!latestChecks.has(check.account_id)) latestChecks.set(check.account_id, { date: check.date, drift: check.drift });
  }
  const accountRows: IndiaAccount[] = accounts.map((a) => ({
    id: a.id,
    name: a.name,
    type: a.type,
    balance: round2(bal.get(a.id) ?? a.opening_balance),
    credit_limit: a.credit_limit ?? null,
    lastTxnDate: lastDate.get(a.id) ?? null,
    data_through: a.data_through ?? null,
    coverage_note: a.coverage_note ?? null,
    lastBalanceCheck: latestChecks.get(a.id) ?? null,
  }));

  // Identify roles independently of database IDs.
  const cardAcct = accounts.find((a) => a.type === 'credit_card') ?? null;
  const investAcct =
    accounts.find((a) => /invest/i.test(a.name)) ?? accounts.find((a) => a.type === 'wallet') ?? null;

  const income = txns.filter((t) => t.type === 'income');
  const expenses = txns.filter((t) => t.type === 'expense');

  // ---- totals ----
  // Expenses are stored negative; negate so every total below is a positive
  // magnitude, and refunds (the handful of positive expense rows) net out.
  const fromGermany = total(income.filter((t) => t.category === FROM_GERMANY).map((t) => t.amount));
  const fromFamily = total(income.filter((t) => t.category === FROM_FAMILY).map((t) => t.amount));
  const otherIncome = total(
    income.filter((t) => t.category !== FROM_GERMANY && t.category !== FROM_FAMILY).map((t) => t.amount),
  );
  const familySupport = total(expenses.filter((t) => t.category === FAMILY_SUPPORT).map((t) => -t.amount));
  const personTransfers = total(
    expenses.filter((t) => PERSON_TRANSFER_CATS.has(t.category ?? '')).map((t) => -t.amount),
  );
  const interestAndFees = total(
    expenses.filter((t) => t.category === INTEREST_PAID || t.category === CARD_FEES).map((t) => -t.amount),
  );
  const ownSpendingRows = expenses.filter((t) => !NOT_OWN_SPENDING.has(t.category ?? 'Uncategorized'));
  const ownSpending = total(ownSpendingRows.map((t) => -t.amount));
  const invested = investAcct ? round2(bal.get(investAcct.id) ?? investAcct.opening_balance) : 0;

  const totals: IndiaTotals = {
    fromGermany,
    fromFamily,
    otherIncome,
    familySupport,
    personTransfers,
    ownSpending,
    interestAndFees,
    invested,
  };

  // ---- conduit: where the money that arrives goes, last 12 complete months ----
  const conduitMonths = complete ? lastMonths(complete, 12) : [];
  const conduit: IndiaConduit = {
    months: conduitMonths,
    fromGermany: bucket(
      conduitMonths,
      income.filter((t) => t.category === FROM_GERMANY),
      (t) => t.amount,
    ),
    familySupport: bucket(
      conduitMonths,
      expenses.filter((t) => t.category === FAMILY_SUPPORT),
      (t) => -t.amount,
    ),
    // Positive rows on the card = money going IN to the card, i.e. debt paid down.
    cardPayments: bucket(
      conduitMonths,
      cardAcct ? txns.filter((t) => t.account_id === cardAcct.id && t.amount > 0) : [],
      (t) => t.amount,
    ),
    invested: bucket(
      conduitMonths,
      investAcct ? txns.filter((t) => t.account_id === investAcct.id && t.amount > 0) : [],
      (t) => t.amount,
    ),
  };

  // ---- family transfers in both directions ----
  const receivedDates = income.filter((t) => t.category === FROM_FAMILY).map((t) => t.date).sort();
  const sentDates = expenses.filter((t) => t.category === FAMILY_SUPPORT).map((t) => t.date).sort();
  const reversal: IndiaReversal = {
    received: fromFamily,
    sent: familySupport,
    ratio: fromFamily > 0 ? round2(familySupport / fromFamily) : null,
    firstReceived: receivedDates[0] ?? null,
    lastReceived: receivedDates[receivedDates.length - 1] ?? null,
    firstSent: sentDates[0] ?? null,
    lastSent: sentDates[sentDates.length - 1] ?? null,
  };

  // ---- card balances and financing costs ----
  const cardTxns = cardAcct ? txns.filter((t) => t.account_id === cardAcct.id) : [];
  const cardMonths = [...new Set(cardTxns.map((t) => monthKey(t.date)))].sort();
  const cardDelta = new Map<string, number>();
  for (const t of cardTxns) cardDelta.set(monthKey(t.date), (cardDelta.get(monthKey(t.date)) ?? 0) + t.amount);
  let running = cardAcct?.opening_balance ?? 0;
  const trajectory: IndiaCardPoint[] = cardMonths.map((month) => {
    running = round2(running + (cardDelta.get(month) ?? 0));
    return { month, balance: running };
  });
  let peakDebt = 0;
  let peakMonth: string | null = null;
  for (const p of trajectory) {
    if (p.balance < 0 && -p.balance > peakDebt) {
      peakDebt = round2(-p.balance);
      peakMonth = p.month;
    }
  }
  const lateFees = cardTxns.filter((t) => (t.description ?? '').toLowerCase().includes(LATE_FEE_MATCH));
  const cardBalance = cardAcct ? round2(bal.get(cardAcct.id) ?? cardAcct.opening_balance) : 0;
  const cardLimit = cardAcct?.credit_limit ?? null;
  const interestPaid = total(cardTxns.filter((t) => t.category === INTEREST_PAID).map((t) => -t.amount));
  const feesPaid = total(cardTxns.filter((t) => t.category === CARD_FEES).map((t) => -t.amount));
  const card: IndiaCard = {
    balance: cardBalance,
    limit: cardLimit,
    utilisation: cardLimit && cardLimit > 0 ? Math.max(0, -cardBalance) / cardLimit : null,
    interestPaid,
    feesPaid,
    totalBled: round2(interestPaid + feesPaid),
    lateFeeCount: lateFees.length,
    lateFeeTotal: total(lateFees.map((t) => -t.amount)),
    peakDebt,
    peakMonth,
    trajectory,
  };

  // ---- familyMonthly: last 24 complete months, gap-filled ----
  const famMonths = complete ? lastMonths(complete, 24) : [];
  const famAmounts = bucket(
    famMonths,
    expenses.filter((t) => t.category === FAMILY_SUPPORT),
    (t) => -t.amount,
  );
  const familyMonthly: IndiaMonthPoint[] = famMonths.map((month, i) => ({ month, amount: famAmounts[i] }));

  // Fill missing months across the full reporting period.
  const allMonths: string[] = [];
  {
    const first = txns.reduce((m, t) => (t.date < m ? t.date : m), txns[0]?.date ?? '').slice(0, 7);
    const last = complete ?? txns.reduce((m, t) => (t.date > m ? t.date : m), txns[0]?.date ?? '').slice(0, 7);
    if (first && last) {
      let [y, mo] = first.split('-').map(Number);
      const [ly, lmo] = last.split('-').map(Number);
      while (y * 12 + mo <= ly * 12 + lmo) {
        allMonths.push(`${y}-${String(mo).padStart(2, '0')}`);
        mo += 1;
        if (mo > 12) { mo = 1; y += 1; }
      }
    }
  }
  const inMonth = (m: string, pred: (t: Transaction) => boolean, sign: 1 | -1) =>
    round2(txns.filter((t) => t.date.slice(0, 7) === m && pred(t)).reduce((s2, t) => s2 + sign * t.amount, 0));
  const monthlyHistory = allMonths.map((month) => ({
    month,
    spending: inMonth(month, (t) => t.type === 'expense', -1),
    fees: inMonth(month, (t) => t.category === analyticsProfile.educationCategory, -1),
    fromFamily: inMonth(month, (t) => t.category === FROM_FAMILY, 1),
    salary: inMonth(month, (t) => t.category === analyticsProfile.salaryCategory, 1),
    fromGermany: inMonth(month, (t) => t.category === FROM_GERMANY, 1),
  }));

  // ---- topPeople ----
  const people = new Map<string, { total: number; count: number }>();
  for (const t of expenses) {
    if (!PERSON_TRANSFER_CATS.has(t.category ?? '')) continue;
    const key = t.counterparty?.trim() || '(no counterparty)';
    const row = people.get(key) ?? { total: 0, count: 0 };
    row.total += -t.amount;
    row.count += 1;
    people.set(key, row);
  }
  const topPeople: IndiaPerson[] = [...people.entries()]
    .map(([counterparty, r]) => ({ counterparty, total: round2(r.total), count: r.count }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 10);

  // ---- spendByCategory: real consumption only ----
  const catTotals = new Map<string, { amount: number; count: number }>();
  for (const t of ownSpendingRows) {
    const key = t.category ?? 'Uncategorized';
    const row = catTotals.get(key) ?? { amount: 0, count: 0 };
    row.amount += -t.amount;
    row.count += 1;
    catTotals.set(key, row);
  }
  const spendByCategory: IndiaCategorySpend[] = [...catTotals.entries()]
    .map(([category, r]) => ({ category, amount: round2(r.amount), count: r.count }))
    // A category that nets to zero or below (refunds exceeded charges) isn't spending.
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  return {
    accounts: accountRows,
    totals,
    conduit,
    reversal,
    card,
    familyMonthly,
    monthlyHistory,
    topPeople,
    spendByCategory,
    completeThrough: complete,
  };
}
