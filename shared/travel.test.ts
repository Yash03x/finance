import { expect, it } from 'vitest';
import type { ReportTrip } from './tripCosts';
import { travelSummary, completedTrips } from './travel';

function journey(id: number, start: string, end: string, country: string, amount: number | null, pending = 0) {
  return {
    id,
    start_date: start,
    end_date: end,
    country,
    netEur: amount,
    days: 1 + (Date.parse(end) - Date.parse(start)) / 86400000,
    transactions: [{ type: 'expense' }],
    pending: pending ? [{ euro: { amount: -pending } }] : [],
  } as ReportTrip;
}
const trips = [
  journey(1, '2032-12-30', '2033-01-03', 'Area A / Area B', 300),
  journey(2, '2033-01-02', '2033-01-03', 'Area A', 60, 8),
  journey(3, '2033-01-08', '2033-01-10', 'Area C', 120),
  journey(4, '2033-05-01', '2033-05-03', 'Area D', 240),
];
it('counts calendar days once, keeps amounts with their departure, separates holds and future plans', () => {
  const complete = completedTrips(trips, '2033-02-01');
  expect(complete).toHaveLength(3);
  const all = travelSummary(complete);
  expect(all.days).toBe(8);
  expect(all.countries).toEqual(['Area A', 'Area B', 'Area C']);
  expect(all.net).toBe(480);
  expect(all.posted).toBe(472);
  expect(all.daily).toBe(60);
  expect(all.cheapest?.id).toBe(2);
  expect(all.weekend?.id).toBe(3);
  const year = travelSummary(complete, '2033');
  expect(year.days).toBe(5);
  expect(year.net).toBe(180);
  expect(year.held).toBe(8);
  expect(year.foreignDays).toBe(5);
});
it('does not present a partial total as complete or invent prices for uncovered dates', () => {
  const report = travelSummary([...trips, journey(8, '2033-05-04', '2033-05-05', 'Germany', null)]);
  expect(report.net).toBeNull();
  expect(report.daily).toBeNull();
  expect(report.missing).toBe(1);
  expect(report.foreignDays).toBe(report.days - 2);
  expect(travelSummary([]).daily).toBeNull();
});
