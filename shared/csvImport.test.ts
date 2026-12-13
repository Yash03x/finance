import { expect, it } from 'vitest';
import { computeRow, EMPTY_MAPPING } from './csvImport';

const mapping = { ...EMPTY_MAPPING, dateCol: 'day', debitCol: 'out', creditCol: 'in', amountMode: 'split' as const };
const row = { day: '08/05/2032', out: '', in: '' };

it('reads single and split amounts without silently accepting malformed cells', () => {
  expect(computeRow({ ...row, in: '1,200.40' }, mapping)).toMatchObject({ date: '2032-05-08', amount: 1200.4 });
  expect(computeRow({ ...row, out: '24,50 €' }, { ...mapping, decimalComma: true }).amount).toBe(-24.5);
  expect(computeRow(row, mapping).amount).toBeNaN();
  expect(computeRow({ ...row, out: 'oops', in: '42' }, mapping).amount).toBeNaN();
  const single = { ...mapping, amountMode: 'single' as const, amountCol: 'value' };
  expect(computeRow({ ...row, value: '-1.25' }, single).amount).toBe(-1.25);
  expect(computeRow({ ...row, day: '2032-02-31', value: '1' }, single).date).toBe('');
});
