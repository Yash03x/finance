// ============================================================================
// Database driver abstraction.
//
// Primary driver: better-sqlite3 (synchronous native module, single file).
// Fallback driver: sql.js (pure-WASM SQLite) persisted to the SAME .db file,
// used automatically if the better-sqlite3 native build can't load on this
// machine. Either way the data lives in one portable ./data/finances.db file.
//
// Both drivers expose the identical tiny interface below, so the rest of the
// app never needs to know which one is active. We standardise on POSITIONAL
// (`?`) parameters passed as spread args, which both drivers support.
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';

export interface RunResult {
  changes: number;
  lastInsertRowid: number;
}

export interface Stmt {
  run(...params: unknown[]): RunResult;
  get(...params: unknown[]): any;
  all(...params: unknown[]): any[];
}

export interface Db {
  driver: 'better-sqlite3' | 'sql.js';
  exec(sql: string): void;
  prepare(sql: string): Stmt;
  transaction<T>(fn: () => T): T;
  /** Flush the in-memory DB to disk. No-op for better-sqlite3 (writes live). */
  persist(): void;
  /** Write a consistent snapshot of the whole database to destPath. */
  backup(destPath: string): void;
  close(): void;
}

function flattenParams(params: unknown[]): unknown[] {
  // Allow both `.run(a, b)` and `.run([a, b])`.
  if (params.length === 1 && Array.isArray(params[0])) return params[0] as unknown[];
  return params;
}

async function openBetterSqlite(dbPath: string, readonly: boolean): Promise<Db> {
  const mod = await import('better-sqlite3');
  const Database = mod.default;
  const database = new Database(dbPath, { readonly, fileMustExist: readonly });
  if (!readonly) database.pragma('journal_mode = WAL');
  database.pragma('foreign_keys = ON');
  // Private file perms: your financial data should not be world-readable.
  for (const p of readonly ? [] : [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
    try {
      if (fs.existsSync(p)) fs.chmodSync(p, 0o600);
    } catch {
      /* ignore (e.g. non-POSIX fs) */
    }
  }
  return {
    driver: 'better-sqlite3',
    exec: (sql) => database.exec(sql),
    prepare: (sql) => {
      const stmt = database.prepare(sql);
      return {
        run: (...params) => {
          const info = stmt.run(...flattenParams(params));
          return { changes: info.changes, lastInsertRowid: Number(info.lastInsertRowid) };
        },
        get: (...params) => stmt.get(...flattenParams(params)),
        all: (...params) => stmt.all(...flattenParams(params)),
      };
    },
    transaction: <T>(fn: () => T): T => database.transaction(fn)(),
    persist: () => {},
    backup: (destPath: string) => {
      // A busy reader can prevent checkpointing. Let SQLite copy the full
      // committed state, including pages still held in the WAL.
      fs.closeSync(fs.openSync(destPath, 'wx', 0o600));
      try {
        database.prepare('VACUUM INTO ?').run(destPath);
      } catch (error) {
        fs.rmSync(destPath, { force: true });
        throw error;
      }
    },
    close: () => database.close(),
  };
}

export async function openSqlJs(dbPath: string, readonly = false): Promise<Db> {
  const initSqlJs = (await import('sql.js')).default;
  const require = (await import('node:module')).createRequire(import.meta.url);
  const wasmPath = path.dirname(require.resolve('sql.js'));
  const SQL = await initSqlJs({
    locateFile: (file: string) => path.join(wasmPath, file),
  });
  const database = readonly || fs.existsSync(dbPath)
    ? new SQL.Database(fs.readFileSync(dbPath))
    : new SQL.Database();
  database.run('PRAGMA foreign_keys = ON');

  if (readonly) database.run('PRAGMA query_only = ON');
  let txDepth = 0;
  // sql.js exports reopen the connection and reset connection-level pragmas.
  const serialize = () => {
    const foreignKeys = database.exec('PRAGMA foreign_keys')[0].values[0][0];
    try {
      return database.export();
    } finally {
      database.run(foreignKeys ? 'PRAGMA foreign_keys = ON' : 'PRAGMA foreign_keys = OFF');
      if (readonly) database.run('PRAGMA query_only = ON');
    }
  };
  const persist = () => {
    if (readonly) return;
    const tmp = fs.mkdtempSync(path.join(path.dirname(dbPath), '.saving-'));
    const file = path.join(tmp, 'ledger');
    try {
      fs.writeFileSync(file, serialize(), { mode: 0o600 });
      fs.renameSync(file, dbPath);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  };
  const persistIfIdle = () => {
    if (txDepth === 0) persist();
  };

  return {
    driver: 'sql.js',
    exec: (sql) => {
      database.run(sql);
      persistIfIdle();
    },
    prepare: (sql) => ({
      run: (...params) => {
        const stmt = database.prepare(sql);
        try {
          stmt.run(flattenParams(params) as any);
        } finally {
          stmt.free();
        }
        const changes = database.getRowsModified();
        const res = database.exec('SELECT last_insert_rowid() AS id');
        const lastInsertRowid = Number(res[0]?.values?.[0]?.[0] ?? 0);
        persistIfIdle();
        return { changes, lastInsertRowid };
      },
      get: (...params) => {
        const stmt = database.prepare(sql);
        try {
          stmt.bind(flattenParams(params) as any);
          return stmt.step() ? stmt.getAsObject() : undefined;
        } finally {
          stmt.free();
        }
      },
      all: (...params) => {
        const stmt = database.prepare(sql);
        const rows: any[] = [];
        try {
          stmt.bind(flattenParams(params) as any);
          while (stmt.step()) rows.push(stmt.getAsObject());
        } finally {
          stmt.free();
        }
        return rows;
      },
    }),
    transaction: <T>(fn: () => T): T => {
      database.run('BEGIN');
      txDepth++;
      let result: T;
      try {
        result = fn();
        database.run('COMMIT');
      } catch (e) {
        database.run('ROLLBACK');
        throw e;
      } finally {
        txDepth--;
      }
      persist();
      return result;
    },
    persist,
    backup: (destPath: string) => {
      fs.writeFileSync(destPath, serialize(), { mode: 0o600, flag: 'wx' });
    },
    close: () => {
      persist();
      database.close();
    },
  };
}

/**
 * Open the database, preferring better-sqlite3 and transparently falling back
 * to sql.js (persisted to the same file) if the native module fails to load.
 * Returns the Db plus a human-readable note about which driver is active.
 */
export async function openDatabase(dbPath: string, { readonly = false } = {}): Promise<{ db: Db; note: string }> {
  if (!readonly) fs.mkdirSync(path.dirname(dbPath), { recursive: true, mode: 0o700 });
  try {
    const db = await openBetterSqlite(dbPath, readonly);
    return { db, note: 'Using better-sqlite3 (native).' };
  } catch (err) {
    // Never retry real SQLite I/O failures or ignore uncheckpointed changes.
    const code = (err as NodeJS.ErrnoException).code;
    if (code?.startsWith('SQLITE_') || fs.statSync(dbPath + '-wal', { throwIfNoEntry: false })?.size) throw err;
    const reason = err instanceof Error ? err.message.split('\n')[0] : String(err);
    // eslint-disable-next-line no-console
    console.warn(
      `\n⚠️  better-sqlite3 native build could not load (${reason}).\n` +
        `   Falling back to sql.js (pure-WASM), persisted to the same file: ${dbPath}\n`,
    );
    const db = await openSqlJs(dbPath, readonly);
    return { db, note: `Fell back to sql.js because better-sqlite3 failed: ${reason}` };
  }
}
