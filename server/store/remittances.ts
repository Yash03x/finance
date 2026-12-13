// Data-access layer: India remittances.

import type { Db } from '../db';
import type { Remittance } from '../../shared/types';
import { remittanceDerived, remittanceTotalCost, blendedRate, round2 } from '../../shared/calc';
import { HttpError, nn } from './core';

// ---- Remittances -----------------------------------------------------------

export function getRemittances(db: Db) {
  const rows = db.prepare('SELECT * FROM remittances ORDER BY date DESC, id DESC').all() as Remittance[];
  return {
    rows: rows.map(remittanceDerived),
    blended_rate: blendedRate(rows),
    total_eur_cost: round2(rows.reduce((s, r) => s + remittanceTotalCost(r), 0)),
    total_inr: round2(rows.reduce((s, r) => s + r.inr_received, 0)),
  };
}
export function createRemittance(db: Db, r: Partial<Remittance>): Remittance {
  if (!r.date) throw new HttpError(400, 'date is required');
  validateCost(r.eur_sent ?? 0, r.fee ?? 0, r.unallocated_eur_cost ?? 0);
  const info = db
    .prepare(
      `INSERT INTO remittances (date, eur_sent, fee, inr_received, mid_market_rate, transaction_group_id, notes, unallocated_eur_cost, is_seed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    )
    .run(
      r.date,
      r.eur_sent ?? 0,
      r.fee ?? 0,
      r.inr_received ?? 0,
      nn(r.mid_market_rate ?? undefined),
      nn(r.transaction_group_id ?? undefined),
      nn(r.notes ?? undefined),
      r.unallocated_eur_cost ?? 0,
    );
  return db.prepare('SELECT * FROM remittances WHERE id = ?').get(info.lastInsertRowid) as Remittance;
}
export function updateRemittance(db: Db, id: number, r: Partial<Remittance>): Remittance {
  const cur = db.prepare('SELECT * FROM remittances WHERE id = ?').get(id) as Remittance;
  if (!cur) throw new HttpError(404, 'Remittance not found');
  const principal = r.eur_sent ?? cur.eur_sent;
  const fee = r.fee ?? cur.fee;
  const unallocated = r.unallocated_eur_cost ?? cur.unallocated_eur_cost ?? 0;
  validateCost(principal, fee, unallocated);
  db.prepare(
    `UPDATE remittances SET date=?, eur_sent=?, fee=?, inr_received=?, mid_market_rate=?, notes=?, unallocated_eur_cost=? WHERE id=?`,
  ).run(
    r.date ?? cur.date,
    principal,
    fee,
    r.inr_received ?? cur.inr_received,
    r.mid_market_rate === undefined ? cur.mid_market_rate : nn(r.mid_market_rate ?? undefined),
    r.notes === undefined ? cur.notes : nn(r.notes ?? undefined),
    unallocated,
    id,
  );
  return db.prepare('SELECT * FROM remittances WHERE id = ?').get(id) as Remittance;
}
function validateCost(principal: number, fee: number, unallocated: number): void {
  if (![principal, fee, unallocated].every((v) => Number.isFinite(v) && v >= 0)) {
    throw new HttpError(400, 'Transfer amounts must be finite and non-negative.');
  }
  if (unallocated > 0 && (principal !== 0 || fee !== 0)) {
    throw new HttpError(400, 'Enter either the total awaiting a fee breakdown or the known principal and fee.');
  }
}
export function deleteRemittance(db: Db, id: number): void {
  db.prepare('DELETE FROM remittances WHERE id = ?').run(id);
}

/**
 * Backfill mid_market_rate on remittances that don't have one yet, from a
 * pasted list of daily reference rates (e.g. the ECB EUR/INR series). Each
 * remittance takes the rate on its own date, or the nearest PRIOR date within
 * 7 days (weekends/holidays have no ECB fixing). Rows already carrying a rate
 * are never touched.
 */
export function fillMidMarketRates(
  db: Db,
  rates: { date?: unknown; rate?: unknown }[],
): { updated: number; missing: number } {
  const clean = rates
    .filter(
      (r): r is { date: string; rate: number } =>
        !!r &&
        typeof r.date === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(r.date) &&
        typeof r.rate === 'number' &&
        Number.isFinite(r.rate) &&
        r.rate > 0,
    )
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  if (clean.length === 0) throw new HttpError(400, 'No valid rates supplied — expected {rates: [{date: "YYYY-MM-DD", rate}]}.');
  const rows = db
    .prepare('SELECT id, date FROM remittances WHERE mid_market_rate IS NULL')
    .all() as { id: number; date: string }[];
  const stmt = db.prepare('UPDATE remittances SET mid_market_rate = ? WHERE id = ?');
  let updated = 0;
  db.transaction(() => {
    for (const row of rows) {
      let best: { date: string; rate: number } | null = null;
      for (const r of clean) {
        if (r.date > row.date) break; // sorted ascending: everything after is in the future
        best = r;
      }
      if (!best) continue;
      const gapDays = (Date.parse(row.date) - Date.parse(best.date)) / 86400000;
      if (gapDays > 7) continue;
      stmt.run(best.rate, row.id);
      updated++;
    }
  });
  return { updated, missing: rows.length - updated };
}
