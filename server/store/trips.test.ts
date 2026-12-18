import { describe, expect, it } from 'vitest';
import type { Db } from '../db';
import { useTestDatabase } from '../testDb';
import { assignTransactionsToTrip, deleteTrip, getTripBudgets, getTripReport, getSuggestedTripTransactions, removeTripAssignment, setTransactionTrip } from './trips';
import { totalTripCost } from '../../shared/tripCosts';
import { getTransactions } from './core';
import { exportAll, importAll } from './data';
import { bulkUpdateTransactions, getTransaction } from './transactions';

let db: Db;
useTestDatabase(database => {
  db = database;
  db.prepare("INSERT INTO accounts (id,name,type,currency,book) VALUES (1,'Euro card','credit_card','EUR','EU'), (2,'Indian account','current','INR','IN')").run();
  db.prepare("INSERT INTO trips (id,name) VALUES (1,'Journey')").run();
});

describe('trip currency costs', () => {
  it('shares one posting between trips without allocating the remainder or duplicating the ledger row', () => {
    db.exec(`INSERT INTO trips (id,name,start_date,end_date) VALUES
      (2,'Second visit','2032-05-01','2032-05-03'),(3,'Third visit','2032-05-01','2032-05-03');
      INSERT INTO transactions (id,date,account_id,type,amount,category)
      VALUES (1,'2032-05-02',1,'expense',-42.50,'Transport');
      INSERT INTO trip_splits (transaction_id,trip_id,amount) VALUES (1,1,-21.5),(1,2,-10.25);`);
    const backup = exportAll(db, 'test');
    importAll(db, backup);
    const trips = getTripBudgets(db);
    expect(trips.find(t => t.id === 1)).toMatchObject({ net: 21.5, count: 1 });
    expect(trips.find(t => t.id === 2)).toMatchObject({ net: 10.25, count: 1,
      transactions: [{ id: 1, amount: -42.5, trip_id: 2, trip_amount: -10.25 }] });
    expect(getTransactions(db)).toMatchObject([{ id: 1, amount: -42.5, trip_splits: [
      { trip_id: 1, amount: -21.5 }, { trip_id: 2, amount: -10.25 },
    ] }]);
    expect(getSuggestedTripTransactions(db, 3)).toEqual([]);
    expect(() => bulkUpdateTransactions(db,[1],{ trip_id: 3 })).toThrow();
    expect(() => setTransactionTrip(db,1,3,-4)).toThrow();
    removeTripAssignment(db, 1, 1);
    expect(getTripBudgets(db).find(t => t.id === 2)?.total).toBe(10.25);
    deleteTrip(db, 2);
    expect(getSuggestedTripTransactions(db, 3).map(t => t.id)).toEqual([1]);
    expect(getTransaction(db, 1)?.amount).toBe(-42.5);
  });

  it('protects the sum, sign and exclusivity of split shares, including edits and deleted postings', () => {
    db.exec(`INSERT INTO trips (id,name) VALUES (2,'Second visit');
      INSERT INTO transactions (id,date,account_id,type,amount) VALUES
        (1,'2032-05-01',1,'expense',0.30),(2,'2032-05-02',1,'income',20),(3,'2032-05-03',1,'expense',-20);
      INSERT INTO trip_splits (transaction_id,trip_id,amount) VALUES (1,1,0.10),(1,2,0.20);`);
    const insert = db.prepare('INSERT INTO trip_splits (transaction_id,trip_id,amount) VALUES (?,1,?)');
    expect(() => insert.run(2, 1)).toThrow();
    for (const n of [0, -20.01, 1, -0.123]) expect(() => insert.run(3, n)).toThrow();
    setTransactionTrip(db, 3, 1);
    expect(() => insert.run(3, -1)).toThrow();
    expect(() => db.exec('UPDATE trip_splits SET amount=0.11 WHERE trip_id=1')).toThrow();
    expect(() => db.exec('UPDATE transactions SET amount=0.29 WHERE id=1')).toThrow();
    expect(() => db.exec('UPDATE transactions SET trip_id=2 WHERE id=1')).toThrow();
    db.exec("UPDATE transactions SET deleted_at='2032-06-01' WHERE id=1");
    expect(getTripBudgets(db).flatMap(t => t.transactions.map(x => x.id))).toEqual([3]);
  });

  it('counts only the assigned portion of a mixed payment and keeps the original posting intact', () => {
    db.exec(`INSERT INTO transactions (id,date,account_id,type,category,amount) VALUES
      (1,'2032-05-01',2,'expense','Travel',-450),
      (2,'2032-05-02',2,'expense','Reimbursement',250),
      (3,'2032-05-03',1,'expense','Shopping',-95)`);
    setTransactionTrip(db, 1, 1);
    setTransactionTrip(db, 2, 1, 75.15);
    setTransactionTrip(db, 3, 1, -12.50);
    const backup = exportAll(db, 'test');
    importAll(db, backup);
    const [trip] = getTripBudgets(db);
    expect(trip.count).toBe(3);
    expect(trip.byAccountCurrency).toMatchObject([
      { currency: 'EUR', gross: 12.5, net: 12.5, byCategory: [{ category: 'Shopping', amount: 12.5 }] },
      { currency: 'INR', gross: 450, net: 374.85, reimbursed: 75.15, byCurrency: [{ currency: 'INR', amount: 374.85 }] },
    ]);
    expect(getTransaction(db, 2)).toMatchObject({ amount: 250, trip_amount: 75.15 });
    expect(trip.transactions[1]).toMatchObject({ amount: 250, trip_amount: 75.15 });
    expect(getTransaction(db, 3)?.amount).toBe(-95);
  });

  it('rejects invalid shares without changing a previous assignment', () => {
    db.exec(`INSERT INTO transactions (id,date,account_id,type,amount) VALUES
      (1,'2032-05-01',1,'expense',-16),(2,'2032-05-02',1,'income',20)`);
    setTransactionTrip(db, 1, 1, -4);
    for (const share of [0, -16.01, 7, -1.123, Infinity, NaN]) {
      expect(() => setTransactionTrip(db, 1, 1, share)).toThrow();
    }
    expect(() => setTransactionTrip(db, 1, null, -2)).toThrow();
    expect(() => setTransactionTrip(db, 2, 1, 15)).toThrow();
    expect(getTransaction(db, 1)?.trip_amount).toBe(-4);
    expect(() => db.prepare('UPDATE transactions SET trip_amount = 1 WHERE id = 1').run()).toThrow();
  });

  it('keeps a share on repeated assignments and clears it when moved or detached', () => {
    db.exec(`INSERT INTO trips (id,name) VALUES (2,'Another journey');
      INSERT INTO transactions (id,date,account_id,type,amount) VALUES (1,'2032-05-02',1,'expense',60)`);
    setTransactionTrip(db, 1, 1, 30);
    assignTransactionsToTrip(db, 1, [1]);
    expect(getTransaction(db, 1)?.trip_amount).toBe(30);
    bulkUpdateTransactions(db, [1], { trip_id: 2 });
    expect(getTransaction(db, 1)?.trip_amount).toBeNull();
    setTransactionTrip(db, 1, 2, 30);
    setTransactionTrip(db, 1, null);
    expect(getTransaction(db, 1)?.trip_amount).toBeNull();
    setTransactionTrip(db, 1, 1, 20);
    deleteTrip(db, 1);
    expect(getTransaction(db, 1)).toMatchObject({ trip_id: null, trip_amount: null, amount: 60 });
  });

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

const report = (rates = new Map<string, number>()) => getTripReport(db, { rates, fromMonth: null }).trips;

describe('trip euro report', () => {
  it('converts only billed shares at their own rates and leaves each book unchanged', () => {
    db.exec(`
      UPDATE trips SET start_date='2032-05-01', end_date='2032-05-03';
      INSERT INTO transactions (id,date,account_id,type,amount,trip_id,category,fx_amount,fx_currency)
      VALUES (1,'2032-05-01',1,'expense',-60,1,'Transport',-7500,'INR'),
             (2,'2032-05-02',2,'expense',-900,1,'Food',NULL,NULL),
             (3,'2032-05-03',2,'expense',800,1,'Reimbursement',NULL,NULL),
             (4,'2032-05-04',1,'expense',10,1,'Food',NULL,NULL),
             (5,'2032-05-08',2,'income',900,1,NULL,NULL,NULL),
             (6,'2032-05-08',1,'transfer',50,1,NULL,NULL,NULL),
             (7,'2032-05-08',1,'expense',-55,1,'Other',NULL,NULL);
      UPDATE transactions SET deleted_at='2032-05-09' WHERE id=7;`);
    setTransactionTrip(db, 3, 1, 200);
    const rates = new Map([['2032-04-30', 90], ['2032-05-03', 100]]);
    const [trip] = report(rates);
    expect(trip).toMatchObject({ netEur: 58, days: 3, net: 50, perDayEur: 19.3333333333 });
    expect(trip.transactions[1].euro).toEqual({ amount: -10, rate: { date: '2032-04-30', inrPerEuro: 90 } });
    expect(trip.transactions[2].euro?.amount).toBe(2);
    expect(trip.byAccountCurrency.map(c => c.total)).toEqual([50, 700]);
    expect(report()[0].netEur).toBeNull();
    expect(getTransaction(db, 3)?.amount).toBe(800);
  });

  it('keeps sub-cent precision across trips and refuses stale or future rates', () => {
    db.exec(`INSERT INTO trips (id,name) VALUES (2,'Second visit');
      INSERT INTO transactions (id,date,account_id,type,amount) VALUES (1,'2032-05-06',2,'expense',-5);
      INSERT INTO trip_splits (transaction_id,trip_id,amount) VALUES (1,1,-1),(1,2,-1);`);
    const trips = report(new Map([['2032-05-01', 60]]));
    expect(totalTripCost(trips)).toBeCloseTo(2/60, 9);
    expect(totalTripCost(report(new Map([['2032-04-30', 120], ['2032-05-07', 60]])))).toBeNull();
  });

  function setupHold() {
    db.exec(`UPDATE trips SET start_date='2032-05-02', end_date='2032-05-03';
      INSERT INTO transactions (id,date,account_id,type,category,amount,trip_id) VALUES
        (1,'2032-05-01',1,'expense','Reimbursement',25,1);
      INSERT INTO card_authorizations (id,account_id,date,amount,description,observed_on,source_key,trip_id) VALUES
        (1,1,'2032-05-01',-55.01,'Coach','2032-05-01','hold',1),
        (2,1,'2032-05-01',-55.01,'Coach','2032-05-01','other',NULL);`);
  }

  it('includes only the linked hold, then counts the actual posting once', () => {
    setupHold();
    importAll(db, exportAll(db, 'test'));
    expect(report()[0]).toMatchObject({ net: -25, netEur: 30.01, perDayEur: 15.005, count: 1 });
    expect(report()[0].pending).toHaveLength(1);
    db.exec(`INSERT INTO transactions (id,date,account_id,type,amount) VALUES (2,'2032-05-03',1,'expense',-54);
      UPDATE card_authorizations SET status='posted',posted_transaction_id=2 WHERE id=1;`);
    expect(report()[0]).toMatchObject({ net: 29, netEur: 29, count: 2, pending: [] });
    expect(getTransaction(db, 2)?.trip_id).toBe(1);
    removeTripAssignment(db, 1, 2);
    db.exec("UPDATE card_authorizations SET status='posted' WHERE id=1");
    expect(getTransaction(db, 2)?.trip_id).toBeNull();
  });

  it('drops released holds and leaves the original authorizations intact on trip deletion', () => {
    setupHold();
    db.exec("UPDATE card_authorizations SET status='released' WHERE id=1");
    expect(report()[0]).toMatchObject({ netEur: -25, pending: [] });
    deleteTrip(db, 1);
    expect(db.prepare('SELECT trip_id, amount FROM card_authorizations WHERE id=1').get())
      .toEqual({ trip_id: null, amount: -55.01 });
  });

  it('respects existing assignments and splits when a posting is linked', () => {
    setupHold();
    db.exec(`INSERT INTO trips (id,name) VALUES (2,'Second visit');
      INSERT INTO transactions (id,date,account_id,type,amount,trip_id) VALUES
        (2,'2032-05-03',1,'expense',-54,2),(3,'2032-05-03',1,'expense',-53,NULL);
      INSERT INTO trip_splits (transaction_id,trip_id,amount) VALUES (3,2,-7);
      UPDATE card_authorizations SET trip_id=1,status='posted',posted_transaction_id=id+1;`);
    expect(report().find(t => t.id === 1)?.netEur).toBe(-25);
    expect(report().find(t => t.id === 2)?.netEur).toBe(61);
  });
});
