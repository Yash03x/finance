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
  const day = (value: number) => Number.isInteger(value) && value >= 1 && value <= 31;
  const month = (value: unknown) => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
  const date = (value?: string) => value === undefined || (text(value) && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value);
  if (!text(p?.current) || !text(p.card) || p.card === p.current || !date(p.initialPlanDate) || !date(p.payday)
      || (p.roundPlanTo !== undefined && (!cents(p.roundPlanTo) || !p.roundPlanTo))
      || (p.remitFrom !== undefined && !month(p.remitFrom))
      || (p.earlyPayment !== undefined && (!p.otherCard || !p.earlyPayment?.date || !date(p.earlyPayment.date)
        || !cents(p.earlyPayment.amount) || !p.earlyPayment.amount))
      || (p.usualPayday !== undefined && !day(p.usualPayday))
      || ![p.overdraft, p.target, p.nextTarget, p.minimum ?? 0, p.quarterlyInterest ?? 0].every(cents)
      || (p.otherCard !== undefined && (!text(p.otherCard) || [p.current, p.card].includes(p.otherCard)))
      || !Array.isArray(p.bills)) throw error;

  const labels = new Set(['__proto__', 'Overdraft interest']);
  if (p.otherCard) labels.add(p.otherCard + ' minimum');
  if (p.commitments !== undefined && !Array.isArray(p.commitments)) throw error;
  const tripWallets = new Set<string>();
  for (const c of p.commitments ?? []) {
    const key = JSON.stringify([c?.tripId, c?.wallet]);
    if (!text(c?.label) || labels.has(c.label) || !cents(c.total) || !c.total || !text(c.wallet)
      || !Number.isSafeInteger(c.tripId) || c.tripId < 1 || !c.date || !date(c.date)
      || !Array.isArray(c.contains) || !c.contains.length || !c.contains.every(text)
      || [p.current, p.card, p.otherCard, '__proto__'].includes(c.wallet) || tripWallets.has(key)) throw error;
    tripWallets.add(key);
    labels.add(c.label);
  }
  for (const bill of p.bills) {
    if (!text(bill?.label) || labels.has(bill.label) || !cents(bill.amount)
        || !Array.isArray(bill.contains) || !bill.contains.length || !bill.contains.every(text)
        || (bill.also !== undefined && !text(bill.also))
        || (bill.dueDay !== undefined && (!day(bill.dueDay) || bill.subscriptionDay !== undefined))
        || (bill.lastAmount !== undefined && (!bill.through || !cents(bill.lastAmount) || bill.subscriptionDay !== undefined))
        || (bill.subscriptionDay !== undefined && (!day(bill.subscriptionDay) || bill.afterPay !== undefined || !bill.amount))
        || (bill.onCard !== undefined && (typeof bill.onCard !== 'boolean' || bill.subscriptionDay === undefined))
        || (bill.wallet !== undefined && (!text(bill.wallet) || bill.onCard || !bill.subscriptionDay ||
          [p.current, p.card, p.otherCard, '__proto__'].includes(bill.wallet)))
        || (bill.cardTopUpMonth !== undefined && (!bill.wallet || !month(bill.cardTopUpMonth)
          || (bill.from && bill.cardTopUpMonth < bill.from) || (bill.through && bill.cardTopUpMonth > bill.through)))
        || (bill.from !== undefined && !month(bill.from))
        || (bill.through !== undefined && !month(bill.through))
        || (bill.from && bill.through && bill.from > bill.through)
        || (bill.afterPay !== undefined && typeof bill.afterPay !== 'boolean')) throw error;
    labels.add(bill.label);
  }
  return p;
}

// Use a single read of the current ledger so a refresh cannot mix balances
// from one import with the transactions from another.
export function getPaydayForecast(db: Db, profile: PaydayProfile, calendarMonths = 0) {
  const accounts = getAccountsWithBalances(db).filter(a => a.book === 'EU' && a.currency === 'EUR');
  const current = accounts.filter(a => a.name === profile.current || a.name === profile.card);
  const latest = current.flatMap(a => [a.data_through, a.last_txn_date]).filter(Boolean).sort().at(-1);
  if (!latest) return null;
  const from = addMonths(latest, -3);
  const rows = getTransactions(db, { from });
  // A deposit can precede the usual lookback. Only extend the purchase evidence.
  if (profile.commitments?.length) {
    const trips = new Set(profile.commitments.map(c => c.tripId));
    rows.push(...getTransactions(db, { type: 'expense', to: from }).filter(t => t.date < from && t.trip_id && trips.has(t.trip_id)));
  }
  for (const { wallet } of [...profile.bills, ...(profile.commitments ?? [])]) {
    if (wallet && !accounts.some(a => a.name === wallet && a.type === 'wallet' && !a.is_liability)) {
      throw new HttpError(400, 'Check the wallet names in local payday settings.');
    }
  }
  return paydayDefaults(accounts, rows, getCardAuthorizations(db, true, true), profile, calendarMonths);
}
