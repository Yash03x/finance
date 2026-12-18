import { describe, expect, it } from 'vitest';
import type { Transaction } from './types';
import { ledgerRows, ledgerTotals } from './ledgerView';

const row: Transaction = {
  id: 1, date: '2034-02-20', type: 'expense', category: 'Meals', amount: -90, account_id: 1,
  description: 'Poplar kitchen', counterparty: null, transfer_group_id: null, fx_currency: null,
  fx_amount: null, is_cash_advance: 0, notes: null, is_seed: 0,
};
const split = { ...row, trip_splits: [{ trip_id: 2, amount: -10 }, { trip_id: 3, amount: -80 }] };
const refund = { ...row, id: 2, date: '2034-03-01', amount: 25, trip_id: 3, trip_amount: 15 };
const rows = [split, refund];

describe('Ledger view', () => {
  it('uses the share shown in a trip for amount filters and totals without changing the source', () => {
    expect(ledgerRows(rows, { tripId: 3, min: '15', max: '80' })).toEqual(rows);
    expect(ledgerRows(rows, { tripId: 2, max: '10' })).toEqual([split]);
    expect(ledgerTotals(rows, 3)).toEqual({ moneyIn: 15, moneyOut: -80, net: -65 });
    expect(ledgerTotals(rows).net).toBe(-65);
    expect(ledgerTotals([split]).moneyOut).toBe(-90);
  });
  it('maps the dashboard uncategorized link to missing categories and excludes transfers', () => {
    const missing = { ...row, category: null };
    expect(ledgerRows([...rows, missing, { ...missing, type: 'transfer' }],
      { category: 'Uncategorized', month: '2034-02' })).toEqual([missing]);
  });
  it('combines date, type, account, category, amount and literal search filters', () => {
    expect(ledgerRows(rows, { from: row.date, to: row.date, type: 'expense', account_id: '1',
      category: 'Meals', min: '89.99', q: 'KITCHEN' })).toEqual([split]);
    expect(ledgerRows(rows, { q: '%' })).toEqual([]);
    expect(ledgerRows(rows, { month: '2034-03', q: 'meals' })).toEqual([refund]);
    expect(ledgerRows(rows, { type: 'transfer' })).toEqual([]);
  });
});
