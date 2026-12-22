import { totalTripCost, type ReportTrip } from './tripCosts';
import { shiftDay, sumOf } from './explore';

export function completedTrips(trips: ReportTrip[], through: string, fromMonth?: string | null) {
  return trips.filter(
    (t) =>
      t.days &&
      t.start_date &&
      t.end_date &&
      t.end_date <= through &&
      (!fromMonth || t.start_date >= fromMonth) &&
      (t.transactions.some((x) => x.type === 'expense') || t.pending.length)
  );
}

const countriesOf = (t: ReportTrip) =>
  (t.country ?? '')
    .split(/[,/]/)
    .map((s) => s.trim())
    .filter(Boolean);

// Compare departure cohorts, like the Trips report. Include the whole duration
// of each journey and deduplicate dates shared by a main trip and a side trip.
export function travelSummary(completed: ReportTrip[], year?: string) {
  const trips = completed.filter((t) => !year || t.start_date?.startsWith(year + '-'));
  const dates = new Set<string>();
  const abroad = new Set<string>();
  const weekends = new Set<number>();
  for (const t of trips) {
    const countries = countriesOf(t);
    const foreign = countries.length && !countries.includes('Germany');
    for (let i = 0; i < (t.days ?? 0); i++) {
      const day = shiftDay(t.start_date!, i);
      dates.add(day);
      if (foreign) abroad.add(day);
      if (t.days! <= 4 && [0, 6].includes(new Date(day).getUTCDay())) weekends.add(t.id);
    }
  }
  const countries = [...new Set(trips.flatMap(countriesOf))].sort();
  const prices = trips.filter((t) => t.netEur !== null).sort((a, b) => a.netEur! - b.netEur!);
  const net = totalTripCost(trips);
  const pending = trips.flatMap((t) => t.pending);
  const held = pending.some((x) => !x.euro) ? null : -sumOf(pending, (x) => x.euro!.amount);
  const posted = net !== null && held !== null ? net - held : null;
  return {
    trips,
    countries,
    prices,
    net,
    posted,
    held,
    missing: trips.length - prices.length,
    days: dates.size,
    foreignDays: abroad.size,
    daily: dates.size && net !== null ? net / dates.size : null,
    cheapest: prices[0] ?? null,
    weekend: prices.filter((t) => weekends.has(t.id)).at(-1) ?? null,
  };
}
