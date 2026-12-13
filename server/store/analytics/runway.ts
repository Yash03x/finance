import type { Transaction } from '../../../shared/types';
import type { Db } from '../../db';
import { analyticsProfile } from '../../analyticsProfile';
import { monthlySeries, netLiquidPosition, round2 } from '../../../shared/calc';
import { reportingPeriod } from './period';
import { regularBills } from './recurring';

function monthIndex(ym: string) {
  const [year, month] = ym.split('-').map(Number);
  return year * 12 + (month - 1);
}

function nextMonth(ym: string, offset: number) {
  const index = monthIndex(ym) + offset;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

function outstandingInstallments(txns: Transaction[], anchor: string, plans: typeof analyticsProfile.installments) {
  return plans.map((p) => {
    let count = 0;
    let first: string | null = null;
    for (const t of txns) {
      if (t.type !== 'expense') continue;
      const description = (t.description ?? '').toLowerCase();
      if (!p.merchantContains.some((part) => description.includes(part))) continue;
      if (Math.abs(round2(-t.amount) - p.monthly) < 0.005) {
        count += 1;
        if (!first || t.date < first) first = t.date;
      }
    }
    const paid = Math.min(count, p.term);
    return {
      label: p.label,
      via: p.via,
      monthly: p.monthly,
      outstanding: round2(Math.max(0, p.total - paid * p.monthly)),
      monthsLeft: p.term - paid,
      payoffMonth: nextMonth((first ?? anchor).slice(0, 7), p.term - 1),
    };
  })
    .filter((l) => l.outstanding > 0)
    .sort((a, b) => (a.payoffMonth < b.payoffMonth ? -1 : a.payoffMonth > b.payoffMonth ? 1 : b.outstanding - a.outstanding));
}

// Project two paths from today's net liquid position. Both include the flat
// India assumption. One uses fixed bills only, the other uses median spending.
export function getRunway(db: Db, profile = analyticsProfile) {
  const { accounts, txns, complete, months } = reportingPeriod(db);
  const median = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return s.length ? s[Math.floor(s.length / 2)] : 0;
  };

  // The estimate uses the last six covered months with activity.
  const window = monthlySeries(txns, months.slice(-6));
  const salary = round2(median(window.map((point) => point.income).filter((v) => v > 0)));

  const fixedItems = regularBills(db, txns, profile.recurringLabels)
    .map(({ group, label, amount }) => ({ label, amount, category: group.category }))
    .sort((a, b) => b.amount - a.amount);
  const fixedCosts = round2(fixedItems.reduce((s, i) => s + i.amount, 0));
  const payoffNet = round2(salary - fixedCosts - profile.indiaAssumed);

  const medianSpend = round2(median(window.map((point) => point.spending).filter((v) => v > 0)));
  const discretionary = round2(medianSpend - fixedCosts);
  const realisticNet = round2(salary - medianSpend - profile.indiaAssumed);

  const current = netLiquidPosition(accounts, txns);
  const anchor = complete ?? months[months.length - 1] ?? new Date().toISOString().slice(0, 7);
  const bnplLoans = outstandingInstallments(txns, anchor, profile.installments);

  // The monthly payment becomes available the month after a plan ends.
  const freedAt = (ym: string): number =>
    round2(bnplLoans.filter((l) => l.payoffMonth < ym).reduce((s, l) => s + l.monthly, 0));
  const lastEmiStep = bnplLoans.length
    ? Math.max(...bnplLoans.map((l) => monthIndex(l.payoffMonth) - monthIndex(anchor)))
    : 0;

  // Walk the stepped series to the first month at/above €0 (a closed-form
  // Math.ceil(-current / net) can't see the EMI step-ups). null = never reaches €0:
  // once every EMI has freed up the slope is constant, so a non-positive net there
  // means the balance can only drift down.
  const steppedMonthsToZero = (baseNet: number): number | null => {
    if (current >= 0) return 0;
    let bal = current;
    for (let i = 1; i <= 1200; i++) {
      const net = baseNet + freedAt(nextMonth(anchor, i));
      bal = round2(bal + net);
      if (bal >= 0) return i;
      if (i > lastEmiStep && net <= 0) return null;
    }
    return null;
  };

  const monthsToZero = steppedMonthsToZero(payoffNet); // best case (headline)
  const targetMonth = monthsToZero === null ? null : nextMonth(anchor, monthsToZero);
  const realisticMonthsToZero = steppedMonthsToZero(realisticNet);
  const realisticTargetMonth = realisticMonthsToZero === null ? null : nextMonth(anchor, realisticMonthsToZero);

  // Both projections continue after payoff and release each completed installment.
  const horizon = current >= 0 ? 0 : Math.min(36, Math.max(12, monthsToZero ?? 0, realisticMonthsToZero ?? 0));
  const projection: { month: string; best: number; real: number }[] = [];
  let bestBal = current;
  let realBal = current;
  for (let i = 0; i <= horizon; i++) {
    if (i > 0) {
      const freed = freedAt(nextMonth(anchor, i));
      bestBal = round2(bestBal + payoffNet + freed);
      realBal = round2(realBal + realisticNet + freed);
    }
    projection.push({ month: nextMonth(anchor, i), best: bestBal, real: realBal });
  }

  const cardDebt = current < 0 ? round2(-current) : 0;
  const bnplTotal = round2(bnplLoans.reduce((s, l) => s + l.outstanding, 0));
  const totalDebtToday = round2(cardDebt + bnplTotal);
  const monthMax = (a: string | null, b: string | null) => (!a ? b : !b ? a : a >= b ? a : b);
  let fullyDebtFreeMonth: string | null = targetMonth;
  for (const l of bnplLoans) fullyDebtFreeMonth = monthMax(fullyDebtFreeMonth, l.payoffMonth);
  const monthsToDebtFree = fullyDebtFreeMonth ? monthIndex(fullyDebtFreeMonth) - monthIndex(anchor) : null;

  return {
    salary,
    fixedCosts,
    fixedItems,
    indiaAssumed: profile.indiaAssumed,
    payoffNet,
    medianSpend,
    discretionary,
    realisticNet,
    realisticMonthsToZero,
    realisticTargetMonth,
    currentNetLiquid: current,
    monthsToZero,
    targetMonth,
    anchor,
    projection,
    completeThrough: complete,
    cardDebt,
    bnplLoans,
    bnplTotal,
    totalDebtToday,
    cardClearMonth: targetMonth,
    fullyDebtFreeMonth,
    monthsToDebtFree,
  };
}
