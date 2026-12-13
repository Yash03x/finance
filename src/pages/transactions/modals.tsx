import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { api, useApi } from '../../api/client';
import type { AccountWithBalance } from '../../api/client';
import type { Category, Transaction } from '../../../shared/types';
import { Field, ErrorNote } from '../../components/ui';
import { Modal } from '../../components/Modal';
import { todayISO } from '../../lib/format';
import { shortGroup } from './shared';

// ---------------------------------------------------------------------------
// New Transfer modal
// ---------------------------------------------------------------------------

export function TransferModal({
  accounts,
  onClose,
  onSaved,
}: {
  accounts: AccountWithBalance[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [fromId, setFromId] = useState<string>(accounts[0] ? String(accounts[0].id) : '');
  const [toId, setToId] = useState<string>(accounts[1] ? String(accounts[1].id) : '');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayISO());
  const [description, setDescription] = useState('');
  const [fee, setFee] = useState('');
  const [isCashAdvance, setIsCashAdvance] = useState(false);
  const [fxAmount, setFxAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toAccount = accounts.find((a) => String(a.id) === toId);
  const toIsExternal = toAccount?.type === 'external';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const amt = Number(amount);
    if (!fromId || !toId) {
      setError('Choose both accounts.');
      return;
    }
    if (fromId === toId) {
      setError('From and To must be different accounts.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter a positive amount.');
      return;
    }
    const feeNum = fee ? Number(fee) : 0;
    const fxNum = toIsExternal && fxAmount ? Number(fxAmount) : null;
    const validFx = fxNum != null && Number.isFinite(fxNum) && fxNum > 0;
    setSaving(true);
    try {
      await api.transfers.create({
        from_account_id: Number(fromId),
        to_account_id: Number(toId),
        amount: Math.abs(amt),
        date,
        description: description || null,
        fee: Number.isFinite(feeNum) && feeNum > 0 ? feeNum : null,
        is_cash_advance: isCashAdvance,
        fx_amount: validFx ? fxNum : null,
        fx_currency: validFx ? 'INR' : null,
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="New Transfer">
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="From account">
            <select className="input" value={fromId} onChange={(e) => setFromId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="To account">
            <select className="input" value={toId} onChange={(e) => setToId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.type === 'external' ? ' (Money Out)' : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Amount (EUR)" hint="positive">
            <input
              type="number"
              step="0.01"
              min="0"
              className="input tabular-nums"
              value={amount}
              placeholder="0,00"
              onChange={(e) => setAmount(e.target.value)}
              autoFocus
            />
          </Field>
          <Field label="Date">
            <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <input
              className="input"
              value={description}
              placeholder="e.g. Move savings to Wise"
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          <Field label="Fee (optional)" hint="booked as a separate Bank/Card Fees expense on the source">
            <input
              type="number"
              step="0.01"
              min="0"
              className="input tabular-nums"
              value={fee}
              placeholder="0,00"
              onChange={(e) => setFee(e.target.value)}
            />
          </Field>
          {toIsExternal && (
            <Field label="INR received (optional)" hint="records the foreign amount received">
              <input
                type="number"
                step="1"
                min="0"
                className="input tabular-nums"
                value={fxAmount}
                placeholder="0"
                onChange={(e) => setFxAmount(e.target.value)}
              />
            </Field>
          )}
        </div>

        <label className="flex items-center gap-2 text-sm text-ink-l2 dark:text-ink-2">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-hairline-light2 accent-brass"
            checked={isCashAdvance}
            onChange={(e) => setIsCashAdvance(e.target.checked)}
          />
          This was a cash advance
        </label>

        <p className="rounded-lg bg-surface-l3 px-3 py-2 text-xs text-ink-l2 dark:bg-surface-2 dark:text-ink-2">
          Sending to a Money Out account is treated as your savings moved abroad — a transfer, not
          spending. If it was family support or consumption, reclassify it to an India Remittance
          expense from the row's Edit dialog.
        </p>

        {error && <ErrorNote error={error} />}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Create transfer'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Edit modal (income/expense or transfer)
// ---------------------------------------------------------------------------

export function EditModal({
  txn,
  accounts,
  categories,
  rows,
  onClose,
  onSaved,
}: {
  txn: Transaction;
  accounts: AccountWithBalance[];
  categories: Category[];
  rows: Transaction[];
  onClose: () => void;
  onSaved: () => void;
}) {
  if (txn.type === 'transfer') {
    return (
      <TransferEditModal txn={txn} accounts={accounts} rows={rows} onClose={onClose} onSaved={onSaved} />
    );
  }
  return (
    <PlainEditModal
      txn={txn}
      accounts={accounts}
      categories={categories}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}

function PlainEditModal({
  txn,
  accounts,
  categories,
  onClose,
  onSaved,
}: {
  txn: Transaction;
  accounts: AccountWithBalance[];
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [date, setDate] = useState(txn.date);
  const [accountId, setAccountId] = useState(String(txn.account_id));
  const [type, setType] = useState<'income' | 'expense'>(txn.type === 'income' ? 'income' : 'expense');
  const [categoryName, setCategoryName] = useState(txn.category ?? '');
  const [description, setDescription] = useState(txn.description ?? '');
  const [counterparty, setCounterparty] = useState(txn.counterparty ?? '');
  const [notes, setNotes] = useState(txn.notes ?? '');
  // Signed amount allowed here so refunds / adjustments are possible.
  const [amount, setAmount] = useState(String(txn.amount));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const catOptions = useMemo(() => categories.filter((c) => c.kind === type), [categories, type]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const amt = Number(amount);
    if (!Number.isFinite(amt)) {
      setError('Enter a numeric amount (may be negative).');
      return;
    }
    setSaving(true);
    try {
      await api.transactions.update(txn.id, {
        date,
        account_id: Number(accountId),
        type,
        category: categoryName || null,
        description: description || null,
        counterparty: counterparty || null,
        notes: notes || null,
        amount: amt,
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Edit transaction">
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Date">
            <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Account">
            <select className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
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
              value={type}
              onChange={(e) => setType(e.target.value as 'income' | 'expense')}
            >
              <option value="expense">Expense</option>
              <option value="income">Income</option>
            </select>
          </Field>
          <Field label="Category">
            <select className="input" value={categoryName} onChange={(e) => setCategoryName(e.target.value)}>
              <option value="">Uncategorized</option>
              {catOptions.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <Field label="Counterparty">
            <input className="input" value={counterparty} onChange={(e) => setCounterparty(e.target.value)} />
          </Field>
          <Field label="Notes" className="sm:col-span-2">
            <textarea
              className="input min-h-[64px] resize-y"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional — context, receipts reference, etc."
            />
          </Field>
          <Field label="Amount (signed)" hint="negative = money out, positive = money in / refund">
            <input
              type="number"
              step="0.01"
              className="input tabular-nums"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
        </div>

        {error && <ErrorNote error={error} />}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function TransferEditModal({
  txn,
  accounts,
  rows,
  onClose,
  onSaved,
}: {
  txn: Transaction;
  accounts: AccountWithBalance[];
  rows: Transaction[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const group = txn.transfer_group_id!;
  // Fetch the AUTHORITATIVE group (both legs + any fee expense) so editing can
  // never silently drop the fee, cash-advance flag or FX amount just because a
  // row is hidden by the current filter. Fall back to the filtered legs for an
  // instant first render.
  const { data: groupData } = useApi(() => api.transfers.get(group), [group]);
  const filteredLegs = useMemo(
    () => rows.filter((r) => r.transfer_group_id === group && r.type === 'transfer'),
    [rows, group],
  );
  const initSource = filteredLegs.find((l) => l.amount < 0) ?? (txn.amount < 0 ? txn : undefined);
  const initDest = filteredLegs.find((l) => l.amount > 0) ?? (txn.amount > 0 ? txn : undefined);

  const [fromId, setFromId] = useState(String(initSource?.account_id ?? txn.account_id));
  const [toId, setToId] = useState(String(initDest?.account_id ?? txn.account_id));
  const [amount, setAmount] = useState(String(Math.abs((initSource ?? initDest ?? txn).amount)));
  const [date, setDate] = useState(txn.date);
  const [description, setDescription] = useState(txn.description ?? '');
  const [fee, setFee] = useState('');
  const [isCashAdvance, setIsCashAdvance] = useState(
    Boolean(initSource?.is_cash_advance ?? initDest?.is_cash_advance),
  );
  const [fxAmount, setFxAmount] = useState(
    initSource?.fx_amount != null
      ? String(initSource.fx_amount)
      : initDest?.fx_amount != null
        ? String(initDest.fx_amount)
        : '',
  );
  const [counterparty, setCounterparty] = useState((initSource ?? initDest ?? txn).counterparty ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Correct every field from the authoritative group once it loads (the fee row
  // and the sibling leg's FX/cash-advance data may not be in the filtered view).
  useEffect(() => {
    if (!groupData) return;
    const src = groupData.legs.find((l) => l.amount < 0);
    const dst = groupData.legs.find((l) => l.amount > 0);
    if (src) {
      setFromId(String(src.account_id));
      setAmount(String(Math.abs(src.amount)));
    }
    if (dst) setToId(String(dst.account_id));
    const ref = src ?? dst;
    if (ref) {
      setDate(ref.date);
      setDescription(ref.description ?? '');
      setCounterparty(ref.counterparty ?? '');
      setIsCashAdvance(Boolean(ref.is_cash_advance));
    }
    const fx = src?.fx_amount ?? dst?.fx_amount ?? null;
    setFxAmount(fx != null ? String(fx) : '');
    setFee(groupData.fee ? String(Math.abs(groupData.fee.amount)) : '');
  }, [groupData]);

  const toAccount = accounts.find((a) => String(a.id) === toId);
  const toIsExternal = toAccount?.type === 'external';

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const amt = Number(amount);
    if (fromId === toId) {
      setError('From and To must be different accounts.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter a positive amount.');
      return;
    }
    setSaving(true);
    try {
      const feeNum = fee ? Number(fee) : 0;
      const fxNum = toIsExternal && fxAmount ? Number(fxAmount) : null;
      const validFx = fxNum != null && Number.isFinite(fxNum) && fxNum > 0;
      await api.transfers.update(group, {
        from_account_id: Number(fromId),
        to_account_id: Number(toId),
        amount: Math.abs(amt),
        date,
        description: description || null,
        fee: Number.isFinite(feeNum) && feeNum > 0 ? feeNum : null,
        is_cash_advance: isCashAdvance,
        fx_amount: validFx ? fxNum : null,
        fx_currency: validFx ? 'INR' : null,
        counterparty: counterparty || null,
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function reclassify() {
    setError(null);
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter a positive amount before reclassifying.');
      return;
    }
    setSaving(true);
    try {
      // Atomic on the server: replaces the two transfer legs with one
      // India-Remittance expense on the source; any fee expense is preserved.
      await api.transfers.reclassify(group);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Edit transfer">
      <form onSubmit={save} className="space-y-3">
        <p className="rounded-lg bg-trf-dim px-3 py-2 text-xs text-trf-deep dark:text-trf">
          Editing both legs of transfer <span className="font-mono">#{shortGroup(group)}</span>. Fee,
          cash-advance and INR details are loaded from the full transfer and preserved on save.
        </p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="From account (source)">
            <select className="input" value={fromId} onChange={(e) => setFromId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="To account (destination)">
            <select className="input" value={toId} onChange={(e) => setToId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.type === 'external' ? ' (Money Out)' : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Amount (EUR)" hint="positive">
            <input
              type="number"
              step="0.01"
              min="0"
              className="input tabular-nums"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field label="Date">
            <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Fee (optional)" hint="separate Bank/Card Fees expense on the source">
            <input
              type="number"
              step="0.01"
              min="0"
              className="input tabular-nums"
              value={fee}
              onChange={(e) => setFee(e.target.value)}
            />
          </Field>
          <Field label="Counterparty (optional)">
            <input className="input" value={counterparty} onChange={(e) => setCounterparty(e.target.value)} />
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
        </div>

        <label className="flex items-center gap-2 text-sm text-ink-l2 dark:text-ink-2">
          <input
            type="checkbox"
            checked={isCashAdvance}
            onChange={(e) => setIsCashAdvance(e.target.checked)}
          />
          This was a cash advance (fee + interest from day one)
        </label>

        {toIsExternal && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
            <Field label="INR received (optional)">
              <input
                type="number"
                step="1"
                min="0"
                className="input tabular-nums"
                value={fxAmount}
                onChange={(e) => setFxAmount(e.target.value)}
              />
            </Field>
            <p className="my-2">
              This transfer goes to a Money Out account. If it was family support or consumption,
              reclassify it as an India Remittance expense on the source account.
            </p>
            <button type="button" className="btn-outline" onClick={reclassify} disabled={saving}>
              Reclassify as India Remittance expense
            </button>
          </div>
        )}

        {error && <ErrorNote error={error} />}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save transfer'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
