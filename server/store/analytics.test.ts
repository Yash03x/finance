import { afterEach, expect, it, vi } from 'vitest';
import type { Db } from '../db';
import { useTestDatabase } from '../testDb';
import { parseAnalyticsProfile } from '../analyticsProfile';
import {
  forceRecurring, getCashflow, getCombinedSpending, getFinancingCosts, getOverview,
  getRecurring, getRunway, getTrends, getUpcoming, getYearlySummary, ignoreRecurring, unforceRecurring,
} from './analytics';

let db: Db;
useTestDatabase(database => {
  db = database;
  db.exec("INSERT INTO accounts (id,name,type,data_through) VALUES (1,'Current','current','2026-03-05')");
});
afterEach(() => {
  vi.useRealTimers();
});

it('applies recurring overrides to both projections while measuring lapsed bills against today', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const now = '2026-12-01T00:00:00Z';
  vi.setSystemTime(new Date(now));
  db.exec(`INSERT INTO transactions (date,account_id,type,amount,counterparty) VALUES
    ('2026-01-05',1,'expense',-20,'Example Studio'), ('2026-02-05',1,'expense',-20,'Example Studio')`);

  expect(getRecurring(db).candidates).toMatchObject([{ key: 'example studio' }]);
  ignoreRecurring(db, 'example studio', null, now);
  expect(getRecurring(db).hidden).toMatchObject([{ key: 'example studio' }]);
  forceRecurring(db, 'example studio', null, now);
  expect(getRecurring(db)).toMatchObject({
    groups: [{ key: 'example studio', forced: true, lapsed: true }], candidates: [], hidden: [], summary: { count: 0 },
  });
  const profile = parseAnalyticsProfile({ recurringLabels: { 'example studio': 'Studio subscription' } });
  const bill = { label: 'Studio subscription', amount: 20 };
  expect(getRunway(db).fixedItems).toMatchObject([{ label: 'Example Studio' }]);
  expect(getRunway(db, profile).fixedItems).toMatchObject([bill]);
  expect(getUpcoming(db, profile)).toEqual([{ ...bill, date: '2026-03-08', source: 'recurring' }]);

  ignoreRecurring(db, 'example studio', null, now);
  expect(getRunway(db).fixedItems).toEqual([]);
  expect(getUpcoming(db)).toEqual([]);
  unforceRecurring(db, 'example studio');
  expect(getRecurring(db).groups).toEqual([]);
});

it('caps monthly reports at confirmed coverage while retaining live totals and separate books', () => {
  db.exec(`INSERT INTO accounts (id,name,type,book,currency,liquid) VALUES
    (2,'External','external','EU','EUR',0), (3,'Current INR','current','IN','INR',1);
    INSERT INTO fx_rates (month,eur_inr) VALUES ('2026-01',100);
    INSERT INTO transactions (date,account_id,type,amount,category) VALUES
      ('2026-02-01',1,'income',1000,NULL), ('2026-02-02',1,'expense',-40,'Groceries'),
      ('2026-02-03',1,'expense',10,'Groceries'), ('2026-02-04',1,'expense',-2,'Bank/Card Fees'),
      ('2026-02-05',1,'transfer',-50,NULL), ('2026-02-05',2,'transfer',50,NULL),
      ('2026-02-06',3,'expense',-300,'Groceries'), ('2026-02-06',3,'expense',-500,'Family Support'),
      ('2026-03-01',1,'expense',-80,'Interest Paid')`);

  expect(getCashflow(db).totals).toEqual({ income: 1000, spending: 32, india: 50, netFlow: 918 });
  expect(getFinancingCosts(db).totals).toEqual({ interest: 0, cardFees: 2, remitFees: 0, all: 2 });
  expect(getRunway(db)).toMatchObject({ salary: 1000, medianSpend: 32, currentNetLiquid: 838 });
  expect(getOverview(db)).toMatchObject({ monthIsPartial: true, month: { spending: 80 }, allTime: { spending: 32 } });
  expect(getTrends(db)).toMatchObject({ months: ['2026-02'], netWorth: [
    { month: '2026-02', netLiquid: 918 }, { month: '2026-03', netLiquid: 838 },
  ] });
  expect(getYearlySummary(db)).toMatchObject([{ year: '2026', income: 1000, spending: 112, net: 888 }]);
  expect(getCombinedSpending(db).totals).toEqual({ germany: 32, indiaOwn: 3, indiaFamily: 5, consumption: 35, total: 40 });
});

it('uses literal merchant text and matches installment amounts only for configured plans', () => {
  db.exec(`INSERT INTO transactions (date,account_id,type,amount,description) VALUES
    ('2026-01-03',1,'expense',-16,'Sample.Shop*order'), ('2026-01-05',1,'expense',-16,'SampleXShop'),
    ('2026-01-06',1,'expense',-12,'Sample.Shop*other'), ('2026-01-07',1,'transfer',-16,'Sample.Shop*order')`);
  expect(getRunway(db)).toMatchObject({ indiaAssumed: 0, bnplLoans: [], bnplTotal: 0 });

  const profile = parseAnalyticsProfile({
    indiaAssumed: 25,
    installments: [
      { label: 'Example plan', via: 'Direct debit', merchantContains: ['sample.shop*'], term: 4, monthly: 16, total: 64 },
    ],
  });
  expect(getRunway(db, profile)).toMatchObject({
    indiaAssumed: 25,
    payoffNet: -25,
    bnplLoans: [{ monthly: 16, outstanding: 48, monthsLeft: 3, payoffMonth: '2026-04' }],
  });
});

it('projects a full card payment only when the account is configured for it', () => {
  db.exec(`INSERT INTO accounts (id,name,type,cycle_day) VALUES (2,'Example Card','credit_card',14);
    INSERT INTO transactions (date,account_id,type,amount) VALUES ('2026-02-01',2,'expense',-23)`);
  expect(getUpcoming(db)).toEqual([]);
  const profile = parseAnalyticsProfile({ sweepCard: 'Example Card' });
  expect(getUpcoming(db, profile)).toMatchObject([{ date: '2026-02-14', source: 'sweep', amount: 23 }]);
});

it('rejects invalid numbers and empty merchant matchers', () => {
  expect(() => parseAnalyticsProfile({ indiaAssumed: -1 })).toThrow();
  expect(() => parseAnalyticsProfile({ statementWrapWidth: 0 })).toThrow();
  expect(() => parseAnalyticsProfile({ installments: [{ merchantContains: [] }] })).toThrow();
});
