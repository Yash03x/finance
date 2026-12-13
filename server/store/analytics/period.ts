import type { Db } from '../../db';
import { allMonths } from '../../../shared/calc';
import { getAccounts } from '../accounts';
import { getTransactions, lastCompleteMonth } from '../core';

// Limit the reporting months but keep all posted rows for live positions and projections.
export function reportingPeriod(db: Db) {
  const accounts = getAccounts(db);
  const txns = getTransactions(db);
  const complete = lastCompleteMonth(accounts, txns);
  const all = allMonths(txns);
  const months = complete ? all.filter((m) => m <= complete) : all;
  return { accounts, txns, complete, months, latestMonth: all.at(-1) };
}
