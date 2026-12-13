import { readFileSync } from 'node:fs';

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected an object');
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Expected a non-empty string');
  return value;
}

function amount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error('Invalid amount');
  return value;
}

function positiveInteger(value: unknown): number {
  const number = amount(value);
  if (!Number.isSafeInteger(number) || number < 1) throw new Error('Expected a positive integer');
  return number;
}

function installment(value: unknown) {
  const plan = record(value);
  if (!Array.isArray(plan.merchantContains) || !plan.merchantContains.length) throw new Error('Missing merchant');
  const monthly = amount(plan.monthly);
  const total = amount(plan.total);
  if (!monthly || !total) throw new Error('Installment amounts must be positive');
  return {
    label: text(plan.label),
    via: text(plan.via),
    term: positiveInteger(plan.term),
    monthly,
    total,
    merchantContains: plan.merchantContains.map((part) => text(part).toLowerCase()),
  };
}

export function parseAnalyticsProfile(value: unknown) {
  const input = record(value);
  const plans = input.installments ?? [];
  if (!Array.isArray(plans)) throw new Error('Expected an installment list');
  const labels = Object.entries(record(input.recurringLabels ?? {}));
  return {
    indiaAssumed: amount(input.indiaAssumed ?? 0),
    sweepCard: input.sweepCard == null ? null : text(input.sweepCard),
    recurringLabels: new Map(labels.map(([key, label]) => [key, text(label)])),
    installments: plans.map(installment),
    statementWrapWidth: input.statementWrapWidth == null ? null : positiveInteger(input.statementWrapWidth),
    educationCategory: text(input.educationCategory ?? 'Education fees'),
    salaryCategory: text(input.salaryCategory ?? 'Salary'),
    rentCategory: text(input.rentCategory ?? 'Rent'),
  };
}

// Read once on API startup. Never include a parser exception or profile content in logs.
function loadAnalyticsProfile() {
  if (process.env.VITEST) return parseAnalyticsProfile({});
  try {
    const file = new URL('../data/analytics.local.json', import.meta.url);
    return parseAnalyticsProfile(JSON.parse(readFileSync(file, 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.warn('Cannot load data/analytics.local.json. Using default analytics settings.');
    }
    return parseAnalyticsProfile({});
  }
}

export const analyticsProfile = loadAnalyticsProfile();
