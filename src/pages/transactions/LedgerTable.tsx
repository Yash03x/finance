import { useMemo, useState } from 'react';
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  flexRender,
  createColumnHelper,
} from '@tanstack/react-table';
import type { SortingState, ColumnDef } from '@tanstack/react-table';
import { api } from '../../api/client';
import type { Account, Category, Transaction } from '../../../shared/types';
import { round2 } from '../../../shared/calc';
import { Money, Badge } from '../../components/ui';
import { eur, inr, formatDate, cx } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { shortGroup, typeBadgeTone } from './shared';

// ---------------------------------------------------------------------------
// Ledger table
// ---------------------------------------------------------------------------

const columnHelper = createColumnHelper<Transaction>();

export function LedgerTable({
  rows,
  accountMap,
  legsByGroup,
  trips,
  categories,
  onSetTrip,
  onEdit,
  onDeleted,
}: {
  rows: Transaction[];
  accountMap: Map<number, Account>;
  legsByGroup: Map<string, Transaction[]>;
  trips: { id: number; name: string }[];
  categories: Category[];
  onSetTrip: (txnId: number, tripId: number | null) => void;
  onEdit: (t: Transaction) => void;
  onDeleted: () => void;
}) {
  const [sorting, setSorting] = useState<SortingState>([{ id: 'date', desc: true }]);
  const [selection, setSelected] = useState<Set<number>>(new Set());
  // A bulk action must never act on rows hidden by a narrower filter.
  const selected = useMemo(() => {
    if (!selection.size) return selection;
    const visible = new Set(rows.filter(r => selection.has(r.id)).map(r => r.id));
    return visible.size === selection.size ? selection : visible;
  }, [selection, rows]);
  if (selected !== selection) setSelected(selected);
  const toast = useToast();

  const toggleSel = (id: number) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const clearSel = () => setSelected(new Set());

  async function del(id: number) {
    try {
      const { ids } = await api.transactions.remove(id);
      onDeleted();
      toast('Transaction deleted', { label: 'Undo', onClick: async () => { await api.transactions.restore(ids); onDeleted(); } });
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  }

  async function bulkDelete() {
    const ids = [...selected];
    try {
      const res = await api.transactions.bulkDelete(ids);
      clearSel();
      onDeleted();
      toast(`${ids.length} deleted`, { label: 'Undo', onClick: async () => { await api.transactions.restore(res.ids); onDeleted(); } });
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  }

  async function bulkSet(set: { category?: string | null; trip_id?: number | null }) {
    try {
      await api.transactions.bulkUpdate([...selected], set);
      clearSel();
      onDeleted();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  }

  // ---- Drag & drop assignment (expenses only) --------------------------------
  // Only spending is drag-assignable: trips and expense-categories describe
  // spending, so transfers (rotations) and income (salary) are intentionally
  // not draggable — they keep their dropdowns.
  const expenseIds = useMemo(
    () => new Set(rows.filter((r) => r.type === 'expense').map((r) => r.id)),
    [rows],
  );
  const [dragIds, setDragIds] = useState<number[] | null>(null);

  async function applyAssign(ids: number[], set: { category?: string; trip_id?: number | null }, label: string) {
    if (!ids.length) return;
    try {
      await api.transactions.bulkUpdate(ids, set);
      clearSel();
      onDeleted();
      toast(`${ids.length} ${ids.length === 1 ? 'transaction' : 'transactions'} → ${label}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  }

  const columns = useMemo<ColumnDef<Transaction, any>[]>(
    () => [
      columnHelper.display({
        id: 'select',
        header: () => (
          <input
            type="checkbox"
            className="h-4 w-4 accent-brass"
            checked={rows.length > 0 && selected.size === rows.length}
            ref={(el) => { if (el) el.indeterminate = selected.size > 0 && selected.size < rows.length; }}
            onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())}
          />
        ),
        cell: (ctx) => {
          const t = ctx.row.original;
          return (
            <div className="flex items-center gap-1.5">
              <input
                type="checkbox"
                className="h-4 w-4 accent-brass"
                checked={selected.has(t.id)}
                onChange={() => toggleSel(t.id)}
              />
              {t.type === 'expense' && (
                <span
                  draggable
                  title="Drag onto a trip or category to assign"
                  onDragStart={(e) => {
                    const ids =
                      selected.has(t.id) && selected.size > 1
                        ? [...selected].filter((x) => expenseIds.has(x))
                        : [t.id];
                    setDragIds(ids);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', ids.join(','));
                  }}
                  onDragEnd={() => setDragIds(null)}
                  className="cursor-grab select-none leading-none text-ink-l3 transition hover:text-brass-deep active:cursor-grabbing dark:text-ink-3 dark:hover:text-brass"
                  aria-label="Drag to assign trip or category"
                >
                  ⠿
                </span>
              )}
            </div>
          );
        },
      }),
      columnHelper.accessor('date', {
        header: 'Date',
        cell: (ctx) => <span className="tabular-nums">{formatDate(ctx.getValue())}</span>,
        sortingFn: 'alphanumeric',
      }),
      columnHelper.accessor('account_id', {
        header: 'Account',
        enableSorting: false,
        cell: (ctx) => accountMap.get(ctx.getValue())?.name ?? `#${ctx.getValue()}`,
      }),
      columnHelper.accessor('type', {
        header: 'Type',
        enableSorting: false,
        cell: (ctx) => {
          const t = ctx.row.original;
          if (t.type === 'transfer' && t.transfer_group_id) {
            const legs = legsByGroup.get(t.transfer_group_id) ?? [];
            const isSource = t.amount < 0;
            // The counterpart leg (opposite direction), if present in the current rows.
            const sibling = legs.find((l) => l.id !== t.id && l.amount > 0 === isSource);
            const other = sibling ? accountMap.get(sibling.account_id)?.name : undefined;
            const thisIsIndia = accountMap.get(t.account_id)?.type === 'external';
            const otherIsIndia = sibling && accountMap.get(sibling.account_id)?.type === 'external';
            // Tidy, human flow label — India remittances read as "India", not "Money Out".
            const flow = thisIsIndia
              ? '↳ India transfer'
              : otherIsIndia
                ? '→ India'
                : other
                  ? `${isSource ? '→' : '←'} ${other}`
                  : isSource
                    ? '→ out'
                    : '← in';
            return (
              <div className="flex flex-col gap-0.5" title={`Transfer group ${shortGroup(t.transfer_group_id)}`}>
                <Badge tone="violet">Transfer</Badge>
                <span className="text-[11px] text-ink-l3 dark:text-ink-3">{flow}</span>
              </div>
            );
          }
          return <Badge tone={typeBadgeTone(t.type)}>{t.type}</Badge>;
        },
      }),
      columnHelper.accessor('category', {
        header: 'Category',
        enableSorting: false,
        cell: (ctx) => ctx.getValue() ?? <span className="text-ink-l3 dark:text-ink-3">—</span>,
      }),
      columnHelper.display({
        id: 'description',
        header: 'Description',
        cell: (ctx) => {
          const t = ctx.row.original;
          return (
            <div className="min-w-[8rem] max-w-[16rem]">
              <div className="truncate">{t.description || <span className="text-ink-l3 dark:text-ink-3">—</span>}</div>
              {t.counterparty && (
                <div className="truncate text-xs text-ink-l3 dark:text-ink-3">{t.counterparty}</div>
              )}
              {t.fx_amount != null && (
                <div className="text-xs text-ink-l3 dark:text-ink-3">
                  {inr(t.fx_amount)} {t.fx_currency && t.fx_currency !== 'INR' ? t.fx_currency : ''} received
                </div>
              )}
              {t.is_cash_advance ? (
                <div className="mt-0.5">
                  <Badge tone="amber">cash advance</Badge>
                </div>
              ) : null}
            </div>
          );
        },
      }),
      columnHelper.accessor('amount', {
        header: 'Amount',
        sortingFn: 'basic',
        cell: (ctx) => (
          <div className="whitespace-nowrap text-right text-[13px] font-semibold">
            <Money value={ctx.getValue()} />
          </div>
        ),
      }),
      columnHelper.display({
        id: 'trip',
        header: 'Trip',
        cell: (ctx) => {
          const t = ctx.row.original;
          if (t.type === 'transfer') return null; // trips group spending, not transfers
          return (
            <select
              className="input max-w-[130px] !px-1.5 !py-1 text-xs"
              value={t.trip_id ?? ''}
              onChange={(e) => onSetTrip(t.id, e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">—</option>
              {trips.map((tr) => (
                <option key={tr.id} value={tr.id}>
                  {tr.name}
                </option>
              ))}
            </select>
          );
        },
      }),
      columnHelper.display({
        id: 'actions',
        header: 'Actions',
        cell: (ctx) => {
          const t = ctx.row.original;
          return (
            <div className="flex items-center justify-end gap-1">
              <button className="btn-ghost px-2 py-1" onClick={() => onEdit(t)}>
                Edit
              </button>
              <button className="btn-ghost px-2 py-1 text-red-600 dark:text-red-400" onClick={() => del(t.id)}>
                Delete
              </button>
            </div>
          );
        },
      }),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [accountMap, legsByGroup, selected, rows, trips, onSetTrip, expenseIds],
  );

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  // Filtered totals over the visible rowset (5a): money in / money out / net.
  const totals = useMemo(() => {
    let moneyIn = 0;
    let moneyOut = 0;
    for (const r of rows) {
      if (r.amount > 0) moneyIn += r.amount;
      else moneyOut += r.amount;
    }
    return { moneyIn: round2(moneyIn), moneyOut: round2(moneyOut), net: round2(moneyIn + moneyOut) };
  }, [rows]);

  return (
    <div>
      <AssignDropBar
        trips={trips}
        categories={categories}
        active={dragIds !== null}
        dragCount={dragIds?.length ?? 0}
        onTrip={(id, label, ids) => { applyAssign(ids, { trip_id: id }, label); setDragIds(null); }}
        onCategory={(name, ids) => { applyAssign(ids, { category: name }, name); setDragIds(null); }}
      />
      {selected.size > 0 && (
        <div className="relative z-[1] mb-3 flex flex-wrap items-center gap-2 rounded-card border border-brass-line bg-brass-dim px-3 py-2">
          <span className="text-sm font-medium text-brass-deep dark:text-brass">{selected.size} selected</span>
          <select
            className="input max-w-[170px] !py-1 text-xs"
            value=""
            onChange={(e) => { if (e.target.value) bulkSet({ category: e.target.value }); }}
          >
            <option value="">Recategorize to…</option>
            {categories.filter((c) => c.kind === 'expense').map((c) => (
              <option key={c.id} value={c.name}>{c.name}</option>
            ))}
          </select>
          <select
            className="input max-w-[150px] !py-1 text-xs"
            value=""
            onChange={(e) => { if (e.target.value !== '') bulkSet({ trip_id: e.target.value === 'none' ? null : Number(e.target.value) }); }}
          >
            <option value="">Assign trip…</option>
            <option value="none">— clear trip</option>
            {trips.map((tr) => (
              <option key={tr.id} value={tr.id}>{tr.name}</option>
            ))}
          </select>
          <button className="btn-danger px-2 py-1 text-xs" onClick={bulkDelete}>Delete selected</button>
          <button className="btn-ghost px-2 py-1 text-xs" onClick={clearSel}>Clear</button>
        </div>
      )}
      <div className="-mx-4 overflow-x-auto sm:mx-0">
      <table className="w-full min-w-[820px] border-collapse">
        <thead className="border-b border-hairline-light2 dark:border-hairline-2">
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id}>
              {hg.headers.map((header) => {
                const sortable = header.column.getCanSort();
                const sorted = header.column.getIsSorted();
                const alignRight = header.column.id === 'amount' || header.column.id === 'actions';
                return (
                  <th
                    key={header.id}
                    className={cx('th', alignRight && 'text-right', sortable && 'cursor-pointer select-none')}
                    onClick={sortable ? header.column.getToggleSortingHandler() : undefined}
                  >
                    <span className={cx('inline-flex items-center gap-1', alignRight && 'justify-end')}>
                      {flexRender(header.column.columnDef.header, header.getContext())}
                      {sortable && (
                        <span className="text-[10px] text-ink-l3 dark:text-ink-3">
                          {sorted === 'asc' ? '▲' : sorted === 'desc' ? '▼' : '↕'}
                        </span>
                      )}
                    </span>
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => {
            const isTransfer = row.original.type === 'transfer';
            const dragging = dragIds?.includes(row.original.id);
            const isSelected = selected.has(row.original.id);
            return (
              <tr
                key={row.id}
                className={cx(
                  'tr-hover',
                  isTransfer && 'tr-transfer',
                  isSelected && 'bg-brass-dim',
                  dragging && 'opacity-40',
                )}
              >
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id} className="td align-top">
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      {/* Totals for the current filtered rowset. */}
      <div className="mt-3 flex flex-wrap items-center justify-end gap-x-5 gap-y-1 border-t border-hairline-light pt-2.5 text-xs text-ink-l2 dark:border-hairline dark:text-ink-2">
        <span className="microlabel mr-auto">Filtered totals · {rows.length} rows</span>
        <span>
          In{' '}
          <span className="font-semibold tabular-nums text-pos-deep dark:text-pos">{eur(totals.moneyIn)}</span>
        </span>
        <span>
          Out{' '}
          <span className="font-semibold tabular-nums text-neg-deep dark:text-neg">{eur(totals.moneyOut)}</span>
        </span>
        <span>
          Net <Money value={totals.net} className="font-semibold" />
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Drag & drop assignment bar
// ---------------------------------------------------------------------------

/** A chip that acts as a drop target for dragged expense rows. */
function DropChip({
  label,
  tone,
  onDropIds,
}: {
  label: string;
  tone: 'trip' | 'cat' | 'clear';
  onDropIds: (ids: number[]) => void;
}) {
  const [over, setOver] = useState(false);
  const base =
    tone === 'trip'
      ? 'chip-trip'
      : tone === 'clear'
        ? 'rounded-full border border-hairline-light2 bg-surface-l2 px-2.5 py-1 text-[11.5px] font-medium text-ink-l2 dark:border-hairline-2 dark:bg-surface-2 dark:text-ink-2'
        : 'chip-cat';
  return (
    <span
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (!over) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const raw = e.dataTransfer.getData('text/plain');
        const ids = raw ? raw.split(',').map(Number).filter((n) => Number.isInteger(n)) : [];
        if (ids.length) onDropIds(ids);
      }}
      className={cx('select-none transition', base, over && 'chip-over')}
    >
      {label}
    </span>
  );
}

/**
 * Always-visible strip of trip + category drop targets. Drag an expense row's
 * grip onto a chip to assign it (or the whole multi-selection). Highlights while
 * a drag is in progress.
 */
function AssignDropBar({
  trips,
  categories,
  active,
  dragCount,
  onTrip,
  onCategory,
}: {
  trips: { id: number; name: string }[];
  categories: Category[];
  active: boolean;
  dragCount: number;
  onTrip: (id: number | null, label: string, ids: number[]) => void;
  onCategory: (name: string, ids: number[]) => void;
}) {
  const [open, setOpen] = useState(true);
  const expenseCats = categories.filter((c) => c.kind === 'expense');
  return (
    <div
      className={cx(
        'relative z-[1] mb-3 rounded-card border p-3 transition',
        active
          ? 'border-brass-line bg-brass-dim shadow-pop'
          : 'border-dashed border-brass-line bg-brass-dim/40',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={cx('microlabel', active && 'text-brass-deep dark:text-brass')}
        >
          {active
            ? `▸ Drop ${dragCount} ${dragCount === 1 ? 'transaction' : 'transactions'} on a trip or category`
            : 'Quick assign — drag a row’s ⠿ grip onto a chip'}
        </span>
        <button type="button" className="btn-ghost px-1.5 py-0.5 text-xs" onClick={() => setOpen((v) => !v)}>
          {open ? 'Hide' : 'Show'}
        </button>
      </div>
      {open && (
        <div className="mt-2 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="microlabel mr-1">Trips</span>
            {trips.map((tr) => (
              <DropChip key={tr.id} tone="trip" label={tr.name} onDropIds={(ids) => onTrip(tr.id, tr.name, ids)} />
            ))}
            <DropChip tone="clear" label="✕ No trip" onDropIds={(ids) => onTrip(null, 'no trip', ids)} />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="microlabel mr-1">Category</span>
            {expenseCats.map((c) => (
              <DropChip key={c.id} tone="cat" label={c.name} onDropIds={(ids) => onCategory(c.name, ids)} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
