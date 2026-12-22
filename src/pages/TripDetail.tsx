import { useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { api, useApi, useAction } from '../api/client';
import type { TripBudget, Transaction } from '../api/client';
import { PageHeader, Panel, Money, Spinner, ErrorNote, EmptyState } from '../components/ui';
import { eur, moneyIn, formatDate, displayDate, todayISO, cx } from '../lib/format';
import { round2, sum, tripAmount } from '../../shared/calc';
import type { ReportTrip } from '../../shared/tripCosts';
import { TripAmount, TripHolds } from '../components/TripAmount';
import { CHART, CHART_TOOLTIP, CHART_TOOLTIP_LABEL, CHART_TICK, CHART_CURSOR } from '../lib/chartTheme';

export default function TripDetail() {
  const { id } = useParams();
  const tripId = Number(id);
  const tripsQ = useApi(() => api.trips.report(), []);
  const trip = tripsQ.data?.trips.find((t) => t.id === tripId);

  if (tripsQ.error || !trip) {
    return (
      <div className="space-y-4">
        <Link to="/trips" className="text-link">← Trips</Link>
        <PageHeader title="Trip details" />
        {tripsQ.error ? <ErrorNote error={tripsQ.error} /> : tripsQ.loading
          ? <Spinner label="Loading trip…" />
          : <EmptyState title="Trip not found" hint="It may have been deleted." />}
      </div>
    );
  }
  return <TripView trip={trip} onChanged={tripsQ.refetch} />;
}

function TripView({ trip, onChanged }: { trip: ReportTrip; onChanged: () => void }) {
  const payday = useApi(api.payday, [trip]);
  const returnTo = useLocation().state?.returnTo;
  const back = returnTo ? `/trips?${returnTo}` : '/trips';
  const [selectedCurrency, setSelectedCurrency] = useState('EUR');
  const view = trip.byAccountCurrency.find((c) => c.currency === selectedCurrency)
    ?? trip.byAccountCurrency[0] ?? { ...trip, currency: 'EUR' };
  const money = (value: number) => moneyIn(value, view.currency);
  const assigned = trip.transactions.filter((t) => t.account_currency === view.currency);
  const spend = assigned.filter((t) => t.type === 'expense');
  const refunds = round2(view.gross - view.reimbursed - view.net);
  const categoryTotal = sum(view.byCategory.map((c) => c.amount));
  const { days, netEur, perDayEur } = trip;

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
    for (const t of spend) m.set(t.date, round2((m.get(t.date) ?? 0) - tripAmount(t)));
    return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, amount]) => ({ date, amount }));
  }, [spend]);
  const biggestDay = byDay.filter((d) => d.amount > 0).sort((a, b) => b.amount - a.amount)[0];
  const dates = [trip.start_date, trip.end_date === trip.start_date ? null : trip.end_date]
    .map(date => date && displayDate(date)).filter(Boolean).join(' – ');
  const label = [trip.country, dates, days ? `${days} ${days === 1 ? 'day' : 'days'}` : null].filter(Boolean).join(' · ');

  const breakdown = (
    <>
      <div className="trip-breakdown">
        <Panel title={`By category · ${view.currency}`}>
          {categoryTotal === 0 ? (
            <EmptyState title={view.net < 0 ? 'Only credits in this currency' : 'No net category spending'} />
          ) : (
            <>
              <ul className="space-y-3">
                {view.byCategory.map(c => (
                  <li key={c.category}>
                    <div className="flex items-center gap-2 text-[13px]">
                      <span className="min-w-0 [overflow-wrap:anywhere]">{c.category}</span>
                      <span className="ml-auto shrink-0 font-medium">{money(c.amount)}</span>
                      <span className="w-10 text-right text-xs text-[var(--muted)]">{Math.round((c.amount / categoryTotal) * 100)}%</span>
                    </div>
                    <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[var(--soft)]">
                      <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${100 * c.amount / categoryTotal}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
              {categoryTotal !== view.net && (
                <p className="mt-3 text-xs text-[var(--muted)]">Percentages use categories with positive net spending.</p>
              )}
            </>
          )}
        </Panel>
        <Panel title={`Posted amounts · ${view.currency}`}>
          <dl className="space-y-2.5 text-sm">
            <Row k="Transactions" v={String(view.count)} />
            <Row k="Biggest day" v={biggestDay ? `${formatDate(biggestDay.date)} · ${money(biggestDay.amount)}` : '—'} />
            <Row k="Charges" v={money(view.gross)} />
            {refunds > 0 && <Row k="Refunds" v={money(refunds)} />}
            {view.reimbursed > 0 && <Row k="Reimbursements" v={money(view.reimbursed)} />}
            <Row k="Net posted" v={money(view.net)} />
          </dl>
          {view.byCurrency.length > 0 && (
            <>
              <div className="microlabel mt-4">Payment currency · billed in {view.currency}</div>
              <div className="mt-2 space-y-1.5">
                {view.byCurrency.map((c) => (
                  <div key={c.currency} className="flex items-center justify-between text-[13px]">
                    <span className="font-mono text-xs text-ink-l2 dark:text-ink-2">{c.currency}</span>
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

      {byDay.length > 1 && (
        <Panel title={`Posted by date · ${view.currency}`}>
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byDay} margin={{ top: 8, right: 12, bottom: 0, left: 0 }} accessibilityLayer>
                <CartesianGrid vertical={false} stroke={CHART.grid} />
                <XAxis dataKey="date" tickFormatter={d => displayDate(d, false)}
                  tick={CHART_TICK} minTickGap={18} axisLine={false} tickLine={false} />
                <YAxis width={48} tick={CHART_TICK} tickLine={false} axisLine={false} />
                <Tooltip cursor={CHART_CURSOR} contentStyle={CHART_TOOLTIP} labelStyle={CHART_TOOLTIP_LABEL}
                  formatter={(v: number) => [money(v), 'Net cost']} labelFormatter={d => displayDate(d as string)} />
                <Bar dataKey="amount" fill={CHART.accent} maxBarSize={54} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      )}
    </>
  );

  return (
    <div className="trip-detail">
      <Link to={back} className="text-link">← Trips</Link>
      <PageHeader title={trip.displayName ?? trip.name} subtitle={label} />

      <section className="panel flex flex-wrap items-center justify-between gap-4" aria-label="Overall trip cost">
        <dl className="flex flex-wrap items-baseline gap-x-8 gap-y-3">
          <div>
            <dt className="label">Your cost</dt>
            <dd className="text-[28px] font-semibold leading-tight tracking-tight">{netEur === null ? 'Rate needed' : eur(netEur)}</dd>
          </div>
          {perDayEur !== null && <div>
            <dt className="label">Per day</dt>
            <dd className="text-[22px] font-semibold leading-tight tracking-tight">{eur(perDayEur)}</dd>
          </div>}
        </dl>
        <div className="max-w-sm text-[13px] leading-relaxed text-[var(--muted)]">
          {netEur === null ? (
            <p role="status" className="text-warn-deep dark:text-warn">Some exchange rates are missing. Check the billed amounts below.</p>
          ) : (
            <p>After refunds and reimbursements across all accounts.
              {trip.byAccountCurrency.some(c => c.currency === 'INR') && ' INR amounts use historical ECB rates.'}
            </p>
          )}
          <p>{trip.count} posted {trip.count === 1 ? 'transaction' : 'transactions'}</p>
        </div>
      </section>
      <TripHolds trip={trip} />
      {payday.data?.commitments.filter(c => c.tripId === trip.id && c.remaining > 0).map(c =>
        <section key={c.label} className="commitment-line">
          <div><strong>{c.label} · {eur(c.remaining/100)} remaining</strong>
            <p>{eur(c.paid/100)} of {eur(c.total/100)} paid. Due {displayDate(c.date)} from {c.wallet}.</p></div>
          <div><Link className="text-link" to="/forecast/year">View in forecast</Link>
            <p>The remaining amount is excluded from recorded trip costs.</p></div>
        </section>)}
      {trip.notes && <p className="whitespace-pre-line text-[var(--muted)] [overflow-wrap:anywhere]">{trip.notes}</p>}

      {trip.byAccountCurrency.length > 1 && (
        <div role="group" className="segments" aria-label="Account currency for the breakdown">
          {trip.byAccountCurrency.map(c => (
            <button key={c.currency} type="button" aria-pressed={view.currency === c.currency}
              onClick={() => setSelectedCurrency(c.currency)}>{c.currency} accounts</button>
          ))}
        </div>
      )}

      {/* Budget vs actual + pace */}
      {budget && (
        <Panel title="Budget · EUR accounts">
          <div className="flex items-baseline justify-between text-[13px]">
            <span className="text-ink-l2 dark:text-ink-2">
              spent <span className="font-semibold tabular-nums text-ink-l1 dark:text-ink-1">{money(view.total)}</span> of{' '}
              <span className="tabular-nums">{money(budget)}</span>
            </span>
            <span
              className={cx(
                'font-mono text-xs tabular-nums',
                view.total > budget ? 'font-semibold text-neg-deep dark:text-neg' : 'text-ink-l3 dark:text-ink-3',
              )}
            >
              {Math.round((view.total / budget) * 100)}%
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-l3 dark:bg-surface-3">
            <div
              className={cx('h-full rounded-full', view.total > budget ? 'bg-neg' : 'bg-brand')}
              style={{ width: `${Math.min(100, Math.max(0, (view.total / budget) * 100))}%` }}
            />
          </div>
          {pace && (
            <p className="mt-2 text-xs text-ink-l3 dark:text-ink-3">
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

      {assigned.length > 2 ? breakdown : assigned.length > 0 && (
        <details className="trip-details">
          <summary className="font-medium">Cost breakdown · {view.currency}</summary>
          {breakdown}
        </details>
      )}

      <Panel
        title={`Posted transactions · ${view.currency}`}
        actions={view.currency === 'EUR' && (
          <Link to={`/transactions?trip=${trip.id}`} className="text-link">View EUR ledger →</Link>
        )}
      >
        {assigned.length === 0 ? <EmptyState title="No posted transactions" /> : (
          <table className="w-full table-fixed">
            <thead>
              <tr className="border-b border-[var(--rule)]">
                <th scope="col" className="th hidden w-32 pl-0 sm:table-cell">Date</th>
                <th scope="col" className="th pl-0">Description</th>
                <th scope="col" className="th hidden w-1/5 md:table-cell">Category</th>
                <th scope="col" className="th hidden w-1/5 lg:table-cell">Account</th>
                <th scope="col" className="th w-32 pr-0 text-right sm:w-40">Amount</th>
              </tr>
            </thead>
            <tbody>
              {assigned.map(t => (
                <tr key={t.id} className="tr-hover [overflow-wrap:anywhere]">
                  <td className="td hidden pl-0 text-[var(--muted)] sm:table-cell">{displayDate(t.date)}</td>
                  <td className="td pl-0">
                    <div className="text-xs text-[var(--quiet)] sm:hidden">{displayDate(t.date)}</div>
                    <div className="font-medium">{t.description || '—'}</div>
                    <div className="text-xs text-[var(--muted)] lg:hidden">
                      {t.account_name}<span className="md:hidden"> · {t.category ?? t.type}</span>
                    </div>
                    {t.fx_amount != null && t.fx_currency && t.fx_currency !== t.account_currency && (
                      <div className="text-xs text-[var(--muted)]">Original {moneyIn(t.fx_amount, t.fx_currency)}</div>
                    )}
                  </td>
                  <td className="td hidden md:table-cell">{t.category ?? t.type}</td>
                  <td className="td hidden lg:table-cell">{t.account_name}</td>
                  <td className="td pr-0 text-right"><TripAmount transaction={t} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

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
      <p className="mb-2 text-xs text-ink-l3 dark:text-ink-3">
        Unassigned expenses within the trip dates or in a currency this trip already uses.
      </p>
      {assignState.error && (
        <div className="mb-2">
          <ErrorNote error={assignState.error} />
        </div>
      )}
      <div>
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr className="border-b border-hairline-light2 dark:border-hairline-2">
              <th className="th w-8 px-0">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((t) => t.id)))}
                  aria-label="Select all suggestions"
                />
              </th>
              <th className="th hidden w-32 sm:table-cell">Date</th>
              <th className="th">Description</th>
              <th className="th w-24 px-0 text-right sm:w-36">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id} className="tr-hover cursor-pointer" onClick={() => toggle(t.id)}>
                <td className="td w-8 px-0">
                  <input
                    type="checkbox"
                    checked={selected.has(t.id)}
                    onChange={() => toggle(t.id)}
                    onClick={(e) => e.stopPropagation()}
                    aria-label={`Select ${t.description ?? 'transaction'}`}
                  />
                </td>
                <td className="td hidden text-[var(--muted)] sm:table-cell">{formatDate(t.date)}</td>
                <td className="td">
                  <div className="text-xs text-[var(--muted)] sm:hidden">{displayDate(t.date)}</div>
                  <div className="[overflow-wrap:anywhere]">{t.description || '—'}</div>
                  <div className="text-xs text-ink-l3 dark:text-ink-3">
                    {[t.category, t.fx_currency && t.fx_currency !== 'EUR' ? t.fx_currency : null].filter(Boolean).join(' · ')}
                  </div>
                </td>
                <td className="td px-0 text-right">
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
    <div className="flex items-center justify-between gap-2 border-b border-hairline-light pb-2 last:border-0 last:pb-0 dark:border-hairline">
      <dt className="text-ink-l2 dark:text-ink-2">{k}</dt>
      <dd className="text-right font-medium">{v}</dd>
    </div>
  );
}
