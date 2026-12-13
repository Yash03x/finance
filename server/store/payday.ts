import { existsSync, readFileSync } from 'node:fs';
import { addMonths } from '../../shared/calc';
import { demoProfile, paydayDefaults, type PaydayProfile } from '../../shared/payday';
import type { Db } from '../db';
import { getAccountsWithBalances, getCardAuthorizations } from './accounts';
import { getTransactions, HttpError } from './core';

export function loadPaydayProfile(file: string): PaydayProfile {
  if (!existsSync(file)) return demoProfile;
  const error = new HttpError(400, 'Review local payday settings. Use unique bill names and non-negative integer cents.');
  let p: PaydayProfile;
  try {
    p = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw error;
  }
  const text = (value: unknown) => typeof value === 'string' && value.trim().length > 0;
  const cents = (value: number) => Number.isSafeInteger(value) && value >= 0;
  const date = (value?: string) => value === undefined || (text(value) && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value);
  if (!text(p?.current) || !text(p.card) || p.card === p.current || !date(p.initialPlanDate) || !date(p.payday)
      || ![p.overdraft, p.target, p.nextTarget, p.minimum ?? 0, p.quarterlyInterest ?? 0].every(cents)
      || (p.otherCard !== undefined && (!text(p.otherCard) || [p.current, p.card].includes(p.otherCard)))
      || !Array.isArray(p.bills)) throw error;

  const labels = new Set(['__proto__', 'Overdraft interest']);
  if (p.otherCard) labels.add(p.otherCard + ' minimum');
  for (const bill of p.bills) {
    if (!text(bill?.label) || labels.has(bill.label) || !cents(bill.amount)
        || !Array.isArray(bill.contains) || !bill.contains.length || !bill.contains.every(text)
        || (bill.also !== undefined && !text(bill.also))
        || (bill.through !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(bill.through))
        || (bill.afterPay !== undefined && typeof bill.afterPay !== 'boolean')) throw error;
    labels.add(bill.label);
  }
  return p;
}

// Use a single read of the current ledger so a refresh cannot mix balances
// from one import with the transactions from another.
export function getPaydayForecast(db: Db, profile: PaydayProfile) {
  const accounts = getAccountsWithBalances(db).filter(a => a.book === 'EU');
  const current = accounts.filter(a => a.name === profile.current || a.name === profile.card);
  const latest = current.flatMap(a => [a.data_through, a.last_txn_date]).filter(Boolean).sort().at(-1);
  if (!latest) return null;
  const rows = getTransactions(db, { from: addMonths(latest, -3) });
  return paydayDefaults(accounts, rows, getCardAuthorizations(db, true), profile);
}
