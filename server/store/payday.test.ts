import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { demoProfile } from '../../shared/payday';
import type { Db } from '../db';
import { useTestDatabase } from '../testDb';
import { seedIfEmpty } from '../seed';
import { getPaydayForecast, loadPaydayProfile } from './payday';

let db: Db, file: string;
useTestDatabase((database, directory) => {
  db = database;
  file = join(directory, 'payday.local.json');
});

it('works from a fresh demo and reads updates to local settings', () => {
  seedIfEmpty(db);
  expect(getPaydayForecast(db, loadPaydayProfile(file))?.plan.overdraft).toBe(0);
  writeFileSync(file, JSON.stringify({ ...demoProfile, overdraft: 12345 }));
  expect(getPaydayForecast(db, loadPaydayProfile(file))?.plan.overdraft).toBe(12345);
});

it('rejects invalid cents and ambiguous bill labels', () => {
  for (const patch of [{ target: 3.14 }, { nextTarget: -1 }, { bills: [...demoProfile.bills, ...demoProfile.bills] }]) {
    writeFileSync(file, JSON.stringify({ ...demoProfile, ...patch }));
    expect(() => loadPaydayProfile(file)).toThrow('payday settings');
  }
});

it('validates monthly renewal days and the usual payday', () => {
  const bill = { label: 'Music', contains: ['melody'], amount: 700, subscriptionDay: 15 };
  for (const patch of [{ usualPayday: 0 }, { usualPayday: 31.5 }, { bills: [{ ...bill, subscriptionDay: 32 }] },
    { bills: [{ ...bill, afterPay: true }] }, { bills: [{ ...bill, amount: 0 }] },
    { bills: [{ ...bill, onCard: 'yes' }] }, { bills: [{ ...bill, subscriptionDay: undefined, onCard: true }] },
    { bills: [{ ...bill, wallet: 'Checking' }] }, { bills: [{ ...bill, wallet: 'Pocket', onCard: true }] },
    { bills: [{ ...bill, cardTopUpMonth: '2032-01' }] },
    { bills: [{ ...bill, wallet: 'Pocket', cardTopUpMonth: '2032-13' }] },
    { bills: [{ ...bill, wallet: 'Pocket', cardTopUpMonth: '2032-01', from: '2032-02' }] },
    { bills: [{ ...bill, from: '2032-13' }] }, { bills: [{ ...bill, from: '2032-02', through: '2032-01' }] }]) {
    writeFileSync(file, JSON.stringify({ ...demoProfile, ...patch }));
    expect(() => loadPaydayProfile(file)).toThrow('payday settings');
  }
});

it('matches wallet holds without reserving or spending the same funds twice', () => {
  db.prepare(`INSERT INTO accounts (id,name,type,book,currency,credit_limit,data_through) VALUES
    (1,'Checking','current','EU','EUR',NULL,'2032-04-12'),
    (2,'Travel card','credit_card','EU','EUR',900,'2032-04-12'),
    (3,'Pocket','wallet','EU','EUR',NULL,'2032-04-12')`).run();
  const bill = { label: 'Music', amount: 700, contains: ['melody'], subscriptionDay: 10, wallet: 'Pocket' };
  const settings = { ...demoProfile, bills: [bill] };
  expect(() => getPaydayForecast(db, { ...settings, bills: [{ ...bill, wallet: 'Unknown' }] })).toThrow('wallet names');
  db.prepare(`INSERT INTO card_authorizations (account_id,date,amount,description,observed_on,source_key)
    VALUES (3,'2032-04-10',-7,'Melody','2032-04-11','music')`).run();
  const p = getPaydayForecast(db, settings)!.plan;
  expect(p.first.beforePay).not.toHaveProperty('Music');
  expect(p.second.beforePay.Music).toBe(700);
});

it('honours checking holds and excludes deleted payments and the rupee book', () => {
  db.prepare(`INSERT INTO accounts (id,name,type,book,currency,credit_limit,data_through) VALUES
    (1,'Checking','current','EU','EUR',NULL,'2032-04-12'),
    (2,'Travel card','credit_card','EU','EUR',900,'2032-04-12'),
    (3,'Wallet','current','IN','INR',NULL,'2032-04-12')`).run();
  db.prepare(`INSERT INTO transactions (date,account_id,type,amount,description,deleted_at) VALUES
    ('2032-04-10',1,'expense',-7,'Melody','2032-04-11'),
    ('2032-04-10',3,'expense',-7,'Melody',NULL)`).run();
  const settings = { ...demoProfile, bills: [{ label: 'Music', amount: 700, contains: ['melody'], subscriptionDay: 10 }] };
  expect(getPaydayForecast(db, settings)?.plan.first.beforePay.Music).toBe(700);
  db.prepare(`INSERT INTO card_authorizations (account_id,date,amount,description,observed_on,source_key)
    VALUES (1,'2032-04-10',-7,'Melody','2032-04-11','music')`).run();
  const updated = getPaydayForecast(db, settings)!.plan;
  expect(updated.current).toBe(-700);
  expect(updated.first.beforePay).not.toHaveProperty('Music');
});

it('preserves custom fixed costs and rejects labels reserved by automatic bills', () => {
  seedIfEmpty(db);
  for (const label of ['Overdraft interest', 'Backup minimum', 'Other fixed costs']) {
    const bills = [{ label, amount: 1499, contains: ['Example subscription'] }];
    writeFileSync(file, JSON.stringify({ ...demoProfile, otherCard: 'Backup', bills }));
    if (label === 'Other fixed costs') {
      const result = getPaydayForecast(db, loadPaydayProfile(file));
      expect(result?.plan.first.beforePay[label]).toBe(1499);
      expect(result?.plan.second.beforePay[label]).toBe(1499);
    } else {
      expect(() => loadPaydayProfile(file)).toThrow('payday settings');
    }
  }
});

it('validates optional live plan assumptions in the local profile', () => {
  const valid = { ...demoProfile, otherCard: 'Red', earlyPayment: { date: '2032-05-22', amount: 8000 },
    remitFrom: '2032-06', roundPlanTo: 2500 };
  writeFileSync(file, JSON.stringify(valid));
  expect(loadPaydayProfile(file)).toEqual(valid);
  for (const patch of [{ otherCard: undefined }, { earlyPayment: null }, { earlyPayment: { date: '2032-02-31', amount: 75 } },
    { earlyPayment: { date: '2032-05-22', amount: 0.1 } }, { roundPlanTo: 0 }, { remitFrom: '2032-13' }]) {
    writeFileSync(file, JSON.stringify({ ...valid, ...patch }));
    expect(() => loadPaydayProfile(file)).toThrow('payday settings');
  }
});
