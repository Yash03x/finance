// Data-access layer: credit-card statements and statement cycles.

import type { Db } from '../db';
import type { CardStatement, StatementDerived } from '../../shared/types';
import { statementDerived, accountBalances, addMonths, round2 } from '../../shared/calc';
import { HttpError, nn, getTransactions } from './core';
import { getAccounts, getAccountsWithBalances } from './accounts';

// ---- Card statements -------------------------------------------------------

const pad2 = (n: number) => String(n).padStart(2, '0');

/** `YYYY-MM` + day-of-month, clamped to the month's length. */
function dayInMonth(ym: string, day: number): string {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return `${ym}-${pad2(Math.min(day, last))}`;
}

/** Use the configured day on both sides of February, even for day 31. */
export function cardCycleDates(today: string, day: number) {
  const close = dayInMonth(today.slice(0, 7), day);
  const cycleEnd = close > today ? close : dayInMonth(addMonths(close, 1).slice(0, 7), day);
  return { cycleStart: dayInMonth(addMonths(cycleEnd, -1).slice(0, 7), day), cycleEnd };
}

export interface StatementWithLedger extends StatementDerived {
  /** Close date the cross-check replays to: the card's cycle_day within the
   *  statement month (month-end when no cycle_day is set). */
  statement_date: string;
  /** Replayed ledger balance at that date (negative = owed), rule-2 style. */
  ledger_balance_asof: number;
  /** ledger_balance_asof + statement_balance; 0 = books match the statement. */
  ledger_delta: number;
  source_rows: number | null;
  source_matched_rows: number | null;
  source_verified: boolean | null;
}

/** Keep rupee statements out of the default euro totals and payment forecasts. */
export function getStatementRecords(db: Db, book: 'EU' | 'IN' | 'all' = 'EU'): CardStatement[] {
  const sql = `SELECT s.* FROM card_statements s JOIN accounts a ON a.id=s.card_account_id
    ${book === 'all' ? '' : 'WHERE a.book = ?'} ORDER BY s.statement_month DESC, s.id DESC`;
  return db.prepare(sql).all(...(book === 'all' ? [] : [book])) as CardStatement[];
}

export function getStatements(db: Db, book: 'EU' | 'IN' | 'all' = 'EU'): StatementWithLedger[] {
  const rows = getStatementRecords(db, book);
  const accounts = getAccounts(db, book);
  const cycleDay = new Map(accounts.map((a) => [a.id, a.cycle_day ?? null]));
  const opening = new Map(accounts.map((a) => [a.id, a.opening_balance]));
  const sumStmt = db.prepare(`
    SELECT IFNULL(SUM(t.amount), 0) AS s FROM transactions t
    LEFT JOIN card_statement_entries e ON e.transaction_id = t.id
    LEFT JOIN card_statement_sources src ON src.statement_id = e.statement_id
    WHERE t.account_id = ? AND t.deleted_at IS NULL
      AND COALESCE(e.posted_date, src.closing_date, t.date) <= ?
      AND (e.statement_id IS NOT NULL OR t.statement_cycle_start IS NULL OR t.statement_cycle_start < ?)
  `);
  const sourceStmt = db.prepare('SELECT * FROM card_statement_sources WHERE statement_id = ?');
  const entriesStmt = db.prepare(`
    SELECT COUNT(*) AS rows, IFNULL(SUM(e.amount), 0) AS amount,
      IFNULL(SUM(CASE WHEN t.deleted_at IS NULL AND t.account_id = ?
        AND ROUND(t.amount * 100) = ROUND(e.amount * 100)
        AND (t.date = e.transaction_date OR t.date = e.posted_date)
        THEN 1 ELSE 0 END), 0) AS matched
    FROM card_statement_entries e LEFT JOIN transactions t ON t.id = e.transaction_id
    WHERE e.statement_id = ?
  `);
  return rows.map((raw) => {
    const s = statementDerived(raw);
    const day = cycleDay.get(s.card_account_id);
    const source = sourceStmt.get(s.id) as {
      closing_date: string; opening_balance: number; closing_balance: number; expected_rows: number;
    } | undefined;
    const statement_date = source?.closing_date ?? dayInMonth(s.statement_month, day ?? 31);
    const { s: sum } = sumStmt.get(s.card_account_id, statement_date, statement_date) as { s: number };
    const ledger = round2((opening.get(s.card_account_id) ?? 0) + sum);
    const evidence = source ? entriesStmt.get(s.card_account_id, s.id) as {
      rows: number; amount: number; matched: number;
    } : null;
    return {
      ...s,
      statement_date,
      ledger_balance_asof: ledger,
      // Ledger owed is negative, statement owed is positive: 0 delta = match.
      ledger_delta: round2(ledger + s.statement_balance),
      source_rows: source?.expected_rows ?? null,
      source_matched_rows: evidence?.matched ?? null,
      source_verified: source && evidence ?
        evidence.rows === source.expected_rows && evidence.matched === source.expected_rows &&
        round2(source.opening_balance + evidence.amount - source.closing_balance) === 0 &&
        round2(source.closing_balance + s.statement_balance) === 0 &&
        statement_date.slice(0, 7) === s.statement_month : null,
    };
  });
}

// ---- Current statement cycle per card ---------------------------------------

export interface CardCycle {
  account_id: number;
  name: string;
  cycle_day: number;
  cycleStart: string; // the previous close date (cycle runs cycleStart → cycleEnd)
  cycleEnd: string; // the next close/sweep date
  daysUntilClose: number;
  spendThisCycle: number; // expenses charged since cycleStart (positive magnitude)
  paymentsThisCycle: number; // transfer inflows (repayments) since cycleStart
  projectedStatement: number; // kept simple: what's owed on the ledger right now
  balance: number; // current ledger balance (negative = owed)
  pending: number; // pending debit magnitude, outside the ledger
  totalIncludingPending: number;
  pendingAsOf: string | null;
}

/**
 * Where each credit card stands in its statement cycle. `today` is threaded in
 * (YYYY-MM-DD) to keep this deterministic. Mirrors getUpcoming's convention:
 * on the close day itself the sweep is treated as done, so the next close is a
 * month out.
 */
export function getCardCycles(db: Db, today: string): CardCycle[] {
  const accounts = getAccountsWithBalances(db);
  const txns = getTransactions(db);
  const bal = accountBalances(accounts, txns);
  const out: CardCycle[] = [];
  for (const a of accounts) {
    if (a.type !== 'credit_card' || !a.cycle_day) continue;
    const day = a.cycle_day;
    const { cycleStart, cycleEnd } = cardCycleDates(today, day);
    let spend = 0;
    let payments = 0;
    for (const t of txns) {
      if (t.account_id !== a.id || (t.date <= cycleStart && (t.statement_cycle_start ?? '') < cycleStart)) continue;
      if (t.type === 'expense' && t.amount < 0) spend += -t.amount;
      else if (t.type === 'transfer' && t.amount > 0) payments += t.amount;
    }
    const balance = bal.get(a.id) ?? 0;
    out.push({
      account_id: a.id,
      name: a.name,
      cycle_day: day,
      cycleStart,
      cycleEnd,
      daysUntilClose: Math.max(0, Math.round((Date.parse(cycleEnd) - Date.parse(today)) / 86_400_000)),
      spendThisCycle: round2(spend),
      paymentsThisCycle: round2(payments),
      projectedStatement: round2(Math.max(0, -balance)),
      balance,
      pending: round2(-(a.pending_balance ?? 0)),
      totalIncludingPending: round2(Math.max(0, -(a.balance_including_pending ?? balance))),
      pendingAsOf: a.pending_as_of ?? null,
    });
  }
  out.sort((x, y) => x.daysUntilClose - y.daysUntilClose);
  return out;
}
export function createStatement(db: Db, s: Partial<CardStatement>): CardStatement {
  if (s.card_account_id == null) throw new HttpError(400, 'card_account_id is required');
  if (!s.statement_month) throw new HttpError(400, 'statement_month is required');
  const info = db
    .prepare(
      `INSERT INTO card_statements
        (card_account_id, statement_month, statement_balance, due_date, amount_paid, interest_charged, fees, notes, is_seed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    )
    .run(
      s.card_account_id,
      s.statement_month,
      s.statement_balance ?? 0,
      nn(s.due_date ?? undefined),
      s.amount_paid ?? 0,
      s.interest_charged ?? 0,
      s.fees ?? 0,
      nn(s.notes ?? undefined),
    );
  return db.prepare('SELECT * FROM card_statements WHERE id = ?').get(info.lastInsertRowid) as CardStatement;
}
export function updateStatement(db: Db, id: number, s: Partial<CardStatement>): CardStatement {
  const cur = db.prepare('SELECT * FROM card_statements WHERE id = ?').get(id) as CardStatement;
  if (!cur) throw new HttpError(404, 'Statement not found');
  db.prepare(
    `UPDATE card_statements SET card_account_id=?, statement_month=?, statement_balance=?, due_date=?,
      amount_paid=?, interest_charged=?, fees=?, notes=? WHERE id=?`,
  ).run(
    s.card_account_id ?? cur.card_account_id,
    s.statement_month ?? cur.statement_month,
    s.statement_balance ?? cur.statement_balance,
    s.due_date === undefined ? cur.due_date : nn(s.due_date ?? undefined),
    s.amount_paid ?? cur.amount_paid,
    s.interest_charged ?? cur.interest_charged,
    s.fees ?? cur.fees,
    s.notes === undefined ? cur.notes : nn(s.notes ?? undefined),
    id,
  );
  return db.prepare('SELECT * FROM card_statements WHERE id = ?').get(id) as CardStatement;
}
export function deleteStatement(db: Db, id: number): void {
  db.prepare('DELETE FROM card_statements WHERE id = ?').run(id);
}
