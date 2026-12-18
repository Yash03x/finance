import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, type Db } from './db';
import { migrate } from './migrations';

let db: Db;
let dir: string;
beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'finance-savings-migration-'));
  ({ db } = await openDatabase(path.join(dir, 'test.sqlite')));
  // The existing v14 parent shape, including both cascading and plain FK children.
  db.exec(`
    CREATE TABLE accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('current','credit_card','wallet','external')),
      currency TEXT NOT NULL DEFAULT 'EUR', opening_balance REAL NOT NULL DEFAULT 0,
      liquid INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0,
      notes TEXT, credit_limit REAL, cycle_day INTEGER, book TEXT NOT NULL DEFAULT 'EU',
      is_liability INTEGER NOT NULL DEFAULT 0 CHECK (is_liability IN (0,1) AND (is_liability=0 OR type='wallet'))
    );
    CREATE TABLE trips (id INTEGER PRIMARY KEY);
    CREATE TABLE transactions (id INTEGER PRIMARY KEY, account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
      amount REAL, type TEXT DEFAULT 'expense', deleted_at TEXT, trip_id INTEGER REFERENCES trips(id) ON DELETE SET NULL);
    CREATE TABLE card_authorizations (id INTEGER PRIMARY KEY, account_id INTEGER REFERENCES accounts(id),
      status TEXT, posted_transaction_id INTEGER REFERENCES transactions(id));
    CREATE TABLE balance_checks (id INTEGER PRIMARY KEY, account_id INTEGER REFERENCES accounts(id), stated_balance REAL);
    CREATE INDEX test_account_name ON accounts(name);
    INSERT INTO accounts (id,name,type,currency,opening_balance,book,notes) VALUES (8,'Savings bank','current','INR',220,'IN','Preserve provenance');
    INSERT INTO accounts (id,name,type,is_liability,credit_limit,cycle_day) VALUES (9,'Loan','wallet',1,NULL,NULL),(10,'Card','credit_card',0,5000,25);
    INSERT INTO accounts (id,name,type) VALUES (99,'Deleted account','current');
    DELETE FROM accounts WHERE id=99;
    INSERT INTO transactions (id,account_id,amount) VALUES (1,8,1000),(2,9,-500),(3,10,-50);
    INSERT INTO balance_checks VALUES (1,8,1220);
    PRAGMA user_version=14;
  `);
});
afterEach(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

describe('savings account migration', () => {
  it('preserves account data, child rows, ID sequence and constraints while enabling savings', () => {
    const accounts = db.prepare('SELECT * FROM accounts ORDER BY id').all();
    const transactions = db.prepare('SELECT * FROM transactions ORDER BY id').all().map(row => ({ ...row, trip_amount: null }));
    const checkpoints = db.prepare('SELECT * FROM balance_checks ORDER BY id').all();
    migrate(db);
    expect(db.prepare('SELECT * FROM accounts ORDER BY id').all()).toEqual(accounts.map(a => ({ ...a, data_through: null, coverage_note: null })));
    expect(db.prepare('SELECT * FROM transactions ORDER BY id').all()).toEqual(transactions);
    expect(db.prepare('SELECT * FROM balance_checks ORDER BY id').all()).toEqual(checkpoints);
    expect(db.prepare('PRAGMA foreign_keys').get().foreign_keys).toBe(1);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name='test_account_name'").get()).toBeTruthy();
    db.prepare("UPDATE accounts SET type='savings' WHERE id=8").run();
    const next = db.prepare("INSERT INTO accounts (name,type) VALUES ('New savings','savings')").run();
    expect(next.lastInsertRowid).toBe(100);
    expect(() => db.prepare("UPDATE accounts SET type='invalid' WHERE id=8").run()).toThrow();
    expect(() => db.prepare("UPDATE accounts SET is_liability=1 WHERE id=8").run()).toThrow();
    expect(() => db.prepare('INSERT INTO transactions (id,account_id,amount) VALUES (4,999,1)').run()).toThrow();
    migrate(db);
    expect(db.prepare('SELECT type FROM accounts WHERE id=8').get().type).toBe('savings');
    expect(db.prepare('SELECT * FROM transactions ORDER BY id').all()).toEqual(transactions);
    expect(db.prepare('PRAGMA user_version').get().user_version).toBe(20);
  });

  it('rolls back an invalid rebuild and restores foreign-key enforcement', () => {
    db.exec('PRAGMA foreign_keys=OFF');
    db.prepare('INSERT INTO transactions (id,account_id,amount) VALUES (4,999,1)').run();
    db.exec('PRAGMA foreign_keys=ON');
    expect(() => migrate(db)).toThrow('foreign-key references');
    expect(db.prepare('PRAGMA user_version').get().user_version).toBe(14);
    expect(db.prepare('PRAGMA foreign_keys').get().foreign_keys).toBe(1);
    expect(db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n).toBe(4);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name='accounts_v15'").get()).toBeUndefined();
  });
});
