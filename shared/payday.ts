import { addMonths, monthKey } from './calc';
import type { AccountWithBalance, CardAuthorization, Transaction } from './types';

// All amounts in the model are integer cents. A card reset restores capacity,
// never income. Funding the next month's bills uses part of that same card.
export const cents = (euros: number) => Math.round(euros * 100);
const positive = (n: number) => Math.max(0, n);
const sum = (items: number[]) => items.reduce((a, b) => a + b, 0);

export interface Cycle {
  month: string;
  salary: number;
  beforePay: Record<string, number>;
  afterPay: Record<string, number>;
}

export interface Plan {
  current: number;
  cardDebt: number;
  cardLimit: number;
  overdraft: number;
  reserve: number;
  fee: number;
  transferLimit: number;
  first: Cycle;
  second: Cycle;
}

export function project(plan: Plan, requested: number, nextRequested: number) {
  const { current, cardDebt, cardLimit, overdraft, reserve, fee, transferLimit, first, second } = plan;
  const before = sum(Object.values(first.beforePay));
  const later = sum(Object.values(first.afterPay));
  const nextBills = sum([...Object.values(second.beforePay), ...Object.values(second.afterPay)]);
  const beforePay = current + overdraft - before;
  const afterPay = beforePay + first.salary - cardDebt - later;
  // Do not propose a first-cycle purchase that already makes the second
  // cycle's necessary transfer impossible to repay or fit on the card.
  const nextCapacity = Math.min(cardLimit, second.salary);
  const maxFunding = Math.min(transferLimit, positive(nextCapacity - fee));
  const firstCap = beforePay < 0 ? 0 : positive(Math.min(
    cardLimit - cardDebt, afterPay - reserve, afterPay - reserve - nextBills + maxFunding,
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
    cardLimit: positive(cardDebt - cardLimit),
    nextBills: positive(required - transfer),
  };
  const shortfall = Math.max(...Object.values(gaps));
  const secondCap = shortfall ? 0 : positive(nextCapacity - fundedOnCard);
  const nextSpend = Math.min(secondCap, positive(nextRequested));
  return {
    before, later, beforePay, firstCap, spend, debit: cardDebt + spend, remaining,
    nextBills, transfer, fundedOnCard, shortfall, gaps, secondCap, nextSpend,
    nextDebit: fundedOnCard + nextSpend,
    endingRoom: remaining + transfer - nextBills + second.salary - fundedOnCard - nextSpend,
  };
}

type Entry = Pick<Transaction, 'account_id' | 'date' | 'description' | 'amount' | 'type'> & { id?: number };
type Hold = Pick<CardAuthorization, 'account_id' | 'date' | 'description' | 'amount' | 'status' | 'posted_transaction_id'>;
type Balance = Pick<AccountWithBalance, 'id' | 'name' | 'balance' | 'pending_balance' | 'credit_limit' | 'data_through' | 'last_txn_date'>;

/** Local plan inputs in cents. Match statements with literal fragments. */
export interface PaydayProfile {
  current: string;
  card: string;
  overdraft: number;
  target: number;
  nextTarget: number;
  initialPlanDate?: string;
  payday?: string;
  otherCard?: string;
  minimum?: number;
  quarterlyInterest?: number;
  bills: {
    label: string;
    contains: string[];
    also?: string;
    amount: number;
    through?: string;
    afterPay?: boolean;
  }[];
}

export const demoProfile: PaydayProfile = {
  current: 'Checking', card: 'Travel card', overdraft: 0, target: 0, nextTarget: 0,
  bills: [
    { label: 'Rent', contains: ['rent'], amount: 120000 },
    { label: 'Electricity', contains: ['electricity'], amount: 9500 },
  ],
};

const isSweep = (t: Entry) => t.type === 'transfer' && t.amount < 0
  && /card repayment|abrechnung kreditkarte|card sweep/i.test(t.description ?? '');

function trackedPurchases(cardId: number, since: string, entries: Entry[], holds: Hold[]) {
  const purchaseDates = new Map<number, string>();
  let reserved = 0;
  for (const h of holds) {
    if (h.account_id !== cardId) continue;
    if (h.status === 'posted' && h.posted_transaction_id != null) {
      // A hold from before the plan may settle with a later booking date.
      purchaseDates.set(h.posted_transaction_id, h.date);
    } else if (h.status === 'pending' && h.date >= since && !/revolut/i.test(h.description)) {
      reserved += positive(-cents(h.amount));
    }
  }
  let posted = 0;
  for (const t of entries) {
    if (t.account_id !== cardId || t.type !== 'expense') continue;
    const date = t.id == null ? t.date : purchaseDates.get(t.id) ?? t.date;
    if (date >= since) posted -= cents(t.amount);
  }
  // Refunds may restore the target but cannot increase it above its original value.
  return { cardId, since, reserved, used: positive(posted + reserved) };
}

export function paydayDefaults(accounts: Balance[], entries: Entry[], holds: Hold[] = [], profile = demoProfile) {
  const bank = accounts.find(a => a.name === profile.current);
  const card = accounts.find(a => a.name === profile.card);
  const other = accounts.find(a => a.name === profile.otherCard);
  if (!bank || !card || !card.credit_limit) return null;
  const asOf = [bank.data_through, bank.last_txn_date, card.data_through, card.last_txn_date]
    .filter((d): d is string => !!d).sort().at(-1);
  if (!asOf) return null;
  const month = monthKey(asOf);
  const rows = entries.filter(t => t.account_id === bank.id && t.date <= asOf)
    .sort((a, b) => b.date.localeCompare(a.date));
  const debits = rows.filter(t => t.amount < 0);
  const salaries = rows.filter(t => t.amount > 0 && /salary|lohn\/gehalt/i.test(t.description ?? ''));
  const salary = cents(salaries[0]?.amount ?? 0);
  const lastSweep = debits.find(isSweep)?.date;
  const swept = lastSweep?.startsWith(month);
  const following = (m: string) => monthKey(addMonths(m + '-01', 1));
  function cycle(m: string): Cycle {
    const beforePay: Record<string, number> = {};
    const afterPay: Record<string, number> = {};
    for (const bill of profile.bills) {
      if (bill.through && m > bill.through) continue;
      const match = debits.find(t => {
        // A scheduled installment has a contractual amount. Purchases at
        // the same store do not establish payment or change its size.
        if (bill.through && cents(-t.amount) !== bill.amount) return false;
        const description = (t.description ?? '').toLowerCase();
        return bill.contains.some(text => description.includes(text.toLowerCase()))
          && (!bill.also || description.includes(bill.also.toLowerCase()));
      });
      if (match?.date.startsWith(m)) continue;
      const unpaid = bill.afterPay ? afterPay : beforePay;
      unpaid[bill.label] = match ? cents(-match.amount) : bill.amount;
    }
    const paid = entries.some(t => t.account_id === other?.id && t.date.startsWith(m)
      && t.amount > 0 && t.type === 'transfer' && /repayment|payment from|einzahlung/i.test(t.description ?? ''));
    if (other && other.balance < 0 && !paid && profile.minimum) {
      beforePay[other.name + ' minimum'] = Math.min(profile.minimum, cents(-other.balance));
    }
    if (profile.quarterlyInterest && Number(m.slice(-2)) % 3 === 0
      && !debits.some(t => t.date.startsWith(m) && /abschlussposten|overdraft interest/i.test(t.description ?? ''))) {
      afterPay['Overdraft interest'] = profile.quarterlyInterest;
    }
    return { month: m, salary: salaries.some(t => t.date.startsWith(m)) ? 0 : salary, beforePay, afterPay };
  }
  const first = cycle(swept ? following(month) : month);
  if (swept) {
    // The card has reset, but some month-end bills may still be outstanding.
    const tail = cycle(month);
    for (const [label, amount] of Object.entries({ ...tail.beforePay, ...tail.afterPay })) {
      first.beforePay[month + ' ' + label] = amount;
    }
  }
  first.beforePay['Other fixed costs'] ??= 0;
  const second = cycle(following(first.month));
  second.beforePay['Other fixed costs'] ??= 0;
  const pending = cents(card.pending_balance ?? 0);
  const plan: Plan = {
    current: cents(bank.balance) + cents(bank.pending_balance ?? 0),
    cardDebt: positive(-cents(card.balance) - pending),
    cardLimit: cents(card.credit_limit), overdraft: profile.overdraft, reserve: 0, fee: 0,
    transferLimit: cents(card.credit_limit), first, second,
  };
  const previousMonth = monthKey(addMonths(first.month + '-01', -1));
  const reset = lastSweep?.startsWith(previousMonth) ? lastSweep : first.month + '-01';
  const { initialPlanDate, target, nextTarget, payday } = profile;
  const since = initialPlanDate && first.month === monthKey(initialPlanDate) ? initialPlanDate : reset;
  const tracking = trackedPurchases(card.id, since, entries, holds);
  return { plan, asOf, pending, tracking, target, nextTarget, payday, salaryReceived: salaries.some(t => t.date.startsWith(first.month)) };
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
