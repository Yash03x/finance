import { round2, tripAmount } from './calc';
import type { Transaction } from './types';

export interface LedgerFilters {
  account_id?: string;
  type?: string;
  category?: string;
  month?: string;
  from?: string;
  to?: string;
  tripId?: number;
  q?: string;
  min?: string;
  max?: string;
}

/** Start with the requested book's active entries. Keep the unfiltered rows
 * available to the editor so both legs of a transfer can still be resolved. */
export function ledgerRows(rows: Transaction[], filters: LedgerFilters) {
  const { account_id, type, category, month, from, to, tripId, min, max } = filters;
  const needle = filters.q?.trim().toLowerCase();
  const lo = min ? Number(min) : -Infinity;
  const hi = max ? Number(max) : Infinity;
  return rows.filter(t => {
    if (account_id && String(t.account_id) !== account_id) return false;
    if (type && t.type !== type) return false;
    if (month && !t.date.startsWith(month + '-')) return false;
    if ((from && t.date < from) || (to && t.date > to)) return false;
    if (category === 'Uncategorized') {
      if (t.type === 'transfer' || (t.category && t.category !== category)) return false;
    } else if (category && t.category !== category) return false;
    if (tripId != null && t.trip_id !== tripId && !t.trip_splits?.some(s => s.trip_id === tripId)) return false;
    if (needle && ![t.description, t.counterparty, t.category].some(v => v?.toLowerCase().includes(needle))) return false;
    const size = Math.abs(tripId == null ? t.amount : tripAmount(t, tripId));
    return size >= lo && size <= hi;
  });
}

/** Signed movements in the filtered ledger, across all pages. */
export function ledgerTotals(rows: Transaction[], tripId?: number) {
  let moneyIn = 0;
  let moneyOut = 0;
  for (const row of rows) {
    const amount = tripId == null ? row.amount : tripAmount(row, tripId);
    if (amount > 0) moneyIn += amount;
    else moneyOut += amount;
  }
  return { moneyIn: round2(moneyIn), moneyOut: round2(moneyOut), net: round2(moneyIn + moneyOut) };
}
