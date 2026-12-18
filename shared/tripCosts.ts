import { tripAmount } from './calc';
import type { CardAuthorization, TripBudget, TripRecord, TripTransaction } from './types';

export type TripHold = Pick<CardAuthorization, 'id' | 'date' | 'amount' | 'description'> & {
  trip_id: number;
  account_currency: string;
};
type EuroValue = { amount: number; rate?: { date: string; inrPerEuro: number } };
type Priced<T> = T & { euro: EuroValue | null };
export interface ReportTrip extends TripBudget {
  displayName?: string;
  transactions: Priced<TripTransaction>[];
  pending: Priced<TripHold>[];
  days: number | null;
  netEur: number | null;
  perDayEur: number | null;
}
export interface TripReport {
  fromMonth: string | null;
  trips: ReportTrip[];
}

const DAY = 86_400_000;

/** Inclusive calendar dates, independent of DST or the browser's time zone. */
export function tripDays({ start_date, end_date }: Pick<TripRecord, 'start_date' | 'end_date'>) {
  if (!start_date || !end_date) return null;
  const days = (Date.parse(end_date) - Date.parse(start_date)) / DAY + 1;
  return Number.isInteger(days) && days > 0 ? days : null;
}

// Use the billed share. Merchant FX is already reflected in the posted amount.
// A short lookback covers ECB holidays without silently using stale history.
function inEuros(amount: number, currency: string, date: string, rates: ReadonlyMap<string, number>): EuroValue | null {
  if (currency === 'EUR') return { amount };
  if (currency !== 'INR') return null;
  const day = Date.parse(date);
  if (!Number.isFinite(day)) return null;
  for (let offset = 0; offset <= 5; offset++) {
    const key = new Date(day - offset * DAY).toISOString().slice(0, 10);
    const rate = rates.get(key);
    if (rate && rate > 0 && Number.isFinite(rate)) {
      return { amount: amount / rate, rate: { date: key, inrPerEuro: rate } };
    }
  }
  return null;
}

// Remove floating-point noise around half-cent boundaries, retaining sub-cent
// FX precision for yearly totals and cost per day. Only format to cents at display.
function precise(value: number) {
  return Number(value.toFixed(10));
}

export function priceTrip(trip: TripBudget, holds: TripHold[], rates: ReadonlyMap<string, number>): ReportTrip {
  let cost = 0;
  let missing = false;
  function include(euro: EuroValue | null) {
    if (euro === null) missing = true;
    else cost -= euro.amount; // positive refunds and reimbursements reduce the cost
  }
  const transactions = trip.transactions.map(t => {
    const euro = inEuros(tripAmount(t), t.account_currency, t.date, rates);
    if (t.type === 'expense') include(euro);
    return { ...t, euro };
  });
  const pending = holds.map(h => {
    const euro = inEuros(h.amount, h.account_currency, h.date, rates);
    include(euro);
    return { ...h, euro };
  });
  const days = tripDays(trip);
  const netEur = missing ? null : precise(cost);
  return { ...trip, transactions, pending, days, netEur, perDayEur: days && netEur !== null ? precise(netEur / days) : null };
}

/** Do not advertise a subtotal as complete if even one expense has no rate. */
export function totalTripCost(trips: ReportTrip[]): number | null {
  let total = 0;
  for (const trip of trips) {
    if (trip.netEur === null) return null;
    total += trip.netEur;
  }
  return precise(total);
}
