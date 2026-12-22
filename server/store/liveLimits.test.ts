import { expect, it } from 'vitest';
import { join } from 'node:path';
import { liveLimits } from '../../shared/limits';
import { prepare } from '../../shared/simulation';
import { demoProfile, type PaydayProfile } from '../../shared/payday';
import { useTestDatabase } from '../testDb';
import { openDatabase, type Db } from '../db';
import { externalRevision } from './core';
import { importTransactions } from './data';
import { getOutlook } from './explore';

let db: Db, directory: string;
useTestDatabase((database, dir) => {
  db = database;
  directory = dir;
  db.exec(`
    INSERT INTO accounts (id,name,type,book,currency,credit_limit,cycle_day,data_through) VALUES
      (1,'Checking','current','EU','EUR',NULL,NULL,'2034-05-10'),
      (2,'Travel card','credit_card','EU','EUR',2500,24,'2034-05-10'),
      (3,'Local','savings','IN','INR',NULL,NULL,'2034-05-10');
    INSERT INTO transactions (date,account_id,type,amount,description,category) VALUES
      ('2034-04-22',1,'income',1500,'Salary','Salary'),
      ('2034-04-26',1,'transfer',-1200,'Card sweep',NULL),
      ('2034-05-02',1,'expense',-1100,'Rent','Housing'),
      ('2034-05-02',2,'expense',-900,'Shops','Shopping');
  `);
});
const profile: PaydayProfile = {
  ...demoProfile,
  overdraft: 100000,
  usualPayday: 22,
  target: 20000,
  nextTarget: 99900,
  initialPlanDate: '2034-05-10',
  bills: [{ label: 'Rent', contains: ['rent'], amount: 110000 }],
};
function read() {
  const source = getOutlook(db, profile)!;
  return { source, p: liveLimits(prepare(source)) };
}

it('recomputes both limits and the transfer after imports, corrections, refunds and deletions', () => {
  const row = { date: '2034-05-10', amount: -15, description: 'Market' };
  const upload = (dryRun = false) => importTransactions(db, 2, 'expense', [row], { dryRun });
  const baseline = { spend: 20000, debit: 110000, transfer: 50000, secondCap: 100000 };
  expect(read().p).toMatchObject(baseline);
  upload(true);
  expect(read().p).toMatchObject(baseline);
  expect(upload().imported).toBe(1);
  expect(upload().skipped).toBe(1);
  expect(read().p).toMatchObject({ ...baseline, spend: 18500 });
  importTransactions(db, 2, 'expense', [{ ...row, amount: 7, description: 'Market refund' }]);
  expect(read().p).toMatchObject({ ...baseline, spend: 19200 });
  importTransactions(db, 1, 'expense', [{ ...row, amount: -25 }]);
  expect(read().p).toMatchObject({ spend: 19200, transfer: 52500, secondCap: 97500 });
  db.exec("UPDATE transactions SET amount=-45 WHERE description='Market' AND account_id=1");
  expect(read().p.transfer).toBe(54500);
  db.exec("UPDATE transactions SET deleted_at='2034-05-10' WHERE description='Market' AND account_id=1");
  expect(read().p).toMatchObject({ ...baseline, spend: 19200 });
  importTransactions(db, 3, 'expense', [{ ...row, date: '2034-07-23', amount: -600 }]);
  expect(read().source.asOf).toBe('2034-05-10');
});

it('replaces a linked hold once and recognizes an imported salary category before the sweep', () => {
  db.exec(`INSERT INTO card_authorizations (account_id,date,amount,description,observed_on,source_key)
    VALUES (2,'2034-05-12',-45,'Card hold','2034-05-12','hold-1')`);
  expect(read().p).toMatchObject({ spend: 15500, transfer: 50000 });
  importTransactions(db, 2, 'expense', [{ date: '2034-05-13', amount: -44.99, description: 'Payment' }]);
  db.exec(`UPDATE card_authorizations SET status='posted',posted_transaction_id=
    (SELECT id FROM transactions WHERE description='Payment') WHERE source_key='hold-1'`);
  expect(read().p).toMatchObject({ spend: 15501, transfer: 50000 });
  importTransactions(db, 1, 'income', [
    { date: '2034-05-22', amount: 1500, description: 'Studio', category: 'Salary' },
  ]);
  const { source, p } = read();
  expect(source.salaryReceived).toBe(true);
  expect(p).toMatchObject({ transfer: 50000, secondCap: 100000 });
});

it('detects an external same-date correction without relying on the latest transaction date', async () => {
  if (db.driver !== 'better-sqlite3') return;
  const before = externalRevision(db);
  const external = (await openDatabase(join(directory, 'test.sqlite'))).db;
  try {
    external.exec("UPDATE transactions SET amount=-905 WHERE description='Shops'");
  } finally {
    external.close();
  }
  expect(externalRevision(db)).not.toBe(before);
  expect(read().source.asOf).toBe('2034-05-10');
  expect(read().p.transfer).toBe(50500);
});
