import type { Db } from '../../db';
import type { Transaction } from '../../../shared/types';
import { topExpenses, topMerchants } from '../../../shared/analysis';
import {
  accountBalances, allMonths, lastMonths, monthKey, monthlySeries, monthlySummary,
  netLiquidPosition, owedOnCards, round2, netExpensesByCategory, sum, totalInterestAndFees,
} from '../../../shared/calc';
import { monthlyHistory } from '../../../shared/monthlyHistory';
import { getTransactions, lastCompleteMonth } from '../core';
import { getAccounts, getAccountsWithBalances } from '../accounts';
import { getStatementRecords } from '../cards';

export function getMonthlyHistory(db: Db) {
  const accounts = getAccounts(db);
  const txns = getTransactions(db);
  return monthlyHistory(accounts, txns, lastCompleteMonth(accounts, txns));
}

// ---- Summaries & dashboard -------------------------------------------------

export function getSummary(db: Db) {
  const accounts = getAccountsWithBalances(db);
  const txns = getTransactions(db);
  const statements = getStatementRecords(db);
  const liquidCash = accounts
    .filter((a) => a.liquid)
    .map((a) => ({ id: a.id, name: a.name, type: a.type }));

  // Safety net = money you can actually access now: cash on hand + unused credit.
  let availableCash = 0;
  let availableCredit = 0;
  const cards: { id: number; name: string; limit: number; owed: number; pending: number; total_with_pending: number; available: number }[] = [];
  for (const a of accounts) {
    const b = a.balance;
    if (!a.is_liability && (a.type === 'current' || a.type === 'savings' || a.type === 'wallet')) availableCash += b;
    if (a.type === 'credit_card') {
      const owed = Math.max(0, -b);
      const pending = round2(-(a.pending_balance ?? 0));
      const total_with_pending = round2(Math.max(0, -(b + (a.pending_balance ?? 0))));
      const limit = a.credit_limit ?? 0;
      const available = round2(Math.max(0, limit - total_with_pending));
      availableCredit += available;
      cards.push({ id: a.id, name: a.name, limit: round2(limit), owed: round2(owed), pending, total_with_pending, available });
    }
  }
  availableCash = round2(availableCash);
  availableCredit = round2(availableCredit);

  return {
    net_liquid_position: netLiquidPosition(accounts, txns),
    owed_on_cards: owedOnCards(accounts, txns),
    all_time_interest_and_fees: totalInterestAndFees(statements),
    liquid_accounts: liquidCash,
    safety_net: round2(availableCash + availableCredit),
    available_cash: availableCash,
    available_credit: availableCredit,
    credit_cards: cards,
    borrowing_accounts: accounts.filter((a) => a.is_liability).map((a) => ({
      id: a.id, name: a.name, owed: round2(Math.max(0, -a.balance)),
    })).filter((a) => a.owed > 0),
  };
}

// Older ledgers without coverage dates prefer a month with income.
function latestActiveMonth(txns: Transaction[], months: string[], field: 'income' | 'spending') {
  return [...months].reverse().find((m) => monthlySummary(txns, m)[field] > 0);
}

export function getDashboard(db: Db, requestedMonth?: string) {
  const accounts = getAccounts(db);
  const txns = getTransactions(db);
  const statements = getStatementRecords(db);
  const all = allMonths(txns);
  const completeThrough = lastCompleteMonth(accounts, txns);
  const currentMonth = monthKey(new Date().toISOString());
  // Keep the detail panels on a complete month by default.
  const anchorMonth =
    requestedMonth ||
    completeThrough ||
    latestActiveMonth(txns, all, 'income') ||
    latestActiveMonth(txns, all, 'spending') ||
    all.at(-1) ||
    currentMonth;
  const latestRecordedMonth = all.at(-1);
  const chartMonth = !requestedMonth && latestRecordedMonth && latestRecordedMonth > anchorMonth
    ? latestRecordedMonth
    : anchorMonth;
  const series = monthlySeries(txns, lastMonths(chartMonth, 12)).map((point) => ({
    ...point,
    partial: completeThrough ? point.month > completeThrough : point.month >= currentMonth,
  }));
  const recent = txns.slice(0, 12);
  const prevM = lastMonths(anchorMonth, 2)[0];
  const [ay, am] = anchorMonth.split('-');
  const prevY = `${Number(ay) - 1}-${am}`;
  return {
    month: anchorMonth,
    net_liquid_position: netLiquidPosition(accounts, txns),
    owed_on_cards: owedOnCards(accounts, txns),
    all_time_interest_and_fees: totalInterestAndFees(statements),
    this_month: monthlySummary(txns, anchorMonth),
    prev_month: { month: prevM, ...monthlySummary(txns, prevM) },
    prev_year: { month: prevY, ...monthlySummary(txns, prevY) },
    series,
    spending_by_category: netExpensesByCategory(txns, anchorMonth),
    top_expenses: topExpenses(txns, anchorMonth, 8),
    top_merchants: topMerchants(txns, anchorMonth, 8),
    recent,
    available_months: all,
  };
}

// Include live activity in the current month only. Longer ranges use the reporting cutoff.
export function getOverview(db: Db) {
  const accounts = getAccounts(db);
  const txns = getTransactions(db);
  const statements = getStatementRecords(db);
  const bal = accountBalances(accounts, txns);
  const months = allMonths(txns);
  const anchor =
    lastCompleteMonth(accounts, txns) ||
    latestActiveMonth(txns, months, 'income') ||
    months.at(-1) ||
    monthKey(new Date().toISOString());
  const series = monthlySeries(txns, months);

  const rangeFor = (fromMonth: string, toMonth: string = anchor) => {
    const ms = series.filter(({ month }) => month >= fromMonth && month <= toMonth);
    const income = sum(ms.map((point) => point.income));
    const spending = sum(ms.map((point) => point.spending));
    const net = round2(income - spending);
    return {
      from: ms[0]?.month ?? fromMonth,
      to: toMonth,
      months: ms.length,
      income,
      spending,
      net,
      savingsRate: income ? net / income : null,
      avgMonthlyNet: ms.length ? round2(net / ms.length) : 0,
      avgMonthlySpending: ms.length ? round2(spending / ms.length) : 0,
    };
  };

  const external = accounts.find((a) => a.type === 'external');
  // "This month" = the latest month with any activity (may be a live, in-progress
  // month past the last fully-reconciled one). The 6-month and all-time windows stay
  // capped at `anchor` so a partial month can't skew their averages/savings rate.
  const liveMonth = months[months.length - 1] ?? anchor;
  return {
    anchor,
    completeThrough: anchor,
    net_liquid_position: netLiquidPosition(accounts, txns),
    owed_on_cards: owedOnCards(accounts, txns),
    money_out: external ? bal.get(external.id) ?? 0 : 0,
    all_time_interest_and_fees: totalInterestAndFees(statements),
    month: rangeFor(liveMonth, liveMonth),
    monthIsPartial: liveMonth > anchor,
    sixMonths: rangeFor(lastMonths(anchor, 6)[0]),
    allTime: rangeFor(months[0] ?? anchor),
  };
}
