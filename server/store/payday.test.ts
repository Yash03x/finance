import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { demoProfile } from '../../shared/payday';
import type { Db } from '../db';
import { useTestDatabase } from '../testDb';
import { seedIfEmpty } from '../seed';
import { getPaydayForecast, loadPaydayProfile } from './payday';

let db: Db, file: string;
useTestDatabase((database, directory) => {
  db = database;
  file = join(directory, 'payday.local.json');
});

it('works from a fresh demo and reads updates to local settings', () => {
  seedIfEmpty(db);
  expect(getPaydayForecast(db, loadPaydayProfile(file))?.plan.overdraft).toBe(0);
  writeFileSync(file, JSON.stringify({ ...demoProfile, overdraft: 12345 }));
  expect(getPaydayForecast(db, loadPaydayProfile(file))?.plan.overdraft).toBe(12345);
});

it('rejects invalid cents and ambiguous bill labels', () => {
  for (const patch of [{ target: 3.14 }, { nextTarget: -1 }, { bills: [...demoProfile.bills, ...demoProfile.bills] }]) {
    writeFileSync(file, JSON.stringify({ ...demoProfile, ...patch }));
    expect(() => loadPaydayProfile(file)).toThrow('payday settings');
  }
});

it('preserves custom fixed costs and rejects labels reserved by automatic bills', () => {
  seedIfEmpty(db);
  for (const label of ['Overdraft interest', 'Backup minimum', 'Other fixed costs']) {
    const bills = [{ label, amount: 1499, contains: ['Example subscription'] }];
    writeFileSync(file, JSON.stringify({ ...demoProfile, otherCard: 'Backup', bills }));
    if (label === 'Other fixed costs') {
      const result = getPaydayForecast(db, loadPaydayProfile(file));
      expect(result?.plan.first.beforePay[label]).toBe(1499);
      expect(result?.plan.second.beforePay[label]).toBe(1499);
    } else {
      expect(() => loadPaydayProfile(file)).toThrow('payday settings');
    }
  }
});
