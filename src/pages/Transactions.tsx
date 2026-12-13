import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, useApi } from '../api/client';
import type { Account, Transaction } from '../../shared/types';
import { Panel, PageHeader, Field, Spinner, ErrorNote, EmptyState } from '../components/ui';
import { IconSwap } from '../components/icons';
import { groupLegs, type Filters } from './transactions/shared';
import { QuickAdd } from './transactions/QuickAdd';
import { LedgerTable } from './transactions/LedgerTable';
import { TransferModal, EditModal } from './transactions/modals';
import { ImportModal } from './transactions/ImportModal';
import { MatchTransfersModal } from './transactions/MatchTransfersModal';

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function Transactions() {
  const accountsQ = useApi(() => api.accounts.list(), []);
  const categoriesQ = useApi(() => api.categories.list(), []);
  const tripsQ = useApi(() => api.trips.list(), []);

  const accounts = accountsQ.data ?? [];
  const categories = categoriesQ.data ?? [];
  const trips = tripsQ.data ?? [];

  const accountMap = useMemo(() => {
    const m = new Map<number, Account>();
    for (const a of accounts) m.set(a.id, a);
    return m;
  }, [accounts]);

  // ---- Filters (seeded from the URL so dashboard/trends drill-downs land here) ----
  const [searchParams, setSearchParams] = useSearchParams();
  const trip = searchParams.get('trip');
  const month = searchParams.get('month') ?? undefined;
  const [filters, setFilters] = useState<Filters>(() => ({
    category: searchParams.get('category') || undefined,
    account_id: searchParams.get('account_id') || undefined,
  }));
  // Debounced text search: keep an immediate input value, push to filters after a delay.
  const [qInput, setQInput] = useState('');
  useEffect(() => {
    const id = setTimeout(() => {
      setFilters((f) => (f.q === (qInput || undefined) ? f : { ...f, q: qInput || undefined }));
    }, 250);
    return () => clearTimeout(id);
  }, [qInput]);

  const { account_id, type, category, from, to, q, min, max } = filters;
  const txnsQ = useApi(
    () =>
      api.transactions.list({
        account_id: account_id ? Number(account_id) : undefined,
        type: type || undefined,
        category: category || undefined,
        from: from || undefined,
        to: to || undefined,
        q: q || undefined,
        month: month || undefined,
      }),
    [account_id, type, category, from, to, q, month],
  );

  const rows = txnsQ.data ?? [];
  // Min/max |amount| are applied client-side on the already-fetched rowset.
  const visibleRows = useMemo(() => {
    const lo = min ? Number(min) : NaN;
    const hi = max ? Number(max) : NaN;
    if (!trip && !Number.isFinite(lo) && !Number.isFinite(hi)) return rows;
    return rows.filter((t) => {
      if (trip && t.trip_id !== Number(trip)) return false;
      const a = Math.abs(t.amount);
      if (Number.isFinite(lo) && a < lo) return false;
      if (Number.isFinite(hi) && a > hi) return false;
      return true;
    });
  }, [rows, min, max, trip]);
  const legsByGroup = useMemo(() => groupLegs(rows), [rows]);

  const refetchAll = () => {
    txnsQ.refetch();
    accountsQ.refetch();
    tripsQ.refetch();
  };
  const setTrip = async (txnId: number, tripId: number | null) => {
    await api.transactions.setTrip(txnId, tripId);
    refetchAll();
  };

  function clearFilters() {
    setSearchParams({}, { replace: true });
    setFilters({});
    setQInput('');
  }

  const hasFilters = !!month || !!trip || !!account_id || !!type || !!category || !!from || !!to || !!q || !!min || !!max;

  // ---- Modal state ----------------------------------------------------------
  const [transferOpen, setTransferOpen] = useState(false);
  const [matchOpen, setMatchOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editTxn, setEditTxn] = useState<Transaction | null>(null);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Transactions"
        subtitle="Your full ledger — filter, sort, transfer, and import."
        actions={
          <div className="flex items-center gap-2">
            <button className="btn-outline" onClick={() => setImportOpen(true)}>
              Import CSV
            </button>
            <button className="btn-outline" onClick={() => setMatchOpen(true)}>
              Match transfers
            </button>
            <button className="btn-primary" onClick={() => setTransferOpen(true)}>
              <IconSwap className="h-4 w-4" />
              New Transfer
            </button>
          </div>
        }
      />

      {/* Quick add ------------------------------------------------------------ */}
      <QuickAdd accounts={accounts} categories={categories} onAdded={refetchAll} />

      {/* Filter bar ----------------------------------------------------------- */}
      <Panel
        title={['Filters', month, trip && (trips.find(t => t.id === Number(trip))?.name ?? 'Trip')].filter(Boolean).join(' · ')}
        actions={
          hasFilters ? (
            <button className="btn-ghost" onClick={clearFilters}>
              Clear
            </button>
          ) : undefined
        }
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Field label="Account">
            <select
              className="input"
              value={account_id ?? ''}
              onChange={(e) => setFilters((f) => ({ ...f, account_id: e.target.value || undefined }))}
            >
              <option value="">All accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Type">
            <select
              className="input"
              value={type ?? ''}
              onChange={(e) => setFilters((f) => ({ ...f, type: e.target.value || undefined }))}
            >
              <option value="">All types</option>
              <option value="income">Income</option>
              <option value="expense">Expense</option>
              <option value="transfer">Transfer</option>
            </select>
          </Field>
          <Field label="Category">
            <select
              className="input"
              value={category ?? ''}
              onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value || undefined }))}
            >
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="From">
            <input
              type="date"
              className="input"
              value={from ?? ''}
              onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value || undefined }))}
            />
          </Field>
          <Field label="To">
            <input
              type="date"
              className="input"
              value={to ?? ''}
              onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value || undefined }))}
            />
          </Field>
          <Field label="Search">
            <input
              type="search"
              className="input"
              placeholder="Description, counterparty…"
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
            />
          </Field>
          <Field label="Min amount (€)" hint="by size, ignoring sign">
            <input
              type="number"
              step="0.01"
              min="0"
              inputMode="decimal"
              className="input tabular-nums"
              placeholder="0,00"
              value={min ?? ''}
              onChange={(e) => setFilters((f) => ({ ...f, min: e.target.value || undefined }))}
            />
          </Field>
          <Field label="Max amount (€)" hint="by size, ignoring sign">
            <input
              type="number"
              step="0.01"
              min="0"
              inputMode="decimal"
              className="input tabular-nums"
              placeholder="0,00"
              value={max ?? ''}
              onChange={(e) => setFilters((f) => ({ ...f, max: e.target.value || undefined }))}
            />
          </Field>
        </div>
      </Panel>

      {/* Ledger --------------------------------------------------------------- */}
      <Panel title={`Ledger${visibleRows.length ? ` · ${visibleRows.length}` : ''}`}>
        {txnsQ.loading ? (
          <Spinner />
        ) : txnsQ.error ? (
          <ErrorNote error={txnsQ.error} />
        ) : visibleRows.length === 0 ? (
          <EmptyState
            title="No transactions match"
            hint={hasFilters ? 'Try clearing the filters.' : 'Add one with Quick add above.'}
          />
        ) : (
          <LedgerTable
            rows={visibleRows}
            accountMap={accountMap}
            legsByGroup={legsByGroup}
            trips={trips}
            categories={categories}
            onSetTrip={setTrip}
            onEdit={(t) => setEditTxn(t)}
            onDeleted={refetchAll}
          />
        )}
      </Panel>

      {/* Modals --------------------------------------------------------------- */}
      {transferOpen && (
        <TransferModal
          accounts={accounts}
          onClose={() => setTransferOpen(false)}
          onSaved={() => {
            setTransferOpen(false);
            refetchAll();
          }}
        />
      )}

      {matchOpen && (
        <MatchTransfersModal
          accounts={accounts}
          onClose={() => setMatchOpen(false)}
          onLinked={refetchAll}
        />
      )}

      {editTxn && (
        <EditModal
          txn={editTxn}
          accounts={accounts}
          categories={categories}
          rows={rows}
          onClose={() => setEditTxn(null)}
          onSaved={() => {
            setEditTxn(null);
            refetchAll();
          }}
        />
      )}

      {importOpen && (
        <ImportModal
          accounts={accounts}
          onClose={() => setImportOpen(false)}
          onImported={() => {
            setImportOpen(false);
            refetchAll();
          }}
        />
      )}
    </div>
  );
}
