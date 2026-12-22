import { allocate, type Plan } from './payday';
import { limit, prepare, simulate, type Outlook, type Prepared, type Scenario } from './simulation';

type Settings = Pick<Scenario, 'remit' | 'extra' | 'early' | 'rate' | 'plans'>;
export interface LimitOptions {
  target?: number;
  nextTarget?: number;
  settings?: Partial<Settings>;
}

// Local bill edits are temporary. Keep the dated calendar as the source of
// truth, including late renewals beyond the short editor's second payday.
export function preparePlan(source: Outlook, plan: Plan) {
  if (source.plan === plan) return prepare(source);
  const months = source.schedule.months.map((m) => {
    const cycle = m.month === plan.first.month ? plan.first : m.month === plan.second.month ? plan.second : null;
    const tail = m.month < plan.first.month;
    if (!cycle && !tail) return m;
    const visible = (values: Record<string, number> = {}) =>
      Object.fromEntries(Object.entries(values).filter(([label]) => !/^\d{4}-\d{2} /.test(label)));
    const fromTail = (values: Record<string, number>, edits: Record<string, number> = {}) =>
      Object.fromEntries(Object.entries(values).map(([label, n]) => [label, edits[m.month + ' ' + label] ?? n]));
    const other = 'Other fixed costs';
    return {
      ...m,
      salary: cycle?.salary ?? m.salary,
      beforePay: tail
        ? fromTail(m.beforePay, plan.first.beforePay)
        : { ...m.beforePay, ...visible(cycle?.beforePay) },
      afterPay: tail
        ? fromTail(m.afterPay, plan.first.beforePay)
        : { ...m.afterPay, ...visible(cycle?.afterPay) },
      dates: { ...m.dates, [other]: m.month + '-01' },
      cardSubscriptions: tail
        ? fromTail(m.cardSubscriptions, plan.first.cardSubscriptions)
        : { ...m.cardSubscriptions, ...visible(cycle?.cardSubscriptions) },
    };
  });
  return prepare({ ...source, plan, schedule: { ...source.schedule, months } });
}

function remaining(target: number | undefined, fallback: number, used: number, cap: number, step?: number) {
  const available = Math.max(0, (target ?? fallback) - used);
  // Round an automatic plan once at the cycle level. A purchase reduces
  // the remainder by its exact cost, without rounding it down again.
  if (target === undefined && step && available > cap) {
    return Math.max(0, Math.floor((cap + used) / step) * step - used);
  }
  return Math.min(available, cap);
}

/** Price every candidate on the same calendar as the long forecast. The
 * second maximum assumes the selected first plan, never the first maximum.
 * Changes after the second automatic debit belong to a later decision. */
export function liveLimits(input: Prepared, options: LimitOptions = {}) {
  const { source, months } = input;
  const { plan, tracking, roundPlanTo } = source;
  const first = months.find((m) => m.key === plan.first.month) ?? {
    key: plan.first.month,
    pay: null,
    sweep: input.start,
    flex: { days: 0 },
  };
  const secondIndex = months.findIndex((m) => m.key === plan.second.month);
  const second = months[secondIndex];
  const through = second.sweep ?? second.end;
  const settings: Settings = {
    remit: source.remittance ?? 0,
    rate: source.pattern.rate,
    extra: 0,
    plans: [],
    ...options.settings,
  };
  const probe = (current: number, next: number) =>
    simulate(
      input,
      {
        ...settings,
        first: current,
        living: next + tracking.nextUsed,
        shopping: 0,
      },
      secondIndex + 1
    );
  const fits = (current: number, next: number) => {
    const { firstRisk } = probe(current, next);
    return !firstRisk || firstRisk.date > through;
  };
  const firstCap = !first.flex.days || plan.statementClosed ? 0 : limit(plan.cardLimit, (n) => fits(n, 0));
  const spend = remaining(
    options.target,
    source.target,
    tracking.used,
    firstCap,
    source.rolledOver ? roundPlanTo : undefined
  );
  const secondCap = !second.flex.days ? 0 : limit(plan.cardLimit, (n) => fits(spend, n));
  const nextSpend = remaining(options.nextTarget, source.nextTarget, tracking.nextUsed, secondCap, roundPlanTo);
  const run = probe(spend, nextSpend);
  const days = run.days.filter((d) => d.date <= through);
  const risks = run.risks.filter((r) => r.date <= through);
  // End the comparison at collection, before borrowing for a third cycle.
  const events = days.flatMap((d) =>
    d.events.filter((e) => d.date !== through || !['funding', 'fee'].includes(e.kind))
  );
  const other = source.schedule.other;
  let secondaryDebt = other?.debt ?? 0;
  let peak = secondaryDebt;
  for (const e of events) {
    secondaryDebt += e.secondary;
    peak = Math.max(peak, secondaryDebt);
  }
  const secondaryRoom = other?.limit ? other.limit - peak : null;
  const cash = events.filter((e) => e.cash !== 0);
  const split = cash.findIndex((e) => e.date === first.sweep && e.kind === 'debit');
  const end = split < 0 ? cash.filter((e) => e.date <= first.sweep!).length : split + 1;
  const firstFlows = cash.slice(0, end);
  const secondFlows = cash.slice(end);
  const closingBalance = firstFlows.reduce((balance, e) => balance + e.cash, plan.current);
  const endingRoom = secondFlows.reduce((balance, e) => balance + e.cash, closingBalance + plan.overdraft);
  function deadline(start: number, flows: typeof cash) {
    let room = start + plan.overdraft - plan.reserve;
    for (const e of flows) {
      if (e.kind !== 'funding') room += e.cash;
      if (room < 0) return e.date;
    }
  }
  const transferBy = deadline(closingBalance, secondFlows);
  const nowBy = deadline(plan.current, firstFlows);
  const transferNow = events.find((e) => e.openingFunding)?.amount ?? 0;
  const transfer =
    events.find((e) => e.kind === 'funding' && !e.openingFunding && e.date === first.sweep)?.amount ?? 0;
  const debit = cash.find((e) => e.kind === 'debit' && e.date === first.sweep)?.amount ?? 0;
  const nextDebit = cash.find((e) => e.kind === 'debit' && e.date === second.sweep)?.amount ?? 0;
  const wallets = new Map(Object.entries(plan.wallets ?? {}));
  const a = allocate(plan.first, wallets);
  const b = allocate(plan.second, wallets);
  return {
    firstCap,
    secondCap,
    spend,
    nextSpend,
    transferNow,
    transfer,
    debit,
    nextDebit,
    first,
    second,
    through,
    risks,
    days,
    events,
    run,
    settings,
    firstRenewals: a.rows,
    secondRenewals: b.rows,
    commitments: [...a.commitments, ...b.commitments],
    firstFlows,
    secondFlows,
    closingBalance,
    endingRoom,
    transferBy,
    nowBy,
    secondaryRoom,
    shortfall: Math.max(0, ...risks.map((r) => r.amount)),
  };
}
export type LiveLimits = ReturnType<typeof liveLimits>;
