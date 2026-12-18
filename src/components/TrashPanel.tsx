import { api, useApi, useAction } from '../api/client';
import { Panel, Spinner, EmptyState, ErrorNote } from './ui';
import { displayDate, moneyIn, moneyColor } from '../lib/format';
import { useToast } from '../lib/toast';

export function TrashPanel({ onRestore, allowPurge = true }: { onRestore?: () => void; allowPurge?: boolean }) {
  const toast = useToast();
  const { data, loading, error, refetch } = useApi(() => api.transactions.trash(), []);
  const [restore, restoreState] = useAction(async (ids: number[]) => {
    await api.transactions.restore(ids);
    toast('Transaction restored');
    onRestore?.();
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
        allowPurge && rows.length > 0 ? (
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
        <div className="record-list overflow-x-auto">
          <table className="w-full" aria-label="Deleted transactions">
            <thead>
              <tr><th className="th">Date</th><th className="th">Entry</th>
                <th className="th text-right">Amount</th><th className="th text-right">Action</th></tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id} className="border-b border-hairline-light last:border-0 dark:border-hairline">
                  <td className="td whitespace-nowrap text-xs text-ink-l3 dark:text-ink-3">{displayDate(t.date)}</td>
                  <td className="td">{t.description || t.category || '—'}
                    <div className="text-xs text-ink-l2 dark:text-ink-2">{t.account_name}</div>
                  </td>
                  <td className="td text-right" data-label="Amount"><span className={moneyColor(t.amount)}>{moneyIn(t.amount, t.account_currency)}</span></td>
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
