import { describe, expect, it } from 'vitest';
import { tripDays } from './tripCosts';

describe('calendar trip days', () => {
  it.each([
    ['2032-03-27', '2032-03-29', 3],
    ['2032-02-28', '2032-03-01', 3],
    ['2032-12-31', '2033-01-03', 4],
    ['2032-01-01', '2032-01-01', 1],
    ['2032-01-02', '2032-01-01', null],
    ['2032-01-02', null, null],
    [null, '2032-01-02', null],
    ['unknown', '2032-01-02', null],
  ])('counts both %s and %s', (start_date, end_date, expected) => {
    expect(tripDays({ start_date, end_date })).toBe(expected);
  });
});
