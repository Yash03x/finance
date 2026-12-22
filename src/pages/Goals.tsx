import { useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import type { GoalDerived } from '../../shared/types';
import { api, useApi, useAction } from '../api/client';
import { PageHeader, Badge, Field, Spinner, ErrorNote, EmptyState } from '../components/ui';
import { Modal } from '../components/Modal';
import { IconPlus } from '../components/icons';
import { eur, formatDate, cx } from '../lib/format';

// ---- form model --------------------------------------------------------------

interface GoalForm {
  name: string;
  target: string;
  saved: string;
  monthly_contribution: string;
  notes: string;
}

const emptyForm: GoalForm = {
  name: '',
  target: '',
  saved: '',
  monthly_contribution: '',
  notes: '',
};

function toForm(g: GoalDerived): GoalForm {
  return {
    name: g.name,
    target: String(g.target),
    saved: String(g.saved),
    monthly_contribution: String(g.monthly_contribution),
    notes: g.notes ?? '',
  };
}

function toPayload(f: GoalForm): Partial<GoalDerived> {
  return {
    name: f.name.trim(),
    target: Number(f.target) || 0,
    saved: Number(f.saved) || 0,
    monthly_contribution: Number(f.monthly_contribution) || 0,
    notes: f.notes.trim() ? f.notes.trim() : null,
  };
}

// ---- progress bar ------------------------------------------------------------

function ProgressBar({ progress }: { progress: number }) {
  const done = progress >= 1;
  const width = Math.min(100, Math.max(0, progress * 100));
  return (
    <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-surface-l3 dark:bg-surface-3">
      <div
        className={cx('h-full rounded-full transition-all', done ? 'bg-pos' : 'bg-brand')}
        style={{ width: `${width}%` }}
      />
    </div>
  );
}

// ---- small stat --------------------------------------------------------------

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="text-[13px] text-ink-l2 dark:text-ink-2">{label}</div>
      <div className="mt-0.5 text-sm font-medium tabular-nums text-ink-l1 dark:text-ink-1">{children}</div>
    </div>
  );
}

// ---- goal card ---------------------------------------------------------------

function GoalCard({
  goal,
  onEdit,
  onDelete,
}: {
  goal: GoalDerived;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const done = goal.progress >= 1;
  const pctLabel = `${Math.round(goal.progress * 100)}%`;
  return (
    <div className="panel flex flex-col">
      <div className="flex items-start justify-between gap-2">
        <h2 className="section-title">{goal.name}</h2>
        {done ? <Badge tone="green">Reached</Badge> : <Badge tone="indigo">{pctLabel}</Badge>}
      </div>

      <p className="mt-3 text-sm tabular-nums text-ink-l2 dark:text-ink-2">
        <strong className="mr-1 text-[24px] tracking-tight text-ink-l1 dark:text-ink-1">{eur(goal.saved)}</strong> of {eur(goal.target)}
      </p>

      <ProgressBar progress={goal.progress} />

      <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 pb-5">
        <Stat label="Remaining">
          {eur(goal.remaining)}
        </Stat>
        <Stat label="Monthly">{eur(goal.monthly_contribution)}</Stat>
        <Stat label="Months to goal">{goal.months_to_goal ?? '–'}</Stat>
        <Stat label="Est. completion">{goal.est_completion ? formatDate(goal.est_completion) : '–'}</Stat>
      </div>

      {goal.notes && <p className="mb-4 text-[13px] text-ink-l2 dark:text-ink-2 [overflow-wrap:anywhere]">{goal.notes}</p>}

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-hairline-light pt-3 dark:border-hairline">
        <button className="btn-outline px-3 py-1.5 text-sm" onClick={onEdit}>
          Edit
        </button>
        <button className="btn-danger px-3 py-1.5 text-sm" onClick={onDelete}>
          Delete
        </button>
      </div>
    </div>
  );
}

// ---- page --------------------------------------------------------------------

export default function Goals() {
  const { data: goals, loading, error, refetch } = useApi(() => api.goals.list(), []);

  const [status, setStatus] = useState('All goals');
  const visible = goals?.filter(g => status === 'All goals' || (status === 'Reached' ? g.progress >= 1 : g.progress < 1));
  const [editing, setEditing] = useState<GoalDerived | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<GoalForm>(emptyForm);
  const [deleting, setDeleting] = useState<GoalDerived | null>(null);

  const [createGoal, createState] = useAction((g: Partial<GoalDerived>) => api.goals.create(g));
  const [updateGoal, updateState] = useAction((id: number, g: Partial<GoalDerived>) => api.goals.update(id, g));
  const [removeGoal, removeState] = useAction((id: number) => api.goals.remove(id));

  const modalOpen = creating || editing !== null;
  const saving = createState.loading || updateState.loading;
  const saveError = creating ? createState.error : updateState.error;

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setCreating(true);
  }

  function openEdit(g: GoalDerived) {
    setCreating(false);
    setEditing(g);
    setForm(toForm(g));
  }

  function closeModal() {
    setCreating(false);
    setEditing(null);
  }

  async function handleSave() {
    const payload = toPayload(form);
    if (!payload.name) return;
    const ok = editing ? await updateGoal(editing.id, payload) : await createGoal(payload);
    if (ok) {
      closeModal();
      refetch();
    }
  }

  async function handleDelete() {
    if (!deleting) return;
    const ok = await removeGoal(deleting.id);
    if (ok) {
      setDeleting(null);
      refetch();
    }
  }

  const set =
    (k: keyof GoalForm) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div>
      <PageHeader
        title="Goals"
        subtitle="Estimated dates assume you keep saving the monthly amount."
        actions={
          <button className="btn-primary inline-flex items-center gap-1.5" onClick={openCreate}>
            <IconPlus className="h-4 w-4" />
            Add goal
          </button>
        }
      />

      {!!goals?.length && <div className="tab-strip mb-4" role="group" aria-label="Goal status">
        {['All goals', 'In progress', 'Reached'].map(label =>
          <button key={label} className="tab-link" aria-pressed={status === label} onClick={() => setStatus(label)}>{label}</button>)}
      </div>}
        {loading ? (
          <Spinner label="Loading goals…" />
        ) : error ? (
          <ErrorNote error={error} />
        ) : !goals || goals.length === 0 ? (
          <EmptyState title="No goals yet" hint="Add a savings target to start tracking progress." />
        ) : !visible?.length ? (
          <EmptyState title={status === 'Reached' ? 'No goals reached yet' : 'No goals in progress'} />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {visible.map((g) => (
              <GoalCard key={g.id} goal={g} onEdit={() => openEdit(g)} onDelete={() => setDeleting(g)} />
            ))}
          </div>
        )}

      {/* Create / edit modal */}
      <Modal open={modalOpen} onClose={closeModal} title={editing ? 'Edit goal' : 'Add goal'}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            handleSave();
          }}
        >
          <Field label="Name">
            <input
              className="input"
              value={form.name}
              onChange={set('name')}
              placeholder="e.g. Emergency fund"
              autoFocus
              required
            />
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Target (€)">
              <input
                className="input tabular-nums"
                type="number"
                step="0.01"
                inputMode="decimal"
                value={form.target}
                onChange={set('target')}
                placeholder="0.00"
              />
            </Field>
            <Field label="Saved (€)">
              <input
                className="input tabular-nums"
                type="number"
                step="0.01"
                inputMode="decimal"
                value={form.saved}
                onChange={set('saved')}
                placeholder="0.00"
              />
            </Field>
          </div>

          <Field label="Monthly contribution (€)" hint="Used to estimate months to goal and completion date.">
            <input
              className="input tabular-nums"
              type="number"
              step="0.01"
              inputMode="decimal"
              value={form.monthly_contribution}
              onChange={set('monthly_contribution')}
              placeholder="0.00"
            />
          </Field>

          <Field label="Notes">
            <textarea
              className="input min-h-[72px]"
              value={form.notes}
              onChange={set('notes')}
              placeholder="Optional"
            />
          </Field>

          {saveError && <ErrorNote error={saveError} />}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" className="btn-ghost" onClick={closeModal} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={saving || !form.name.trim()}>
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Create goal'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete confirmation */}
      <Modal open={deleting !== null} onClose={() => setDeleting(null)} title="Delete goal">
        <p className="text-sm text-ink-l2 dark:text-ink-2">
          Delete <span className="font-semibold text-ink-l1 dark:text-ink-1">{deleting?.name}</span>? This cannot be
          undone.
        </p>

        {removeState.error && (
          <div className="mt-3">
            <ErrorNote error={removeState.error} />
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button className="btn-ghost" onClick={() => setDeleting(null)} disabled={removeState.loading}>
            Cancel
          </button>
          <button className="btn-danger" onClick={handleDelete} disabled={removeState.loading}>
            {removeState.loading ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </Modal>
    </div>
  );
}
