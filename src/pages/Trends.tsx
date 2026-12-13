import { useState } from 'react';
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
import { MONTHLY_EUR_TOOLTIP, PALETTE, REPORT_AXIS, REPORT_GRID } from '../lib/chartTheme';

export default function Trends() {
  const q = useApi(() => api.trends(), []);
  const runwayQ = useApi(() => api.runway(), []);
  // Momentum only — this page is about direction, so the other groups stay elsewhere.
  const insightsQ = useApi(() => api.insights('EU'), []);
  const [selected, setSelected] = useState<string[] | null>(null);

  if (q.loading && !q.data) {
    return (
      <div>
        <PageHeader title="Trends" />
        <Spinner label="Crunching trends…" />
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
    for (const cat of sel) row[cat] = catByName.get(cat)?.monthly[i] ?? 0;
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
      <PageHeader
        title="Trends"
        subtitle={`Spending trends across ${months.length} months${data.completeThrough ? `, through ${formatMonth(data.completeThrough)}` : ''}.`}
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Total tracked spend" value={eur(totalSpend)} tone="neg" sub={`across ${months.length} months`} />
        <KpiCard label="Categories tracked" value={String(categories.length)} />
        <KpiCard
          label="Top category"
          value={categories[0]?.category ?? '–'}
          sub={categories[0] ? `${eur(categories[0].total)} all-time` : undefined}
        />
        <KpiCard label="Rising categories" value={String(rising)} sub="spending trending up" />
      </div>

      {runwayQ.data && (
        <div className="mb-4">
          <RunwayPanel r={runwayQ.data} />
        </div>
      )}

      {movers.length > 0 && (
        <div className="mb-4">
          <div className="microlabel mb-2">Biggest movers — {formatMonth(months[lastIdx])} vs trailing 3-mo avg</div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {movers.map((m) => (
              <div key={m.category} className="card relative z-[1] p-3">
                <div className="truncate text-[12.5px] font-medium text-ink-l1 dark:text-ink-1" title={m.category}>
                  {m.category}
                </div>
                <div
                  className={cx(
                    'mt-1 text-[17px] font-semibold tabular-nums',
                    m.delta > 0 ? 'text-neg-deep dark:text-neg' : 'text-pos-deep dark:text-pos',
                  )}
                >
                  {m.delta > 0 ? '+' : '−'}{eur(Math.abs(m.delta))}
                </div>
                <div className="mt-0.5 text-[10.5px] text-ink-l3 dark:text-ink-3">
                  {eur(m.last)} vs {eur(m.trailAvg)} 3-mo avg
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mb-4 empty:hidden">
        <InsightStrip state={insightsQ} groups={['trend']} label={INSIGHT_SECTIONS.trend} />
      </div>

      <Panel title="Spending by category over time">
        <div className="mb-3 flex flex-wrap gap-1.5">
          {categories.slice(0, 12).map((c) => {
            const on = sel.includes(c.category);
            return (
              <button
                key={c.category}
                onClick={() => toggle(c.category)}
                className={cx('badge transition-colors', on ? 'text-white' : 'bg-surface-l3 text-ink-l2 dark:bg-surface-2 dark:text-ink-2')}
                style={on ? { backgroundColor: colorOf(c.category) } : undefined}
              >
                {c.category}
              </button>
            );
          })}
        </div>
        {sel.length === 0 ? (
          <EmptyState title="Pick a category above" />
        ) : (
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={lineData} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
              <CartesianGrid {...REPORT_GRID} />
              <XAxis dataKey="month" tickFormatter={formatMonth} {...REPORT_AXIS} />
              <YAxis tickFormatter={eur} width={72} {...REPORT_AXIS} />
              <Tooltip {...MONTHLY_EUR_TOOLTIP} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {sel.map((cat) => (
                <Line key={cat} dataKey={cat} name={cat} stroke={colorOf(cat)} dot={false} strokeWidth={2} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        )}
      </Panel>

      <div className="mt-4">
        <Panel title="All categories">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px]">
              <thead>
                <tr>
                  <th className="th">Category</th>
                  <th className="th text-right">Total</th>
                  <th className="th text-right">Avg / mo</th>
                  <th className="th text-right">Last mo</th>
                  <th className="th text-center">Trend</th>
                  <th className="th">Monthly</th>
                </tr>
              </thead>
              <tbody>
                {categories.map((c) => (
                  <tr key={c.category} className="border-b border-hairline-light last:border-0 dark:border-hairline">
                    <td className="td font-medium">{c.category}</td>
                    <td className="td text-right tabular-nums">{eur(c.total)}</td>
                    <td className="td text-right tabular-nums text-ink-l2 dark:text-ink-2">{eur(c.avg)}</td>
                    <td className="td text-right tabular-nums">{eur(c.last)}</td>
                    <td className="td text-center"><TrendArrow trend={c.trend} /></td>
                    <td className="td"><Sparkline values={c.monthly} color={colorOf(c.category)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </div>
  );
}

function RunwayPanel({ r }: { r: Runway }) {
  const already = r.currentNetLiquid >= 0;
  const reaches = !already && r.monthsToZero !== null && r.monthsToZero > 0 && r.targetMonth;
  return (
    <Panel title="Projected net liquid balance">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div>
          {already ? (
            <p className="text-lg font-semibold text-pos-deep dark:text-pos">The net liquid balance is already at or above €0.</p>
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
            <li className="flex justify-between">
              <span className="text-ink-l2 dark:text-ink-2">Salary (median)</span>
              <span className="tabular-nums text-pos-deep dark:text-pos">{eur(r.salary)}</span>
            </li>
            <li className="flex justify-between">
              <span className="text-ink-l2 dark:text-ink-2">− Fixed costs / mo</span>
              <span className="tabular-nums text-neg-deep dark:text-neg">−{eur(r.fixedCosts)}</span>
            </li>
            <li className="flex justify-between">
              <span className="text-ink-l2 dark:text-ink-2">− Assumed remittances</span>
              <span className="tabular-nums text-neg-deep dark:text-neg">−{eur(r.indiaAssumed)}</span>
            </li>
            <li className="flex justify-between border-t border-hairline-light pt-1.5 dark:border-hairline">
              <span className="font-medium text-ink-l2 dark:text-ink-2">Monthly surplus after fixed costs</span>
              <span className={cx('font-semibold tabular-nums', r.payoffNet >= 0 ? 'text-pos-deep dark:text-pos' : 'text-neg-deep dark:text-neg')}>
                {eur(r.payoffNet)}
              </span>
            </li>
          </ul>
          <div className="mt-3 rounded-lg border border-hairline-light bg-surface-l3/40 p-2.5 text-xs dark:border-hairline dark:bg-surface-2/40">
            <div className="flex items-center justify-between">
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
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={r.projection} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                <defs>
                  <linearGradient id="rw" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#C9A96D" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#C9A96D" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid {...REPORT_GRID} />
                <XAxis dataKey="month" tickFormatter={formatMonth} {...REPORT_AXIS} />
                <YAxis tickFormatter={eur} width={72} {...REPORT_AXIS} />
                <Tooltip {...MONTHLY_EUR_TOOLTIP} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <ReferenceLine y={0} stroke="#5BC98A" strokeDasharray="4 4" />
                <Area dataKey="best" name="Best case (fixed costs only)" stroke="#C9A96D" strokeWidth={2} fill="url(#rw)" />
                <Area dataKey="real" name="Realistic (with spending)" stroke="#E0725C" strokeWidth={2} strokeDasharray="5 3" fill="none" />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <EmptyState title="No projection to display" />
          )}
        </div>
      </div>

      <div className="mt-5 border-t border-hairline-light pt-4 dark:border-hairline">
        <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2">
          <span className="microlabel">Full debt payoff — cards + loans</span>
          {r.fullyDebtFreeMonth && (
            <span className="text-sm text-ink-l2 dark:text-ink-2">
              Everything gone by{' '}
              <span className="font-bold text-ink-l1 dark:text-ink-1">{formatMonth(r.fullyDebtFreeMonth)}</span>
              {r.monthsToDebtFree != null && <span className="text-ink-l3 dark:text-ink-3"> · ≈{r.monthsToDebtFree} mo</span>}
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[440px] text-sm">
            <tbody>
              <tr className="border-b border-hairline-light dark:border-hairline">
                <td className="py-1.5 pr-3">Credit cards</td>
                <td className="py-1.5 pr-3 text-right tabular-nums text-neg-deep dark:text-neg">{eur(r.cardDebt)}</td>
                <td className="py-1.5 text-right text-ink-l2 dark:text-ink-2">
                  {r.cardClearMonth ? <>clears {formatMonth(r.cardClearMonth)} <span className="text-ink-l3 dark:text-ink-3">· from surplus</span></> : '—'}
                </td>
              </tr>
              {r.bnplLoans.map((l) => (
                <tr key={l.label} className="border-b border-hairline-light dark:border-hairline">
                  <td className="py-1.5 pr-3">
                    {l.label} <span className="text-ink-l3 dark:text-ink-3">· {eur(l.monthly)}/mo · {l.via}</span>
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums text-neg-deep dark:text-neg">{eur(l.outstanding)}</td>
                  <td className="py-1.5 text-right text-ink-l2 dark:text-ink-2">
                    done {formatMonth(l.payoffMonth)} <span className="text-ink-l3 dark:text-ink-3">· {l.monthsLeft} left</span>
                  </td>
                </tr>
              ))}
              <tr>
                <td className="py-1.5 pr-3 font-semibold text-ink-l1 dark:text-ink-1">Total debt today</td>
                <td className="py-1.5 pr-3 text-right font-semibold tabular-nums text-neg-deep dark:text-neg">{eur(r.totalDebtToday)}</td>
                <td className="py-1.5 text-right font-medium text-ink-l1 dark:text-ink-1">
                  {r.fullyDebtFreeMonth ? <>gone {formatMonth(r.fullyDebtFreeMonth)}</> : '—'}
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
        <span className="text-ink-l2 dark:text-ink-2">Best case</span> (gold) subtracts fixed bills and
        assumed remittances of {eur(r.indiaAssumed)}/mo from median salary.{' '}
        <span className="text-ink-l2 dark:text-ink-2">Realistic</span> (dashed) includes typical variable spending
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
