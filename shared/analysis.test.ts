import { describe, it, expect } from 'vitest';
import type { Account, Transaction } from './types';
import { detectRecurring, detectTrips, foreignCountry, detectCashAdvances } from './analysis';

let id = 1;
function tx(p: Partial<Transaction>): Transaction {
  return {
    id: id++, date: '2031-06-01', account_id: 1, type: 'expense', category: null,
    description: null, amount: 0, fx_amount: null, fx_currency: null, transfer_group_id: null,
    is_cash_advance: 0, counterparty: null, notes: null, is_seed: 0, ...p,
  };
}

describe('detectRecurring', () => {
  it('flags a stable monthly charge as a regular subscription', () => {
    const txns = ['2031-01-05', '2031-02-05', '2031-03-05', '2031-04-05'].map((d) =>
      tx({ date: d, amount: -8.75, description: 'Example Stream', counterparty: 'Example Stream' }),
    );
    const [g] = detectRecurring(txns);
    expect(g.label).toBe('Example Stream');
    expect(g.regular).toBe(true);
    expect(g.cadence).toBe('monthly');
    expect(g.medianAmount).toBe(8.75);
    expect(g.monthlyCost).toBeCloseTo(8.75, 1);
  });

  it('keeps rent regular despite a one-off deposit outlier (median-based)', () => {
    const txns = [
      tx({ date: '2031-01-01', amount: -1500, counterparty: 'Example Rentals', description: 'Deposit' }),
      ...['2031-01-02', '2031-02-01', '2031-03-01', '2031-04-01'].map((d) =>
        tx({ date: d, amount: -600, counterparty: 'Example Rentals', description: 'Rent' }),
      ),
    ];
    const g = detectRecurring(txns).find((x) => x.label === 'Example Rentals')!;
    expect(g.regular).toBe(true);
    expect(g.medianAmount).toBe(600);
  });

  it('does NOT flag a frequent (many-per-month) merchant as a subscription', () => {
    // groceries: many charges per month across 3 months => not a subscription
    const dates = ['2031-01-03', '2031-01-11', '2031-01-24', '2031-02-02', '2031-02-19', '2031-03-05', '2031-03-22', '2031-03-28'];
    const txns = dates.map((d, i) => tx({ date: d, amount: -(10 + i * 7), counterparty: 'Example Market' }));
    const g = detectRecurring(txns).find((x) => x.label === 'Example Market')!;
    expect(g.regular).toBe(false);
  });

  it('flags a subscription whose price changed (tier upgrade) and reports the range', () => {
    const txns = [
      ...['2031-01-05', '2031-02-05', '2031-03-05'].map((d) => tx({ date: d, amount: -16, counterparty: 'Example Cloud' })),
      // one skipped month (April), then a tier upgrade
      ...['2031-05-05', '2031-06-05'].map((d) => tx({ date: d, amount: -48, counterparty: 'Example Cloud' })),
    ];
    const g = detectRecurring(txns).find((x) => x.label === 'Example Cloud')!;
    expect(g.regular).toBe(true); // still a monthly subscription despite the change + skip
    expect(g.amountChanged).toBe(true);
    expect(g.currentAmount).toBe(48);
    expect(g.minAmount).toBe(16);
    expect(g.maxAmount).toBe(48);
  });

  it('unwraps "issued by X" so different merchants are not lumped together', () => {
    const txns = [
      ...['2031-01-01', '2031-02-01', '2031-03-01'].map((d) =>
        tx({ date: d, amount: -6.25, description: 'Card transaction of 6.25 EUR issued by Example Audio' }),
      ),
      ...['2031-01-15', '2031-02-15', '2031-03-15'].map((d) =>
        tx({ date: d, amount: -18, description: 'Card transaction of 18.00 EUR issued by Sample Shop' }),
      ),
    ];
    const labels = detectRecurring(txns).map((g) => g.label);
    expect(labels.some((l) => /Example Audio/.test(l))).toBe(true);
    expect(labels.some((l) => /Sample Shop/.test(l))).toBe(true);
  });
});

describe('foreignCountry / detectTrips', () => {
  it('maps a foreign currency to its country', () => {
    expect(foreignCountry(tx({ fx_currency: 'SEK', description: 'Example Bakery' }))).toBe('Sweden');
  });
  it('excludes online SaaS even in a foreign currency', () => {
    expect(foreignCountry(tx({ fx_currency: 'DKK', description: 'TEST GITHUB SUBSCRIPTION' }))).toBeNull();
    expect(foreignCountry(tx({ description: 'Sample GitHub invoice, SWE' }))).toBeNull();
  });
  it('detects a EUR trip from a trailing location code', () => {
    expect(foreignCountry(tx({ description: 'Example Hotel, PRT' }))).toBe('Portugal');
    expect(foreignCountry(tx({ description: 'Sample Market, DEU' }))).toBeNull();
  });

  it('clusters a burst of foreign spend into one trip and ignores a lone foreign charge', () => {
    const trip = ['2031-04-10', '2031-04-11', '2031-04-12', '2031-04-13'].map((d, i) =>
      tx({ date: d, amount: -(20 + i), fx_currency: 'SEK', description: `Example shop ${i}`, category: 'Dining' }),
    );
    const lone = tx({ date: '2031-08-01', amount: -5, fx_currency: 'NOK', description: 'one-off' });
    const trips = detectTrips([...trip, lone]);
    expect(trips).toHaveLength(1);
    expect(trips[0].country).toBe('Sweden');
    expect(trips[0].count).toBe(4);
    expect(trips[0].byCategory[0].category).toBe('Dining');
  });

  it('splits different countries into separate trips and never merges them', () => {
    const sweden = ['2031-04-10', '2031-04-11', '2031-04-12'].map((d) => tx({ date: d, amount: -15, fx_currency: 'SEK' }));
    const denmark = ['2031-04-13', '2031-04-14', '2031-04-15'].map((d) => tx({ date: d, amount: -15, description: 'Sample Cafe, DNK' }));
    const trips = detectTrips([...sweden, ...denmark]);
    expect(trips.map((t) => t.country).sort()).toEqual(['Denmark', 'Sweden']);
    expect(trips.every((t) => t.countries.length === 1)).toBe(true);
  });

  it('records the same country visited twice as two separate trips', () => {
    const jan = ['2031-01-05', '2031-01-06', '2031-01-07'].map((d) => tx({ date: d, amount: -20, fx_currency: 'PLN' }));
    const jun = ['2031-06-10', '2031-06-11', '2031-06-12'].map((d) => tx({ date: d, amount: -20, fx_currency: 'PLN' }));
    const trips = detectTrips([...jan, ...jun]);
    expect(trips.filter((t) => t.country === 'Poland')).toHaveLength(2);
  });
});

describe('detectCashAdvances', () => {
  const accounts: Account[] = [
    { id: 1, name: 'Checking', type: 'current', currency: 'EUR', opening_balance: 0, liquid: 1, sort_order: 1, notes: null },
    { id: 3, name: 'Example Card', type: 'credit_card', currency: 'EUR', opening_balance: 0, liquid: 1, sort_order: 2, notes: null },
    { id: 4, name: 'Example Wallet', type: 'wallet', currency: 'EUR', opening_balance: 0, liquid: 1, sort_order: 3, notes: null },
  ];

  it('flags a card-side top-up leg by description pattern', () => {
    const t = tx({ type: 'transfer', account_id: 3, amount: -60, description: 'Example wallet top up' });
    expect(detectCashAdvances([t], accounts)).toEqual([t.id]);
    const hyphenated = tx({ type: 'transfer', account_id: 3, amount: -35, description: 'DEMO TOP-UP' });
    expect(detectCashAdvances([hyphenated], accounts)).toEqual([hyphenated.id]);
  });

  it('flags the credit-card leg of a group whose other leg is on a wallet', () => {
    const cc = tx({ type: 'transfer', account_id: 3, amount: -75, description: 'move money', transfer_group_id: 'g1' });
    const wallet = tx({ type: 'transfer', account_id: 4, amount: 75, description: 'move money', transfer_group_id: 'g1' });
    expect(detectCashAdvances([cc, wallet], accounts)).toEqual([cc.id]);
  });

  it('never flags repayments TO the card, already-flagged rows, or non-card legs', () => {
    // Wallet → card repayment: the cc leg is money IN (positive).
    const repayCc = tx({ type: 'transfer', account_id: 3, amount: 150, transfer_group_id: 'g2', description: 'pay off card' });
    const repayWallet = tx({ type: 'transfer', account_id: 4, amount: -150, transfer_group_id: 'g2', description: 'pay off card' });
    // Already flagged.
    const flagged = tx({ type: 'transfer', account_id: 3, amount: -50, description: 'Top up wallet', is_cash_advance: 1 });
    // A top-up FROM a current account is not a cash advance.
    const fromCurrent = tx({ type: 'transfer', account_id: 1, amount: -50, description: 'Top-up wallet' });
    expect(detectCashAdvances([repayCc, repayWallet, flagged, fromCurrent], accounts)).toEqual([]);
  });
});
