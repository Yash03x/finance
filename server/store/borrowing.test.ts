import { describe, expect, it } from 'vitest';
import type { Db } from '../db';
import { useTestDatabase } from '../testDb';
import { createAccount, getAccounts, updateAccount } from './accounts';
import { getSummary } from './analytics';
import { getNetWorth } from './holdings';
import { exportAll, importAll } from './data';
import { getTransactions } from './core';
import { monthlySummary } from '../../shared/calc';
import { detectCashAdvances } from '../../shared/analysis';

let db: Db;
useTestDatabase(database => {
  db = database;
});

describe('loan and Installment loan balances', () => {
  it('records a financed purchase once, keeps cash available, and reduces debt on repayment', () => {
    const cash = createAccount(db, { name: 'Sample wallet', type: 'wallet', liquid: 1, opening_balance: 1000 });
    const debt = createAccount(db, { name: 'Installment loan', type: 'wallet', is_liability: 1, liquid: 1 });
    db.prepare("INSERT INTO transactions (date,account_id,type,amount) VALUES ('2032-04-07',?,'expense',-125.75)").run(debt.id);
    expect(getSummary(db)).toMatchObject({ available_cash: 1000, safety_net: 1000, net_liquid_position: 874.25, owed_on_cards: 0,
      borrowing_accounts: [{ id: debt.id, name: 'Installment loan', owed: 125.75 }] });
    expect(getNetWorth(db).total_net_worth).toBe(874.25);
    db.prepare("INSERT INTO transactions (date,account_id,type,amount,transfer_group_id) VALUES ('2032-05-07',?,'transfer',-125.75,'repayment')").run(cash.id);
    db.prepare("INSERT INTO transactions (date,account_id,type,amount,transfer_group_id) VALUES ('2032-05-07',?,'transfer',125.75,'repayment')").run(debt.id);
    expect(getSummary(db)).toMatchObject({ available_cash: 874.25, net_liquid_position: 874.25,
      borrowing_accounts: [] });
    expect(monthlySummary(getTransactions(db)).spending).toBe(125.75);
    expect(monthlySummary(getTransactions(db), '2032-05').spending).toBe(0);
  });

  it('preserves the liability flag on edits and backup restoration', () => {
    const debt = createAccount(db, { name: 'Installment loan', type: 'wallet', is_liability: 1, liquid: 1 });
    expect(updateAccount(db, debt.id, { notes: 'Confirmed unpaid' }).is_liability).toBe(1);
    const backup = exportAll(db, '2032-05-10');
    importAll(db, backup);
    expect(exportAll(db, '2032-05-10')).toEqual(backup);
    expect(updateAccount(db, debt.id, { type: 'current' }).is_liability).toBe(0);
  });

  it('does not count a card-funded loan repayment as a cash-wallet top-up', () => {
    const card = createAccount(db, { name: 'Card', type: 'credit_card', liquid: 1 });
    const debt = createAccount(db, { name: 'Installment loan', type: 'wallet', is_liability: 1, liquid: 1 });
    db.prepare("INSERT INTO transactions (date,account_id,type,amount,transfer_group_id) VALUES ('2032-05-07',?,'transfer',-50,'repayment')").run(card.id);
    db.prepare("INSERT INTO transactions (date,account_id,type,amount,transfer_group_id) VALUES ('2032-05-07',?,'transfer',50,'repayment')").run(debt.id);
    expect(detectCashAdvances(getTransactions(db), getAccounts(db))).toEqual([]);
  });
});
