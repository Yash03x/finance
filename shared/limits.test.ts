import { describe, expect, it } from 'vitest';
import { paydayDefaults, type PaydayProfile } from './payday';
import { liveLimits, preparePlan } from './limits';
import { prepare, simulate, type Outlook } from './simulation';

const profile: PaydayProfile = {
  current: 'Checking',
  card: 'Blue',
  otherCard: 'Red',
  target: 19000,
  nextTarget: 150000,
  initialPlanDate: '2032-04-17',
  payday: '2032-04-22',
  usualPayday: 23,
  overdraft: 200000,
  minimum: 4000,
  earlyPayment: { date: '2032-04-22', amount: 7000 },
  remitFrom: '2032-05',
  roundPlanTo: 10000,
  bills: [
    { label: 'Rent', contains: ['rent'], amount: 71000, dueDay: 2 },
    { label: 'Games', contains: ['games'], amount: 600, subscriptionDay: 23, onCard: true },
    { label: 'Movies', contains: ['movies'], amount: 400, subscriptionDay: 24, onCard: true },
  ],
  commitments: [
    { label: 'Course', date: '2032-05-12', contains: ['course'], tripId: 1, total: 20000, wallet: 'Purse' },
  ],
};
type Entry = Parameters<typeof paydayDefaults>[1][number];
function fixture(changes: Entry[] = [], through = '2032-04-20', sent = 0): Outlook {
  const balance = (id: number, initial: number) =>
    changes.filter((e) => e.account_id === id).reduce((a, b) => a + b.amount, initial);
  const rows: Entry[] = [
    { description: 'Salary', date: '2032-03-23', type: 'income', amount: 1350, account_id: 1 },
    { description: 'Card repayment', date: '2032-03-26', type: 'transfer', amount: -1200, account_id: 1 },
    { description: 'Rent', date: '2032-04-02', type: 'expense', amount: -710, account_id: 1 },
    { description: 'Payment from checking', date: '2032-04-15', type: 'transfer', amount: 40, account_id: 3 },
    { description: 'Cafe', date: '2032-04-19', type: 'expense', amount: -40, account_id: 2 },
  ];
  const source = paydayDefaults(
    [
      { id: 1, name: 'Checking', last_txn_date: through, balance: balance(1, -1800), data_through: through },
      {
        id: 2,
        name: 'Blue',
        last_txn_date: through,
        balance: balance(2, -900),
        credit_limit: 3400,
        cycle_day: 24,
      },
      { id: 3, name: 'Red', last_txn_date: through, balance: balance(3, -980), credit_limit: 990, cycle_day: 5 },
      { id: 4, name: 'Purse', last_txn_date: through, balance: 0 },
    ],
    [...rows, ...changes],
    [],
    profile,
    6
  )!;
  return {
    ...source,
    schedule: source.schedule!,
    remittance: 9000,
    sentThisMonth: sent,
    pattern: { rate: 200, due: 15, count: 1 },
    history: [],
  };
}
const plan = (s: Outlook, target?: number) => liveLimits(prepare(s), { target });
const early: Entry[] = [
  { date: '2032-04-22', account_id: 1, description: 'Salary', type: 'income', amount: 1350 },
  { date: '2032-04-22', account_id: 1, description: 'Red payment', type: 'transfer', amount: -70 },
  { date: '2032-04-22', account_id: 3, description: 'Payment from checking', type: 'transfer', amount: 70 },
];
const reset: Entry[] = [
  ...early,
  { date: '2032-04-21', account_id: 2, description: 'Market', type: 'expense', amount: -150 },
  { date: '2032-04-23', account_id: 2, description: 'Games', type: 'expense', amount: -6 },
  { date: '2032-04-24', account_id: 2, description: 'Movies', type: 'expense', amount: -4 },
  { date: '2032-04-26', account_id: 1, description: 'Card sweep', type: 'transfer', amount: -1056 },
  { date: '2032-04-26', account_id: 2, description: 'From checking', type: 'transfer', amount: 1056 },
];
const fund = (amount: number): Entry[] => [
  { date: '2032-04-27', account_id: 1, description: 'Top up', type: 'transfer', amount },
  { date: '2032-04-27', account_id: 2, description: 'To checking', type: 'transfer', amount: -amount },
];
describe('payday limits from the dated forecast', () => {
  it('reserves the remittance, early and normal payments, deferred renewals and the remaining commitment', () => {
    const p = plan(fixture());
    expect(p).toMatchObject({
      spend: 15000,
      transfer: 41600,
      transferNow: 0,
      debit: 105600,
      secondCap: 72400,
      nextSpend: 70000,
      nextDebit: 132600,
      risks: [],
    });
    expect(plan(fixture(), 18000)).toMatchObject({ transfer: 40600, secondCap: 73400 });
    expect(liveLimits(prepare(fixture()), { nextTarget: 72401 })).toMatchObject({
      nextSpend: 72400,
      nextDebit: 135000,
    });
  });
  it('counts uploaded purchases once, shrinking the plan and recomputing after edits or refunds', () => {
    const rows: Entry[] = [
      { date: '2032-04-20', description: 'Snacks', amount: -30, type: 'expense', account_id: 2 },
    ];
    expect(plan(fixture(rows))).toMatchObject({ spend: 12000, transfer: 41600, secondCap: 72400 });
    expect(plan(fixture([...rows, { ...rows[0], amount: 10 }])).spend).toBe(13000);
    expect(plan(fixture([{ ...rows[0], account_id: 1 }]))).toMatchObject({ transfer: 44600, secondCap: 69400 });
  });
  it('shows the shortfall even at zero discretionary spend when the early payment is skipped', () => {
    const p = liveLimits(prepare(fixture()), { settings: { early: 0 } });
    expect(p).toMatchObject({ spend: 0, nextSpend: 0, firstCap: 0, secondCap: 0 });
    expect(p.risks[0]).toMatchObject({ account: 'secondary', amount: 960, date: '2032-05-05' });
  });
  it('replaces estimated salary and early repayment with actuals and ignores merchant credits', () => {
    const s = fixture(early, '2032-04-22');
    expect(s.earlyPayment?.remaining).toBe(0);
    expect(plan(s)).toMatchObject({ transfer: 41600, secondCap: 72400 });
    const partial = fixture(
      [
        { ...early[2], amount: 30 },
        { ...early[2], description: 'Refund', type: 'expense', amount: 5 },
      ],
      '2032-04-22'
    );
    expect(partial.earlyPayment?.remaining).toBe(4000);
  });
  it('turns the projected top-up into only the remaining amount after reset, and advances the target', () => {
    const s = fixture(reset, '2032-04-26');
    expect(s.plan.first.month).toBe('2032-05');
    expect(s.target).toBe(150000);
    expect(plan(s)).toMatchObject({ transferNow: 41600, firstCap: 72400, spend: 70000 });
    expect(plan(fixture([...reset, ...fund(200)], '2032-04-27'))).toMatchObject({
      transferNow: 21600,
      firstCap: 72400,
    });
    expect(plan(fixture([...reset, ...fund(416)], '2032-04-27'))).toMatchObject({
      transferNow: 0,
      firstCap: 72400,
    });
  });
  it('keeps unsent money reserved through month rollover and counts actual remittances once', () => {
    const s = fixture(reset, '2032-05-01');
    expect(plan(s).transferNow).toBe(41600);
    const paid = fixture(
      [...reset, { date: '2032-05-02', description: 'Send', amount: -90, account_id: 1, type: 'transfer' }],
      '2032-05-02',
      9000
    );
    expect(plan(paid).transferNow).toBe(41600);
    expect(
      plan(paid)
        .run.days.flatMap((d) => d.events)
        .filter((e) => e.kind === 'remit' && e.date.startsWith('2032-05'))
    ).toHaveLength(0);
  });

  it('handles month end when the current automatic debit has not appeared yet', () => {
    const s = fixture(reset.slice(0, 6), '2032-04-30');
    const p = plan(s);
    expect(p).toMatchObject({ spend: 0, debit: 105600, transfer: 41600, secondCap: 72400, risks: [] });
    expect(p.first.sweep).toBe('2032-05-01');
  });
  it('retains the regular minimum when the early payment arrives just before the new statement', () => {
    const s = fixture(
      [...reset.filter((t) => t.account_id !== 3), { ...early[2], date: '2032-05-03' }],
      '2032-05-06'
    );
    expect(s.plan.first.beforePay['Red minimum']).toBe(4000);
  });
  it('leaves the top-up and caps unchanged as a scheduled bill is paid', () => {
    const s = fixture(
      [
        ...reset,
        ...fund(320),
        { date: '2032-05-02', account_id: 1, description: 'Rent', amount: -710, type: 'expense' },
      ],
      '2032-05-02'
    );
    expect(plan(s)).toMatchObject({ transferNow: 9600, firstCap: 72400 });
  });
  it('stops at the debit before borrowing for another month and proves the boundary to a cent', () => {
    const p = liveLimits(prepare(fixture()), { nextTarget: 72400 });
    expect(p.endingRoom).toBe(0);
    expect(p.transferBy).toBe('2032-05-02');
    expect(p.run.days.find((d) => d.date === p.through)?.lowRoom).toBe(0);
    const attempt = simulate(
      prepare(fixture()),
      { ...p.settings, first: p.spend, living: 72401, shopping: 0 },
      2
    );
    expect(attempt.firstRisk).toMatchObject({ account: 'checking', date: p.through, amount: 1 });
  });

  it('keeps projected interest when only another account has been updated past statement close', () => {
    const s = fixture(
      reset.filter((t) => t.account_id !== 3),
      '2032-05-06'
    );
    s.schedule.other!.through = '2032-04-15';
    expect(plan(s).risks[0]).toMatchObject({ account: 'secondary', amount: 960 });
    s.schedule.other!.through = '2032-05-06';
    expect(plan(s).risks.some((r) => r.account === 'secondary')).toBe(false);
  });
  it('respects edited bill and salary amounts while keeping existing card renewal dates', () => {
    const s = fixture();
    const first = { ...s.plan.first, salary: s.plan.first.salary + 500 };
    const second = { ...s.plan.second, beforePay: { ...s.plan.second.beforePay, Rent: 72700 } };
    expect(liveLimits(preparePlan(s, { ...s.plan, first, second }))).toMatchObject({
      debit: 105600,
      transfer: 42800,
      secondCap: 71200,
      nextSpend: 70000,
    });
  });
  it('does not re-count a dated early payment in a saved scenario', () => {
    const s = fixture();
    const p = liveLimits(prepare(s), {
      settings: {
        plans: [
          { label: 'Previous scenario', kind: 'repayment', via: 'checking', date: '2032-04-22', amount: 7000 },
        ],
      },
    });
    expect(p.events.filter((e) => e.kind === 'extra')).toHaveLength(1);
    expect(p.transfer).toBe(41600);
  });
});
