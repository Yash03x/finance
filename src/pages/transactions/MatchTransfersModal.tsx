import { useState } from 'react';
import { api, useApi } from '../../api/client';
import type { TransferMatchCandidate } from '../../api/client';
import type { Account, Transaction } from '../../../shared/types';
import { Modal } from '../../components/Modal';
import { Money, Badge, Spinner, ErrorNote, EmptyState } from '../../components/ui';
import { formatDate, cx } from '../../lib/format';
import { useToast } from '../../lib/toast';

// ---------------------------------------------------------------------------
// Match transfers modal: pair up lone imported transfer legs into groups.
// ---------------------------------------------------------------------------

export function MatchTransfersModal({
  accounts,
  onClose,
  onLinked,
}: {
  accounts: Account[];
  onClose: () => void;
  /** Called after any successful link so the ledger can refetch. */
  onLinked: () => void;
}) {
  const candidatesQ = useApi(() => api.transfers.matchCandidates(), []);
  const candidates = candidatesQ.data ?? [];
  const exact = candidates.filter((c) => c.exact);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const accountName = (id: number) => accounts.find((a) => a.id === id)?.name ?? `#${id}`;

  async function linkOne(c: TransferMatchCandidate) {
    setBusy(true);
    try {
      await api.transfers.link([c.out.id, c.in.id]);
      toast('Transfer legs linked');
      candidatesQ.refetch();
      onLinked();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  // Exact = same amount within ±1 day; the server guarantees each leg appears
  // in at most one candidate pair, so bulk-linking can never double-assign.
  async function linkAllExact() {
    if (!exact.length) return;
    setBusy(true);
    let linked = 0;
    try {
      for (const c of exact) {
        await api.transfers.link([c.out.id, c.in.id]);
        linked += 1;
      }
      toast(`${linked} transfer ${linked === 1 ? 'pair' : 'pairs'} linked`);
    } catch (err) {
      toast(
        `${linked} linked, then failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setBusy(false);
      candidatesQ.refetch();
      if (linked > 0) onLinked();
    }
  }

  const Leg = ({ t }: { t: Transaction }) => (
    <div className="min-w-0">
      <div className="flex items-center gap-2 text-[12.5px]">
        <span className="tabular-nums text-ink-l3 dark:text-ink-3">{formatDate(t.date)}</span>
        <span className="font-medium">{accountName(t.account_id)}</span>
        <Money value={t.amount} className="ml-auto text-[12.5px] font-semibold" />
      </div>
      {t.description && (
        <div className="truncate text-[11px] text-ink-l3 dark:text-ink-3" title={t.description}>
          {t.description}
        </div>
      )}
    </div>
  );

  return (
    <Modal open onClose={onClose} title="Match transfers" wide>
      <p className="mb-3 text-[12.5px] text-ink-l2 dark:text-ink-2">
        Lone transfer legs (usually from CSV imports) that look like the two sides of one move —
        opposite amounts within €0,01 on different accounts, at most 3 days apart. Linking gives
        both legs one transfer group, like app-created transfers.
      </p>

      {candidatesQ.loading ? (
        <Spinner label="Finding candidate pairs…" />
      ) : candidatesQ.error ? (
        <ErrorNote error={candidatesQ.error} />
      ) : candidates.length === 0 ? (
        <EmptyState title="No unmatched transfer pairs" hint="Every transfer leg is either paired already or has no plausible counterpart." />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="microlabel">
              {candidates.length} candidate {candidates.length === 1 ? 'pair' : 'pairs'} · {exact.length} exact
            </span>
            <button className="btn-primary" onClick={linkAllExact} disabled={busy || exact.length === 0}>
              {busy ? 'Linking…' : `Link all exact matches (${exact.length})`}
            </button>
          </div>
          <div className="max-h-[55vh] space-y-2 overflow-y-auto pr-1">
            {candidates.map((c) => (
              <div
                key={`${c.out.id}-${c.in.id}`}
                className={cx(
                  'flex items-center gap-3 rounded-card border p-3',
                  c.exact
                    ? 'border-hairline-light dark:border-hairline'
                    : 'border-dashed border-hairline-light2 dark:border-hairline-2',
                )}
              >
                <div className="grid min-w-0 flex-1 grid-cols-1 gap-1.5 sm:grid-cols-2 sm:gap-4">
                  <Leg t={c.out} />
                  <Leg t={c.in} />
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <Badge tone={c.exact ? 'green' : 'amber'}>
                    {c.daysApart === 0 ? 'same day' : `${c.daysApart}d apart`}
                  </Badge>
                  <button className="btn-outline px-2.5 py-1 text-xs" onClick={() => linkOne(c)} disabled={busy}>
                    Link
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}
