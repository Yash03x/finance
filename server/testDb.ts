import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach } from 'vitest';
import { openDatabase, type Db } from './db';
import { migrate } from './migrations';

/** Give each test an isolated, migrated ledger. Also clean up failed setup. */
export function useTestDatabase(setup: (db: Db, directory: string) => void) {
  beforeEach(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'finance-test-'));
    let db: Db | undefined;
    const cleanup = () => {
      try { db?.close(); } finally { rmSync(dir, { recursive: true, force: true }); }
    };
    try {
      ({ db } = await openDatabase(join(dir, 'test.sqlite')));
      migrate(db);
      setup(db, dir);
      return cleanup;
    } catch (error) {
      cleanup();
      throw error;
    }
  });
}
