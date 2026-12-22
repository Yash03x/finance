import { describe, expect, it } from 'vitest';
import { buildHistory, estimate, habits, indiaTrail, lifestyle, type Posting, type Send } from './explore';
import { ask } from './questions';

const row = (date: string, amount: number, patch: Partial<Posting> = {}): Posting => ({
  date,
  amount,
  id: 1,
  book: 'EU',
  type: 'expense',
  category: 'Dining',
  trip: 0,
  label: 'Corner Bistro',
  account: 'Wallet',
  scheduled: false,
  ...patch,
});
const months = ['2033-01', '2033-02', '2033-03', '2033-04'];
const entries = [
  row('2033-01-11', -2000),
  row('2033-02-01', -3000),
  row('2033-03-16', -6000),
  row('2033-03-02', 500, { trip: 200 }),
  row('2033-03-15', -2000, { trip: -2000 }),
  row('2033-03-23', -999, { type: 'transfer' }),
  row('2033-04-04', -1800),
  row('2033-04-10', -12000, { scheduled: true, category: 'Rent', label: 'Oak Street' }),
  row('2033-05-01', -100000),
];

describe('learning only from complete history', () => {
  it('excludes trip shares, transfers, fixed payments, and partial months from the variable baseline', () => {
    const data = buildHistory(entries, months, []);
    expect(data.map((m) => m.variable)).toEqual([2000, 3000, 5700, 1800]);
    const v = estimate(data, 3);
    expect(v.backtest).toEqual([{ month: '2033-04', predicted: 3000, actual: 1800 }]);
    expect(v.error).toBe(1200);
    expect(v.median).toBe(3000);
    expect(estimate(data.slice(1), 6).median).toBeNull();
    expect(
      estimate(
        data.filter((m) => m.month !== '2033-02'),
        3
      ).median
    ).toBeNull();
  });
  it('compares monthly averages and isolates trip spending', () => {
    const diff = lifestyle(entries, months.slice(0, 2), months.slice(2));
    expect(diff.before).toBe(2500);
    expect(diff.after).toBe(9750);
    expect(diff.categories.find((e) => e.category === 'Dining')?.after).toBe(3750);
  });
  it('uses matched payday windows and never treats refunds as another purchase', () => {
    const report = habits([...entries, row('2033-03-14', 10000, { type: 'income', category: 'Salary' })], months);
    expect(report.paydays).toBe(1);
    expect(report.after).toBe(6000);
    expect(report.before).toBe(0);
  });
});
it('shows only unambiguous inbound matches and keeps mixed INR flows unallocated', () => {
  const send: Send = { date: '2033-02-15', cost: 800, received: 77700, id: 8, fee: null };
  const receipt = row(send.date, send.received, { book: 'IN', type: 'income', category: 'From Germany' });
  const family = row('2033-02-17', -20000, { book: 'IN', category: 'Family Support' });
  expect(indiaTrail([receipt, family], [send], ['2033-02']).matches[0].receipt).toEqual(receipt);
  expect(indiaTrail([receipt, receipt, family], [send], ['2033-02']).matches[0].receipt).toBeNull();
  expect(indiaTrail([receipt], [send, send], ['2033-02']).matches.every((x) => !x.receipt)).toBe(true);
  expect(indiaTrail([receipt, family], [send], ['2033-02']).family).toBe(20000);
});

it('answers constrained local questions from posted evidence and rejects guesses', () => {
  const rows = [...entries, row('2033-03-04', -12300, { book: 'IN' })];
  const query = (q: string) => ask(rows, q, 'EU', '2033-05-07');
  expect(query('How much did I spend on dining in March 2033?')?.total).toBe(7500);
  expect(query('Dining in March 2033 excluding trips')?.total).toBe(5700);
  expect(query('How much did I spend at Corner Bistro last month?')?.total).toBe(1800);
  expect(query('Biggest payment in March 2033')?.rows[0].amount).toBe(-6000);
  expect(query('What were my refunds in 2033?')?.total).toBe(500);
  expect(query('Can I retire?')).toBeNull();
});
