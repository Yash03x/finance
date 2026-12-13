import { expect, it } from 'vitest';
import { useTestDatabase } from '../testDb';
import type { Db } from '../db';
import { exportAll, importAll, importTransactions, snapshotToBackup } from './data';

let db: Db;
useTestDatabase(database => {
  db = database;
  db.exec("INSERT INTO accounts (name, type) VALUES ('Test', 'current')");
  db.exec("INSERT INTO fx_rates (month, eur_inr) VALUES ('2030-01', 91.25)");
});

it('round trips every application table through both backup formats', () => {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all().map(row => row.name).sort();
  const backup = exportAll(db, 'test');
  expect(Object.keys(backup.tables).sort()).toEqual(tables);
  expect(snapshotToBackup(db).tables).toEqual(backup.tables);
  db.exec('DELETE FROM fx_rates');
  importAll(db, backup);
  expect(db.prepare('SELECT eur_inr FROM fx_rates').get().eur_inr).toBe(91.25);
  delete backup.tables.fx_rates;
  importAll(db, backup);
  expect(db.prepare('SELECT eur_inr FROM fx_rates').get().eur_inr).toBe(91.25);
});

it.each([null, {}, [], { 'bad key': 1 }, { id: 1, 'bad key': 1 }])('rejects invalid rows before replacing data (%j)', row => {
  const original = exportAll(db, 'test');
  expect(() => importAll(db, { tables: { accounts: [row] } })).toThrow(/invalid backup/i);
  expect(exportAll(db, 'test')).toEqual(original);
});

it('rejects a partial import that would cascade into omitted tables', () => {
  db.exec("INSERT INTO transactions (date,account_id,type,amount) VALUES ('2030-01-01',1,'income',20)");
  expect(() => importAll(db, { tables: { accounts: [] } })).toThrow(/transactions/i);
  expect(db.prepare('SELECT amount FROM transactions').get().amount).toBe(20);
});

it('previews valid imports without writing and excludes trashed matches', () => {
  const row = { date: '2030-01-02', amount: -10, description: 'Example' };
  const run = (dryRun: boolean) => importTransactions(db, 1, 'expense', [row, row, { ...row, amount: Infinity }], { dryRun });
  expect(run(true).verdicts.map(v => v.status)).toEqual(['new', 'duplicate', 'invalid']);
  expect(db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n).toBe(0);
  expect(run(false).imported).toBe(1);
  db.exec("UPDATE transactions SET deleted_at='2030-02-01'");
  expect(run(true).imported).toBe(1);
});
