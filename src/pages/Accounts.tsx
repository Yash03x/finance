import { useEffect, useRef, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { Account, AccountWithBalance, AccountType, SqlBool, BalanceCheckDerived } from '../../shared/types';
import { api, useApi, useAction } from '../api/client';
import { Panel, PageHeader, KpiCard, Money, Badge, Field, Spinner, ErrorNote, EmptyState } from '../components/ui';
import { Modal } from '../components/Modal';
import { Link } from 'react-router-dom';
import { useViews } from '../components/Views';
import { IconPlus, IconEdit, IconTrash, IconChevron } from '../components/icons';
import { cx, eur, formatDate, displayDate, todayISO } from '../lib/format';
import { round2 } from '../../shared/calc';

const TYPE_LABELS: Record<AccountType, string> = {
  current: 'Current',
  savings: 'Savings',
  credit_card: 'Credit card',
  wallet: 'Wallet',
  external: 'External',
};

const TYPE_TONES: Record<AccountType, 'indigo' | 'amber' | 'violet' | 'slate'> = {
  current: 'indigo',
  savings: 'indigo',
  credit_card: 'amber',
  wallet: 'violet',
  external: 'slate',
};

function TypeBadge({ type, isLiability }: { type: AccountType; isLiability?: boolean }) {
  if (isLiability) return <Badge tone="amber">Loan / Pay Later</Badge>;
  return <Badge tone={TYPE_TONES[type] ?? 'slate'}>{TYPE_LABELS[type] ?? type}</Badge>;
}

// ---- Inline opening-balance editor -----------------------------------------

function OpeningBalanceCell({ account, onSaved }: { account: AccountWithBalance; onSaved: () => void }) {
  const cancelled = useRef(false);
  const [value, setValue] = useState<string>(String(account.opening_balance));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Keep the field in sync when the underlying data changes (e.g. after refetch).
  useEffect(() => {
    setValue(String(account.opening_balance));
  }, [account.opening_balance]);

  async function commit() {
    const parsed = Number(value);
    if (cancelled.current || !value.trim() || !Number.isFinite(parsed)) {
      cancelled.current = false;
      setValue(String(account.opening_balance)); // revert to last known-good value
      setError(null);
      return;
    }
    if (parsed === account.opening_balance) {
      setError(null);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api.accounts.update(account.id, { opening_balance: parsed });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setValue(String(account.opening_balance));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <input
        type="number"
        step="0.01"
        inputMode="decimal"
        className={cx('input w-32 text-right tabular-nums', error && 'border-neg dark:border-neg')}
        value={value}
        disabled={saving}
        aria-label={`Opening balance for ${account.name}`}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
          } else if (e.key === 'Escape') {
            cancelled.current = true;
            setValue(String(account.opening_balance));
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      {error && <span className="text-xs text-neg-deep dark:text-neg">{error}</span>}
    </div>
  );
}

// ---- Account create / edit form --------------------------------------------

interface AccountForm {
  name: string;
  type: AccountType;
  currency: string;
  opening_balance: string;
  liquid: boolean;
  sort_order: string;
  notes: string;
  credit_limit: string;
  cycle_day: string;
  is_liability: boolean;
}

function emptyForm(): AccountForm {
  return { name: '', type: 'current', currency: 'EUR', opening_balance: '0', liquid: true, sort_order: '0', notes: '', credit_limit: '', cycle_day: '', is_liability: false };
}

function toForm(a: AccountWithBalance): AccountForm {
  return {
    name: a.name,
    type: a.type,
    currency: a.currency,
    opening_balance: String(a.opening_balance),
    liquid: a.liquid === 1,
    sort_order: String(a.sort_order),
    notes: a.notes ?? '',
    cycle_day: a.cycle_day != null ? String(a.cycle_day) : '',
    credit_limit: a.credit_limit != null ? String(a.credit_limit) : '',
    is_liability: a.is_liability === 1,
  };
}

function AccountModal({
  open,
  editing,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: AccountWithBalance | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<AccountForm>(emptyForm());
  const [save, saveState] = useAction(async (payload: Partial<Account>) => {
    if (editing) return api.accounts.update(editing.id, payload);
    return api.accounts.create(payload);
  });

  // Reset the form each time the modal opens (fresh add or prefilled edit).
  useEffect(() => {
    if (open) setForm(editing ? toForm(editing) : emptyForm());
  }, [open, editing]);

  function set<K extends keyof AccountForm>(key: K, val: AccountForm[K]) {
    setForm((f) => ({ ...f, [key]: val }));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const payload: Partial<Account> = {
      name: form.name.trim(),
      type: form.type,
      currency: form.currency.trim().toUpperCase() || 'EUR',
      opening_balance: Number(form.opening_balance) || 0,
      liquid: (form.liquid ? 1 : 0) as SqlBool,
      sort_order: Number(form.sort_order) || 0,
      notes: form.notes.trim() ? form.notes.trim() : null,
      cycle_day: form.type === 'credit_card' && form.cycle_day !== '' ? Number(form.cycle_day) : null,
      credit_limit: form.type === 'credit_card' && form.credit_limit !== '' ? Number(form.credit_limit) : null,
      is_liability: form.type === 'wallet' && form.is_liability ? 1 : 0,
    };
    const ok = await save(payload);
    if (ok) onSaved();
  }

  return (
    <Modal open={open} onClose={onClose} title={editing ? 'Edit account' : 'Add account'}>
      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="Name">
          <input
            className="input"
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
            required
            autoFocus
            placeholder="e.g. Main account"
          />
        </Field>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Type">
            <select className="input" value={form.type} onChange={(e) => set('type', e.target.value as AccountType)}>
              <option value="current">Current</option>
              <option value="savings">Savings</option>
              <option value="credit_card">Credit card</option>
              <option value="wallet">Wallet</option>
              <option value="external">External</option>
            </select>
          </Field>
          <Field label="Currency">
            <input
              className="input uppercase"
              value={form.currency}
              onChange={(e) => set('currency', e.target.value)}
              maxLength={3}
              placeholder="EUR"
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Opening balance" hint="Money in = positive, money out = negative.">
            <input
              className="input text-right tabular-nums"
              type="number"
              step="0.01"
              inputMode="decimal"
              value={form.opening_balance}
              onChange={(e) => set('opening_balance', e.target.value)}
            />
          </Field>
          <Field label="Sort order">
            <input
              className="input text-right tabular-nums"
              type="number"
              step="1"
              value={form.sort_order}
              onChange={(e) => set('sort_order', e.target.value)}
            />
          </Field>
        </div>

        {form.type === 'credit_card' && (
          <Field label="Credit limit" hint="Used for your safety net (available = limit − owed).">
            <input
              className="input text-right tabular-nums"
              type="number"
              step="0.01"
              value={form.credit_limit}
              onChange={(e) => set('credit_limit', e.target.value)}
              placeholder="0.00"
            />
          </Field>
        )}

        {form.type === 'credit_card' && (
          <Field label="Statement cycle day" hint="Optional. Shorter months use their last day.">
            <input className="input" type="number" min={1} max={31} step={1}
              value={form.cycle_day} onChange={e => set('cycle_day', e.target.value)} />
          </Field>
        )}

        <label className="flex items-center gap-2 text-sm text-ink-l2 dark:text-ink-2">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-hairline-light2 accent-brass dark:border-hairline-2"
            checked={form.liquid}
            onChange={(e) => set('liquid', e.target.checked)}
          />
          Liquid (counts toward net liquid position)
        </label>

        {form.type === 'wallet' && (
          <label className="flex items-start gap-2 text-sm text-ink-l2 dark:text-ink-2">
            <input type="checkbox" className="mt-1 accent-brass" checked={form.is_liability}
              onChange={(e) => set('is_liability', e.target.checked)} />
            <span>Tracks a loan or Pay Later balance
              <span className="block text-xs text-ink-l3 dark:text-ink-3">Excluded from available cash. Negative balances mean money owed.</span>
            </span>
          </label>
        )}

        <Field label="Notes">
          <textarea
            className="input min-h-[72px] resize-y"
            value={form.notes}
            onChange={(e) => set('notes', e.target.value)}
            placeholder="Optional"
          />
        </Field>

        {saveState.error && <ErrorNote error={saveState.error} />}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button type="button" className="btn-ghost" onClick={onClose} disabled={saveState.loading}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={saveState.loading || !form.name.trim()}>
            {saveState.loading ? 'Saving…' : editing ? 'Save changes' : 'Add account'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ---- Delete confirmation ----------------------------------------------------

function DeleteModal({
  account,
  onClose,
  onDeleted,
}: {
  account: AccountWithBalance | null;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [remove, removeState] = useAction((id: number) => api.accounts.remove(id));

  async function onConfirm() {
    if (!account) return;
    const ok = await remove(account.id);
    if (ok) onDeleted();
  }

  return (
    <Modal open={!!account} onClose={onClose} title="Delete account">
      <div className="space-y-4">
        <p className="text-sm text-ink-l2 dark:text-ink-2">
          Delete <span className="font-semibold text-ink-l1 dark:text-ink-1">{account?.name}</span>? This also
          permanently removes all transactions on this account. This cannot be undone.
        </p>
        {removeState.error && <ErrorNote error={removeState.error} />}
        <div className="flex items-center justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose} disabled={removeState.loading}>
            Cancel
          </button>
          <button type="button" className="btn-danger" onClick={onConfirm} disabled={removeState.loading}>
            {removeState.loading ? 'Deleting…' : 'Delete account'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ---- Page -------------------------------------------------------------------

export default function Accounts() {
  const { view, navigation } = useViews('Account views', {
    balances: 'Balances', credit: 'Credit & borrowing', worth: 'Net worth',
  });
  const accountsState = useApi(() => api.accounts.list(), []);
  const summaryState = useApi(() => api.summary(), []);
  const checksState = useApi(() => api.balanceChecks.list(), []);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AccountWithBalance | null>(null);
  const [deleting, setDeleting] = useState<AccountWithBalance | null>(null);
  const [openChecks, setOpenChecks] = useState<Set<number>>(new Set());

  // Settled borrowing stays in the ledger for history, but no longer needs an
  // account row. Keep ordinary bank/wallet accounts visible at a zero balance.
  const accounts = (accountsState.data ?? []).filter((a) => a.is_liability !== 1 || round2(a.balance) !== 0);
  const summary = summaryState.data;

  // Reconciliation checkpoints grouped per account (server sorts newest first).
  const checksByAccount = useMemo(() => {
    const m = new Map<number, BalanceCheckDerived[]>();
    for (const c of checksState.data ?? []) {
      const arr = m.get(c.account_id);
      if (arr) arr.push(c);
      else m.set(c.account_id, [c]);
    }
    return m;
  }, [checksState.data]);

  function toggleChecks(id: number) {
    setOpenChecks((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // Money out / external = sum of balances of accounts with type "external".
  // round2 the aggregate so binary-float residue can't render a true 0 as a red
  // "-0,00 €" / "(0,00 €)".
  const moneyOutExternal = round2(
    accounts.filter((a) => a.type === 'external').reduce((sum, a) => sum + a.balance, 0),
  );
  const totalBalance = round2(accounts.reduce((sum, a) => sum + a.balance, 0));

  function openAdd() {
    setEditing(null);
    setModalOpen(true);
  }
  function openEdit(a: AccountWithBalance) {
    setEditing(a);
    setModalOpen(true);
  }
  function closeModal() {
    setModalOpen(false);
    setEditing(null);
  }
  function afterMutation() {
    accountsState.refetch();
    summaryState.refetch();
  }

  const loading = accountsState.loading || summaryState.loading;

  return (
    <div>
      <PageHeader
        title="Accounts"
        subtitle="Posted balances in euros. Expand an account to compare the ledger with a statement."
        actions={
          <button className="btn-primary" onClick={openAdd}>
            <IconPlus className="h-4 w-4" />
            Add account
          </button>
        }
      />

      {navigation}
      {summaryState.error && <ErrorNote error={summaryState.error} />}
      {view === 'balances' && <>
        {summary && <div className="kpi-band mb-4">
          <KpiCard label="Net liquid position" value={eur(summary.net_liquid_position)} hero
            tone={summary.net_liquid_position < 0 ? 'neg' : 'neutral'} sub="Liquid accounts after liabilities" />
          <KpiCard label="Bank & wallet balances" value={eur(summary.available_cash)}
            tone={summary.available_cash < 0 ? 'neg' : 'neutral'} sub="Excludes unused credit" />
          <KpiCard label="Owed on cards" value={eur(summary.owed_on_cards)} tone="warn" sub="Posted debt before holds" />
          <KpiCard label="Unused card credit" value={eur(summary.available_credit)}
            sub={<Link to="?view=credit" className="text-link">View limits & holds →</Link>} />
        </div>}
        <Panel title="Account balances" actions={<Link to="/transactions" className="text-link">Transactions →</Link>}>
          {loading && !accountsState.data ? <Spinner label="Loading accounts…" />
            : accountsState.error ? <ErrorNote error={accountsState.error} />
            : !accounts.length ? <EmptyState title="No accounts yet" hint="Add your first account to start tracking balances." />
            : <div className="divide-y divide-hairline-light dark:divide-hairline">
              {accounts.map(a => {
                const checks = checksByAccount.get(a.id) ?? [];
                const open = openChecks.has(a.id);
                return <article key={a.id}>
                  <div className="account-row">
                    <div>
                      <Link className="font-semibold hover:underline" to={'/transactions?account_id=' + a.id}>{a.name}</Link>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink-l2 dark:text-ink-2">
                        <TypeBadge type={a.type} isLiability={a.is_liability === 1} />
                        {a.currency} · {a.liquid ? 'Liquid' : 'Excluded'}
                      </div>
                    </div>
                    <div className="text-right xl:order-3">
                      <div className="label">Posted</div>
                      <Money value={a.balance} className="text-base font-semibold" />
                      {!!a.pending_balance && <p className="text-xs text-ink-l2 dark:text-ink-2">
                        {eur(a.balance_including_pending ?? a.balance)} incl. pending
                      </p>}
                    </div>
                    <div className="text-[13px] xl:order-1">
                      <span className="label">Confirmed through</span>{a.data_through ? displayDate(a.data_through) : 'Unconfirmed'}
                    </div>
                    <div className="text-right xl:order-2">
                      <div className="label">Opening balance</div>
                      <OpeningBalanceCell account={a} onSaved={afterMutation} />
                    </div>
                    <div className="col-span-2 flex items-center justify-between xl:order-4 xl:col-span-1">
                      <button className="text-link py-2 text-[13px]" aria-expanded={open} onClick={() => toggleChecks(a.id)}>
                        Checks ({checks.length}) <IconChevron className={cx('h-4 w-4', open && 'rotate-90')} />
                      </button>
                      <div className="flex">
                        <button className="icon-btn" title="Edit account" aria-label={'Edit ' + a.name} onClick={() => openEdit(a)}><IconEdit /></button>
                        <button className="icon-btn hover:text-neg-deep dark:hover:text-neg" title="Delete account" aria-label={'Delete ' + a.name} onClick={() => setDeleting(a)}><IconTrash /></button>
                      </div>
                    </div>
                  </div>
                  {open && <div className="mb-4 space-y-3 rounded-ctl bg-surface-l3 p-3 dark:bg-surface-2">
                    <p className="text-[13px] text-ink-l2 dark:text-ink-2">
                      {a.last_txn_date ? 'Last transaction ' + displayDate(a.last_txn_date) : 'No transactions yet'}
                      {a.coverage_note && ' · ' + a.coverage_note}
                    </p>
                    {a.notes && <p className="break-words">{a.notes}</p>}
                    {checksState.error ? <ErrorNote error={checksState.error} />
                      : <CheckpointsSection account={a} checks={checks} refetch={checksState.refetch} />}
                  </div>}
                </article>;
              })}
              <div className="flex flex-wrap justify-between gap-2 pt-4 text-[13px]">
                <span>All {accounts.length} accounts, including {eur(moneyOutExternal)} in external tracking</span>
                <strong>{eur(totalBalance)}</strong>
              </div>
            </div>}
        </Panel>
      </>}
      {view === 'credit' && <>
        {summary && <div className="mb-4 kpi-band">
          <KpiCard label="Unused credit" value={eur(summary.available_credit)} sub="After pending charges" />
          <KpiCard label="Balances plus unused credit" value={eur(summary.safety_net)}
            sub="Includes borrowing capacity. Check the forecast before spending." />
          <KpiCard label="Owed on cards" value={eur(summary.owed_on_cards)}
            sub={<Link to="/forecast" className="text-link">Check repayment limits →</Link>} />
        </div>}
        {summary && !summary.credit_cards.length && !summary.borrowing_accounts.length && <EmptyState title="No credit lines or loans" />}
      {/* Credit lines: limit, owed, available */}
      {summary && summary.credit_cards.length > 0 && (
        <Panel title="Credit lines" actions={<Link className="text-link" to="/cards">Cards & cycles →</Link>} className="mb-5">
          <div className="record-list">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="th">Card</th>
                  <th className="th text-right">Limit</th>
                  <th className="th text-right">Used incl. pending</th>
                  <th className="th text-right">Available</th>
                  <th className="th">Utilisation</th>
                </tr>
              </thead>
              <tbody>
                {summary.credit_cards.map((c) => {
                  const usedPct = c.limit > 0 ? Math.min(100, (c.total_with_pending / c.limit) * 100) : 0;
                  return (
                    <tr key={c.id} className="border-b border-hairline-light last:border-0 dark:border-hairline">
                      <td className="td font-medium">{c.name}</td>
                      <td data-label="Limit" className="td text-right tabular-nums">{c.limit > 0 ? eur(c.limit) : <span className="text-ink-l3 dark:text-ink-3">set limit</span>}</td>
                      <td data-label="Used incl. pending" className="td text-right tabular-nums text-neg-deep dark:text-neg">
                        {eur(c.total_with_pending)}
                        {c.pending !== 0 && <div className="text-xs text-ink-l3 dark:text-ink-3">{eur(c.pending)} pending</div>}
                      </td>
                      <td data-label="Available" className="td text-right tabular-nums">{eur(c.available)}</td>
                      <td className="td"><span className="text-xs">{c.limit > 0 ? Math.round((c.total_with_pending / c.limit) * 100) + '%' : 'No limit set'}</span>
                        <div className="h-2 w-full min-w-24 overflow-hidden rounded-full bg-surface-l3 dark:bg-surface-3">
                          <div
                            className={cx('h-full rounded-full', usedPct > 90 ? 'bg-neg' : usedPct > 70 ? 'bg-warn' : 'bg-pos')}
                            style={{ width: `${usedPct}%` }}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-ink-l3 dark:text-ink-3">
            Available credit is the limit less posted balances and holds. Change the limit under Balances → Edit.
          </p>
        </Panel>
      )}

      {!!summary?.borrowing_accounts?.length && (
        <Panel title="Loans and Pay Later" className="mb-5">
          <div className="space-y-2">
            {summary.borrowing_accounts.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-4 text-sm">
                <span>{a.name}</span>
                <span className="tabular-nums">{eur(a.owed)} owed</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-ink-l3 dark:text-ink-3">Loan balances are separate from cash and card balances. Repayments reduce the debt without counting purchases twice.</p>
        </Panel>
      )}

      </>}
      {view === 'worth' && <NetWorthPanel />}

      <AccountModal
        open={modalOpen}
        editing={editing}
        onClose={closeModal}
        onSaved={() => {
          closeModal();
          afterMutation();
        }}
      />

      <DeleteModal
        account={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => {
          setDeleting(null);
          afterMutation();
        }}
      />
    </div>
  );
}

// ---- Reconciliation checkpoints ----------------------------------------------

function CheckpointsSection({
  account,
  checks,
  refetch,
}: {
  account: AccountWithBalance;
  checks: BalanceCheckDerived[];
  refetch: () => void;
}) {
  const [date, setDate] = useState(todayISO());
  const [stated, setStated] = useState('');
  const [note, setNote] = useState('');
  const [add, addState] = useAction(async () => {
    await api.balanceChecks.create({
      account_id: account.id,
      date,
      stated_balance: Number(stated),
      note: note.trim() || null,
    });
    setStated('');
    setNote('');
    refetch();
  });
  const [remove, removeState] = useAction(async (id: number) => {
    await api.balanceChecks.remove(id);
    refetch();
  });
  const canAdd = !!date && stated.trim() !== '' && Number.isFinite(Number(stated));

  return (
    <div className="space-y-3">
      <div className="microlabel">Checkpoints — {account.name}</div>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (canAdd && !addState.loading) add();
        }}
      >
        <Field label="Date" className="w-36">
          <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Statement balance" className="w-40">
          <input
            type="number"
            step="0.01"
            inputMode="decimal"
            className="input text-right tabular-nums"
            value={stated}
            onChange={(e) => setStated(e.target.value)}
            placeholder="0.00"
          />
        </Field>
        <Field label="Note" className="min-w-[10rem] flex-1">
          <input
            className="input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional — e.g. paper statement, app screenshot"
          />
        </Field>
        <button className="btn-primary" type="submit" disabled={!canAdd || addState.loading}>
          {addState.loading ? 'Checking…' : 'Add check'}
        </button>
      </form>
      {addState.error && <ErrorNote error={addState.error} />}

      {checks.length === 0 ? (
        <p className="text-xs text-ink-l3 dark:text-ink-3">
          No checkpoints yet. Enter the balance from a bank statement and the ledger is replayed to that date — drift of
          ±0,00 € means the books match to the cent.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px]">
            <thead>
              <tr>
                <th className="th">Date</th>
                <th className="th text-right">Statement</th>
                <th className="th text-right">Ledger</th>
                <th className="th text-right">Drift</th>
                <th className="th">Note</th>
                <th className="th text-right">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {checks.map((c) => (
                <tr key={c.id} className="border-t border-hairline-light dark:border-hairline">
                  <td className="td tabular-nums">{formatDate(c.date)}</td>
                  <td className="td text-right tabular-nums">{eur(c.stated_balance)}</td>
                  <td className="td text-right tabular-nums">{eur(c.ledger_balance)}</td>
                  <td className="td text-right">
                    {c.drift === 0 ? (
                      <span className="font-medium tabular-nums text-pos-deep dark:text-pos">✓ {eur(0)}</span>
                    ) : (
                      <span className="font-medium tabular-nums text-neg-deep dark:text-neg">
                        {c.drift > 0 ? '+' : ''}
                        {eur(c.drift)}
                      </span>
                    )}
                  </td>
                  <td className="td max-w-[200px] truncate text-ink-l2 dark:text-ink-2" title={c.note ?? ''}>
                    {c.note || '–'}
                  </td>
                  <td className="td text-right">
                    <button
                      className="btn-ghost px-2 py-1 text-xs text-neg-deep dark:text-neg"
                      disabled={removeState.loading}
                      onClick={() => remove(c.id)}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-ink-l3 dark:text-ink-3">
        Drift = ledger balance (opening balance + all transactions through the date) − statement balance. Positive
        drift means the ledger has more than the statement.
      </p>
    </div>
  );
}

function NWStat({ label, v }: { label: string; v: number }) {
  return (
    <div className="rounded-ctl border border-hairline-light p-3 dark:border-hairline">
      <div className="microlabel">{label}</div>
      <div className={cx('text-lg font-bold tabular-nums', v >= 0 ? 'text-ink-l1 dark:text-ink-1' : 'text-neg-deep dark:text-neg')}>
        {eur(v)}
      </div>
    </div>
  );
}

function NetWorthPanel() {
  const nwQ = useApi(() => api.netWorth(), []);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'asset' | 'liability'>('asset');
  const [value, setValue] = useState('');
  const [addAction] = useAction(async () => {
    await api.holdings.create({ name, kind, value: Number(value) || 0 });
    setName('');
    setValue('');
    setAdding(false);
    nwQ.refetch();
  });
  const [removeH] = useAction(async (id: number) => {
    await api.holdings.remove(id);
    nwQ.refetch();
  });
  const nw = nwQ.data;
  return (
    <Panel
      title="Net worth"
      className="mb-5"
      actions={
        <button className="btn-ghost text-xs" onClick={() => setAdding((a) => !a)}>
          {adding ? 'Cancel' : '+ Add holding'}
        </button>
      }
    >
      {nwQ.loading && !nw ? (
        <Spinner />
      ) : nwQ.error ? (
        <ErrorNote error={nwQ.error} />
      ) : nw ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <NWStat label="Net account position" v={nw.net_liquid} />
            <NWStat label="Investments" v={nw.assets} />
            <NWStat label="Additional liabilities" v={-nw.liabilities} />
            <div className="rounded-ctl border border-brass-line bg-brass-dim p-3">
              <div className="microlabel text-brass-deep dark:text-brass">Total net worth</div>
              <div className={cx('text-xl font-bold tabular-nums', nw.total_net_worth >= 0 ? 'text-pos-deep dark:text-pos' : 'text-neg-deep dark:text-neg')}>
                {eur(nw.total_net_worth)}
              </div>
            </div>
          </div>
          <p className="mt-2 text-xs text-ink-l3 dark:text-ink-3">
            Net worth excludes {eur(nw.money_out)} in external transfers.
          </p>

          {adding && (
            <form
              className="mt-3 flex flex-wrap items-end gap-2"
              onSubmit={(e) => { e.preventDefault(); if (name.trim()) addAction(); }}
            >
              <input aria-label="Holding name" className="input max-w-[190px]" placeholder="Name (e.g. ETF portfolio, car loan)" value={name} onChange={(e) => setName(e.target.value)} />
              <select aria-label="Holding type" className="input max-w-[130px]" value={kind} onChange={(e) => setKind(e.target.value as 'asset' | 'liability')}>
                <option value="asset">Asset</option>
                <option value="liability">Liability</option>
              </select>
              <input aria-label="Value in euros" className="input max-w-[130px] text-right tabular-nums" type="number" step="0.01" placeholder="Value" value={value} onChange={(e) => setValue(e.target.value)} />
              <button className="btn-primary" type="submit">Add</button>
            </form>
          )}

          {nw.holdings.length > 0 && (
            <table className="mt-3 w-full">
              <tbody>
                {nw.holdings.map((h) => (
                  <tr key={h.id} className="border-b border-hairline-light last:border-0 dark:border-hairline">
                    <td className="td font-medium">{h.name}</td>
                    <td className="td">
                      <Badge tone={h.kind === 'asset' ? 'green' : 'red'}>{h.kind}</Badge>
                    </td>
                    <td className="td text-right tabular-nums">{eur(h.value)}</td>
                    <td className="td w-8 text-right">
                      <button className="text-ink-l3 hover:text-neg dark:text-ink-3" title="Remove" onClick={() => removeH(h.id)}>✕</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-2 text-xs text-ink-l3 dark:text-ink-3">
            Account balances already include tracked cards, loans and Pay Later. Add other assets and liabilities here.
            Total net worth = net account position + assets − additional liabilities.
          </p>
        </>
      ) : null}
    </Panel>
  );
}
