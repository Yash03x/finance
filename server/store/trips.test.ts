import { describe, expect, it } from 'vitest';
import type { Db } from '../db';
import { useTestDatabase } from '../testDb';
import { getTripBudgets } from './trips';

let db: Db;
useTestDatabase(database => {
  db = database;
  db.prepare("INSERT INTO accounts (id,name,type,currency,book) VALUES (1,'Euro card','credit_card','EUR','EU'), (2,'Indian account','current','INR','IN')").run();
  db.prepare("INSERT INTO trips (id,name) VALUES (1,'Journey')").run();
});

describe('trip currency costs', () => {
  it('keeps EUR amounts grouped by payment currency and subtracts refunds and reimbursements', () => {
    db.prepare("INSERT INTO transactions (date,account_id,type,category,amount,fx_currency,fx_amount,trip_id) VALUES ('2032-04-01',1,'expense','Shopping',-50,'INR',-5000,1), ('2032-04-02',1,'expense','Shopping',10,'INR',1000,1), ('2032-04-03',1,'expense','Dining',-20,'SEK',-220,1), ('2032-04-04',1,'expense','Reimbursement',5,NULL,NULL,1)").run();
    const [trip] = getTripBudgets(db);
    expect(trip.total).toBe(55);
    expect(trip.byCurrency).toEqual([
      { currency: 'INR', amount: 40 },
      { currency: 'SEK', amount: 20 },
      { currency: 'EUR', amount: -5 },
    ]);
    expect(trip.byCurrency.reduce((s, c) => s + c.amount, 0)).toBe(trip.total);
    expect(trip.gross).toBe(70);
    expect(trip.reimbursed).toBe(5);
  });

  it('excludes deleted entries and shows Indian costs separately without changing EUR totals', () => {
    db.prepare("INSERT INTO transactions (date,account_id,type,category,amount,trip_id,deleted_at) VALUES ('2032-04-01',1,'expense','Dining',-10,1,NULL), ('2032-04-02',1,'expense','Travel',-500,1,'2032-04-03'), ('2032-04-02',2,'expense','Dining',-1000,1,NULL)").run();
    const [trip] = getTripBudgets(db);
    expect(trip.total).toBe(10);
    expect(trip.count).toBe(2);
    expect(trip.byCurrency).toEqual([{ currency: 'EUR', amount: 10 }]);
    expect(trip.transactions.map(t => t.account_id)).toEqual([1, 2]);
    expect(trip.byAccountCurrency.map(c => [c.currency, c.total])).toEqual([['EUR', 10], ['INR', 1000]]);
    expect(trip.transactions[1].account_currency).toBe('INR');
  });

  it('uses billed INR for SEK purchases and excludes card funding and income from spending', () => {
    db.prepare(`INSERT INTO transactions (date,account_id,type,category,amount,fx_currency,fx_amount,trip_id) VALUES
      ('2032-04-09',2,'expense','Transport',-1800,'SEK',-200,1),
      ('2032-04-10',2,'expense','Transport',180,'SEK',20,1),
      ('2032-04-10',2,'transfer',NULL,5000,NULL,NULL,1),
      ('2032-04-10',2,'income','Other Income',2000,NULL,NULL,1)`).run();
    const [trip] = getTripBudgets(db);
    expect(trip.total).toBe(0);
    expect(trip.byAccountCurrency).toEqual([expect.objectContaining({
      currency: 'INR', total: 1620, gross: 1800, count: 4,
      byCategory: [{ category: 'Transport', amount: 1620 }],
      byCurrency: [{ currency: 'SEK', amount: 1620 }],
    })]);
  });
});
