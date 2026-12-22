import { useDeferredValue, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, useApi } from '../api/client';
import { ledgerRows } from '../../shared/ledgerView';
import { TrashPanel } from '../components/TrashPanel';
import { formatMonth, cx } from '../lib/format';
import { useToast } from '../lib/toast';
import type { Account, Transaction } from '../../shared/types';
import { PageHeader, Field, Spinner, ErrorNote, EmptyState } from '../components/ui';
import { IconSwap, IconSearch, IconImport, IconFilter } from '../components/icons';
import { groupLegs } from './transactions/shared';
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

  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const q = useDeferredValue(search);
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const account_id = params.get('account_id') ?? '';
  const category = params.get('category') ?? '';
  const month = params.get('month') ?? '';
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const type = params.get('type') ?? '';
  const trip = params.get('trip') ?? '';
  const tripId = trip ? Number(trip) : undefined;
  const deleted = params.get('view') === 'deleted';
  const uncategorized = category === 'Uncategorized';
  const count = [from, to, type, trip, min, max].filter(Boolean).length;
  const [more, setMore] = useState(count > 0);
  const filterCount = count + [account_id, month, category].filter(Boolean).length;
  const hasFilters = !!(filterCount || search);
  const [toolsOpen, setToolsOpen] = useState(false);

  function filter(changes: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  }
  function clearFilters() {
    setParams({}, { replace: true });
    setSearch('');
    setMin('');
    setMax('');
    setMore(false);
  }

  // One book-scoped read. Search text stays in memory and filtering does not
  // hide the opposite transfer leg from the editor or alter the selected book.
  const txnsQ = useApi(() => api.transactions.list());
  const rows = txnsQ.data ?? [];
  const months = useMemo(() => [...new Set(rows.map(r => r.date.slice(0, 7)))].sort().reverse(), [rows]);
  const categoryOptions = useMemo(() => {
    const names = new Set(categories.map(c => c.name));
    for (const row of rows) if (row.category) names.add(row.category);
    names.delete('Uncategorized');
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [categories, rows]);
  const visibleRows = useMemo(() => ledgerRows(rows,
    { account_id, category, month, from, to, type, tripId, min, max, q }),
    [rows, account_id, category, month, from, to, type, tripId, min, max, q]);
  const legsByGroup = useMemo(() => groupLegs(rows), [rows]);

  const refetchAll = () => {
    txnsQ.refetch();
    accountsQ.refetch();
    tripsQ.refetch();
  };
  const setTrip = async (txnId: number, tripId: number | null) => {
    try {
      await api.transactions.setTrip(txnId, tripId);
      refetchAll();
      toast(tripId ? 'Trip assigned' : 'Trip removed');
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error));
    }
  };

  // ---- Modal state ----------------------------------------------------------
  const [transferOpen, setTransferOpen] = useState(false);
  const [matchOpen, setMatchOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editTxn, setEditTxn] = useState<Transaction | null>(null);

  const loadError = txnsQ.error || accountsQ.error || categoriesQ.error || tripsQ.error;

  const toggleFilters = (
    <button className={cx('btn-outline', (filterCount > 0 || more) && 'bg-brand-dim')} aria-expanded={more}
      aria-controls="ledger-choices extra-filters" onClick={() => setMore(!more)}>
      <IconFilter className="h-4 w-4" />Filters{filterCount > 0 && ' (' + filterCount + ')'}
    </button>
  );

  return (
    <div>
      <PageHeader title="Transactions" className="ledger-head" actions={<>
        <button className="btn-outline ledger-tools-toggle" aria-expanded={toolsOpen} title="Import and transfer tools"
          aria-controls="ledger-tools" onClick={() => setToolsOpen(!toolsOpen)}>Tools</button>
        <QuickAdd accounts={accounts} categories={categories} onAdded={() => {
          if (deleted) clearFilters();
          refetchAll();
        }} />
      </>} />

      <div className="ledger-views">
        <div className="flex gap-4 sm:gap-6" role="group" aria-label="Ledger views">
          <button className="tab-link" aria-pressed={!deleted && !uncategorized}
            onClick={() => filter({ view: '', category: uncategorized ? '' : category })}>All entries</button>
          <button className="tab-link" aria-pressed={!deleted && uncategorized}
            onClick={() => filter({ view: '', category: 'Uncategorized', type: type === 'transfer' ? '' : type })}>Uncategorized</button>
          <button className="tab-link" aria-pressed={deleted} onClick={() => filter({ view: 'deleted' })}>Deleted</button>
        </div>
        <div id="ledger-tools" className={cx('ledger-tools', toolsOpen && 'expanded')}>
          <button className="btn-ghost" onClick={() => setImportOpen(true)} disabled={!accounts.length}>
            <IconImport className="h-4 w-4" />Import CSV
          </button>
          {!deleted && <>
            <button className="btn-ghost" onClick={() => setMatchOpen(true)}>
              <IconSwap className="h-4 w-4" />Match transfers
            </button>
            <button className="btn-ghost" onClick={() => setTransferOpen(true)}>New transfer</button>
          </>}
        </div>
      </div>

      {deleted ? <div className="mt-4"><TrashPanel onRestore={refetchAll} allowPurge={false} /></div> : <>
        <div className="ledger-filters">
          <div className="relative">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-l2 dark:text-ink-2" />
            <input type="search" aria-label="Search transactions" className="input pl-9" placeholder="Search…" autoComplete="off"
              value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <div className="filter-disclosure">{toggleFilters}</div>
          <div id="ledger-choices" className={cx('ledger-choices', more && 'expanded')}>
            <select className="input" aria-label="Account" value={account_id} onChange={e => filter({ account_id: e.target.value })}>
              <option value="">All accounts</option>
              {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            <select className="input" aria-label="Category" value={category} onChange={e => filter({ category: e.target.value })}>
              <option value="">All categories</option>
              <option value="Uncategorized">Uncategorized</option>
              {categoryOptions.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <select className="input" aria-label="Month" value={month} onChange={e => filter({ month: e.target.value, from: '', to: '' })}>
              <option value="">All months</option>
              {month && !months.includes(month) && <option value={month}>{formatMonth(month)}</option>}
              {months.map(m => <option key={m} value={m}>{formatMonth(m)}</option>)}
            </select>
          </div>
          <div className="filter-desktop">{toggleFilters}</div>
        </div>
        <div id="extra-filters" hidden={!more}>
          <div className="ledger-advanced">
            <Field label="Type">
              <select className="input" value={type} onChange={e => filter({ type: e.target.value })}>
                <option value="">All types</option>
                <option value="income">Income</option><option value="expense">Expense</option>
                <option value="transfer">Transfer</option>
              </select>
            </Field>
            <Field label="Trip">
              <select className="input" value={trip} onChange={e => filter({ trip: e.target.value })}>
                <option value="">All trips</option>
                {trips.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Field>
            <Field label="From"><input type="date" className="input" value={from}
              onChange={e => filter({ from: e.target.value, month: '' })} /></Field>
            <Field label="To"><input type="date" className="input" value={to}
              onChange={e => filter({ to: e.target.value, month: '' })} /></Field>
            <Field label="Min size (€)"><input type="number" step="0.01" min="0" inputMode="decimal" className="input"
              placeholder="0,00" value={min} onChange={e => setMin(e.target.value)} /></Field>
            <Field label="Max size (€)"><input type="number" step="0.01" min="0" inputMode="decimal" className="input"
              placeholder="No limit" value={max} onChange={e => setMax(e.target.value)} /></Field>
          </div>
        </div>

        {hasFilters && <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
          <span role="status">{visibleRows.length} {visibleRows.length === 1 ? 'entry' : 'entries'}</span>
          {account_id && <span className="compact-filter">{accountMap.get(Number(account_id))?.name}</span>}
          {category && !uncategorized && <span className="compact-filter">{category}</span>}
          {month && <span className="compact-filter">{formatMonth(month)}</span>}
          {trip && <span>{trips.find(t => t.id === tripId)?.name ?? 'Trip'} · Trip shares</span>}
          {type && <span className="capitalize">{type}</span>}
          {(min || max) && <span>Amounts by size, ignoring sign</span>}
          <button className="text-link ml-auto py-1" onClick={clearFilters}>Clear filters</button>
        </div>}
        {loadError ? <ErrorNote error={loadError} /> : (!txnsQ.data && txnsQ.loading) || !accountsQ.data || !categoriesQ.data || !tripsQ.data ? (
          <Spinner label="Loading transactions…" />
        ) : visibleRows.length === 0 ? (
          <EmptyState title={hasFilters ? 'No matching transactions' : 'No transactions yet'}
            hint={hasFilters ? 'Try removing a filter or changing the search.' : 'Add a transaction or import a CSV file.'} />
        ) : (
          <LedgerTable rows={visibleRows} tripId={tripId} accountMap={accountMap} legsByGroup={legsByGroup}
            trips={trips} categories={categories} onSetTrip={setTrip} onEdit={setEditTxn} onDeleted={refetchAll}
            filterKey={JSON.stringify([params.toString(), min, max, q])} />
        )}
      </>}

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
            if (deleted) clearFilters();
            refetchAll();
          }}
        />
      )}
    </div>
  );
}
