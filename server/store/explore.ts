import { monthlyHistory } from '../../shared/monthlyHistory';
import { buildHistory, type Evidence, type Posting, sumOf } from '../../shared/explore';
import { statementPattern } from '../../shared/simulation';
import { cents, matchesMerchant, type PaydayProfile } from '../../shared/payday';
import type { Db } from '../db';
import { analyticsProfile } from '../analyticsProfile';
import { getAccounts } from './accounts';
import { getTransactions, lastCompleteMonth } from './core';
import { getRemittances } from './remittances';
import { getPaydayForecast } from './payday';
import { getStatementRecords } from './cards';

/** One local snapshot for the browser's read-only questions and estimates.
 * Leave notes, identifiers from bank statements and matching rules on the server. */
export function getEvidence(db: Db, profile: PaydayProfile): Evidence {
  const accounts = getAccounts(db, 'all');
  const eu = accounts.filter((a) => a.book === 'EU');
  const active = accounts.filter((a) => a.liquid && a.currency === (a.book === 'IN' ? 'INR' : 'EUR'));
  const byId = new Map(active.map((a) => [a.id, a]));
  const transactions = getTransactions(db, { book: 'all' });
  const euro = transactions.filter((t) => byId.get(t.account_id)?.book === 'EU');
  const history = monthlyHistory(eu, euro, lastCompleteMonth(eu, euro, 'forecast'));
  const through = { EU: history.through, IN: '' };
  for (const a of active) {
    if (a.book === 'IN' && a.data_through && a.data_through > through.IN) through.IN = a.data_through;
  }
  const rows: Posting[] = [];
  for (const t of transactions) {
    const account = byId.get(t.account_id);
    if (!account?.book) continue;
    const book = account.book;
    if (t.date > through[book]) through[book] = t.date;
    const amount = cents(t.amount);
    const trip = t.trip_splits?.length
      ? sumOf(t.trip_splits, (s) => cents(s.amount))
      : t.trip_id
        ? cents(t.trip_amount ?? t.amount)
        : 0;
    rows.push({
      id: t.id,
      type: t.type,
      date: t.date,
      book,
      account: account.name,
      amount,
      trip,
      category: t.category || 'Uncategorized',
      label: t.description || t.counterparty || t.category || 'Unlabelled',
      investment: book === 'IN' && account.type === 'wallet' && /investment|\bsip\b/i.test(account.name),
      scheduled:
        book === 'EU' &&
        t.type === 'expense' &&
        profile.bills.some(
          (b) =>
            matchesMerchant(b, t) &&
            ((account.name === profile.current && !b.subscriptionDay && !b.through) ||
              Math.abs(amount) === b.amount)
        ),
    });
  }
  const sends = getRemittances(db).rows.map((r) => ({
    id: r.id,
    date: r.date,
    cost: cents(r.total_eur_cost),
    received: cents(r.inr_received),
    fee: r.unallocated_eur_cost ? null : cents(r.fee),
  }));
  return {
    sample: transactions.some((t) => t.is_seed && byId.has(t.account_id)),
    rows,
    sends,
    months: history.rows.filter((r) => r.status === 'full').map((r) => r.month),
    through,
  };
}

export function getOutlook(db: Db, profile: PaydayProfile) {
  const source = getPaydayForecast(db, profile, 122);
  if (!source?.schedule) return null;
  const other = getAccounts(db).find((a) => a.name === profile.otherCard);
  const statements = other ? getStatementRecords(db).filter((s) => s.card_account_id === other.id) : [];
  const { rows, months, sends, sample } = getEvidence(db, profile);
  return {
    ...source,
    sample,
    schedule: source.schedule,
    remittance: cents(analyticsProfile.indiaAssumed),
    sentThisMonth: sends
      .filter((s) => s.date.startsWith(source.asOf.slice(0, 7)) && s.date <= source.asOf)
      .reduce((n, s) => n + s.cost, 0),
    pattern: statementPattern(statements, source.asOf),
    history: buildHistory(rows, months, sends),
  };
}
