// Data-access layer: holdings and true net worth.

import type { Db } from '../db';
import type { Holding } from '../../shared/types';
import { accountBalances, netLiquidPosition, round2 } from '../../shared/calc';
import { HttpError, nn, getTransactions } from './core';
import { getAccounts } from './accounts';

// ---- Holdings & true net worth ---------------------------------------------

export function getHoldings(db: Db): Holding[] {
  return db.prepare('SELECT * FROM holdings ORDER BY kind, name').all() as Holding[];
}
export function createHolding(db: Db, h: Partial<Holding>): Holding {
  const info = db
    .prepare('INSERT INTO holdings (name, kind, value, notes, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run(h.name ?? 'New holding', h.kind === 'liability' ? 'liability' : 'asset', h.value ?? 0, nn(h.notes ?? undefined), new Date().toISOString());
  return db.prepare('SELECT * FROM holdings WHERE id = ?').get(info.lastInsertRowid) as Holding;
}
export function updateHolding(db: Db, id: number, h: Partial<Holding>): Holding {
  const cur = db.prepare('SELECT * FROM holdings WHERE id = ?').get(id) as Holding;
  if (!cur) throw new HttpError(404, 'Holding not found');
  db.prepare('UPDATE holdings SET name=?, kind=?, value=?, notes=?, updated_at=? WHERE id=?').run(
    h.name ?? cur.name,
    h.kind ?? cur.kind,
    h.value ?? cur.value,
    h.notes === undefined ? cur.notes : nn(h.notes ?? undefined),
    new Date().toISOString(),
    id,
  );
  return db.prepare('SELECT * FROM holdings WHERE id = ?').get(id) as Holding;
}
export function deleteHolding(db: Db, id: number): void {
  db.prepare('DELETE FROM holdings WHERE id = ?').run(id);
}

/** True net worth = net liquid + money parked abroad + assets − liabilities. */
export function getNetWorth(db: Db) {
  const accounts = getAccounts(db);
  const txns = getTransactions(db);
  const bal = accountBalances(accounts, txns);
  const netLiquid = netLiquidPosition(accounts, txns);
  const moneyOut = round2(accounts.filter((a) => a.type === 'external').reduce((s, a) => s + (bal.get(a.id) ?? 0), 0));
  const holdings = getHoldings(db);
  const assets = round2(holdings.filter((h) => h.kind === 'asset').reduce((s, h) => s + h.value, 0));
  const liabilities = round2(holdings.filter((h) => h.kind === 'liability').reduce((s, h) => s + h.value, 0));
  return {
    net_liquid: netLiquid,
    money_out: moneyOut,
    assets,
    liabilities,
    // India remittances are spent/gone (per the user) — NOT an asset, so they are
    // excluded from net worth. money_out is returned only as a memo figure.
    total_net_worth: round2(netLiquid + assets - liabilities),
    holdings,
  };
}
