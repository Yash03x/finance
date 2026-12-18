import { describe, expect, it } from 'vitest';
import { checkingOutlook, paydayDefaults as defaults, project, type PaydayProfile } from './payday';

const profile: PaydayProfile = {
  current: 'Checking', card: 'Travel card', otherCard: 'Second card',
  initialPlanDate: '2031-12-13', target: 0, nextTarget: 0,
  overdraft: 200000, minimum: 10000, quarterlyInterest: 5000,
  bills: [
    { label: 'Rent', contains: ['rent'], amount: 120000 },
    { label: 'Energy', contains: ['energy'], amount: 10000 },
    { label: 'Phone', contains: ['phone'], amount: 15000 },
    { label: 'Desk', contains: ['installment'], amount: 5000, through: '2032-01', afterPay: true },
  ],
};
const paydayDefaults = (accounts: Parameters<typeof defaults>[0], entries: Parameters<typeof defaults>[1],
  holds: Parameters<typeof defaults>[2] = []) => defaults(accounts, entries, holds, profile);

const accounts = [
  { id: 1, name: 'Checking', balance: -1800, data_through: '2031-12-13', last_txn_date: '2031-12-13' },
  { id: 2, name: 'Travel card', balance: -2000, credit_limit: 4500, pending_balance: -100, last_txn_date: '2031-12-09' },
  { id: 3, name: 'Second card', balance: -600, last_txn_date: '2031-12-10' },
];
const entry = (description: string, amount: number, date = '2031-12-01', account_id = 1) =>
  ({ description, amount, date, account_id, type: 'transfer' as const });
const entries = [
  entry('Monthly salary', 3200, '2031-11-25'),
  entry('Rent', -1200), entry('Energy', -100),
  entry('Card repayment', 100, '2031-12-09', 3),
];
const plan = paydayDefaults(accounts, entries)!.plan;
const plannedSpend = 47200;
const nextPlannedSpend = 186000;

it('does not replace a scheduled installment with an unrelated purchase from the same merchant', () => {
  const unrelated = entry('Installment merchant', -9, '2031-12-05');
  const current = paydayDefaults(accounts, [...entries, unrelated])!;
  expect(current.plan.first.afterPay.Desk).toBe(5000);
  expect(current.plan.second.afterPay.Desk).toBe(5000);
  const paid = paydayDefaults(accounts, [...entries, unrelated, entry('Installment merchant', -50)])!;
  expect(paid.plan.first.afterPay).not.toHaveProperty('Desk');
  expect(paid.plan.second.afterPay.Desk).toBe(5000);
});

describe('remaining card spending', () => {
  const purchase = (amount: number, date = '2031-12-14', id = 99) =>
    ({ ...entry('Shop', amount, date, 2), id, type: 'expense' as const });
  const hold = { account_id: 2, date: '2031-12-14', description: 'Shop', amount: -100,
    status: 'pending' as const, posted_transaction_id: null };

  it('replaces planned spending with actual purchases without inflating the projected bill', () => {
    const updated = accounts.map(a => a.id === 2 ? { ...a, balance: -2100, last_txn_date: hold.date } : a);
    const read = () => paydayDefaults(updated, [...entries, purchase(-100)])!;
    const result = read();
    expect(result.tracking.used).toBe(10000);
    expect(project(result.plan, plannedSpend - result.tracking.used, nextPlannedSpend)).toMatchObject({
      spend: 37200, firstCap: 95000, debit: 257200, transfer: 102200, secondCap: 217800,
    });
    expect(read().tracking.used).toBe(10000);
    expect(paydayDefaults(accounts, entries)!.tracking.used).toBe(0);
  });
  it('counts holds once, uses the settled amount and ignores holds from before the plan', () => {
    const posted = { ...hold, status: 'posted' as const, posted_transaction_id: 99 };
    expect(paydayDefaults(accounts, entries, [hold])!.tracking).toMatchObject({ reserved: 10000, used: 10000 });
    expect(paydayDefaults(accounts, [...entries, purchase(-98.76)], [posted])!.tracking)
      .toMatchObject({ reserved: 0, used: 9876 });
    expect(paydayDefaults(accounts, [...entries, purchase(-100)], [
      { ...posted, date: '2031-12-10', amount: -100 }, { ...hold, status: 'released' },
      { ...hold, description: 'Revolut top-up' }, { ...hold, date: '2031-12-10' },
    ])!.tracking.used).toBe(0);
  });
  it('nets refunds, excludes transfers and other accounts, and floors the remainder at zero', () => {
    const rows = [...entries, purchase(-40, '2031-12-12'), purchase(-60, '2031-12-13', 1),
      { ...purchase(-100), account_id: 1 }, entry('Transfer', -100, hold.date, 2),
      { ...purchase(420), type: 'income' as const }];
    const used = (amount: number) => paydayDefaults(accounts, [...rows, purchase(amount)])!.tracking.used;
    expect(used(20)).toBe(4000);
    expect(used(80)).toBe(0);
    expect(project(plan, plannedSpend - used(-450), 0).spend).toBe(0);
  });
  it('keeps only purchases since the card reset when January becomes active', () => {
    const rolled = paydayDefaults([{ ...accounts[0], data_through: '2032-01-03' }, ...accounts.slice(1)],
      [...entries, entry('Card repayment', -2600, '2031-12-29'),
        purchase(-80), purchase(-10, '2031-12-30', 100), purchase(-20, '2032-01-02', 101)])!;
    expect(rolled.tracking).toMatchObject({ since: '2031-12-29', used: 3000 });
  });
});

describe('two payday spending limits, in cents', () => {
  it('reserves pending authorizations, excludes paid bills and charges the transfer once', () => {
    expect(plan.second.month).toBe('2032-01');
    expect(project(plan, plannedSpend, nextPlannedSpend)).toMatchObject({
      before: 15000, beforePay: 5000, later: 10000, debit: 257200, remaining: 57800,
      firstCap: 105000, transfer: 102200, nextBills: 160000, secondCap: 217800,
      nextDebit: 288200, endingRoom: 31800, shortfall: 0,
    });
  });
  it.each([[0, 55000, 265000], [20000, 75000, 245000], [105000, 160000, 160000]])(
    'puts each cent of %i into just one cycle', (spend, transfer, secondCap) => {
      const result = project(plan, spend, 999999);
      expect(result).toMatchObject({ transfer, secondCap, nextSpend: secondCap, endingRoom: 0 });
      expect(result.spend + result.nextSpend).toBe(265000);
    });
  it('caps both inputs and protects the reserve even after fees', () => {
    expect(project({ ...plan, reserve: 10000, fee: 250 }, 999999, 999999)).toMatchObject({
      spend: 95000, remaining: 10000, transfer: 160000, nextSpend: 159750, endingRoom: 10000,
    });
  });
  it('reduces both caps when credit or the transfer route is constrained', () => {
    expect(project({ ...plan, cardLimit: 240000 }, plannedSpend, 999999)).toMatchObject({
      firstCap: 30000, transfer: 85000, secondCap: 155000,
    });
    expect(project({ ...plan, transferLimit: 80000 }, plannedSpend, 0).firstCap).toBe(25000);
    expect(project({ ...plan, transferLimit: 0 }, plannedSpend, 999999)).toMatchObject({
      firstCap: 0, secondCap: 0, shortfall: 55000, transfer: 0,
    });
  });
  it('blocks spending on a cash shortfall before payday', () => {
    expect(project({ ...plan, current: -195000 }, 1, 1)).toMatchObject({
      firstCap: 0, secondCap: 0, shortfall: 10000,
      gaps: { beforePay: 10000, repayment: 0, cardLimit: 0, nextBills: 0 },
    });
  });
  it('distinguishes overlapping funding gaps without counting them twice', () => {
    const result = project({ ...plan, cardLimit: 200000, transferLimit: 0, reserve: 150000 }, 0, 0);
    expect(result.gaps).toEqual({ beforePay: 0, repayment: 45000, cardLimit: 10000, nextBills: 205000 });
    expect(result.shortfall).toBe(205000);
    expect(result.secondCap).toBe(0);
  });
  it('never counts unused overdraft as another salary or charges an unused transfer fee', () => {
    expect(project({ ...plan, current: 100000, fee: 100 }, 0, 0)).toMatchObject({
      transfer: 0, fundedOnCard: 0, secondCap: 320000,
    });
  });
  it('uses the latest recurring amount and stops reserving posted salary and bills twice', () => {
    const updated = paydayDefaults(accounts, [...entries, entry('Phone', -45.20),
      entry('New salary', 3300, '2031-12-12')])!;
    expect(updated.plan.first.beforePay).not.toHaveProperty('Phone');
    expect(updated.plan.second.beforePay.Phone).toBe(4520);
    expect(updated.plan.first.salary).toBe(0);
    expect(updated.plan.second.salary).toBe(330000);
  });
  it('rolls forward after a repayment, retaining unpaid month-end costs', () => {
    const rolled = paydayDefaults([{ ...accounts[0], data_through: '2031-12-29' }, ...accounts.slice(1)],
      [...entries, entry('Card repayment', -2600, '2031-12-29')])!;
    expect(rolled.plan.first.month).toBe('2032-01');
    expect(rolled.plan.first.beforePay['2031-12 Overdraft interest']).toBe(5000);
    expect(rolled.plan.second.afterPay).not.toHaveProperty('Desk');
    expect(rolled.plan.second.month).toBe('2032-02');
  });
});

describe('checking outlook', () => {
  it('charts checking after bills, salary, the full card debit and later bills without adding the credit line', () => {
    const scenario = { ...plan, first: { ...plan.first, afterPay: { Fee: 7000 } } };
    const result = project(scenario, 35000, 0);
    expect(checkingOutlook(scenario, result, false)).toEqual([
      { label: 'Now', balance: -180000 },
      { label: 'After bills', balance: -195000 },
      { label: 'Payday', balance: 125000 },
      { label: 'Card debit', balance: -120000 },
      { label: 'Month end', balance: -127000 },
    ]);
  });
  it('omits a received salary and an empty tail, even when the target exceeds the cap', () => {
    const scenario = { ...plan, current: 200000, first: { ...plan.first, afterPay: {}, salary: 0 } };
    const result = project(scenario, 999999, 0);
    const points = checkingOutlook(scenario, result, true);
    expect(points.map(point => point.label)).toEqual(['Now', 'After bills', 'Card debit']);
    expect(points.at(-1)?.balance).toBe(result.remaining - scenario.overdraft);
  });
});
