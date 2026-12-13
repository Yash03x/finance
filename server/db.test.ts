import { expect, it } from 'vitest';
import { join } from 'node:path';
import { existsSync, statSync } from 'node:fs';
import { openDatabase, openSqlJs, type Db } from './db';
import { useTestDatabase } from './testDb';

let db: Db, dir: string;
useTestDatabase((database, directory) => { db = database; dir = directory; });

it('keeps new commits in snapshots even when another connection holds an old read', async () => {
  if (db.driver !== 'better-sqlite3') return;
  const { db: reader } = await openDatabase(join(dir, 'test.sqlite'));
  const dest = join(dir, 'copy.db');
  try {
    db.exec('PRAGMA busy_timeout = 1');
    reader.exec('BEGIN; SELECT * FROM accounts');
    db.exec("INSERT INTO accounts (name,type) VALUES ('New', 'wallet')");
    db.backup(dest);
    const { db: copy } = await openDatabase(dest);
    try {
      expect(copy.prepare('SELECT name FROM accounts').get()?.name).toBe('New');
    } finally { copy.close(); }
    expect(statSync(dest).mode & 0o077).toBe(0);
    expect(() => db.backup(dest)).toThrow();
  } finally { reader.close(); }
  expect(existsSync(dest)).toBe(true);
});

it('preserves sql.js foreign keys after persistence, snapshot and rollback', async () => {
  const file = join(dir, 'fallback.db');
  const fallback = await openSqlJs(file);
  try {
    fallback.exec('CREATE TABLE parent (id INTEGER PRIMARY KEY); CREATE TABLE child (parent_id INTEGER REFERENCES parent(id))');
    fallback.backup(join(dir, 'fallback-copy.db'));
    expect(() => fallback.transaction(() => fallback.exec('INSERT INTO child VALUES (7)'))).toThrow(/foreign key/i);
    fallback.exec('INSERT INTO parent VALUES (7)');
    fallback.exec('INSERT INTO child VALUES (7)');
    expect(fallback.prepare('PRAGMA foreign_keys').get().foreign_keys).toBe(1);
  } finally { fallback.close(); }
  const stamp = statSync(file).mtimeMs;
  const snapshot = await openSqlJs(file, true);
  try {
    expect(snapshot.prepare('SELECT parent_id FROM child').get().parent_id).toBe(7);
    expect(() => snapshot.exec('DELETE FROM child')).toThrow();
  } finally { snapshot.close(); }
  expect(statSync(file).mtimeMs).toBe(stamp);
});
