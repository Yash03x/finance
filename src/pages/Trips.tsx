import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, useApi, useAction } from '../api/client';
import type { TripBudget, TripRecord } from '../api/client';
import { PageHeader, KpiCard, Badge, Field, Spinner, ErrorNote, EmptyState } from '../components/ui';
import { Modal } from '../components/Modal';
import { IconPlus } from '../components/icons';
import { eur, moneyIn, moneyColor, num, formatDate, cx } from '../lib/format';
import { useAccountNames } from '../lib/useAccountNames';

export default function Trips() {
  const tripsQ = useApi(() => api.trips.list(), []);
  const accountsQ = useApi(() => api.accounts.list(), []);
  const [open, setOpen] = useState<number | null>(null);
  const [editing, setEditing] = useState<TripRecord | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const accountNames = useAccountNames(accountsQ.data);

  const [removeTxn] = useAction(async (id: number) => {
    await api.transactions.setTrip(id, null);
    tripsQ.refetch();
  });
  const [deleteTrip] = useAction(async (id: number) => {
    await api.trips.remove(id);
    tripsQ.refetch();
  });

  if (tripsQ.loading && !tripsQ.data) {
    return (
      <div>
        <PageHeader title="Trips" />
        <Spinner label="Loading trips…" />
      </div>
    );
  }
  if (tripsQ.error) {
    return (
      <div>
        <PageHeader title="Trips" />
        <ErrorNote error={tripsQ.error} />
      </div>
    );
  }

  const trips = tripsQ.data ?? [];
  const currencyTotals = new Map<string, number>();
  for (const trip of trips) {
    for (const c of trip.byAccountCurrency) currencyTotals.set(c.currency, (currencyTotals.get(c.currency) ?? 0) + c.total);
  }
  const totals = [...currencyTotals.entries()].sort(([a], [b]) => a.localeCompare(b));

  return (
    <div>
      <PageHeader
        title="Trips"
        subtitle="Purpose-based budgets — includes flights & hotels booked ahead of time. Assign transactions from the Transactions ledger."
        actions={
          <button className="btn-primary" onClick={() => { setEditing(null); setModalOpen(true); }}>
            <IconPlus className="h-4 w-4" /> New trip
          </button>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <KpiCard label="Trips" value={String(trips.length)} />
        <KpiCard label="Total trip spend" value={totals.length ? totals.map(([currency, amount]) => <div key={currency}>{moneyIn(amount, currency)}</div>) : eur(0)} tone="neg" sub={totals.length > 1 ? 'Separate account currencies' : undefined} />
        <KpiCard label="Avg per trip" value={totals.length ? totals.map(([currency, amount]) => <div key={currency}>{moneyIn(amount / trips.length, currency)}</div>) : eur(0)} tone="neg" />
      </div>

      {trips.length === 0 ? (
        <EmptyState title="No trips yet" hint="Create a trip, then assign its transactions from the ledger." />
      ) : (
        <div className="space-y-3">
          {trips.map((t) => (
            <TripCard
              key={t.id}
              trip={t}
              open={open === t.id}
              onToggle={() => setOpen(open === t.id ? null : t.id)}
              accountNames={accountNames}
              onEdit={() => { setEditing(t); setModalOpen(true); }}
              onDelete={() => { if (confirm(`Delete trip "${t.name}"? (transactions stay, just un-assigned)`)) deleteTrip(t.id); }}
              onRemoveTxn={(id) => removeTxn(id)}
            />
          ))}
        </div>
      )}

      {modalOpen && (
        <TripModal trip={editing} onClose={() => setModalOpen(false)} onSaved={() => { setModalOpen(false); tripsQ.refetch(); }} />
      )}
    </div>
  );
}

function TripCard({
  trip,
  open,
  onToggle,
  accountNames,
  onEdit,
  onDelete,
  onRemoveTxn,
}: {
  trip: TripBudget;
  open: boolean;
  onToggle: () => void;
  accountNames: ReadonlyMap<number, string>;
  onEdit: () => void;
  onDelete: () => void;
  onRemoveTxn: (id: number) => void;
}) {
  const dateRange =
    trip.start_date && trip.end_date
      ? `${formatDate(trip.start_date)} – ${formatDate(trip.end_date)}`
      : trip.start_date
        ? formatDate(trip.start_date)
        : 'no dates';
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center gap-3 p-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link to={`/trips/${trip.id}`} className="font-[650] tracking-[-0.01em] text-ink-l1 hover:text-brass-deep dark:text-ink-1 dark:hover:text-brass">
              {trip.name}
            </Link>
            {trip.country && <Badge tone="violet">{trip.country}</Badge>}
          </div>
          <div className="mt-1 text-[11px] text-ink-l2 dark:text-ink-2">
            {dateRange} · {trip.count} transactions
          </div>
          {trip.reimbursed > 0 && (
            <div className="mt-1 text-[11px] text-ink-l3 dark:text-ink-3">
              EUR accounts: gross {eur(trip.gross)} − reimbursed <span className="text-pos-deep dark:text-pos">{eur(trip.reimbursed)}</span> = your cost{' '}
              <span className="font-semibold text-ink-l1 dark:text-ink-1">{eur(trip.net)}</span>
            </div>
          )}
          {trip.budget != null && trip.budget > 0 && (
            <div className="mt-2 max-w-md">
              <div className="flex items-baseline justify-between text-[10.5px] text-ink-l3 dark:text-ink-3">
                <span>
                  EUR accounts: spent <span className="tabular-nums">{eur(trip.total)}</span> of <span className="tabular-nums">{eur(trip.budget)}</span>
                </span>
                <span className={cx('tabular-nums', trip.total > trip.budget && 'font-semibold text-neg-deep dark:text-neg')}>
                  {Math.round((trip.total / trip.budget) * 100)}%
                </span>
              </div>
              <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-surface-l3 dark:bg-surface-3">
                <div
                  className={cx('h-full rounded-full', trip.total > trip.budget ? 'bg-neg' : 'bg-brass')}
                  style={{ width: `${Math.min(100, Math.max(0, (trip.total / trip.budget) * 100))}%` }}
                />
              </div>
            </div>
          )}
        </div>
        <div className="shrink-0 text-right">
          <div className="text-lg font-[650] tabular-nums text-neg-deep dark:text-neg">
            {trip.byAccountCurrency.length ? trip.byAccountCurrency.map((c) => <div key={c.currency}>{moneyIn(c.total, c.currency)}</div>) : eur(0)}
          </div>
          <div className="flex gap-2 text-[11px]">
            <Link to={`/trips/${trip.id}`} className="text-brass-deep hover:brightness-110 dark:text-brass">open →</Link>
            <button className="text-ink-l3 hover:text-brass-deep dark:text-ink-3 dark:hover:text-brass" onClick={onEdit}>edit</button>
            <button className="text-ink-l3 hover:text-neg-deep dark:text-ink-3 dark:hover:text-neg" onClick={onDelete}>delete</button>
            <button className="text-ink-l3 hover:text-ink-l1 dark:text-ink-3 dark:hover:text-ink-1" onClick={onToggle}>{open ? 'hide' : 'details'}</button>
          </div>
        </div>
      </div>

      {open && (
        <div className="border-t border-hairline-light dark:border-hairline">
          {trip.byCategory.length > 0 && (
            <div className="flex flex-wrap gap-2 p-3">
              {trip.byCategory.map((c) => (
                <span key={c.category} className="badge bg-surface-l3 text-ink-l2 dark:bg-surface-3 dark:text-ink-2">
                  {c.category} · <span className="font-semibold">{eur(c.amount)}</span>
                </span>
              ))}
            </div>
          )}
          {trip.transactions.length === 0 ? (
            <p className="p-4 text-sm text-ink-l3 dark:text-ink-3">No transactions assigned yet. Assign them from the ledger.</p>
          ) : (
            <table className="w-full">
              <tbody>
                {trip.transactions.map((t) => (
                  <tr key={t.id} className="tr-hover border-b border-hairline-light last:border-0 dark:border-hairline">
                    <td className="td w-[84px] font-mono text-[11px] text-ink-l3 dark:text-ink-3">{formatDate(t.date)}</td>
                    <td className="td">
                      <div className="truncate">{t.description || '—'}</div>
                      {t.fx_amount != null && t.fx_currency && (
                        <div className="text-[10.5px] text-ink-l3 dark:text-ink-3">{num(t.fx_amount, 2)} {t.fx_currency}</div>
                      )}
                    </td>
                    <td className="td hidden text-[11px] text-ink-l3 sm:table-cell dark:text-ink-3">{t.category || ''}</td>
                    <td className="td hidden text-[11px] text-ink-l3 md:table-cell dark:text-ink-3">{t.account_name || accountNames.get(t.account_id) || ''}</td>
                    <td className="td text-right"><span className={cx('tabular-nums', moneyColor(t.amount))}>{moneyIn(t.amount, t.account_currency)}</span></td>
                    <td className="td w-8 text-right">
                      <button className="text-ink-l3 hover:text-neg-deep dark:text-ink-3 dark:hover:text-neg" title="Remove from trip" onClick={() => onRemoveTxn(t.id)}>✕</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

function TripModal({ trip, onClose, onSaved }: { trip: TripRecord | null; onClose: () => void; onSaved: () => void }) {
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
    const budgetNum = budget.trim() === '' ? null : Number(budget.replace(',', '.'));
    if (budgetNum !== null && (!Number.isFinite(budgetNum) || budgetNum < 0)) {
      setError('Budget must be a positive number, or left blank.');
      return;
    }
    setSaving(true);
    setError(null);
    const payload = { name, country: country || null, start_date: start || null, end_date: end || null, budget: budgetNum, notes: notes || null };
    try {
      if (trip) await api.trips.update(trip.id, payload);
      else await api.trips.create(payload);
      onSaved();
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
