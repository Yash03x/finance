// Data-access layer: CSV import, import-mapping persistence, and backup /
// restore / wipe / CSV export.

import type { Db } from '../db';
import { round2 } from '../../shared/calc';
import { HttpError, nn } from './core';

// ---- CSV import (dedupe on date+amount+description) -------------------------

export interface ImportRow {
  date: string;
  amount: number;
  description?: string | null;
  category?: string | null;
  counterparty?: string | null;
  fx_amount?: number | null;
  fx_currency?: string | null;
}

export interface ImportVerdict {
  index: number; // position within the submitted rows array
  status: 'new' | 'duplicate' | 'invalid';
  duplicate_of?: number;
  /** The existing transaction a duplicate collides with (for preview UIs). */
  existing?: { id: number; date: string; description: string | null; amount: number };
  reason?: string;
}

export interface ImportOptions {
  /** When true, run the whole import inside a transaction that is ALWAYS rolled
   *  back — verdicts are computed exactly as a real run would, nothing persists. */
  dryRun?: boolean;
  /** Row indices (into `rows`) to import even when flagged as duplicates. */
  overrides?: number[];
}

export function importTransactions(
  db: Db,
  account_id: number,
  defaultType: 'income' | 'expense',
  rows: ImportRow[],
  opts: ImportOptions = {},
): { imported: number; skipped: number; verdicts: ImportVerdict[] } {
  const overrides = new Set(opts.overrides ?? []);
  const verdicts: ImportVerdict[] = [];
  let imported = 0;
  let skipped = 0;
  const existsStmt = db.prepare(
    `SELECT id, date, description, amount FROM transactions
     WHERE deleted_at IS NULL AND account_id = ? AND date = ? AND ABS(amount - ?) < 0.005 AND IFNULL(description,'') = IFNULL(?, '')
     ORDER BY id LIMIT 1`,
  );
  const ins = db.prepare(
    `INSERT INTO transactions
      (date, account_id, type, category, description, amount, fx_amount, fx_currency,
       transfer_group_id, is_cash_advance, counterparty, notes, is_seed)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, NULL, 0)`,
  );
  // Inserting as we go lets the dup check also catch duplicates WITHIN the file;
  // a dry run gets identical verdicts because it runs the same writes, rolled back.
  const runAll = () => {
    rows.forEach((r, index) => {
      if (!r.date || !Number.isFinite(r.amount)) {
        skipped++;
        verdicts.push({ index, status: 'invalid', reason: !r.date ? 'Missing date' : 'Missing or invalid amount' });
        return;
      }
      const amount = round2(r.amount);
      const dup = existsStmt.get(account_id, r.date, amount, nn(r.description ?? undefined)) as
        | { id: number; date: string; description: string | null; amount: number }
        | undefined;
      if (dup && !overrides.has(index)) {
        skipped++;
        verdicts.push({ index, status: 'duplicate', duplicate_of: dup.id, existing: dup });
        return;
      }
      // Sign decides the type: positive => income, negative => expense; ties use default.
      const type = amount > 0 ? 'income' : amount < 0 ? 'expense' : defaultType;
      ins.run(
        r.date,
        account_id,
        type,
        nn(r.category ?? undefined),
        nn(r.description ?? undefined),
        amount,
        nn(r.fx_amount ?? undefined),
        nn(r.fx_currency ?? undefined),
        nn(r.counterparty ?? undefined),
      );
      imported++;
      verdicts.push(dup ? { index, status: 'new', duplicate_of: dup.id, existing: dup } : { index, status: 'new' });
    });
  };
  if (opts.dryRun) {
    // Force a rollback with a sentinel so both drivers undo every insert.
    const rollback = new Error('dry-run rollback');
    try {
      db.transaction(() => {
        runAll();
        throw rollback;
      });
    } catch (e) {
      if (e !== rollback) throw e;
    }
  } else {
    db.transaction(runAll);
  }
  return { imported, skipped, verdicts };
}

export function getImportMapping(db: Db, account_id: number, source_key: string) {
  const row = db
    .prepare('SELECT mapping_json FROM import_mappings WHERE account_id = ? AND source_key = ?')
    .get(account_id, source_key) as { mapping_json: string } | undefined;
  return row ? JSON.parse(row.mapping_json) : null;
}
export function getImportMappings(db: Db) {
  const rows = db.prepare('SELECT * FROM import_mappings ORDER BY updated_at DESC').all() as any[];
  return rows.map((r) => ({ ...r, mapping: JSON.parse(r.mapping_json) }));
}
export function saveImportMapping(db: Db, account_id: number, source_key: string, mapping: unknown, now: string) {
  db.prepare(
    `INSERT INTO import_mappings (account_id, source_key, mapping_json, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(account_id, source_key) DO UPDATE SET mapping_json = excluded.mapping_json, updated_at = excluded.updated_at`,
  ).run(account_id, source_key, JSON.stringify(mapping), now);
}

// ---- Backup / restore / wipe ----------------------------------------------

// Order matters for FK-safe insert: parents (accounts, trips) before transactions.
const ALL_TABLES = [
  'accounts',
  'trips',
  'transactions',
  'trip_splits',
  'categories',
  'fx_rates',
  'card_statements',
  'card_statement_sources',
  'card_statement_entries',
  'remittances',
  'goals',
  'holdings',
  'import_mappings',
  'recurring_ignores',
  'recurring_forced',
  // Last: references accounts (deleted first / inserted last by importAll).
  'balance_checks',
  'card_authorizations',
  'balance_check_exclusions',
] as const;

export function exportAll(db: Db, now: string) {
  const data: Record<string, any[]> = {};
  for (const t of ALL_TABLES) data[t] = db.prepare(`SELECT * FROM ${t}`).all() as any[];
  return { meta: { app: 'finance-local', version: 1, exported_at: now }, tables: data };
}

export function importAll(db: Db, backup: any): void {
  // Validate before touching the DB, so a wrong/corrupt file can't wipe everything.
  if (!backup || typeof backup !== 'object' || typeof backup.tables !== 'object' || backup.tables === null) {
    throw new HttpError(400, 'Invalid backup: expected an object with a "tables" property (use a file exported from this app).');
  }
  if (backup.meta && backup.meta.app && backup.meta.app !== 'finance-local') {
    throw new HttpError(400, `This backup is from a different app ("${backup.meta.app}"), not finance-local.`);
  }
  const tables = backup.tables as Record<string, Record<string, unknown>[]>;
  const present = ALL_TABLES.filter(t => Object.hasOwn(tables, t));
  if (!present.length) throw new HttpError(400, 'Invalid backup. No recognized tables.');
  for (const t of present) {
    if (!Array.isArray(tables[t])) throw new HttpError(400, 'Invalid backup table ' + t);
    const columns = new Set(db.prepare(`PRAGMA table_info(${t})`).all().map(row => row.name));
    for (const row of tables[t]) {
      if (!row || typeof row !== 'object' || Array.isArray(row) || !Object.keys(row).length
        || Object.keys(row).some(key => !columns.has(key))) {
        throw new HttpError(400, 'Invalid backup row in ' + t);
      }
    }
  }
  // Old exports omit newer tables. Refuse to silently cascade a parent
  // deletion into data absent from the file (including ON DELETE SET NULL).
  for (const t of ALL_TABLES) {
    if (present.includes(t)) continue;
    for (const fk of db.prepare(`PRAGMA foreign_key_list(${t})`).all()) {
      if (present.includes(fk.table) && db.prepare(`SELECT 1 FROM ${t} WHERE "${fk.from}" IS NOT NULL LIMIT 1`).get()) {
        throw new HttpError(400, `Backup omits ${t}, which references ${fk.table}. Restore a complete backup.`);
      }
    }
  }
  db.transaction(() => {
    // Clear children before parents to respect FKs, then repopulate.
    for (const t of [...present].reverse()) db.prepare(`DELETE FROM ${t}`).run();
    for (const t of present) {
      for (const row of tables[t]) {
        const cols = Object.keys(row);
        const placeholders = cols.map(() => '?').join(', ');
        db.prepare(`INSERT INTO ${t} (${cols.join(', ')}) VALUES (${placeholders})`).run(
          ...cols.map((c) => row[c]),
        );
      }
    }
  });
}

/**
 * Read every known table from a snapshot .db handle into an importAll payload.
 * Tables the snapshot predates are treated as empty — that IS the snapshot's
 * state, and it keeps importAll's FK-ordered wipe consistent.
 */
export function snapshotToBackup(src: Db): { meta: { app: string }; tables: Record<string, any[]> } {
  const tables: Record<string, any[]> = {};
  const available = new Set(src.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name));
  for (const t of ALL_TABLES) {
    tables[t] = available.has(t) ? src.prepare(`SELECT * FROM ${t}`).all() : [];
  }
  if (!available.has('accounts') || !available.has('transactions')) {
    throw new HttpError(400, 'That file does not look like a finance snapshot (missing core tables).');
  }
  return { meta: { app: 'finance-local' }, tables };
}

export function wipeSeed(db: Db): { removed: Record<string, number> } {
  const removed: Record<string, number> = {};
  db.transaction(() => {
    for (const t of ['transactions', 'card_statements', 'remittances', 'goals']) {
      const info = db.prepare(`DELETE FROM ${t} WHERE is_seed = 1`).run();
      removed[t] = info.changes;
    }
  });
  return { removed };
}

// ---- CSV serialisation (per-table export) ----------------------------------

export function tableToCsv(db: Db, table: string): string {
  if (!ALL_TABLES.includes(table as any)) throw new HttpError(400, 'Unknown table');
  const rows = db.prepare(`SELECT * FROM ${table}`).all() as any[];
  if (rows.length === 0) return '';
  const cols = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    if (v === null || v === undefined) return '';
    let s = String(v);
    // Neutralise spreadsheet formula injection (=, +, -, @, tab/CR leading chars).
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = cols.join(',');
  const body = rows.map((r) => cols.map((c) => esc(r[c])).join(',')).join('\n');
  return `${header}\n${body}\n`;
}
