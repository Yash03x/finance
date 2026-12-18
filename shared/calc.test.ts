import { describe, it, expect } from 'vitest';
import type { Account, Transaction } from './types';
import {
  accountBalance,
  accountBalances,
  netLiquidPosition,
  owedOnCards,
  monthlySummary,
  spendingByCategory,
  remittanceDerived,
  blendedRate,
  statementDerived,
  totalInterestAndFees,
  goalDerived,
  lastMonths,
  averageMonthly,
  tripAmount,
} from './calc';

// ---- fixtures --------------------------------------------------------------

let nextId = 1;
function tx(partial: Partial<Transaction>): Transaction {
  return {
    id: nextId++,
    date: '2032-06-01',
    account_id: 1,
    type: 'expense',
    category: null,
    description: null,
    amount: 0,
    fx_amount: null,
    fx_currency: null,
    transfer_group_id: null,
    is_cash_advance: 0,
    counterparty: null,
    notes: null,
    is_seed: 0,
    ...partial,
  };
}

function acct(partial: Partial<Account> & { id: number; type: Account['type'] }): Account {
  return {
    name: `acct-${partial.id}`,
    currency: 'EUR',
    opening_balance: 0,
    liquid: 1,
    sort_order: partial.id,
    notes: null,
    ...partial,
  } as Account;
}

const DB_CURRENT = acct({ id: 1, type: 'current', opening_balance: 1500, liquid: 1 });
const DB_CARD = acct({ id: 2, type: 'credit_card', opening_balance: -250, liquid: 1 });
const SECOND_CARD = acct({ id: 3, type: 'credit_card', opening_balance: -75, liquid: 1 });
const FIRST_WALLET = acct({ id: 4, type: 'wallet', opening_balance: 0, liquid: 1 });
const SECOND_WALLET = acct({ id: 5, type: 'wallet', opening_balance: 0, liquid: 1 });
const EXTERNAL = acct({ id: 6, type: 'external', opening_balance: 0, liquid: 0 });
const ACCOUNTS = [DB_CURRENT, DB_CARD, SECOND_CARD, FIRST_WALLET, SECOND_WALLET, EXTERNAL];

// ---- account balance -------------------------------------------------------

it('counts only the chosen trip share while the account sees one full posting', () => {
  const charge = tx({ amount: -48.23, trip_splits: [{ trip_id: 1, amount: -15 }, { trip_id: 2, amount: -8.50 }] });
  const credit = tx({ amount: 40, trip_id: 1, trip_amount: 12.30 });
  expect(tripAmount(charge, 1)).toBe(-15);
  expect(tripAmount(charge, 2)).toBe(-8.50);
  expect(tripAmount(charge, 3)).toBe(0);
  expect(tripAmount(credit, 1)).toBe(12.30);
  expect(tripAmount(credit, 2)).toBe(0);
  expect(accountBalance(acct({ id: 1, type: 'current', opening_balance: 0 }), [charge, credit])).toBe(-8.23);
});

describe('account balance (rule 2)', () => {
  it('= opening_balance + sum of signed amounts', () => {
    const txns = [
      tx({ account_id: 1, type: 'income', amount: 2000 }),
      tx({ account_id: 1, type: 'expense', amount: -650 }),
      tx({ account_id: 1, type: 'expense', amount: -24.25 }),
    ];
    expect(accountBalance(DB_CURRENT, txns)).toBe(1500 + 2000 - 650 - 24.25);
  });

  it('handles credit card owed as a negative balance', () => {
    const txns = [tx({ account_id: 2, type: 'expense', amount: -16 })];
    expect(accountBalance(DB_CARD, txns)).toBe(-266);
  });

  it('accountBalances matches accountBalance for every account', () => {
    const txns = [
      tx({ account_id: 1, type: 'income', amount: 100 }),
      tx({ account_id: 2, type: 'expense', amount: -30 }),
    ];
    const map = accountBalances(ACCOUNTS, txns);
    for (const a of ACCOUNTS) expect(map.get(a.id)).toBe(accountBalance(a, txns));
  });
});

// ---- transfers net to zero and are excluded (rules 5, 6) -------------------

describe('transfers (rules 5, 6)', () => {
  // A card funds two successive wallet transfers and an external payment.
  const chain: Transaction[] = [
    tx({ account_id: 3, type: 'transfer', amount: -120, transfer_group_id: 'g1', is_cash_advance: 1 }),
    tx({ account_id: 4, type: 'transfer', amount: 120, transfer_group_id: 'g1', is_cash_advance: 1 }),
    tx({ account_id: 4, type: 'transfer', amount: -120, transfer_group_id: 'g2' }),
    tx({ account_id: 5, type: 'transfer', amount: 120, transfer_group_id: 'g2' }),
    tx({ account_id: 5, type: 'transfer', amount: -120, transfer_group_id: 'g3', fx_amount: 12000, fx_currency: 'INR' }),
    tx({ account_id: 6, type: 'transfer', amount: 120, transfer_group_id: 'g3', fx_amount: 12000, fx_currency: 'INR' }),
  ];

  it('each transfer group has two legs summing to exactly zero', () => {
    for (const g of ['g1', 'g2', 'g3']) {
      const legs = chain.filter((t) => t.transfer_group_id === g);
      expect(legs).toHaveLength(2);
      expect(legs[0].amount + legs[1].amount).toBe(0);
    }
  });

  it('both wallets net to exactly 0 after the chain', () => {
    expect(accountBalance(FIRST_WALLET, chain)).toBe(0);
    expect(accountBalance(SECOND_WALLET, chain)).toBe(0);
  });

  it('transfers never appear in spending or savings rate', () => {
    const s = monthlySummary(chain, '2032-06');
    expect(s.income).toBe(0);
    expect(s.spending).toBe(0);
    expect(s.net).toBe(0);
    expect(s.savingsRate).toBeNull(); // income is 0 => "–"
    expect(spendingByCategory(chain, '2032-06')).toHaveLength(0);
  });

  it('a fee booked as a separate expense IS spending, transfer legs are not', () => {
    const withFee = [
      ...chain,
      tx({ account_id: 3, type: 'expense', amount: -6, category: 'Bank/Card Fees', transfer_group_id: 'g1' }),
    ];
    const s = monthlySummary(withFee, '2032-06');
    expect(s.spending).toBe(6); // only the fee, not the 120 moved
    expect(spendingByCategory(withFee, '2032-06')).toEqual([{ category: 'Bank/Card Fees', amount: 6 }]);
  });
});

describe('spendingByCategory positive-magnitude contract (rule 6)', () => {
  it('omits a category whose refunds exceed its charges (never negative spending)', () => {
    const txns = [
      tx({ date: '2032-06-01', type: 'expense', amount: -10, category: 'Groceries' }),
      tx({ date: '2032-06-02', type: 'expense', amount: 30, category: 'Groceries' }), // big refund
      tx({ date: '2032-06-03', type: 'expense', amount: -40, category: 'Dining' }),
    ];
    const cats = spendingByCategory(txns, '2032-06');
    // Groceries nets to -20 (a refund), so it is excluded entirely; only Dining remains.
    expect(cats).toEqual([{ category: 'Dining', amount: 40 }]);
    expect(cats.every((c) => c.amount > 0)).toBe(true);
  });
});

// ---- monthly math (rule 9) -------------------------------------------------

describe('monthly income/spend/net/savings-rate (rule 9)', () => {
  const txns = [
    tx({ date: '2032-06-01', account_id: 1, type: 'income', amount: 2000, category: 'Salary' }),
    tx({ date: '2032-06-02', account_id: 1, type: 'expense', amount: -650, category: 'Rent/Housing' }),
    tx({ date: '2032-06-03', account_id: 2, type: 'expense', amount: -120, category: 'Groceries' }),
    tx({ date: '2032-06-04', account_id: 3, type: 'expense', amount: -4, category: 'Interest Paid' }),
    tx({ date: '2032-06-05', account_id: 3, type: 'expense', amount: -6, category: 'Bank/Card Fees' }),
    // a transfer in the same month must be ignored entirely
    tx({ date: '2032-06-06', account_id: 1, type: 'transfer', amount: -200, transfer_group_id: 'z' }),
    tx({ date: '2032-06-06', account_id: 3, type: 'transfer', amount: 200, transfer_group_id: 'z' }),
    // a different month must not leak in
    tx({ date: '2032-05-01', account_id: 1, type: 'income', amount: 9999 }),
  ];

  it('income excludes transfers', () => {
    expect(monthlySummary(txns, '2032-06').income).toBe(2000);
  });

  it('spending includes fees + interest, excludes transfers', () => {
    // 650 + 120 + 4 + 6 = 780
    expect(monthlySummary(txns, '2032-06').spending).toBe(780);
  });

  it('net and savings rate', () => {
    const s = monthlySummary(txns, '2032-06');
    expect(s.net).toBe(2000 - 780);
    expect(s.savingsRate).toBeCloseTo((2000 - 780) / 2000, 10);
  });

  it('a refund entered as a positive expense reduces spending', () => {
    const withRefund = [...txns, tx({ date: '2032-06-07', account_id: 2, type: 'expense', amount: 50, category: 'Groceries' })];
    expect(monthlySummary(withRefund, '2032-06').spending).toBe(780 - 50);
  });

  it('savings rate is null when income is 0', () => {
    const noIncome = [tx({ date: '2032-06-01', type: 'expense', amount: -100 })];
    expect(monthlySummary(noIncome, '2032-06').savingsRate).toBeNull();
  });
});

// ---- net liquid position excludes external account (rule 3) -----------------------

describe('net liquid position (rule 3)', () => {
  it('excludes the non-liquid external account', () => {
    // The external account receives 120 and liquid balances fall by that amount.
    const txns = [
      tx({ account_id: 5, type: 'transfer', amount: -120, transfer_group_id: 'g' }),
      tx({ account_id: 6, type: 'transfer', amount: 120, transfer_group_id: 'g' }),
    ];
    // Give the second wallet a starting balance so the send is possible.
    const fundedWallet = acct({ id: 5, type: 'wallet', opening_balance: 120, liquid: 1 });
    const accounts = [DB_CURRENT, DB_CARD, SECOND_CARD, FIRST_WALLET, fundedWallet, EXTERNAL];
    // liquid sum = 1500 - 250 - 75 + 0 + (120 - 120) = 1175
    expect(netLiquidPosition(accounts, txns)).toBe(1175);
    // The external account holds 120 but is excluded.
    expect(accountBalances(accounts, txns).get(6)).toBe(120);
  });

  it('owed on cards sums only credit_card accounts', () => {
    expect(owedOnCards(ACCOUNTS, [])).toBe(-325); // -250 + -75
  });
});

// ---- remittances (rule 11) -------------------------------------------------

describe('remittances (rule 11)', () => {
  const base = {
    id: 1,
    date: '2032-06-10',
    eur_sent: 118,
    fee: 2,
    inr_received: 12000,
    mid_market_rate: 102.5,
    transaction_group_id: null,
    notes: null,
    is_seed: 1 as const,
  };

  it('effective rate = inr / (eur_sent + fee)', () => {
    const d = remittanceDerived(base);
    expect(d.total_eur_cost).toBe(120);
    expect(d.effective_rate).toBeCloseTo(100, 10); // 12000 / 120
  });

  it('markup vs mid-market', () => {
    const d = remittanceDerived(base);
    expect(d.markup_vs_mid).toBeCloseTo((102.5 - 100) / 102.5, 10);
  });

  it('markup is null when no mid rate given', () => {
    expect(remittanceDerived({ ...base, mid_market_rate: null }).markup_vs_mid).toBeNull();
  });

  it('effective rate and markup are null when total cost is 0 (no fabricated 100% loss)', () => {
    const d = remittanceDerived({ ...base, eur_sent: 0, fee: 0 });
    expect(d.total_eur_cost).toBe(0);
    expect(d.effective_rate).toBeNull();
    expect(d.markup_vs_mid).toBeNull();
  });

  it('blended rate across multiple sends', () => {
    const a = base;
    const b = { ...base, id: 2, eur_sent: 78, fee: 2, inr_received: 8000 }; // cost 80
    // (12000 + 8000) / (120 + 80) = 20000 / 200 = 100
    expect(blendedRate([a, b])).toBeCloseTo(100, 10);
  });
});

// ---- statements + goals ----------------------------------------------------

describe('card statements (rule 10)', () => {
  const s = {
    id: 1,
    card_account_id: 3,
    statement_month: '2032-05',
    statement_balance: 120,
    due_date: '2032-06-05',
    amount_paid: 75,
    interest_charged: 4,
    fees: 6,
    notes: null,
    is_seed: 1 as const,
  };
  it('paid_in_full is false when amount_paid < statement_balance', () => {
    expect(statementDerived(s).paid_in_full).toBe(false);
    expect(statementDerived({ ...s, amount_paid: 120 }).paid_in_full).toBe(true);
  });
  it('all-time interest + fees', () => {
    expect(totalInterestAndFees([s, { ...s, id: 2, interest_charged: 0, fees: 0 }])).toBe(10);
  });
});

describe('goals (rule 12)', () => {
  it('remaining, months_to_goal, progress', () => {
    const g = goalDerived(
      { id: 1, name: 'Example goal', target: 1800, saved: 430, monthly_contribution: 120, notes: null },
      '2032-07-06',
    );
    expect(g.remaining).toBe(1370);
    expect(g.months_to_goal).toBe(Math.ceil(1370 / 120)); // 12
    expect(g.progress).toBeCloseTo(430 / 1800, 10);
    expect(g.est_completion).toBe('2033-07-06'); // +12 months
  });
  it('met goal has zero remaining and 100% progress', () => {
    const g = goalDerived({ id: 2, name: 'Done', target: 100, saved: 150, monthly_contribution: 0, notes: null }, '2032-07-06');
    expect(g.remaining).toBe(0);
    expect(g.progress).toBe(1);
    expect(g.months_to_goal).toBe(0);
  });
});

// ---- helpers ---------------------------------------------------------------

describe('date + average helpers', () => {
  it('lastMonths rolls across year boundaries', () => {
    expect(lastMonths('2032-02', 4)).toEqual(['2031-11', '2031-12', '2032-01', '2032-02']);
  });
  it('averageMonthly averages over active months only', () => {
    const txns = [
      tx({ date: '2032-05-01', type: 'income', amount: 1000 }),
      tx({ date: '2032-05-02', type: 'expense', amount: -400 }),
      tx({ date: '2032-06-01', type: 'income', amount: 2000 }),
      tx({ date: '2032-06-02', type: 'expense', amount: -600 }),
    ];
    const a = averageMonthly(txns);
    expect(a.activeMonths).toEqual(['2032-05', '2032-06']);
    expect(a.avgIncome).toBe(1500);
    expect(a.avgExpenses).toBe(500);
  });
});
