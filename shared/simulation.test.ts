import { describe, expect, it } from 'vitest';
import { paydayDefaults, project, type PaydayProfile } from './payday';
import {
  type Scenario,
  type Outlook,
  prepare,
  simulate,
  statementPattern,
  comparePurchase,
  purchaseLimits,
  budget,
  payoff,
} from './simulation';
import { activeItems, readScenario } from './scenario';

const profile: PaydayProfile = {
  current: 'Checking',
  card: 'Blue card',
  otherCard: 'Red card',
  usualPayday: 24,
  target: 0,
  nextTarget: 0,
  minimum: 5000,
  overdraft: 100000,
  quarterlyInterest: 2000,
  bills: [
    { label: 'Rent', contains: ['rent'], amount: 60000, dueDay: 2 },
    { label: 'Loan', contains: ['loan'], amount: 7300, afterPay: true, dueDay: 26, through: '2034-02' },
    { label: 'News', contains: ['news'], amount: 300, subscriptionDay: 14, onCard: true },
    {
      label: 'Music',
      contains: ['music'],
      amount: 990,
      subscriptionDay: 29,
      wallet: 'Purse',
      cardTopUpMonth: '2033-12',
    },
  ],
  commitments: [
    { label: 'Course', total: 54000, date: '2034-01-19', tripId: 1, contains: ['deposit'], wallet: 'Purse' },
  ],
};
function setup() {
  const s = paydayDefaults(
    [
      { id: 1, name: profile.current, balance: -850, data_through: '2033-12-20', last_txn_date: '2033-12-02' },
      {
        id: 2,
        name: profile.card,
        balance: -1400,
        credit_limit: 3800,
        pending_balance: -20,
        cycle_day: 25,
        last_txn_date: '2033-12-10',
      },
      {
        id: 3,
        name: profile.otherCard!,
        balance: -200,
        credit_limit: 400,
        cycle_day: 5,
        last_txn_date: '2033-12-05',
      },
      { id: 4, name: 'Purse', balance: 0, last_txn_date: '2033-12-19' },
    ],
    [
      { description: 'Salary', date: '2033-11-24', type: 'income', amount: 1800, account_id: 1 },
      { description: 'Rent', date: '2033-12-02', type: 'expense', amount: -600, account_id: 1 },
      { description: 'Card repayment', date: '2033-11-27', type: 'transfer', amount: -1200, account_id: 1 },
      { description: 'Payment from checking', date: '2033-12-18', type: 'transfer', amount: 50, account_id: 3 },
      {
        description: 'Course deposit',
        date: '2033-12-11',
        type: 'expense',
        amount: -80,
        account_id: 4,
        trip_id: 1,
      },
    ],
    [],
    profile,
    122
  )!;
  const source: Outlook = { ...s, schedule: s.schedule!, pattern: statementPattern([], s.asOf), history: [] };
  return prepare(source);
}
const base: Scenario = { first: 15000, living: 30000, shopping: 5000, remit: 0, extra: 0, rate: 0, plans: [] };

describe('cash calendar and debt simulator', () => {
  it('starts on the first of the new year and brings overdue payments forward once', () => {
    const source = setup().source;
    source.asOf = '2033-12-31';
    source.plan.nextCycleDebt = 2000;
    source.schedule.months[0].salary = 0;
    const input = prepare(source);
    const r = simulate(input, base);
    expect(r.days[0].date).toBe('2034-01-01');
    expect(r.months).toHaveLength(13);
    expect(r.days[0].events.filter((e) => e.kind === 'debit').map((e) => e.amount)).toEqual([140300]);
    expect(r.months[0].salary).toBe(180000);
    expect(r.days.filter((d) => d.events.some((e) => e.label === 'Course'))).toHaveLength(1);
    expect(
      comparePurchase(input, base, {
        kind: 'trip',
        date: '2034-01-01',
        via: 'card',
        amount: 2000,
        label: 'Train',
      }).checks
    ).toHaveLength(3);
  });
  it('applies saved raises until payroll catches up and discards past one-offs', () => {
    const items = readScenario(
      JSON.stringify({
        living: -100,
        plans: ['raise', 'purchase', 'subscription']
          .map((kind) => ({
            kind,
            label: 'Test',
            date: '2033-12-01',
            via: 'checking',
            amount: 2500,
          }))
          .concat([{ kind: 'income', label: 'Bad date', date: '2034-02-31', via: 'checking', amount: 1 }]),
      })
    );
    expect(items.living).toBeUndefined();
    expect(items.plans).toHaveLength(3);
    expect(activeItems(items.plans!, '2033-12-20', '2033-11-24').map((p) => p.kind)).toEqual([
      'raise',
      'subscription',
    ]);
    expect(activeItems(items.plans!, '2033-12-24', '2033-12-24').map((p) => p.kind)).toEqual(['subscription']);
    expect(() => readScenario('{')).toThrow();
  });
  it('reuses the next two paydays including a planned wallet top-up and exact deposit credit', () => {
    const input = setup();
    const short = project(input.source.plan, base.first, base.living + base.shopping);
    const run = simulate(input, base, 14);
    const [dec, jan] = run.months;
    expect(dec.debit).toBe(short.debit);
    expect(dec.transfer).toBe(short.transfer);
    expect(jan.debit).toBe(short.nextDebit);
    expect(dec.salary).toBe(180000);
    const paid = run.days.flatMap((d) => d.events).filter((e) => e.label === 'Course');
    expect(paid).toMatchObject([{ date: '2034-01-19', amount: 46000, card: 46000, cash: 0 }]);
    expect(run.days.find((d) => d.date === '2033-12-29')?.events.find((e) => e.label === 'Music')).toMatchObject({
      card: 990,
      cash: 0,
    });
    expect(run.days.filter((d) => d.events.some((e) => e.label === 'Loan'))).toHaveLength(3);
    expect(run.months[4].secondary).toBe(0);
    expect(run.months[6].minimum).toBe(0);
    expect(run.firstRisk).toBeNull();
    expect(payoff(run).clear).toBeTruthy();
  });
  it('every transfer is neutral and every day reconciles', () => {
    const run = simulate(setup(), { ...base, rate: 120, remit: 10100 }, 13);
    let net = run.opening.net;
    for (const d of run.days) {
      for (const e of d.events) {
        const change = e.cash + e.wallet - e.card - e.secondary;
        if (['minimum', 'extra', 'debit', 'funding'].includes(e.kind)) expect(change).toBe(0);
        net += change;
      }
      expect(d.net).toBe(net);
    }
    expect(run.months[1].interest).toBe(240);
  });
  it('checks a bill on payday before salary and records the low point before the card debit', () => {
    const input = setup();
    input.months[0].fixed.push({
      kind: 'bill',
      label: 'Meter',
      date: '2033-12-24',
      amount: 16100,
      cash: -16100,
      card: 0,
      secondary: 0,
      wallet: 0,
    });
    const run = simulate(input, base);
    const payday = run.days.find((d) => d.date === '2033-12-24')!;
    expect(payday.lowRoom).toBe(-1100);
    expect(payday.events.map((e) => e.label)).toEqual(['Meter', 'Salary']);
    expect(run.firstRisk).toMatchObject({ date: payday.date, amount: 1100 });
    const sweep = run.days.find((d) => d.date === input.months[0].sweep)!;
    expect(sweep.lowCardRoom).toBe(380000 - run.months[0].debit);
  });
  it('shows a real cash breach before the salary and never counts a limit increase as savings', () => {
    const p = {
      date: '2033-12-21',
      label: 'Sofa',
      amount: 22000,
      kind: 'purchase' as const,
      via: 'checking' as const,
    };
    const input = setup(),
      r = comparePurchase(input, base, p);
    expect(r.revised.firstRisk).toMatchObject({ date: p.date, amount: 7000 });
    expect(r.fits).toBe(false);
    expect(r.checks).toHaveLength(3);
    expect(r.checks[0].change).toBe(-22000);
    expect(r.original.firstRisk).toBeNull();
    const card = comparePurchase(input, base, { ...p, via: 'card', amount: 7000 });
    expect(card.fits).toBe(true);
    expect(card.checks[0].change).toBe(-7000);
    expect(card.revised.months[0].debit - card.original.months[0].debit).toBe(7000);
  });
  it('keeps the first breach per account visible and updates both when a payment moves', () => {
    const input = setup();
    input.source.schedule.other!.limit = 20100;
    const expensive = { ...base, rate: 200, living: 150000, remit: 40000 };
    const first = simulate(input, expensive);
    expect(first.risks.map((r) => r.account)).toContain('checking');
    expect(first.risks[0]).toMatchObject({ account: 'secondary', date: '2034-01-05', amount: 300 });
    const test = simulate(input, {
      ...expensive,
      plans: [
        {
          kind: 'repayment',
          via: 'checking',
          date: '2034-01-04',
          label: 'Earlier',
          amount: 300,
        },
      ],
    });
    expect(test.risks.some((r) => r.account === 'secondary')).toBe(false);
    expect(test.months[0].transfer).toBe(first.months[0].transfer + 300);
    expect(test.months[1].minimum).toBe(first.months[1].minimum);
  });
  it('charges at cutoff land on the following statement and raises affect only future salary dates', () => {
    const run = simulate(
      setup(),
      {
        ...base,
        plans: [
          { kind: 'trip', via: 'card', date: '2033-12-25', label: 'Island', amount: 4500 },
          { kind: 'raise', via: 'checking', date: '2033-12-25', label: 'Raise', amount: 2000 },
          { kind: 'subscription', via: 'card', date: '2034-01-31', label: 'Library', amount: 50 },
        ],
      },
      5
    );
    const ref = simulate(setup(), base, 5);
    expect(run.months[0].salary).toBe(ref.months[0].salary);
    expect(run.months[1].salary).toBe(ref.months[1].salary + 2000);
    expect(run.months[0].debit).toBe(ref.months[0].debit);
    expect(run.months[1].debit).toBe(ref.months[1].debit + 4500);
    expect(run.days.find((d) => d.date === '2034-02-28')!.events.some((e) => e.label === 'Library')).toBe(true);
  });
  it('tests separate limits for a single purchase, including cash timing and the following card debit', () => {
    const input = setup();
    for (const date of ['2033-12-21', '2033-12-25', '2034-01-28', '2034-12-31']) {
      const limits = purchaseLimits(input, base, date)!;
      if (date === '2033-12-21') {
        expect(limits.checking).toBe(15000);
        expect(limits.card).toBeGreaterThan(limits.checking);
      }
      for (const via of ['card', 'checking'] as const) {
        const check = (amount: number) =>
          comparePurchase(input, base, { kind: 'purchase', label: 'Shop', date, via, amount }).fits;
        expect(check(limits[via])).toBe(true);
        expect(check(limits[via] + 1)).toBe(false);
      }
    }
    expect(purchaseLimits(input, { ...base, living: 900000 }, input.start)).toEqual({ checking: 0, card: 0 });
  });
  it('checks one more cent on each forecast ceiling and refuses a travel budget for an overdrawn plan', () => {
    const input = setup();
    const result = budget(input, base, '2034-04-04');
    expect(result.travel).toBeGreaterThan(0);
    expect(result.monthly).toBeGreaterThan(base.living + base.shopping);
    expect(budget(input, { ...base, living: 400000 }, '2034-04-04').travel).toBe(0);
    const trip = (amount: number) =>
      simulate(
        input,
        { ...base, plans: [{ kind: 'trip', date: '2034-04-04', amount, label: 'Hike', via: 'card' }] },
        14
      );
    expect(trip(result.travel).firstRisk).toBeNull();
    const over = trip(result.travel + 1);
    expect(!!over.firstRisk || over.months.at(-1)!.net < Math.min(0, over.opening.net)).toBe(true);
  });
});
