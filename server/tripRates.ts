import fs from 'node:fs';
import path from 'node:path';

export interface TripSettings {
  fromMonth: string | null;
  displayNames?: ReadonlyMap<string, string>;
  rates: ReadonlyMap<string, number>;
}

/** The ECB history download is an unquoted, comma-delimited table. */
export function parseEuroRates(csv: string): Map<string, number> {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  const fields = header.split(',').map(field => field.trim());
  const column = fields.indexOf('INR');
  const rates = new Map<string, number>();
  if (fields[0] !== 'Date' || column < 0) return rates;
  for (const line of lines) {
    const row = line.split(',');
    const rate = Number(row[column]);
    if (/^\d{4}-\d{2}-\d{2}$/.test(row[0]) && Number.isFinite(rate) && rate > 0) rates.set(row[0], rate);
  }
  return rates;
}

function readProfile(dir: string): Omit<TripSettings, 'rates'> {
  const file = path.join(dir, 'trips.local.json');
  if (!fs.existsSync(file)) return { fromMonth: null };
  try {
    const { fromMonth = null, displayNames = {} } = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (fromMonth !== null && (typeof fromMonth !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(fromMonth))) {
      throw new Error('Invalid start month');
    }
    const names = new Map<string, string>();
    for (const [name, label] of Object.entries(displayNames)) {
      if (typeof label === 'string' && label.trim()) names.set(name, label.trim());
    }
    return { fromMonth, displayNames: names };
  } catch { /* Invalid optional settings should not block the rest of the app. */ }
  console.warn('Invalid trips.local.json. Showing all trips.');
  return { fromMonth: null };
}

/** Never send posting dates or account details to a rate provider. */
export function tripSettingsLoader(dir: string) {
  const file = path.join(dir, 'eurofxref-hist.csv');
  let modified: number | undefined;
  let rates = new Map<string, number>();
  return (): TripSettings => {
    const mtime = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs;
    if (mtime !== modified) {
      rates = mtime === undefined ? new Map() : parseEuroRates(fs.readFileSync(file, 'utf8'));
      modified = mtime;
    }
    return { rates, ...readProfile(dir) };
  };
}
