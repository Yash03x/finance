// Data-access layer: transactions and transfers.

import crypto from 'node:crypto';
import type { Db } from '../db';
import type { Transaction } from '../../shared/types';
import { round2 } from '../../shared/calc';
import { detectCashAdvances } from '../../shared/analysis';
import { HttpError, nn, capIds, getTransactions } from './core';
import { getAccounts } from './accounts';
import { prepareTripAssignment } from './trips';

// ---- Transactions ----------------------------------------------------------

export function getTransaction(db: Db, id: number): Transaction | undefined {
  return db.prepare('SELECT * FROM transactions WHERE id = ?').get(id) as Transaction | undefined;
}

export interface TxnInput {
  date: string;
  account_id: number;
  type: 'income' | 'expense';
  category?: string | null;
  description?: string | null;
  amount: number;
  counterparty?: string | null;
  notes?: string | null;
  fx_amount?: number | null;
  fx_currency?: string | null;
}

export function createTransaction(db: Db, t: TxnInput): Transaction {
  if (t.type !== 'income' && t.type !== 'expense') {
    throw new HttpError(400, 'Use /api/transfers to create transfers');
  }
  const info = db
    .prepare(
      `INSERT INTO transactions
        (date, account_id, type, category, description, amount, fx_amount, fx_currency,
         transfer_group_id, is_cash_advance, counterparty, notes, is_seed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?, 0)`,
    )
    .run(
      t.date,
      t.account_id,
      t.type,
      nn(t.category ?? undefined),
      nn(t.description ?? undefined),
      round2(t.amount),
      nn(t.fx_amount ?? undefined),
      nn(t.fx_currency ?? undefined),
      nn(t.counterparty ?? undefined),
      nn(t.notes ?? undefined),
    );
  return getTransaction(db, info.lastInsertRowid)!;
}

export function updateTransaction(db: Db, id: number, t: Partial<TxnInput>): Transaction {
  const cur = getTransaction(db, id);
  if (!cur) throw new HttpError(404, 'Transaction not found');
  if (cur.type === 'transfer') {
    throw new HttpError(400, 'Edit transfers via /api/transfers/:group_id');
  }
  db.prepare(
    `UPDATE transactions SET date=?, account_id=?, type=?, category=?, description=?, amount=?,
      fx_amount=?, fx_currency=?, counterparty=?, notes=? WHERE id=?`,
  ).run(
    t.date ?? cur.date,
    t.account_id ?? cur.account_id,
    t.type ?? cur.type,
    t.category === undefined ? cur.category : nn(t.category ?? undefined),
    t.description === undefined ? cur.description : nn(t.description ?? undefined),
    t.amount === undefined ? cur.amount : round2(t.amount),
    t.fx_amount === undefined ? cur.fx_amount : nn(t.fx_amount ?? undefined),
    t.fx_currency === undefined ? cur.fx_currency : nn(t.fx_currency ?? undefined),
    t.counterparty === undefined ? cur.counterparty : nn(t.counterparty ?? undefined),
    t.notes === undefined ? cur.notes : nn(t.notes ?? undefined),
    id,
  );
  return getTransaction(db, id)!;
}

/**
 * Soft-delete (moves to Trash, recoverable). Deleting a transfer leg soft-deletes
 * BOTH legs (and any fee booked with the group). Returns the affected ids so the
 * UI can offer Undo.
 */
export function deleteTransaction(db: Db, id: number): { ids: number[] } {
  return bulkDeleteTransactions(db, [id]);
}

export function restoreTransactions(db: Db, idsIn: number[]): void {
  const ids = capIds(idsIn);
  if (!ids.length) return;
  // Restore one deletion event, including its fee but not a separately trashed fee.
  const selected = db.prepare(`SELECT transfer_group_id, deleted_at FROM transactions
    WHERE id = ? AND deleted_at IS NOT NULL`);
  const feeConflict = db.prepare(`SELECT 1 FROM transactions old JOIN transactions active
    ON active.transfer_group_id = old.transfer_group_id
    WHERE old.transfer_group_id = ? AND old.deleted_at = ? AND old.type = 'expense'
      AND active.type = 'expense' AND active.deleted_at IS NULL LIMIT 1`);
  const restore = db.prepare(`UPDATE transactions SET deleted_at = NULL
    WHERE id = ? OR (transfer_group_id = ? AND deleted_at = ?)`);
  db.transaction(() => {
    for (const id of ids) {
      const row = selected.get(id);
      if (!row) continue;
      if (row.transfer_group_id && feeConflict.get(row.transfer_group_id, row.deleted_at)) {
        throw new HttpError(409, 'This transfer already has a fee. Remove it before restoring the old fee.');
      }
      restore.run(id, row.transfer_group_id, row.deleted_at);
    }
  });
}

type DeletedTransaction = Transaction & { account_currency: string; account_name: string };

export function getDeletedTransactions(db: Db): DeletedTransaction[] {
  return db.prepare(`SELECT t.*, a.currency AS account_currency, a.name AS account_name
    FROM transactions t JOIN accounts a ON t.account_id = a.id
    WHERE t.deleted_at IS NOT NULL ORDER BY t.deleted_at DESC, t.id DESC`).all() as DeletedTransaction[];
}

/** Permanently remove trashed rows (all, or a specific set). */
export function purgeDeleted(db: Db, ids?: number[]): { purged: number } {
  if (ids !== undefined) {
    capIds(ids);
    if (!ids.length) return { purged: 0 };
    let purged = 0;
    const stmt = db.prepare('DELETE FROM transactions WHERE id = ? AND deleted_at IS NOT NULL');
    db.transaction(() => {
      for (const id of ids) purged += stmt.run(id).changes;
    });
    return { purged };
  }
  const info = db.prepare('DELETE FROM transactions WHERE deleted_at IS NOT NULL').run();
  return { purged: info.changes };
}

/** Bulk recategorize / assign-trip / flag-cash-advance a set of transactions.
 *  (Category never applies to transfer legs; is_cash_advance mostly DOES —
 *  that's how top-up transfers get flagged.) */
export function bulkUpdateTransactions(
  db: Db,
  idsIn: number[],
  set: { category?: string | null; trip_id?: number | null; is_cash_advance?: boolean },
): { updated: number } {
  const ids = capIds(idsIn);
  let updated = 0;
  const assign = set.trip_id !== undefined ? prepareTripAssignment(db) : null;
  db.transaction(() => {
    for (const id of ids) {
      if (set.category !== undefined) {
        updated += db.prepare('UPDATE transactions SET category = ? WHERE id = ? AND type != \'transfer\'').run(set.category, id).changes;
      }
      if (assign) assign(id, set.trip_id ?? null);
      if (set.is_cash_advance !== undefined) {
        updated += db.prepare('UPDATE transactions SET is_cash_advance = ? WHERE id = ?').run(set.is_cash_advance ? 1 : 0, id).changes;
      }
    }
  });
  return { updated };
}

/**
 * Transfer legs from a credit-card account that look like un-flagged cash
 * advances (wallet top-ups). Pure detection lives in shared/analysis; this
 * just threads the ledger + accounts through and returns full rows.
 */
export function getCashAdvanceSuggestions(db: Db): Transaction[] {
  const txns = getTransactions(db);
  const ids = new Set(detectCashAdvances(txns, getAccounts(db)));
  return txns.filter((t) => ids.has(t.id));
}

export function bulkDeleteTransactions(db: Db, idsIn: number[]): { ids: number[] } {
  const ids = capIds(idsIn);
  return db.transaction(() => {
    // Delete complete groups first, so selecting a fee before its legs still
    // produces one recoverable event. Explicit fee-only deletes stay independent.
    const groups = new Set<string>();
    const selected = db.prepare(`SELECT transfer_group_id FROM transactions
      WHERE id = ? AND type = 'transfer' AND deleted_at IS NULL`);
    for (const id of ids) {
      const group = selected.get(id)?.transfer_group_id;
      if (group) groups.add(group);
    }
    const affected = [...groups].flatMap(group => deleteTransfer(db, group).ids);
    const remove = db.prepare('UPDATE transactions SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL');
    const now = new Date().toISOString();
    for (const id of ids) {
      if (remove.run(now, id).changes) affected.push(id);
    }
    return { ids: affected };
  });
}

// ---- Transfers (two linked legs + optional fee) ----------------------------

export interface TransferInput {
  from_account_id: number;
  to_account_id: number;
  amount: number; // positive magnitude
  date: string;
  description?: string | null;
  fee?: number | null;
  is_cash_advance?: boolean;
  fx_amount?: number | null;
  fx_currency?: string | null;
  counterparty?: string | null;
  notes?: string | null;
}

export interface TransferResult {
  transfer_group_id: string;
  legs: Transaction[];
  fee: Transaction | null;
}

function transferBook(db: Db, from: number, to: number): string {
  if (from === to) throw new HttpError(400, 'Source and destination must differ');
  // Both legs post the same magnitude. Foreign receipt amounts are metadata only.
  const pair = db.prepare(`SELECT book, currency FROM accounts WHERE id IN (?, ?)
    GROUP BY book, currency HAVING COUNT(*) = 2`).get(from, to);
  if (!pair) throw new HttpError(400, 'Choose two accounts in the same book and currency.');
  return pair.book;
}

function activeGroup(db: Db, group: string): Transaction[] {
  return db.prepare(`SELECT * FROM transactions WHERE transfer_group_id = ?
    AND deleted_at IS NULL ORDER BY amount`).all(group) as Transaction[];
}

// Imported groups may be incomplete or contain several movements. The two-leg
// editor must never collapse such a group into an invented pair.
function editableTransfer(db: Db, group: string) {
  const rows = activeGroup(db, group);
  if (!rows.length) throw new HttpError(404, 'Transfer not found');
  const [source, destination] = rows.filter(r => r.type === 'transfer');
  const fee = rows.find(r => r.type === 'expense');
  if (!destination || source.amount >= 0 || source.amount !== -destination.amount ||
      rows.length !== (fee ? 3 : 2) ||
      (fee && (fee.amount >= 0 || fee.account_id !== source.account_id))) {
    throw new HttpError(409, 'Only a balanced transfer pair with an optional source fee can be edited.');
  }
  const book = transferBook(db, source.account_id, destination.account_id);
  return { source, destination, fee, book };
}

// The editor displays the source's fields. An unchanged field must not overwrite
// a matched destination's own posting date, reference, or other imported details.
function edited<T>(value: T | undefined, displayed: T | undefined, original: T): T {
  return value === undefined || value === displayed ? original : value;
}

function writeTransfer(db: Db, group: string, t: TransferInput, current?: ReturnType<typeof editableTransfer>) {
  const amount = round2(Math.abs(t.amount));
  if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, 'Transfer amount must be positive');
  const book = transferBook(db, t.from_account_id, t.to_account_id);
  if (current && current.book !== book) throw new HttpError(400, 'Cannot move a transfer between books.');
  const source = current?.source;
  const desc = t.description === undefined ? source?.description ?? 'Transfer' : t.description ?? 'Transfer';
  const cashAdvance = t.is_cash_advance === undefined ? undefined : Number(t.is_cash_advance);
  const writeLeg = (account: number, signed: number, leg?: Transaction) => {
    const values = [
      edited(t.date, source?.date, leg?.date ?? t.date),
      account,
      leg ? edited(t.description, source?.description, leg.description) : desc,
      signed,
      edited(t.fx_amount, source?.fx_amount, leg?.fx_amount ?? null),
      edited(t.fx_currency, source?.fx_currency, leg?.fx_currency ?? null),
      edited(cashAdvance, source?.is_cash_advance, leg?.is_cash_advance ?? 0),
      edited(t.counterparty, source?.counterparty, leg?.counterparty ?? null),
      edited(t.notes, source?.notes, leg?.notes ?? null),
    ];
    if (leg) {
      // Keep IDs and all evidence attached to them (trips, statements, holds and exclusions).
      db.prepare(`UPDATE transactions SET date=?, account_id=?, description=?, amount=?, fx_amount=?,
        fx_currency=?, is_cash_advance=?, counterparty=?, notes=? WHERE id=?`).run(...values, leg.id);
    } else {
      db.prepare(`INSERT INTO transactions (date, account_id, description, amount, fx_amount, fx_currency,
        is_cash_advance, counterparty, notes, type, transfer_group_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'transfer', ?)`).run(...values, group);
    }
  };
  writeLeg(t.from_account_id, -amount, current?.source);
  writeLeg(t.to_account_id, amount, current?.destination);

  // The editor sends null for explicit removal. Omitting the field keeps the fee.
  const previous = current?.fee;
  const fee = previous && t.fee === undefined ? -previous.amount : round2(t.fee ?? 0);
  if (!Number.isFinite(fee) || fee < 0) throw new HttpError(400, 'Invalid transfer fee.');
  const ca = edited(cashAdvance, source?.is_cash_advance, previous?.is_cash_advance ?? source?.is_cash_advance ?? 0);
  if (previous && !fee) {
    db.prepare('UPDATE transactions SET deleted_at = ? WHERE id = ?').run(new Date().toISOString(), previous.id);
  } else if (previous) {
    const description = previous.description === `Fee: ${current.source.description}` && t.description !== undefined
      ? `Fee: ${desc}` : previous.description;
    db.prepare(`UPDATE transactions SET date=?, account_id=?, amount=?, description=?, is_cash_advance=?
      WHERE id=?`).run(edited(t.date, source?.date, previous.date), t.from_account_id, -fee, description, ca, previous.id);
  } else if (fee) {
    db.prepare(`INSERT INTO transactions
      (date, account_id, type, category, description, amount, transfer_group_id, is_cash_advance)
      VALUES (?, ?, 'expense', 'Bank/Card Fees', ?, ?, ?, ?)`)
      .run(t.date, t.from_account_id, `Fee: ${desc}`, -fee, group, ca);
  }
}

export function createTransfer(db: Db, t: TransferInput): TransferResult {
  const group = crypto.randomUUID();
  db.transaction(() => writeTransfer(db, group, t));
  return getTransferByGroup(db, group);
}

export function getTransferByGroup(db: Db, group: string): TransferResult {
  const rows = activeGroup(db, group);
  const legs = rows.filter((r) => r.type === 'transfer');
  const fee = rows.find((r) => r.type === 'expense') ?? null;
  return { transfer_group_id: group, legs, fee };
}

export function updateTransfer(db: Db, group: string, t: TransferInput): TransferResult {
  db.transaction(() => writeTransfer(db, group, t, editableTransfer(db, group)));
  return getTransferByGroup(db, group);
}

export function deleteTransfer(db: Db, group: string): { ids: number[] } {
  const rows = db.prepare('SELECT id, deleted_at FROM transactions WHERE transfer_group_id = ?')
    .all(group) as { id: number; deleted_at: string | null }[];
  const ids = rows.filter(r => r.deleted_at === null).map(r => r.id);
  // A bulk action may already have removed the fee in this same millisecond.
  const now = new Date();
  while (rows.some(r => r.deleted_at === now.toISOString())) now.setTime(now.getTime() + 1);
  db.prepare('UPDATE transactions SET deleted_at = ? WHERE transfer_group_id = ? AND deleted_at IS NULL')
    .run(now.toISOString(), group);
  return { ids };
}

// ---- Transfer-leg matcher (pair up imported single-leg transfers) -----------

export interface TransferMatchCandidate {
  out: Transaction; // the money-out leg (amount < 0)
  in: Transaction; // the money-in leg (amount > 0)
  daysApart: number;
  /** Same magnitude AND within ±1 day — safe to auto-link in bulk. */
  exact: boolean;
}

/** True when a leg is "unpaired": no group id, or it is the only transfer leg
 *  in its group (CSV imports create lone legs; real pairs have 2). */
function isUnpaired(leg: Transaction, groupLegCount: Map<string, number>): boolean {
  return !leg.transfer_group_id || (groupLegCount.get(leg.transfer_group_id) ?? 0) <= 1;
}

/**
 * Candidate pairs of transfer legs that look like the two sides of one move:
 * different accounts, amounts opposite within €0.01, dates within 3 days, and
 * BOTH legs unpaired (pairs where either row already sits in a 2+-member group
 * — e.g. app-created transfers or the PayPal model — are excluded). Each leg
 * appears in at most one candidate (greedy, closest-dates-first), so "link all"
 * can never double-assign a leg.
 */
export function getTransferMatchCandidates(db: Db): TransferMatchCandidate[] {
  const legs = getTransactions(db, { type: 'transfer' });
  const groupLegCount = new Map<string, number>();
  for (const l of legs) {
    if (l.transfer_group_id) {
      groupLegCount.set(l.transfer_group_id, (groupLegCount.get(l.transfer_group_id) ?? 0) + 1);
    }
  }
  const unpaired = legs.filter((l) => isUnpaired(l, groupLegCount));
  const outs = unpaired.filter((l) => l.amount < 0);
  const ins = unpaired.filter((l) => l.amount > 0);
  const pairs: TransferMatchCandidate[] = [];
  for (const o of outs) {
    for (const i of ins) {
      if (o.account_id === i.account_id) continue;
      if (Math.abs(o.amount + i.amount) > 0.01) continue;
      const daysApart = Math.abs(Math.round((Date.parse(i.date) - Date.parse(o.date)) / 86_400_000));
      if (daysApart > 3) continue;
      pairs.push({ out: o, in: i, daysApart, exact: daysApart <= 1 });
    }
  }
  // Greedy one-pair-per-leg: prefer the closest dates, then the newest rows.
  pairs.sort((a, b) => a.daysApart - b.daysApart || (a.out.date < b.out.date ? 1 : -1));
  const used = new Set<number>();
  const result: TransferMatchCandidate[] = [];
  for (const p of pairs) {
    if (used.has(p.out.id) || used.has(p.in.id)) continue;
    used.add(p.out.id);
    used.add(p.in.id);
    result.push(p);
  }
  result.sort((a, b) => (a.out.date < b.out.date ? 1 : a.out.date > b.out.date ? -1 : b.out.id - a.out.id));
  return result;
}

/**
 * Link two unpaired transfer legs into one transfer group (fresh uuid, same
 * format as app-created groups). Guards: both must be non-deleted transfer
 * legs on different accounts, amounts opposite within €0.01, and neither may
 * already belong to a 2+-leg group.
 */
export function linkTransferLegs(db: Db, idsIn: number[]): TransferResult {
  const ids = capIds(idsIn);
  if (ids.length !== 2) throw new HttpError(400, 'Pass exactly two transaction ids.');
  const legs = ids.map((id) => getTransaction(db, Number(id)));
  const [a, b] = legs;
  if (!a || !b) throw new HttpError(404, 'Transaction not found');
  for (const t of [a, b]) {
    if ((t as Transaction & { deleted_at?: string | null }).deleted_at) {
      throw new HttpError(400, 'Cannot link a deleted transaction.');
    }
    if (t.type !== 'transfer') throw new HttpError(400, 'Both rows must be transfer legs.');
  }
  if (a.id === b.id) throw new HttpError(400, 'Pass two different transactions.');
  transferBook(db, a.account_id, b.account_id);
  if (a.amount * b.amount >= 0 || Math.abs(a.amount + b.amount) > 0.01) {
    throw new HttpError(400, 'Amounts must be opposite (within €0.01).');
  }
  const countLegs = db.prepare(
    "SELECT COUNT(*) AS c FROM transactions WHERE transfer_group_id = ? AND type = 'transfer' AND deleted_at IS NULL",
  );
  for (const t of [a, b]) {
    if (t.transfer_group_id && (countLegs.get(t.transfer_group_id) as { c: number }).c > 1) {
      throw new HttpError(400, 'A leg is already paired in another transfer group.');
    }
  }
  const group = crypto.randomUUID();
  db.transaction(() => {
    const upd = db.prepare('UPDATE transactions SET transfer_group_id = ? WHERE id = ?');
    upd.run(group, a.id);
    upd.run(group, b.id);
  });
  return getTransferByGroup(db, group);
}

/**
 * Reclassify a transfer to an "India Remittance" expense, atomically: the two
 * transfer legs are replaced by a single expense on the source account for the
 * same (negative) amount. Any fee expense booked with the group is preserved.
 * Rule 8: a send that was actually family support/consumption becomes spending.
 */
export function reclassifyTransferToExpense(db: Db, group: string): Transaction {
  return db.transaction(() => {
    const { source, destination } = editableTransfer(db, group);
    const linked = db.prepare(`SELECT 1 FROM card_statement_entries WHERE transaction_id = ?
      UNION ALL SELECT 1 FROM card_authorizations WHERE posted_transaction_id = ?
      UNION ALL SELECT 1 FROM balance_check_exclusions WHERE transaction_id = ? LIMIT 1`)
      .get(destination.id, destination.id, destination.id);
    if (linked || destination.trip_id || destination.statement_cycle_start) {
      throw new HttpError(409, 'The destination leg has linked records and cannot be removed.');
    }
    db.prepare('DELETE FROM transactions WHERE id = ?').run(destination.id);
    db.prepare(`UPDATE transactions SET type='expense', category='India Remittance',
      description=COALESCE(description, 'India Remittance'), transfer_group_id=NULL WHERE id=?`).run(source.id);
    return getTransaction(db, source.id)!;
  });
}
