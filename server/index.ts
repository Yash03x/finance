// ============================================================================
// Express API + (in production) static SPA host.
//
// Privacy guarantees enforced here:
//  - Binds to 127.0.0.1 ONLY (loopback). Never 0.0.0.0, never the LAN.
//  - No outbound network calls. Nothing about your finances leaves the machine.
//  - All data persists to a single SQLite file at ./data/finances.db.
// ============================================================================

import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response, type NextFunction } from 'express';

import { snapshots } from './snapshots';
import { openDatabase } from './db';
import { migrate } from './migrations';
import { tripSettingsLoader } from './tripRates';
import { seedIfEmpty } from './seed';
import * as store from './store';
import { HttpError } from './store';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DB_PATH = path.resolve(process.cwd(), 'data', 'finances.db');
const HOST = '127.0.0.1';
const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = IS_PROD ? 4000 : 5174;

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Wrap an async handler so thrown errors become clean JSON responses. */
function h(fn: (req: Request, res: Response) => unknown) {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      const out = fn(req, res);
      if (out !== undefined && !res.headersSent) res.json(out);
    } catch (err) {
      next(err);
    }
  };
}

async function main() {
  const { db, note } = await openDatabase(DB_PATH);
  migrate(db);
  const seeded = seedIfEmpty(db);

  const app = express();
  app.disable('x-powered-by');

  // ---- Security hardening (local-first, no data ever leaves the machine) ----
  const ALLOWED_ORIGINS = new Set([
    'http://127.0.0.1:5173', 'http://127.0.0.1:4000',
    'http://localhost:5173', 'http://localhost:4000',
  ]);
  app.use((req: Request, res: Response, next: NextFunction) => {
    // Defense in depth: no external resources, no external connections, no framing.
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; " +
        "script-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; " +
        "form-action 'self'; frame-ancestors 'none'",
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=(), interest-cohort=()');
    // Host allow-list defeats DNS-rebinding: the browser can only reach us via a
    // loopback hostname, so a rebound attacker domain (Host: evil.com) is rejected
    // even when it sends no Origin header.
    const host = req.headers.host ?? '';
    if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(host)) {
      res.status(403).json({ error: 'Invalid Host.' });
      return;
    }
    // Block cross-origin browser requests (CSRF): a malicious site must never reach
    // the loopback API. Same-origin app requests and curl (no Origin) pass.
    const origin = req.headers.origin;
    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    next();
  });

  // Backups for ~1.5k transactions are ~1 MB; 16 MB is generous and caps DoS payloads.
  app.use(express.json({ limit: '16mb' }));

  const api = express.Router();

  const paydayFile = path.join(path.dirname(DB_PATH), 'payday.local.json');
  // data_version only sees other SQLite connections. Count successful writes
  // on this server separately, including imports through the in-memory driver.
  const started = Date.now();
  let writes = 0;
  api.use((req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
        !(req.path === '/import' && req.body?.dry_run) && req.path !== '/import-mappings') {
      res.once('finish', () => { if (res.statusCode < 400) writes++; });
    }
    next();
  });
  api.get('/ledger-revision', h((_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const profileTime = fs.statSync(paydayFile, {throwIfNoEntry:false})?.mtimeMs ?? 0;
    return { version: [started, writes, store.externalRevision(db), profileTime].join('-') };
  }));

  // ---- health / meta ----
  api.get('/health', h(() => ({ ok: true, driver: db.driver, db_path: DB_PATH })));

  api.get('/explore', h(() => store.getEvidence(db, store.loadPaydayProfile(paydayFile))));
  api.get('/outlook', h(() => {
    const read = () => store.getOutlook(db, store.loadPaydayProfile(paydayFile));
    // Keep balances, statements and matching rows in one read snapshot.
    return db.driver === 'better-sqlite3' ? db.transaction(read) : read();
  }));
  api.get('/payday', h(() => store.getPaydayForecast(db, store.loadPaydayProfile(paydayFile))));

  // ---- accounts ----
  api.get('/accounts', h(() => store.getAccountsWithBalances(db)));
  api.get('/card-authorizations', h(req => store.getCardAuthorizations(db, req.query.include_posted === '1')));
  api.post('/accounts', h((req) => store.createAccount(db, req.body)));
  api.put('/accounts/:id', h((req) => store.updateAccount(db, Number(req.params.id), req.body)));
  api.delete('/accounts/:id', h((req) => { store.deleteAccount(db, Number(req.params.id)); return { ok: true }; }));

  // ---- reconciliation checkpoints ----
  api.get('/balance-checks', h(() => store.getBalanceChecks(db)));
  api.post('/balance-checks', h((req) => store.addBalanceCheck(db, req.body ?? {}, new Date().toISOString())));
  api.delete('/balance-checks/:id', h((req) => { store.deleteBalanceCheck(db, Number(req.params.id)); return { ok: true }; }));

  // ---- transactions ----
  api.get('/transactions', h((req) => store.getTransactions(db, {
    account_id: req.query.account_id ? Number(req.query.account_id) : undefined,
    type: req.query.type as string | undefined,
    category: req.query.category as string | undefined,
    from: req.query.from as string | undefined,
    to: req.query.to as string | undefined,
    q: req.query.q as string | undefined,
    month: req.query.month as string | undefined,
  })));
  api.post('/transactions', h((req) => store.createTransaction(db, req.body)));
  api.put('/transactions/:id', h((req) => store.updateTransaction(db, Number(req.params.id), req.body)));
  api.delete('/transactions/:id', h((req) => store.deleteTransaction(db, Number(req.params.id))));
  // bulk + trash/undo
  api.post('/transactions/bulk-update', h((req) => store.bulkUpdateTransactions(db, req.body?.ids ?? [], req.body?.set ?? {})));
  api.post('/transactions/bulk-delete', h((req) => store.bulkDeleteTransactions(db, req.body?.ids ?? [])));
  api.post('/transactions/restore', h((req) => { store.restoreTransactions(db, req.body?.ids ?? []); return { ok: true }; }));
  api.get('/transactions/trash', h(() => store.getDeletedTransactions(db)));
  api.post('/transactions/purge', h((req) => store.purgeDeleted(db, req.body?.ids)));

  // ---- cash advances (un-flagged wallet top-ups from a credit card) ----
  api.get('/cash-advances/suggestions', h(() => store.getCashAdvanceSuggestions(db)));

  // ---- transfers (two linked legs + optional fee) ----
  api.post('/transfers', h((req) => store.createTransfer(db, req.body)));
  // Static paths BEFORE '/transfers/:group' so they aren't captured as a group id.
  api.get('/transfers/match-candidates', h(() => store.getTransferMatchCandidates(db)));
  api.post('/transfers/link', h((req) => store.linkTransferLegs(db, req.body?.ids ?? [])));
  api.get('/transfers/:group', h((req) => store.getTransferByGroup(db, req.params.group)));
  api.put('/transfers/:group', h((req) => store.updateTransfer(db, req.params.group, req.body)));
  api.post('/transfers/:group/reclassify', h((req) => store.reclassifyTransferToExpense(db, req.params.group)));
  api.delete('/transfers/:group', h((req) => { store.deleteTransfer(db, req.params.group); return { ok: true }; }));

  // ---- categories ----
  api.get('/categories', h(() => store.getCategories(db)));
  api.post('/categories', h((req) => store.createCategory(db, req.body)));
  api.put('/categories/:id', h((req) => store.updateCategory(db, Number(req.params.id), req.body)));
  api.post('/categories/:id/merge', h((req) => store.mergeCategory(db, Number(req.params.id), Number(req.body?.into))));
  api.delete('/categories/:id', h((req) => { store.deleteCategory(db, Number(req.params.id)); return { ok: true }; }));

  // ---- card statements & cycles ----
  api.get('/statements', h((req) => {
    const book = req.query.book ?? 'EU';
    if (book !== 'EU' && book !== 'IN' && book !== 'all') throw new HttpError(400, 'book must be EU, IN or all.');
    return store.getStatements(db, book);
  }));
  api.get('/card-cycles', h(() => store.getCardCycles(db, todayISO())));
  api.post('/statements', h((req) => store.createStatement(db, req.body)));
  api.put('/statements/:id', h((req) => store.updateStatement(db, Number(req.params.id), req.body)));
  api.delete('/statements/:id', h((req) => { store.deleteStatement(db, Number(req.params.id)); return { ok: true }; }));

  // ---- remittances ----
  api.get('/remittances', h(() => store.getRemittances(db)));
  api.post('/remittances', h((req) => store.createRemittance(db, req.body)));
  api.post('/remittances/mid-rates', h((req) => store.fillMidMarketRates(db, Array.isArray(req.body?.rates) ? req.body.rates : [])));
  api.put('/remittances/:id', h((req) => store.updateRemittance(db, Number(req.params.id), req.body)));
  api.delete('/remittances/:id', h((req) => { store.deleteRemittance(db, Number(req.params.id)); return { ok: true }; }));

  // ---- goals ----
  api.get('/goals', h(() => store.getGoals(db, todayISO())));
  api.post('/goals', h((req) => store.createGoal(db, req.body)));
  api.put('/goals/:id', h((req) => store.updateGoal(db, Number(req.params.id), req.body)));
  api.delete('/goals/:id', h((req) => { store.deleteGoal(db, Number(req.params.id)); return { ok: true }; }));

  // ---- summaries / dashboard ----
  api.get('/summary', h(() => store.getSummary(db)));
  api.get('/overview', h(() => store.getOverview(db)));
  api.get('/recurring', h(() => store.getRecurring(db)));
  api.post('/recurring/ignore', h((req) => { store.ignoreRecurring(db, req.body?.key, req.body?.label ?? null, new Date().toISOString()); return { ok: true }; }));
  api.delete('/recurring/ignore/:key', h((req) => { store.unignoreRecurring(db, req.params.key); return { ok: true }; }));
  api.post('/recurring/force', h((req) => { store.forceRecurring(db, req.body?.key, req.body?.label ?? null, new Date().toISOString()); return { ok: true }; }));
  api.delete('/recurring/force/:key', h((req) => { store.unforceRecurring(db, req.params.key); return { ok: true }; }));
  api.get('/trends', h(() => store.getTrends(db)));
  api.get('/monthly-history', h(() => store.getMonthlyHistory(db)));
  api.get('/runway', h(() => store.getRunway(db)));
  api.get('/upcoming', h(() => store.getUpcoming(db)));
  api.get('/net-worth', h(() => store.getNetWorth(db)));
  api.get('/yearly', h(() => store.getYearlySummary(db)));
  api.get('/cashflow', h(() => store.getCashflow(db)));
  api.get('/financing-costs', h(() => store.getFinancingCosts(db)));
  api.get('/friends', h(() => store.getFriendLedger(db)));
  // ---- the Indian book (book='IN', all INR — never summed with the euro totals) ----
  api.get('/india', h(() => store.getIndiaOverview(db)));
  api.get('/combined-spending', h(() => store.getCombinedSpending(db)));
  api.get('/insights', h((req) => store.getInsights(db, (req.query.book === 'EU' ? 'EU' : 'IN'))));
  api.get('/holdings', h(() => store.getHoldings(db)));
  api.post('/holdings', h((req) => store.createHolding(db, req.body)));
  api.put('/holdings/:id', h((req) => store.updateHolding(db, Number(req.params.id), req.body)));
  api.delete('/holdings/:id', h((req) => { store.deleteHolding(db, Number(req.params.id)); return { ok: true }; }));
  // Persisted, purpose-based trip budgets (assigned transactions, incl. pre-bookings).
  api.get('/trips', h(() => store.getTripBudgets(db)));
  const tripSettings = tripSettingsLoader(path.dirname(DB_PATH));
  api.get('/trips/report', h(() => store.getTripReport(db, tripSettings())));
  api.get('/trips/suggestions', h(() => store.getTrips(db)));
  api.get('/trips/:id/suggested', h((req) => store.getSuggestedTripTransactions(db, Number(req.params.id))));
  api.post('/trips', h((req) => store.createTrip(db, req.body)));
  api.put('/trips/:id', h((req) => store.updateTrip(db, Number(req.params.id), req.body)));
  api.delete('/trips/:id', h((req) => { store.deleteTrip(db, Number(req.params.id)); return { ok: true }; }));
  api.post('/trips/:id/assign', h((req) => { store.assignTransactionsToTrip(db, Number(req.params.id), req.body?.transaction_ids ?? []); return { ok: true }; }));
  api.delete('/trips/:id/transactions/:txn', h((req) => {
    store.removeTripAssignment(db, Number(req.params.id), Number(req.params.txn));
    return { ok: true };
  }));
  api.put('/transactions/:id/trip', h((req) => {
    store.setTransactionTrip(db, Number(req.params.id), req.body?.trip_id ?? null, req.body?.trip_amount);
    return { ok: true };
  }));
  api.get('/dashboard', h((req) => store.getDashboard(db, req.query.month as string | undefined)));

  // ---- CSV import ----
  api.post('/import', h((req) => {
    const { account_id, default_type, rows, dry_run, overrides } = req.body ?? {};
    return store.importTransactions(db, Number(account_id), default_type === 'income' ? 'income' : 'expense', rows ?? [], {
      dryRun: !!dry_run,
      overrides: Array.isArray(overrides) ? overrides.map(Number) : [],
    });
  }));
  api.get('/import-mappings', h(() => store.getImportMappings(db)));
  api.get('/import-mappings/:account/:source', h((req) =>
    store.getImportMapping(db, Number(req.params.account), req.params.source) ?? {}));
  api.post('/import-mappings', h((req) => {
    const { account_id, source_key, mapping } = req.body ?? {};
    store.saveImportMapping(db, Number(account_id), source_key, mapping, new Date().toISOString());
    return { ok: true };
  }));

  // ---- data: backup / restore / wipe ----
  const BACKUPS_DIR = path.join(path.dirname(DB_PATH), 'backups');
  const { snapshot, listBackups } = snapshots(db, BACKUPS_DIR);
  api.get('/data/export', h(() => store.exportAll(db, new Date().toISOString())));
  api.post('/data/import', h((req) => {
    const backup = snapshot('pre-import');
    store.importAll(db, req.body);
    return { ok: true, backup: path.basename(backup) };
  }));
  api.post('/data/wipe-seed', h(() => {
    const backup = snapshot('pre-wipe');
    return { ...store.wipeSeed(db), backup: path.basename(backup) };
  }));
  api.get('/data/backups', h(() => ({ backups: listBackups() })));
  api.post('/data/snapshot', h((req) => {
    const raw = typeof req.body?.label === 'string' ? req.body.label : '';
    snapshot(raw);
    return { ok: true, backups: listBackups() };
  }));
  api.post('/data/restore', (req: Request, res: Response, next: NextFunction) => {
    (async () => {
      const file = String(req.body?.file ?? '');
      // The filename must be EXACTLY one from the listing (readdir output), so
      // path traversal is impossible by construction.
      if (!listBackups().some((b) => b.file === file)) {
        throw new HttpError(400, 'Unknown snapshot — pick one from the snapshots list.');
      }
      // Read the snapshot fully BEFORE taking the pre-restore snapshot (pruning
      // to the newest 20 could otherwise delete the very file being restored).
      const { db: src } = await openDatabase(path.join(BACKUPS_DIR, file), { readonly: true });
      let payload: ReturnType<typeof store.snapshotToBackup>;
      try {
        payload = store.snapshotToBackup(src);
      } finally {
        try { src.close(); } catch { /* ignore */ }
      }
      snapshot('pre-restore'); // the current books, in case the restore was a mistake
      store.importAll(db, payload);
      res.json({ ok: true, backups: listBackups() });
    })().catch(next);
  });
  api.get('/data/csv/:table', (req: Request, res: Response, next: NextFunction) => {
    try {
      const csv = store.tableToCsv(db, req.params.table);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${req.params.table}.csv"`);
      res.send(csv);
    } catch (err) {
      next(err);
    }
  });

  app.use('/api', api);

  // ---- error handler (JSON) ----
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const isHttp = err instanceof HttpError;
    const status = isHttp ? err.status : 500;
    if (status >= 500) console.error(err); // full detail server-side only
    // Only surface intentional (4xx) messages; 500s stay generic so we don't leak
    // driver/schema/path internals to the client.
    res.status(status).json({ error: isHttp ? (err as HttpError).message : 'Internal error.' });
  });

  // ---- production: serve the built SPA on the same port ----
  if (IS_PROD) {
    const dist = path.join(ROOT, 'dist');
    if (!fs.existsSync(dist)) {
      console.error('\n✗ dist/ not found. Run `npm run build` before `npm start`.\n');
      process.exit(1);
    }
    app.use(express.static(dist));
    app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  const server = app.listen(PORT, HOST, () => {
    const where = IS_PROD ? `http://${HOST}:${PORT}` : `http://${HOST}:5173`;
    console.log('\n──────────────────────────────────────────────');
    console.log('  Finance — local & private');
    console.log(`  DB driver : ${db.driver}  (${note})`);
    console.log(`  DB file   : ${DB_PATH}`);
    console.log(`  Seeded    : ${seeded ? 'yes (demo data inserted)' : 'no (existing data found)'}`);
    console.log(`  API       : http://${HOST}:${PORT}/api  (loopback only)`);
    console.log(`  App       : ${where}`);
    console.log('──────────────────────────────────────────────\n');
  });

  const shutdown = () => {
    server.close();
    try { db.persist(); db.close(); } catch { /* ignore */ }
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Fatal boot error:', err);
  process.exit(1);
});
