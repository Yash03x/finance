// ============================================================================
// PURE CALCULATION ENGINE — the single source of truth for all money math.
//
// Every value here is DERIVED from the raw ledger; nothing is stored.
// No I/O, no dates-from-now, no randomness — so it is trivially testable and
// shared by the API server, the browser, and Vitest.
//
// Sign convention (business rule 1): money IN = positive, money OUT = negative.
// A credit-card "balance" is what you OWE and is normally negative.
// ============================================================================

import type {
  Account,
  Transaction,
  MonthlySummary,
  MonthlyPoint,
  CategorySpend,
  Remittance,
  RemittanceDerived,
  CardStatement,
  StatementDerived,
  Goal,
  GoalDerived,
} from './types';

/** Round to cents. Kills binary-float drift so transfers net to *exactly* 0. */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Sum an array of numbers at cent precision. */
export function sum(nums: number[]): number {
  return round2(nums.reduce((a, b) => a + b, 0));
}

/** Use only for trip reporting. Account balances always use the bank amount. */
export function tripAmount(t: Pick<Transaction, 'amount' | 'trip_id' | 'trip_amount' | 'trip_splits'>, tripId = t.trip_id): number {
  if (t.trip_splits?.length) return t.trip_splits.find(part => part.trip_id === tripId)?.amount ?? 0;
  return t.trip_id === tripId ? t.trip_amount ?? t.amount : 0;
}

export function monthKey(isoDate: string): string {
  return isoDate.slice(0, 7); // YYYY-MM
}

// ---- Balances (rule 2, 3, 4) -----------------------------------------------

/** Rule 2: account balance = opening_balance + SUM(signed amounts). */
export function accountBalance(account: Account, transactions: Transaction[]): number {
  let total = account.opening_balance;
  for (const t of transactions) {
    if (t.account_id === account.id) total += t.amount;
  }
  return round2(total);
}

/** Balances for every account, keyed by id. Single pass over transactions. */
export function accountBalances(
  accounts: Account[],
  transactions: Transaction[],
): Map<number, number> {
  const totals = new Map<number, number>();
  for (const a of accounts) totals.set(a.id, a.opening_balance);
  for (const t of transactions) {
    const cur = totals.get(t.account_id);
    if (cur !== undefined) totals.set(t.account_id, cur + t.amount);
  }
  for (const [id, v] of totals) totals.set(id, round2(v));
  return totals;
}

/**
 * Rule 3: Net liquid position = SUM of balances of accounts where liquid=true.
 * This EXCLUDES the "Money Out" external sink.
 */
export function netLiquidPosition(accounts: Account[], transactions: Transaction[]): number {
  const bal = accountBalances(accounts, transactions);
  let total = 0;
  for (const a of accounts) {
    if (a.liquid) total += bal.get(a.id) ?? 0;
  }
  return round2(total);
}

/** Rule 4: Owed on cards = SUM of balances of credit_card accounts (negative = owed). */
export function owedOnCards(accounts: Account[], transactions: Transaction[]): number {
  const bal = accountBalances(accounts, transactions);
  let total = 0;
  for (const a of accounts) {
    if (a.type === 'credit_card') total += bal.get(a.id) ?? 0;
  }
  return round2(total);
}

// ---- Monthly income / spending / net / savings rate (rule 6, 9) ------------

/**
 * Rule 6 + 9: transfers are EXCLUDED entirely. Fees and interest are ordinary
 * expense rows and ARE included. Refunds entered as positive expenses reduce
 * spending. savingsRate is null when income === 0 (render as "–").
 */
export function monthlySummary(transactions: Transaction[], ym?: string): MonthlySummary {
  let income = 0;
  let expenseSigned = 0; // sum of signed expense amounts (normally negative)
  for (const t of transactions) {
    if (t.type === 'transfer') continue; // never counts as income or spending
    if (ym && monthKey(t.date) !== ym) continue;
    if (t.type === 'income') income += t.amount;
    else if (t.type === 'expense') expenseSigned += t.amount;
  }
  income = round2(income);
  const spending = round2(-expenseSigned);
  const net = round2(income - spending);
  const savingsRate = income === 0 ? null : net / income;
  return { income, spending, net, savingsRate };
}

/** One MonthlySummary per given month, in the order provided. */
export function monthlySeries(transactions: Transaction[], months: string[]): MonthlyPoint[] {
  return months.map((m) => ({ month: m, ...monthlySummary(transactions, m) }));
}

/**
 * Rule 6: spending by category. Expenses only (transfers excluded by type).
 * Returns positive magnitudes, sorted largest-first. Null category => "Uncategorized".
 */
export function spendingByCategory(transactions: Transaction[], ym?: string): CategorySpend[] {
  return netExpensesByCategory(transactions, ym).filter(c => c.amount > 0);
}

/** Keep net refunds so a ledger breakdown adds up to the month's spending. */
export function netExpensesByCategory(transactions: Transaction[], ym?: string): CategorySpend[] {
  const totals = new Map<string, number>();
  for (const t of transactions) {
    if (t.type !== 'expense') continue;
    if (ym && monthKey(t.date) !== ym) continue;
    const key = t.category ?? 'Uncategorized';
    totals.set(key, (totals.get(key) ?? 0) + t.amount);
  }
  const out: CategorySpend[] = [];
  for (const [category, signed] of totals) {
    const amount = round2(-signed);
    if (amount !== 0) out.push({ category, amount });
  }
  out.sort((a, b) => b.amount - a.amount);
  return out;
}

/**
 * Averages across "active" months (months that have any income OR expense row).
 * Transfers ignored.
 */
export function averageMonthly(transactions: Transaction[]): {
  avgIncome: number;
  avgExpenses: number;
  activeMonths: string[];
} {
  const months = new Set<string>();
  for (const t of transactions) {
    if (t.type === 'income' || t.type === 'expense') months.add(monthKey(t.date));
  }
  const activeMonths = [...months].sort();
  if (activeMonths.length === 0) return { avgIncome: 0, avgExpenses: 0, activeMonths };
  let income = 0;
  let spending = 0;
  for (const m of activeMonths) {
    const s = monthlySummary(transactions, m);
    income += s.income;
    spending += s.spending;
  }
  return {
    avgIncome: round2(income / activeMonths.length),
    avgExpenses: round2(spending / activeMonths.length),
    activeMonths,
  };
}

/** The distinct YYYY-MM months present in the ledger, ascending. */
export function allMonths(transactions: Transaction[]): string[] {
  const months = new Set<string>();
  for (const t of transactions) months.add(monthKey(t.date));
  return [...months].sort();
}

/** The last `count` calendar months up to and including `anchor` (YYYY-MM). */
export function lastMonths(anchor: string, count: number): string[] {
  const [y, m] = anchor.split('-').map(Number);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    // total months since year 0, minus i
    const total = y * 12 + (m - 1) - i;
    const yy = Math.floor(total / 12);
    const mm = (total % 12) + 1;
    out.push(`${yy}-${String(mm).padStart(2, '0')}`);
  }
  return out;
}

// ---- Remittances (rule 11) -------------------------------------------------

export function remittanceTotalCost(r: Remittance): number {
  return round2(r.eur_sent + r.fee + (r.unallocated_eur_cost ?? 0));
}

export function remittanceDerived(r: Remittance): RemittanceDerived {
  const total_eur_cost = remittanceTotalCost(r);
  // With no cost, the effective rate is undefined (render as "–"), and any
  // markup would be meaningless — don't fabricate a "+100%" loss.
  const effective_rate = total_eur_cost > 0 ? r.inr_received / total_eur_cost : null;
  const markup_vs_mid =
    effective_rate !== null && r.mid_market_rate && r.mid_market_rate > 0
      ? (r.mid_market_rate - effective_rate) / r.mid_market_rate
      : null;
  return { ...r, total_eur_cost, effective_rate, markup_vs_mid };
}

/** Blended effective rate = SUM(inr_received) / SUM(total_eur_cost). */
export function blendedRate(remittances: Remittance[]): number | null {
  let totInr = 0;
  let totCost = 0;
  for (const r of remittances) {
    totInr += r.inr_received;
    totCost += remittanceTotalCost(r);
  }
  return totCost > 0 ? totInr / totCost : null;
}

export interface RemittanceKpis {
  /** Cost recorded without a known principal/fee split. */
  unallocatedEurCost: number;
  unallocatedCount: number;
  /** All-time EUR sent (before fees). */
  allTimeSent: number;
  /** All-time transfer fees. */
  allTimeFees: number;
  /** Fee per €1.000 sent; null when nothing sent yet. */
  feePerThousand: number | null;
  /** EUR sent in `today`'s calendar year. */
  yearSent: number;
  /** yearSent ÷ months elapsed this year (incl. the current month); null if no sends this year. */
  yearRunRate: number | null;
  /** SUM(total_cost − inr_received/mid) over rows with a mid-market rate set. */
  lostVsMid: number;
  /** How many rows have a mid-market rate (the basis for lostVsMid). */
  lostVsMidCount: number;
  /** EUR sent per calendar month, contiguous from first send to last. */
  monthly: { month: string; sent: number }[];
}

/**
 * Aggregate remittance KPIs. `today` is passed in (YYYY-MM-DD) to keep this
 * pure — the calendar year and run-rate denominator derive from it.
 */
export function remittanceKpis(remittances: Remittance[], today: string): RemittanceKpis {
  let allTimeSent = 0;
  let allTimeFees = 0;
  let yearSent = 0;
  let lostVsMid = 0;
  let lostVsMidCount = 0;
  let unallocatedEurCost = 0;
  let unallocatedCount = 0;
  const year = today.slice(0, 4);
  const perMonth = new Map<string, number>();
  for (const r of remittances) {
    if ((r.unallocated_eur_cost ?? 0) > 0) {
      unallocatedEurCost += r.unallocated_eur_cost!;
      unallocatedCount++;
    }
    allTimeSent += r.eur_sent;
    allTimeFees += r.fee;
    if (r.date.slice(0, 4) === year) yearSent += r.eur_sent;
    if (r.mid_market_rate && r.mid_market_rate > 0) {
      lostVsMid += remittanceTotalCost(r) - r.inr_received / r.mid_market_rate;
      lostVsMidCount++;
    }
    const m = monthKey(r.date);
    perMonth.set(m, (perMonth.get(m) ?? 0) + r.eur_sent);
  }
  allTimeSent = round2(allTimeSent);
  allTimeFees = round2(allTimeFees);
  yearSent = round2(yearSent);
  // Contiguous month axis (zero-filled) so gaps between sends stay visible.
  const monthly: { month: string; sent: number }[] = [];
  const keys = [...perMonth.keys()].sort();
  if (keys.length) {
    const [fy, fm] = keys[0].split('-').map(Number);
    const [ly, lm] = keys[keys.length - 1].split('-').map(Number);
    for (let t = fy * 12 + (fm - 1); t <= ly * 12 + (lm - 1); t++) {
      const month = `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
      monthly.push({ month, sent: round2(perMonth.get(month) ?? 0) });
    }
  }
  const monthsElapsed = Number(today.slice(5, 7)); // Jan = 1 … Dec = 12
  return {
    unallocatedEurCost: round2(unallocatedEurCost),
    unallocatedCount,
    allTimeSent,
    allTimeFees,
    feePerThousand: allTimeSent > 0 ? round2((allTimeFees / allTimeSent) * 1000) : null,
    yearSent,
    yearRunRate: yearSent > 0 ? round2(yearSent / monthsElapsed) : null,
    lostVsMid: round2(lostVsMid),
    lostVsMidCount,
    monthly,
  };
}

// ---- Card statements (rule 10) ---------------------------------------------

export function statementDerived(s: CardStatement): StatementDerived {
  return { ...s, paid_in_full: s.amount_paid >= s.statement_balance };
}

/** All-time interest + fees paid = SUM(interest_charged) + SUM(fees). */
export function totalInterestAndFees(statements: CardStatement[]): number {
  let total = 0;
  for (const s of statements) total += s.interest_charged + s.fees;
  return round2(total);
}

// ---- Goals (rule 12) -------------------------------------------------------

/**
 * `today` is passed in (YYYY-MM-DD) to keep this pure. est_completion is null
 * when there is no positive monthly contribution or the goal is already met.
 */
export function goalDerived(g: Goal, today: string): GoalDerived {
  const remaining = Math.max(round2(g.target - g.saved), 0);
  const progress = g.target > 0 ? Math.min(g.saved / g.target, 1) : 1;
  let months_to_goal: number | null = null;
  let est_completion: string | null = null;
  if (remaining <= 0) {
    months_to_goal = 0;
    est_completion = today;
  } else if (g.monthly_contribution > 0) {
    months_to_goal = Math.ceil(remaining / g.monthly_contribution);
    est_completion = addMonths(today, months_to_goal);
  }
  return { ...g, remaining, months_to_goal, progress, est_completion };
}

/** Add whole months to a YYYY-MM-DD date, clamping the day to month length. */
export function addMonths(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const total = (y * 12 + (m - 1)) + months;
  const yy = Math.floor(total / 12);
  const mm = (total % 12) + 1;
  const lastDay = new Date(yy, mm, 0).getDate();
  const dd = Math.min(d, lastDay);
  return `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}
