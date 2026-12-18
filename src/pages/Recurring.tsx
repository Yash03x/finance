import { useViews } from '../components/Views';
import { IconChevron } from '../components/icons';
import { useToast } from '../lib/toast';
import { useState } from 'react';
import { api, useApi } from '../api/client';
import type { RecurringGroup, Cadence } from '../api/client';
import { Panel, PageHeader, KpiCard, Money, Badge, Spinner, ErrorNote, EmptyState } from '../components/ui';
import { eur, pct, formatDate, formatMonth, formatShortDay, cx } from '../lib/format';
import { useAccountNames } from '../lib/useAccountNames';

const CADENCE_TONE = {
  weekly: 'amber',
  monthly: 'indigo',
  quarterly: 'violet',
  yearly: 'green',
  irregular: 'slate',
} as const;

/** Charges per year for each cadence — to annualise a price-step delta. */
const PER_YEAR: Record<Cadence, number> = { weekly: 52, monthly: 12, quarterly: 4, yearly: 1, irregular: 12 };

export default function Recurring() {
  const recQ = useApi(() => api.recurring(), []);
  const overviewQ = useApi(() => api.overview(), []);
  const accountsQ = useApi(() => api.accounts.list(), []);
  const [open, setOpen] = useState<string | null>(null);
  const toast = useToast();
  const { view, navigation } = useViews('Recurring views', {
    bills: 'Bills & subscriptions',
    review: 'Review (' + (recQ.data?.candidates.length ?? 0) + ')',
    merchants: 'Frequent merchants',
    hidden: 'Hidden (' + (recQ.data?.hidden.length ?? 0) + ')',
  });
  const [order, setOrder] = useState('amount');

  const accountNames = useAccountNames(accountsQ.data);

  if (recQ.loading && !recQ.data) {
    return (
      <div>
        <PageHeader title="Recurring" />
        <Spinner label="Analysing recurring payments…" />
      </div>
    );
  }
  if (recQ.error) {
    return (
      <div>
        <PageHeader title="Recurring" />
        <ErrorNote error={recQ.error} />
      </div>
    );
  }

  const groups = recQ.data?.groups ?? [];
  const candidates = recQ.data?.candidates ?? [];
  const summary = recQ.data?.summary ?? { monthlyTotal: 0, annualTotal: 0, count: 0 };
  const hidden = recQ.data?.hidden ?? [];
  const regular = groups.filter((g) => g.regular).sort((a, b) => b.currentAmount - a.currentAmount);
  const variable = groups.filter((g) => !g.regular);

  const ordered = order === 'amount' ? regular : [...regular].sort((a, b) =>
    order === 'date' ? (a.nextExpectedDate || 'z').localeCompare(b.nextExpectedDate || 'z')
      : order === 'merchant' ? a.label.localeCompare(b.label) : b.monthlyCost - a.monthlyCost);

  // Price hikes (and cuts) across the regular subscriptions, annualised.
  const priceRows = regular
    .flatMap((g) =>
      g.priceSteps.map((s) => ({
        id: `${g.key}-${s.sinceDate}`,
        label: g.label,
        from: s.from,
        to: s.to,
        sinceDate: s.sinceDate,
        perYear: (s.to - s.from) * PER_YEAR[g.cadence],
      })),
    )
    .sort((a, b) => b.perYear - a.perYear);
  const priceTotalPerYear = priceRows.reduce((s, r) => s + r.perYear, 0);

  // "not recurring" un-forces a manually-added item, or hides an auto-detected one.
  const dismiss = async (g: RecurringGroup) => {
    try {
      if (g.forced) await api.recurringUnforce(g.key);
      else await api.recurringIgnore(g.key, g.label);
      recQ.refetch();
      toast(g.forced ? 'Removed from recurring payments' : 'Hidden from recurring payments');
    } catch (e) { toast(e instanceof Error ? e.message : String(e)); }
  };
  const markRecurring = async (g: RecurringGroup) => {
    try {
      await api.recurringForce(g.key, g.label);
      recQ.refetch();
      toast('Added to recurring payments');
    } catch (e) { toast(e instanceof Error ? e.message : String(e)); }
  };
  const restore = async (key: string) => {
    try {
      await api.recurringUnignore(key);
      recQ.refetch();
      toast('Restored to recurring payments');
    } catch (e) { toast(e instanceof Error ? e.message : String(e)); }
  };
  const avgSpend = overviewQ.data?.allTime.avgMonthlySpending ?? 0;
  const shareOfSpend = avgSpend > 0 ? summary.monthlyTotal / avgSpend : null;

  return (
    <div>
      <PageHeader
        title="Recurring payments"
        subtitle="Estimated from your euro transactions. Open a merchant to see its past charges."
      />

      <div className="mb-4 kpi-band">
        <KpiCard hero label="Monthly cost" value={eur(summary.monthlyTotal)} tone="neg" sub={`${summary.count} subscriptions & bills`} />
        <KpiCard label="Annual cost" value={eur(summary.annualTotal)} tone="neg" />
        <KpiCard label="Largest charge" value={regular[0] ? eur(regular[0].currentAmount) : '–'} sub={regular[0]?.label} />
        <KpiCard
          label="Share of spending"
          value={shareOfSpend == null ? '–' : pct(shareOfSpend)}
          sub="Based on average monthly spending"
        />
      </div>

      {navigation}
      {view === 'review' && (candidates.length === 0 ? <EmptyState title="No new recurring charges to review" /> : (
        <div className="mb-4">
          <Panel title={`Possible subscriptions (${candidates.length})`}>
            <p className="mb-2 text-xs text-ink-l3 dark:text-ink-3">
              These charges have similar amounts and dates. Confirm the ones you expect to pay again.
            </p>
            <div className="record-list overflow-x-auto">
              <table className="w-full min-w-[560px]">
                <tbody>
                  {candidates.map((g) => (
                    <tr key={g.key} className="border-b border-hairline-light last:border-0 dark:border-hairline">
                      <td className="td">
                        <span className="font-medium text-ink-l1 dark:text-ink-1">{g.label}</span>
                        <div className="text-xs text-ink-l3 dark:text-ink-3">{g.category || 'Uncategorized'}</div>
                      </td>
                      <td className="td text-right tabular-nums">
                        {eur(g.medianAmount)} <span className="text-xs text-ink-l3 dark:text-ink-3">~/mo</span>
                      </td>
                      <td className="td text-right text-xs tabular-nums text-ink-l2 dark:text-ink-2">{g.count}×</td>
                      <td className="td text-xs text-ink-l3 dark:text-ink-3">last {formatDate(g.lastDate)}</td>
                      <td className="td text-right whitespace-nowrap">
                        <button
                          className="btn-ghost px-2 text-xs"
                          title="Yes, this is a subscription — track it as recurring"
                          onClick={() => markRecurring(g)}
                        >
                          confirm
                        </button>
                        <button
                          className="btn-ghost px-2 text-xs"
                          title="Not a subscription — hide it"
                          onClick={() => dismiss(g)}
                        >
                          dismiss
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      ))}

      {view === 'bills' && <>
      <Panel title="Regular payments" actions={<select className="input w-auto" aria-label="Sort bills" value={order} onChange={e => setOrder(e.target.value)}>
        <option value="amount">Largest charge</option><option value="monthly">Monthly cost</option>
        <option value="date">Next expected</option><option value="merchant">Merchant A–Z</option>
      </select>}>
        {regular.length === 0 ? (
          <EmptyState title="No recurring payments detected" />
        ) : (
          <div className="record-list overflow-x-auto">
            <table className="w-full min-w-[640px]">
              <thead>
                <tr>
                  <th className="th">Merchant</th>
                  <th className="th">Cadence</th>
                  <th className="th text-right">Amount</th>
                  <th className="th text-right">Per month</th>
                  <th className="th text-right">Per year</th>
                  <th className="th text-right">Charges</th>
                  <th className="th">Last</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {ordered.map((g) => (
                  <RecurringRow
                    key={g.key}
                    g={g}
                    open={open === g.key}
                    onToggle={() => setOpen(open === g.key ? null : g.key)}
                    onDismiss={() => dismiss(g)}
                    accountNames={accountNames}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {priceRows.length > 0 && (
        <div className="mt-4">
          <Panel
            title="Price changes"
            actions={
              <span
                className={cx(
                  'text-xs font-semibold tabular-nums',
                  priceTotalPerYear > 0 ? 'text-neg-deep dark:text-neg' : 'text-pos-deep dark:text-pos',
                )}
              >
                {priceTotalPerYear > 0 ? '+' : ''}
                {eur(priceTotalPerYear)}/yr
              </span>
            }
          >
            <div className="space-y-1.5">
              {priceRows.map((r) => (
                <div key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
                  <span className="font-medium text-ink-l1 dark:text-ink-1">{r.label}</span>
                  <span className="tabular-nums text-ink-l2 dark:text-ink-2">
                    {eur(r.from)} → {eur(r.to)}{' '}
                    <span className="text-xs text-ink-l3 dark:text-ink-3">
                      since {formatMonth(r.sinceDate.slice(0, 7))}
                    </span>{' '}
                    <span
                      className={cx(
                        'text-xs tabular-nums',
                        r.perYear > 0 ? 'text-neg-deep dark:text-neg' : 'text-pos-deep dark:text-pos',
                      )}
                    >
                      ({r.perYear > 0 ? '+' : ''}
                      {eur(r.perYear)}/yr)
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      )}

      </>}
      {view === 'merchants' && (
        <Panel title="Frequent merchants">
          <p className="mb-3 text-[13px] text-ink-l2 dark:text-ink-2">These amounts vary. Mark a merchant as recurring to include it in your regular payments.</p>
          {!variable.length ? <EmptyState title="No frequent merchants" /> : (
            <div className="record-list overflow-x-auto">
              <table className="w-full min-w-[560px]">
                <tbody>
                  {variable.map((g) => (
                    <tr key={g.key} className="border-b border-hairline-light last:border-0 dark:border-hairline">
                      <td className="td font-medium">{g.label}</td>
                      <td className="td text-xs text-ink-l3 dark:text-ink-3">{g.count}× · {g.months} mo</td>
                      <td className="td text-right">
                        <Money value={-g.monthlyCost} /> <span className="text-xs text-ink-l3 dark:text-ink-3">/mo</span>
                      </td>
                      <td className="td text-right text-sm tabular-nums text-ink-l2 dark:text-ink-2">{eur(g.total)} total</td>
                      <td className="td text-right">
                        <button
                          className="btn-ghost px-2 text-xs"
                          title="This IS a recurring bill — add it to the list"
                          onClick={() => markRecurring(g)}
                        >
                          mark recurring
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}

      {view === 'hidden' && (hidden.length === 0 ? <EmptyState title="No hidden payments" /> : (
        <div className="mt-4">
          <Panel title={`Hidden payments (${hidden.length})`}>
            <div className="flex flex-wrap gap-2">
              {hidden.map((h) => (
                <span key={h.key} className="inline-flex items-center gap-2 rounded-full border border-hairline-light2 bg-surface-l2 px-2.5 py-1 text-[11.5px] dark:border-hairline-2 dark:bg-surface-2">
                  <span className="text-ink-l1 dark:text-ink-1">{h.label}</span>
                  <button
                    className="text-brass-deep hover:brightness-110 dark:text-brass"
                    title="Restore to the recurring list"
                    onClick={() => restore(h.key)}
                  >
                    restore
                  </button>
                </span>
              ))}
            </div>
          </Panel>
        </div>
      ))}
    </div>
  );
}

function RecurringRow({
  g,
  open,
  onToggle,
  onDismiss,
  accountNames,
}: {
  g: RecurringGroup;
  open: boolean;
  onToggle: () => void;
  onDismiss: () => void;
  accountNames: ReadonlyMap<number, string>;
}) {
  return (
    <>
      <tr
        className={cx('cursor-pointer border-b border-hairline-light hover:bg-surface-l3 dark:border-hairline dark:hover:bg-surface-2', open && 'bg-surface-l3 dark:bg-surface-2')}
        onClick={onToggle}
      >
        <td className="td">
          <div className="flex items-center gap-1.5">
            <button className="inline-flex items-center gap-2 text-left font-semibold hover:underline" aria-expanded={open}>
              <IconChevron className={cx('h-4 w-4 shrink-0', open && 'rotate-90')} />{g.label}
            </button>
            {g.forced && (
              <span className="rounded-badge bg-brass-dim px-1 py-0.5 font-mono text-[11px] uppercase tracking-[0.1em] text-brass-deep dark:text-brass" title="You marked this recurring manually">
                manual
              </span>
            )}
          </div>
          <div className="text-xs text-ink-l3 dark:text-ink-3">
            {g.category || 'Uncategorized'} · {[...g.accountIds].length} account{g.accountIds.length === 1 ? '' : 's'}
          </div>
        </td>
        <td data-label="Cadence" className="td">
          <Badge tone={CADENCE_TONE[g.cadence]}>{g.cadence}</Badge>
        </td>
        <td data-label="Charge" className="td text-right tabular-nums">
          {eur(g.currentAmount)}
          {g.amountChanged && (
            <div className="text-xs text-warn-deep dark:text-warn" title="amount changed over time">
              {eur(g.minAmount)}–{eur(g.maxAmount)}
            </div>
          )}
        </td>
        <td data-label="Monthly cost" className="td text-right font-semibold tabular-nums text-neg-deep dark:text-neg">{eur(g.monthlyCost)}</td>
        <td data-label="Annual cost" className="td text-right tabular-nums text-ink-l2 dark:text-ink-2">{eur(g.annualCost)}</td>
        <td data-label="Charges" className="td text-right tabular-nums text-ink-l2 dark:text-ink-2">{g.count}</td>
        <td data-label="Last charged" className="td text-xs text-ink-l3 dark:text-ink-3">
          <div className="whitespace-nowrap">{formatDate(g.lastDate)}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1">
            {g.nextExpectedDate && !g.lapsed && (
              <span className="text-xs" title="next charge expected around this date">
                next ~{formatShortDay(g.nextExpectedDate)}
              </span>
            )}
            {g.lapsed ? (
              <Badge tone="red">lapsed?</Badge>
            ) : g.overdue ? (
              <Badge tone="amber">overdue</Badge>
            ) : null}
          </div>
        </td>
        <td className="td text-right">
          <button
            className="btn-ghost px-2 text-xs"
            title={g.forced ? 'Remove from the recurring list' : 'This isn’t a recurring payment — hide it'}
            onClick={(e) => { e.stopPropagation(); onDismiss(); }}
          >
            {g.forced ? 'unmark' : 'not recurring'}
          </button>
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={8} className="bg-surface-l3/60 px-3 pb-3 dark:bg-surface-2/40">
            <table className="w-full">
              <tbody>
                {g.transactions
                  .slice()
                  .reverse()
                  .map((t) => (
                    <tr key={t.id} className="border-b border-hairline-light last:border-0 dark:border-hairline">
                      <td className="td w-[84px] text-xs text-ink-l3 dark:text-ink-3">{formatDate(t.date)}</td>
                      <td className="td truncate text-xs text-ink-l2 dark:text-ink-2">{t.description || '—'}</td>
                      <td className="td hidden text-xs text-ink-l3 dark:text-ink-3 sm:table-cell">
                        {accountNames.get(t.account_id) ?? ''}
                      </td>
                      <td className="td text-right">
                        <Money value={t.amount} />
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </td>
        </tr>
      )}
    </>
  );
}
