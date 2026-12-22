import { describe, expect, it } from 'vitest';
import { checkingOutlook, paydayDefaults as defaults, project, subscriptionTotal, type PaydayProfile } from './payday';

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

describe('subscription allowances', () => {
  const settings: PaydayProfile = {
    ...profile, payday: '2031-12-18', usualPayday: 21,
    bills: [...profile.bills,
      { label: 'Music', subscriptionDay: 14, amount: 700, contains: ['melody'] },
      { label: 'Music Plus', subscriptionDay: 21, amount: 250, contains: ['melody'] },
      { label: 'Paper', subscriptionDay: 30, amount: 450, contains: ['gazette'] },
    ],
  };
  const payment = { ...entry('MELODY', -7, '2031-12-14', 2), type: 'expense' as const, id: 45 };
  const activity = [{ ...accounts[0], data_through: '2031-12-16' }, ...accounts.slice(1)];
  const wallet = { id: 4, name: 'Cash app', balance: 0, last_txn_date: null };
  const music = { label: 'Music', subscriptionDay: 29, amount: 700, contains: ['melody'], wallet: wallet.name };
  const manual = { ...settings, bills: [...profile.bills, { ...music, cardTopUpMonth: '2031-12' }] };
  it('moves a manual wallet top-up from checking to the post-reset card only once', () => {
    const balances = [...activity, wallet];
    const checking = defaults(balances, entries, [], { ...settings, bills: [...profile.bills, music] })!.plan;
    const scenario = defaults(balances, entries, [], manual)!.plan;
    const old = project(checking, plannedSpend, nextPlannedSpend);
    const p = project(scenario, plannedSpend, nextPlannedSpend);
    expect(p.firstRenewals[0]).toMatchObject({ account: profile.card, wallet: wallet.name, debitMonth: '2032-01' });
    expect(p).toMatchObject({ firstCap: old.firstCap + 700, secondCap: old.secondCap, debit: old.debit,
      transfer: old.transfer - 700, nextCardBills: 700, nextDebit: old.nextDebit });
    expect(project({ ...scenario, cardLimit: scenario.cardDebt + 100 }, 0, 0).firstCap).toBe(100);
    expect(project({ ...scenario, wallets: { [wallet.name]: 200 } }, 0, 0).nextCardBills).toBe(500);
  });
  it('replaces the wallet estimate with real card debt after funding and reverts next month', () => {
    const rows = [...entries, entry('Card repayment', -2100, '2031-12-27')];
    const bank = { ...accounts[0], data_through: '2031-12-30' };
    const card = { ...accounts[1], balance: 0, pending_balance: 0 };
    const rolled = defaults([bank, card, wallet], rows, [], manual)!.plan;
    const p = project(rolled, 0, 0);
    expect(p.cardBills).toBe(700);
    expect(rolled.first.afterPay.Music).toBe(700);
    const funded = defaults([bank, { ...card, balance: -7 }, { ...wallet, balance: 7 }], rows, [], manual)!.plan;
    expect(project(funded, 0, 0)).toMatchObject({ debit: p.debit, cardBills: 0, before: p.before, later: p.later });
    const paid = defaults([bank, { ...card, balance: -7 }, wallet],
      [...rows, { ...payment, date: '2031-12-29', account_id: wallet.id }], [], manual)!.plan;
    expect(project(paid, 0, 0)).toMatchObject({ debit: p.debit, cardBills: 0, before: p.before, later: p.later });
  });
  it('uses the wallet once in date order and reserves the balance in checking across both cycles', () => {
    const wallet = { id: 4, name: 'Cash app', balance: 12, pending_balance: -1, last_txn_date: null };
    const renewals = settings.bills.slice(-3).reverse().map(b => ({ ...b, wallet: wallet.name }));
    const { plan: scenario } = defaults([...activity, wallet], entries, [], { ...settings, bills: renewals })!;
    const p = project(scenario, 0, 0);
    expect(p.firstRenewals.map(s => s.fromWallet)).toEqual([700, 250, 150]);
    expect(p).toMatchObject({ before: 0, later: 5300, nextBills: 10950 });
    const edited = { ...scenario.first, beforePay: { Music: 0 } };
    const q = project({ ...scenario, first: edited }, 0, 0);
    expect(q.secondRenewals.map(s => s.fromWallet)).toEqual([400, 0]);
    expect(q.nextBills).toBe(10550);
    expect(project(scenario, 0, 0)).toEqual(p);
  });
  it('moves a cutoff renewal to the next debit and reserves the last one beyond payday', () => {
    const card = { ...accounts[1], cycle_day: 14 };
    const settings = { ...profile, bills: [...profile.bills,
      { label: 'Music', subscriptionDay: 14, amount: 700, contains: ['melody'], onCard: true }] };
    const base = project(plan, plannedSpend, nextPlannedSpend);
    const pending = defaults([accounts[0], card, accounts[2]], entries, [], settings)!.plan;
    const p = project(pending, plannedSpend, nextPlannedSpend);
    expect(p).toMatchObject({ debit: base.debit, transfer: base.transfer, nextCardBills: 700,
      nextDebit: base.nextDebit + 700, secondCap: base.secondCap - 1400, laterReserve: 700 });
    const posted = defaults([activity[0], { ...card, balance: -2007 }, accounts[2]],
      [...entries, { ...payment, statement_cycle_start: '2031-12-14' }], [], settings)!;
    const closed = project(pending, 0, nextPlannedSpend);
    expect(project(posted.plan, plannedSpend, nextPlannedSpend)).toMatchObject({
      debit: closed.debit, nextDebit: closed.nextDebit, transfer: closed.transfer,
      nextCycleDebt: 700, secondCap: closed.secondCap, firstCap: 0 });
    const reset = defaults([{ ...accounts[0], data_through: '2031-12-28' }, card, accounts[2]],
      [...entries, entry('Card repayment', -2500, '2031-12-27')], [], settings)!;
    expect(project(reset.plan, 0, 0).cardBills).toBe(700);
  });
  it('reserves a future card renewal against the next salary without transferring it to checking', () => {
    const bill = { label: 'Music', subscriptionDay: 14, amount: 700, contains: ['melody'], from: '2032-01', onCard: true };
    const result = defaults(accounts, entries, [], { ...profile, bills: [...profile.bills, bill] })!;
    const base = project(plan, plannedSpend, nextPlannedSpend);
    const p = project(result.plan, plannedSpend, nextPlannedSpend);
    expect(subscriptionTotal(result.plan.second)).toBe(700);
    expect(p).toMatchObject({ transfer: base.transfer, nextBills: base.nextBills, nextCardBills: 700,
      secondCap: base.secondCap - 700, nextDebit: base.nextDebit + 700, endingRoom: base.endingRoom - 700 });
    const limit = project({ ...result.plan, transferLimit: base.transfer, fee: 100 }, plannedSpend, 999999);
    expect(limit).toMatchObject({ transfer: base.transfer, shortfall: 0, nextDebit: plan.second.salary, endingRoom: 0 });
  });
  it('reserves a current card renewal once through authorization and posting', () => {
    const card = { ...profile, bills: [{ label: 'Music', subscriptionDay: 14, amount: 700, contains: ['melody'], onCard: true }] };
    const forecast = defaults(activity, entries, [], card)!;
    const p = project(forecast.plan, plannedSpend, 0);
    expect(p.before).toBe(0);
    expect(p.debit).toBe(plan.cardDebt + plannedSpend + 700);
    const hold = { ...payment, status: 'pending' as const, posted_transaction_id: null };
    const held = activity.map(a => a.id === 2 ? { ...a, pending_balance: -107 } : a);
    const posted = activity.map(a => a.id === 2 ? { ...a, balance: -2007 } : a);
    for (const updated of [defaults(held, entries, [hold], card)!, defaults(posted, [...entries, payment], [], card)!]) {
      expect(updated.tracking.used).toBe(0);
      expect(project(updated.plan, plannedSpend, 0)).toMatchObject({ cardBills: 0, debit: p.debit, firstCap: p.firstCap });
    }
    expect(project({ ...forecast.plan, second: { ...forecast.plan.second, salary: 600 } }, 0, 0))
      .toMatchObject({ firstCap: 0, secondCap: 0, shortfall: 100 });
  });
  it('reserves a restarted subscription only from its first active month', () => {
    const restart = { ...profile, bills: [{ ...settings.bills[profile.bills.length], from: '2032-01' }] };
    const result = defaults(activity, [...entries, payment], [], restart)!;
    expect(subscriptionTotal(result.plan.first)).toBe(0);
    expect(result.tracking.used).toBe(700);
    expect(subscriptionTotal(result.plan.second)).toBe(700);
    const january = [{ ...accounts[0], data_through: '2032-01-15' }, ...accounts.slice(1)];
    const paid = defaults(january, [...entries, { ...payment, date: '2032-01-14' }], [], restart)!;
    expect(subscriptionTotal(paid.plan.first)).toBe(0);
    expect(paid.tracking.used).toBe(0);
    expect(subscriptionTotal(paid.plan.second)).toBe(700);
  });
  it('reserves the whole first month and renewals through the second payday', () => {
    const { first, second } = defaults(accounts, entries, [], settings)!.plan;
    expect(first.beforePay.Music).toBe(700);
    expect(first.afterPay).toMatchObject({ 'Music Plus': 250, Paper: 450 });
    expect(subscriptionTotal(first)).toBe(1400);
    expect(subscriptionTotal(second)).toBe(950);
    const base = project(plan, plannedSpend, nextPlannedSpend);
    const result = project({ ...plan, first, second }, plannedSpend, nextPlannedSpend);
    expect(result.firstCap).toBe(base.firstCap - 1400);
    expect(result.transfer).toBe(base.transfer + 2350);
    expect(result.secondCap).toBe(base.secondCap - 2350);
    expect(subscriptionTotal({ ...first, beforePay: { ...first.beforePay, Music: 0 } })).toBe(700);
  });
  it('replaces a reserve once when a card hold posts, leaving the spending target alone', () => {
    const hold = { ...payment, status: 'pending' as const, posted_transaction_id: null };
    const pending = activity.map(a => a.id === 2 ? { ...a, pending_balance: -107 } : a);
    const posted = activity.map(a => a.id === 2 ? { ...a, balance: -2007 } : a);
    const initial = defaults(activity, entries, [], settings)!;
    for (const result of [
      defaults(pending, entries, [hold], settings)!,
      defaults(posted, [...entries, payment], [{ ...hold, status: 'posted', posted_transaction_id: 45 }], settings)!,
    ]) {
      expect(subscriptionTotal(result.plan.first)).toBe(700);
      expect(result.tracking.used).toBe(0);
      expect(project(result.plan, 0, 0).firstCap).toBe(project(initial.plan, 0, 0).firstCap);
    }
    expect(subscriptionTotal(defaults(activity, entries, [{ ...hold, status: 'released' }], settings)!.plan.first)).toBe(1400);
  });
  it('matches exact charges on other accounts, ignoring refunds, funding transfers and other amounts', () => {
    const rows = [...entries, { ...payment, amount: 7 }, { ...payment, amount: -4 },
      entry('Melody', -7, '2031-12-14', 3)];
    expect(subscriptionTotal(defaults(activity, rows, [], settings)!.plan.first)).toBe(1400);
    const paid = defaults(activity, [...rows, { ...payment, account_id: 3 }], [], settings)!;
    expect(subscriptionTotal(paid.plan.first)).toBe(700);
    expect(subscriptionTotal(paid.plan.second)).toBe(950);
  });
  it('carries unpaid renewals past the reset and matches late postings to their original month', () => {
    const rows = [...entries, entry('Card repayment', -2500, '2031-12-27')];
    const rolled = defaults([{ ...accounts[0], data_through: '2031-12-28' }, ...accounts.slice(1)], rows, [], settings)!;
    expect(subscriptionTotal(rolled.plan.first)).toBe(2800);
    const paid = defaults([{ ...accounts[0], data_through: '2032-01-02' }, ...accounts.slice(1)],
      [...rows, { ...payment, date: '2032-01-02' }],
      [{ ...payment, status: 'posted', posted_transaction_id: 45 }], settings)!;
    expect(paid.plan.first.beforePay.Music).toBe(700);
    expect(paid.tracking.used).toBe(0);
  });
});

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
  it('carries post-cutoff purchases, refunds and top-ups to the next debit while the old bill is open', () => {
    const late = '2031-12-26';
    const card = { ...accounts[1], cycle_day: 25, balance: -2065, pending_balance: -10 };
    const bank = { ...accounts[0], data_through: late };
    const lines = [
      ...entries, purchase(-70, late, 71), purchase(25, late, 72), entry('Wallet transfer', -20, late, 2),
      { ...purchase(-12, late, 73), statement_cycle_start: '2031-11-25' },
    ];
    const pending = { ...hold, date: late, amount: -10 };
    const source = defaults([bank, card, accounts[2]], lines, [pending], profile)!;
    expect(source.tracking).toMatchObject({ used: 1200, nextUsed: 5500, nextReserved: 1000 });
    expect(project(source.plan, 6000, 0)).toMatchObject({ firstCap: 0, debit: 200000, nextCycleDebt: 7500 });
    const rolled = defaults([{ ...bank, data_through:'2031-12-28' },{...card,balance:-65},accounts[2]],
      [...lines, entry('Card repayment', -2000, '2031-12-27')], [pending], profile)!;
    expect(rolled.tracking).toMatchObject({ used: 5500, reserved: 1000, nextUsed: 0 });
    expect(rolled.plan.nextCycleDebt).toBe(0);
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
    expect(result.gaps).toEqual({ beforePay: 0, repayment: 45000, cardLimit: 10000, nextBills: 205000, nextCard: 0 });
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

describe('committed purchases via a card-funded wallet', () => {
  const deposit = { ...entry('Studio retainer', -40, '2031-12-10', 4), type: 'expense' as const, trip_id: 8 };
  const commitment = { label: 'Workshop', tripId: 8, contains: ['studio'], total: 24000, date: '2032-01-19', wallet: 'Cash app' };
  const simulate = (balance = 0, extra: typeof deposit[] = []) => defaults([...accounts,
    { id: 4, name: commitment.wallet, balance, last_txn_date: null }], [...entries, deposit,
    { ...deposit, description: 'Train' }, { ...deposit, trip_id: 9 }, ...extra], [],
    { ...profile, commitments: [commitment] } )!;
  it('only reserves the unpaid share on the due card cycle, without a checking transfer', () => {
    const base = project(plan, plannedSpend, nextPlannedSpend);
    const p = project(simulate().plan, plannedSpend, nextPlannedSpend);
    expect(p.secondCap).toBe(base.secondCap - 20000);
    expect(p.transfer).toBe(base.transfer);
    expect(p.debit).toBe(base.debit);
    expect(p.commitments[0]).toMatchObject({ paid: 4000, remaining: 20000, topUp: 20000, debitMonth: '2032-01' });
    expect(project(simulate(39).plan, plannedSpend, 0).secondCap).toBe(base.secondCap - 16100);
  });
  it('does not count the paid expense again', () => {
    const paid = simulate(0, [{ ...deposit, amount: -200, date: '2031-12-13' }]);
    expect(project(paid.plan, plannedSpend, 0).secondCap).toBe(project(plan, plannedSpend, 0).secondCap);
  });
});

it('distinguishes a secondary repayment from the automatic debit and dates the next reserve', () => {
  const other = [
    { ...entry('Second card repayment', -100, '2031-12-10'), transfer_group_id:'other' },
    { ...entry('Payment from checking', 100, '2031-12-10', 3), transfer_group_id:'other' },
    { ...entry('Card repayment', -100, '2031-11-27'), transfer_group_id:'main' },
    { ...entry('Payment from checking', 100, '2031-11-27', 2), transfer_group_id:'main' },
  ];
  const result = defaults(accounts, [...entries, ...other], [], { ...profile, usualPayday: 24 }, 4)!;
  expect(result.plan.first.month).toBe('2031-12');
  const months = result.schedule!.months;
  expect(months).toHaveLength(4);
  expect(months[0].sweep).toBe('2031-12-27');
  expect(months[0].pay).toBe('2031-12-24');
  expect(months[1].dates.Rent).toBe('2032-01-01');
  expect(months[1].afterPay.Desk).toBe(5000);
  expect(months[2].afterPay.Desk).toBeUndefined();
  expect(months[0].beforePay['Second card minimum']).toBeUndefined();
});
