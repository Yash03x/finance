// Fictional demo entries. Settings can remove seeded transactions, statements,
// remittances and goals while retaining the starter accounts and categories.

import type { Db } from './db';

interface SeedTxn {
  date: string;
  account: number;
  type: 'income' | 'expense' | 'transfer';
  category?: string | null;
  description: string;
  amount: number;
  fx_amount?: number | null;
  fx_currency?: string | null;
  group?: string | null;
  cash_advance?: boolean;
  counterparty?: string | null;
}

// Account ids are assigned in insertion order below: 1..6.
const CHECKING = 1;
const TRAVEL_CARD = 2;
const SECOND_CARD = 3;
const WALLET = 4;
const REMITTANCE = 5;
const MONEY_OUT = 6;

export function seedIfEmpty(db: Db): boolean {
  const count = db.prepare('SELECT COUNT(*) AS c FROM accounts').get() as { c: number };
  if (count.c > 0) return false;

  db.transaction(() => {
    // ---- Accounts (retained after removing demo activity) ----
    const insAcct = db.prepare(
      `INSERT INTO accounts (id, name, type, currency, opening_balance, liquid, sort_order, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const accounts: [number, string, string, number, number, number, string][] = [
      [CHECKING, 'Checking', 'current', 2500, 1, 1, 'Demo current account'],
      [TRAVEL_CARD, 'Travel card', 'credit_card', -400, 1, 2, 'Demo credit card'],
      [SECOND_CARD, 'Second card', 'credit_card', -200, 1, 3, 'Second card Mastercard (high APR)'],
      [WALLET, 'Travel wallet', 'wallet', 0, 1, 4, 'Intermediary wallet (top up via a card)'],
      [REMITTANCE, 'Transfer wallet', 'wallet', 0, 1, 5, 'Used to send EUR→INR to India'],
      [MONEY_OUT, 'Money Out', 'external', 0, 0, 6, 'Sink for money that has left your euro pots'],
    ];
    for (const [id, name, type, opening, liquid, sort, notes] of accounts) {
      insAcct.run(id, name, type, 'EUR', opening, liquid, sort, notes);
    }

    // The payday planner requires a card limit. Set it only for the new demo card.
    db.prepare('UPDATE accounts SET credit_limit = 4375 WHERE id = ?').run(TRAVEL_CARD);

    // ---- Categories (persistent) ----
    const insCat = db.prepare('INSERT INTO categories (name, kind, sort_order) VALUES (?, ?, ?)');
    const cats: [string, 'income' | 'expense'][] = [
      ['Salary', 'income'],
      ['Other Income', 'income'],
      ['Rent/Housing', 'expense'],
      ['Groceries', 'expense'],
      ['Utilities', 'expense'],
      ['Transport', 'expense'],
      ['Dining', 'expense'],
      ['Subscriptions', 'expense'],
      ['Shopping', 'expense'],
      ['Health', 'expense'],
      ['Entertainment', 'expense'],
      ['Bank/Card Fees', 'expense'],
      ['Interest Paid', 'expense'],
      ['India Remittance', 'expense'],
      ['Misc', 'expense'],
    ];
    cats.forEach(([name, kind], i) => insCat.run(name, kind, i + 1));

    // ---- Transactions ----
    const txns: SeedTxn[] = [
      // ===== May 2026 =====
      { date: '2026-05-01', account: CHECKING, type: 'income', category: 'Salary', description: 'Salary — May', amount: 3200, counterparty: 'Employer GmbH' },
      { date: '2026-05-02', account: CHECKING, type: 'expense', category: 'Rent/Housing', description: 'Rent', amount: -1200, counterparty: 'Landlord' },
      { date: '2026-05-03', account: CHECKING, type: 'expense', category: 'Groceries', description: 'REWE', amount: -78.40 },
      { date: '2026-05-05', account: CHECKING, type: 'expense', category: 'Utilities', description: 'Stadtwerke (electricity)', amount: -95 },
      { date: '2026-05-06', account: TRAVEL_CARD, type: 'expense', category: 'Groceries', description: 'Edeka', amount: -52.10 },
      { date: '2026-05-07', account: TRAVEL_CARD, type: 'expense', category: 'Transport', description: 'Deutschlandticket', amount: -49 },
      { date: '2026-05-10', account: TRAVEL_CARD, type: 'expense', category: 'Dining', description: 'Restaurant', amount: -34.50 },
      { date: '2026-05-12', account: TRAVEL_CARD, type: 'expense', category: 'Subscriptions', description: 'Netflix', amount: -12.99 },
      { date: '2026-05-15', account: SECOND_CARD, type: 'expense', category: 'Subscriptions', description: 'Spotify', amount: -9.99 },
      { date: '2026-05-20', account: TRAVEL_CARD, type: 'expense', category: 'Shopping', description: 'Amazon', amount: -63.20 },
      { date: '2026-05-25', account: CHECKING, type: 'expense', category: 'Health', description: 'Pharmacy', amount: -20 },

      // ===== June 2026 =====
      { date: '2026-06-01', account: CHECKING, type: 'income', category: 'Salary', description: 'Salary — June', amount: 3200, counterparty: 'Employer GmbH' },
      { date: '2026-06-02', account: CHECKING, type: 'expense', category: 'Rent/Housing', description: 'Rent', amount: -1200, counterparty: 'Landlord' },
      { date: '2026-06-03', account: CHECKING, type: 'expense', category: 'Groceries', description: 'REWE', amount: -81.75 },
      { date: '2026-06-05', account: CHECKING, type: 'expense', category: 'Utilities', description: 'Stadtwerke (electricity)', amount: -95 },
      { date: '2026-06-06', account: TRAVEL_CARD, type: 'expense', category: 'Transport', description: 'Deutschlandticket', amount: -49 },
      { date: '2026-06-08', account: TRAVEL_CARD, type: 'expense', category: 'Dining', description: 'Sushi', amount: -41.20 },
      // Refund entered as a POSITIVE expense — reduces spending (business rule 9).
      { date: '2026-06-09', account: CHECKING, type: 'expense', category: 'Groceries', description: 'REWE refund', amount: 12.30 },
      { date: '2026-06-12', account: TRAVEL_CARD, type: 'expense', category: 'Subscriptions', description: 'Netflix', amount: -12.99 },
      { date: '2026-06-15', account: SECOND_CARD, type: 'expense', category: 'Subscriptions', description: 'Spotify', amount: -9.99 },
      { date: '2026-06-18', account: TRAVEL_CARD, type: 'expense', category: 'Entertainment', description: 'Cinema', amount: -18 },

      // ===== India remittance chain (June) =====
      // 1) Top up Travel wallet via a card using the Second card credit card = CASH ADVANCE.
      { date: '2026-06-20', account: SECOND_CARD, type: 'transfer', description: 'Top up Travel wallet (a card, credit card)', amount: -300, group: 'seed-r1', cash_advance: true },
      { date: '2026-06-20', account: WALLET, type: 'transfer', description: 'Top up Travel wallet (a card, credit card)', amount: 300, group: 'seed-r1', cash_advance: true },
      // Cash-advance fee booked as a SEPARATE expense on the source (rule 7).
      { date: '2026-06-20', account: SECOND_CARD, type: 'expense', category: 'Bank/Card Fees', description: 'Cash-advance fee (Travel wallet top-up)', amount: -9, group: 'seed-r1' },
      // 2) Move Travel wallet → Transfer wallet (Travel wallet nets back to 0).
      { date: '2026-06-21', account: WALLET, type: 'transfer', description: 'Move Travel wallet → Transfer wallet', amount: -300, group: 'seed-r2' },
      { date: '2026-06-21', account: REMITTANCE, type: 'transfer', description: 'Move Travel wallet → Transfer wallet', amount: 300, group: 'seed-r2' },
      // 3) Transfer wallet → Money Out (India send). fx = 27000 INR received. Transfer wallet nets to 0.
      { date: '2026-06-22', account: REMITTANCE, type: 'transfer', description: 'Transfer wallet send to India', amount: -300, fx_amount: 27000, fx_currency: 'INR', group: 'seed-r3', counterparty: 'Family (India)' },
      { date: '2026-06-22', account: MONEY_OUT, type: 'transfer', description: 'Transfer wallet send to India', amount: 300, fx_amount: 27000, fx_currency: 'INR', group: 'seed-r3', counterparty: 'Family (India)' },

      // ===== Interest on the cash advance (Second card, high APR) =====
      { date: '2026-06-25', account: SECOND_CARD, type: 'expense', category: 'Interest Paid', description: 'Interest on cash advance', amount: -8 },

      // ===== Pay the Second card bill from Checking =====
      { date: '2026-06-28', account: CHECKING, type: 'transfer', description: 'Pay Second card bill', amount: -200, group: 'seed-p1' },
      { date: '2026-06-28', account: SECOND_CARD, type: 'transfer', description: 'Pay Second card bill', amount: 200, group: 'seed-p1' },
    ];

    const insTxn = db.prepare(
      `INSERT INTO transactions
        (date, account_id, type, category, description, amount, fx_amount, fx_currency,
         transfer_group_id, is_cash_advance, counterparty, notes, is_seed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    );
    for (const t of txns) {
      insTxn.run(
        t.date,
        t.account,
        t.type,
        t.category ?? null,
        t.description,
        t.amount,
        t.fx_amount ?? null,
        t.fx_currency ?? null,
        t.group ?? null,
        t.cash_advance ? 1 : 0,
        t.counterparty ?? null,
        null,
      );
    }

    // ---- Card statements ----
    const insStmt = db.prepare(
      `INSERT INTO card_statements
        (card_account_id, statement_month, statement_balance, due_date, amount_paid,
         interest_charged, fees, notes, is_seed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    );
    insStmt.run(SECOND_CARD, '2026-06', 320, '2026-07-05', 200, 8, 9,
      'Includes cash-advance fee + interest from the Travel wallet top-up. NOT paid in full.');
    insStmt.run(TRAVEL_CARD, '2026-05', 220, '2026-06-10', 220, 0, 0, 'Paid in full.');

    // ---- Remittance ----
    db.prepare(
      `INSERT INTO remittances
        (date, eur_sent, fee, inr_received, mid_market_rate, transaction_group_id, notes, is_seed)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
    ).run('2026-06-22', 297, 3, 27000, 90.8, 'seed-r3', 'Transfer wallet send to India (linked to ledger transfer).');

    // ---- Goals ----
    const insGoal = db.prepare(
      'INSERT INTO goals (name, target, saved, monthly_contribution, notes, is_seed) VALUES (?, ?, ?, ?, ?, 1)',
    );
    insGoal.run('Emergency Fund', 6000, 2500, 300, '3 months of expenses');
    insGoal.run('India Trip', 1500, 400, 200, 'Flights + travel');
  });

  return true;
}
