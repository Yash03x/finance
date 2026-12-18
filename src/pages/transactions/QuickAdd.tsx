import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '../../api/client';
import type { AccountWithBalance } from '../../api/client';
import type { Category } from '../../../shared/types';
import { Link } from 'react-router-dom';
import { Modal } from '../../components/Modal';
import { useToast } from '../../lib/toast';
import { Field, ErrorNote } from '../../components/ui';
import { IconPlus } from '../../components/icons';
import { todayISO } from '../../lib/format';

type EntryKind = 'income' | 'expense' | 'refund';

export function QuickAdd({
  accounts,
  categories,
  onAdded,
}: {
  accounts: AccountWithBalance[];
  categories: Category[];
  onAdded: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [count, setCount] = useState(0);
  const toast = useToast();
  const [date, setDate] = useState(todayISO());
  const [accountId, setAccountId] = useState<string>('');
  const [type, setType] = useState<EntryKind>('expense');
  const [categoryName, setCategoryName] = useState<string>('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) amountRef.current?.focus();
  }, [open]);

  // Default the account once accounts arrive.
  useEffect(() => {
    if (!accountId && accounts.length) setAccountId(String(accounts[0].id));
  }, [accounts, accountId]);

  // Refunds are credits against spending in the original expense category.
  const kind = type === 'income' ? 'income' : 'expense';
  const catOptions = useMemo(() => categories.filter((c) => c.kind === kind), [categories, kind]);

  // Reset category if it no longer matches the selected type's kind.
  useEffect(() => {
    if (categoryName && !catOptions.some((c) => c.name === categoryName)) setCategoryName('');
  }, [catOptions, categoryName]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const amt = Number(amount.trim().replace(',', '.'));
    if (!accountId) {
      setError('Pick an account.');
      return;
    }
    if (!/^(?:\d+|\d*[.,]\d{1,2})$/.test(amount.trim()) || !Number.isFinite(amt) || amt <= 0) {
      setError('Enter a positive amount with up to two decimal places.');
      amountRef.current?.focus();
      return;
    }
    setSaving(true);
    try {
      await api.transactions.create({
        date,
        account_id: Number(accountId),
        type: kind,
        category: categoryName || null,
        description: description || null,
        amount: type === 'expense' ? -amt : amt,
      });
      setAmount('');
      setDescription('');
      onAdded();
      if (repeat) {
        setCount(c => c + 1);
        amountRef.current?.focus();
      } else {
        setOpen(false);
        toast('Transaction added');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button className="btn-primary" aria-haspopup="dialog" onClick={() => {
        setOpen(true);
        setError(null);
        setDate(todayISO());
        setType('expense');
        setCategoryName('');
        setCount(0);
        setAmount('');
        setDescription('');
        setRepeat(false);
      }}>
        <IconPlus className="h-4 w-4" /><span>Add<span className="max-[370px]:sr-only"> transaction</span></span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Add transaction" busy={saving}>
      {!accounts.length ? <Link to="/accounts" className="text-link">Create an account first →</Link> : (
      <form onSubmit={submit} autoComplete="off">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date">
            <input name="date" type="date" required className="input" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Account">
            <select name="account" className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Type">
            <select
              name="type"
              className="input"
              value={type}
              onChange={(e) => setType(e.target.value as EntryKind)}
            >
              <option value="expense">Expense</option>
              <option value="refund">Refund</option>
              <option value="income">Income</option>
            </select>
          </Field>
          <Field label="Category">
            <select name="category" className="input" value={categoryName} onChange={(e) => setCategoryName(e.target.value)}>
              <option value="">Uncategorized</option>
              {catOptions.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <input
              name="description"
              className="input"
              value={description}
              placeholder="What was it?"
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          <Field label="Amount (€)">
            <input
              ref={amountRef}
              name="amount"
              type="text" required inputMode="decimal"
              className="input tabular-nums"
              value={amount}
              placeholder="0,00"
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <label className="flex items-center gap-2 self-end py-2">
            <input type="checkbox" name="repeat" checked={repeat} onChange={e => setRepeat(e.target.checked)} />
            Add another
          </label>
        </div>
        {error && (
          <div className="mt-3">
            <ErrorNote error={error} />
          </div>
        )}
        {type === 'refund' && <p className="mt-2 text-xs text-ink-l2 dark:text-ink-2">
          Choose the original expense category to reduce its spending.
        </p>}
        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <span className="mr-auto text-xs text-pos-deep dark:text-pos" role="status">{count > 0 && count + ' saved'}</span>
          <button type="button" className="btn-ghost" onClick={() => setOpen(false)} disabled={saving}>{count ? 'Done' : 'Cancel'}</button>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save transaction'}</button>
        </div>
      </form>)}
      </Modal>
    </>
  );
}
