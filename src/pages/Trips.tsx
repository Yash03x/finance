import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, useApi, useAction } from '../api/client';
import type { TripRecord } from '../api/client';
import { PageHeader, Badge, Field, Spinner, ErrorNote, EmptyState } from '../components/ui';
import { Modal } from '../components/Modal';
import { IconChevron, IconClose, IconPlus, IconSearch } from '../components/icons';
import { eur, moneyIn, formatDate, formatMonth, todayISO, tripDateRange, cx } from '../lib/format';
import { TripAmount, TripHolds } from '../components/TripAmount';
import { totalTripCost, type ReportTrip } from '../../shared/tripCosts';

const yearOf = (trip: TripRecord) => trip.start_date?.slice(0, 4) || 'Undated';
const searchKey = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const tripCount = (n: number) => `${n} ${n === 1 ? 'trip' : 'trips'}`;

// Many ledger names end in a month and year. Keep meaningful qualifiers and
// leave the saved name intact for editing or opening the full trip.
function displayName(name: string) {
  return name.replace(/ · (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(?:–[a-z]+)? \d{4}(?:–[a-z]+ \d{4})?$/i, '');
}

export default function Trips() {
  const tripsQ = useApi(() => api.trips.report(), []);
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState<number | null>(null);
  const [editing, setEditing] = useState<TripRecord | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const [removeTxn, removing] = useAction(async (tripId: number, txnId: number) => {
    await api.trips.unassign(tripId, txnId);
    tripsQ.refetch();
  });
  const [deleteTrip, deleting] = useAction(async (id: number) => {
    await api.trips.remove(id);
    tripsQ.refetch();
  });

  if (tripsQ.error || (tripsQ.loading && !tripsQ.data)) return <>
    <PageHeader title="Trips" />
    {tripsQ.error ? <ErrorNote error={tripsQ.error} /> : <Spinner label="Loading trips…" />}
  </>;

  const { trips, fromMonth } = tripsQ.data ?? { trips: [], fromMonth: null };
  const periods = new Map<string, string>();
  if (fromMonth) periods.set('recent', `Since ${formatMonth(fromMonth)}`);
  periods.set('all', 'All trips');
  const firstYear = fromMonth?.slice(0, 4);
  const partial = fromMonth && !fromMonth.endsWith('-01') &&
    trips.some(t => t.start_date && yearOf(t) === firstYear && t.start_date < fromMonth);
  for (const t of trips) {
    const year = yearOf(t);
    if (partial && year === firstYear) {
      periods.set('first', `${formatMonth(fromMonth).slice(0, 3)}–Dec ${year}`);
      periods.set(year, `${year} · full year`);
    } else {
      periods.set(year, year);
    }
  }
  const requested = params.get('period');
  const period = requested && periods.has(requested) ? requested : fromMonth ? 'recent' : 'all';
  const inPeriod = (t: TripRecord) => {
    if (period === 'all') return true;
    if (period === 'recent' || period === 'first') {
      return (t.start_date ?? '') >= (fromMonth ?? '') && (period === 'recent' || yearOf(t) === firstYear);
    }
    return yearOf(t) === period;
  };
  const search = params.get('q') ?? '';
  const sort = params.get('sort') ?? 'date';
  const query = searchKey(search.trim());
  function filter(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (!value) next.delete(key);
    else next.set(key, value);
    setOpen(null);
    setParams(next, { replace: key === 'q' });
  }
  const visible = trips.filter(t => inPeriod(t) &&
    searchKey([t.name, t.displayName, t.country].join(' ')).includes(query));
  const maxCost = visible.reduce((max, t) => Math.max(max, t.netEur ?? 0), 0);
  const returnTo = params.toString();
  const groups = new Map<string, ReportTrip[]>();
  for (const t of visible) {
    const year = yearOf(t);
    if (!groups.has(year)) groups.set(year, []);
    groups.get(year)!.push(t);
  }
  for (const rows of groups.values()) {
    if (sort === 'cost' || sort === 'day') {
      const by = sort === 'cost' ? 'netEur' : 'perDayEur';
      rows.sort((a, b) => (b[by] ?? -Infinity) - (a[by] ?? -Infinity));
    }
  }
  const total = totalTripCost(visible);
  const pending = visible.reduce((n, trip) => n + trip.pending.length, 0);
  const today = todayISO();

  return (
    <div>
      <PageHeader
        title="Trips"
        className="trip-head"
        subtitle="Your cost in euros after refunds and reimbursements."
        actions={
          <button className="btn-primary whitespace-nowrap" onClick={() => { setEditing(null); setModalOpen(true); }}>
            <IconPlus className="h-4 w-4" /> New trip
          </button>
        }
      />

      <div className="trip-overview">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1" role="status">
          <strong className="text-[26px] font-semibold tracking-tight">{total === null ? 'Rate needed' : eur(total)}</strong>
          <span className="text-[13px] text-[var(--muted)]">across {tripCount(visible.length)}</span>
          {pending > 0 && <span className="text-xs text-warn-deep dark:text-warn">Includes {pending} pending {pending === 1 ? 'charge' : 'charges'}</span>}
        </div>
        <nav className="flex flex-wrap gap-x-4" aria-label="Trip insights">
          <Link className="text-link" to="/explore/travel">Travel wrapped</Link>
          <Link className="text-link" to="/forecast/travel">Plan a trip</Link>
        </nav>
      </div>
      <div className="trip-filters">
        <label className="relative min-w-0">
          <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--quiet)]" />
          <input className="input pl-9" type="search" aria-label="Search trips" placeholder="Search trips…"
            value={search} onChange={event => filter('q', event.target.value)} />
        </label>
        <select className="input" aria-label="Trip period" value={period}
          onChange={event => filter('period', event.target.value)}>
          {[...periods].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <select className="input" aria-label="Sort trips within each year" value={sort}
          onChange={event => filter('sort', event.target.value)}>
          <option value="date">Newest first</option>
          <option value="cost">Highest cost</option>
          <option value="day">Most per day</option>
        </select>
      </div>
      {removing.error && <ErrorNote error={removing.error} />}
      {deleting.error && <ErrorNote error={deleting.error} />}
      {visible.length === 0 ? (
        <EmptyState title={query ? 'No matching trips' : 'No trips in this period'}
          hint={query ? 'Try another name, country or period.' : 'Choose another period or create a trip and assign transactions from the ledger.'} />
      ) : (
        <div className="space-y-4">
          {total === null && (
            <p role="status" className="text-sm text-warn-deep dark:text-warn">
              Some expenses need exchange rates. Update the local ECB history to see complete euro totals.
            </p>
          )}
          {[...groups].map(([year, rows]) => (
            <section key={year} className="card overflow-hidden" aria-label={year}>
              <header className="flex items-center justify-between gap-2 border-b border-hairline-light px-3 py-3 sm:px-5 dark:border-hairline">
                <div className="flex items-baseline gap-2.5">
                  <h2 className="section-title">{year}</h2>
                  <span className="text-xs text-ink-l2 dark:text-ink-2">{tripCount(rows.length)}</span>
                </div>
                <span className="text-lg font-[650] tabular-nums text-brand">{eur(totalTripCost(rows))}</span>
              </header>
              <table className="trip-costs w-full table-fixed" aria-label={`Trip costs for ${year}`}>
                <thead className="bg-surface-l2/60 dark:bg-surface-2/50">
                  <tr>
                    <th scope="col" className="th w-[44%] pl-3 sm:w-auto sm:pl-5">Trip</th>
                    <th scope="col" className="th hidden sm:table-cell sm:w-[25%] sm:px-2">Dates</th>
                    <th scope="col" className="th w-[30%] px-1 text-right sm:w-[22%] sm:px-3">Your cost</th>
                    <th scope="col" className="th w-[26%] pl-1 pr-2 text-right sm:w-[16%] sm:pr-5">Per day</th>
                  </tr>
                </thead>
                {rows.map(t => (
                  <TripRow key={t.id} trip={t} returnTo={returnTo} maxCost={maxCost} open={open === t.id} today={today}
                    onToggle={() => setOpen(open === t.id ? null : t.id)}
                    onEdit={() => { setEditing(t); setModalOpen(true); }}
                    onDelete={() => { if (confirm(`Delete trip "${t.name}"? Its transactions will stay in the ledger.`)) deleteTrip(t.id); }}
                    onRemoveTxn={id => removeTxn(t.id, id)} />
                ))}
              </table>
            </section>
          ))}
          <p className="text-xs leading-relaxed text-ink-l2 dark:text-ink-2">
            Trips are grouped by start year. Daily cost includes departure and return days. INR entries use the ECB rate on the posting date or the last available rate within five days.
            Totals use unrounded conversions.
          </p>
        </div>
      )}

      {modalOpen && (
        <TripModal trip={editing} onClose={() => setModalOpen(false)} onSaved={saved => {
          setModalOpen(false);
          setParams({ period: inPeriod(saved) ? period : 'all' });
          tripsQ.refetch();
        }} />
      )}
    </div>
  );
}

interface RowProps {
  trip: ReportTrip;
  returnTo: string;
  maxCost: number;
  open: boolean;
  today: string;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRemoveTxn: (id: number) => void;
}

function TripRow({ trip, open, onToggle, today, returnTo, maxCost, ...actions }: RowProps) {
  const dates = tripDateRange(trip.start_date, trip.end_date);
  const duration = trip.days ? `${trip.days} ${trip.days === 1 ? 'day' : 'days'}` : '';
  return (
    <tbody className="border-t border-hairline-light dark:border-hairline">
      <tr className={cx('tr-hover text-xs sm:text-sm', open && 'bg-brand-dim')}>
        <th scope="row" className="py-2 pl-1 pr-1 text-left font-medium sm:pl-2">
          <div className="flex items-center">
            <button type="button" className="icon-btn -ml-1"
              aria-expanded={open} aria-label={`Details for ${trip.name}`} onClick={onToggle}>
              <IconChevron className={cx('h-4 w-4 transition-transform', open && 'rotate-90')} />
            </button>
            <Link to={`/trips/${trip.id}`} state={{ returnTo }} title={trip.name}
              className="trip-name flex min-h-[var(--target-size)] min-w-0 flex-col justify-center py-1 hover:text-brand">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold">{trip.displayName ?? displayName(trip.name)}</span>
                {trip.pending.length > 0 && <Badge tone="amber">Pending</Badge>}
                {trip.start_date && trip.start_date > today && <Badge tone="violet">Booked</Badge>}
              </div>
              <div className="text-xs font-normal text-[var(--muted)] sm:hidden">{dates}</div>
            </Link>
          </div>
        </th>
        <td className="hidden p-2 text-[13px] text-[var(--muted)] sm:table-cell">
          <span className="hidden sm:inline">{dates}</span>
          {duration && <span className="ml-1.5 hidden text-xs xl:inline">· {duration}</span>}
        </td>
        <td className={cx('px-1 text-right font-[650] tabular-nums sm:px-3',
          trip.netEur !== null && trip.netEur < 0 ? 'text-pos-deep dark:text-pos' : 'text-ink-l1 dark:text-ink-1')}>
          <div className="flex items-center justify-end gap-3 [overflow-wrap:anywhere]">
            {maxCost > 0 && trip.netEur !== null && trip.netEur >= 0 && (
              <span className="hidden h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--soft)] md:block" aria-hidden="true">
                <span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${100 * trip.netEur / maxCost}%` }} />
              </span>
            )}
            <span className="md:min-w-[5.5rem]">{trip.netEur === null ? <span className="text-xs text-warn-deep dark:text-warn">Rate needed</span> : eur(trip.netEur)}</span>
          </div>
          <span className="daily-compact">{eur(trip.perDayEur)} per day</span>
        </td>
        <td className="pl-1 pr-2 text-right tabular-nums [overflow-wrap:anywhere] text-ink-l2 sm:pr-5 dark:text-ink-2">{eur(trip.perDayEur)}</td>
      </tr>
      {open && <tr><td colSpan={4}><TripBreakdown trip={trip} returnTo={returnTo} {...actions} /></td></tr>}
    </tbody>
  );
}

function TripBreakdown({ trip, returnTo, onEdit, onDelete, onRemoveTxn }: Omit<RowProps, 'open' | 'today' | 'onToggle' | 'maxCost'>) {
  return (
    <div className="space-y-3 border-t border-hairline-light bg-surface-l2/40 p-3 sm:p-4 dark:border-hairline dark:bg-surface-2/30">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-ink-l2 dark:text-ink-2">
          {trip.country && <span>{trip.country} · </span>}
          {trip.count} posted {trip.count === 1 ? 'transaction' : 'transactions'}
        </div>
        <div className="flex items-center gap-1">
          <Link className="btn-ghost text-brand" to={`/trips/${trip.id}`} state={{ returnTo }}>Open trip →</Link>
          <button type="button" className="btn-ghost" onClick={onEdit}>Edit</button>
          <button type="button" className="btn-ghost hover:text-neg-deep dark:hover:text-neg" onClick={onDelete}>Delete</button>
        </div>
      </div>
      <TripHolds trip={trip} />
      {trip.budget != null && trip.budget > 0 && (
        <div className="max-w-md text-xs text-ink-l2 dark:text-ink-2">
          EUR accounts · {eur(trip.total)} posted of {eur(trip.budget)} budgeted
          <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-surface-l3 dark:bg-surface-3">
            <div className={cx('h-full rounded-full', trip.total > trip.budget ? 'bg-neg' : 'bg-brand')}
              style={{ width: `${Math.min(100, Math.max(0, (trip.total / trip.budget) * 100))}%` }} />
          </div>
        </div>
      )}
      {trip.byAccountCurrency.map(({ currency, byCategory }) => byCategory.length > 0 && (
        <div key={currency} className="flex flex-wrap gap-2">
          {byCategory.map(c => (
            <Badge key={c.category}>{c.category} · {moneyIn(c.amount, currency)}</Badge>
          ))}
        </div>
      ))}
      {!trip.transactions.length && !trip.pending.length && (
        <p className="text-sm text-ink-l2 dark:text-ink-2">Assign transactions from the ledger.</p>
      )}
      {trip.transactions.length > 0 && (
        <table className="w-full table-fixed" aria-label="Posted transactions">
          <tbody>
            {trip.transactions.map(t => (
              <tr key={t.id} className="tr-hover border-b border-hairline-light last:border-0 dark:border-hairline">
                <td className="td hidden w-24 font-mono text-xs text-ink-l2 sm:table-cell dark:text-ink-2">{formatDate(t.date)}</td>
                <td className="td px-0 sm:px-2">
                  <div className="text-xs text-ink-l2 sm:hidden dark:text-ink-2">{formatDate(t.date)}</div>
                  <div className="break-words">{t.description || '—'}</div>
                  {t.fx_amount != null && t.fx_currency && t.fx_currency !== t.account_currency && (
                    <div className="text-xs text-ink-l3 dark:text-ink-3">{moneyIn(t.fx_amount, t.fx_currency)}</div>
                  )}
                </td>
                <td className="td hidden w-1/5 text-xs text-ink-l2 sm:table-cell dark:text-ink-2">{t.category}</td>
                <td className="td hidden w-1/5 text-xs text-ink-l2 md:table-cell dark:text-ink-2">{t.account_name}</td>
                <td className="td w-28 px-1 text-right sm:w-36"><TripAmount transaction={t} /></td>
                <td className="td w-11 p-0 text-right">
                  <button type="button" className="icon-btn hover:text-neg-deep dark:hover:text-neg"
                    title="Remove from trip" aria-label={`Remove ${t.description || 'entry'} from trip`} onClick={() => onRemoveTxn(t.id)}>
                    <IconClose className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function TripModal({ trip, onClose, onSaved }: { trip: TripRecord | null; onClose: () => void; onSaved: (saved: TripRecord) => void }) {
  const [name, setName] = useState(trip?.name ?? '');
  const [country, setCountry] = useState(trip?.country ?? '');
  const [start, setStart] = useState(trip?.start_date ?? '');
  const [end, setEnd] = useState(trip?.end_date ?? '');
  const [budget, setBudget] = useState(trip?.budget != null ? String(trip.budget) : '');
  const [notes, setNotes] = useState(trip?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setError('Give the trip a name.'); return; }
    if (start && end && end < start) { setError('The return date must be on or after departure.'); return; }
    const budgetNum = budget.trim() === '' ? null : Number(budget.replace(',', '.'));
    if (budgetNum !== null && (!Number.isFinite(budgetNum) || budgetNum < 0)) {
      setError('Budget must be a positive number, or left blank.');
      return;
    }
    setSaving(true);
    setError(null);
    const payload = { name, country: country || null, start_date: start || null, end_date: end || null, budget: budgetNum, notes: notes || null };
    try {
      const saved = trip ? await api.trips.update(trip.id, payload) : await api.trips.create(payload);
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={trip ? 'Edit trip' : 'New trip'}>
      <form onSubmit={save} className="space-y-3">
        <Field label="Name">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Weekend trip" autoFocus />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Country">
            <input className="input" value={country} onChange={(e) => setCountry(e.target.value)} placeholder="Destination" />
          </Field>
          <Field label="Budget €" hint="Optional — planned spending on EUR accounts.">
            <input
              type="number"
              step="0.01"
              min="0"
              inputMode="decimal"
              className="input"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="0.00"
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start"><input type="date" className="input" value={start ?? ''} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label="End"><input type="date" className="input" value={end ?? ''} onChange={(e) => setEnd(e.target.value)} /></Field>
        </div>
        <Field label="Notes"><input className="input" value={notes ?? ''} onChange={(e) => setNotes(e.target.value)} /></Field>
        {error && <ErrorNote error={error} />}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save trip'}</button>
        </div>
      </form>
    </Modal>
  );
}
