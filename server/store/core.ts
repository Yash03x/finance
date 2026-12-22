// Shared internals for the data-access layer: the HttpError type, small helpers
// used across domains, and the widely-shared read helpers (getTransactions,
// lastCompleteMonth). Domain modules import from here.

import type { Db } from '../db';
import type { Account, Transaction } from '../../shared/types';
import { lastMonths, monthKey } from '../../shared/calc';

export const nn = <T>(v: T | undefined): T | null => (v === undefined ? null : (v as T));

// ---- Transactions read helper ----------------------------------------------

export interface TxnFilters {
  account_id?: number;
  type?: string;
  category?: string;
  from?: string;
  to?: string;
  q?: string;
  month?: string;
  /**
   * Which book to read. Defaults to 'EU' so every existing aggregate stays euro-only
   * and keeps reconciling to €0 — the Indian book is opt-in ('IN'), and 'all' is only
   * for cross-book tooling (import/export, trash). The two books are never summed:
   * money sent to India already left the euro world as spent-and-gone.
   */
  book?: 'EU' | 'IN' | 'all';
}

export function getTransactions(db: Db, f: TxnFilters = {}): Transaction[] {
  const where: string[] = ['deleted_at IS NULL']; // exclude soft-deleted (Trash)
  const params: unknown[] = [];
  const book = f.book ?? 'EU';
  if (book !== 'all') {
    where.push('account_id IN (SELECT id FROM accounts WHERE book = ?)');
    params.push(book);
  }
  if (f.account_id) {
    where.push('account_id = ?');
    params.push(f.account_id);
  }
  if (f.type) {
    where.push('type = ?');
    params.push(f.type);
  }
  if (f.category) {
    where.push('category = ?');
    params.push(f.category);
  }
  if (f.from) {
    where.push('date >= ?');
    params.push(f.from);
  }
  if (f.to) {
    where.push('date <= ?');
    params.push(f.to);
  }
  if (f.month) {
    where.push("substr(date, 1, 7) = ?");
    params.push(f.month);
  }
  if (f.q) {
    where.push("(description LIKE ? ESCAPE '\\' OR counterparty LIKE ? ESCAPE '\\' OR category LIKE ? ESCAPE '\\')");
    const like = `%${f.q.replace(/[\\%_]/g, (c) => '\\' + c)}%`; // escape LIKE metacharacters
    params.push(like, like, like);
  }
  const sql =
    'SELECT * FROM transactions' +
    (where.length ? ` WHERE ${where.join(' AND ')}` : '') +
    ' ORDER BY date DESC, id DESC';
  const rows = db.prepare(sql).all(...params) as Transaction[];
  // Keep the source row unique, including for balances and monthly totals.
  const parts = db.prepare('SELECT * FROM trip_splits ORDER BY transaction_id, trip_id').all();
  if (parts.length) {
    const sources = new Map(rows.map(t => [t.id, t]));
    for (const { transaction_id, trip_id, amount } of parts) {
      const source = sources.get(transaction_id);
      if (source) (source.trip_splits ??= []).push({ trip_id, amount });
    }
  }
  return rows;
}

// ---- Bulk-id guard ---------------------------------------------------------

const MAX_BULK = 50000;
export function capIds(ids: unknown): number[] {
  if (!Array.isArray(ids)) throw new HttpError(400, 'Expected an array of ids.');
  if (ids.length > MAX_BULK) throw new HttpError(413, `Too many items (max ${MAX_BULK}).`);
  return ids as number[];
}

/**
 * The latest month covered by all tracked bank/card accounts. Prefer confirmed
 * coverage dates, even on quiet accounts. For older ledgers without coverage
 * dates, use the last recorded activity as a reporting heuristic.
 */
export function lastCompleteMonth(accounts: Account[], txns: Transaction[], mode: 'report' | 'forecast' = 'report'): string | null {
  const covers: string[] = [];
  for (const a of accounts) {
    const wallet = mode === 'forecast' && a.type === 'wallet' && !a.is_liability && a.liquid;
    if (!wallet && a.type !== 'current' && a.type !== 'savings' && a.type !== 'credit_card') continue;
    if (mode === 'forecast' && (!a.liquid || a.currency !== 'EUR' || a.book === 'IN')) continue;
    if (a.data_through) {
      const through = new Date(`${a.data_through}T00:00:00Z`);
      if (Number.isFinite(through.getTime()) && through.toISOString().slice(0, 10) === a.data_through) {
        const month = monthKey(a.data_through);
        through.setUTCDate(through.getUTCDate() + 1);
        covers.push(through.getUTCDate() === 1 ? month : lastMonths(month, 2)[0]);
        continue;
      }
    }
    const dates = txns.filter((t) => t.account_id === a.id).map((t) => t.date).sort();
    if (!dates.length) continue;
    const d = dates[dates.length - 1];
    const month = monthKey(d);
    // A late posting can help date an older report. Forecast training still
    // requires the full month to have elapsed in the account's history.
    const dayAfter = new Date(d + 'T00:00:00Z');
    dayAfter.setUTCDate(dayAfter.getUTCDate() + 1);
    const covered = mode === 'forecast' ? dayAfter.getUTCDate() === 1 : Number(d.slice(8, 10)) >= 26;
    covers.push(covered ? month : lastMonths(month, 2)[0]);
  }
  return covers.length ? covers.sort()[0] : null;
}

// ---- error helper ----------------------------------------------------------

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
/** SQLite changes this value for commits through other connections, even
 * when a corrected or removed row leaves the latest booking date intact. */
export function externalRevision(db: Db): number {
  return db.prepare('PRAGMA data_version').get().data_version;
}
