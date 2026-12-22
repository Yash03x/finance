import { ForecastTabs, RefreshLedger } from '../components/ForecastTabs';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, CartesianGrid, Cell, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { monthlyForecast, type HistoryRow } from '../../shared/monthlyHistory';
import { api, useLedgerApi, useLedgerRevision } from '../api/client';
import { EmptyState, ErrorNote, PageHeader, Spinner } from '../components/ui';
import { CHART, CHART_CURSOR, CHART_TICK, CHART_TOOLTIP } from '../lib/chartTheme';
import { cx, eur, formatDate, formatMonth } from '../lib/format';

const muted = 'text-ink-l2 dark:text-ink-2';
const accent = 'text-brand';
const line = 'border-hairline-light dark:border-hairline';
const tone = (n: number) => n < 0 ? 'text-neg-deep dark:text-neg' : n > 0 ? 'text-pos-deep dark:text-pos' : muted;
const signed = (n: number) => (n > 0 ? '+' : '') + eur(n);
const windows = [3, 6, 12] as const;
const axis = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
type WindowSize = typeof windows[number];
type Forecast = ReturnType<typeof monthlyForecast>;

function exportHistory(rows: HistoryRow[], model: Forecast, size: WindowSize) {
  const csv = [
    'month,status,opening_net,income,spending,net_transfers,change,closing_net,opening_bank_wallet,closing_bank_wallet,opening_card_liability,closing_card_liability,forecast_income_' + size + 'm,forecast_spending_' + size + 'm',
    ...rows.map(r => {
      const estimate = model.estimates.get(r.month);
      return [r.month, r.status, r.opening, r.income, r.spending, r.transfers, r.change, r.closing,
        r.openingCash, r.cash, r.openingCredit, r.credit, estimate?.income, estimate?.spending].join(',');
    }),
  ].join('\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  link.download = 'monthly-history-eur.csv';
  link.click();
  URL.revokeObjectURL(link.href);
}

function Estimate({ rows, size, setSize, model }: {
  rows: HistoryRow[]; size: WindowSize; setSize: (n: WindowSize) => void; model: Forecast;
}) {
  const { prediction, target, estimates, tested, meanError } = model;
  const chart = rows.map(r => ({
    month: r.month, partial: r.status === 'partial', spending: r.status === 'gap' ? null : r.spending,
    income: r.status === 'gap' ? null : r.income, forecast: estimates.get(r.month)?.spending,
  }));
  if (target && target !== rows.at(-1)?.month && prediction) {
    chart.push({ month: target, partial: false, income: null, spending: null, forecast: prediction.spending });
  }
  return <section className="panel">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="section-title">{target && formatMonth(target)} · Full-month estimate</h2>
      <div role="group" aria-label="Months used for forecast" className="segments">
        {windows.map(n => <button key={n} aria-pressed={n === size} onClick={() => setSize(n)}
          >{n} months</button>)}
      </div>
    </div>
    {prediction ? <div className="my-4 grid grid-cols-2 gap-3 md:grid-cols-4">
      {[
        ['Estimated spending', eur(prediction.spending), accent],
        ['Estimated income', eur(prediction.income), ''],
        ['Before transfers', signed(prediction.net), tone(prediction.net)],
        ['Avg. absolute error', eur(meanError), ''],
      ].map(([label, amount, color]) => <div key={label}>
        <p className={cx('text-xs', muted)}>{label}</p>
        <div className={cx('mt-1 text-lg font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-2xl', color)}>{amount}</div>
      </div>)}
    </div> : <p className={cx('my-4 text-sm', muted)}>This estimate needs {size} consecutive full months of records.</p>}
    <div className="h-48">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={chart} margin={{ top: 10, right: 6, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={CHART.grid} vertical={false} />
          <XAxis dataKey="month" tick={CHART_TICK} tickLine={false} axisLine={false} minTickGap={18}
            tickFormatter={m => formatMonth(m).replace(' 20', ' ’')} />
          <YAxis width={50} tickLine={false} axisLine={false} tick={CHART_TICK} tickFormatter={v => axis.format(v)} />
          <Tooltip contentStyle={CHART_TOOLTIP} cursor={CHART_CURSOR} formatter={v => eur(Number(v))}
            labelFormatter={m => formatMonth(String(m)) + (chart.find(c => c.month === m)?.partial ? ' · Partial' : '')} />
          {(['income', 'spending'] as const).map(key =>
            <Bar key={key} dataKey={key} name={key === 'income' ? 'Income' : 'Spending'} isAnimationActive={false}
              fill={CHART[key]} radius={[2, 2, 0, 0]} maxBarSize={16}>
              {chart.map(r => <Cell key={r.month} fillOpacity={r.partial ? 0.4 : 0.85} />)}
            </Bar>)}
          <Line dataKey="forecast" name="Spending estimate" isAnimationActive={false} stroke={CHART.accent}
            strokeWidth={2} strokeDasharray="5 3" dot={{ r: 2, fill: CHART.accent }} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
    <div className={cx('flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs', muted)}>
      {['Income', 'Spending'].map((name, i) =>
        <span key={name} className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: [CHART.income, CHART.spending][i] }} />{name}
        </span>)}
      <span className="flex items-center gap-1.5">
        <svg width="21" height="8" aria-hidden="true">
          <path d="M0 4H21" stroke={CHART.accent} strokeWidth="2" strokeDasharray="5 3" />
          <circle cx="10.5" cy="4" r="2" fill={CHART.accent} />
        </svg>
        Spending estimate
      </span>
    </div>
    <p className={cx('mt-4 text-xs leading-relaxed', muted)}>
      Each estimate uses the median of the previous {size} full months. Faded bars show partial months.
      {tested > 0 && ' Spending estimates missed by ' + eur(meanError) + ' on average across ' + tested + ' completed months.'}
      {' '}Use the <Link className={cx('underline', accent)} to="/forecast">payday plan</Link> for repayment limits.
    </p>
  </section>;
}

function Month({ row: r, estimate }: { row: HistoryRow; estimate?: number }) {
  const gap = r.status === 'gap';
  const fields = [
    ['Opening net', eur(r.opening), ''], ['Income', eur(r.income), muted], ['Spent', eur(r.spending), ''],
    ['Net transfers', signed(r.transfers), muted], ['Change', signed(r.change), tone(r.change)], ['Closing net', eur(r.closing), 'font-medium'],
  ];
  return <details className={cx('group border-t', line)}>
    <summary className="month-row hover:bg-brand-dim group-open:bg-brand-dim">
      <span className="month-label flex flex-wrap items-center gap-2 text-left font-semibold">
        <span aria-hidden className={cx('group-open:rotate-90', accent)}>›</span>{formatMonth(r.month)}
        {r.status !== 'full' && <span className="badge-warn">{gap ? 'No data' : 'Partial'}</span>}
      </span>
      {fields.map(([name, value, color]) => <span key={name} className={color}>
        <span className={cx('month-field block text-xs font-normal', muted)}>{name}</span>{gap ? '–' : value}
      </span>)}
    </summary>
    {gap ? <p className="p-4 text-xs">No posted activity recorded. Excluded from estimates.</p> :
      <div className="grid gap-5 p-4 text-xs md:grid-cols-2 md:gap-10">
        <div>
          <div className="grid grid-cols-[1.3fr_1fr_1fr] text-right">
            <span className="microlabel text-left">Position</span><span>Opening</span><span>Closing</span>
            <span className="mt-2 text-left">Bank & wallets</span><span className="mt-2">{eur(r.openingCash)}</span><span className="mt-2">{eur(r.cash)}</span>
            <span className="mt-2 text-left">Cards & loans</span><span className="mt-2">{eur(r.openingCredit)}</span><span className="mt-2">{eur(r.credit)}</span>
          </div>
          <p className={cx('mt-4 border-t pt-3 leading-relaxed', line, muted)}>
            Income less spending came to <strong>{signed(r.net)}</strong> before transfers.
            {estimate != null && ' The full-month spending estimate was ' + eur(estimate) + '.'}
          </p>
          <Link className={cx('mt-3 inline-flex min-h-[var(--target-size)] items-center underline', accent)} to={'/transactions?month=' + r.month}>View {formatMonth(r.month)} transactions →</Link>
        </div>
        <div>
          <h3 className="microlabel mb-2">Spending by category</h3>
          {r.categories.length === 0 && <span>No net expenses</span>}
          {r.categories.map(c => <div key={c.category} className="flex justify-between gap-4 py-1">
            <span className="break-words">{c.category}</span><span className="whitespace-nowrap">{eur(c.amount)}</span>
          </div>)}
        </div>
      </div>}
  </details>;
}

export default function MonthlyHistory() {
  const revision = useLedgerRevision();
  const { data, loading, refetch, error } = useLedgerApi(revision, api.monthlyHistory);
  const [size, setSize] = useState<WindowSize>(6);
  if (error || !data) return <>
    <PageHeader title="Monthly history" /><ForecastTabs />
    {error ? <ErrorNote error={error} /> : <Spinner label="Reading monthly balances…" />}
  </>;
  const { rows, first, through } = data;
  if (!rows.length) return <>
    <PageHeader title="Monthly history" /><ForecastTabs />
    <EmptyState title="No monthly records yet" hint="Add your first transaction to start a monthly history." />
  </>;
  const model = monthlyForecast(rows, size);
  return <div className="relative">
    <PageHeader className="view-head" title="Monthly history" subtitle={'Euro accounts · Posted activity from ' + formatDate(first) + ' through ' + formatDate(through)}
      actions={<>
        <button className="btn-ghost text-xs" onClick={() => exportHistory(rows, model, size)}>Export CSV</button>
        <RefreshLedger loading={loading} refresh={refetch} />
      </>} />
    <ForecastTabs />
    <Estimate rows={rows} size={size} setSize={setSize} model={model} />
    <section className="card month-list mt-4 overflow-hidden">
      <div className="p-4">
        <h2 className="section-title">Month by month</h2>
        <p className={cx('mt-1 text-xs leading-relaxed', muted)}>
          Net balances include bank accounts, wallets, cards and tracked debt. Refunds reduce spending. Transfers include money sent abroad and payments that post in different months. Pending holds are excluded.
          {' '}Open a month for balances and categories.
        </p>
      </div>
      <div className={cx('month-head text-xs font-medium', muted)}>
        <span className="text-left">Month</span><span>Opening net</span><span>Income</span><span>Spent</span>
        <span>Net transfers</span><span>Change</span><span>Closing net</span>
      </div>
      {[...rows].reverse().map(row => <Month key={row.month} row={row} estimate={model.estimates.get(row.month)?.spending} />)}
    </section>
  </div>;
}
