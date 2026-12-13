import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { api, useApi, useAction } from '../api/client';
import type { StatementWithLedger } from '../api/client';
import type { AccountWithBalance, StatementDerived } from '../../shared/types';
import { Panel, PageHeader, KpiCard, Money, Badge, Field, Spinner, ErrorNote, EmptyState } from '../components/ui';
import { Modal } from '../components/Modal';
import { IconPlus } from '../components/icons';
import { eur, formatDate, formatMonth, thisMonth, cx } from '../lib/format';
import { useAccountNames } from '../lib/useAccountNames';
import { useToast } from '../lib/toast';

// ---- helpers ---------------------------------------------------------------

type StatementForm = {
  card_account_id: string;
  statement_month: string;
  statement_balance: string;
  due_date: string;
  amount_paid: string;
  interest_charged: string;
  fees: string;
  notes: string;
};

const EMPTY_FORM: StatementForm = {
  card_account_id: '',
  statement_month: thisMonth(),
  statement_balance: '',
  due_date: '',
  amount_paid: '',
  interest_charged: '',
  fees: '',
  notes: '',
};

/** Parse a numeric input; blank / invalid => 0. */
function num(v: string): number {
  const parsed = Number(v);
  return Number.isFinite(parsed) ? parsed : 0;
}

// ---- page ------------------------------------------------------------------

export default function Cards() {
  const statementsQ = useApi(() => api.statements.list(), []);
  const accountsQ = useApi(() => api.accounts.list(), []);
  const summaryQ = useApi(() => api.summary(), []);
  const cyclesQ = useApi(() => api.cardCycles(), []);
  const pendingQ = useApi(() => api.cardAuthorizations(), []);
  const caSuggestionsQ = useApi(() => api.cashAdvances.suggestions(), []);
  const toast = useToast();

  const statements = statementsQ.data ?? [];
  const accounts = accountsQ.data ?? [];
  const cycles = cyclesQ.data ?? [];
  const pending = pendingQ.data ?? [];
  const caSuggestions = caSuggestionsQ.data ?? [];
  const [flagging, setFlagging] = useState(false);

  const [runRemove] = useAction((id: number) => api.statements.remove(id));

  // Flag every suggested top-up transfer as a cash advance in one go.
  async function flagAllCashAdvances() {
    if (!caSuggestions.length) return;
    setFlagging(true);
    try {
      await api.transactions.bulkUpdate(caSuggestions.map((t) => t.id), { is_cash_advance: true });
      toast(`${caSuggestions.length} transfers flagged as cash advances`);
      caSuggestionsQ.refetch();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setFlagging(false);
    }
  }

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StatementDerived | null>(null);
  const [form, setForm] = useState<StatementForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const cardAccounts = useMemo(() => accounts.filter((a) => a.type === 'credit_card'), [accounts]);

  const accountNames = useAccountNames(accountsQ.data);
  const accountName = (id: number) => accountNames.get(id) ?? `Account #${id}`;

  // Statements sorted newest-first for the table.
  const sortedStatements = useMemo(
    () =>
      [...statements].sort((a, b) => {
        if (a.statement_month !== b.statement_month) return a.statement_month < b.statement_month ? 1 : -1;
        return b.id - a.id;
      }),
    [statements],
  );

  const totals = useMemo(() => {
    let interest = 0;
    let fees = 0;
    const interestByCard = new Map<number, number>();
    for (const s of statements) {
      const charged = s.interest_charged ?? 0;
      interest += charged;
      fees += s.fees ?? 0;
      const previous = interestByCard.get(s.card_account_id) ?? 0;
      interestByCard.set(s.card_account_id, previous + charged);
    }
    return { interest, fees, sum: interest + fees, interestByCard };
  }, [statements]);

  // Latest statement balance per card, for the ledger-vs-statement cross-check.
  const latestByCard = useMemo(() => {
    const latest = new Map<number, StatementWithLedger>();
    for (const statement of statements) {
      const current = latest.get(statement.card_account_id);
      // YYYY-MM sorts chronologically. Keep the first statement when months tie.
      if (!current || statement.statement_month > current.statement_month) {
        latest.set(statement.card_account_id, statement);
      }
    }
    return latest;
  }, [statements]);

  function openCreate() {
    setEditing(null);
    setForm({ ...EMPTY_FORM, card_account_id: cardAccounts[0] ? String(cardAccounts[0].id) : '' });
    setSaveError(null);
    setModalOpen(true);
  }

  function openEdit(s: StatementDerived) {
    setEditing(s);
    setForm({
      card_account_id: String(s.card_account_id),
      statement_month: s.statement_month,
      statement_balance: String(s.statement_balance),
      due_date: s.due_date ?? '',
      amount_paid: String(s.amount_paid),
      interest_charged: String(s.interest_charged),
      fees: String(s.fees),
      notes: s.notes ?? '',
    });
    setSaveError(null);
    setModalOpen(true);
  }

  function refreshAll() {
    statementsQ.refetch();
    accountsQ.refetch();
    summaryQ.refetch();
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form.card_account_id) {
      setSaveError('Please select a credit-card account.');
      return;
    }
    if (!form.statement_month) {
      setSaveError('Please choose a statement month.');
      return;
    }
    const payload: Partial<StatementDerived> = {
      card_account_id: Number(form.card_account_id),
      statement_month: form.statement_month,
      statement_balance: num(form.statement_balance),
      due_date: form.due_date ? form.due_date : null,
      amount_paid: num(form.amount_paid),
      interest_charged: num(form.interest_charged),
      fees: num(form.fees),
      notes: form.notes.trim() ? form.notes.trim() : null,
    };

    setSaving(true);
    setSaveError(null);
    try {
      if (editing) await api.statements.update(editing.id, payload);
      else await api.statements.create(payload);
      setModalOpen(false);
      setEditing(null);
      refreshAll();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function onDelete(s: StatementDerived) {
    const label = `${formatMonth(s.statement_month)} statement for ${accountName(s.card_account_id)}`;
    if (!window.confirm(`Delete the ${label}?`)) return;
    const ok = await runRemove(s.id);
    if (ok) refreshAll();
  }

  const loading = statementsQ.loading || accountsQ.loading || summaryQ.loading;
  const loadError = statementsQ.error || accountsQ.error || summaryQ.error || cyclesQ.error || pendingQ.error;

  return (
    <div>
      <PageHeader
        title="Cards & Cycles"
        subtitle="Track statement cycles, reconcile what you owe, and log the real cost of card interest & fees."
        actions={
          <button
            className="btn-primary"
            onClick={openCreate}
            disabled={cardAccounts.length === 0}
            title={cardAccounts.length === 0 ? 'Add a credit-card account first' : undefined}
          >
            <IconPlus className="h-4 w-4" />
            Add statement
          </button>
        }
      />

      {/* Persistent info callout (amber). */}
      <div className="mb-5 flex items-start gap-3 rounded-ctl border border-warn/35 bg-warn-dim px-4 py-3 text-sm text-warn-deep dark:text-warn">
        <span className="mt-0.5 shrink-0">
          <Badge tone="amber">Heads up</Badge>
        </span>
        <p className="leading-relaxed">
          Check each statement for cash advances. Record interest and fees separately so they appear in the totals below.
        </p>
      </div>

      {/* Un-flagged cash-advance suggestions (amber, actionable). */}
      {caSuggestions.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-ctl border border-warn/35 bg-warn-dim px-4 py-3 text-sm text-warn-deep dark:text-warn">
          <span className="shrink-0">
            <Badge tone="amber">Cash advances</Badge>
          </span>
          <p className="leading-relaxed">
            {caSuggestions.length} {caSuggestions.length === 1 ? 'transfer looks' : 'transfers look'} like cash
            advances but {caSuggestions.length === 1 ? "isn't" : "aren't"} flagged yet.
          </p>
          <button className="btn-primary ml-auto shrink-0" onClick={flagAllCashAdvances} disabled={flagging}>
            {flagging ? 'Flagging…' : 'Flag all'}
          </button>
        </div>
      )}

      {loadError && (
        <div className="mb-5">
          <ErrorNote error={loadError} />
        </div>
      )}

      {/* KPI + cross-check */}
      <div className="mb-5 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4">
          <KpiCard
            label="Total interest + fees (all-time)"
            value={eur(summaryQ.data?.all_time_interest_and_fees ?? 0)}
            sub="All recorded card statements."
            tone={(summaryQ.data?.all_time_interest_and_fees ?? 0) > 0 ? 'neg' : 'neutral'}
          />
          <KpiCard
            label="Statement interest"
            value={eur(totals.interest)}
            sub={Array.from(totals.interestByCard, ([id, amount]) => (
              <div key={id} className="flex items-baseline justify-between gap-2">
                <span className="truncate">{accountName(id)}</span>
                <span className="shrink-0 tabular-nums">{eur(amount)}</span>
              </div>
            ))}
            tone={totals.interest > 0 ? 'warn' : 'neutral'}
          />
        </div>

        <div className="lg:col-span-2">
          <Panel title="Owed per card: ledger vs statement">
            {loading && !accountsQ.data ? (
              <Spinner />
            ) : cardAccounts.length === 0 ? (
              <EmptyState title="No credit-card accounts" hint="Add a credit-card account to reconcile balances here." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className="th">Card</th>
                      <th className="th text-right">Posted (ledger)</th>
                      <th className="th text-right">Pending</th>
                      <th className="th text-right">Including pending</th>
                      <th className="th text-right">Latest statement balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cardAccounts.map((acc: AccountWithBalance) => {
                      const latest = latestByCard.get(acc.id);
                      return (
                        <tr key={acc.id} className="border-t border-hairline-light dark:border-hairline">
                          <td className="td font-medium">{acc.name}</td>
                          <td className="td text-right tabular-nums">
                            <Money value={acc.balance} accounting />
                          </td>
                          <td className="td text-right tabular-nums">
                            <Money value={acc.pending_balance ?? 0} accounting />
                          </td>
                          <td className="td text-right tabular-nums font-semibold">
                            <Money value={acc.balance_including_pending ?? acc.balance} accounting />
                          </td>
                          <td className="td text-right tabular-nums">
                            {latest ? (
                              <span>
                                {/* Shown as owed (negative) so it lines up with the ledger column's sign. */}
                                <Money value={-latest.statement_balance} accounting />
                                <span className="ml-1 text-xs text-ink-l3 dark:text-ink-3">
                                  {formatMonth(latest.statement_month)}
                                </span>
                              </span>
                            ) : (
                              <span className="text-ink-l3 dark:text-ink-3">–</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
      </div>

      {/* Current statement cycle per card */}
      {cycles.length > 0 && (
        <Panel title="Current cycle" className="mb-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {cycles.map((c) => (
              <div key={c.account_id} className="rounded-card border border-hairline-light p-3.5 dark:border-hairline">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{c.name}</span>
                  <Badge tone={c.daysUntilClose <= 5 ? 'amber' : 'slate'}>
                    {c.daysUntilClose === 0
                      ? 'closes today'
                      : `${c.daysUntilClose} ${c.daysUntilClose === 1 ? 'day' : 'days'} to close`}
                  </Badge>
                </div>
                <div className="mt-1 text-[11px] text-ink-l3 dark:text-ink-3">
                  {formatDate(c.cycleStart)} → {formatDate(c.cycleEnd)} · closes on the {c.cycle_day}.
                </div>
                <dl className="mt-3 space-y-1.5 text-[12.5px]">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-ink-l2 dark:text-ink-2">Spend this cycle</dt>
                    <dd className="font-semibold tabular-nums text-neg-deep dark:text-neg">{eur(c.spendThisCycle)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-ink-l2 dark:text-ink-2">Payments in</dt>
                    <dd className={cx('font-semibold tabular-nums', c.paymentsThisCycle > 0 ? 'text-pos-deep dark:text-pos' : 'text-ink-l2 dark:text-ink-2')}>
                      {eur(c.paymentsThisCycle)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-ink-l2 dark:text-ink-2">Posted balance owed</dt>
                    <dd className="font-semibold tabular-nums">
                      <Money value={-c.projectedStatement} accounting />
                    </dd>
                  </div>
                  {c.pending !== 0 && (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-ink-l2 dark:text-ink-2">Pending · {formatDate(c.pendingAsOf)}</dt>
                        <dd className="tabular-nums">{eur(c.pending)}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t border-hairline-light pt-2 dark:border-hairline">
                        <dt className="font-medium">Total including pending</dt>
                        <dd className="font-semibold tabular-nums">{eur(c.totalIncludingPending)}</dd>
                      </div>
                    </>
                  )}
                </dl>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {pending.length > 0 && (
        <Panel title={`Pending card charges (${pending.length})`} className="mb-5">
          <p className="mb-3 text-sm text-ink-l2 dark:text-ink-2">
            These authorizations reduce available credit. They are excluded from posted balances and spending until they settle.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead><tr>
                <th className="th">Date</th><th className="th">Card</th>
                <th className="th">Payment</th><th className="th text-right">Amount</th>
                <th className="th">Observed</th>
              </tr></thead>
              <tbody>{pending.map((p) => (
                <tr key={p.id} className="border-t border-hairline-light dark:border-hairline">
                  <td className="td whitespace-nowrap">{formatDate(p.date)}</td>
                  <td className="td">{accountName(p.account_id)}</td>
                  <td className="td">{p.description} <Badge tone="amber">Pending</Badge></td>
                  <td className="td text-right tabular-nums"><Money value={p.amount} accounting /></td>
                  <td className="td whitespace-nowrap">{formatDate(p.observed_on)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </Panel>
      )}

      {/* Statements table */}
      <Panel title="Statements">
        {statements.length > 0 && (
          <p className="mb-2 font-medium">
            {statements.filter((s) => s.source_verified && Math.abs(s.ledger_delta) < 0.005).length} of {statements.length} statements reconciled
            {' · '}{statements.reduce((sum, s) => sum + (s.source_matched_rows ?? 0), 0)} source entries matched
          </p>
        )}
        <p className="mb-3 text-sm text-ink-l2 dark:text-ink-2">
          Reconciled statements match every printed entry and the closing balance.
          Checks use posting dates where supplied, otherwise the statement containing the entry.
        </p>
        {loading && !statementsQ.data ? (
          <Spinner />
        ) : sortedStatements.length === 0 ? (
          <EmptyState
            title="No statements logged yet"
            hint={
              cardAccounts.length === 0
                ? 'Add a credit-card account first, then log its statement cycles.'
                : 'Add a statement to start tracking due dates, interest and fees.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="th">Card</th>
                  <th className="th">Month</th>
                  <th className="th text-right">Statement balance</th>
                  <th className="th text-right">Ledger @ close</th>
                  <th className="th text-center">Reconciliation</th>
                  <th className="th">Due date</th>
                  <th className="th text-right">Amount paid</th>
                  <th className="th text-right">Interest</th>
                  <th className="th text-right">Fees</th>
                  <th className="th text-center">Paid in full</th>
                  <th className="th">Notes</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {sortedStatements.map((s) => (
                  <tr key={s.id} className="border-t border-hairline-light dark:border-hairline">
                    <td className="td font-medium">{accountName(s.card_account_id)}</td>
                    <td className="td whitespace-nowrap">{formatMonth(s.statement_month)}</td>
                    <td className="td text-right tabular-nums">{eur(s.statement_balance)}</td>
                    <td className="td text-right tabular-nums" title={`Replayed ledger balance on ${formatDate(s.statement_date)}`}>
                      <Money value={s.ledger_balance_asof} accounting />
                    </td>
                    <td className="td text-center">
                      {Math.abs(s.ledger_delta) < 0.005 && s.source_verified !== false ? (
                        <Badge tone="green">{s.source_verified ? `Reconciled · ${s.source_matched_rows} rows` : 'Balance matches'}</Badge>
                      ) : (
                        <Badge tone="red">{Math.abs(s.ledger_delta) >= 0.005 ? `Δ ${eur(s.ledger_delta)}` : 'Source mismatch'}</Badge>
                      )}
                    </td>
                    <td className="td whitespace-nowrap">{s.due_date ? formatDate(s.due_date) : '–'}</td>
                    <td className="td text-right tabular-nums">{eur(s.amount_paid)}</td>
                    <td className="td text-right tabular-nums">
                      <span className={cx(s.interest_charged > 0 ? 'text-neg-deep dark:text-neg' : 'text-ink-l2 dark:text-ink-2')}>
                        {eur(s.interest_charged)}
                      </span>
                    </td>
                    <td className="td text-right tabular-nums">
                      <span className={cx(s.fees > 0 ? 'text-neg-deep dark:text-neg' : 'text-ink-l2 dark:text-ink-2')}>
                        {eur(s.fees)}
                      </span>
                    </td>
                    <td className="td text-center">
                      {s.paid_in_full ? <Badge tone="green">Yes</Badge> : <Badge tone="red">No</Badge>}
                    </td>
                    <td className="td max-w-[16rem] truncate text-ink-l2 dark:text-ink-2" title={s.notes ?? ''}>
                      {s.notes || '–'}
                    </td>
                    <td className="td text-right whitespace-nowrap">
                      <div className="flex justify-end gap-1.5">
                        <button className="btn-ghost px-2 py-1 text-xs" onClick={() => openEdit(s)}>
                          Edit
                        </button>
                        <button className="btn-danger px-2 py-1 text-xs" onClick={() => onDelete(s)}>
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-hairline-light2 font-semibold dark:border-hairline-2">
                  <td className="td" colSpan={7}>
                    Totals
                  </td>
                  <td className="td text-right tabular-nums">
                    <span className={cx(totals.interest > 0 ? 'text-neg-deep dark:text-neg' : 'text-ink-l2 dark:text-ink-2')}>
                      {eur(totals.interest)}
                    </span>
                  </td>
                  <td className="td text-right tabular-nums">
                    <span className={cx(totals.fees > 0 ? 'text-neg-deep dark:text-neg' : 'text-ink-l2 dark:text-ink-2')}>
                      {eur(totals.fees)}
                    </span>
                  </td>
                  <td className="td text-xs font-normal text-ink-l2 dark:text-ink-2" colSpan={3}>
                    Interest + fees:{' '}
                    <span className={cx('font-semibold tabular-nums', totals.sum > 0 ? 'text-neg-deep dark:text-neg' : 'text-ink-l2 dark:text-ink-2')}>
                      {eur(totals.sum)}
                    </span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Panel>

      {/* Add / edit modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit statement' : 'Add statement'} wide>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Card">
              <select
                className="input"
                value={form.card_account_id}
                onChange={(e) => setForm((f) => ({ ...f, card_account_id: e.target.value }))}
                required
              >
                <option value="" disabled>
                  Select a card…
                </option>
                {cardAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Statement month">
              <input
                type="month"
                className="input"
                value={form.statement_month}
                onChange={(e) => setForm((f) => ({ ...f, statement_month: e.target.value }))}
                required
              />
            </Field>

            <Field label="Statement balance (owed, €)" hint="Amount owed on the statement, positive.">
              <input
                type="number"
                step="0.01"
                inputMode="decimal"
                className="input"
                value={form.statement_balance}
                onChange={(e) => setForm((f) => ({ ...f, statement_balance: e.target.value }))}
                placeholder="0.00"
              />
            </Field>

            <Field label="Due date">
              <input
                type="date"
                className="input"
                value={form.due_date}
                onChange={(e) => setForm((f) => ({ ...f, due_date: e.target.value }))}
              />
            </Field>

            <Field label="Amount paid (€)">
              <input
                type="number"
                step="0.01"
                inputMode="decimal"
                className="input"
                value={form.amount_paid}
                onChange={(e) => setForm((f) => ({ ...f, amount_paid: e.target.value }))}
                placeholder="0.00"
              />
            </Field>

            <Field label="Interest charged (€)">
              <input
                type="number"
                step="0.01"
                inputMode="decimal"
                className="input"
                value={form.interest_charged}
                onChange={(e) => setForm((f) => ({ ...f, interest_charged: e.target.value }))}
                placeholder="0.00"
              />
            </Field>

            <Field label="Fees (€)" hint="Cash-advance & other card fees.">
              <input
                type="number"
                step="0.01"
                inputMode="decimal"
                className="input"
                value={form.fees}
                onChange={(e) => setForm((f) => ({ ...f, fees: e.target.value }))}
                placeholder="0.00"
              />
            </Field>
          </div>

          <Field label="Notes">
            <textarea
              className="input min-h-[72px]"
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Optional statement notes"
            />
          </Field>

          {saveError && <ErrorNote error={saveError} />}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" className="btn-ghost" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Add statement'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
