import { expect, it } from 'vitest';
import { parseEuroRates, tripSettingsLoader } from './tripRates';
import { mkdtempSync, rmSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

it('reads by currency header, skipping unavailable and invalid reference rates', () => {
  const csv = '\ufeffDate,USD,INR,CHF,\r\n2032-04-04,1,93.25,2,\r\n2032-04-03,1,N/A,2,\r\n' +
    '2032-04-02,1,-1,2,\n2032-04-01,1,0,2,\ninvalid,1,7,2,';
  expect([...parseEuroRates(csv)]).toEqual([['2032-04-04', 93.25]]);
  expect(parseEuroRates(csv.replace('INR', 'GBP')).size).toBe(0);
});

it('picks up local history and period changes without restarting or using a stale cache', () => {
  const dir = mkdtempSync(join(tmpdir(), 'finance-trip-rates-'));
  try {
    const load = tripSettingsLoader(dir);
    expect(load()).toEqual({ rates: new Map(), fromMonth: null });
    const file = join(dir, 'eurofxref-hist.csv');
    writeFileSync(file, 'Date,INR\n2032-04-04,88.75');
    writeFileSync(join(dir, 'trips.local.json'), '{"fromMonth":"2031-09","displayNames":{"Visit · East":"East"}}');
    const config = load();
    expect(config.fromMonth).toBe('2031-09');
    expect(config.displayNames?.get('Visit · East')).toBe('East');
    expect(config.rates.get('2032-04-04')).toBe(88.75);
    expect(load().rates).toBe(config.rates);
    unlinkSync(file);
    expect(load().rates.size).toBe(0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
