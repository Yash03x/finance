import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import type { AccountWithBalance, Transaction, TxnType } from '../../shared/types';
import { api, useApi } from '../api/client';
import type { Overview, Dashboard as DashboardData, UpcomingItem } from '../api/client';
import { Panel, KpiCard, Money, Badge, Spinner, ErrorNote, EmptyState } from '../components/ui';
import { InsightPanel } from '../components/Insights';
import { eur, pct, formatDate, formatMonth, todayISO, cx } from '../lib/format';
import { useAccountNames } from '../lib/useAccountNames';
import { CHART, CHART_TICK, CHART_TOOLTIP, CHART_TOOLTIP_LABEL, euroTooltip } from '../lib/chartTheme';

const TYPE_BADGE: Record<TxnType, { tone: 'green' | 'slate' | 'violet'; label: string }> = {
  income: { tone: 'green', label: 'income' },
  expense: { tone: 'slate', label: 'expense' },
  transfer: { tone: 'violet', label: 'transfer' },
};

export default function Dashboard() {
  const [month, setMonth] = useState<string | undefined>(undefined);
  const [range, setRange] = useState<'month' | 'sixMonths' | 'allTime'>('allTime');
  const navigate = useNavigate();
  const drill = (category: string, m: string) =>
    navigate(`/transactions?category=${encodeURIComponent(category)}&month=${m}`);

  const dash = useApi(() => api.dashboard(month), [month]);
  const overviewQ = useApi(() => api.overview(), []);
  const accountsQ = useApi(() => api.accounts.list(), []);
  const runwayQ = useApi(() => api.runway(), []);
  const upcomingQ = useApi(() => api.upcoming(), []);
  // The euro book only — India has its own insights, in rupees, on its own page.
  const insightsQ = useApi(() => api.insights('EU'), []);

  const accountNames = useAccountNames(accountsQ.data);

  const title = <h1 className="text-[19px] font-[650] leading-tight tracking-[-0.015em] text-ink-l1 dark:text-ink-1">Dashboard</h1>;

  if (dash.loading && !dash.data) return <div className="space-y-3">{title}<Spinner label="Loading dashboard…" /></div>;
  if (dash.error) return <div className="space-y-3">{title}<ErrorNote error={dash.error} /></div>;
  const data = dash.data;
  if (!data) return <div className="space-y-3">{title}<EmptyState title="No data yet" hint="Add accounts and transactions to get started." /></div>;

  const spendMax = data.spending_by_category.reduce((m, c) => Math.max(m, c.amount), 0);
  const partialMonths = new Set(data.series.filter((point) => point.partial).map((point) => point.month));
  const ov = overviewQ.data;
  const cardsSub = (accountsQ.data ?? [])
    .filter((a) => a.type === 'credit_card' && (a.balance ?? 0) < -0.005)
    .map((a) => `${a.name.replace(/ Card$/, '')} ${eur(-(a.balance ?? 0))}`)
    .join(' · ');
  // Debt-clear countdown from the runway projection (nulls = never at current pace).
  const rw = runwayQ.data;
  const countdown = rw
    ? [
        rw.targetMonth ? `net liquid balance reaches €0 in ${formatMonth(rw.targetMonth)} best case` : null,
        rw.fullyDebtFreeMonth ? `fully debt-free ${formatMonth(rw.fullyDebtFreeMonth)}` : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  return (
    <div className="flex flex-col gap-3">
      {/* Title row */}
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        {title}
        <div className="flex flex-wrap items-center gap-3">
          <Link className="btn-outline text-xs" to="/forecast">Payday forecast →</Link>
          <select
            aria-label="Month"
            className="input max-w-[130px] !py-1 text-xs"
            value={data.month}
            onChange={(e) => setMonth(e.target.value || undefined)}
            disabled={data.available_months.length === 0}
          >
            {data.available_months.map((m) => (
              <option key={m} value={m}>{formatMonth(m)}</option>
            ))}
          </select>
          {ov && <span className="microlabel">Complete months through {formatMonth(ov.completeThrough)}</span>}
        </div>
      </div>

      {/* Confirmed coverage, including inactive accounts. */}
      {accountsQ.data && <FreshnessStrip accounts={accountsQ.data} />}

      {/* Account summary */}
      {ov ? (
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))' }}>
          <KpiCard
            hero
            label="Still owed on cards"
            value={eur(ov.owed_on_cards)}
            tone="warn"
            sub={
              <>
                <span className="[overflow-wrap:anywhere]">{cardsSub || 'credit balances carried'}</span>
                {countdown && <span className="mt-0.5 block text-brass-deep dark:text-brass">{countdown}</span>}
              </>
            }
          />
          <KpiCard
            label="Interest & fees paid"
            value={eur(ov.all_time_interest_and_fees)}
            tone="neg"
            sub="all-time · cost of financing"
          />
          <KpiCard
            label="External transfers"
            value={eur(ov.money_out)}
            sub="all-time · external tracking account"
          />
        </div>
      ) : (
        <Spinner label="Loading totals…" />
      )}

      {/* Known bills due in the next month */}
      {upcomingQ.data && upcomingQ.data.length > 0 && <UpcomingPanel items={upcomingQ.data} />}

      {/* Income & spending strip */}
      {ov && <FlowStrip ov={ov} range={range} setRange={setRange} />}

      {/* Charts row 1 */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel title="Income vs spend vs net · last 12 months">
          {data.series.length === 0 ? (
            <EmptyState title="No monthly history yet" hint="Trends appear once you have transactions." />
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={data.series} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={CHART.grid} />
                <XAxis
                  dataKey="month"
                  // Recharts uses the formatter to reserve horizontal space for the tick.
                  tickFormatter={(m) => partialMonths.has(m) ? 'partial' : formatMonth(m).slice(0, 3)}
                  tick={({ x, y, payload }: { x: number; y: number; payload: { value: string } }) => (
                    <text {...CHART_TICK} x={x} y={y} textAnchor="middle">
                      <tspan x={x} dy="0.71em">{formatMonth(payload.value).slice(0, 3)}</tspan>
                      {partialMonths.has(payload.value) && (
                        <tspan x={x} dy="1.25em" className="fill-brass-deep dark:fill-brass">partial</tspan>
                      )}
                    </text>
                  )}
                  axisLine={{ stroke: CHART.grid }}
                  tickLine={false}
                />
                <YAxis tick={CHART_TICK} width={64} tickFormatter={eur} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={euroTooltip}
                  labelFormatter={(m: string) => `${formatMonth(m)}${partialMonths.has(m) ? ' · partial' : ''}`}
                  contentStyle={CHART_TOOLTIP}
                  labelStyle={CHART_TOOLTIP_LABEL}
                  cursor={{ fill: 'rgba(201,169,109,0.06)' }}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} iconType="circle" iconSize={8} />
                <Bar dataKey="income" name="Income" fill={CHART.income} fillOpacity={0.85} radius={[2, 2, 0, 0]}  isAnimationActive={false}/>
                <Bar dataKey="spending" name="Spending" fill={CHART.spending} fillOpacity={0.8} radius={[2, 2, 0, 0]}  isAnimationActive={false}/>
                <Bar dataKey="net" name="Net" fill={CHART.net} radius={[2, 2, 0, 0]}  isAnimationActive={false}/>
              </BarChart>
            </ResponsiveContainer>
          )}
        </Panel>

        <Panel title={`Spend by category · ${formatMonth(data.month)}`}>
          {data.spending_by_category.length === 0 ? (
            <EmptyState title="No spending this month" />
          ) : (
            <ul className="space-y-2.5">
              {data.spending_by_category.map((c, i) => (
                <li key={c.category}>
                  <button
                    className="w-full text-left"
                    onClick={() => drill(c.category, data.month)}
                    title={`See ${c.category} transactions in ${formatMonth(data.month)}`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-3 text-[12px]">
                      <span className="truncate text-ink-l1 hover:text-brass-deep dark:text-ink-1 dark:hover:text-brass">{c.category}</span>
                      <span className="shrink-0 tabular-nums text-ink-l2 dark:text-ink-2">{eur(c.amount)}</span>
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-surface-l3 dark:bg-surface-3">
                      <div
                        className="h-full rounded-full bg-brass"
                        style={{
                          width: `${spendMax > 0 ? (c.amount / spendMax) * 100 : 0}%`,
                          opacity: Math.max(0.45, 1 - i * 0.09),
                        }}
                      />
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {/* Charts row 2 */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel title={`Where it went · ${formatMonth(data.month)}`}>
          <MonthCompare data={data} />
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <div className="microlabel mb-2">Biggest expenses</div>
              {data.top_expenses.length === 0 ? (
                <p className="text-xs text-ink-l3 dark:text-ink-3">Nothing this month.</p>
              ) : (
                <ul className="space-y-1.5">
                  {data.top_expenses.map((t) => (
                    <li key={t.id} className="flex items-center justify-between gap-2 text-[12.5px]">
                      <span className="truncate text-ink-l1 dark:text-ink-1">{t.description || t.category || '—'}</span>
                      <Money value={t.amount} className="shrink-0 text-[11px]" />
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <div className="microlabel mb-2">Top merchants</div>
              {data.top_merchants.length === 0 ? (
                <p className="text-xs text-ink-l3 dark:text-ink-3">Nothing this month.</p>
              ) : (
                <ul className="space-y-1.5">
                  {data.top_merchants.map((m) => (
                    <li key={m.merchant} className="flex items-center justify-between gap-2 text-[12.5px]">
                      <span className="flex min-w-0 items-baseline gap-1">
                        <span className="truncate text-ink-l1 dark:text-ink-1">{m.merchant}</span>
                        <span className="shrink-0 text-[10.5px] text-ink-l3 dark:text-ink-3">×{m.count}</span>
                      </span>
                      <span className="shrink-0 text-[11px] tabular-nums text-neg-deep dark:text-neg">{eur(m.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Panel>

        <Panel title="Recent activity">
          {accountsQ.error && (
            <div className="mb-3">
              <ErrorNote error={accountsQ.error} />
            </div>
          )}
          {data.recent.length === 0 ? (
            <EmptyState title="No recent transactions" />
          ) : (
            <RecentList recent={data.recent.slice(0, 8)} accountNames={accountNames} />
          )}
        </Panel>
      </div>

      {/* The strongest few derived facts. The cockpit above stays the point of this
          page, so this sits at the bottom, compact, and links out to the full sets. */}
      <div className="empty:hidden">
        <InsightPanel
          state={insightsQ}
          title="What the numbers say"
          grouped={false}
          dense
          limit={6}
          footer={
            <>
              The strongest findings from your euro ledger. Where it is heading is on{' '}
              <Link to="/trends" className="text-brass-deep hover:underline dark:text-brass">Trends</Link>, what is
              already committed and how the spending is shaped on{' '}
              <Link to="/reports" className="text-brass-deep hover:underline dark:text-brass">Reports</Link>, and the
              rupee book on <Link to="/india" className="text-brass-deep hover:underline dark:text-brass">India</Link>.
            </>
          }
        />
      </div>

      <p className="text-[11px] text-ink-l3 dark:text-ink-3">
        Transfers between your own accounts are excluded from income &amp; spending. Click a category to see its transactions.
      </p>
    </div>
  );
}

/**
 * One-line data-freshness strip: days since each account's confirmed coverage.
 * Amber when coverage is >14 days old; transaction dates stay separate.
 * Exclude external tracking accounts.
 */
function FreshnessStrip({ accounts }: { accounts: AccountWithBalance[] }) {
  const today = todayISO();
  const rows = accounts.filter((a) => a.type !== 'external' && a.liquid === 1 && (a.is_liability !== 1 || a.balance < -0.005));
  if (rows.length === 0) return null;
  const through = rows.every((a) => a.data_through)
    ? rows.map((a) => a.data_through!).sort()[0]
    : null;
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] leading-none">
      {through && <span className="mr-2 text-ink-l2 dark:text-ink-2">Updated through {formatDate(through)}</span>}
      <span className="microlabel mr-1">Coverage age</span>
      {rows.map((a, i) => {
        const days =
          a.data_through != null
            ? Math.max(0, Math.floor((Date.parse(today) - Date.parse(a.data_through)) / 86_400_000))
            : null;
        const stale = days !== null && days > 14;
        return (
          <span key={a.id} className="inline-flex min-w-0 max-w-full items-center gap-x-1.5 [overflow-wrap:anywhere]">
            {i > 0 && <span className="text-ink-l3 dark:text-ink-3">·</span>}
            <span
              className={cx(
                'tabular-nums',
                stale ? 'font-semibold text-warn-deep dark:text-warn' : 'text-ink-l3 dark:text-ink-3',
              )}
              title={`${a.name}: ${a.data_through ? `updated through ${formatDate(a.data_through)}` : 'coverage not confirmed'}; ${a.last_txn_date ? `last transaction ${formatDate(a.last_txn_date)}` : 'no transactions yet'}`}
            >
              {a.name.replace(/ Card$/, '')} {days === null ? 'unconfirmed' : `${days}d`}
            </span>
          </span>
        );
      })}
    </div>
  );
}

const UPCOMING_BADGE: Record<UpcomingItem['source'], { tone: 'slate' | 'amber' | 'violet'; label: string }> = {
  recurring: { tone: 'slate', label: 'bill' },
  statement: { tone: 'amber', label: 'statement' },
  sweep: { tone: 'violet', label: 'auto-debit' },
};

/** Dated list of everything known to be due in the next month, with the window total. */
function UpcomingPanel({ items }: { items: UpcomingItem[] }) {
  const total = items.reduce((s, i) => s + i.amount, 0);
  return (
    <Panel
      title="Coming up (30 days)"
      actions={<span className="text-[11px] tabular-nums text-ink-l2 dark:text-ink-2">total {eur(total)}</span>}
    >
      <ul className="space-y-0.5">
        {items.map((it, i) => (
          <li key={`${it.source}-${it.label}-${it.date}-${i}`} className="flex items-center gap-3 rounded-ctl px-1.5 py-1.5 tr-hover">
            <span className="w-[52px] shrink-0 font-mono text-[10px] text-ink-l3 dark:text-ink-3">
              {formatDate(it.date).slice(0, 5)}
            </span>
            <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink-l1 dark:text-ink-1">{it.label}</span>
            <span className="hidden shrink-0 sm:block">
              <Badge tone={UPCOMING_BADGE[it.source].tone}>{UPCOMING_BADGE[it.source].label}</Badge>
            </span>
            <span className="w-24 shrink-0 text-right text-[12px] tabular-nums text-neg-deep dark:text-neg">
              {eur(it.amount)}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[10.5px] text-ink-l3 dark:text-ink-3">
        Includes upcoming recurring charges, statement due dates and scheduled card debits.
        Remittances are excluded.
      </p>
    </Panel>
  );
}

const RANGE_LABELS = { month: 'This month', sixMonths: '6 months', allTime: 'All time' } as const;
type RangeKey = keyof typeof RANGE_LABELS;

function FlowStrip({ ov, range, setRange }: { ov: Overview; range: RangeKey; setRange: (r: RangeKey) => void }) {
  const r = ov[range];
  return (
    <section className="card relative z-[1] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="microlabel">
          Income &amp; spending
          <span className="ml-2 tracking-normal text-ink-l3 dark:text-ink-3 [text-transform:none]">
            {r.from === r.to ? formatMonth(r.from) : `${formatMonth(r.from)} – ${formatMonth(r.to)} · ${r.months} mo`}
            {range === 'month' && ov.monthIsPartial && (
              <span className="ml-1 text-brass-deep dark:text-brass">· so far (live)</span>
            )}
          </span>
        </div>
        <div role="tablist" aria-label="Range" className="inline-flex gap-0.5 rounded-lg border border-hairline-light2 p-0.5 dark:border-hairline-2">
          {(Object.keys(RANGE_LABELS) as RangeKey[]).map((k) => (
            <button
              key={k}
              role="tab"
              aria-selected={range === k}
              onClick={() => setRange(k)}
              className={cx(
                'rounded-md px-3 py-1 text-[11px] font-medium transition-colors',
                range === k
                  ? 'bg-brass-dim font-semibold text-brass-deep dark:text-brass'
                  : 'text-ink-l2 hover:bg-surface-l3 dark:text-ink-2 dark:hover:bg-surface-2',
              )}
            >
              {RANGE_LABELS[k]}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-y-3 md:grid-cols-4">
        <StatCol label="Income" value={eur(r.income)} tone="pos" />
        <StatCol label="Spending" value={eur(r.spending)} tone="neg" sub={r.months > 1 ? `avg ${eur(r.avgMonthlySpending)}/mo` : undefined} />
        <StatCol label="Net saved" value={eur(r.net)} tone={r.net >= 0 ? 'pos' : 'neg'} sub={r.months > 1 ? `avg ${eur(r.avgMonthlyNet)}/mo` : undefined} />
        <StatCol label="Savings rate" value={r.savingsRate === null ? '–' : pct(r.savingsRate)} tone="brass" bar={r.savingsRate} last />
      </div>
    </section>
  );
}

function StatCol({
  label,
  value,
  tone,
  sub,
  bar,
  last,
}: {
  label: string;
  value: string;
  tone: 'pos' | 'neg' | 'brass';
  sub?: string;
  bar?: number | null;
  last?: boolean;
}) {
  const toneClass =
    tone === 'pos' ? 'text-pos-deep dark:text-pos' : tone === 'neg' ? 'text-neg-deep dark:text-neg' : 'text-brass-deep dark:text-brass';
  return (
    <div className={cx('py-0.5 odd:pr-2 even:pl-2 md:px-4 md:first:pl-0', !last && 'border-hairline-light odd:border-r dark:border-hairline md:border-r')}>
      <div className="text-[11px] text-ink-l2 dark:text-ink-2">{label}</div>
      <div className={cx('mt-1 text-[17px] font-semibold tabular-nums [overflow-wrap:anywhere] sm:text-[21px]', toneClass)}>{value}</div>
      {bar != null && (
        <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full bg-surface-l3 dark:bg-surface-3">
          <div className="h-full rounded-full bg-brass" style={{ width: `${Math.max(0, Math.min(1, bar)) * 100}%` }} />
        </div>
      )}
      {sub && !bar && <div className="mt-1 text-[10.5px] text-ink-l3 dark:text-ink-3">{sub}</div>}
    </div>
  );
}

function MonthCompare({ data }: { data: DashboardData }) {
  const cur = data.this_month.spending;
  const delta = (prev: number) => (prev > 0 ? (cur - prev) / prev : null);
  const Chip = ({ label, d }: { label: string; d: number | null }) => {
    if (d === null) return <span className="text-[11px] text-ink-l3 dark:text-ink-3">{label}: n/a</span>;
    const up = d > 0;
    return (
      <span className={cx('text-[11px] font-medium', up ? 'text-neg-deep dark:text-neg' : 'text-pos-deep dark:text-pos')}>
        {up ? '↑' : '↓'} {pct(Math.abs(d))} {label}
      </span>
    );
  };
  return (
    <div>
      <div className="text-[26px] font-[650] tabular-nums tracking-[-0.02em] text-ink-l1 dark:text-ink-1">
        {eur(cur)} <span className="text-sm font-normal text-ink-l3 dark:text-ink-3">spent</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        <Chip label={`vs ${formatMonth(data.prev_month.month)}`} d={delta(data.prev_month.spending)} />
        <Chip label={`vs ${formatMonth(data.prev_year.month)}`} d={delta(data.prev_year.spending)} />
      </div>
    </div>
  );
}

function RecentList({ recent, accountNames }: { recent: Transaction[]; accountNames: ReadonlyMap<number, string> }) {
  return (
    <ul className="space-y-0.5">
      {recent.map((t) => {
        const badge = TYPE_BADGE[t.type];
        const desc = t.description || t.category || '—';
        const acct = accountNames.get(t.account_id) ?? `Account ${t.account_id}`;
        return (
          <li key={t.id} className="flex items-center gap-3 rounded-ctl px-1.5 py-1.5 tr-hover">
            <span className="w-[52px] shrink-0 font-mono text-[10px] text-ink-l3 dark:text-ink-3">{formatDate(t.date).slice(0, 5)}</span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-[12.5px] text-ink-l1 dark:text-ink-1">{desc}</span>
                {t.type === 'transfer' && (
                  <span className="shrink-0 font-mono text-[9px] uppercase tracking-[0.1em] text-trf-deep dark:text-trf">TRF</span>
                )}
              </div>
              <div className="mt-0.5 truncate text-[10.5px] text-ink-l3 dark:text-ink-3">{acct}</div>
            </div>
            <div className="hidden shrink-0 sm:block">
              <Badge tone={badge.tone}>{badge.label}</Badge>
            </div>
            <div className="w-24 shrink-0 text-right">
              <Money value={t.amount} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
