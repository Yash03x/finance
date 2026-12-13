// Data-access layer: trips (auto-detected suggestions + persisted budgets).

import type { Db } from '../db';
import type { Transaction, TripRecord, TripBudget, TripTransaction, TripCurrencySpend } from '../../shared/types';
import { detectTrips } from '../../shared/analysis';
import { spendingByCategory, round2 } from '../../shared/calc';
import { HttpError, nn, getTransactions } from './core';

export function getTrips(db: Db) {
  return { trips: detectTrips(getTransactions(db)) };
}

// ---- persisted trips (purpose-based budgets) -------------------------------

export function getTripBudgets(db: Db): TripBudget[] {
  const trips = db.prepare('SELECT * FROM trips ORDER BY start_date DESC, id DESC').all() as TripRecord[];
  return trips.map((t) => {
    const txns = db
      .prepare(`SELECT x.*, a.name AS account_name, a.currency AS account_currency
        FROM transactions x JOIN accounts a ON a.id = x.account_id
        WHERE x.trip_id = ? AND x.deleted_at IS NULL ORDER BY x.date, x.id`)
      .all(t.id) as TripTransaction[];
    const currencies = [...new Set(txns.map((x) => x.account_currency))].sort();
    const byAccountCurrency = currencies.map((currency) => tripCurrencySpend(txns, currency));
    const eur = byAccountCurrency.find((c) => c.currency === 'EUR') ?? tripCurrencySpend([], 'EUR');
    const { currency: _currency, ...eurSummary } = eur;
    return { ...t, ...eurSummary, count: txns.length, byAccountCurrency, transactions: txns };
  });
}

/** Separate billed currencies; merchant FX amounts are additional evidence, not more spending. */
function tripCurrencySpend(txns: TripTransaction[], currency: string): TripCurrencySpend {
  const rows = txns.filter((x) => x.account_currency === currency);
  const expenses = rows.filter((x) => x.type === 'expense');
  // Net of ALL positive expense rows (refunds, reimbursements) — the books' view.
  const total = round2(-expenses.reduce((s, x) => s + x.amount, 0));
  // Breakdown: gross charges vs money that came back as 'Reimbursement'.
  const gross = round2(-expenses.filter((x) => x.amount < 0).reduce((s, x) => s + x.amount, 0));
  const reimbursed = round2(
    expenses.filter((x) => x.amount > 0 && x.category === 'Reimbursement').reduce((s, x) => s + x.amount, 0),
  );
  const curMap = new Map<string, number>();
  for (const x of expenses) {
    const cur = x.fx_currency ?? currency;
    curMap.set(cur, round2((curMap.get(cur) ?? 0) - x.amount));
  }
  return {
    currency,
    total,
    gross,
    reimbursed,
    net: total,
    count: rows.length,
    byCategory: spendingByCategory(expenses),
    byCurrency: [...curMap.entries()].sort((a, b) => b[1] - a[1]).map(([currency, amount]) => ({ currency, amount })),
  };
}

export function createTrip(db: Db, t: Partial<TripRecord>): TripRecord {
  const info = db
    .prepare('INSERT INTO trips (name, country, start_date, end_date, notes, budget) VALUES (?, ?, ?, ?, ?, ?)')
    .run(t.name ?? 'New trip', nn(t.country ?? undefined), nn(t.start_date ?? undefined), nn(t.end_date ?? undefined), nn(t.notes ?? undefined), nn(t.budget ?? undefined));
  return db.prepare('SELECT * FROM trips WHERE id = ?').get(info.lastInsertRowid) as TripRecord;
}

export function updateTrip(db: Db, id: number, t: Partial<TripRecord>): TripRecord {
  const cur = db.prepare('SELECT * FROM trips WHERE id = ?').get(id) as TripRecord;
  if (!cur) throw new HttpError(404, 'Trip not found');
  db.prepare('UPDATE trips SET name=?, country=?, start_date=?, end_date=?, notes=?, budget=? WHERE id=?').run(
    t.name ?? cur.name,
    t.country === undefined ? cur.country : nn(t.country ?? undefined),
    t.start_date === undefined ? cur.start_date : nn(t.start_date ?? undefined),
    t.end_date === undefined ? cur.end_date : nn(t.end_date ?? undefined),
    t.notes === undefined ? cur.notes : nn(t.notes ?? undefined),
    t.budget === undefined ? cur.budget : nn(t.budget ?? undefined),
    id,
  );
  return db.prepare('SELECT * FROM trips WHERE id = ?').get(id) as TripRecord;
}

export function deleteTrip(db: Db, id: number): void {
  db.prepare('DELETE FROM trips WHERE id = ?').run(id); // FK sets trip_id = NULL on assigned txns
}

/**
 * Unassigned, non-deleted expenses that look like they belong to a trip:
 * dated within [start_date, end_date], OR paid in a foreign currency already
 * seen on the trip. Offsetting categories (Reimbursement/Reconciliation) are
 * excluded — they're not trip consumption.
 */
export function getSuggestedTripTransactions(db: Db, tripId: number): Transaction[] {
  const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(tripId) as TripRecord | undefined;
  if (!trip) throw new HttpError(404, 'Trip not found');
  // Foreign currencies already seen on the trip (EUR would match everything).
  const assigned = db
    .prepare("SELECT DISTINCT fx_currency AS c FROM transactions WHERE trip_id = ? AND type = 'expense' AND fx_currency IS NOT NULL AND fx_currency != 'EUR'")
    .all(tripId) as { c: string }[];
  const currencies = new Set(assigned.map((r) => r.c));
  if (!trip.start_date && !trip.end_date && currencies.size === 0) return [];
  const start = trip.start_date ?? trip.end_date;
  const end = trip.end_date ?? trip.start_date;
  const inRange = (d: string) => start !== null && end !== null && d >= start && d <= end;
  return getTransactions(db, { type: 'expense' }).filter(
    (t) =>
      t.trip_id == null &&
      t.category !== 'Reimbursement' &&
      t.category !== 'Reconciliation' &&
      (inRange(t.date) || (t.fx_currency !== null && currencies.has(t.fx_currency))),
  );
}

/** Assign (or clear, with tripId=null) a single transaction's trip. */
export function setTransactionTrip(db: Db, txnId: number, tripId: number | null): void {
  db.prepare('UPDATE transactions SET trip_id = ? WHERE id = ?').run(tripId, txnId);
}

/** Bulk-assign many transactions to one trip (used by the initial mapping). */
export function assignTransactionsToTrip(db: Db, tripId: number, txnIds: number[]): void {
  const stmt = db.prepare('UPDATE transactions SET trip_id = ? WHERE id = ?');
  db.transaction(() => {
    for (const id of txnIds) stmt.run(tripId, id);
  });
}
