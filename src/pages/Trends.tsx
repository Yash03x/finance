import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from 'recharts';
import { api, useApi } from '../api/client';
import type { CategoryTrend, Runway } from '../api/client';
import { Panel, PageHeader, KpiCard, Spinner, ErrorNote, EmptyState } from '../components/ui';
import { InsightStrip, INSIGHT_SECTIONS } from '../components/Insights';
import { eur, formatMonth, cx } from '../lib/format';
import { useViews } from '../components/Views';
import { CHART, MONTHLY_EUR_TOOLTIP, PALETTE, REPORT_AXIS, REPORT_GRID } from '../lib/chartTheme';

export default function Trends() {
  const { view, navigation } = useViews('Trends', { categories: 'Category spending', projection: 'Balance projection' });
  const [expanded, setExpanded] = useState(false);
  const q = useApi(() => api.trends(), []);
  const runwayQ = useApi(() => api.runway(), []);
  // Momentum only — this page is about direction, so the other groups stay elsewhere.
  const insightsQ = useApi(() => api.insights('EU'), []);
  const [selected, setSelected] = useState<string[] | null>(null);

  if (q.loading && !q.data) {
    return (
      <div>
        <PageHeader title="Trends" />
        <Spinner label="Loading trends…" />
      </div>
    );
  }
  if (q.error) {
    return (
      <div>
        <PageHeader title="Trends" />
        <ErrorNote error={q.error} />
      </div>
    );
  }
  const data = q.data!;
  const { months, categories } = data;
  const colorOf = (cat: string) => PALETTE[Math.max(0, categories.findIndex((c) => c.category === cat)) % PALETTE.length];

  const sel = selected ?? categories.slice(0, 4).map((c) => c.category);
  const catByName = new Map(categories.map((c) => [c.category, c]));
  const lineData = months.map((m, i) => {
    const row: Record<string, number | string> = { month: m };
    sel.forEach((cat, index) => { row[`series${index}`] = catByName.get(cat)?.monthly[i] ?? 0; });
    return row;
  });
  const toggle = (cat: string) => {
    setSelected(sel.includes(cat) ? sel.filter((c) => c !== cat) : [...sel, cat]);
  };

  const totalSpend = categories.reduce((s, c) => s + c.total, 0);
  const rising = categories.filter((c) => c.trend === 'up').length;

  // Biggest movers: last complete month vs the trailing-3-month average before it.
  // Small categories (< €20/mo average) are noise, not movers — skipped.
  const lastIdx = months.length - 1;
  const movers =
    months.length >= 4
      ? categories
          .filter((c) => c.avg >= 20)
          .map((c) => {
            const last = c.monthly[lastIdx] ?? 0;
            const trail = c.monthly.slice(lastIdx - 3, lastIdx);
            const trailAvg = trail.reduce((a, b) => a + b, 0) / Math.max(trail.length, 1);
            return { category: c.category, last, trailAvg, delta: last - trailAvg };
          })
          .filter((m) => Math.abs(m.delta) >= 0.5)
          .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
          .slice(0, 4)
      : [];

  return (
    <div>
      <PageHeader title="Trends"
        actions={<Link className="text-link" to={view==='projection'?'/forecast/year':'/explore/lifestyle'}>
          {view==='projection'?'Plan the year ahead':'Compare everyday costs'}
        </Link>}
        subtitle={view === 'projection' ? 'Compare fixed costs alone with your typical monthly spending.'
          : `Euro spending across ${months.length} months${data.completeThrough ? ` through ${formatMonth(data.completeThrough)}` : ''}.`}
      />
      {navigation}
      {view === 'projection' ? (
        runwayQ.error ? <ErrorNote error={runwayQ.error} /> :
          runwayQ.data ? <RunwayPanel r={runwayQ.data} /> : <Spinner label="Loading projection…" />
      ) : !categories.length ? <EmptyState title="No category spending yet" /> : <div className="space-y-4">
        <div className="kpi-band">
          <KpiCard label="Tracked spending" value={eur(totalSpend)} hero sub={`In ${categories.length} categories with net spending`} />
          <KpiCard label="Top category" value={categories[0].category} sub={eur(categories[0].total)} />
          <KpiCard label="Rising categories" value={String(rising)} sub="Latest three months vs earlier months" />
        </div>

        <div className={cx('grid gap-4', movers.length > 0 && 'xl:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]')}>
          <Panel title="Spending by category"
            actions={<button className="text-link text-[13px]" onClick={() => setSelected(selected === null ? [] : null)}>
              {selected === null ? 'Clear selection' : 'Reset selection'}
            </button>}>
            {sel.length === 0 ? <EmptyState title="Choose categories to compare" /> : (
              <ResponsiveContainer width="100%" height={260}>
                <LineChart data={lineData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }} accessibilityLayer>
                  <CartesianGrid {...REPORT_GRID} vertical={false} />
                  <XAxis dataKey="month" tickFormatter={formatMonth} {...REPORT_AXIS} minTickGap={18} />
                  <YAxis tickFormatter={eur} width={78} {...REPORT_AXIS} />
                  <Tooltip {...MONTHLY_EUR_TOOLTIP} />
                  {sel.map((cat, i) => <Line key={cat} dataKey={`series${i}`} name={cat} stroke={colorOf(cat)}
                    dot={months.length === 1} strokeWidth={2} isAnimationActive={false} />)}
                </LineChart>
              </ResponsiveContainer>
            )}
            <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Chart categories">
              {categories.filter((c, i) => expanded || i < 8 || sel.includes(c.category)).map(c => {
                const on = sel.includes(c.category);
                return (
                  <button type="button" key={c.category} aria-pressed={on}
                    onClick={() => toggle(c.category)}
                    className={cx('flex min-h-[var(--target-size)] items-center gap-2 rounded-ctl border px-3 py-1 text-[13px] transition-colors [overflow-wrap:anywhere] hover:border-[var(--accent)]',
                      on ? 'border-[var(--border)] bg-[var(--soft)] font-medium' : 'border-transparent text-[var(--muted)]')}>
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full border" style={{
                      backgroundColor: on ? colorOf(c.category) : 'transparent', borderColor: on ? colorOf(c.category) : 'var(--quiet)',
                    }} />
                    {c.category}
                  </button>
                );
              })}
              {categories.length > 8 && <button className="text-link px-2 text-[13px]" aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}>{expanded ? 'Show fewer' : 'All categories'}</button>}
            </div>
          </Panel>

          {movers.length > 0 && <Panel title="Biggest changes">
            <p className="mb-2 text-[13px] text-[var(--muted)]">{formatMonth(months[lastIdx])} compared with the previous three months’ average</p>
            <ul className="divide-y divide-[var(--rule)]">
              {movers.map(m => <li key={m.category} className="flex flex-wrap items-baseline justify-between gap-2 py-4">
                <div>
                  <div className="font-medium [overflow-wrap:anywhere]">{m.category}</div>
                  <div className="mt-1 text-xs text-[var(--muted)]">{eur(m.last)} vs {eur(m.trailAvg)}</div>
                </div>
                <span className={cx('text-base font-semibold', m.delta > 0 ? 'text-neg-deep dark:text-neg' : 'text-pos-deep dark:text-pos')}>
                  {m.delta > 0 ? '+' : '−'}{eur(Math.abs(m.delta))}
                </span>
              </li>)}
            </ul>
          </Panel>}
        </div>

        <InsightStrip state={insightsQ} groups={['trend']} label={INSIGHT_SECTIONS.trend} />
        <Panel title="All categories">
          <div className="record-list">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="th">Category</th>
                  <th className="th text-right">Total</th>
                  <th className="th text-right">Monthly avg.</th>
                  <th className="th text-right">Last month</th>
                  <th className="th text-center">Trend</th>
                  <th className="th">Monthly</th>
                </tr>
              </thead>
              <tbody>
                {categories.map((c) => (
                  <tr key={c.category} className="border-b border-hairline-light last:border-0 dark:border-hairline">
                    <td className="td font-medium">{c.category}</td>
                    <td data-label="Total" className="td text-right tabular-nums">{eur(c.total)}</td>
                    <td data-label="Monthly avg." className="td text-right tabular-nums text-ink-l2 dark:text-ink-2">{eur(c.avg)}</td>
                    <td data-label="Last month" className="td text-right tabular-nums">{eur(c.last)}</td>
                    <td data-label="Trend" className="td text-center"><TrendArrow trend={c.trend} /></td>
                    <td data-label="Monthly" className="td"><div className="inline-block"><Sparkline values={c.monthly} color={colorOf(c.category)} /></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>}
    </div>
  );
}

function RunwayPanel({ r }: { r: Runway }) {
  const already = r.currentNetLiquid >= 0;
  const reaches = !already && r.monthsToZero !== null && r.monthsToZero > 0 && r.targetMonth;
  return (
    <Panel title="Projected net liquid balance" actions={<span className="text-[var(--muted)]">Current <strong className="text-[var(--ink)]">{eur(r.currentNetLiquid)}</strong></span>}>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div>
          {already ? (
            <p className="text-lg font-semibold text-pos-deep dark:text-pos">Your net liquid balance is positive or zero.</p>
          ) : reaches ? (
            <>
              <div className="microlabel">Estimated month the balance reaches €0 with fixed costs only</div>
              <div className="mt-1 text-3xl font-bold text-ink-l1 dark:text-ink-1">{formatMonth(r.targetMonth!)}</div>
              <div className="mt-1 text-sm text-ink-l2 dark:text-ink-2">
                ≈ {r.monthsToZero} months{r.monthsToZero! >= 24 ? ` (${(r.monthsToZero! / 12).toFixed(1)} yrs)` : ''} from{' '}
                {formatMonth(r.anchor)}
              </div>
            </>
          ) : (
            <p className="text-sm font-medium text-neg-deep dark:text-neg">
              The model has no projected date for reaching €0 under these assumptions.
            </p>
          )}
          <ul className="mt-4 space-y-1.5 text-sm">
            <li className="flex justify-between gap-3">
              <span className="text-ink-l2 dark:text-ink-2">Salary (median)</span>
              <span className="tabular-nums text-pos-deep dark:text-pos">{eur(r.salary)}</span>
            </li>
            <li className="flex justify-between gap-3">
              <span className="text-ink-l2 dark:text-ink-2">Fixed costs per month</span>
              <span className="tabular-nums text-neg-deep dark:text-neg">−{eur(r.fixedCosts)}</span>
            </li>
            <li className="flex justify-between gap-3">
              <span className="text-ink-l2 dark:text-ink-2">Assumed remittances</span>
              <span className="tabular-nums text-neg-deep dark:text-neg">−{eur(r.indiaAssumed)}</span>
            </li>
            <li className="flex justify-between gap-3 border-t border-hairline-light pt-1.5 dark:border-hairline">
              <span className="font-medium text-ink-l2 dark:text-ink-2">Monthly balance after fixed costs</span>
              <span className={cx('font-semibold tabular-nums', r.payoffNet >= 0 ? 'text-pos-deep dark:text-pos' : 'text-neg-deep dark:text-neg')}>
                {eur(r.payoffNet)}
              </span>
            </li>
          </ul>
          <div className="mt-3 rounded-lg border border-hairline-light bg-surface-l3/40 p-2.5 text-xs dark:border-hairline dark:bg-surface-2/40">
            <div className="flex items-center justify-between gap-3">
              <span className="text-ink-l2 dark:text-ink-2">Including {eur(r.discretionary)}/mo in variable spending</span>
              <span className={cx('font-semibold tabular-nums', r.realisticNet >= 0 ? 'text-pos-deep dark:text-pos' : 'text-neg-deep dark:text-neg')}>
                {r.realisticNet >= 0 ? '' : '−'}{eur(Math.abs(r.realisticNet))}/mo
              </span>
            </div>
            <div className="mt-1 text-ink-l3 dark:text-ink-3">
              {already ? 'Net liquid balance is nonnegative.' : r.realisticTargetMonth ? (
                <>With typical spending the balance reaches €0 by <span className="font-medium text-ink-l2 dark:text-ink-2">{formatMonth(r.realisticTargetMonth)}</span>.</>
              ) : (
                <>With typical spending there is no projected date for reaching €0.</>
              )}
            </div>
          </div>
          {r.fixedItems.length > 0 && (
            <details className="mt-3 text-xs text-ink-l3 dark:text-ink-3">
              <summary className="cursor-pointer select-none hover:text-ink-l2 dark:hover:text-ink-2">
                What counts as fixed costs ({r.fixedItems.length})
              </summary>
              <ul className="mt-2 space-y-1">
                {r.fixedItems.map((i) => (
                  <li key={i.label} className="flex justify-between gap-3">
                    <span className="truncate">{i.label}</span>
                    <span className="tabular-nums">{eur(i.amount)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
        <div className="lg:col-span-2">
          {r.projection.length > 1 ? (
            <ResponsiveContainer width="100%" height={304}>
              <AreaChart accessibilityLayer data={r.projection} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                <defs>
                  <linearGradient id="rw" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={CHART.accent} stopOpacity={0.3} />
                    <stop offset="95%" stopColor={CHART.accent} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid {...REPORT_GRID} />
                <XAxis dataKey="month" tickFormatter={formatMonth} {...REPORT_AXIS} />
                <YAxis tickFormatter={eur} width={82} {...REPORT_AXIS} />
                <Tooltip {...MONTHLY_EUR_TOOLTIP} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <ReferenceLine y={0} stroke={CHART.pos} strokeDasharray="4 4" />
                <Area dataKey="best" name="Fixed costs only" stroke={CHART.accent} isAnimationActive={false} strokeWidth={2} fill="url(#rw)" />
                <Area dataKey="real" name="With typical spending" stroke={CHART.neg} isAnimationActive={false} strokeWidth={2} strokeDasharray="5 3" fill="none" />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <EmptyState title="No projection to display" />
          )}
        </div>
      </div>

      <div className="mt-5 border-t border-hairline-light pt-4 dark:border-hairline">
        <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2">
          <span className="microlabel">Card and loan payoff</span>
          {r.fullyDebtFreeMonth && (
            <span className="text-sm text-ink-l2 dark:text-ink-2">
              Estimated payoff{' '}
              <span className="font-bold text-ink-l1 dark:text-ink-1">{formatMonth(r.fullyDebtFreeMonth)}</span>
              {r.monthsToDebtFree != null && <span className="text-ink-l3 dark:text-ink-3"> · ≈{r.monthsToDebtFree} mo</span>}
            </span>
          )}
        </div>
        <div className="record-list">
          <table className="w-full text-sm">
            <tbody>
              <tr className="border-b border-hairline-light dark:border-hairline">
                <td className="py-1.5 pr-3">Credit cards</td>
                <td data-label="Owed" className="py-1.5 pr-3 text-right tabular-nums text-neg-deep dark:text-neg">{eur(r.cardDebt)}</td>
                <td data-label="Est. payoff" className="py-1.5 text-right text-ink-l2 dark:text-ink-2">
                  {r.cardClearMonth ? <>clears {formatMonth(r.cardClearMonth)} <span className="text-ink-l3 dark:text-ink-3">· from surplus</span></> : '—'}
                </td>
              </tr>
              {r.bnplLoans.map((l) => (
                <tr key={l.label} className="border-b border-hairline-light dark:border-hairline">
                  <td className="py-1.5 pr-3">
                    {l.label} <span className="text-ink-l3 dark:text-ink-3">· {eur(l.monthly)}/mo · {l.via}</span>
                  </td>
                  <td data-label="Owed" className="py-1.5 pr-3 text-right tabular-nums text-neg-deep dark:text-neg">{eur(l.outstanding)}</td>
                  <td data-label="Est. payoff" className="py-1.5 text-right text-ink-l2 dark:text-ink-2">
                    {formatMonth(l.payoffMonth)} <span className="text-ink-l3 dark:text-ink-3">· {l.monthsLeft} left</span>
                  </td>
                </tr>
              ))}
              <tr>
                <td className="py-1.5 pr-3 font-semibold text-ink-l1 dark:text-ink-1">Total debt today</td>
                <td data-label="Owed" className="py-1.5 pr-3 text-right font-semibold tabular-nums text-neg-deep dark:text-neg">{eur(r.totalDebtToday)}</td>
                <td data-label="Est. payoff" className="py-1.5 text-right font-medium text-ink-l1 dark:text-ink-1">
                  {r.fullyDebtFreeMonth ? <>{formatMonth(r.fullyDebtFreeMonth)}</> : '—'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-ink-l3 dark:text-ink-3">
          The chart uses the net liquid balance. The table shows outstanding card and loan balances separately.
          Payoff dates are estimates based on the recorded payments and projected surplus.
        </p>
      </div>

      <p className="mt-4 text-xs text-ink-l3 dark:text-ink-3">
        <span className="text-ink-l2 dark:text-ink-2">Fixed costs only</span> (solid line) subtracts fixed bills and
        assumed remittances of {eur(r.indiaAssumed)}/mo from median salary.{' '}
        <span className="text-ink-l2 dark:text-ink-2">Typical spending</span> (dashed) includes typical variable spending
        of {eur(r.discretionary)}/mo.
      </p>
    </Panel>
  );
}

function TrendArrow({ trend }: { trend: CategoryTrend['trend'] }) {
  if (trend === 'up') return <span className="text-neg-deep dark:text-neg" title="rising">↑</span>;
  if (trend === 'down') return <span className="text-pos-deep dark:text-pos" title="falling">↓</span>;
  return <span className="text-ink-l3 dark:text-ink-3" title="steady">→</span>;
}

function Sparkline({ values, color }: { values: number[]; color: string }) {
  const max = Math.max(1, ...values);
  return (
    <div className="flex h-8 items-end gap-[2px]">
      {values.map((v, i) => (
        <div
          key={i}
          className="w-[6px] rounded-sm"
          style={{ height: `${Math.max(2, (v / max) * 100)}%`, backgroundColor: v > 0 ? color : 'transparent', opacity: 0.85 }}
          title={eur(v)}
        />
      ))}
    </div>
  );
}
