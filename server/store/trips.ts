// Data-access layer: trips (auto-detected suggestions + persisted budgets).

import type { Db } from '../db';
import type { Transaction, TripRecord, TripBudget, TripTransaction, TripCurrencySpend } from '../../shared/types';
import { detectTrips } from '../../shared/analysis';
import { spendingByCategory, round2, tripAmount } from '../../shared/calc';
import { priceTrip, type TripHold, type TripReport } from '../../shared/tripCosts';
import type { TripSettings } from '../tripRates';
import { HttpError, nn, getTransactions } from './core';

export function getTrips(db: Db) {
  return { trips: detectTrips(getTransactions(db)) };
}

// ---- persisted trips (purpose-based budgets) -------------------------------

export function getTripBudgets(db: Db): TripBudget[] {
  const trips = db.prepare('SELECT * FROM trips ORDER BY start_date DESC, id DESC').all() as TripRecord[];
  const postings = db.prepare(`
    WITH links AS (
      SELECT id, trip_amount AS share FROM transactions WHERE trip_id = ?
      UNION ALL
      SELECT transaction_id, amount FROM trip_splits WHERE trip_id = ?
    )
    SELECT x.*, a.name AS account_name, a.currency AS account_currency, links.share
    FROM links JOIN transactions x ON x.id = links.id JOIN accounts a ON a.id = x.account_id
    WHERE x.deleted_at IS NULL ORDER BY x.date, x.id`);
  return trips.map((t) => {
    const txns = postings.all(t.id, t.id)
      .map(({ share, ...x }) => ({ ...x, trip_id: t.id, trip_amount: share })) as TripTransaction[];
    const currencies = [...new Set(txns.map((x) => x.account_currency))].sort();
    const byAccountCurrency = currencies.map((currency) => tripCurrencySpend(txns, currency));
    const eur = byAccountCurrency.find((c) => c.currency === 'EUR') ?? tripCurrencySpend([], 'EUR');
    const { currency: _currency, ...eurSummary } = eur;
    return { ...t, ...eurSummary, count: txns.length, byAccountCurrency, transactions: txns };
  });
}

/** Only explicitly assigned, outstanding purchase holds belong in a trip estimate. */
export function getTripReport(db: Db, { rates, fromMonth, displayNames }: TripSettings): TripReport {
  const pending = db.prepare(`
    SELECT h.id, h.trip_id, h.date, h.description, h.amount, a.currency AS account_currency
    FROM card_authorizations h JOIN accounts a ON a.id = h.account_id
    WHERE h.status = 'pending' AND h.posted_transaction_id IS NULL
      AND h.trip_id IS NOT NULL AND h.amount < 0
    ORDER BY h.date, h.id`).all() as TripHold[];
  const trips = getTripBudgets(db).map(t => ({
    ...priceTrip(t, pending.filter(h => h.trip_id === t.id), rates),
    displayName: displayNames?.get(t.name),
  }));
  return { trips, fromMonth };
}

/** Separate billed currencies; merchant FX amounts are additional evidence, not more spending. */
function tripCurrencySpend(txns: TripTransaction[], currency: string): TripCurrencySpend {
  const rows = txns.filter((x) => x.account_currency === currency);
  const expenses = rows.filter((x) => x.type === 'expense')
    .map(x => ({ ...x, amount: tripAmount(x) }));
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
    .prepare(`SELECT DISTINCT fx_currency AS c FROM transactions
      WHERE (trip_id = ? OR id IN (SELECT transaction_id FROM trip_splits WHERE trip_id = ?))
        AND deleted_at IS NULL AND type = 'expense' AND fx_currency IS NOT NULL AND fx_currency != 'EUR'`)
    .all(tripId, tripId) as { c: string }[];
  const currencies = new Set(assigned.map((r) => r.c));
  if (!trip.start_date && !trip.end_date && currencies.size === 0) return [];
  const start = trip.start_date ?? trip.end_date;
  const end = trip.end_date ?? trip.start_date;
  const inRange = (d: string) => start !== null && end !== null && d >= start && d <= end;
  return getTransactions(db, { type: 'expense' }).filter(
    (t) =>
      t.trip_id == null && !t.trip_splits?.length &&
      t.category !== 'Reimbursement' &&
      t.category !== 'Reconciliation' &&
      (inRange(t.date) || (t.fx_currency !== null && currencies.has(t.fx_currency))),
  );
}

// A repeat assignment keeps the recorded share. Moving a row never carries
// the previous trip's share over to a different trip.
export function prepareTripAssignment(db: Db) {
  const split = db.prepare('SELECT 1 FROM trip_splits WHERE transaction_id = ?');
  const stmt = db.prepare(`UPDATE transactions
    SET trip_amount = CASE WHEN trip_id = ? THEN trip_amount END, trip_id = ?
    WHERE id = ? AND deleted_at IS NULL`);
  return (txnId: number, tripId: number | null) => {
    if (split.get(txnId)) throw new HttpError(409, 'Remove the individual shares on the Trips page first.');
    return stmt.run(tripId, tripId, txnId);
  };
}

/** Omit share to retain an existing allocation. Explicit null uses the full posting. */
export function setTransactionTrip(db: Db, txnId: number, tripId: number | null, share?: number | null): void {
  if (share === undefined) {
    prepareTripAssignment(db)(txnId, tripId);
    return;
  }
  if (db.prepare('SELECT 1 FROM trip_splits WHERE transaction_id = ?').get(txnId)) {
    throw new HttpError(409, 'Remove the individual shares on the Trips page first.');
  }
  if (share !== null) {
    const row = db.prepare('SELECT amount, type FROM transactions WHERE id = ? AND deleted_at IS NULL').get(txnId);
    if (!row) throw new HttpError(404, 'Transaction not found');
    if (tripId == null || row.type !== 'expense' || !Number.isFinite(share) || share === 0 ||
        round2(share) !== share || Math.sign(share) !== Math.sign(row.amount) || Math.abs(share) > Math.abs(row.amount)) {
      throw new HttpError(400, 'Use a nonzero trip share with the same sign as the posting and no more than its full amount.');
    }
  }
  db.prepare('UPDATE transactions SET trip_id = ?, trip_amount = ? WHERE id = ? AND deleted_at IS NULL')
    .run(tripId, share, txnId);
}

export function removeTripAssignment(db: Db, tripId: number, txnId: number): void {
  db.transaction(() => {
    db.prepare(`DELETE FROM trip_splits WHERE transaction_id = ? AND trip_id = ?
      AND EXISTS (SELECT 1 FROM transactions WHERE id = ? AND deleted_at IS NULL)`).run(txnId, tripId, txnId);
    db.prepare(`UPDATE transactions SET trip_id = NULL, trip_amount = NULL
      WHERE id = ? AND trip_id = ? AND deleted_at IS NULL`).run(txnId, tripId);
  });
}

/** Bulk-assign many transactions to one trip (used by the initial mapping). */
export function assignTransactionsToTrip(db: Db, tripId: number, txnIds: number[]): void {
  const assign = prepareTripAssignment(db);
  db.transaction(() => {
    for (const id of txnIds) assign(id, tripId);
  });
}
