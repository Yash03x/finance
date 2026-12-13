import { basename, join } from 'node:path';
import { existsSync, symlinkSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { openDatabase, type Db } from './db';
import { useTestDatabase } from './testDb';
import { snapshots } from './snapshots';

let db: Db, dir: string;
useTestDatabase((database, directory) => { db = database; dir = directory; });

it('keeps the newest 20 by timestamp regardless of label and leaves unrelated files alone', async () => {
  const { snapshot, listBackups } = snapshots(db, dir);
  const old = 'finances-z-2010-01-01T00-00-00-000Z.db';
  writeFileSync(join(dir, old), '');
  writeFileSync(join(dir, 'archive.db'), '');
  symlinkSync(join(dir, 'archive.db'), join(dir, 'link.db'));
  for (let i = 1; i < 20; i++) {
    writeFileSync(join(dir, `finances-zzz-2012-01-${String(i).padStart(2, '0')}T00-00-00-000Z.db`), '');
  }
  const created = snapshot('../a');
  const files = listBackups().map(b => b.file);
  expect(files).toHaveLength(21);
  expect(files).toContain(basename(created));
  expect(files).toContain('archive.db');
  expect(files).not.toContain('link.db');
  expect(existsSync(join(dir, old))).toBe(false);
  const { db: copy } = await openDatabase(created, { readonly: true });
  try {
    expect(copy.prepare('PRAGMA integrity_check').get().integrity_check).toBe('ok');
    expect(() => copy.exec('DELETE FROM accounts')).toThrow();
  } finally { copy.close(); }
});
