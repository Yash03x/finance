import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { api, useApi, useAction } from '../api/client';
import type { TripBudget, Transaction } from '../api/client';
import { Panel, Money, Spinner, ErrorNote, EmptyState } from '../components/ui';
import { eur, moneyIn, moneyColor, formatDate, formatMonth, todayISO, cx } from '../lib/format';
import { CHART_TOOLTIP, PALETTE } from '../lib/chartTheme';

// Category segment palette (per spec: brass / violet / pos / warn / ink-3 …).

export default function TripDetail() {
  const { id } = useParams();
  const tripId = Number(id);
  const tripsQ = useApi(() => api.trips.list(), []);
  const trip = (tripsQ.data ?? []).find((t) => t.id === tripId);

  if (tripsQ.loading) return <Spinner label="Loading trip…" />;
  if (tripsQ.error) return <ErrorNote error={tripsQ.error} />;
  if (!trip) {
    return (
      <div className="space-y-4">
        <Link to="/trips" className="microlabel hover:text-brass-deep dark:hover:text-brass">← Trips</Link>
        <EmptyState title="Trip not found" hint="It may have been deleted." />
      </div>
    );
  }
  return <TripView trip={trip} onChanged={tripsQ.refetch} />;
}

function TripView({ trip, onChanged }: { trip: TripBudget; onChanged: () => void }) {
  const [selectedCurrency, setSelectedCurrency] = useState('EUR');
  const view = trip.byAccountCurrency.find((c) => c.currency === selectedCurrency)
    ?? trip.byAccountCurrency[0] ?? { ...trip, currency: 'EUR' };
  const money = (value: number) => moneyIn(value, view.currency);
  const assigned = trip.transactions.filter((t) => t.account_currency === view.currency);
  const spend = assigned.filter((t) => t.type === 'expense');
  const days =
    trip.start_date && trip.end_date
      ? Math.max(1, Math.round((Date.parse(trip.end_date) - Date.parse(trip.start_date)) / 86400000) + 1)
      : null;
  const perDay = days ? view.total / days : null;

  // Budget pace: how far through the trip are we vs how much of the budget is gone.
  const budget = view.currency === 'EUR' && trip.budget != null && trip.budget > 0 ? trip.budget : null;
  const pace = useMemo(() => {
    if (!budget || !days || !trip.start_date || !trip.end_date) return null;
    const today = todayISO();
    const elapsed =
      today < trip.start_date
        ? 0
        : today > trip.end_date
          ? days
          : Math.min(days, Math.round((Date.parse(today) - Date.parse(trip.start_date)) / 86400000) + 1);
    const prorated = budget * (elapsed / days);
    return { elapsed, prorated, over: view.total > prorated };
  }, [budget, days, trip.start_date, trip.end_date, view.total]);

  // Spend per calendar day (net expense magnitude).
  const byDay = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of spend) m.set(t.date, (m.get(t.date) ?? 0) + -t.amount);
    return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, amount]) => ({ date, amount }));
  }, [spend]);
  const label = [trip.country, trip.start_date ? formatMonth(trip.start_date.slice(0, 7)) : null]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="space-y-3">
      <Link to="/trips" className="microlabel inline-block hover:text-brass-deep dark:hover:text-brass">← Trips</Link>

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[26px] font-[650] leading-none tracking-[-0.02em] text-ink-l1 dark:text-ink-1">{trip.name}</h1>
            {label && (
              <span className="rounded-full bg-trf-dim px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.1em] text-trf-deep dark:text-trf">
                {label}
              </span>
            )}
          </div>
          <div className="mt-1.5 text-[12.5px] text-ink-l2 dark:text-ink-2">
            {trip.start_date ? formatDate(trip.start_date) : '—'}
            {trip.end_date && trip.end_date !== trip.start_date ? ` – ${formatDate(trip.end_date)}` : ''}
            {days ? ` · ${days} ${days === 1 ? 'day' : 'days'}` : ''} · {trip.count} {trip.count === 1 ? 'transaction' : 'transactions'}
          </div>
        </div>
        <div className="text-right">
          <div className="microlabel">Trip spending</div>
          <div className="mt-1 text-[30px] font-[650] leading-none tracking-[-0.02em] tabular-nums text-neg-deep dark:text-neg">
            {trip.byAccountCurrency.length ? trip.byAccountCurrency.map((c) => <div key={c.currency}>{moneyIn(c.total, c.currency)}</div>) : eur(0)}
          </div>
          <div className="mt-1.5 text-[10.5px] text-ink-l3 dark:text-ink-3">
            {perDay != null ? `${money(perDay)}/day · ${view.currency} accounts` : 'spent on card & cash'}
          </div>
          {view.reimbursed > 0 && (
            <div className="mt-1 text-[10.5px] text-ink-l3 dark:text-ink-3">
              Gross {money(view.gross)} − reimbursed <span className="text-pos-deep dark:text-pos">{money(view.reimbursed)}</span> = your cost{' '}
              <span className="font-semibold text-ink-l1 dark:text-ink-1">{money(view.net)}</span>
            </div>
          )}
        </div>
      </div>

      {trip.byAccountCurrency.length > 1 && (
        <div className="flex flex-wrap items-center gap-2" aria-label="Account currency">
          {trip.byAccountCurrency.map((c) => (
            <button key={c.currency} type="button" aria-pressed={view.currency === c.currency}
              className={view.currency === c.currency ? 'btn-primary' : 'btn-ghost'}
              onClick={() => setSelectedCurrency(c.currency)}>{c.currency} accounts</button>
          ))}
          <span className="text-[11px] text-ink-l3 dark:text-ink-3">Shown in each account’s billed currency. No estimated conversion.</span>
        </div>
      )}
      <p className="text-[11px] text-ink-l3 dark:text-ink-3">Purchases minus refunds. Card repayments, account transfers and incoming payments are excluded from spending.</p>

      {/* Budget vs actual + pace */}
      {budget && (
        <Panel title="Budget · EUR accounts">
          <div className="flex items-baseline justify-between text-[12.5px]">
            <span className="text-ink-l2 dark:text-ink-2">
              spent <span className="font-semibold tabular-nums text-ink-l1 dark:text-ink-1">{money(view.total)}</span> of{' '}
              <span className="tabular-nums">{money(budget)}</span>
            </span>
            <span
              className={cx(
                'font-mono text-[11px] tabular-nums',
                view.total > budget ? 'font-semibold text-neg-deep dark:text-neg' : 'text-ink-l3 dark:text-ink-3',
              )}
            >
              {Math.round((view.total / budget) * 100)}%
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-l3 dark:bg-surface-3">
            <div
              className={cx('h-full rounded-full', view.total > budget ? 'bg-neg' : 'bg-brass')}
              style={{ width: `${Math.min(100, Math.max(0, (view.total / budget) * 100))}%` }}
            />
          </div>
          {pace && (
            <p className="mt-2 text-[11px] text-ink-l3 dark:text-ink-3">
              Day {pace.elapsed} of {days} — prorated budget {money(pace.prorated)} ·{' '}
              <span className={pace.over ? 'font-semibold text-neg-deep dark:text-neg' : 'text-pos-deep dark:text-pos'}>
                {pace.over
                  ? `${money(view.total - pace.prorated)} over pace`
                  : `${money(pace.prorated - view.total)} under pace`}
              </span>
            </p>
          )}
        </Panel>
      )}

      {/* By category + by currency */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Panel title={`By category · ${view.currency}`}>
          {view.byCategory.length === 0 ? (
            <EmptyState title="No categorized spend" />
          ) : (
            <>
              <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full">
                {view.byCategory.map((c, i) => (
                  <div
                    key={c.category}
                    style={{ width: `${(c.amount / view.total) * 100}%`, background: PALETTE[i % PALETTE.length] }}
                    className="h-full first:rounded-l-full last:rounded-r-full"
                    title={`${c.category} ${money(c.amount)}`}
                  />
                ))}
              </div>
              <div className="mt-3 space-y-1.5">
                {view.byCategory.map((c, i) => (
                  <div key={c.category} className="flex items-center gap-2 text-[12.5px]">
                    <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: PALETTE[i % PALETTE.length] }} />
                    <span className="min-w-0 [overflow-wrap:anywhere] text-ink-l1 dark:text-ink-1">{c.category}</span>
                    <span className="ml-auto shrink-0 tabular-nums text-ink-l2 dark:text-ink-2">{money(c.amount)}</span>
                    <span className="w-9 text-right font-mono text-[10px] text-ink-l3 dark:text-ink-3">
                      {Math.round((c.amount / view.total) * 100)}%
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </Panel>

        <Panel title={`Account spending · ${view.currency}`}>
          <dl className="space-y-2.5 text-[12.5px]">
            <Row k="Transactions" v={String(view.count)} />
            <Row k="Biggest day" v={byDay.length ? `${formatDate(byDay.reduce((a, b) => (b.amount > a.amount ? b : a)).date)} · ${money(Math.max(...byDay.map((d) => d.amount)))}` : '—'} />
            {days && <Row k="Avg / day" v={money(perDay ?? 0)} />}
          </dl>
          {view.byCurrency.length > 0 && (
            <>
              <div className="microlabel mt-4">Payment currency · billed in {view.currency}</div>
              <div className="mt-2 space-y-1.5">
                {view.byCurrency.map((c) => (
                  <div key={c.currency} className="flex items-center justify-between text-[12.5px]">
                    <span className="font-mono text-[11px] text-ink-l2 dark:text-ink-2">{c.currency}</span>
                    <span className="tabular-nums text-ink-l1 dark:text-ink-1">
                      {money(c.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </Panel>
      </div>

      {/* Spend per day + transactions */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <Panel title={`Spend per day · ${view.currency}`}>
          {byDay.length === 0 ? (
            <EmptyState title="No spend yet" />
          ) : (
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byDay} margin={{ top: 8, right: 4, bottom: 0, left: 4 }}>
                  <XAxis
                    dataKey="date"
                    tickFormatter={(d) => formatDate(d).slice(0, 5)}
                    tick={{ fontSize: 9, fontFamily: 'ui-monospace, monospace', fill: '#716C61' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis hide />
                  <Tooltip
                    cursor={{ fill: 'rgba(201,169,109,0.08)' }}
                    contentStyle={CHART_TOOLTIP}
                    labelStyle={{ color: '#A9A296' }}
                    formatter={(v: number) => [money(v), 'Spent']}
                    labelFormatter={(d) => formatDate(d as string)}
                  />
                  <Bar dataKey="amount" radius={[2, 2, 0, 0]} isAnimationActive={false}>
                    {byDay.map((d) => (
                      <Cell key={d.date} fill="#C9A96D" />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel
          title={`Assigned transactions · ${view.currency}`}
          actions={
            <Link to={`/transactions?trip=${trip.id}`} className="microlabel hover:text-brass-deep dark:hover:text-brass">
              Assign more in the ledger →
            </Link>
          }
        >
          <div className="-mx-4 overflow-x-auto sm:mx-0">
            <table className="w-full min-w-[420px] border-collapse">
              <thead>
                <tr className="border-b border-hairline-light2 dark:border-hairline-2">
                  <th className="th">Date</th>
                  <th className="th">Description</th>
                  <th className="th text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {assigned.map((t) => (
                  <tr key={t.id} className="tr-hover">
                    <td className="td font-mono text-[11px] text-ink-l3 dark:text-ink-3">{formatDate(t.date)}</td>
                    <td className="td">
                      <div className="truncate text-ink-l1 dark:text-ink-1">{t.description || '—'}</div>
                      <div className="text-[10.5px] text-ink-l3 dark:text-ink-3">{[t.account_name, t.category ?? t.type].join(' · ')}</div>
                      {t.fx_amount != null && t.fx_currency && t.fx_currency !== t.account_currency && (
                        <div className="text-[10.5px] text-ink-l3 dark:text-ink-3">Original {moneyIn(t.fx_amount, t.fx_currency)}</div>
                      )}
                    </td>
                    <td className="td text-right">
                      <span className={cx('tabular-nums', moneyColor(t.amount))}>{money(t.amount)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>

      {view.currency === 'EUR' && <SuggestedTransactions trip={trip} onChanged={onChanged} />}
    </div>
  );
}

/**
 * Unassigned expenses that fall inside the trip dates (or match a trip
 * currency) — tick the real ones and assign them in one go.
 */
function SuggestedTransactions({ trip, onChanged }: { trip: TripBudget; onChanged: () => void }) {
  const sugQ = useApi(() => api.trips.suggested(trip.id), [trip.id]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [assign, assignState] = useAction(async () => {
    await api.trips.assign(trip.id, [...selected]);
    setSelected(new Set());
    sugQ.refetch();
    onChanged();
  });

  const rows: Transaction[] = sugQ.data ?? [];
  if (sugQ.loading && !sugQ.data) return null;
  if (sugQ.error) return <ErrorNote error={sugQ.error} />;
  if (rows.length === 0) return null;

  const allSelected = rows.length > 0 && rows.every((t) => selected.has(t.id));
  const toggle = (id: number) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <Panel
      title={`Suggested transactions (${rows.length})`}
      actions={
        <button
          className="btn-primary px-2.5 py-1 text-xs"
          disabled={selected.size === 0 || assignState.loading}
          onClick={() => assign()}
        >
          {assignState.loading ? 'Assigning…' : `Assign selected${selected.size ? ` (${selected.size})` : ''}`}
        </button>
      }
    >
      <p className="mb-2 text-[11px] text-ink-l3 dark:text-ink-3">
        Unassigned expenses within the trip dates or in a currency this trip already uses.
      </p>
      {assignState.error && (
        <div className="mb-2">
          <ErrorNote error={assignState.error} />
        </div>
      )}
      <div className="-mx-4 overflow-x-auto sm:mx-0">
        <table className="w-full min-w-[420px] border-collapse">
          <thead>
            <tr className="border-b border-hairline-light2 dark:border-hairline-2">
              <th className="th w-8">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((t) => t.id)))}
                  aria-label="Select all suggestions"
                />
              </th>
              <th className="th">Date</th>
              <th className="th">Description</th>
              <th className="th text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id} className="tr-hover cursor-pointer" onClick={() => toggle(t.id)}>
                <td className="td w-8">
                  <input
                    type="checkbox"
                    checked={selected.has(t.id)}
                    onChange={() => toggle(t.id)}
                    onClick={(e) => e.stopPropagation()}
                    aria-label={`Select ${t.description ?? 'transaction'}`}
                  />
                </td>
                <td className="td font-mono text-[11px] text-ink-l3 dark:text-ink-3">{formatDate(t.date)}</td>
                <td className="td">
                  <div className="truncate text-ink-l1 dark:text-ink-1">{t.description || '—'}</div>
                  <div className="text-[10.5px] text-ink-l3 dark:text-ink-3">
                    {[t.category, t.fx_currency && t.fx_currency !== 'EUR' ? t.fx_currency : null].filter(Boolean).join(' · ')}
                  </div>
                </td>
                <td className="td text-right">
                  <Money value={t.amount} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-center justify-between border-b border-hairline-light pb-2 last:border-0 last:pb-0 dark:border-hairline">
      <dt className="text-ink-l2 dark:text-ink-2">{k}</dt>
      <dd className="tabular-nums text-ink-l1 dark:text-ink-1">{v}</dd>
    </div>
  );
}
