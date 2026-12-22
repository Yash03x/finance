import { addMonths, monthKey } from './calc';
import { type Past, quantile, shiftDay, sumOf } from './explore';
import { allocate, type paydayDefaults } from './payday';
import type { CardStatement } from './types';

type Source = NonNullable<ReturnType<typeof paydayDefaults>>;
export type Outlook = Source & {
  sample?: boolean;
  schedule: NonNullable<Source['schedule']>;
  pattern: ReturnType<typeof statementPattern>;
  history: Past;
  remittance?: number;
  sentThisMonth?: number;
};
export type PlanItem = {
  label: string;
  amount: number;
  date: string;
  kind: 'purchase' | 'trip' | 'raise' | 'subscription' | 'income' | 'repayment';
  via: 'card' | 'checking';
};
export type Scenario = {
  first: number;
  living: number;
  shopping: number;
  remit: number;
  extra: number;
  early?: number;
  rate: number; // monthly secondary card interest, in basis points
  plans: PlanItem[];
};

export function statementPattern(statements: CardStatement[], asOf: string) {
  const prior = statements
    .filter((s) => s.statement_month <= monthKey(asOf) && s.statement_balance > 0)
    .sort((a, b) => b.statement_month.localeCompare(a.statement_month))
    .slice(0, 3);
  const due = quantile(prior.flatMap((s) => (s.due_date ? [Number(s.due_date.slice(-2))] : []))) ?? 20;
  // A descriptive ratio, not the contractual interest rate.
  const rate = quantile(prior.map((s) => Math.max(0, s.interest_charged / s.statement_balance) * 10000)) ?? 0;
  return { rate, due, count: prior.length };
}

const day = (month: string, n: number) => addMonths(month + '-' + String(n).padStart(2, '0'), 0);
const later = (a: string, b: string) => (a > b ? a : b);
const earlier = (a: string, b: string) => (a < b ? a : b);
type Kind =
  | 'salary'
  | 'bill'
  | 'renewal'
  | 'commitment'
  | 'everyday'
  | 'remit'
  | 'plan'
  | 'interest'
  | 'minimum'
  | 'debit'
  | 'funding'
  | 'extra'
  | 'fee';
export interface Flow {
  date: string;
  label: string;
  amount: number;
  kind: Kind;
  // Positive cash/wallet means money in. Positive card/secondary means more owed.
  cash: number;
  card: number;
  wallet: number;
  secondary: number;
  route?: string;
  deferred?: boolean;
  reserveEarly?: boolean;
  openingFunding?: boolean;
  afterSalary?: boolean;
  due?: string;
}

function flow(date: string, kind: Kind, label: string, amount: number, parts: Partial<Flow>): Flow {
  return { date, kind, label, amount, cash: 0, card: 0, wallet: 0, secondary: 0, ...parts };
}

export function prepare(source: Outlook) {
  const { schedule, asOf, plan, pattern } = source;
  const start = shiftDay(asOf, 1);
  const wallets = new Map(Object.entries(plan.wallets ?? {}));
  let flexibleStart = start;
  const months = schedule.months.map((c) => {
    const key = c.month;
    const end = day(key, 31);
    const dates = Array.from(
      { length: Number(end.slice(-2)) },
      (_, j) => key + '-' + String(j + 1).padStart(2, '0')
    ).filter((d) => d >= start);
    const fixed: Flow[] = [];
    const secondary = schedule.other;
    const minimum = secondary ? secondary.name + ' minimum' : '';
    const a = allocate(c, wallets);
    const sweep = c.sweep ? later(start, c.sweep) : null;
    const pay = c.salary ? later(start, c.pay) : null;
    const scheduled = (e: Flow) => {
      if (e.date < start) {
        e.due = e.date;
        e.date = start;
      }
      fixed.push(e);
    };
    for (const [label, amount] of Object.entries({ ...c.beforePay, ...c.afterPay })) {
      if (!amount || label === minimum || c.subscriptions.some((s) => s.label === label)) continue;
      const interest = label === 'Overdraft interest';
      const date = c.dates[label] ?? end;
      scheduled(
        flow(date, interest ? 'interest' : 'bill', label, amount, {
          cash: -amount,
          reserveEarly: !interest && Object.hasOwn(c.afterPay, label),
        })
      );
    }
    for (const r of a.rows) {
      const funding = r.amount - r.fromWallet;
      const afterReset = r.wallet && r.debitMonth && r.debitMonth > key;
      const date = afterReset && sweep ? later(sweep, r.date) : r.date;
      scheduled(
        flow(date, 'renewal', r.label, r.amount, {
          wallet: -r.fromWallet,
          cash: r.debitMonth ? 0 : -funding,
          card: r.debitMonth ? funding : 0,
          route: r.wallet,
          deferred: !!r.debitMonth && r.debitMonth > later(key, monthKey(start)),
        })
      );
    }
    for (const item of a.commitments) {
      scheduled(
        flow(item.date, 'commitment', item.label, item.remaining, {
          wallet: item.topUp - item.remaining,
          card: item.topUp,
          route: item.wallet,
          deferred: item.debitMonth > key,
        })
      );
    }
    const minAmount = c.beforePay[minimum] ?? 0;
    const close = secondary ? day(key, secondary.close) : '';
    const minDate = later(start, day(key, pattern.due));
    // Another account can advance the forecast beyond statement close.
    // Keep an outstanding estimate until this card's own coverage catches up.
    const unconfirmed = secondary?.through && secondary.through < close;
    const interestDate = close >= start || unconfirmed ? later(start, close) : '';
    // A spending cycle runs from the day after a reset to the next
    // payday/cutoff. Split the exact allowance over those days in cents.
    const until = earlier(c.pay, c.cutoff);
    const last = later(flexibleStart, shiftDay(until, -1));
    const flexDays =
      sweep && flexibleStart < c.cutoff
        ? Math.max(1, 1 + (Date.parse(last) - Date.parse(flexibleStart)) / 86400000)
        : 0;
    const flex = { start: flexibleStart, days: flexDays, first: key === plan.first.month };
    if (sweep) flexibleStart = shiftDay(sweep, 1);
    return {
      key,
      dates,
      end,
      pay,
      sweep,
      cutoff: c.cutoff,
      salary: c.salary,
      fixed,
      minAmount,
      minDate,
      interestDate,
      flex,
    };
  });
  // A full month has no forecast days. Keep any unmatched bills on the
  // first projected day, without creating a phantom month or an extra salary.
  if (!months[0].dates.length) {
    const prior = months.shift()!;
    const carry = [...prior.fixed];
    if (prior.minAmount && schedule.other) {
      carry.push(
        flow(start, 'minimum', schedule.other.name + ' overdue minimum', prior.minAmount, {
          cash: -prior.minAmount,
          secondary: -prior.minAmount,
          due: prior.end,
        })
      );
    }
    if (prior.sweep) {
      const amount =
        plan.cardDebt -
        (plan.nextCycleDebt ?? 0) +
        sumOf(
          prior.fixed.filter((e) => e.card && !e.deferred && (e.due ?? e.date) < prior.cutoff),
          (e) => e.card
        );
      carry.push(
        flow(start, 'debit', source.mainCard + ' uncollected debit', amount, {
          cash: -amount,
          card: -amount,
          due: prior.end,
        })
      );
    }
    months[0].fixed.unshift(...carry);
  }
  return { source, months, start };
}

export type Prepared = ReturnType<typeof prepare>;
type Month = Prepared['months'][number];

export type Risk = {
  date: string;
  amount: number;
  label: string;
  reason: string;
  account: 'main' | 'secondary' | 'checking';
};
export type Position = {
  cash: number;
  card: number;
  secondary: number;
  wallet: number;
  net: number;
  room: number;
  cardRoom: number;
};
export type ForecastDay = Position & {
  date: string;
  events: Flow[];
  risk: Risk | null;
  risks: Risk[];
  lowRoom: number;
  lowCardRoom: number;
};
export type ForecastMonth = Position & {
  month: string;
  pay: string | null;
  sweep: string | null;
  salary: number;
  debit: number;
  transfer: number;
  minimum: number;
  extra: number;
  interest: number;
  spending: number;
  change: number;
  low: ForecastDay;
  risk: Risk | null;
};
export type Simulation = {
  opening: Position;
  days: ForecastDay[];
  months: ForecastMonth[];
  firstRisk: Risk | null;
  risks: Risk[];
};

function datedFlows(input: Prepared, s: Scenario, count: number) {
  const events = new Map<string, Flow[]>();
  const add = (e: Flow) => {
    if (e.amount <= 0) return;
    if (!events.has(e.date)) events.set(e.date, []);
    events.get(e.date)!.push(e);
  };
  const { earlyPayment, schedule, remitFrom, asOf, sentThisMonth } = input.source;
  if (earlyPayment && schedule.other) {
    const date = later(input.start, earlyPayment.date);
    const alreadyPlanned = sumOf(
      s.plans.filter((p) => p.kind === 'repayment' && p.date >= date && p.date < earlyPayment.until),
      (p) => p.amount
    );
    const amount = Math.min(s.early ?? earlyPayment.remaining, earlyPayment.remaining) - alreadyPlanned;
    add(
      flow(date, 'extra', schedule.other.name + ' early payment', amount, {
        cash: -amount,
        secondary: -amount,
        afterSalary: true,
      })
    );
  }
  for (const m of input.months.slice(0, count + 1)) {
    m.fixed.forEach(add);
    if (m.pay) {
      const raise = sumOf(
        s.plans.filter((p) => p.kind === 'raise' && p.date <= m.pay!),
        (p) => p.amount
      );
      add(flow(m.pay, 'salary', 'Salary', m.salary + raise, { cash: m.salary + raise }));
    }
    if ((remitFrom ? m.key >= remitFrom : m.key > monthKey(asOf)) && s.remit) {
      const remaining = s.remit - (m.key === monthKey(asOf) ? (sentThisMonth ?? 0) : 0);
      add(flow(later(input.start, day(m.key, 2)), 'remit', 'Transfer to India', remaining, { cash: -remaining }));
    }
    const flex = m.flex;
    const used = m.key === input.source.plan.second.month ? input.source.tracking.nextUsed : 0;
    const allowance = flex.first ? s.first : Math.max(0, s.living + s.shopping - used);
    for (let i = 0; allowance > 0 && i < flex.days; i++) {
      const amount = Math.floor((allowance * (i + 1)) / flex.days) - Math.floor((allowance * i) / flex.days);
      const date = shiftDay(flex.start, i);
      add(flow(date, 'everyday', 'Everyday plan', amount, { card: amount }));
    }
    for (const item of s.plans) {
      if (item.kind === 'raise' || monthKey(item.date) > m.key) continue;
      if (item.kind !== 'subscription' && monthKey(item.date) !== m.key) continue;
      const date = day(m.key, Number(item.date.slice(-2)));
      if (date < input.start) continue;
      if (item.kind === 'repayment') {
        add(flow(date, 'extra', item.label, item.amount, { cash: -item.amount, secondary: -item.amount }));
      } else {
        add(
          flow(
            date,
            'plan',
            item.label,
            item.amount,
            item.kind === 'income'
              ? { cash: item.amount }
              : item.via === 'card'
                ? { card: item.amount }
                : { cash: -item.amount }
          )
        );
      }
    }
  }
  return events;
}

/** Model checking, its automatic-debit card, earmarked wallets and an
 * optional second card. If a limit fails, keep projecting obligations and
 * surface the first failure. Never insert imaginary income to repair a gap. */
export function simulate(input: Prepared, s: Scenario, count = 13): Simulation {
  const { source, months } = input;
  const { plan, schedule, mainCard, currentAccount } = source;
  const other = schedule.other;
  const timeline = datedFlows(input, s, count);
  let cash = plan.current;
  let card = plan.cardDebt;
  let deferred = months[0].key === plan.first.month ? (plan.nextCycleDebt ?? 0) : 0;
  let secondary = other?.debt ?? 0;
  let wallet = sumOf(Object.values(plan.wallets ?? {}), (n) => n);
  let usedOverdraft = cash < 0;
  const position = (): Position => ({
    cash,
    card,
    secondary,
    wallet,
    net: cash + wallet - card - secondary,
    room: cash + plan.overdraft,
    cardRoom: plan.cardLimit - card,
  });
  const opening = position();
  const days: ForecastDay[] = [];
  const results: ForecastMonth[] = [];
  const firstRisks = new Map<Risk['account'], Risk>();
  let automatic = false;
  const reserve = plan.reserve;
  const interest = () => Math.round((secondary * s.rate) / 10000);

  function neededAfterReset(m: Month | undefined, next: Month | undefined, date: string) {
    let need = reserve;
    for (const due of [m, next]) {
      if (!due) continue;
      if (due.minDate > date && (due === m || !due.pay || due.minDate <= due.pay))
        need += Math.min(due.minAmount, secondary + (due.interestDate > date ? interest() : 0));
      for (const d of due.dates) {
        if (d <= date) continue;
        for (const e of timeline.get(d) ?? []) {
          if (
            e.cash >= 0 ||
            (due !== m && due.pay && !e.reserveEarly && (d > due.pay || (e.afterSalary && d === due.pay)))
          )
            continue;
          if (date === source.asOf && (e.kind === 'plan' || e.kind === 'debit')) continue;
          if (e.kind === 'interest' && !usedOverdraft && cash >= 0) continue;
          need -= e.cash;
        }
      }
    }
    return need;
  }
  for (let i = 0; i < Math.min(count, months.length); i++) {
    const m = months[i];
    const startNet = position().net;
    let debit = 0,
      transfer = 0,
      minimum = 0,
      extra = 0,
      costs = 0,
      salary = 0,
      spending = 0;
    let low: ForecastDay | undefined,
      risk: Risk | null = null;
    for (const date of m.dates) {
      const dailyRisks = new Map<Risk['account'], Risk>();
      let lowRoom = cash + plan.overdraft;
      let lowCardRoom = plan.cardLimit - card;
      const events: Flow[] = [];
      const flag = (account: Risk['account'], amount: number, reason: string, label: string) => {
        if (amount <= 0) return;
        const problem = { date, account, label, amount, reason: reason + ' limit' };
        if (!dailyRisks.has(account)) dailyRisks.set(account, problem);
        if (!firstRisks.has(account)) firstRisks.set(account, problem);
        risk ??= problem;
      };
      const check = (label: string) => {
        flag('checking', reserve - cash - plan.overdraft, currentAccount, label);
        flag('main', card - plan.cardLimit, mainCard, label);
        if (other?.limit) flag('secondary', secondary - other.limit, other.name, label);
      };
      const apply = (e: Flow) => {
        if (!e.amount) return;
        events.push(e);
        cash += e.cash;
        card += e.card;
        wallet += e.wallet;
        secondary += e.secondary;
        lowRoom = Math.min(lowRoom, cash + plan.overdraft);
        lowCardRoom = Math.min(lowCardRoom, plan.cardLimit - card);
        usedOverdraft ||= cash < 0;
        if (e.kind === 'salary') salary += e.cash;
        if (e.kind === 'interest' || e.kind === 'fee') costs += e.amount;
        if (e.card > 0 && !automatic && m.sweep && (e.deferred ?? date >= m.cutoff)) deferred += e.card;
        spending += Math.max(0, e.card + e.secondary - e.cash - e.wallet);
        check(e.label);
      };
      const fund = (need: number, openingFunding = false) => {
        const required = Math.max(0, need - cash - plan.overdraft);
        const limit = Math.min(plan.cardLimit - card - plan.fee, plan.transferLimit);
        const amount = Math.max(0, Math.min(required, limit));
        if (!amount) return;
        transfer += amount;
        const label = openingFunding ? 'Remaining top-up to checking' : 'Manual top-up to checking';
        apply(flow(date, 'funding', label, amount, { cash: amount, card: amount, openingFunding }));
        apply(flow(date, 'fee', 'Transfer fee', plan.fee, { card: plan.fee }));
      };
      check('Opening balance');
      // When the reset posts it vanishes from the future calendar. Recheck
      // the bills up to payday against today's actual checking balance. Any
      // received top-up is already in that balance and reduces this amount.
      if (
        date === input.start &&
        source.lastSweep &&
        (source.rolledOver || !m.sweep) &&
        !source.salaryReceived &&
        !plan.statementClosed
      ) {
        const first = m.sweep ? m : months[i + 1];
        if (first?.pay && first.pay >= date && source.lastSweep >= addMonths(first.key + '-01', -1))
          fund(neededAfterReset(m.sweep ? undefined : m, first, source.asOf), true);
      }
      const scheduled = timeline.get(date) ?? [];
      // Check same-day autopayments before payroll. A later credit can
      // restore the closing balance without preventing an earlier shortfall.
      const autopay = (e: Flow) => e.kind === 'bill' || (e.kind === 'renewal' && !e.deferred);
      for (const e of scheduled) if (autopay(e)) apply(e);
      if (m.interestDate === date && secondary) {
        const charge = interest();
        apply(flow(date, 'interest', other!.name + ' estimated interest', charge, { secondary: charge }));
      }
      if (m.minDate === date && m.minAmount) {
        minimum = Math.min(secondary, m.minAmount);
        apply(flow(date, 'minimum', other!.name + ' minimum', minimum, { cash: -minimum, secondary: -minimum }));
      }
      for (const e of scheduled) if (e.kind === 'salary') apply(e);
      for (const e of scheduled) {
        if (e.kind === 'salary' || autopay(e) || (e.kind === 'interest' && !usedOverdraft)) continue;
        if (m.sweep === date && e.route && e.deferred) continue;
        if (e.kind === 'debit') {
          debit += e.amount;
          apply(e);
          // A previous month's uncollected debit has just cleared. Price
          // this month's bills against the restored card limit.
          fund(neededAfterReset(undefined, m, date));
          continue;
        }
        if (e.kind === 'extra' || e.kind === 'minimum') {
          const amount = Math.min(secondary, e.amount);
          if (e.kind === 'extra') extra += amount;
          else minimum += amount;
          apply({ ...e, amount, cash: -amount, secondary: -amount });
          continue;
        }
        apply(e);
      }
      if (date === m.sweep) {
        const collection = Math.max(0, card - deferred);
        debit += collection;
        apply(
          flow(date, 'debit', mainCard + ' automatic debit', collection, { cash: -collection, card: -collection })
        );
        deferred = 0;
        automatic = true;
        for (const e of scheduled) if (e.route && e.deferred) apply({ ...e, deferred: false });
        const need = neededAfterReset(m, months[i + 1], date);
        fund(need);
        // Extra payments can only use surplus cash. Borrowing from another
        // account to make the simulation look debt-free is never automatic.
        const surplus = Math.max(0, Math.min(secondary, s.extra, cash - need));
        extra += surplus;
        if (surplus)
          apply(
            flow(date, 'extra', other!.name + ' extra repayment', surplus, {
              cash: -surplus,
              secondary: -surplus,
            })
          );
      }
      const risks = [...dailyRisks.values()];
      const point: ForecastDay = {
        date,
        events,
        risk: risks[0] ?? null,
        risks,
        lowRoom,
        lowCardRoom,
        ...position(),
      };
      days.push(point);
      if (!low || low.lowRoom > point.lowRoom) low = point;
    }
    automatic = false;
    if (Number(m.key.slice(-2)) % 3 === 0) usedOverdraft = cash < 0;
    if (low) {
      const finish = position();
      results.push({
        month: m.key,
        pay: m.pay,
        sweep: m.sweep,
        salary,
        debit,
        transfer,
        minimum,
        extra,
        interest: costs,
        spending,
        change: finish.net - startNet,
        low,
        risk,
        ...finish,
      });
    }
  }
  const risks = [...firstRisks.values()];
  return { opening, days, months: results, firstRisk: risks[0] ?? null, risks };
}

export function payoff(run: Simulation) {
  function staysClear(ok: (m: ForecastMonth) => boolean) {
    let index = run.months.length;
    while (index > 0 && ok(run.months[index - 1])) index--;
    return run.months[index]?.month ?? null;
  }
  return {
    secondary: staysClear((m) => m.secondary === 0),
    checking: staysClear((m) => m.cash >= 0),
    clear: staysClear((m) => m.secondary === 0 && m.cash >= m.card),
    interest: sumOf(run.months, (m) => m.interest),
  };
}

function purchaseHorizon(input: Prepared, date: string) {
  const keys = input.months.filter((m) => m.pay && m.pay >= date).slice(0, 3);
  return { keys, length: input.months.indexOf(keys.at(-1)!) + 1 };
}

function withinLimits(run: Simulation) {
  const last = run.months.at(-1);
  return !!last && !run.firstRisk && last.net >= Math.min(0, run.opening.net);
}

// Integer search keeps the reported maximum on the affordable side of the
// boundary, including the point where a manual transfer first incurs a fee.
export function limit(max: number, can: (n: number) => boolean) {
  let low = 0,
    high = max;
  if (!can(0)) return 0;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (can(mid)) low = mid;
    else high = mid - 1;
  }
  return low;
}

export function purchaseLimits(input: Prepared, s: Scenario, date: string) {
  const { keys, length } = purchaseHorizon(input, date);
  if (keys.length !== 3 || date < input.start) return null;
  const capacity = (via: PlanItem['via'], max: number) =>
    limit(max, (amount) => {
      const item: PlanItem = { date, kind: 'purchase', via, amount, label: 'Purchase' };
      return withinLimits(simulate(input, { ...s, plans: [...s.plans, item] }, length));
    });
  return { checking: capacity('checking', 99999999), card: capacity('card', input.source.plan.cardLimit) };
}

export function comparePurchase(input: Prepared, s: Scenario, item: PlanItem) {
  const { keys, length } = purchaseHorizon(input, item.date);
  const original = simulate(input, s, length);
  const revised = simulate(input, { ...s, plans: [...s.plans, item] }, length);
  const checks = keys.map((m) => {
    const a = original.months.find((r) => r.month === m.key)!;
    const b = revised.months.find((r) => r.month === m.key)!;
    return { original: a, revised: b, change: b.net - a.net };
  });
  const fits = checks.length === 3 && withinLimits(revised);
  return { checks, original, revised, fits };
}

// Evaluate one extra commitment or a different monthly allowance. Include
// the following statement so a year-end card purchase cannot fall off the test.
export function budget(input: Prepared, s: Scenario, travelDate: string) {
  const fits = (scenario: Scenario) => withinLimits(simulate(input, scenario, 14));
  const max = input.source.plan.cardLimit;
  const monthly = limit(max, (n) => fits({ ...s, living: n, shopping: 0 }));
  const travel = limit(max, (n) =>
    fits({
      ...s,
      plans: [...s.plans, { kind: 'trip', date: travelDate, label: 'Additional trip', amount: n, via: 'card' }],
    })
  );
  return { monthly, travel, baseFits: fits(s) };
}

// Try one additional booking in each remaining month in order. Failed
// months are skipped and never counted as a funded trip.
export function tripSlots(input: Prepared, s: Scenario, start: string, amount: number) {
  const slots: PlanItem[] = [];
  if (!amount || start < input.start) return slots;
  for (let n = 0; n < 13; n++) {
    const date = addMonths(start, n);
    if (date > input.months[12].end) break;
    const proposal: PlanItem = { date, kind: 'trip', via: 'card', amount, label: 'Trip ' + (slots.length + 1) };
    const run = simulate(input, { ...s, plans: [...s.plans, ...slots, proposal] }, 14);
    if (withinLimits(run)) slots.push(proposal);
  }
  return slots;
}
