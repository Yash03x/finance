// Data-access layer: accounts.

import type { Db } from '../db';
import type { Account, AccountWithBalance, BalanceCheckDerived, CardAuthorization } from '../../shared/types';
import { accountBalances, round2 } from '../../shared/calc';
import { HttpError, nn, getTransactions } from './core';

// ---- Accounts --------------------------------------------------------------

/** Accounts in one book. Defaults to 'EU' so euro aggregates never see Indian accounts. */
export function getAccounts(db: Db, book: 'EU' | 'IN' | 'all' = 'EU'): Account[] {
  if (book === 'all') {
    return db.prepare('SELECT * FROM accounts ORDER BY book, sort_order, id').all() as Account[];
  }
  return db.prepare('SELECT * FROM accounts WHERE book = ? ORDER BY sort_order, id').all(book) as Account[];
}

export function getCardAuthorizations(db: Db, includePosted = false, includeOtherAccounts = false): CardAuthorization[] {
  return db.prepare(`SELECT p.* FROM card_authorizations p JOIN accounts a ON a.id=p.account_id
    WHERE (p.status='pending' OR (? = 1 AND p.status='posted')) AND a.book='EU' AND (a.type='credit_card' OR ? = 1)
    ORDER BY p.date DESC, p.id DESC`).all(includePosted ? 1 : 0, includeOtherAccounts ? 1 : 0) as CardAuthorization[];
}

export function getAccountsWithBalances(db: Db): AccountWithBalance[] {
  const accounts = getAccounts(db);
  const txns = getTransactions(db);
  const bal = accountBalances(accounts, txns);
  // Debit-card holds also reserve money in a current account. Keep them out of
  // posted balances while exposing them on that account; the Cards view remains
  // limited to credit-card authorizations via getCardAuthorizations.
  const pending = db.prepare(`SELECT p.* FROM card_authorizations p JOIN accounts a ON a.id=p.account_id
    WHERE p.status='pending' AND a.book='EU'
    ORDER BY p.date DESC, p.id DESC`).all() as CardAuthorization[];
  // Actual newest activity; confirmed coverage is stored separately on the account.
  const lastDate = new Map<number, string>();
  for (const t of txns) {
    const cur = lastDate.get(t.account_id);
    if (!cur || t.date > cur) lastDate.set(t.account_id, t.date);
  }
  return accounts.map((a) => ({
    ...a,
    balance: bal.get(a.id) ?? a.opening_balance,
    pending_balance: round2(pending.filter((p) => p.account_id === a.id).reduce((s, p) => s + p.amount, 0)),
    balance_including_pending: round2((bal.get(a.id) ?? a.opening_balance) + pending.filter((p) => p.account_id === a.id).reduce((s, p) => s + p.amount, 0)),
    pending_as_of: pending.filter((p) => p.account_id === a.id).map((p) => p.observed_on).sort().at(-1) ?? null,
    last_txn_date: lastDate.get(a.id) ?? null,
  }));
}

function cardCycleDay(type: Account['type'] | undefined, day: Account['cycle_day']) {
  if (type !== 'credit_card' || day == null) return null;
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    throw new HttpError(400, 'Enter a cycle day from 1 to 31.');
  }
  return day;
}

export function createAccount(db: Db, a: Partial<Account>): Account {
  const info = db
    .prepare(
      `INSERT INTO accounts (name, type, currency, opening_balance, liquid, sort_order, notes, credit_limit, cycle_day, is_liability)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      a.name ?? 'New account',
      a.type ?? 'current',
      a.currency ?? 'EUR',
      a.opening_balance ?? 0,
      a.liquid ? 1 : 0,
      a.sort_order ?? 99,
      nn(a.notes ?? undefined),
      nn(a.credit_limit ?? undefined),
      cardCycleDay(a.type, a.cycle_day),
      a.type === 'wallet' && a.is_liability ? 1 : 0,
    );
  return db.prepare('SELECT * FROM accounts WHERE id = ?').get(info.lastInsertRowid) as Account;
}

export function updateAccount(db: Db, id: number, a: Partial<Account>): Account {
  const cur = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as Account;
  if (!cur) throw new HttpError(404, 'Account not found');
  db.prepare(
    `UPDATE accounts SET name=?, type=?, currency=?, opening_balance=?, liquid=?, sort_order=?, notes=?, credit_limit=?, cycle_day=?, is_liability=? WHERE id=?`,
  ).run(
    a.name ?? cur.name,
    a.type ?? cur.type,
    a.currency ?? cur.currency,
    a.opening_balance ?? cur.opening_balance,
    a.liquid === undefined ? cur.liquid : a.liquid ? 1 : 0,
    a.sort_order ?? cur.sort_order,
    a.notes === undefined ? cur.notes : nn(a.notes ?? undefined),
    a.credit_limit === undefined ? cur.credit_limit : nn(a.credit_limit ?? undefined),
    cardCycleDay(a.type ?? cur.type, a.cycle_day === undefined ? cur.cycle_day : a.cycle_day),
    (a.type ?? cur.type) === 'wallet' ? (a.is_liability ?? cur.is_liability ?? 0) : 0,
    id,
  );
  return db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as Account;
}

export function deleteAccount(db: Db, id: number): void {
  db.transaction(() => {
    // balance_checks has a plain (non-cascading) FK to accounts.
    db.prepare('DELETE FROM balance_checks WHERE account_id = ?').run(id);
    // Deleting an account must not orphan the OTHER leg of a transfer that
    // touched it (the FK cascade would only remove this account's own leg).
    // Delete every transfer group that has a leg on this account in full first.
    const groups = db
      .prepare(
        `SELECT DISTINCT transfer_group_id FROM transactions
         WHERE account_id = ? AND transfer_group_id IS NOT NULL`,
      )
      .all(id) as { transfer_group_id: string }[];
    for (const g of groups) {
      db.prepare('DELETE FROM transactions WHERE transfer_group_id = ?').run(g.transfer_group_id);
    }
    // Remaining single-row transactions on this account go via the FK cascade.
    db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
  });
}

// ---- Reconciliation checkpoints ("the statement said €X on date Y") ---------

/**
 * Every checkpoint plus the replayed ledger balance as of its date. Mirrors
 * shared/calc accountBalances (rule 2: opening_balance + SUM of signed amounts),
 * capped at the checkpoint date and excluding soft-deleted rows.
 */
export function getBalanceChecks(db: Db): BalanceCheckDerived[] {
  const rows = db
    .prepare('SELECT * FROM balance_checks ORDER BY date DESC, id DESC')
    .all() as (BalanceCheckDerived & { ledger_balance?: number; drift?: number })[];
  // Checkpoints span both books; each must include its own opening balance.
  const openingById = new Map(getAccounts(db, 'all').map((a) => [a.id, a.opening_balance]));
  const sumStmt = db.prepare(
    `SELECT IFNULL(SUM(t.amount), 0) AS s FROM transactions t
     WHERE t.account_id = ? AND t.deleted_at IS NULL AND t.date <= ?
       AND (t.statement_cycle_start IS NULL OR t.statement_cycle_start < ?)
       AND NOT EXISTS (
         SELECT 1 FROM card_authorizations p
         WHERE p.posted_transaction_id = t.id AND p.account_id = t.account_id
           AND p.status = 'posted' AND p.observed_on >= ?
       )
       AND NOT EXISTS (
         SELECT 1 FROM balance_check_exclusions e
         WHERE e.balance_check_id = ? AND e.transaction_id = t.id
       )`,
  );
  return rows.map((r) => {
    const opening = openingById.get(r.account_id) ?? 0;
    // A settled charge can retain an older purchase date. Its last known pending
    // observation must still exclude it from earlier posted-balance checkpoints.
    // Keep observed_on as the pending observation, not the later settlement date.
    const { s } = sumStmt.get(r.account_id, r.date, r.date, r.date, r.id) as { s: number };
    const ledger = round2(opening + s);
    return { ...r, ledger_balance: ledger, drift: round2(ledger - r.stated_balance) };
  });
}

export function addBalanceCheck(
  db: Db,
  input: { account_id?: number; date?: string; stated_balance?: number; note?: string | null },
  now: string,
): BalanceCheckDerived {
  const account_id = Number(input?.account_id);
  const date = String(input?.date ?? '');
  const stated = Number(input?.stated_balance);
  if (!Number.isFinite(account_id)) throw new HttpError(400, 'account_id is required.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, 'date must be YYYY-MM-DD.');
  if (!Number.isFinite(stated)) throw new HttpError(400, 'stated_balance must be a number.');
  const acct = db.prepare('SELECT id FROM accounts WHERE id = ?').get(account_id);
  if (!acct) throw new HttpError(404, 'Account not found');
  const info = db
    .prepare('INSERT INTO balance_checks (account_id, date, stated_balance, note, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(account_id, date, round2(stated), nn(input?.note ?? undefined), now);
  const created = getBalanceChecks(db).find((c) => c.id === info.lastInsertRowid);
  if (!created) throw new HttpError(500, 'Checkpoint not saved.');
  return created;
}

export function deleteBalanceCheck(db: Db, id: number): void {
  db.prepare('DELETE FROM balance_checks WHERE id = ?').run(id);
}
