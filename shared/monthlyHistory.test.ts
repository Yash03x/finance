import { describe, expect, it } from 'vitest';
import { spendingByCategory } from './calc';
import { monthlyForecast, monthlyHistory } from './monthlyHistory';
import type { Account, Transaction } from './types';

const bank: Account = {
  id: 1, name: 'Current', opening_balance: 100, liquid: 1, type: 'current', currency: 'EUR', book: 'EU',
  sort_order: 0, notes: null,
};
const txn = (date: string, amount: number, type: Transaction['type'] = 'expense', account_id = 1): Transaction =>
  ({ id: 1, date, account_id, amount, type, category: 'Test', description: null, fx_amount: null, fx_currency: null,
    is_cash_advance: 0, is_seed: 0, transfer_group_id: null, notes: null, counterparty: null });

describe('monthly ledger history', () => {
  it('keeps refund-only categories in the breakdown without adding them to the spending chart', () => {
    const txns = [txn('2032-03-01', -50), { ...txn('2032-03-02', 20), category: 'Returns' }];
    const { rows } = monthlyHistory([bank], txns, '2032-03');
    expect(rows[0].spending).toBe(30);
    expect(rows[0].categories).toEqual([{ category: 'Test', amount: 50 }, { category: 'Returns', amount: -20 }]);
    expect(spendingByCategory(txns)).toEqual([{ category: 'Test', amount: 50 }]);
  });

  it('reconciles cash and credit, including refunds and transfers spanning month end', () => {
    const { rows } = monthlyHistory([bank, { ...bank, id: 2, type: 'credit_card', opening_balance: -10 },
      { ...bank, id: 3, type: 'external', liquid: 0 }, { ...bank, id: 4, book: 'IN', currency: 'INR' }], [
      txn('2032-03-01', 1000, 'income'), txn('2032-03-02', -150, 'expense', 2),
      txn('2032-03-03', 20, 'expense', 2), txn('2032-03-04', -30, 'transfer'), txn('2032-03-04', 30, 'transfer', 3),
      txn('2032-03-04', 4000, 'income', 4), txn('2032-03-31', -140, 'transfer'), txn('2032-04-01', 140, 'transfer', 2),
    ], '2032-03');
    expect(rows[0]).toMatchObject({ opening: 90, closing: 790, cash: 930, credit: -140, spending: 130,
      income: 1000, transfers: -170, net: 870, change: 700, status: 'full', categories: [{ category: 'Test', amount: 130 }] });
    expect(rows[1]).toMatchObject({ opening: 790, closing: 930, credit: 0, spending: 0, transfers: 140, status: 'partial' });
  });

  it('marks a late start and gaps, never learning zero spending from missing rows', () => {
    const result = monthlyHistory([{ ...bank, data_through: '2032-05-04' }], [
      txn('2032-01-20', -10), txn('2032-03-31', -20), txn('2032-04-14', -15),
    ], '2032-04');
    expect(result.rows.map(r => r.status)).toEqual(['partial', 'gap', 'full', 'full', 'gap']);
    expect(monthlyForecast(result.rows, 3).prediction).toBeUndefined();
    expect(monthlyHistory([bank], [], null).rows).toEqual([]);
  });

  it('estimates out of sample and excludes the open month from training and scoring', () => {
    const { rows } = monthlyHistory([bank], [10, 20, 1000, 40, 9999].flatMap((n, i) => [
      txn('2032-0' + (i + 1) + '-01', -n), txn('2032-0' + (i + 1) + '-01', 200, 'income'),
    ]), '2032-04');
    const model = monthlyForecast(rows, 3);
    expect(model.estimates.get('2032-04')?.spending).toBe(20);
    expect(model).toMatchObject({ target: '2032-05', prediction: { income: 200, spending: 40, net: 160 },
      tested: 1, meanError: 20 });
    expect(monthlyForecast(rows.slice(0, -1), 3).prediction).toEqual(model.prediction);
  });
});
