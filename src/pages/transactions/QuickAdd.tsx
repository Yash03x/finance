import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '../../api/client';
import type { AccountWithBalance } from '../../api/client';
import type { Category } from '../../../shared/types';
import { Panel, Field, ErrorNote } from '../../components/ui';
import { IconPlus } from '../../components/icons';
import { todayISO } from '../../lib/format';

// ---------------------------------------------------------------------------
// Quick add
// ---------------------------------------------------------------------------

export function QuickAdd({
  accounts,
  categories,
  onAdded,
}: {
  accounts: AccountWithBalance[];
  categories: Category[];
  onAdded: () => void;
}) {
  const [date, setDate] = useState(todayISO());
  const [accountId, setAccountId] = useState<string>('');
  const [type, setType] = useState<'income' | 'expense'>('expense');
  const [categoryName, setCategoryName] = useState<string>('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);

  // Default the account once accounts arrive.
  useEffect(() => {
    if (!accountId && accounts.length) setAccountId(String(accounts[0].id));
  }, [accounts, accountId]);

  const catOptions = useMemo(() => categories.filter((c) => c.kind === type), [categories, type]);

  // Reset category if it no longer matches the selected type's kind.
  useEffect(() => {
    if (categoryName && !catOptions.some((c) => c.name === categoryName)) setCategoryName('');
  }, [catOptions, categoryName]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const amt = Number(amount);
    if (!accountId) {
      setError('Pick an account.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter a positive amount.');
      return;
    }
    const signed = type === 'income' ? Math.abs(amt) : -Math.abs(amt);
    setSaving(true);
    try {
      await api.transactions.create({
        date,
        account_id: Number(accountId),
        type,
        category: categoryName || null,
        description: description || null,
        amount: signed,
      });
      setAmount('');
      setDescription('');
      onAdded();
      amountRef.current?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel title="Quick add">
      <form onSubmit={submit}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7 lg:items-end">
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
          <Field label="Description" className="col-span-2 sm:col-span-1">
            <input
              className="input"
              value={description}
              placeholder="What was it?"
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          <Field label="Amount" hint="positive magnitude">
            <input
              ref={amountRef}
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
          <div className="self-end">
            <button type="submit" className="btn-primary w-full" disabled={saving}>
              <IconPlus className="h-4 w-4" />
              Add
            </button>
          </div>
        </div>
        {error && (
          <div className="mt-3">
            <ErrorNote error={error} />
          </div>
        )}
        <p className="mt-2 text-xs text-ink-l3 dark:text-ink-3">
          A refund can be entered later by editing the row to a positive expense amount.
        </p>
      </form>
    </Panel>
  );
}
