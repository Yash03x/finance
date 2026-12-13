import type { Db } from '../../db';
import { analyticsProfile } from '../../analyticsProfile';
import type { Transaction } from '../../../shared/types';
import { detectRecurring, recurringSummary } from '../../../shared/analysis';
import { accountBalances, round2 } from '../../../shared/calc';
import { getAccounts } from '../accounts';
import { cardCycleDates, getStatementRecords } from '../cards';
import { getTransactions } from '../core';

function recurringGroups(db: Db, txns: Transaction[], referenceDate?: string) {
  const ignored = new Set<string>(db.prepare('SELECT merchant_key FROM recurring_ignores').all().map((r) => r.merchant_key));
  const forced = new Set<string>(db.prepare('SELECT merchant_key FROM recurring_forced').all().map((r) => r.merchant_key));
  return { ignored, all: detectRecurring(txns, forced, referenceDate) };
}

export function getRecurring(db: Db) {
  // The recurring page checks for overdue bills against today. Projections use the latest ledger date.
  const today = new Date().toISOString().slice(0, 10);
  const { ignored, all } = recurringGroups(db, getTransactions(db), today);
  // Fully-detected groups: 3+ charges over 3+ months, or user-forced. Near-miss
  // candidates surface separately below for a confirm/dismiss decision.
  const groups = all.filter((g) => !ignored.has(g.key) && (g.forced || (g.count >= 3 && g.months >= 3)));
  const candidates = all.filter((g) => g.candidate && !ignored.has(g.key) && !g.forced);
  const hidden = all
    .filter((g) => ignored.has(g.key))
    .map((g) => ({ key: g.key, label: g.label, monthlyCost: g.monthlyCost }));
  // recurringSummary already drops lapsed groups (overdue >2 intervals) from the
  // monthly total; they stay in `groups` so the UI can flag them "lapsed?".
  return { groups, candidates, summary: recurringSummary(groups), hidden };
}

/** Mark a detected merchant as "not recurring" so it stays hidden. */
export function ignoreRecurring(db: Db, key: string, label: string | null, now: string): void {
  if (!key) return;
  db.prepare(
    'INSERT OR REPLACE INTO recurring_ignores (merchant_key, label, created_at) VALUES (?,?,?)',
  ).run(key, label ?? null, now);
}

/** Un-hide a previously dismissed merchant. */
export function unignoreRecurring(db: Db, key: string): void {
  db.prepare('DELETE FROM recurring_ignores WHERE merchant_key = ?').run(key);
}

/** Force a merchant into the recurring list even if it lacks enough history. */
export function forceRecurring(db: Db, key: string, label: string | null, now: string): void {
  if (!key) return;
  // A forced merchant can't also be hidden — clear any ignore.
  unignoreRecurring(db, key);
  db.prepare(
    'INSERT OR REPLACE INTO recurring_forced (merchant_key, label, created_at) VALUES (?,?,?)',
  ).run(key, label ?? null, now);
}

/** Undo a manual "mark as recurring". */
export function unforceRecurring(db: Db, key: string): void {
  db.prepare('DELETE FROM recurring_forced WHERE merchant_key = ?').run(key);
}

// Use a single charge to avoid double billing. Ignore unusually small last charges.
function typicalAmount(g: { currentAmount: number; transactions: Transaction[] }): number {
  const recent = [...g.transactions]
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, 3)
    .map((t) => Math.abs(t.amount))
    .sort((a, b) => a - b);
  if (!recent.length) return g.currentAmount;
  const median = recent[Math.floor(recent.length / 2)];
  return g.currentAmount < 0.5 * median ? round2(median) : g.currentAmount;
}

export function regularBills(db: Db, txns: Transaction[], labels: ReadonlyMap<string, string>) {
  const { ignored, all } = recurringGroups(db, txns);
  return all
    .filter((g) => g.regular && !ignored.has(g.key))
    .map((group) => ({ group, label: labels.get(group.key) ?? group.label, amount: typicalAmount(group) }));
}

// ---- Coming up (next ~month of known bills) ---------------------------------

export interface UpcomingItem {
  date: string; // ISO yyyy-mm-dd
  label: string;
  amount: number; // positive magnitude (money due out)
  source: 'recurring' | 'statement' | 'sweep';
}

// The newest ledger date anchors the upcoming window. Installments already
// appear as recurring bills, so projected installments are never added here.
export function getUpcoming(db: Db, profile = analyticsProfile): UpcomingItem[] {
  const accounts = getAccounts(db);
  const txns = getTransactions(db);
  if (!txns.length) return [];

  const addDays = (iso: string, days: number): string =>
    new Date(Date.parse(iso) + days * 86_400_000).toISOString().slice(0, 10);
  const today = txns.reduce((mx, t) => (t.date > mx ? t.date : mx), txns[0].date);
  const limit = addDays(today, 35);
  const externalIds = new Set(accounts.filter((a) => a.type === 'external').map((a) => a.id));

  const items: UpcomingItem[] = [];

  // (1) Regular recurring bills — next expected charge inside the window.
  for (const { group: g, label, amount } of regularBills(db, txns, profile.recurringLabels)) {
    if (g.accountIds.every((id) => externalIds.has(id))) continue;
    const next =
      g.nextExpectedDate ?? (g.avgIntervalDays > 0 ? addDays(g.lastDate, g.avgIntervalDays) : null);
    if (!next || next < today || next > limit) continue;
    items.push({ date: next, label, amount, source: 'recurring' });
  }

  // (2) Card statements with a future due date and an unpaid remainder.
  const statements = getStatementRecords(db);
  const nameOf = new Map(accounts.map((a) => [a.id, a.name]));
  for (const s of statements) {
    if (!s.due_date || s.due_date <= today || s.due_date > limit) continue;
    const remaining = round2(s.statement_balance - s.amount_paid);
    if (remaining <= 0) continue;
    items.push({
      date: s.due_date,
      label: `${nameOf.get(s.card_account_id) ?? 'Card'} statement due`,
      amount: remaining,
      source: 'statement',
    });
  }

  // A cycle day alone does not establish a full-balance auto-debit.
  const sweepCard = accounts.find((a) =>
    a.name === profile.sweepCard && a.type === 'credit_card' && a.cycle_day,
  );
  if (sweepCard) {
    const bal = accountBalances(accounts, txns);
    const owed = round2(Math.max(0, -(bal.get(sweepCard.id) ?? 0)));
    if (owed > 0) {
      const { cycleEnd: next } = cardCycleDates(today, sweepCard.cycle_day!);
      if (next <= limit) {
        items.push({ date: next, label: `${sweepCard.name} auto-debit (~ full balance)`, amount: owed, source: 'sweep' });
      }
    }
  }

  items.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.amount - a.amount));
  return items;
}
