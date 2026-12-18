import { describe, expect, it } from 'vitest';
import type { Db } from '../db';
import { useTestDatabase } from '../testDb';
import { createAccount, updateAccount, getAccounts, getAccountsWithBalances, getBalanceChecks, getCardAuthorizations } from './accounts';
import { getDashboard, getMonthlyHistory, getSummary } from './analytics';
import { seedIfEmpty } from '../seed';
import { paydayDefaults } from '../../shared/payday';
import { getTransactions, lastCompleteMonth } from './core';
import { getIndiaOverview } from './india';
import { exportAll, importAll } from './data';

let db: Db;
useTestDatabase(database => {
  db = database;
});

describe('forecast data on a fresh checkout', () => {
  it('can open both views using the demo ledger and never changes an existing account', () => {
    expect(seedIfEmpty(db)).toBe(true);
    const accounts = getAccountsWithBalances(db);
    expect(paydayDefaults(accounts, getTransactions(db))?.plan.cardLimit).toBe(437500);
    expect(getMonthlyHistory(db).rows.at(-1)?.closing).toBe(getSummary(db).net_liquid_position);
    db.prepare("UPDATE accounts SET credit_limit=600 WHERE name='Travel card'").run();
    expect(seedIfEmpty(db)).toBe(false);
    expect(getAccounts(db).find(a => a.name === 'Travel card')?.credit_limit).toBe(600);
  });
});

describe('balance checkpoints across books', () => {
  it('preserves an earlier same-day snapshot without changing a later-evidenced purchase date', () => {
    db.prepare("INSERT INTO accounts (id,name,type,opening_balance) VALUES (1,'Card','credit_card',-100)").run();
    db.prepare("INSERT INTO balance_checks (id,account_id,date,stated_balance) VALUES (1,1,'2032-05-15',-100),(2,1,'2032-05-20',-145)").run();
    db.prepare("INSERT INTO transactions (id,date,account_id,type,amount) VALUES (1,'2032-05-15',1,'transfer',-45)").run();
    db.prepare("INSERT INTO balance_check_exclusions VALUES (1,1,'Recorded after the first balance check')").run();

    expect(getBalanceChecks(db).map(c => [c.date,c.ledger_balance,c.drift])).toEqual([
      ['2032-05-20',-145,0], ['2032-05-15',-100,0],
    ]);
    expect(getAccountsWithBalances(db)[0].balance).toBe(-145);
    expect(getTransactions(db)[0].date).toBe('2032-05-15');
    expect(getCardAuthorizations(db)).toEqual([]);
    const backup = exportAll(db,'2032-05-20');
    importAll(db,backup);
    expect(exportAll(db,'2032-05-20')).toEqual(backup);
    expect(getBalanceChecks(db).every(c => c.drift === 0)).toBe(true);
    db.prepare('DELETE FROM balance_checks WHERE id=1').run();
    expect(db.prepare('SELECT * FROM balance_check_exclusions').all()).toEqual([]);
  });

  it('shows debit-card holds separately without treating them as posted spending or credit-card debt', () => {
    db.prepare("INSERT INTO accounts (id,name,type,opening_balance) VALUES (1,'Current','current',100)").run();
    db.prepare("INSERT INTO transactions (date,account_id,type,amount) VALUES ('2032-05-18',1,'expense',-10)").run();
    db.prepare("INSERT INTO card_authorizations (account_id,date,amount,description,observed_on,source_key) VALUES (1,'2032-05-20',-6.75,'Example authorization','2032-05-20','debit-hold')").run();
    db.prepare("INSERT INTO balance_checks (account_id,date,stated_balance) VALUES (1,'2032-05-20',90)").run();

    expect(getAccountsWithBalances(db)[0]).toMatchObject({
      balance: 90, pending_balance: -6.75, balance_including_pending: 83.25, pending_as_of: '2032-05-20',
    });
    expect(getTransactions(db)).toHaveLength(1);
    expect(getSummary(db)).toMatchObject({ available_cash: 90, credit_cards: [] });
    expect(getBalanceChecks(db)[0]).toMatchObject({ ledger_balance: 90, drift: 0 });
    expect(getCardAuthorizations(db)).toEqual([]);
  });

  it('preserves a posted-balance checkpoint when an older pending purchase later settles', () => {
    db.prepare("INSERT INTO accounts (id,name,type,opening_balance) VALUES (1,'Card','credit_card',-100)").run();
    db.prepare("INSERT INTO transactions (id,date,account_id,type,amount) VALUES (1,'2032-05-09',1,'expense',-5)").run();
    db.prepare("INSERT INTO card_authorizations (account_id,date,amount,description,observed_on,source_key) VALUES (1,'2032-05-09',-20,'Pending purchase','2032-05-10','pending-purchase')").run();
    db.prepare("INSERT INTO balance_checks (account_id,date,stated_balance) VALUES (1,'2032-05-10',-105)").run();
    expect(getBalanceChecks(db)[0]).toMatchObject({ ledger_balance: -105, drift: 0 });
    expect(getAccountsWithBalances(db)[0]).toMatchObject({ balance: -105, pending_balance: -20, balance_including_pending: -125 });

    // Settlement keeps the original purchase date.
    db.prepare("INSERT INTO transactions (id,date,account_id,type,amount) VALUES (2,'2032-05-09',1,'expense',-20)").run();
    db.prepare("UPDATE card_authorizations SET status='posted',posted_transaction_id=2 WHERE source_key='pending-purchase'").run();
    expect(getCardAuthorizations(db)).toEqual([]);
    expect(getCardAuthorizations(db, true)).toMatchObject([{ status: 'posted', posted_transaction_id: 2 }]);
    db.prepare("INSERT INTO balance_checks (account_id,date,stated_balance) VALUES (1,'2032-05-15',-125)").run();
    expect(getBalanceChecks(db).map(c => ({ date: c.date, ledger_balance: c.ledger_balance, drift: c.drift }))).toEqual([
      { date: '2032-05-15', ledger_balance: -125, drift: 0 },
      { date: '2032-05-10', ledger_balance: -105, drift: 0 },
    ]);
    expect(getAccountsWithBalances(db)[0]).toMatchObject({ balance: -125, pending_balance: 0, balance_including_pending: -125 });
  });

  it('includes each account opening balance while keeping euro account lists separate', () => {
    db.prepare("INSERT INTO accounts (id,name,type,currency,opening_balance,book) VALUES (1,'Euro account','current','EUR',100,'EU'),(2,'Rupee account','current','INR',220,'IN')").run();
    db.prepare("INSERT INTO transactions (date,account_id,type,amount) VALUES ('2032-04-30',1,'expense',-25),('2032-04-30',2,'income',1000),('2032-05-01',2,'expense',-40)").run();
    db.prepare("INSERT INTO transactions (date,account_id,type,amount,deleted_at) VALUES ('2032-04-29',2,'expense',-50,'2032-04-30')").run();
    db.prepare("INSERT INTO balance_checks (account_id,date,stated_balance) VALUES (1,'2032-04-30',75),(2,'2032-04-30',1220),(2,'2032-05-01',1180)").run();

    expect(getAccounts(db).map(a => a.id)).toEqual([1]);
    expect(getBalanceChecks(db).map(c => ({
      account_id: c.account_id, date: c.date, ledger_balance: c.ledger_balance, drift: c.drift,
    }))).toEqual([
      { account_id: 2, date: '2032-05-01', ledger_balance: 1180, drift: 0 },
      { account_id: 2, date: '2032-04-30', ledger_balance: 1220, drift: 0 },
      { account_id: 1, date: '2032-04-30', ledger_balance: 75, drift: 0 },
    ]);
  });

  it('supports savings in account edits, cash totals and reporting dates', () => {
    const savings = createAccount(db, { name: 'Savings', type: 'savings', opening_balance: 200, liquid: 1 });
    const current = createAccount(db, { name: 'Current', type: 'current', opening_balance: 100, liquid: 1 });
    db.prepare("INSERT INTO transactions (date,account_id,type,amount) VALUES ('2032-04-30',?,'income',50),('2032-05-30',?,'income',10)").run(savings.id, current.id);
    updateAccount(db, current.id, { type: 'savings' });
    expect(getAccounts(db).map(a => a.type)).toEqual(['savings', 'savings']);
    expect(getSummary(db).available_cash).toBe(360);
    expect(getSummary(db).net_liquid_position).toBe(360);
    expect(lastCompleteMonth(getAccounts(db), getTransactions(db))).toBe('2032-04');
  });

  it('keeps net refunds in the dashboard breakdown so it reconciles to the total', () => {
    db.prepare(`INSERT INTO accounts (id,name,type,book) VALUES
      (1,'Current','current','EU'), (2,'Savings','savings','IN')`).run();
    db.prepare(`INSERT INTO transactions (date,account_id,type,amount,category) VALUES
      ('2032-04-04',1,'expense',-92,'Groceries'), ('2032-04-05',1,'expense',-14,'Gear'),
      ('2032-04-06',1,'expense',31,'Gear'), ('2032-04-08',2,'expense',-80,'Gear'),
      ('2032-04-09',1,'income',66,'Other'), ('2032-04-10',1,'expense',-25,NULL)`).run();
    const result = getDashboard(db, '2032-04');
    expect(result.spending_by_category).toEqual([
      { category: 'Groceries', amount: 92 }, { category: 'Uncategorized', amount: 25 }, { category: 'Gear', amount: -17 },
    ]);
    expect(result.spending_by_category.reduce((n, c) => n + c.amount, 0)).toBe(result.this_month.spending);
  });

  it('charts partial months while keeping the default detail month fully covered', () => {
    db.prepare(`INSERT INTO accounts (id,name,type,data_through) VALUES
      (1,'Current','current','2032-06-12'), (2,'Quiet','current','2032-05-31')`).run();
    db.prepare(`INSERT INTO transactions (date,account_id,type,amount) VALUES
      ('2032-05-11',2,'expense',-10), ('2032-05-27',1,'income',100), ('2032-06-11',1,'expense',-25)`).run();

    const dashboard = getDashboard(db);
    expect(dashboard.month).toBe('2032-05');
    expect(dashboard.series).toHaveLength(12);
    expect(dashboard.series.slice(-2)).toMatchObject([
      { month: '2032-05', income: 100, spending: 10, partial: false },
      { month: '2032-06', income: 0, spending: 25, partial: true },
    ]);
    expect(getDashboard(db, '2032-06')).toMatchObject({ month: '2032-06' });
    expect(getDashboard(db, '2032-05').series.at(-1)?.month).toBe('2032-05');

    db.prepare("UPDATE accounts SET data_through='2032-05-30' WHERE id=2").run();
    expect(getDashboard(db).month).toBe('2032-04');

    db.prepare("UPDATE accounts SET data_through='2032-06-30'").run();
    expect(getDashboard(db).series.at(-1)).toMatchObject({ month: '2032-06', partial: false });
  });

  it('keeps confirmed coverage separate from activity and preserves it through edits and backups', () => {
    db.prepare("INSERT INTO accounts (id,name,type,book,data_through,coverage_note) VALUES (1,'Euro account','current','EU','2032-05-10','User confirmation'),(2,'Inactive savings','savings','IN','2032-05-10','Dormant test account')").run();
    db.prepare("INSERT INTO transactions (date,account_id,type,amount) VALUES ('2032-05-05',1,'income',100),('2032-01-02',2,'income',1)").run();
    updateAccount(db, 1, { name: 'Renamed account' });
    const backup = exportAll(db, '2032-05-10');
    importAll(db, backup);

    expect(getAccountsWithBalances(db)[0]).toMatchObject({
      name: 'Renamed account', data_through: '2032-05-10', coverage_note: 'User confirmation', last_txn_date: '2032-05-05', balance: 100,
    });
    expect(getIndiaOverview(db).accounts[0]).toMatchObject({
      data_through: '2032-05-10', lastTxnDate: '2032-01-02', balance: 1, lastBalanceCheck: null,
    });
    // Restoring an older export must not invent confirmed coverage.
    for (const account of backup.tables.accounts) {
      delete account.data_through;
      delete account.coverage_note;
    }
    importAll(db, backup);
    expect(getAccountsWithBalances(db)[0]).toMatchObject({ data_through: null, last_txn_date: '2032-05-05', balance: 100 });
  });
});

describe('statement cycle day', () => {
  it('saves and clears a card day independently of its name', () => {
    const card = createAccount(db, { name: 'Example', type: 'credit_card', cycle_day: 31 });
    expect(card.cycle_day).toBe(31);
    expect(updateAccount(db, card.id, { name: 'Renamed' }).cycle_day).toBe(31);
    expect(updateAccount(db, card.id, { cycle_day: 12 }).cycle_day).toBe(12);
    expect(updateAccount(db, card.id, { cycle_day: null }).cycle_day).toBeNull();
    expect(() => updateAccount(db, card.id, { cycle_day: 32 })).toThrow(/cycle day/i);
    expect(() => createAccount(db, { type: 'credit_card', cycle_day: 2.5 })).toThrow(/cycle day/i);
  });
});
