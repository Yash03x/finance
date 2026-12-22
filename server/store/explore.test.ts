import { expect, it } from 'vitest';
import { demoProfile, project, type PaydayProfile } from '../../shared/payday';
import { prepare, simulate } from '../../shared/simulation';
import { useTestDatabase } from '../testDb';
import type { Db } from '../db';
import { getEvidence, getOutlook } from './explore';
import { getMonthlyHistory } from './analytics/dashboard';

let db: Db;
useTestDatabase((database) => {
  db = database;
  db.exec(`
    INSERT INTO accounts (id,name,type,book,currency,credit_limit,data_through) VALUES
      (1,'Checking','current','EU','EUR',NULL,'2034-05-10'),
      (2,'Travel card','credit_card','EU','EUR',3500,'2034-05-10'),
      (3,'Pocket','wallet','EU','EUR',NULL,'2034-05-10'),
      (4,'Local','savings','IN','INR',NULL,'2034-05-10');
    INSERT INTO trips (id,name) VALUES (10,'Train weekend'), (11,'Art tour');
    INSERT INTO transactions (id,date,account_id,type,amount,description,category,notes) VALUES
      (1,'2034-01-01',3,'expense',-60,'Workshop','Education','Private note'),
      (2,'2034-02-01',2,'expense',-70,'Market','Groceries',NULL),
      (3,'2034-03-01',2,'expense',-22,'Corner','Dining',NULL),
      (4,'2034-04-01',2,'expense',-90,'Market','Groceries',NULL),
      (5,'2034-01-03',3,'expense',-6,'Rail','Travel',NULL),
      (6,'2034-04-25',1,'income',2500,'Company salary','Salary',NULL),
      (7,'2034-04-11',4,'expense',-4000,'Local shop','Groceries',NULL),
      (8,'2034-04-02',2,'expense',-130,'Deleted receipt','Dining',NULL),
      (9,'2034-05-01',2,'expense',-300,'Partial month purchase','Shopping',NULL);
    UPDATE transactions SET trip_id=10 WHERE id IN (1,5);
    UPDATE transactions SET deleted_at='2034-04-03' WHERE id=8;
    INSERT INTO trip_splits (transaction_id,trip_id,amount) VALUES (4,10,-10),(4,11,-25);
    INSERT INTO card_authorizations (account_id,date,amount,description,observed_on,source_key)
      VALUES (2,'2034-05-09',-45,'Card hold','2034-05-10','hold-1');
  `);
});

const profile: PaydayProfile = {
  ...demoProfile,
  usualPayday: 25,
  bills: [],
  commitments: [
    {
      label: 'Workshop balance',
      wallet: 'Pocket',
      date: '2034-06-02',
      tripId: 10,
      total: 20000,
      contains: ['workshop', 'private pattern'],
    },
  ],
};

it('keeps book amounts, allocated trip shares and pending balances distinct', () => {
  const data = getEvidence(db, profile);
  expect(data.rows).toHaveLength(8);
  expect(data.rows.find((t) => t.id === 4)).toMatchObject({ amount: -9000, trip: -3500 });
  expect(data.rows.find((t) => t.id === 7)).toMatchObject({ book: 'IN', amount: -400000 });
  expect(JSON.stringify(data)).not.toMatch(/Private note|Deleted receipt|Card hold/);
  const out = getOutlook(db, profile)!;
  expect(out.history.map((m) => m.variable)).toEqual([0, 7000, 2200, 5500]);
  expect(out.plan.cardDebt).toBe(52700);
  expect(out.pending).toBe(-4500);
  expect(out.commitments[0]).toMatchObject({ paid: 6000, remaining: 14000 });
  expect(JSON.stringify(out)).not.toMatch(/private pattern|Private note|Market|Card hold/);
  const p = project(out.plan, 0, 0);
  const run = simulate(
    prepare(out),
    { first: 0, living: 0, shopping: 0, remit: 0, extra: 0, rate: 0, plans: [] },
    2
  );
  expect(run.months.map((m) => m.debit)).toEqual([p.debit, p.nextDebit]);
  expect(run.days.flatMap((d) => d.events).filter((e) => e.kind === 'commitment')).toHaveLength(1);
  expect(getEvidence(db, profile)).toEqual(data);
});

it('marks a projection with sample data only while demo transactions are visible', () => {
  db.exec('UPDATE transactions SET is_seed=1 WHERE id=8');
  expect(getOutlook(db, profile)!.sample).toBe(false);
  db.exec('UPDATE transactions SET is_seed=1 WHERE id=2');
  expect(getEvidence(db, profile).sample).toBe(true);
  expect(getOutlook(db, profile)!.sample).toBe(true);
});

it('stops at the earliest confirmed account month and never learns from late partial activity', () => {
  db.exec("UPDATE accounts SET data_through='2034-03-28' WHERE id=3");
  expect(getEvidence(db, profile).months).toEqual(['2034-01', '2034-02']);
  db.exec('UPDATE accounts SET data_through=NULL WHERE id=3');
  db.exec("INSERT INTO transactions(date,account_id,type,amount) VALUES('2034-04-28',3,'transfer',1)");
  expect(getEvidence(db, profile).months.at(-1)).toBe('2034-03');
  expect(
    getMonthlyHistory(db)
      .rows.filter((r) => r.status === 'full')
      .at(-1)?.month
  ).toBe('2034-03');
  db.exec("UPDATE accounts SET data_through='2034-04-30' WHERE id=3");
  expect(getOutlook(db, profile)!.history.at(-1)?.month).toBe('2034-04');
});
