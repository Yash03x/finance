import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { AccountWithBalance, Transaction } from '../../shared/types';
import { api, useLedgerApi, useLedgerRevision, type Overview, type Dashboard as DashboardData, type UpcomingItem } from '../api/client';
import { Panel, KpiCard, Money, PageHeader, Spinner, ErrorNote, EmptyState } from '../components/ui';
import { InsightPanel } from '../components/Insights';
import { IconArrow, IconCalendar, IconChevron } from '../components/icons';
import { PlanOverview } from '../components/PlanOverview';
import { Modal } from '../components/Modal';
import { QuickAdd } from './transactions/QuickAdd';
import { eur, pct, displayDate, formatMonth, todayISO, cx } from '../lib/format';
import { useAccountNames } from '../lib/useAccountNames';
import { CHART, CHART_TICK, CHART_TOOLTIP, CHART_TOOLTIP_LABEL, euroTooltip } from '../lib/chartTheme';

const muted = 'text-ink-l2 dark:text-ink-2';
const line = 'border-hairline-light dark:border-hairline';

export default function Dashboard() {
  const revision = useLedgerRevision();
  const [month, setMonth] = useState<string>();
  const dash = useLedgerApi(revision, () => api.dashboard());
  // The month picker only changes the breakdown, never the live plan or the chart.
  const detail = useLedgerApi(revision, () => month ? api.dashboard(month) : Promise.resolve(null), [month]);
  const overview = useLedgerApi(revision, api.overview);
  const accounts = useLedgerApi(revision, api.accounts.list);
  const categories = useLedgerApi(revision, api.categories.list);
  const runway = useLedgerApi(revision, api.runway);
  const upcoming = useLedgerApi(revision, api.upcoming);
  const forecast = useLedgerApi(revision, api.outlook);
  const insights = useLedgerApi(revision, () => api.insights('EU'));
  const names = useAccountNames(accounts.data);

  const data = dash.data;
  const ov = overview.data;
  const cards = accounts.data?.filter(a => a.type === 'credit_card' && a.balance < -0.005)
    .map(a => a.name + ' ' + eur(-a.balance)).join(' · ');
  const rw = runway.data;
  const countdown = [
    rw?.targetMonth && rw.currentNetLiquid < 0 && 'Best case, liquid balance reaches zero in ' + formatMonth(rw.targetMonth),
    rw?.fullyDebtFreeMonth && !!ov?.owed_on_cards && 'Projected debt-free in ' + formatMonth(rw.fullyDebtFreeMonth),
  ].filter(Boolean).join(' · ');

  if (accounts.data?.length === 0 && !accounts.error) return <>
    <PageHeader title="Dashboard" />
    <Panel title="Start your ledger">
      <p className={cx('mb-5 max-w-xl leading-relaxed', muted)}>
        Add an account to record transactions or import a statement. If you have an existing ledger, restore it from a local backup.
      </p>
      <div className="flex flex-wrap gap-3">
        <Link className="btn-primary" to="/accounts">Set up accounts <IconArrow className="h-4 w-4" /></Link>
        <Link className="btn-outline" to="/settings?view=backups">Backup &amp; restore</Link>
      </div>
    </Panel>
  </>;

  return <>
    <PageHeader title="Dashboard" className="dashboard-head" actions={<>
      {accounts.data && categories.data && <QuickAdd accounts={accounts.data} categories={categories.data} />}
      {accounts.data && <Coverage accounts={accounts.data} />}
    </>} />
    <div className="dashboard-stack">
      {(accounts.error || categories.error) && <ErrorNote error={(accounts.error || categories.error)!} />}
      {forecast.error ? <ErrorNote error={forecast.error} /> : forecast.data ?
        <PlanOverview key={forecast.data.tracking.cardId + ':' + forecast.data.plan.first.month} source={forecast.data} />
        : forecast.loading ? <Spinner label="Checking your spending plan…" />
          : <Panel title="Spending plan" actions={<Link className="text-link" to="/forecast">View forecast <IconArrow /></Link>}>
            <p className={muted}>Connect a checking account and a card in your local payday profile to see your spending limit here.</p>
          </Panel>}
      {dash.error && <ErrorNote error={dash.error} />}
      {overview.error && <ErrorNote error={overview.error} />}
      <div className="dashboard-split">
        {ov && data ? <CashFlow ov={ov} data={data} /> : (overview.loading || dash.loading) && <Spinner label="Loading cash flow…" />}
        {upcoming.error ? <ErrorNote error={upcoming.error} /> : upcoming.data ? <UpcomingPanel items={upcoming.data} anchor={data?.recent[0]?.date} /> : <Spinner label="Loading payments…" />}
      </div>
      {data && <>
        {detail.error && <ErrorNote error={detail.error} />}
        <Breakdown data={month && detail.data?.month === month ? detail.data : data}
          requested={month} busy={detail.loading} onMonth={m => setMonth(m === data.month ? undefined : m)} />
        <RecentList recent={data.recent.slice(0, 8)} accountNames={names} />
      </>}
      {ov && <div className="kpi-band">
        <KpiCard label="Owed on cards" value={eur(ov.owed_on_cards)} tone="warn"
          sub={<>{cards || 'Posted balances'}{countdown && <span className="mt-1 block">{countdown}</span>}</>} />
        <KpiCard label="Interest & fees paid" value={eur(ov.all_time_interest_and_fees)} sub="All time" />
        <KpiCard label="External transfers" value={eur(ov.money_out)} sub="All time" />
      </div>}
      {runway.error && <ErrorNote error={runway.error} />}
      <InsightPanel state={insights} title="Euro ledger insights" grouped={false} dense limit={6}
        footer={<span className="flex flex-wrap gap-4">
          <Link className="text-link" to="/trends">View trends →</Link>
          <Link className="text-link" to="/reports">Reports →</Link>
          <Link className="text-link" to="/india">Rupee ledger →</Link>
        </span>} />
    </div>
  </>;
}

function Coverage({ accounts }: { accounts: AccountWithBalance[] }) {
  const [open, setOpen] = useState(false);
  const today = todayISO();
  const rows = accounts.filter(a => a.type !== 'external' && a.liquid === 1 && (!a.is_liability || a.balance < -0.005));
  if (!rows.length) return null;
  const through = rows.every(a => a.data_through) ? rows.map(a => a.data_through!).sort()[0] : null;
  function age(date: string) { return Math.max(0, Math.floor((Date.parse(today) - Date.parse(date)) / 86_400_000)); }
  return <>
    <button className="btn-outline" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <IconCalendar className="h-4 w-4" />
      <span className={cx((!through || age(through) > 14) && 'text-warn-deep dark:text-warn')}>
        {through ? 'Through ' + displayDate(through, through.slice(0, 4) !== today.slice(0, 4)) : 'Check coverage'}
      </span>
      <IconChevron className="h-4 w-4 rotate-90" />
    </button>
    <Modal open={open} onClose={() => setOpen(false)} title="Account coverage" wide>
      <p className={cx('mb-4 text-sm', muted)}>Coverage uses the earliest confirmed date across liquid accounts and outstanding cards. A quiet account may have an older last transaction.</p>
      <div className="record-list overflow-x-auto">
        <table className="w-full" aria-label="Account coverage">
          <thead><tr>{['Account', 'Last transaction', 'Confirmed through', 'Age'].map(text =>
            <th key={text} className="th">{text}</th>)}</tr></thead>
          <tbody>{rows.map(a => <tr key={a.id}>
            <td className="td">{a.name}</td>
            <td className="td" data-label="Last transaction">{a.last_txn_date ? displayDate(a.last_txn_date) : '—'}</td>
            <td className="td" data-label="Confirmed through">{a.data_through ? displayDate(a.data_through) : 'Unconfirmed'}</td>
            <td className="td" data-label="Age"><span className={cx(a.data_through && age(a.data_through) > 14 && 'text-warn-deep dark:text-warn')}>
              {a.data_through ? age(a.data_through) + 'd' : '—'}
            </span></td>
          </tr>)}</tbody>
        </table>
      </div>
      <Link to="/accounts" className="text-link mt-4">Review accounts <IconArrow /></Link>
    </Modal>
  </>;
}

const sources = { recurring: 'Recurring bill', statement: 'Card statement', sweep: 'Automatic card debit' };

function UpcomingPanel({ items, anchor }: { items: UpcomingItem[]; anchor?: string }) {
  const total = items.reduce((s, i) => s + i.amount, 0);
  const [showAll, setShowAll] = useState(false);
  return <section className="panel upcoming flex flex-col">
    <header className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="section-title">Upcoming payments</h2>
      <strong className="text-lg tracking-tight">{eur(total)}</strong>
    </header>
    <p className={cx('mb-1 text-xs', muted)}>35 days{anchor && ' from ' + displayDate(anchor, false)} · Excludes remittances</p>
    {!items.length && <div className="my-auto py-4">
      <EmptyState title="No payments scheduled" hint="Recurring bills, statements and card debits will appear here." />
    </div>}
    <ul tabIndex={showAll ? 0 : undefined} aria-label="Scheduled payments"
      className={cx('divide-y divide-hairline-light dark:divide-hairline', showAll && 'max-h-80 overflow-y-auto pr-2')}>
      {(showAll ? items : items.slice(0, 4)).map((item, i) =>
        <li key={i} className="flex items-center gap-3 py-3">
          <time dateTime={item.date} className={cx('flex w-12 shrink-0 flex-col items-center rounded-ctl border py-1 leading-tight', line)}>
            <strong>{item.date.slice(8, 10)}</strong>
            <span className={cx('text-[11px] uppercase', muted)}>{formatMonth(item.date.slice(0, 7)).slice(0, 3)}</span>
          </time>
          <div className="flex-1">
            <div className="break-words font-medium">{item.label}</div>
            <div className={cx('mt-0.5 text-xs', muted)}>{sources[item.source]}</div>
          </div>
          <span className="shrink-0 font-medium">{eur(item.amount)}</span>
        </li>)}
    </ul>
    <footer className={cx('mt-auto flex flex-wrap items-center justify-between gap-x-3 border-t pt-1 text-[13px]', line)}>
      {items.length > 4 && <button className="text-link min-h-[var(--target-size)]" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
        {showAll ? 'Show fewer' : 'Show all ' + items.length + ' payments'} <IconChevron className={cx('h-4 w-4', showAll ? '-rotate-90' : 'rotate-90')} />
      </button>}
      <Link to="/forecast/calendar" className="text-link ml-auto min-h-[var(--target-size)]">Forecast calendar <IconArrow className="h-4 w-4" /></Link>
    </footer>
  </section>;
}

const ranges = { month: 'Latest month', sixMonths: '6 months', allTime: 'All time' };
const axis = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });

function CashFlow({ ov, data }: { ov: Overview; data: DashboardData }) {
  const [range, setRange] = useState<keyof typeof ranges>('month');
  const r = ov[range];
  const partial = new Set(data.series.filter(point => point.partial).map(point => point.month));
  const stats = [
    { label: 'Income', value: eur(r.income), color: 'text-pos-deep dark:text-pos' },
    { label: 'Spending', value: eur(r.spending), color: 'text-neg-deep dark:text-neg', avg: r.avgMonthlySpending },
    { label: 'Net cash flow', value: eur(r.net), avg: r.avgMonthlyNet },
  ];
  return <section className="panel cash-flow">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="section-title">Cash flow</h2>
      <div className="segments" role="group" aria-label="Cash flow totals">
        {(Object.keys(ranges) as (keyof typeof ranges)[]).map(k =>
          <button key={k} aria-pressed={range === k} onClick={() => setRange(k)}>
            {k === 'month' && ov.month.to === todayISO().slice(0, 7) ? 'This month' : ranges[k]}
          </button>)}
      </div>
    </header>
    <p className={cx('mt-1 text-xs', muted)}>
      {formatMonth(r.from)}{r.from !== r.to && ' – ' + formatMonth(r.to)}
      {range === 'month' && (ov.monthIsPartial || partial.has(r.to)) && ' · Partial'} · Excludes transfers
    </p>
    <dl className="flow-totals">
      {stats.map(s => <div key={s.label}>
        <dt className={cx('text-xs', muted)}>{s.label}</dt>
        <dd className={cx('mt-0.5 text-lg font-semibold leading-tight tracking-tight [overflow-wrap:anywhere]', s.color)}>
          {s.value}
          {s.avg != null && r.months > 1 && <span className={cx('mt-1 block text-xs font-normal tracking-normal', muted)}>{eur(s.avg)}/mo</span>}
        </dd>
      </div>)}
    </dl>
    {!data.available_months.length ? <EmptyState title="No cash flow history yet" /> : <figure>
      <div className={cx('mb-1 text-xs', muted)}>Last 12 months · {formatMonth(data.series[0].month)} – {formatMonth(data.series[data.series.length - 1].month)}</div>
      <div className="h-[174px]" aria-hidden="true">
        <ResponsiveContainer>
          <ComposedChart data={data.series} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={2} barCategoryGap="18%">
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="month" tick={CHART_TICK} tickLine={false} axisLine={{ stroke: CHART.grid }}
              tickFormatter={m => formatMonth(m).slice(0, 3) + (partial.has(m) ? '*' : '')} minTickGap={5} height={26} />
            <YAxis tick={CHART_TICK} width={51} tickFormatter={v => axis.format(v)} axisLine={false} tickLine={false} />
            <Tooltip formatter={euroTooltip} labelFormatter={m => formatMonth(m) + (partial.has(m) ? ' · Partial' : '')}
              contentStyle={CHART_TOOLTIP} labelStyle={CHART_TOOLTIP_LABEL} cursor={{ fill: 'var(--soft)' }} />
            <Bar dataKey="income" name="Income" fill={CHART.income} fillOpacity={0.88} radius={[2, 2, 0, 0]} isAnimationActive={false} />
            <Bar dataKey="spending" name="Spending" fill={CHART.spending} fillOpacity={0.9} radius={[2, 2, 0, 0]} isAnimationActive={false} />
            <Line dataKey="net" name="Net" type="linear" stroke={CHART.net} strokeWidth={2}
              dot={{ fill: CHART.net, r: 3.5, stroke: 'var(--panel)', strokeWidth: 1 }} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <figcaption className={cx('mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs', muted)}>
        <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-[var(--income)]" />Income</span>
        <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-[var(--spending)]" />Spending</span>
        <span className="flex items-center gap-1.5"><i className="h-0.5 w-4 bg-[var(--accent)]" />Net</span>
        {!!partial.size && <span>* Partial</span>}
        <Link className="text-link ml-auto" to="/forecast/history">Monthly history →</Link>
      </figcaption>
      <div className="sr-only"><table>
        <caption>Monthly cash flow in euros</caption>
        <thead><tr><th>Month</th><th>Income</th><th>Spending</th><th>Net</th></tr></thead>
        <tbody>{data.series.map(m => <tr key={m.month}>
          <th>{formatMonth(m.month)}{m.partial && ' · Partial'}</th><td>{eur(m.income)}</td><td>{eur(m.spending)}</td><td>{eur(m.net)}</td>
        </tr>)}</tbody>
      </table></div>
    </figure>}
  </section>;
}

function Breakdown({ data, requested, busy, onMonth }: {
  data: DashboardData; requested?: string; busy: boolean; onMonth: (month: string) => void;
}) {
  const [all, setAll] = useState(false);
  const spend = data.this_month.spending;
  const rows = data.spending_by_category;
  const basis = rows.reduce((total, row) => total + Math.max(0, row.amount), 0);
  const partial = data.series.find(p => p.month === data.month)?.partial;
  const months = [...new Set([...data.available_months, data.month])].sort();
  const index = months.indexOf(requested ?? data.month);
  const ready = !busy && (!requested || requested === data.month);
  return <section className="panel" aria-busy={busy}>
    <header className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-3">
      <h2 className="section-title">Spending breakdown</h2>
      <div className={cx('flex items-center rounded-ctl border', line)}>
        <button className="icon-btn" aria-label="Previous month" disabled={index <= 0} onClick={() => onMonth(months[index - 1])}>
          <IconChevron className="h-4 w-4 rotate-180" />
        </button>
        <select className="min-h-[var(--target-size)] cursor-pointer appearance-none bg-transparent px-2 py-2 text-center font-medium"
          aria-label="Spending month" value={requested ?? data.month} onChange={e => onMonth(e.target.value)}>
          {months.map(m => <option key={m} value={m}>{formatMonth(m)}</option>)}
        </select>
        <button className="icon-btn" aria-label="Next month" disabled={index < 0 || index === months.length - 1} onClick={() => onMonth(months[index + 1])}>
          <IconChevron className="h-4 w-4" />
        </button>
      </div>
      {ready && <div className="flex flex-wrap gap-4 sm:ml-auto">
        <div>
          <div className={cx('text-xs', muted)}>{partial ? 'Total · Partial' : 'Total spent'}</div>
          <strong className="text-lg tracking-tight">{eur(spend)}</strong>
        </div>
        {[data.prev_month, data.prev_year].map(prev => {
          const delta = prev.spending > 0 ? (spend - prev.spending) / prev.spending : null;
          return <div key={prev.month} className={cx('border-l pl-4', line)}>
            <div className={cx('text-xs', muted)}>vs {formatMonth(prev.month)}</div>
            <strong className={cx('text-lg tracking-tight', delta && delta > 0 ? 'text-neg-deep dark:text-neg' : delta && delta < 0 ? 'text-pos-deep dark:text-pos' : muted)}>
              {delta && delta > 0 ? '+' : ''}{pct(delta)}
            </strong>
          </div>;
        })}
      </div>}
    </header>
    {!ready ? busy && <Spinner label="Loading spending…" /> : rows.length === 0 ? <EmptyState title="No net spending for this month" /> : <>
      <table className="w-full table-fixed">
        <thead><tr className={cx('border-y', line)}>
          <th className="th w-[42%] pl-0 sm:w-[32%]">Category</th>
          <th className="th w-[36%] px-0 text-right sm:w-[23%]">Spent</th>
          <th className="th pr-0 text-right">Share</th>
        </tr></thead>
        <tbody>
          {(all ? rows : rows.slice(0, 6)).map(c => {
            const ratio = c.amount > 0 && basis > 0 ? c.amount / basis : 0;
            return <tr className="tr-hover" key={c.category}>
              <th scope="row" className="pr-1 text-left font-medium [overflow-wrap:anywhere]">
                <Link className="flex min-h-[var(--target-size)] items-center py-1 hover:underline"
                  to={'/transactions?type=expense&month=' + data.month + '&category=' + encodeURIComponent(c.category)}>{c.category}</Link>
              </th>
              <td className={cx('text-right text-[13px] font-medium sm:text-sm', c.amount < 0 && 'text-pos-deep dark:text-pos')}>{eur(c.amount)}</td>
              <td><div className="flex items-center justify-end gap-3 sm:pl-10">
                <div className="hidden h-2 flex-1 overflow-hidden rounded-sm bg-surface-l3 dark:bg-surface-3 sm:block">
                  <div className="h-full rounded-sm bg-neg-deep dark:bg-neg" style={{ width: ratio * 100 + '%' }} />
                </div>
                <span className={cx('w-16 text-right text-xs sm:text-[13px]', muted)}>{c.amount < 0 ? 'Refund' : pct(ratio)}</span>
              </div></td>
            </tr>;
          })}
        </tbody>
      </table>
      {rows.some(r => r.amount < 0) && <p className={cx('my-2 text-xs', muted)}>Net refunds reduce the total. Shares use categories with positive spending.</p>}
      <div className="flex flex-wrap justify-between gap-3">
        {rows.length > 6 && <button className="text-link py-2 text-[13px]" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : 'All ' + rows.length + ' categories'} <IconChevron className={cx('h-4 w-4', all ? '-rotate-90' : 'rotate-90')} />
        </button>}
        <Link className="text-link ml-auto py-2 text-[13px]" to={'/transactions?month=' + data.month + '&type=expense'}>
          View expenses <IconArrow className="h-4 w-4" />
        </Link>
      </div>
    </>}
    {ready && <details className={cx('mt-2 border-t pt-3', line)}>
      <summary className="min-h-[var(--target-size)] py-3 font-medium">Biggest expenses and top merchants</summary>
      <div className="mt-4 grid gap-6 sm:grid-cols-2">
        <div>
          <h3 className="microlabel mb-2">Biggest expenses</h3>
          {!data.top_expenses.length && <p className={muted}>No expenses this month.</p>}
          <ul className="space-y-2">{data.top_expenses.map(t =>
            <li key={t.id} className="flex justify-between gap-2 text-[13px]">
              <span className="break-words [overflow-wrap:anywhere]">{t.description || t.category || '—'}</span>
              <Money value={t.amount} className="shrink-0" />
            </li>)}
          </ul>
        </div>
        <div>
          <h3 className="microlabel mb-2">Top merchants</h3>
          {!data.top_merchants.length && <p className={muted}>No merchants this month.</p>}
          <ul className="space-y-2">{data.top_merchants.map(m =>
            <li key={m.merchant} className="flex justify-between gap-2 text-[13px]">
              <span className="break-words [overflow-wrap:anywhere]">{m.merchant} <span className={muted}>×{m.count}</span></span>
              <span className="shrink-0">{eur(m.amount)}</span>
            </li>)}
          </ul>
        </div>
      </div>
    </details>}
  </section>;
}

function RecentList({ recent, accountNames }: { recent: Transaction[]; accountNames: ReadonlyMap<number, string> }) {
  return <Panel title="Recent activity" actions={<Link className="text-link text-[13px]" to="/transactions">All transactions <IconArrow className="h-4 w-4" /></Link>}>
    {!recent.length && <EmptyState title="No recent transactions" />}
    <ul className="divide-y divide-hairline-light dark:divide-hairline">
      {recent.map(t => <li key={t.id} className="flex items-center gap-3 py-3 text-[13px] sm:gap-6">
        <time dateTime={t.date} className={cx('hidden w-24 sm:block', muted)}>{displayDate(t.date)}</time>
        <div className="flex-1">
          <div className="truncate font-medium">{t.description || t.category || '—'}</div>
          <span className={cx('text-xs sm:hidden', muted)}>{displayDate(t.date, false)} · {accountNames.get(t.account_id) ?? 'Account ' + t.account_id}</span>
        </div>
        <span className={cx('hidden w-[22%] truncate sm:block', muted)}>{accountNames.get(t.account_id) ?? 'Account ' + t.account_id}</span>
        <span className={cx('hidden w-[18%] truncate md:block', muted)}>{t.type === 'transfer' ? 'Transfer' : t.category || 'Uncategorized'}</span>
        <div className="shrink-0 text-right font-medium sm:w-28">
          {t.type === 'transfer' ? <span className="text-trf-deep dark:text-trf">{eur(t.amount)}</span> : <Money value={t.amount} />}
        </div>
      </li>)}
    </ul>
  </Panel>;
}
