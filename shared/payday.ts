import { addMonths, monthKey } from './calc';
import type { AccountWithBalance, CardAuthorization, Transaction } from './types';

// All amounts in the model are integer cents. A card reset restores capacity,
// never income. Funding the next month's bills uses part of that same card.
export const cents = (euros: number) => Math.round(euros * 100);
const positive = (n: number) => Math.max(0, n);
const sum = (items: number[]) => items.reduce((a, b) => a + b, 0);

export type Renewal = {
  label: string;
  date: string;
  account: string;
  wallet?: string;
  debitMonth?: string;
};

export interface Commitment {
  label: string;
  tripId: number;
  date: string;
  wallet: string;
  total: number;
  paid: number;
  remaining: number;
  debitMonth: string;
}

export interface Cycle {
  month: string;
  salary: number;
  beforePay: Record<string, number>;
  afterPay: Record<string, number>;
  cardSubscriptions?: Record<string, number>;
  subscriptions?: Renewal[];
  commitments?: Commitment[];
}

function price(cycle: Cycle, label: string) {
  return cycle.beforePay[label] ?? cycle.afterPay[label] ?? cycle.cardSubscriptions?.[label] ?? 0;
}

export function subscriptionTotal(cycle: Cycle) {
  return sum((cycle.subscriptions ?? []).map(s => price(cycle, s.label)));
}

// Draw a wallet down in renewal order across both months. Only the uncovered
// part needs funding. Scenario edits must replay the allocation.
export function allocate(cycle: Cycle, wallets: Map<string, number>) {
  let before = sum(Object.values(cycle.beforePay));
  let later = sum(Object.values(cycle.afterPay));
  let card = sum(Object.values(cycle.cardSubscriptions ?? {}));
  let deferred = 0;
  let afterResetTopUp = 0;
  const rows: (Renewal & { amount: number; fromWallet: number })[] = [];
  const commitments: (Commitment & { topUp: number })[] = [];
  const items = [...(cycle.subscriptions ?? []), ...(cycle.commitments ?? [])];
  for (const s of items.sort((a, b) => a.date.localeCompare(b.date))) {
    const amount = 'remaining' in s ? s.remaining : price(cycle, s.label);
    const balance = s.wallet ? wallets.get(s.wallet) ?? 0 : 0;
    const fromWallet = Math.min(balance, amount);
    if (s.wallet) wallets.set(s.wallet, balance - fromWallet);
    if ('remaining' in s) {
      commitments.push({ ...s, topUp: amount - fromWallet });
      continue;
    }
    if (s.wallet) {
      if (s.debitMonth) card -= fromWallet;
      else if (Object.hasOwn(cycle.beforePay, s.label)) before -= fromWallet;
      else later -= fromWallet;
    }
    if (s.debitMonth && s.debitMonth > cycle.month) {
      deferred += amount - fromWallet;
      if (s.wallet) afterResetTopUp += amount - fromWallet;
    }
    rows.push({ ...s, amount, fromWallet });
  }
  return { before, later, deferred, afterResetTopUp, rows, commitments, card: card - deferred };
}

export interface Plan {
  current: number;
  cardDebt: number;
  cardLimit: number;
  overdraft: number;
  reserve: number;
  fee: number;
  transferLimit: number;
  wallets?: Record<string, number>;
  nextCycleDebt?: number;
  statementClosed?: boolean;
  first: Cycle;
  second: Cycle;
}

export function project(plan: Plan, requested: number, nextRequested: number) {
  const { current, cardDebt, cardLimit, overdraft, reserve, fee, transferLimit, first, second } = plan;
  const wallets = new Map(Object.entries(plan.wallets ?? {}));
  const a = allocate(first, wallets);
  const b = allocate(second, wallets);
  const { before, later } = a;
  // Unposted renewals on the main card consume repayment capacity directly.
  // They never need a separate transfer to checking.
  const commitments = [...a.commitments, ...b.commitments];
  const committed = sum(commitments.filter(c => c.debitMonth <= first.month).map(c => c.topUp));
  const nextCommitted = sum(commitments.filter(c => c.debitMonth === second.month).map(c => c.topUp));
  const cardBills = a.card + committed;
  const nextCardBills = a.deferred + b.card + nextCommitted;
  const nextCycleDebt = plan.nextCycleDebt ?? 0;
  const firstDebt = cardDebt - nextCycleDebt + cardBills;
  const nextBills = b.before + b.later;
  const beforePay = current + overdraft - before;
  const afterPay = beforePay + first.salary - firstDebt - later;
  // Do not propose a first-cycle purchase that already makes the second
  // cycle's necessary transfer impossible to repay or fit on the card.
  // A renewal on the final payday may belong to a later statement. Keep
  // the funds available without adding it to the wrong automatic debit.
  const nextCapacity = Math.min(cardLimit, second.salary) - nextCycleDebt - nextCardBills - b.deferred;
  const maxFunding = Math.min(transferLimit, positive(nextCapacity - fee));
  // A manual wallet top-up waits for the reset, so it only uses the new limit.
  const limitUsed = cardDebt + cardBills + a.deferred - a.afterResetTopUp;
  const firstCap = plan.statementClosed || beforePay < 0 || nextCapacity < 0 ? 0 : positive(Math.min(
    cardLimit - limitUsed, afterPay - reserve, afterPay - reserve - nextBills + maxFunding,
  ));
  const spend = Math.min(firstCap, positive(requested));
  const remaining = afterPay - spend;
  const required = positive(nextBills + reserve - remaining);
  const transfer = Math.min(required, maxFunding);
  const fundedOnCard = transfer + (transfer > 0 ? fee : 0);
  // The same missing funds can affect several checkpoints. Show each gap,
  // but do not add them together.
  const gaps = {
    beforePay: positive(-beforePay),
    repayment: positive(reserve - remaining),
    cardLimit: positive(limitUsed - cardLimit),
    nextCard: positive(-nextCapacity),
    nextBills: positive(required - transfer),
  };
  const shortfall = Math.max(...Object.values(gaps));
  const secondCap = shortfall ? 0 : positive(nextCapacity - fundedOnCard);
  const nextSpend = Math.min(secondCap, positive(nextRequested));
  const nextDebit = fundedOnCard + nextCycleDebt + nextCardBills + nextSpend;
  return {
    before, later, beforePay, firstCap, spend, cardBills, debit: firstDebt + spend, remaining,
    nextBills, transfer, fundedOnCard, shortfall, gaps, secondCap, nextSpend,
    firstRenewals: a.rows, secondRenewals: b.rows, nextCycleDebt, laterReserve: b.deferred,
    nextCardBills, nextDebit, commitments, committed, nextCommitted,
    endingRoom: remaining + transfer - nextBills + second.salary - nextDebit - b.deferred,
  };
}

type Entry = Pick<Transaction, 'account_id' | 'date' | 'description' | 'amount' | 'type' | 'statement_cycle_start' | 'trip_id'>
  & Partial<Pick<Transaction, 'id' | 'transfer_group_id' | 'category'>>;
type Hold = Pick<CardAuthorization, 'account_id' | 'date' | 'description' | 'amount' | 'status' | 'posted_transaction_id'>;
type Balance = Pick<AccountWithBalance, 'id' | 'name' | 'balance' | 'pending_balance' | 'credit_limit' | 'cycle_day' | 'data_through' | 'last_txn_date'>;

/** Local plan inputs in cents. Match statements with literal fragments. */
export interface PaydayProfile {
  current: string;
  card: string;
  overdraft: number;
  target: number;
  nextTarget: number;
  initialPlanDate?: string;
  earlyPayment?: { date: string; amount: number };
  remitFrom?: string;
  roundPlanTo?: number;
  payday?: string;
  usualPayday?: number;
  otherCard?: string;
  minimum?: number;
  quarterlyInterest?: number;
  commitments?: { label: string; tripId: number; contains: string[]; total: number; wallet: string; date: string }[];
  bills: {
    label: string;
    contains: string[];
    also?: string;
    amount: number;
    from?: string;
    through?: string;
    afterPay?: boolean;
    dueDay?: number;
    lastAmount?: number;
    subscriptionDay?: number;
    onCard?: boolean;
    wallet?: string;
    cardTopUpMonth?: string;
  }[];
}

export const demoProfile: PaydayProfile = {
  current: 'Checking', card: 'Travel card', overdraft: 0, target: 0, nextTarget: 0,
  bills: [
    { label: 'Rent', contains: ['rent'], amount: 120000 },
    { label: 'Electricity', contains: ['electricity'], amount: 9500 },
  ],
};

// CSV imports infer income/expense from the amount sign. Use explicit
// issuer wording in the forecast without relabelling the original booking.
const isSweep = (t: Entry) => t.amount < 0 && (
  (t.type === 'transfer' && /card repayment/i.test(t.description ?? '')) ||
  /abrechnung kreditkarte|card sweep|automatic card repayment/i.test(t.description ?? ''));
const isCardPurchase = (t: Entry) => (t.type === 'expense' &&
  !/^revolut\*+\d+\*/i.test(t.description ?? '')) ||
  (t.type === 'income' && t.amount > 0 && /\b(refund(?:ed)?|retoure|rückerstattung|erstattung)\b/i
    .test((t.description ?? '') + ' ' + (t.category ?? '')));

function activeInMonth(bill: PaydayProfile['bills'][number], month: string) {
  return (!bill.from || month >= bill.from) && (!bill.through || month <= bill.through);
}

export function matchesMerchant(bill: PaydayProfile['bills'][number], row: Entry | Hold) {
  const description = (row.description ?? '').toLowerCase();
  return bill.contains.some(text => description.includes(text.toLowerCase()))
    && (!bill.also || description.includes(bill.also.toLowerCase()));
}

function trackedPurchases(cardId: number, since: string, entries: Entry[], holds: Hold[],
  purchaseDate: (row: Entry) => string, fixed: Set<Entry | Hold>, included: (row: Entry | Hold) => boolean) {
  let reserved = 0;
  for (const h of holds) {
    if (h.account_id !== cardId || fixed.has(h) || !included(h) || h.posted_transaction_id != null) continue;
    if (h.status === 'pending' && h.date >= since && !/revolut/i.test(h.description)) {
      reserved += positive(-cents(h.amount));
    }
  }
  let posted = 0;
  for (const t of entries) {
    if (t.account_id !== cardId || !isCardPurchase(t) || fixed.has(t) || !included(t)) continue;
    if (purchaseDate(t) >= since) posted -= cents(t.amount);
  }
  // Refunds may restore the target but cannot increase it above its original value.
  return { cardId, since, reserved, used: positive(posted + reserved) };
}

export function paydayDefaults(accounts: Balance[], entries: Entry[], holds: Hold[] = [], profile = demoProfile,
  calendarMonths = 0) {
  const bank = accounts.find(a => a.name === profile.current);
  const card = accounts.find(a => a.name === profile.card);
  const other = accounts.find(a => a.name === profile.otherCard);
  if (!bank || !card || !card.credit_limit) return null;
  const names = new Set([profile.current, profile.card, profile.otherCard,
    ...profile.bills.map(b => b.wallet), ...(profile.commitments ?? []).map(c => c.wallet)]);
  const asOf = [
    ...accounts.filter(a => names.has(a.name)).flatMap(a => [a.data_through, a.last_txn_date]),
    ...holds.filter(h => h.status === 'pending' && accounts.some(a => a.id === h.account_id && names.has(a.name))).map(h => h.date),
  ].filter((d): d is string => !!d).sort().at(-1);
  if (!asOf) return null;
  const month = monthKey(asOf);
  const rows = entries.filter(t => t.account_id === bank.id && t.date <= asOf)
    .sort((a, b) => b.date.localeCompare(a.date));
  const debits = rows.filter(t => t.amount < 0);
  const salaries = rows.filter(t => t.amount > 0 && (/salary|lohn\/gehalt/i.test(t.description ?? '')
    || (t.type === 'income' && /^(salary|gehalt)$/i.test(t.category ?? ''))));
  const salary = cents(salaries[0]?.amount ?? 0);
  const destinations = new Map(entries.filter(t => t.transfer_group_id && t.type === 'transfer' && t.amount > 0)
    .map(t => [t.transfer_group_id, t.account_id]));
  const lastSweep = debits.find(t => {
    if (!isSweep(t)) return false;
    const to = destinations.get(t.transfer_group_id);
    if (to != null) return to === card.id;
    return !other || !t.description?.toLowerCase().includes(other.name.toLowerCase());
  })?.date;
  const swept = lastSweep?.startsWith(month);
  const following = (m: string) => monthKey(addMonths(m + '-01', 1));
  // An authorization can settle in the following month. Keep its original
  // purchase date for both subscription matching and discretionary tracking.
  const purchaseDates = new Map<number, string>();
  for (const h of holds) {
    if (h.status === 'posted' && h.posted_transaction_id != null) purchaseDates.set(h.posted_transaction_id, h.date);
  }
  const purchaseDate = (t: Entry) => t.id == null ? t.date : purchaseDates.get(t.id) ?? t.date;
  const fixed = new Set<Entry | Hold>();
  const covered = new Set<string>();
  const subscriptions = profile.bills.filter(b => b.subscriptionDay != null);
  const wallets: Record<string, number> = {};
  const matchedIds = new Set([bank.id, card.id]);
  for (const { wallet } of [...subscriptions, ...(profile.commitments ?? [])]) {
    if (!wallet) continue;
    const account = accounts.find(a => a.name === wallet);
    if (!account) continue;
    wallets[wallet] = positive(cents(account.balance) + cents(account.pending_balance ?? 0));
    matchedIds.add(account.id);
  }
  const debitMonth = (date: string) => {
    const m = monthKey(date);
    const cutoff = card.cycle_day && addMonths(m + '-' + String(card.cycle_day).padStart(2, '0'), 0);
    return cutoff && date >= cutoff ? following(m) : m;
  };
  // Use the issuer's cycle when available, including for late settlements.
  // The card balance spans both statements between cutoff and collection.
  const firstMonth = swept ? following(month) : month;
  const billedIn = (row: Entry | Hold) => {
    if ('statement_cycle_start' in row && row.statement_cycle_start) {
      return following(monthKey(row.statement_cycle_start));
    }
    return debitMonth('type' in row ? purchaseDate(row) : row.date);
  };
  const deferred = (row: Entry | Hold) => !swept && row.account_id === card.id &&
    row.date <= asOf && billedIn(row) > month;
  const nextCycleDebt = positive(-sum([
    ...entries.filter(t => deferred(t) && (isCardPurchase(t) || t.amount < 0)),
    ...holds.filter(h => deferred(h) && h.status === 'pending' && h.posted_transaction_id == null),
  ].map(t => cents(t.amount))));
  const matchSubscription = (row: Entry | Hold, date: string) => {
    if (date > asOf) return;
    const m = monthKey(date);
    const bill = subscriptions.find(b => activeInMonth(b, m)
      && b.amount === Math.abs(cents(row.amount)) && matchesMerchant(b, row));
    if (!bill) return;
    fixed.add(row);
    if (row.amount < 0) covered.add(m + ':' + bill.label);
  };
  if (subscriptions.length) {
    for (const t of entries) {
      if (t.type === 'expense') matchSubscription(t, purchaseDate(t));
    }
    // Only holds on balances included in the projection replace a reserve.
    for (const h of holds) {
      if (h.status === 'pending' && h.posted_transaction_id == null && matchedIds.has(h.account_id)) matchSubscription(h, h.date);
    }
  }
  const commitments = (profile.commitments ?? []).map(({ contains, ...item }) => {
    const walletId = accounts.find(a => a.name === item.wallet)?.id;
    const payments = entries.filter(t => t.date <= asOf && t.account_id === walletId && t.type === 'expense'
      && t.trip_id === item.tripId && matchesMerchant({ ...item, amount: item.total, contains }, t));
    const paid = positive(sum(payments.map(t => -cents(t.amount))));
    const due = debitMonth(item.date);
    return { ...item, paid, remaining: positive(item.total - paid), debitMonth: due < firstMonth ? firstMonth : due };
  });
  const day = (m:string, n:number) => addMonths(m + '-' + String(n).padStart(2,'0'), 0);
  const onPayday = (m:string) => profile.payday?.startsWith(m) ? profile.payday : day(m,profile.usualPayday ?? 31);
  const billHistory = new Map(profile.bills.map(bill => {
    const matches = debits.filter(t => (!bill.from || monthKey(t.date) >= bill.from) && matchesMerchant(bill,t));
    // Instalments can be split into principal and interest on the same day.
    // Neither a partial payment nor an unrelated purchase clears the reserve.
    const match = !bill.through ? matches[0] : matches.find(t => {
      const expected = bill.through === monthKey(t.date) ? bill.lastAmount ?? bill.amount : bill.amount;
      return cents(-t.amount) === expected ||
        sum(matches.filter(b => b.date === t.date).map(b => cents(-b.amount))) === expected;
    });
    return [bill, match];
  }));
  const fromChecking = new Set(debits.flatMap(t => t.transfer_group_id ? [t.transfer_group_id] : []));
  const payments = entries.filter(t => t.account_id === other?.id && t.date <= asOf && t.amount > 0 &&
    (t.type === 'transfer' || t.type === 'income') &&
    ((t.transfer_group_id && fromChecking.has(t.transfer_group_id)) || /repayment|payment from|einzahlung/i.test(t.description ?? '')));
  const early = profile.earlyPayment;
  // This is a one-off assumption for the upcoming statement. Never turn a
  // refund into a payment or roll an unconfirmed early payment into later bills.
  const close = other?.cycle_day ?? 1;
  const earlyMonth = early && monthKey(early.date);
  const until = early && earlyMonth && day(early.date < day(earlyMonth,close) ? earlyMonth : following(earlyMonth), close);
  const earlyPayment = early && other && until && asOf < until ? {
    ...early, until, remaining: positive(early.amount -
      sum(payments.filter(t => t.date >= early.date).map(t => cents(t.amount)))),
  } : undefined;
  function cycle(m: string, stopAtPayday = false) {
    const beforePay: Record<string, number> = {};
    const afterPay: Record<string, number> = {};
    const cardSubscriptions: Record<string, number> = {};
    const renewals: Renewal[] = [];
    const payDay = Number(onPayday(m).slice(-2));
    for (const bill of profile.bills) {
      if (!activeInMonth(bill, m)) continue;
      if (bill.subscriptionDay != null) {
        const late = bill.subscriptionDay > payDay;
        if ((late && stopAtPayday) || covered.has(m + ':' + bill.label)) continue;
        const topUp = bill.cardTopUpMonth === m;
        const onCard = bill.onCard || topUp;
        const group = onCard ? cardSubscriptions : late ? afterPay : beforePay;
        group[bill.label] = bill.amount;
        const date = addMonths(m + '-' + String(bill.subscriptionDay).padStart(2, '0'), 0);
        renewals.push({ label: bill.label, date, account: onCard ? profile.card : profile.current,
          wallet: bill.wallet, debitMonth: topUp ? following(m) : bill.onCard ? debitMonth(date) : undefined });
        continue;
      }
      const match = billHistory.get(bill);
      if (match?.date.startsWith(m)) continue;
      const unpaid = bill.afterPay ? afterPay : beforePay;
      unpaid[bill.label] = match && !bill.through ? cents(-match.amount)
        : m === bill.through ? bill.lastAmount ?? bill.amount : bill.amount;
    }
    const paid = payments.some(t => t.date.startsWith(m) && (!early || !until || m === earlyMonth ||
      t.date < early.date || t.date >= until));
    if (other && other.balance < 0 && !paid && profile.minimum) {
      beforePay[other.name + ' minimum'] = Math.min(profile.minimum, cents(-other.balance));
    }
    if (profile.quarterlyInterest && Number(m.slice(-2)) % 3 === 0
      && !debits.some(t => t.date.startsWith(m) && /abschlussposten|overdraft interest/i.test(t.description ?? ''))) {
      afterPay['Overdraft interest'] = profile.quarterlyInterest;
    }
    return { month: m, salary: salaries.some(t => t.date.startsWith(m)) ? 0 : salary,
      commitments: commitments.filter(c => c.remaining && m === (monthKey(c.date) < firstMonth ? firstMonth : monthKey(c.date))),
      beforePay, afterPay, cardSubscriptions, subscriptions: renewals.sort((a, b) => a.date.localeCompare(b.date)) };
  }
  const first = cycle(firstMonth);
  if (swept) {
    // The card has reset, but some month-end bills may still be outstanding.
    const tail = cycle(month);
    for (const [label, amount] of Object.entries(tail.cardSubscriptions)) {
      first.cardSubscriptions[month + ' ' + label] = amount;
    }
    for (const [label, amount] of Object.entries({ ...tail.beforePay, ...tail.afterPay })) {
      first.beforePay[month + ' ' + label] = amount;
    }
    first.subscriptions.unshift(...tail.subscriptions.map(s => ({ ...s, label: month + ' ' + s.label,
      debitMonth: s.debitMonth && first.month })));
  }
  first.beforePay['Other fixed costs'] ??= 0;
  const second = cycle(following(first.month), true);
  second.beforePay['Other fixed costs'] ??= 0;
  const pending = cents(card.pending_balance ?? 0);
  const cardDebt = positive(-cents(card.balance) - pending);
  const plan: Plan = {
    current: cents(bank.balance) + cents(bank.pending_balance ?? 0),
    wallets, cardDebt, nextCycleDebt: Math.min(nextCycleDebt, cardDebt),
    statementClosed: !swept && debitMonth(asOf) > month,
    cardLimit: cents(card.credit_limit), overdraft: profile.overdraft, reserve: 0, fee: 0,
    transferLimit: cents(card.credit_limit), first, second,
  };
  const previousMonth = monthKey(addMonths(first.month + '-01', -1));
  const reset = card.cycle_day ? day(previousMonth,card.cycle_day)
    : lastSweep?.startsWith(previousMonth) ? lastSweep : first.month + '-01';
  const { initialPlanDate, target, nextTarget, payday } = profile;
  const since = initialPlanDate && first.month === monthKey(initialPlanDate) ? initialPlanDate : reset;
  const actual = trackedPurchases(card.id, since, entries, holds, purchaseDate, fixed,
    row => !deferred(row) && (!card.cycle_day || billedIn(row) >= firstMonth));
  const next = trackedPurchases(card.id, since, entries, holds, purchaseDate, fixed, deferred);
  const tracking = { ...actual, nextUsed:next.used, nextReserved:next.reserved };
  // The calendar uses complete calendar months, including the unswept tail
  // and late renewals that fall outside the short payday comparison.
  const sweepDay = Number(lastSweep?.slice(-2)) || Math.min(31,(card.cycle_day ?? 26) + 2);
  const schedule = !calendarMonths ? undefined : {
    other: other ? { name: other.name, through: [other.data_through, other.last_txn_date].filter(Boolean).sort().at(-1), debt: positive(-cents(other.balance) - cents(other.pending_balance ?? 0)),
      limit: cents(other.credit_limit ?? 0), close: other.cycle_day ?? 1, minimum: profile.minimum ?? 0 } : null,
    salary,
    months: Array.from({ length: calendarMonths }, (_, i) => {
      const key = monthKey(addMonths(month + '-01',i));
      const c = cycle(key);
      const dates: Record<string,string> = {};
      for (const [b, last] of billHistory) {
        if (b.subscriptionDay || !(Object.hasOwn(c.beforePay,b.label) || Object.hasOwn(c.afterPay,b.label))) continue;
        const n = b.dueDay ?? (Number(last?.date.slice(-2)) || (b.afterPay ? 28 : 1));
        dates[b.label] = day(key,n);
      }
      const cutoff = day(key,card.cycle_day ?? 31);
      const sweep = key < firstMonth ? null : day(key,Math.max(sweepDay,card.cycle_day ?? 1));
      return { ...c, dates, pay:onPayday(key), cutoff, sweep };
    }),
  };
  const rolledOver = initialPlanDate && first.month > monthKey(initialPlanDate);
  return { plan, asOf, pending, tracking, target: rolledOver ? nextTarget : target, nextTarget, payday, commitments, schedule,
    lastSweep, earlyPayment, remitFrom: profile.remitFrom, roundPlanTo: profile.roundPlanTo,
    rolledOver: !!rolledOver,
    lastSalaryDate:salaries[0]?.date,
    currentAccount: profile.current, mainCard: profile.card,
    salaryReceived: salaries.some(t => t.date.startsWith(first.month)) };
}

/** Actual checking balances at scenario checkpoints, in cents. The overdraft
 * affects the spending cap but is never plotted as money in the account. */
export function checkingOutlook(plan: Plan, projection: ReturnType<typeof project>, salaryReceived: boolean) {
  const { beforePay, debit, remaining, later } = projection;
  const before = beforePay - plan.overdraft;
  const after = before + plan.first.salary;
  const points = [
    { label: 'Now', balance: plan.current },
    { label: 'After bills', balance: before },
  ];
  if (!salaryReceived) points.push({ label: 'Payday', balance: after });
  points.push({ label: 'Card debit', balance: after - debit });
  if (later) points.push({ label: 'Month end', balance: remaining - plan.overdraft });
  return points;
}
