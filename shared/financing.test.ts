import { describe, expect, it } from 'vitest';
import { bookedRemittanceFees } from './financing';
import type { Remittance, Transaction } from './types';

const fee = (id: number, amount: number, group: string | null) => ({
  id, amount, transfer_group_id: group, type: 'expense', category: 'Bank/Card Fees',
} as Transaction);
const remit = (fee: number, group: string | null) => ({ fee, transaction_group_id: group } as Remittance);

describe('remittance fee identity', () => {
  it('counts a recorded transfer fee once, retaining unrelated fees', () => {
    const matches = bookedRemittanceFees([fee(1, -1.23, 'send'), fee(2, -1.23, null)], [remit(1.23, 'send')]);
    expect([...matches]).toEqual([[1, 1.23]]);
    const financingCost = 2.46 + 1.23 - [...matches.values()].reduce((a, b) => a + b, 0);
    expect(financingCost).toBeCloseTo(2.46);
  });
  it('does not consume a fee twice or hide an additional fee', () => {
    expect([...bookedRemittanceFees([fee(1, -2, 'send'), fee(2, -2, 'send')], [remit(3, 'send')])])
      .toEqual([[1, 2], [2, 1]]);
  });
  it('leaves refunds and unlinked remittances visible', () => {
    expect([...bookedRemittanceFees([fee(1, 2, 'send'), fee(2, -2, null)], [remit(2, null), remit(2, 'send')])])
      .toEqual([]);
  });
});
