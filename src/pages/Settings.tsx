import { useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { api, useApi, useAction } from '../api/client';
import type { BackupInfo } from '../api/client';
import type { Category, CategoryKind } from '../../shared/types';
import { PageHeader, Panel, Badge, Field, Money, Spinner, ErrorNote, EmptyState } from '../components/ui';
import { Modal } from '../components/Modal';
import { IconPlus } from '../components/icons';
import { todayISO, formatDate } from '../lib/format';

const CSV_TABLES = [
  'accounts',
  'trips',
  'transactions',
  'categories',
  'card_statements',
  'remittances',
  'goals',
  'holdings',
  'balance_checks',
] as const;

export default function Settings() {
  return (
    <div>
      <PageHeader title="Settings" subtitle="App info, backups, and categories." />
      <div className="grid grid-cols-1 gap-4">
        <StoragePanel />
        <BackupPanel />
        <SnapshotsPanel />
        <CategoriesPanel />
        <TrashPanel />
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Section A */

function StoragePanel() {
  const { data, loading, error } = useApi(() => api.health(), []);

  return (
    <Panel title="Storage">
      {loading && <Spinner />}
      {error && <ErrorNote error={error} />}
      {data && (
        <div className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-ink-l2 dark:text-ink-2">SQLite driver</span>
            <Badge tone={data.driver === 'better-sqlite3' ? 'green' : 'amber'}>{data.driver}</Badge>
          </div>
          <div>
            <div className="text-ink-l2 dark:text-ink-2">Database file</div>
            <code className="mt-1 block whitespace-pre-wrap [overflow-wrap:anywhere] rounded-ctl border border-hairline-light bg-surface-l3 px-3 py-2 font-mono text-xs text-ink-l1 dark:border-hairline dark:bg-surface-2 dark:text-ink-1">
              {data.db_path}
            </code>
          </div>
          <p className="text-xs text-ink-l2 dark:text-ink-2">
            Keep the local database and its backups private and out of version control.
          </p>
        </div>
      )}
    </Panel>
  );
}

/* ---------------------------------------------------------------- Section B */

function BackupPanel() {
  const [exporting, setExporting] = useState(false);
  const [exportErr, setExportErr] = useState<string | null>(null);

  // JSON import flow
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ data: unknown; name: string } | null>(null);
  const [importErr, setImportErr] = useState<string | null>(null);
  const [runImport, importState] = useAction((backup: unknown) => api.data.import(backup));

  // Wipe seed flow
  const [wipeOpen, setWipeOpen] = useState(false);
  const [removed, setRemoved] = useState<Record<string, number> | null>(null);
  const [wipeErr, setWipeErr] = useState<string | null>(null);
  const [wiping, setWiping] = useState(false);

  async function handleExport() {
    setExporting(true);
    setExportErr(null);
    try {
      const backup = await api.data.export();
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `finance-backup-${todayISO()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setExportErr(e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(false);
    }
  }

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    setImportErr(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      setPending({ data: parsed, name: file.name });
    } catch {
      setImportErr('Could not parse that file as JSON.');
    } finally {
      // allow re-selecting the same file later
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function confirmImport() {
    if (!pending) return;
    const ok = await runImport(pending.data);
    if (ok) {
      window.location.reload();
    } else {
      setPending(null);
    }
  }

  async function confirmWipe() {
    setWiping(true);
    setWipeErr(null);
    try {
      const res = await api.data.wipeSeed();
      setRemoved(res.removed);
      setWipeOpen(false);
    } catch (e) {
      setWipeErr(e instanceof Error ? e.message : String(e));
    } finally {
      setWiping(false);
    }
  }

  const removedTotal = removed ? Object.values(removed).reduce((a, b) => a + b, 0) : 0;

  return (
    <Panel title="Backup & restore">
      <div className="space-y-6">
        {/* Export all to JSON */}
        <div>
          <h3 className="text-sm font-medium text-ink-l1 dark:text-ink-1">Export everything</h3>
          <p className="mt-0.5 text-xs text-ink-l2 dark:text-ink-2">
            A complete JSON snapshot of every table — the file you back up.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button className="btn-primary" onClick={handleExport} disabled={exporting}>
              {exporting ? 'Exporting…' : 'Export all to JSON'}
            </button>
          </div>
          {exportErr && (
            <div className="mt-2">
              <ErrorNote error={exportErr} />
            </div>
          )}
        </div>

        {/* Per-table CSV */}
        <div>
          <h3 className="text-sm font-medium text-ink-l1 dark:text-ink-1">Download a table as CSV</h3>
          <p className="mt-0.5 text-xs text-ink-l2 dark:text-ink-2">
            For spreadsheets. Import always uses the full JSON backup above.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {CSV_TABLES.map((table) => (
              <a key={table} className="btn-outline" href={api.data.csvUrl(table)} download>
                {table}.csv
              </a>
            ))}
          </div>
        </div>

        {/* Import from JSON */}
        <div>
          <h3 className="text-sm font-medium text-ink-l1 dark:text-ink-1">Import from JSON</h3>
          <p className="mt-0.5 text-xs text-ink-l2 dark:text-ink-2">
            Restore from a backup file. This replaces all current data.
          </p>
          <div className="mt-2">
            <label className="btn-outline cursor-pointer">
              Choose backup file…
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={handleFile}
              />
            </label>
          </div>
          {importErr && (
            <div className="mt-2">
              <ErrorNote error={importErr} />
            </div>
          )}
        </div>

        {/* Delete seed data */}
        <div>
          <h3 className="text-sm font-medium text-ink-l1 dark:text-ink-1">Delete seed / example data</h3>
          <p className="mt-0.5 text-xs text-ink-l2 dark:text-ink-2">
            Removes the sample rows shipped with the app. Your own entries are kept.
          </p>
          <div className="mt-2">
            <button className="btn-danger" onClick={() => setWipeOpen(true)}>
              Delete seed data
            </button>
          </div>
          {wipeErr && (
            <div className="mt-2">
              <ErrorNote error={wipeErr} />
            </div>
          )}
          {removed && (
            <div className="mt-3 rounded-ctl border border-hairline-light bg-surface-l3 p-3 text-sm dark:border-hairline dark:bg-surface-2">
              <div className="font-medium text-ink-l1 dark:text-ink-1">
                Removed {removedTotal} seed {removedTotal === 1 ? 'row' : 'rows'}.
              </div>
              <ul className="mt-1 grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs text-ink-l2 dark:text-ink-2 sm:grid-cols-3">
                {Object.entries(removed).map(([table, count]) => (
                  <li key={table} className="flex justify-between gap-2 tabular-nums">
                    <span>{table}</span>
                    <span className="font-medium text-ink-l1 dark:text-ink-1">{count}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {/* Import confirmation */}
      <Modal open={pending !== null} onClose={() => setPending(null)} title="Replace all data?">
        <div className="space-y-4">
          <div className="rounded-ctl border border-neg/35 bg-neg-dim px-3 py-2 text-sm text-neg-deep dark:text-neg">
            This REPLACES all current data.
          </div>
          {pending && (
            <p className="text-sm text-ink-l2 dark:text-ink-2">
              Importing <span className="break-all font-medium">{pending.name}</span>. The page will reload when the restore
              finishes. This cannot be undone.
            </p>
          )}
          {importState.error && <ErrorNote error={importState.error} />}
          <div className="flex justify-end gap-2">
            <button className="btn-outline" onClick={() => setPending(null)} disabled={importState.loading}>
              Cancel
            </button>
            <button className="btn-danger" onClick={confirmImport} disabled={importState.loading}>
              {importState.loading ? 'Importing…' : 'Replace all data'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Wipe seed confirmation */}
      <Modal open={wipeOpen} onClose={() => setWipeOpen(false)} title="Delete seed data?">
        <div className="space-y-4">
          <p className="text-sm text-ink-l2 dark:text-ink-2">
            This permanently deletes every row flagged as seed / example data. Entries you created yourself are not
            affected. This cannot be undone.
          </p>
          {wipeErr && <ErrorNote error={wipeErr} />}
          <div className="flex justify-end gap-2">
            <button className="btn-outline" onClick={() => setWipeOpen(false)} disabled={wiping}>
              Cancel
            </button>
            <button className="btn-danger" onClick={confirmWipe} disabled={wiping}>
              {wiping ? 'Deleting…' : 'Delete seed data'}
            </button>
          </div>
        </div>
      </Modal>
    </Panel>
  );
}

/* ---------------------------------------------------------------- Snapshots */

function fmtSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function SnapshotsPanel() {
  const { data, loading, error, refetch } = useApi(() => api.data.backups(), []);
  const [label, setLabel] = useState('');
  const [take, takeState] = useAction(async () => {
    await api.data.snapshot(label.trim() || undefined);
    setLabel('');
    refetch();
  });

  // Restore flow (typed confirmation)
  const [target, setTarget] = useState<BackupInfo | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [restoreErr, setRestoreErr] = useState<string | null>(null);

  function openRestore(b: BackupInfo) {
    setTarget(b);
    setConfirmText('');
    setRestoreErr(null);
  }

  async function confirmRestore() {
    if (!target || confirmText !== 'RESTORE') return;
    setRestoring(true);
    setRestoreErr(null);
    try {
      await api.data.restore(target.file);
      window.location.reload();
    } catch (e) {
      setRestoreErr(e instanceof Error ? e.message : String(e));
      setRestoring(false);
    }
  }

  const backups = data?.backups ?? [];

  return (
    <Panel title="Snapshots">
      <div className="space-y-4">
        <p className="text-xs text-ink-l2 dark:text-ink-2">
          Whole-database copies stored next to the DB in <code className="font-mono">data/backups</code>. One is taken
          automatically before every destructive operation; take one manually before big edits. The 20 newest are kept.
        </p>

        <div className="flex flex-wrap items-end gap-2">
          <Field label="Label (optional)" className="w-56">
            <input
              className="input"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. before import"
            />
          </Field>
          <button className="btn-primary" onClick={() => take()} disabled={takeState.loading}>
            {takeState.loading ? 'Snapshotting…' : 'Take snapshot'}
          </button>
        </div>
        {takeState.error && <ErrorNote error={takeState.error} />}

        {loading && !data ? (
          <Spinner />
        ) : error ? (
          <ErrorNote error={error} />
        ) : backups.length === 0 ? (
          <EmptyState title="No snapshots yet" hint="Take one above — it copies the whole database file." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px]">
              <thead>
                <tr>
                  <th className="th">File</th>
                  <th className="th">Taken</th>
                  <th className="th text-right">Size</th>
                  <th className="th text-right" aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {backups.map((b) => (
                  <tr key={b.file} className="border-t border-hairline-light dark:border-hairline">
                    <td className="td max-w-[280px] truncate font-mono text-xs" title={b.file}>
                      {b.file}
                    </td>
                    <td className="td whitespace-nowrap text-xs tabular-nums text-ink-l2 dark:text-ink-2">
                      {new Date(b.mtime).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}
                    </td>
                    <td className="td text-right text-xs tabular-nums">{fmtSize(b.size)}</td>
                    <td className="td text-right">
                      <button className="btn-outline px-2 py-1 text-xs" onClick={() => openRestore(b)}>
                        Restore
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Typed-confirmation restore */}
      <Modal open={target !== null} onClose={() => setTarget(null)} title="Restore snapshot?">
        <div className="space-y-4">
          <div className="rounded-ctl border border-neg/35 bg-neg-dim px-3 py-2 text-sm text-neg-deep dark:text-neg">
            This REPLACES all current data with the snapshot.
          </div>
          {target && (
            <p className="text-sm text-ink-l2 dark:text-ink-2">
              Restoring <span className="break-all font-mono text-xs">{target.file}</span>. A pre-restore snapshot of the current
              data is taken automatically first. The page reloads when done.
            </p>
          )}
          <Field label='Type "RESTORE" to confirm'>
            <input
              className="input"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="RESTORE"
              autoFocus
            />
          </Field>
          {restoreErr && <ErrorNote error={restoreErr} />}
          <div className="flex justify-end gap-2">
            <button className="btn-outline" onClick={() => setTarget(null)} disabled={restoring}>
              Cancel
            </button>
            <button
              className="btn-danger"
              onClick={confirmRestore}
              disabled={restoring || confirmText !== 'RESTORE'}
            >
              {restoring ? 'Restoring…' : 'Restore snapshot'}
            </button>
          </div>
        </div>
      </Modal>
    </Panel>
  );
}

/* ---------------------------------------------------------------- Section C */

function CategoriesPanel() {
  const { data, loading, error, refetch } = useApi(() => api.categories.list(), []);

  return (
    <Panel title="Categories">
      {loading && <Spinner />}
      {error && <ErrorNote error={error} />}
      {data && <CategoriesEditor categories={data} refetch={refetch} />}
    </Panel>
  );
}

function CategoriesEditor({ categories, refetch }: { categories: Category[]; refetch: () => void }) {
  const [create, createState] = useAction((c: Partial<Category>) => api.categories.create(c));
  const [update, updateState] = useAction((id: number, c: Partial<Category>) => api.categories.update(id, c));
  const [remove] = useAction((id: number) => api.categories.remove(id));

  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<CategoryKind>('expense');

  const [pendingDelete, setPendingDelete] = useState<Category | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteErr, setDeleteErr] = useState<string | null>(null);

  const income = categories.filter((c) => c.kind === 'income').sort(byOrder);
  const expense = categories.filter((c) => c.kind === 'expense').sort(byOrder);

  async function addCategory(e: FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    const ok = await create({ name, kind: newKind });
    if (ok) {
      setNewName('');
      refetch();
    }
  }

  async function rename(cat: Category, name: string) {
    const trimmed = name.trim();
    if (!trimmed || trimmed === cat.name) return;
    const ok = await update(cat.id, { name: trimmed });
    if (ok) refetch();
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteErr(null);
    const ok = await remove(pendingDelete.id);
    setDeleting(false);
    if (ok) {
      setPendingDelete(null);
      refetch();
    } else {
      setDeleteErr('Could not delete this category.');
    }
  }

  const busy = createState.loading || updateState.loading;

  return (
    <div className="space-y-6">
      {(createState.error || updateState.error) && (
        <ErrorNote error={createState.error ?? updateState.error ?? ''} />
      )}

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <CategoryGroup
          title="Income"
          tone="green"
          items={income}
          onRename={rename}
          onDelete={setPendingDelete}
          disabled={busy}
        />
        <CategoryGroup
          title="Expense"
          tone="red"
          items={expense}
          onRename={rename}
          onDelete={setPendingDelete}
          disabled={busy}
        />
      </div>

      {/* Add row */}
      <form onSubmit={addCategory} className="flex flex-wrap items-end gap-2 border-t border-hairline-light pt-4 dark:border-hairline">
        <Field label="New category" className="min-w-[10rem] flex-1">
          <input
            className="input"
            placeholder="e.g. Groceries"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
        </Field>
        <Field label="Kind" className="w-32">
          <select className="input" value={newKind} onChange={(e) => setNewKind(e.target.value as CategoryKind)}>
            <option value="expense">Expense</option>
            <option value="income">Income</option>
          </select>
        </Field>
        <button className="btn-primary" type="submit" disabled={createState.loading || !newName.trim()}>
          <IconPlus className="h-4 w-4" />
          {createState.loading ? 'Adding…' : 'Add'}
        </button>
      </form>

      <MergeCategories categories={categories} refetch={refetch} />

      {/* Delete confirmation */}
      <Modal open={pendingDelete !== null} onClose={() => setPendingDelete(null)} title="Delete category?">
        <div className="space-y-4">
          <p className="text-sm text-ink-l2 dark:text-ink-2">
            Delete <span className="break-words font-medium">{pendingDelete?.name}</span>? Existing transactions keep their stored
            category text but it will no longer appear in this list.
          </p>
          {deleteErr && <ErrorNote error={deleteErr} />}
          <div className="flex justify-end gap-2">
            <button className="btn-outline" onClick={() => setPendingDelete(null)} disabled={deleting}>
              Cancel
            </button>
            <button className="btn-danger" onClick={confirmDelete} disabled={deleting}>
              {deleting ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function CategoryGroup({
  title,
  tone,
  items,
  onRename,
  onDelete,
  disabled,
}: {
  title: string;
  tone: 'green' | 'red';
  items: Category[];
  onRename: (cat: Category, name: string) => void;
  onDelete: (cat: Category) => void;
  disabled: boolean;
}) {
  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <Badge tone={tone}>{title}</Badge>
        <span className="text-xs text-ink-l3 dark:text-ink-3">
          {items.length} {items.length === 1 ? 'category' : 'categories'}
        </span>
      </div>
      {items.length === 0 ? (
        <EmptyState title={`No ${title.toLowerCase()} categories`} hint="Add one below." />
      ) : (
        <ul className="divide-y divide-hairline-light dark:divide-hairline">
          {items.map((cat) => (
            <CategoryRow key={cat.id} cat={cat} onRename={onRename} onDelete={onDelete} disabled={disabled} />
          ))}
        </ul>
      )}
    </div>
  );
}

function CategoryRow({
  cat,
  onRename,
  onDelete,
  disabled,
}: {
  cat: Category;
  onRename: (cat: Category, name: string) => void;
  onDelete: (cat: Category) => void;
  disabled: boolean;
}) {
  const [name, setName] = useState(cat.name);

  return (
    <li className="flex items-center gap-2 py-1.5">
      <input
        className="input min-w-0 flex-1"
        value={name}
        disabled={disabled}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => onRename(cat, name)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') setName(cat.name);
        }}
      />
      <button
        className="btn-ghost px-2 py-1 text-neg-deep hover:bg-neg-dim dark:text-neg"
        onClick={() => onDelete(cat)}
        aria-label={`Delete ${cat.name}`}
      >
        Delete
      </button>
    </li>
  );
}

function byOrder(a: Category, b: Category): number {
  if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
  return a.name.localeCompare(b.name);
}

/* ---------------------------------------------------- Merge categories */

function MergeCategories({ categories, refetch }: { categories: Category[]; refetch: () => void }) {
  const [from, setFrom] = useState('');
  const [into, setInto] = useState('');
  const [merge, mergeState] = useAction(async () => {
    await api.categories.merge(Number(from), Number(into));
    setFrom('');
    setInto('');
    refetch();
  });
  const sorted = [...categories].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="flex flex-wrap items-end gap-2 border-t border-hairline-light pt-4 dark:border-hairline">
      <Field label="Merge duplicates" className="w-40">
        <select className="input" value={from} onChange={(e) => setFrom(e.target.value)}>
          <option value="">From…</option>
          {sorted.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </Field>
      <span className="pb-2 text-sm text-ink-l3 dark:text-ink-3">into</span>
      <Field label="&nbsp;" className="w-40">
        <select className="input" value={into} onChange={(e) => setInto(e.target.value)}>
          <option value="">Target…</option>
          {sorted.filter((c) => String(c.id) !== from).map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </Field>
      <button
        className="btn-outline"
        type="button"
        disabled={!from || !into || mergeState.loading}
        onClick={() => merge()}
      >
        {mergeState.loading ? 'Merging…' : 'Merge'}
      </button>
      {mergeState.error && <ErrorNote error={mergeState.error} />}
    </div>
  );
}

/* ---------------------------------------------------------------- Trash */

function TrashPanel() {
  const { data, loading, error, refetch } = useApi(() => api.transactions.trash(), []);
  const [restore, restoreState] = useAction(async (ids: number[]) => {
    await api.transactions.restore(ids);
    refetch();
  });
  const [purge, purgeState] = useAction(async (ids?: number[]) => {
    await api.transactions.purge(ids);
    refetch();
  });
  const rows = data ?? [];
  return (
    <Panel
      className="[overflow-wrap:anywhere]"
      title={`Trash${rows.length ? ` (${rows.length})` : ''}`}
      actions={
        rows.length > 0 ? (
          <button
            className="btn-ghost text-xs text-neg-deep dark:text-neg"
            onClick={() => { if (confirm('Permanently delete all trashed transactions?')) purge(undefined); }}
            disabled={purgeState.loading}
          >
            Empty trash
          </button>
        ) : undefined
      }
    >
      {restoreState.error && <ErrorNote error={`Could not restore the transaction. ${restoreState.error}`} />}
      {purgeState.error && <ErrorNote error={`Could not empty the trash. ${purgeState.error}`} />}
      {loading && !data ? (
        <Spinner />
      ) : error ? (
        <ErrorNote error={error} />
      ) : rows.length === 0 ? (
        <EmptyState title="Trash is empty" hint="Deleted transactions land here and can be restored." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <tbody>
              {rows.map((t) => (
                <tr key={t.id} className="border-b border-hairline-light last:border-0 dark:border-hairline">
                  <td className="td w-[84px] text-xs text-ink-l3 dark:text-ink-3">{formatDate(t.date)}</td>
                  <td className="td truncate">{t.description || t.category || '—'}</td>
                  <td className="td text-right"><Money value={t.amount} /></td>
                  <td className="td w-20 text-right">
                    <button className="btn-ghost px-2 py-1 text-xs" disabled={restoreState.loading} onClick={() => restore([t.id])}>
                      Restore
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
