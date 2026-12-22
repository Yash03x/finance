import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  LineChart,
  Line,
  Legend,
} from 'recharts';
import { api, useApi, useAction } from '../api/client';
import type { RemittanceDerived } from '../../shared/types';
import { remittanceKpis } from '../../shared/calc';
import {
  Panel,
  PageHeader,
  KpiCard,
  Badge,
  Field,
  Spinner,
  ErrorNote,
  EmptyState,
} from '../components/ui';
import { Modal } from '../components/Modal';
import { useViews } from '../components/Views';
import { IconPlus } from '../components/icons';
import { eur, inr, num, pct, formatDate, formatMonth, todayISO, cx } from '../lib/format';
import { CHART, CHART_CURSOR, CHART_TICK, CHART_TOOLTIP } from '../lib/chartTheme';

// ---- local form state -------------------------------------------------------

interface FormState {
  date: string;
  eur_sent: string;
  fee: string;
  fee_unknown: boolean;
  inr_received: string;
  mid_market_rate: string;
  notes: string;
}

const EMPTY_FORM: FormState = {
  date: todayISO(),
  eur_sent: '',
  fee: '',
  fee_unknown: false,
  inr_received: '',
  mid_market_rate: '',
  notes: '',
};

function toForm(r: RemittanceDerived): FormState {
  return {
    date: r.date,
    eur_sent: String((r.unallocated_eur_cost ?? 0) > 0 ? r.unallocated_eur_cost : r.eur_sent),
    fee: String(r.fee),
    fee_unknown: (r.unallocated_eur_cost ?? 0) > 0,
    inr_received: String(r.inr_received),
    mid_market_rate: r.mid_market_rate === null ? '' : String(r.mid_market_rate),
    notes: r.notes ?? '',
  };
}

/** Parse a de-DE-or-plain numeric string; returns NaN when empty/invalid. */
function parseNum(s: string): number {
  const t = s.trim().replace(/\s/g, '');
  if (t === '') return NaN;
  // Accept both "1234.56" and "1234,56".
  const normalized = t.includes(',') && !t.includes('.') ? t.replace(',', '.') : t;
  return Number(normalized);
}

// ---- markup cell ------------------------------------------------------------

/**
 * markup_vs_mid is a fraction: positive => effective rate fell SHORT of mid
 * (you lost value), so render RED; negative => you beat mid, render green.
 */
function MarkupCell({ value }: { value: number | null }) {
  if (value === null || Number.isNaN(value)) {
    return <span className="text-ink-l3 dark:text-ink-3">–</span>;
  }
  const lost = value > 0;
  return (
    <span
      className={cx(
        'tabular-nums',
        lost ? 'text-neg-deep dark:text-neg' : 'text-pos-deep dark:text-pos',
      )}
    >
      {value > 0 ? '+' : ''}
      {pct(value)}
    </span>
  );
}

// ---- live derived-rate preview inside the modal -----------------------------

function RatePreview({ form }: { form: FormState }) {
  const eur_sent = parseNum(form.eur_sent);
  const fee = form.fee_unknown || form.fee.trim() === '' ? 0 : parseNum(form.fee);
  const inr_received = parseNum(form.inr_received);
  const midRaw = form.mid_market_rate.trim();
  const mid = midRaw === '' ? null : parseNum(midRaw);

  const totalCost = Number.isFinite(eur_sent) && Number.isFinite(fee) ? eur_sent + fee : NaN;
  const effective =
    Number.isFinite(inr_received) && Number.isFinite(totalCost) && totalCost > 0
      ? inr_received / totalCost
      : NaN;
  const markup =
    mid !== null && Number.isFinite(mid) && mid > 0 && Number.isFinite(effective)
      ? (mid - effective) / mid
      : null;

  if (!Number.isFinite(effective)) return null;

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-ctl bg-surface-l3 px-3 py-2 text-xs dark:bg-surface-2">
      <span className="text-ink-l2 dark:text-ink-2">Effective rate</span>
      <Badge tone="indigo">{num(effective, 2)} INR/EUR</Badge>
      {markup !== null && (
        <>
          <span className="text-ink-l2 dark:text-ink-2">· Markup vs mid</span>
          <Badge tone={markup > 0 ? 'red' : 'green'}>
            {markup > 0 ? '+' : ''}
            {pct(markup)}
          </Badge>
        </>
      )}
    </div>
  );
}

export default function Remittances() {
  const { view, navigation } = useViews('Remittances', { transfers: 'Transfers', rates: 'Rates & fees' });
  const { data, loading, error, refetch } = useApi(() => api.remittances.list(), []);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RemittanceDerived | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const [createRun, createState] = useAction(api.remittances.create);
  const [updateRun, updateState] = useAction(api.remittances.update);
  const [removeRun, removeState] = useAction(api.remittances.remove);
  const saving = createState.loading || updateState.loading;

  const rows = data?.rows ?? [];
  const [midOpen, setMidOpen] = useState(false);
  const missingMid = useMemo(() => rows.filter((r) => r.mid_market_rate === null).length, [rows]);
  const kpis = useMemo(() => remittanceKpis(rows, todayISO()), [rows]);

  // Chart: effective rate vs mid-market rate over time (chronological).
  const chartData = useMemo(
    () =>
      [...rows]
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
        .map((r) => ({
          date: formatDate(r.date),
          effective: r.effective_rate,
          mid: r.mid_market_rate,
        })),
    [rows],
  );

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(r: RemittanceDerived) {
    setEditing(r);
    setForm(toForm(r));
    setFormError(null);
    setModalOpen(true);
  }

  function closeModal() {
    setModalOpen(false);
    setEditing(null);
    setFormError(null);
  }

  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    const eur_sent = parseNum(form.eur_sent);
    const fee = form.fee_unknown || form.fee.trim() === '' ? 0 : parseNum(form.fee);
    const inr_received = parseNum(form.inr_received);
    const midRaw = form.mid_market_rate.trim();
    const mid_market_rate = midRaw === '' ? null : parseNum(midRaw);

    if (!form.date) {
      setFormError('Please enter a date.');
      return;
    }
    if (!Number.isFinite(eur_sent) || eur_sent <= 0) {
      setFormError('EUR sent must be a positive number.');
      return;
    }
    if (!Number.isFinite(fee) || fee < 0) {
      setFormError('Fee must be zero or a positive number.');
      return;
    }
    if (!Number.isFinite(inr_received) || inr_received <= 0) {
      setFormError('INR received must be a positive number.');
      return;
    }
    if (mid_market_rate !== null && (!Number.isFinite(mid_market_rate) || mid_market_rate <= 0)) {
      setFormError('Mid-market rate must be a positive number, or left blank.');
      return;
    }

    const payload: Partial<RemittanceDerived> = {
      date: form.date,
      eur_sent: form.fee_unknown ? 0 : eur_sent,
      fee,
      unallocated_eur_cost: form.fee_unknown ? eur_sent : 0,
      inr_received,
      mid_market_rate,
      notes: form.notes.trim() === '' ? null : form.notes.trim(),
    };

    const ok = editing ? await updateRun(editing.id, payload) : await createRun(payload);

    if (ok) {
      closeModal();
      refetch();
    }
  }

  async function onDelete(r: RemittanceDerived) {
    if (!window.confirm(`Delete the remittance from ${formatDate(r.date)}?`)) return;
    const ok = await removeRun(r.id);
    if (ok) refetch();
  }

  return (
    <div>
      <PageHeader
        title="Remittances"
        subtitle="Track euro transfers to India and compare the rates you received."
        actions={
          <>
            <button className="btn-outline" onClick={() => setMidOpen(true)}>
              Enter market rates{missingMid > 0 ? ` (${missingMid})` : ''}
            </button>
            <button className="btn-primary flex items-center gap-1.5" onClick={openAdd}>
              <IconPlus className="h-4 w-4" />
              Add remittance
            </button>
          </>
        }
      />

      {loading && <Spinner label="Loading remittances…" />}
      {error && <ErrorNote error={error} />}

      {!loading && !error && data && (
        <div className="space-y-4">
          <div className="kpi-band">
            <KpiCard
              hero label="Blended effective rate"
              value={data.blended_rate === null ? '–' : `${num(data.blended_rate, 2)}`}
              sub="INR per euro, after fees"
            />
            <KpiCard
              label="Total EUR cost"
              value={eur(data.total_eur_cost)}
              sub="EUR sent + fees"
            />
            <KpiCard
              label="Total INR received"
              value={inr(data.total_inr)}
              sub="Across all transfers"
              tone="pos"
            />
          </div>

          {navigation}
          {kpis.unallocatedCount > 0 && (
            <p className="rounded-ctl bg-surface-l3 px-4 py-3 text-sm text-ink-l2 dark:bg-surface-2 dark:text-ink-2">
              Fee breakdown pending for {kpis.unallocatedCount} {kpis.unallocatedCount === 1 ? 'transfer' : 'transfers'} totaling {eur(kpis.unallocatedEurCost)}.
              {' '}Total cost and effective rates include this money. Principal and fee figures below include only known amounts.
            </p>
          )}
          {view === 'rates' && <>
            <div className="kpi-band">
              <KpiCard label={kpis.unallocatedCount ? 'Known principal' : 'All-time sent'} value={eur(kpis.allTimeSent)} sub="EUR sent, before fees" />
              <KpiCard
                label={kpis.unallocatedCount ? 'Known fees' : 'All-time fees'}
                value={eur(kpis.allTimeFees)}
                sub={kpis.feePerThousand !== null ? `${eur(kpis.feePerThousand)} per €1.000 sent` : undefined}
                tone="neg"
              />
              <KpiCard
                label={`${kpis.unallocatedCount ? 'Known principal in' : 'Sent in'} ${todayISO().slice(0, 4)}`}
                value={eur(kpis.yearSent)}
                sub={kpis.yearRunRate !== null ? `≈ ${eur(kpis.yearRunRate)}/month on average` : 'nothing sent yet this year'}
              />
              <KpiCard
                label="Cost vs mid-market"
                value={kpis.lostVsMidCount > 0 ? eur(kpis.lostVsMid) : '–'}
                sub={
                  kpis.lostVsMidCount > 0
                    ? `across ${kpis.lostVsMidCount} ${kpis.lostVsMidCount === 1 ? 'transfer' : 'transfers'} with a mid rate`
                    : 'Enter market rates to compare'
                }
                tone={kpis.lostVsMidCount > 0 ? 'neg' : 'neutral'}
              />
            </div>

            <div className="grid gap-4 xl:grid-cols-2">
              {kpis.monthly.length > 0 && (
                <Panel title={kpis.unallocatedCount ? 'Known principal by month' : 'Euros sent by month'}>
                  <ResponsiveContainer width="100%" height={256}>
                    <BarChart data={kpis.monthly} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} accessibilityLayer>
                      <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} vertical={false} />
                      <XAxis dataKey="month" tickFormatter={formatMonth} tick={CHART_TICK} tickLine={false}
                        minTickGap={18} axisLine={{ stroke: CHART.grid }} />
                      <YAxis tick={CHART_TICK} tickLine={false} axisLine={false} width={56} />
                      <Tooltip formatter={(v: number | string) => [eur(Number(v)), 'Sent']}
                        labelFormatter={m => formatMonth(String(m))} contentStyle={CHART_TOOLTIP} cursor={CHART_CURSOR} />
                      <Bar dataKey="sent" fill={CHART.accent} radius={[3, 3, 0, 0]} maxBarSize={56} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </Panel>
              )}
              {chartData.length > 0 && (
                <Panel title="Rupees per euro">
                  <ResponsiveContainer width="100%" height={256}>
                    <LineChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} accessibilityLayer>
                      <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} vertical={false} />
                      <XAxis dataKey="date" tick={CHART_TICK} tickLine={false} minTickGap={18} axisLine={{ stroke: CHART.grid }} />
                      <YAxis tick={CHART_TICK} tickLine={false} axisLine={false} width={48} domain={['auto', 'auto']} />
                      <Tooltip formatter={(value: number | string) => num(Number(value), 2)} contentStyle={CHART_TOOLTIP} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Line dataKey="effective" name="Effective" stroke={CHART.accent} strokeWidth={2}
                        isAnimationActive={false} dot={{ r: 3 }} />
                      {missingMid < rows.length && <Line dataKey="mid" name="Mid-market" stroke={CHART.transfer}
                        strokeWidth={2} strokeDasharray="4 4" isAnimationActive={false} dot={{ r: 3 }} />}
                    </LineChart>
                  </ResponsiveContainer>
                </Panel>
              )}
            </div>
            <p className="text-[13px] leading-relaxed text-[var(--muted)]">
              The effective rate is rupees received divided by total euros paid, including fees.
              A positive markup means you received fewer rupees than the mid-market rate.
            </p>
          </>}

          {view === 'transfers' && <Panel title="All transfers">
            {rows.length === 0 ? (
              <EmptyState
                title="No remittances yet"
                hint="Add your first EUR → INR transfer to start tracking effective rates."
              />
            ) : (
              <div className="record-list">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className="th">Date & notes</th>
                      <th className="th text-right">Total paid</th>
                      <th className="th text-right">Received</th>
                      <th className="th text-right">Effective rate</th>
                      <th className="th text-right">Mid-market</th>
                      <th className="th text-right">Markup</th>
                      <th className="th text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(r => (
                      <tr key={r.id} className="tr-hover">
                        <td className="td">
                          <div className="font-medium">{formatDate(r.date)}</div>
                          {r.notes && <div className="mt-1 max-w-xs text-xs text-[var(--muted)]">{r.notes}</div>}
                        </td>
                        <td className="td text-right" data-label="Total paid">
                          <strong className="font-semibold">{eur(r.total_eur_cost)}</strong>
                          <div className="mt-1 text-xs text-[var(--muted)]">
                            {(r.unallocated_eur_cost ?? 0) > 0 ? 'Fee unknown' : `${eur(r.eur_sent)} + ${eur(r.fee)} fee`}
                          </div>
                        </td>
                        <td className="td text-right font-medium text-pos-deep dark:text-pos" data-label="Received">{inr(r.inr_received)}</td>
                        <td className="td text-right" data-label="Effective rate">{num(r.effective_rate, 2)}</td>
                        <td className="td text-right" data-label="Mid-market">{num(r.mid_market_rate, 2)}</td>
                        <td className="td text-right" data-label="Markup"><MarkupCell value={r.markup_vs_mid} /></td>
                        <td className="td text-right">
                          <div className="flex justify-end gap-1">
                            <button className="btn-ghost px-2" aria-label={`Edit transfer on ${formatDate(r.date)}`} onClick={() => openEdit(r)}>Edit</button>
                            <button className="btn-ghost px-2 text-[var(--spending)]" aria-label={`Delete transfer on ${formatDate(r.date)}`}
                              onClick={() => onDelete(r)} disabled={removeState.loading}>Delete</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {removeState.error && (
              <div className="mt-3">
                <ErrorNote error={removeState.error} />
              </div>
            )}
          </Panel>}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={closeModal}
        title={editing ? 'Edit remittance' : 'Add remittance'}
      >
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="rounded-ctl border border-warn/30 bg-warn-dim px-3 py-2 text-xs text-warn-deep dark:text-warn">
            Enter the mid-market rate manually — this app stays offline and never fetches exchange
            rates.
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Date">
              <input
                type="date"
                className="input"
                value={form.date}
                onChange={(e) => setField('date', e.target.value)}
                required
              />
            </Field>
            <Field label={form.fee_unknown ? 'Total EUR cost' : 'EUR sent'} hint={form.fee_unknown ? 'Full debit, including any fee.' : 'Amount debited before fees.'}>
              <input
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                className="input"
                value={form.eur_sent}
                onChange={(e) => setField('eur_sent', e.target.value)}
                placeholder="1000.00"
                required
              />
            </Field>
            <Field label="Fee (EUR)" hint={form.fee_unknown ? 'Not shown; included in total cost.' : 'Transfer fee. Leave blank for 0.'}>
              <input
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                className="input"
                value={form.fee}
                onChange={(e) => setField('fee', e.target.value)}
                disabled={form.fee_unknown}
                placeholder="0.00"
              />
            </Field>
            <Field label="INR received" hint="Amount that landed in India.">
              <input
                type="number"
                step="1"
                min="0"
                inputMode="decimal"
                className="input"
                value={form.inr_received}
                onChange={(e) => setField('inr_received', e.target.value)}
                placeholder="90000"
                required
              />
            </Field>
            <Field label="Mid-market rate (optional)" hint="INR per EUR at the time of transfer.">
              <input
                type="number"
                step="0.0001"
                min="0"
                inputMode="decimal"
                className="input"
                value={form.mid_market_rate}
                onChange={(e) => setField('mid_market_rate', e.target.value)}
                placeholder="91.50"
              />
            </Field>
          </div>

          <label className="flex items-center gap-2 text-sm text-ink-l2 dark:text-ink-2">
            <input type="checkbox" checked={form.fee_unknown} onChange={(e) => setField('fee_unknown', e.target.checked)} />
            Fee breakdown unavailable — record the total cost
          </label>

          <Field label="Notes">
            <input
              type="text"
              className="input"
              value={form.notes}
              onChange={(e) => setField('notes', e.target.value)}
              placeholder="Optional transfer reference"
            />
          </Field>

          {/* Live preview of derived effective rate */}
          <RatePreview form={form} />

          <p className="text-xs text-ink-l3 dark:text-ink-3">
            Effective rate = INR received ÷ (EUR sent + fee). Markup vs mid = shortfall of your
            effective rate against the mid-market rate.
          </p>

          {(formError || createState.error || updateState.error) && (
            <ErrorNote error={formError ?? createState.error ?? updateState.error ?? ''} />
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" className="btn-ghost" onClick={closeModal} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Add remittance'}
            </button>
          </div>
        </form>
      </Modal>

      {midOpen && (
        <MidRatesModal missing={missingMid} onClose={() => setMidOpen(false)} onFilled={refetch} />
      )}
    </div>
  );
}

// ---- mid-market rate backfill ------------------------------------------------

/**
 * Pull {date, rate} pairs out of pasted text. Tolerant of the ECB SDW CSV
 * export: any line containing a YYYY-MM-DD date and a positive number counts;
 * everything else (headers, series keys, monthly aggregates) is skipped.
 */
function parseRateLines(text: string): { date: string; rate: number }[] {
  const byDate = new Map<string, number>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const dm = /(\d{4}-\d{2}-\d{2})/.exec(line);
    if (!dm) continue;
    let rate = NaN;
    for (const field of line.split(/[,;\t]/)) {
      const f = field.trim().replace(/^"+|"+$/g, '');
      if (f === '' || f.includes(dm[1])) continue;
      const n = Number(f);
      if (Number.isFinite(n) && n > 0) rate = n; // last numeric field on the line wins
    }
    if (Number.isFinite(rate)) byDate.set(dm[1], rate);
  }
  return [...byDate.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([date, rate]) => ({ date, rate }));
}

function MidRatesModal({
  missing,
  onClose,
  onFilled,
}: {
  missing: number;
  onClose: () => void;
  onFilled: () => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ updated: number; missing: number } | null>(null);
  const parsed = useMemo(() => parseRateLines(text), [text]);

  async function apply() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.remittances.fillMidRates(parsed);
      setResult(res);
      onFilled();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Enter market rates">
      <div className="space-y-4">
        <p className="text-xs text-ink-l2 dark:text-ink-2">
          Remittances without a mid-market rate get the rate on their date, or the nearest prior
          date within 7 days (weekends/holidays have no fixing). Rates you entered by hand are
          never overwritten.
        </p>
        <Field
          label="ECB EUR/INR rates"
          hint="Paste ECB EUR/INR CSV: date,rate per line — supports the ECB SDW CSV export format: lines containing a date and a number are parsed, the rest is skipped."
        >
          <textarea
            className="input h-40 font-mono text-[11px]"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={'2025-01-02,90.000\n2025-01-03,90.250\n…'}
            autoFocus
          />
        </Field>
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-l2 dark:text-ink-2">
          <Badge tone={parsed.length > 0 ? 'indigo' : 'slate'}>
            {parsed.length} {parsed.length === 1 ? 'rate' : 'rates'} parsed
          </Badge>
          <span>·</span>
          <span>
            {missing} {missing === 1 ? 'remittance is' : 'remittances are'} missing a mid-market rate
          </span>
        </div>
        {error && <ErrorNote error={error} />}
        {result && (
          <div className="rounded-ctl border border-pos/35 bg-pos-dim px-3 py-2 text-xs text-pos-deep dark:text-pos">
            Filled {result.updated} {result.updated === 1 ? 'remittance' : 'remittances'}
            {result.missing > 0 ? ` — ${result.missing} still missing (no rate within the 7 days before the send)` : ''}.
          </div>
        )}
        <div className="flex items-center justify-end gap-2 pt-1">
          <button type="button" className="btn-ghost" onClick={onClose} disabled={busy}>
            {result ? 'Close' : 'Cancel'}
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={apply}
            disabled={busy || parsed.length === 0}
          >
            {busy ? 'Filling…' : 'Apply'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
