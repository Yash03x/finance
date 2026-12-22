import type { Db } from '../../db';
import type { Remittance } from '../../../shared/types';
import {
  monthKey, monthlySeries, monthlySummary, netLiquidPosition,
  remittanceTotalCost, round2, spendingByCategory, sum,
} from '../../../shared/calc';
import { bookedRemittanceFees } from '../../../shared/financing';
import { getAccounts } from '../accounts';
import { getStatementRecords } from '../cards';
import { getTransactions, lastCompleteMonth } from '../core';
import { reportingPeriod } from './period';

/**
 * Monthly trends: per-category spend over time, the income/spend/net series, and
 * net-liquid position at each month-end. Capped at the last fully-reconciled
 * month so a partial latest month doesn't create a misleading dip.
 */
export function getTrends(db: Db) {
  const { accounts, txns, complete, months, latestMonth } = reportingPeriod(db);
  const monthSet = new Set(months);

  const series = monthlySeries(txns, months);

  // Category × month matrix (expenses, net of refunds).
  const catMonth = new Map<string, Map<string, number>>();
  for (const t of txns) {
    if (t.type !== 'expense') continue;
    const m = monthKey(t.date);
    if (!monthSet.has(m)) continue;
    const cat = t.category ?? 'Uncategorized';
    const inner = catMonth.get(cat) ?? new Map<string, number>();
    inner.set(m, (inner.get(m) ?? 0) + t.amount);
    catMonth.set(cat, inner);
  }
  const categories = [...catMonth.entries()]
    .map(([category, inner]) => {
      const monthly = months.map((m) => round2(-(inner.get(m) ?? 0)));
      const total = round2(monthly.reduce((a, b) => a + b, 0));
      const activeMonths = monthly.filter((v) => v !== 0);
      const activeAvg = activeMonths.length ? round2(activeMonths.reduce((a, b) => a + b, 0) / activeMonths.length) : 0;
      const recent = monthly.slice(-3);
      const prior = monthly.slice(0, -3);
      const recentAvg = recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : 0;
      const priorAvg = prior.length ? prior.reduce((a, b) => a + b, 0) / prior.length : 0;
      const trend: 'up' | 'down' | 'flat' =
        priorAvg === 0 ? 'flat' : recentAvg > priorAvg * 1.15 ? 'up' : recentAvg < priorAvg * 0.85 ? 'down' : 'flat';
      return {
        category,
        total,
        monthly,
        avg: round2(total / Math.max(months.length, 1)),
        activeAvg,
        trend,
        last: monthly[monthly.length - 1] ?? 0,
      };
    })
    .filter((c) => c.total > 0)
    .sort((a, b) => b.total - a.total);

  // Track liquid accounts separately from the total across all accounts.
  const liquidIds = new Set(accounts.filter((a) => a.liquid).map((a) => a.id));
  let runLiq = round2(accounts.filter((a) => a.liquid).reduce((s, a) => s + a.opening_balance, 0));
  let runTotal = round2(accounts.reduce((s, a) => s + a.opening_balance, 0));
  const liqDelta = new Map<string, number>();
  const allDelta = new Map<string, number>();
  for (const t of txns) {
    const m = monthKey(t.date);
    allDelta.set(m, (allDelta.get(m) ?? 0) + t.amount);
    if (liquidIds.has(t.account_id)) liqDelta.set(m, (liqDelta.get(m) ?? 0) + t.amount);
  }
  const netWorth = months.map((m) => {
    runLiq = round2(runLiq + (liqDelta.get(m) ?? 0));
    runTotal = round2(runTotal + (allDelta.get(m) ?? 0));
    return { month: m, netLiquid: runLiq, total: runTotal };
  });
  // Append current balances when transactions extend past the last covered month.
  const currentNetLiquid = netLiquidPosition(accounts, txns);
  const currentTotal = round2(
    accounts.reduce((s, a) => s + a.opening_balance, 0) + txns.reduce((s, t) => s + t.amount, 0),
  );
  const lastMonth = months[months.length - 1];
  if (latestMonth && lastMonth && latestMonth > lastMonth) {
    netWorth.push({ month: latestMonth, netLiquid: currentNetLiquid, total: currentTotal });
  }

  return { months, series, categories, netWorth, currentNetLiquid, completeThrough: complete };
}

function remittanceRows(db: Db) {
  return db.prepare('SELECT * FROM remittances').all() as Remittance[];
}

// ---- Yearly (tax-relevant) summary -----------------------------------------

export function getYearlySummary(db: Db) {
  const txns = getTransactions(db);
  const remits = remittanceRows(db);
  const statements = getStatementRecords(db);
  const years = [...new Set(txns.map((t) => t.date.slice(0, 4)))].sort();
  return years.map((y) => {
    const yt = txns.filter((t) => t.date.slice(0, 4) === y);
    const { income, spending, net } = monthlySummary(yt);
    const yr = remits.filter((r) => r.date.slice(0, 4) === y);
    const eurSent = round2(yr.reduce((s, r) => s + remittanceTotalCost(r), 0));
    const inrRecv = round2(yr.reduce((s, r) => s + r.inr_received, 0));
    const ys = statements.filter((s) => s.statement_month.slice(0, 4) === y);
    const interestFees = round2(ys.reduce((s, st) => s + st.interest_charged + st.fees, 0));
    return {
      year: y,
      income,
      spending,
      net,
      by_category: spendingByCategory(yt),
      eur_sent_india: eurSent,
      inr_received: inrRecv,
      blended_rate: eurSent > 0 ? round2(inrRecv / eurSent) : null,
      interest_fees: interestFees,
    };
  });
}

// ---- Financing costs (interest + card fees + remittance fees) ---------------

/**
 * What borrowing and moving money actually costs, per month: card interest
 * ('Interest Paid' expenses), bank/card fees ('Bank/Card Fees' expenses) and
 * remittance fees (from the remittances table). Capped at the last fully-
 * reconciled month so a partial month can't understate the trend.
 */
export function getFinancingCosts(db: Db) {
  const { txns, months } = reportingPeriod(db);
  const idx = new Map(months.map((m, i) => [m, i]));

  const interest = months.map(() => 0);
  const cardFees = months.map(() => 0);
  const remitFees = months.map(() => 0);
  const remits = remittanceRows(db);
  const booked = bookedRemittanceFees(txns, remits);
  for (const t of txns) {
    if (t.type !== 'expense') continue;
    const i = idx.get(monthKey(t.date));
    if (i === undefined) continue;
    // Expenses are negative; negate so a cost is positive (fee refunds subtract).
    if (t.category === 'Interest Paid') interest[i] += -t.amount;
    else if (t.category === 'Bank/Card Fees') cardFees[i] += -t.amount - (booked.get(t.id) ?? 0);
  }
  for (const r of remits) {
    const i = idx.get(r.date.slice(0, 7));
    if (i !== undefined) remitFees[i] += r.fee;
  }
  const series = {
    interest: interest.map(round2),
    cardFees: cardFees.map(round2),
    remitFees: remitFees.map(round2),
  };
  const totals = {
    interest: sum(series.interest),
    cardFees: sum(series.cardFees),
    remitFees: sum(series.remitFees),
    all: 0,
  };
  totals.all = round2(totals.interest + totals.cardFees + totals.remitFees);
  return { months, series, totals };
}

// ---- Friend ledger (fronted vs repaid, by counterparty) ----------------------

/**
 * Who owes whom: 'Friend spend (fronted)' expenses (negative = you paid for them)
 * netted against 'Reimbursement' entries (positive = they paid you back), grouped
 * by counterparty. Sorted net ascending, so people who still owe you come first.
 * Both categories are offsetting — never own consumption — so this ledger is the
 * only place they're read as a running balance.
 */
export function getFriendLedger(db: Db) {
  const txns = getTransactions(db);
  const FRONTED = 'Friend spend (fronted)';
  const REPAID = 'Reimbursement';
  const rows = new Map<
    string,
    { counterparty: string; fronted: number; repaid: number; lastDate: string; txnCount: number }
  >();
  for (const t of txns) {
    if (t.category !== FRONTED && t.category !== REPAID) continue;
    const key = t.counterparty?.trim() || '(no counterparty)';
    const row = rows.get(key) ?? { counterparty: key, fronted: 0, repaid: 0, lastDate: t.date, txnCount: 0 };
    if (t.category === FRONTED) row.fronted += t.amount;
    else row.repaid += t.amount;
    if (t.date > row.lastDate) row.lastDate = t.date;
    row.txnCount += 1;
    rows.set(key, row);
  }
  return [...rows.values()]
    .map((r) => ({
      ...r,
      fronted: round2(r.fronted),
      repaid: round2(r.repaid),
      net: round2(r.fronted + r.repaid),
    }))
    .sort((a, b) => a.net - b.net || (a.lastDate < b.lastDate ? 1 : -1));
}

// ---- Cashflow (gross in/out + income→categories Sankey) --------------------

export function getCashflow(db: Db) {
  const { accounts, txns, complete, months } = reportingPeriod(db);
  const externalId = accounts.find((a) => a.type === 'external')?.id;

  const flow = months.map((m) => {
    const mt = txns.filter((t) => t.date.slice(0, 7) === m);
    const { income: inflow, spending: outflow, net } = monthlySummary(mt);
    const india = round2(mt.filter((t) => t.account_id === externalId && t.amount > 0).reduce((s, t) => s + t.amount, 0));
    return { month: m, inflow, outflow, india, net };
  });

  // Sankey: Income → top categories (+ Other) → and → To India / Net flow
  const period = txns.filter((t) => !complete || monthKey(t.date) <= complete);
  const { income } = monthlySummary(period);
  const cats = spendingByCategory(period);
  const top = cats.slice(0, 8);
  const otherSpend = round2(cats.slice(8).reduce((s, c) => s + c.amount, 0));
  const india = round2(period.filter((t) => t.account_id === externalId && t.amount > 0).reduce((s, t) => s + t.amount, 0));
  const totalSpend = round2(cats.reduce((s, c) => s + c.amount, 0));
  const netFlow = round2(income - totalSpend - india);

  const nodeNames = ['Income', ...top.map((c) => c.category)];
  if (otherSpend > 0) nodeNames.push('Other');
  if (india > 0) nodeNames.push('To India');
  if (netFlow > 0) nodeNames.push('Net flow');
  const idx = (name: string) => nodeNames.indexOf(name);
  const links: { source: number; target: number; value: number }[] = [];
  for (const c of top) if (c.amount > 0) links.push({ source: 0, target: idx(c.category), value: c.amount });
  if (otherSpend > 0) links.push({ source: 0, target: idx('Other'), value: otherSpend });
  if (india > 0) links.push({ source: 0, target: idx('To India'), value: india });
  if (netFlow > 0) links.push({ source: 0, target: idx('Net flow'), value: netFlow });

  return {
    flow,
    sankey: { nodes: nodeNames.map((name) => ({ name })), links },
    totals: { income, spending: totalSpend, india, netFlow },
    completeThrough: complete,
  };
}


// ---- Combined monthly spending (both books, in euros) -----------------------

// Count only expenses at the point of use, excluding transfers between books.
// Report family support separately and convert INR at the monthly reference rate.
export function getCombinedSpending(db: Db) {
  const rates = db.prepare('SELECT month, eur_inr FROM fx_rates ORDER BY month').all() as
    { month: string; eur_inr: number }[];
  const rateFor = (m: string): number | null => {
    let best: number | null = null;
    for (const r of rates) {
      if (r.month <= m) best = r.eur_inr;
      else break;
    }
    return best ?? (rates[0]?.eur_inr ?? null);
  };

  const euAccounts = getAccounts(db, 'EU');
  const euTxns = getTransactions(db, { book: 'EU' });
  const inTxns = getTransactions(db, { book: 'IN' });
  const complete = lastCompleteMonth(euAccounts, euTxns);

  const bucket = new Map<string, { germany: number; indiaOwn: number; indiaFamily: number }>();
  const touch = (m: string) => {
    let b = bucket.get(m);
    if (!b) { b = { germany: 0, indiaOwn: 0, indiaFamily: 0 }; bucket.set(m, b); }
    return b;
  };
  for (const t of euTxns) {
    if (t.type !== 'expense') continue;
    touch(t.date.slice(0, 7)).germany += -t.amount; // positive = spent
  }
  for (const t of inTxns) {
    if (t.type !== 'expense') continue;
    const m = t.date.slice(0, 7);
    const rate = rateFor(m);
    if (!rate) continue;
    const eur = -t.amount / rate;
    if (t.category === 'Family Support') touch(m).indiaFamily += eur;
    else touch(m).indiaOwn += eur;
  }

  const months = [...bucket.keys()].filter((m) => !complete || m <= complete).sort();
  const rows = months.map((m) => {
    const b = bucket.get(m)!;
    const germany = round2(b.germany);
    const indiaOwn = round2(b.indiaOwn);
    const indiaFamily = round2(b.indiaFamily);
    return {
      month: m,
      germany,
      indiaOwn,
      indiaFamily,
      consumption: round2(germany + indiaOwn),
      total: round2(germany + indiaOwn + indiaFamily), // incl. family support
      eurInr: rateFor(m),
    };
  });
  const totalFor = (k: 'germany' | 'indiaOwn' | 'indiaFamily' | 'total' | 'consumption') =>
    sum(rows.map((row) => row[k]));
  const totals = {
    germany: totalFor('germany'),
    indiaOwn: totalFor('indiaOwn'),
    indiaFamily: totalFor('indiaFamily'),
    consumption: totalFor('consumption'),
    total: totalFor('total'),
  };
  const n = Math.max(rows.length, 1);
  return {
    months: rows,
    totals,
    averages: {
      germany: round2(totals.germany / n),
      indiaOwn: round2(totals.indiaOwn / n),
      indiaFamily: round2(totals.indiaFamily / n),
      consumption: round2(totals.consumption / n),
      total: round2(totals.total / n),
    },
    completeThrough: complete,
  };
}
