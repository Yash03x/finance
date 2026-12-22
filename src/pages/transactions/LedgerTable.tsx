import { useCallback, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  createColumnHelper, flexRender, getCoreRowModel, getPaginationRowModel, getSortedRowModel, useReactTable,
  type RowSelectionState, type SortingState,
} from '@tanstack/react-table';
import { api } from '../../api/client';
import type { Account, Category, Transaction } from '../../../shared/types';
import { tripAmount } from '../../../shared/calc';
import { ledgerTotals } from '../../../shared/ledgerView';
import { Money, Badge } from '../../components/ui';
import { IconChevron, IconEdit, IconTrash } from '../../components/icons';
import { eur, moneyIn, displayDate, cx, moneyColor } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { shortGroup } from './shared';

const col = createColumnHelper<Transaction>();
const label = (t: Transaction) => t.description || t.counterparty || t.category || t.type;
type Choice = { id: number; name: string };
type Assignment = { category?: string | null; trip_id?: number | null };

function TransferFlow({ entry: t, legs, accounts }: {
  entry: Transaction; legs?: Transaction[]; accounts: Map<number, Account>;
}) {
  const out = t.amount < 0;
  const sibling = legs?.find(l => l.id !== t.id && (l.amount > 0) === out);
  const other = sibling && accounts.get(sibling.account_id);
  const direction = accounts.get(t.account_id)?.type === 'external' ? 'India transfer'
    : other?.type === 'external' ? 'To India'
      : other ? (out ? 'To ' : 'From ') + other.name : out ? 'Transfer out' : 'Transfer in';
  return <span className="transfer-flow text-trf-deep dark:text-trf" title={'Transfer group ' + shortGroup(t.transfer_group_id)}>
    {direction}
  </span>;
}

export function LedgerTable({
  rows, tripId, accountMap, legsByGroup, trips, categories, onSetTrip, onEdit, onDeleted, filterKey,
}: {
  rows: Transaction[];
  tripId?: number;
  accountMap: Map<number, Account>;
  legsByGroup: Map<string, Transaction[]>;
  trips: Choice[];
  categories: Category[];
  onSetTrip: (txnId: number, tripId: number | null) => void;
  onEdit: (t: Transaction) => void;
  onDeleted: () => void;
  filterKey: string;
}) {
  const [sorting, setSorting] = useState<SortingState>([{ id: 'date', desc: true }]);
  const [rowSelection, setSelection] = useState<RowSelectionState>({});
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [lastFilter, setLastFilter] = useState(filterKey);
  const [dragIds, setDragIds] = useState<number[] | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const toast = useToast();
  const totals = useMemo(() => ledgerTotals(rows, tripId), [rows, tripId]);
  const pages = Math.ceil(rows.length / pageSize);
  const pageIndex = Math.max(0, Math.min(page, pages - 1));
  if (lastFilter !== filterKey) {
    setLastFilter(filterKey);
    setPage(0);
    setSelection({});
  }

  function goTo(index: number) {
    setSelection({});
    setPage(index);
    top.current?.focus({ preventScroll: true });
    top.current?.scrollIntoView({ block: 'start' });
  }

  const report = useCallback((error: unknown) => {
    toast(error instanceof Error ? error.message : String(error));
  }, [toast]);

  const remove = useCallback(async (ids: number[]) => {
    try {
      const result = await api.transactions.bulkDelete(ids);
      setSelection({});
      onDeleted();
      toast(result.ids.length === 1 ? 'Transaction deleted' : result.ids.length + ' entries deleted', {
        label: 'Undo',
        onClick: async () => {
          try {
            await api.transactions.restore(result.ids);
            onDeleted();
            toast('Restored');
          } catch (error) { report(error); }
        },
      });
    } catch (error) { report(error); }
  }, [toast, onDeleted, report]);

  const assign = useCallback(async (ids: number[], set: Assignment) => {
    if (!ids.length) return;
    try {
      await api.transactions.bulkUpdate(ids, set);
      setSelection({});
      onDeleted();
      toast(ids.length === 1 ? 'Transaction updated' : ids.length + ' entries updated');
    } catch (error) { report(error); }
  }, [toast, onDeleted, report]);

  const columns = useMemo(() => [
    col.display({
      id: 'select',
      header: ({ table }) => <label className="ledger-check"><input type="checkbox" className="h-4 w-4" aria-label="Select this page"
        checked={table.getIsAllPageRowsSelected()}
        ref={el => { if (el) el.indeterminate = table.getIsSomePageRowsSelected(); }}
        onChange={table.getToggleAllPageRowsSelectedHandler()} /></label>,
      cell: ({ row, table }) => {
        const t = row.original;
        return <div className="flex items-center gap-1">
          <label className="ledger-check">
            <input type="checkbox" className="h-4 w-4" aria-label={'Select ' + label(t)}
              checked={row.getIsSelected()} onChange={row.getToggleSelectedHandler()} />
          </label>
          {t.type === 'expense' && <span className="ledger-grip" title="Drag to a trip or category" aria-hidden="true" draggable
            onDragStart={e => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', String(t.id));
              setDragIds(row.getIsSelected() ? table.getRowModel().rows
                .filter(r => r.getIsSelected() && r.original.type === 'expense').map(r => r.original.id) : [t.id]);
            }} onDragEnd={() => setDragIds(null)}>⠿</span>}
        </div>;
      },
    }),
    col.accessor('date', {
      header: 'Date', sortingFn: 'alphanumeric',
      cell: ctx => <time dateTime={ctx.getValue()}>{displayDate(ctx.getValue())}</time>,
    }),
    col.accessor(t => label(t), {
      id: 'description', header: 'Description',
      cell: ({ row: { original: t } }) => <div>
        <div className="font-medium [overflow-wrap:anywhere]">{label(t)}</div>
        <div className="text-xs text-ink-l2 dark:text-ink-2 [overflow-wrap:anywhere]">
          {t.counterparty && t.counterparty !== label(t) && <div>{t.counterparty}</div>}
          {t.amount > 0 && t.type === 'expense' && <div>Refund</div>}
          {t.amount < 0 && t.type === 'income' && <div>Income reversal</div>}
          {t.fx_amount != null && <div>{moneyIn(t.fx_amount, t.fx_currency || 'INR')} {t.type === 'transfer' ? 'received' : 'original'}</div>}
          {!!t.is_cash_advance && <Badge tone="amber">Cash advance</Badge>}
          <span className="sr-only">{t.type}</span>
        </div>
      </div>,
    }),
    col.accessor('account_id', {
      id: 'account', header: 'Account',
      cell: ctx => accountMap.get(ctx.getValue())?.name ?? 'Account ' + ctx.getValue(),
      sortingFn: (a, b) => (accountMap.get(a.original.account_id)?.name ?? '').localeCompare(accountMap.get(b.original.account_id)?.name ?? ''),
    }),
    col.accessor('category', {
      header: 'Category',
      cell: ({ row: { original: t } }) => {
        if (t.type === 'transfer') return <TransferFlow entry={t}
          legs={legsByGroup.get(t.transfer_group_id ?? '')} accounts={accountMap} />;
        const options = categories.filter(c => c.kind === t.type);
        return <select aria-label={'Category for ' + label(t)} title={t.category ?? 'Uncategorized'} className="ledger-choice" value={t.category ?? ''}
          onChange={e => assign([t.id], { category: e.target.value || null })}>
          <option value="">Uncategorized</option>
          {t.category && !options.some(o => o.name === t.category) && <option value={t.category}>{t.category}</option>}
          {options.map(c => <option key={c.id}>{c.name}</option>)}
        </select>;
      },
    }),
    col.display({
      id: 'trip', header: 'Trip',
      cell: ({ row: { original: t } }) => {
        if (t.type === 'transfer') return null;
        if (t.trip_splits?.length) return t.trip_splits.map(part =>
          <Link key={part.trip_id} to={'/trips/' + part.trip_id} className="block text-xs hover:underline">
            {eur(part.amount)} · {trips.find(tr => tr.id === part.trip_id)?.name ?? 'Trip'}
          </Link>);
        return <select aria-label={'Trip for ' + label(t)} title={trips.find(tr => tr.id === t.trip_id)?.name ?? 'No trip'} value={t.trip_id ?? ''}
          onChange={e => onSetTrip(t.id, e.target.value ? Number(e.target.value) : null)}
          className="ledger-choice trip-choice">
          <option value="">No trip</option>
          {trips.map(tr => <option key={tr.id} value={tr.id}>{tr.name}</option>)}
        </select>;
      },
    }),
    col.accessor(t => tripId == null ? t.amount : tripAmount(t, tripId), {
      id: 'amount', header: 'Amount', sortingFn: 'basic',
      cell: ctx => {
        const t = ctx.row.original;
        const amount = ctx.getValue();
        return <div className="text-right">
          <strong className={cx('whitespace-nowrap text-sm font-semibold',
            t.type === 'transfer' ? 'text-trf-deep dark:text-trf' : moneyColor(amount))}>
            {amount > 0 && '+'}{eur(amount)}
          </strong>
          {amount !== t.amount && <div className="text-xs text-ink-l2 dark:text-ink-2">Share of {eur(t.amount)}</div>}
        </div>;
      },
    }),
    col.display({
      id: 'actions', header: () => <span className="sr-only">Actions</span>,
      cell: ({ row: { original: t } }) => <div className="flex justify-end">
        <button className="icon-btn" title="Edit" aria-label={'Edit ' + label(t)} onClick={() => onEdit(t)}><IconEdit /></button>
        <button className="icon-btn hover:text-neg-deep dark:hover:text-neg" title="Delete"
          aria-label={'Delete ' + label(t)} onClick={() => remove([t.id])}><IconTrash /></button>
      </div>,
    }),
  ], [accountMap, legsByGroup, categories, trips, tripId, assign, onSetTrip, onEdit, remove]);
  const table = useReactTable({
    data: rows, columns, getRowId: t => String(t.id),
    state: { sorting, rowSelection, pagination: { pageIndex, pageSize } },
    onRowSelectionChange: setSelection,
    onSortingChange: change => { setSorting(change); setSelection({}); setPage(0); },
    autoResetPageIndex: false,
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(), getPaginationRowModel: getPaginationRowModel(),
  });
  const pageRows = table.getRowModel().rows;
  // Only the visible page can be changed, even after sorting, paging or narrowing a search.
  const selected = pageRows.filter(row => row.getIsSelected()).map(row => row.original);
  const ids = selected.map(t => t.id);
  const kind = selected[0]?.type;
  const singleKind = kind !== 'transfer' && selected.every(t => t.type === kind);
  const pageLabel = (pageIndex * pageSize + 1) + '–' + (pageIndex * pageSize + pageRows.length) + ' of ' + rows.length;
  const primarySort = sorting[0];

  return <div className="ledger card" ref={top} tabIndex={-1} aria-label="Transaction list" role="region">
    {dragIds && <DropTargets trips={trips} categories={categories} count={dragIds.length}
      apply={set => { assign(dragIds, set); setDragIds(null); }} />}
    {selected.length > 0 && <div className="ledger-selection" role="group" aria-label="Selected transactions">
      {singleKind && <select className="input" aria-label="Assign category to selection" value=""
        onChange={e => { if (e.target.value) assign(ids, { category: e.target.value }); }}>
        <option value="">Category…</option>
        {categories.filter(c => c.kind === kind).map(c => <option key={c.id}>{c.name}</option>)}
      </select>}
      {selected.every(t => t.type !== 'transfer' && !t.trip_splits?.length) &&
        <select className="input" aria-label="Assign trip to selection" value=""
          onChange={e => { if (e.target.value) assign(ids, { trip_id: e.target.value === 'none' ? null : Number(e.target.value) }); }}>
          <option value="">Trip…</option><option value="none">Remove trip</option>
          {trips.map(tr => <option key={tr.id} value={tr.id}>{tr.name}</option>)}
        </select>}
      <div className="ledger-batch-actions">
        <span className="mr-auto font-semibold" role="status">{selected.length} selected</span>
        <button className="btn-danger" onClick={() => remove(ids)}>Delete<span className="sr-only"> selected</span></button>
        <button className="btn-ghost" onClick={() => setSelection({})}>Clear</button>
      </div>
    </div>}
    <div className="ledger-compact-tools">
      <label className="flex min-h-11 items-center gap-2 text-[13px]">
        <input type="checkbox" className="h-4 w-4" checked={table.getIsAllPageRowsSelected()}
          ref={el => { if (el) el.indeterminate = table.getIsSomePageRowsSelected(); }}
          onChange={table.getToggleAllPageRowsSelectedHandler()} />Select page
      </label>
      <select className="input" aria-label="Sort entries by" value={primarySort ? primarySort.id + ':' + primarySort.desc : ''}
        onChange={e => {
          const [id, desc] = e.target.value.split(':');
          table.setSorting(id ? [{ id, desc: desc === 'true' }] : []);
        }}>
        <option value="date:true">Newest first</option><option value="date:false">Oldest first</option>
        <option value="amount:true">Amount ↓</option><option value="amount:false">Amount ↑</option>
        <option value="description:false">Description A–Z</option><option value="description:true">Description Z–A</option>
        <option value="category:false">Category A–Z</option><option value="category:true">Category Z–A</option>
        <option value="account:false">Account A–Z</option><option value="account:true">Account Z–A</option>
        <option value="">Original order</option>
      </select>
    </div>
    <table className="ledger-grid">
      <caption className="sr-only">Transactions, {pageLabel}</caption>
      <thead>
        {table.getHeaderGroups().map(group => <tr key={group.id}>
          {group.headers.map(h => {
            const sorted = h.column.getIsSorted();
            const text = flexRender(h.column.columnDef.header, h.getContext());
            return <th key={h.id} scope="col" data-col={h.column.id} className={cx('th', h.column.id === 'amount' && 'text-right')}
              aria-sort={!sorted ? undefined : sorted === 'asc' ? 'ascending' : 'descending'}>
              {(h.column.getCanSort() || h.column.id === 'select') &&
                <span className="ledger-column-name">{h.column.id === 'select' ? 'Selection' : text}</span>}
              {h.column.getCanSort() ?
                <button className="inline-flex items-center gap-1 py-1 uppercase tracking-[0.07em] hover:underline" onClick={h.column.getToggleSortingHandler()}>
                  {text}{sorted && <span aria-hidden="true">{sorted === 'asc' ? '↑' : '↓'}</span>}
                </button> : text}
            </th>;
          })}
        </tr>)}
      </thead>
      <tbody>{pageRows.map(row => <tr key={row.id}
        className={cx('tr-hover', row.getIsSelected() && 'bg-brand-dim', dragIds?.includes(row.original.id) && 'ledger-dragging')}>
        {row.getVisibleCells().map(cell =>
          <td key={cell.id} data-col={cell.column.id} className="td">
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </td>)}
      </tr>)}</tbody>
    </table>
    <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline-light p-4 text-[13px] text-ink-l2 dark:border-hairline dark:text-ink-2">
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <span>{rows.length} {rows.length === 1 ? 'entry' : 'entries'}</span>
        <span>In <Money value={totals.moneyIn} /></span><span>Out <Money value={totals.moneyOut} /></span>
        <span>Net <Money value={totals.net} className="font-semibold" /></span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select className="input w-auto text-xs" aria-label="Entries per page" value={pageSize}
          onChange={e => { setPageSize(Number(e.target.value)); goTo(0); }}>
          {[20, 50, 100].map(size => <option key={size} value={size}>{size} rows</option>)}
        </select>
        <span aria-live="polite">{pageLabel}</span>
        <button className="icon-btn" aria-label="Previous page" disabled={pageIndex === 0} onClick={() => goTo(pageIndex - 1)}>
          <IconChevron className="h-4 w-4 rotate-180" />
        </button>
        <button className="icon-btn" aria-label="Next page" disabled={pageIndex >= pages - 1} onClick={() => goTo(pageIndex + 1)}>
          <IconChevron className="h-4 w-4" />
        </button>
      </div>
    </footer>
  </div>;
}

function DropTargets({ trips, categories, count, apply }: {
  trips: Choice[]; categories: Category[]; count: number; apply: (set: Assignment) => void;
}) {
  const [over, setOver] = useState<string>();
  const chip = (label: string, key: string, assignment: Assignment) => (
    <span key={key} className={cx(assignment.category ? 'chip-cat' : 'chip-trip', over === key && 'chip-over')}
      onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(key); }}
      onDragLeave={() => setOver(undefined)}
      onDrop={e => { e.preventDefault(); apply(assignment); }}>
      {label}
    </span>
  );
  return <div className="ledger-drops panel fixed z-20 max-h-[50dvh] space-y-3 overflow-y-auto shadow-pop">
    <strong>Assign {count} {count === 1 ? 'expense' : 'expenses'}</strong>
    <div className="flex flex-wrap gap-2">
      {chip('No trip', 'none', { trip_id: null })}
      {trips.map(t => chip(t.name, String(t.id), { trip_id: t.id }))}
    </div>
    <div className="flex flex-wrap gap-2">
      {categories.filter(c => c.kind === 'expense').map(c => chip(c.name, 'cat' + c.id, { category: c.name }))}
    </div>
  </div>;
}
