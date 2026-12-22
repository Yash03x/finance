import type { PlanItem, Scenario } from './simulation';

export type SavedScenario = Partial<Omit<Scenario, 'first'>> & { window?: 3 | 6 | 12 };

const amount = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= 99999999;
const validDate = (s: unknown): s is string =>
  typeof s === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s;

export function validItem(x: PlanItem) {
  return (
    !!x &&
    typeof x.label === 'string' &&
    x.label.trim().length > 0 &&
    x.label.length <= 72 &&
    amount(x.amount) &&
    x.amount > 0 &&
    validDate(x.date) &&
    ['checking', 'card'].includes(x.via) &&
    ['purchase', 'subscription', 'trip', 'repayment', 'raise', 'income'].includes(x.kind)
  );
}

// Only store the user's forward choices. Re-derive the current spending
// remainder and all ledger-based defaults whenever the source changes.
export function readScenario(raw: string | null): SavedScenario {
  if (!raw) return {};
  const data = JSON.parse(raw);
  const out: SavedScenario = {};
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Invalid saved plan');
  for (const field of ['living', 'shopping', 'remit', 'rate', 'extra', 'early'] as const) {
    if (amount(data[field])) out[field] = data[field];
  }
  if (out.rate && out.rate > 10000) delete out.rate;
  if ([3, 6, 12].includes(data.window)) out.window = data.window;
  if (Array.isArray(data.plans)) out.plans = data.plans.filter(validItem);
  return out;
}

export function splitMonthly(total: number, shopping: number | null) {
  const part = Math.max(0, Math.min(shopping ?? 0, total));
  return { living: total - part, shopping: part };
}

export function activeItems(items: PlanItem[], asOf: string, lastSalaryDate?: string) {
  // A past one-off should never be forecast again, whether or not posted.
  // A recurring test subscription continues. A raise already reflected in
  // a posted salary must not stack on top of that salary.
  return items.filter(
    (p) =>
      p.kind === 'subscription' ||
      p.date > asOf ||
      (p.kind === 'raise' && !!lastSalaryDate && p.date > lastSalaryDate)
  );
}
