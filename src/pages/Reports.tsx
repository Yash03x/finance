import { Fragment, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  Sankey,
  Layer,
  Rectangle,
} from 'recharts';
import { api, useApi } from '../api/client';
import type { YearSummary, FinancingCosts, FriendLedgerRow, CombinedSpending } from '../api/client';
import { Panel, PageHeader, KpiCard, Spinner, ErrorNote, EmptyState } from '../components/ui';
import { InsightPanel } from '../components/Insights';
import { eur, inr, num, formatMonth, formatDate, cx } from '../lib/format';
import { useViews } from '../components/Views';
import { IconChevron } from '../components/icons';
import { CHART, CHART_TOOLTIP, MONTHLY_EUR_TOOLTIP, PALETTE, REPORT_AXIS, REPORT_GRID } from '../lib/chartTheme';

export default function Reports() {
  const { view, navigation } = useViews('Reports', {
    monthly: 'Monthly spending', yearly: 'Yearly & cash flow', financing: 'Financing', shared: 'Shared expenses',
  });
  const yearlyQ = useApi(() => api.yearly(), []);
  const cashflowQ = useApi(() => api.cashflow(), []);
  const financingQ = useApi(() => api.financingCosts(), []);
  const friendsQ = useApi(() => api.friends(), []);
  const combinedQ = useApi(() => api.combinedSpending(), []);
  // What is already committed, and what shape the spending has — the two groups
  // that belong next to the cost of financing. Momentum lives on Trends.
  const insightsQ = useApi(() => api.insights('EU'), []);
  const [openYear, setOpenYear] = useState<string | null>(null);

  const downloadCsv = (years: YearSummary[]) => {
    const header = ['year', 'income', 'spending', 'net', 'eur_sent_india', 'inr_received', 'blended_rate', 'interest_fees'];
    const body = years.map((y) => [y.year, y.income, y.spending, y.net, y.eur_sent_india, y.inr_received, y.blended_rate ?? '', y.interest_fees].join(','));
    const csv = [header.join(','), ...body].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'yearly-summary.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <PageHeader title="Reports" subtitle="Compare spending across both ledgers or export your yearly totals." />
      {navigation}

      {view === 'monthly' && <div>
        {combinedQ.loading && !combinedQ.data ? (
          <Panel title="Monthly spending in euros"><Spinner /></Panel>
        ) : combinedQ.error ? (
          <Panel title="Monthly spending in euros"><ErrorNote error={combinedQ.error} /></Panel>
        ) : combinedQ.data ? (
          <CombinedPanel d={combinedQ.data} />
        ) : null}
      </div>}

      {view === 'yearly' && <>
        <Panel
          title="Yearly summary"
          actions={
            yearlyQ.data && yearlyQ.data.length > 0 ? (
              <button className="btn-outline" onClick={() => downloadCsv(yearlyQ.data!)}>
                Export CSV
              </button>
            ) : undefined
          }
        >
          {yearlyQ.loading && !yearlyQ.data ? (
            <Spinner />
          ) : yearlyQ.error ? (
            <ErrorNote error={yearlyQ.error} />
          ) : yearlyQ.data && yearlyQ.data.length > 0 ? (
            <div className="record-list">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className="th">Year</th>
                    <th className="th text-right">Income</th>
                    <th className="th text-right">Spending</th>
                    <th className="th text-right">Net</th>
                    <th className="th text-right">Sent to India</th>
                    <th className="th text-right">INR received</th>
                    <th className="th text-right">Blended</th>
                    <th className="th text-right">Interest + fees</th>
                  </tr>
                </thead>
                <tbody>
                  {yearlyQ.data.map((y) => (
                    <Fragment key={y.year}>
                      <tr
                        className="cursor-pointer border-b border-hairline-light hover:bg-surface-l3 dark:border-hairline dark:hover:bg-surface-2"
                        onClick={() => setOpenYear(openYear === y.year ? null : y.year)}
                      >
                        <td className="td">
                          <button className="inline-flex min-h-8 items-center gap-1 font-semibold text-[var(--accent)]"
                            aria-label={`Spending breakdown for ${y.year}`} aria-expanded={openYear === y.year}
                            onClick={event => { event.stopPropagation(); setOpenYear(openYear === y.year ? null : y.year); }}>
                            <IconChevron className={cx('h-4 w-4', openYear === y.year && 'rotate-90')} />{y.year}
                          </button>
                        </td>
                        <td data-label="Income" className="td text-right tabular-nums text-pos-deep dark:text-pos">{eur(y.income)}</td>
                        <td data-label="Spending" className="td text-right tabular-nums text-neg-deep dark:text-neg">{eur(y.spending)}</td>
                        <td data-label="Net" className={cx('td text-right font-medium tabular-nums', y.net >= 0 ? 'text-pos-deep dark:text-pos' : 'text-neg-deep dark:text-neg')}>{eur(y.net)}</td>
                        <td data-label="Sent to India" className="td text-right tabular-nums">{eur(y.eur_sent_india)}</td>
                        <td data-label="INR received" className="td text-right tabular-nums">{inr(y.inr_received)}</td>
                        <td data-label="Blended rate" className="td text-right tabular-nums text-ink-l2 dark:text-ink-2">{y.blended_rate != null ? num(y.blended_rate, 2) : '–'}</td>
                        <td data-label="Interest & fees" className="td text-right tabular-nums text-ink-l2 dark:text-ink-2">{eur(y.interest_fees)}</td>
                      </tr>
                      {openYear === y.year && (
                        <tr>
                          <td colSpan={8} className="bg-surface-l3/60 px-3 py-2 dark:bg-surface-2">
                            <div className="flex flex-wrap gap-2">
                              {y.by_category.map((c) => (
                                <span key={c.category} className="badge bg-surface-l3 text-ink-l2 dark:bg-surface-3 dark:text-ink-2">
                                  {c.category} · {eur(c.amount)}
                                </span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No data yet" />
          )}
        </Panel>

        <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Panel title="Monthly cash flow">
            {cashflowQ.error ? <ErrorNote error={cashflowQ.error} /> : cashflowQ.loading ? <Spinner /> : cashflowQ.data && cashflowQ.data.flow.length > 0 ? (
              <ResponsiveContainer width="100%" height={300}>
                <BarChart accessibilityLayer data={cashflowQ.data.flow} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                  <CartesianGrid {...REPORT_GRID} vertical={false} />
                  <XAxis dataKey="month" tickFormatter={formatMonth} {...REPORT_AXIS} />
                  <YAxis tickFormatter={eur} width={80} {...REPORT_AXIS} />
                  <Tooltip {...MONTHLY_EUR_TOOLTIP} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="inflow" name="In" fill={CHART.pos} fillOpacity={0.85} radius={[2, 2, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="outflow" name="Out (spending)" fill={CHART.neg} fillOpacity={0.85} radius={[2, 2, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="india" name="To India" fill={CHART.transfer} radius={[2, 2, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState title="No cash flow yet" />
            )}
          </Panel>

          <Panel title="Where income goes">
            {cashflowQ.error ? <ErrorNote error={cashflowQ.error} /> : cashflowQ.loading ? <Spinner /> : cashflowQ.data && cashflowQ.data.sankey.links.length > 0 ? (
              <>
                <ResponsiveContainer width="100%" height={300}>
                  <Sankey
                    data={cashflowQ.data.sankey}
                    nodePadding={16}
                    margin={{ top: 8, right: 124, bottom: 8, left: 8 }}
                    link={<SankeyLink nodes={cashflowQ.data.sankey.nodes} />}
                    node={<SankeyNode />}
                  >
                    <Tooltip formatter={(v) => eur(Number(v))} contentStyle={CHART_TOOLTIP} />
                  </Sankey>
                </ResponsiveContainer>
                <p className="mt-2 text-xs text-ink-l3 dark:text-ink-3">
                  Income {eur(cashflowQ.data.totals.income)} → spending {eur(cashflowQ.data.totals.spending)}, to India{' '}
                  {eur(cashflowQ.data.totals.india)}, saved {eur(cashflowQ.data.totals.saved)} (through{' '}
                  {cashflowQ.data.completeThrough ? formatMonth(cashflowQ.data.completeThrough) : 'now'}).
                </p>
              </>
            ) : (
              <EmptyState title="Not enough data for a flow chart" />
            )}
          </Panel>
        </div>
      </>}
      {view === 'financing' && <>
        <Panel title="Cost of financing">
          {financingQ.loading && !financingQ.data ? (
            <Spinner />
          ) : financingQ.error ? (
            <ErrorNote error={financingQ.error} />
          ) : financingQ.data && financingQ.data.months.length > 0 ? (
            <FinancingPanel fc={financingQ.data} />
          ) : (
            <EmptyState title="No financing costs yet" />
          )}
        </Panel>

        <div className="mt-4 empty:hidden">
          <InsightPanel
            state={insightsQ}
            title="Spending and commitments"
            groups={['commitment', 'shape']}
          />
        </div>
      </>}
      {view === 'shared' && <Panel title="Shared expenses">
        {friendsQ.loading && !friendsQ.data ? (
          <Spinner />
        ) : friendsQ.error ? (
          <ErrorNote error={friendsQ.error} />
        ) : friendsQ.data && friendsQ.data.length > 0 ? (
          <FriendLedger rows={friendsQ.data} />
        ) : (
          <EmptyState
            title="No shared expenses yet"
            hint="Categorize transactions as 'Friend spend (fronted)' or 'Reimbursement' to build the ledger."
          />
        )}
      </Panel>}
    </div>
  );
}

/** Stacked interest + card fees + remittance fees per month, with KPI row and the year-over-year drift. */
function FinancingPanel({ fc }: { fc: FinancingCosts }) {
  const { months, series, totals } = fc;
  const rows = months.map((m, i) => ({
    month: m,
    interest: series.interest[i],
    cardFees: series.cardFees[i],
    remitFees: series.remitFees[i],
  }));
  const last = months.length - 1;
  const lastMonthTotal = series.interest[last] + series.cardFees[last] + series.remitFees[last];

  // Per-year monthly averages (computed, not hardcoded) to show the trend.
  const years = [...new Set(months.map((m) => m.slice(0, 4)))].sort();
  const yearAvg = (year: string): number | null => {
    const idxs = months.map((m, i) => (m.startsWith(year) ? i : -1)).filter((i) => i >= 0);
    if (!idxs.length) return null;
    const total = idxs.reduce((s, i) => s + series.interest[i] + series.cardFees[i] + series.remitFees[i], 0);
    return total / idxs.length;
  };
  const latestYear = years[years.length - 1];
  const prevYear = years.length > 1 ? years[years.length - 2] : null;
  const latestAvg = yearAvg(latestYear) ?? 0;
  const prevAvg = prevYear ? yearAvg(prevYear) : null;

  return (
    <>
      <div className="kpi-band mb-4">
        <KpiCard
          label="Financing costs to date"
          value={eur(totals.all)}
          tone="neg"
          sub={`interest ${eur(totals.interest)} · card fees ${eur(totals.cardFees)} · remittance fees ${eur(totals.remitFees)}`}
        />
        <KpiCard
          label={`Last complete month (${formatMonth(months[last])})`}
          value={eur(lastMonthTotal)}
          tone={lastMonthTotal > 0 ? 'warn' : 'neutral'}
        />
        <KpiCard
          label={`${latestYear} monthly average`}
          value={`${eur(latestAvg)}/mo`}
          tone={prevAvg !== null && latestAvg > prevAvg ? 'neg' : 'neutral'}
          sub={prevAvg !== null ? `${prevYear}: ${eur(prevAvg)}/mo` : undefined}
        />
      </div>
      <ResponsiveContainer width="100%" height={280}>
        <BarChart accessibilityLayer data={rows} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
          <CartesianGrid {...REPORT_GRID} vertical={false} />
          <XAxis dataKey="month" tickFormatter={formatMonth} {...REPORT_AXIS} />
          <YAxis tickFormatter={eur} width={80} {...REPORT_AXIS} />
          <Tooltip {...MONTHLY_EUR_TOOLTIP} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="interest" name="Interest" stackId="fin" fill={PALETTE[2]} isAnimationActive={false} />
          <Bar dataKey="cardFees" name="Bank/card fees" stackId="fin" fill={PALETTE[0]} isAnimationActive={false} />
          <Bar dataKey="remitFees" name="Remittance fees" stackId="fin" fill={PALETTE[3]} radius={[2, 2, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
      {prevAvg !== null && (
        <p className="mt-2 text-xs text-ink-l3 dark:text-ink-3">
          Average financing costs were {eur(prevAvg)}/mo in {prevYear} vs {eur(latestAvg)}/mo in {latestYear}
          {prevAvg > 0 && ` (${num(latestAvg / prevAvg, 1)}× the previous average)`}.
        </p>
      )}
    </>
  );
}

/** Fronted vs repaid per counterparty. Negative net (amber) = they still owe you. */
function FriendLedger({ rows }: { rows: FriendLedgerRow[] }) {
  const totalNet = rows.reduce((s, r) => s + r.net, 0);
  return (
    <>
      <div className="record-list">
        <table className="w-full">
          <thead>
            <tr>
              <th className="th">Person</th>
              <th className="th text-right">Fronted</th>
              <th className="th text-right">Repaid</th>
              <th className="th text-right">Net</th>
              <th className="th text-right">Last activity</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.counterparty} className="border-b border-hairline-light last:border-0 dark:border-hairline">
                <td className="td font-medium">
                  {r.counterparty}{' '}
                  <span className="text-xs font-normal text-ink-l3 dark:text-ink-3">· {r.txnCount} txn{r.txnCount === 1 ? '' : 's'}</span>
                </td>
                <td data-label="Fronted" className="td text-right tabular-nums text-ink-l2 dark:text-ink-2">{eur(Math.abs(r.fronted))}</td>
                <td data-label="Repaid" className="td text-right tabular-nums text-ink-l2 dark:text-ink-2">{eur(r.repaid)}</td>
                <td data-label="Net"
                  className={cx(
                    'td text-right font-medium tabular-nums',
                    r.net < -0.005
                      ? 'text-warn-deep dark:text-warn'
                      : r.net > 0.005
                        ? 'text-pos-deep dark:text-pos'
                        : 'text-ink-l2 dark:text-ink-2',
                  )}
                >
                  {eur(r.net)}
                </td>
                <td data-label="Last activity" className="td text-right tabular-nums text-ink-l2 dark:text-ink-2">{formatDate(r.lastDate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-ink-l3 dark:text-ink-3">
        Overall net is {eur(totalNet)}. Amber balances show amounts still outstanding. Positive balances mean
        recorded repayments exceed the amount fronted.
      </p>
    </>
  );
}

/** Color a Sankey node/flow by what it represents. */
function sankeyColor(name: string, index?: number): string {
  if (index === 0 || name === 'Income') return CHART.brass; // brass source
  if (name === 'To India') return CHART.transfer; // transfer
  if (name === 'Saved') return CHART.pos; // saved
  return CHART.neg; // spending category
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function SankeyNode(props: any) {
  const { x, y, width, height, index, payload, containerWidth } = props;
  const isOut = x + width + 6 > containerWidth;
  const nodeFill = sankeyColor(payload.name, index);
  return (
    <Layer key={`node-${index}`}>
      <Rectangle x={x} y={y} width={width} height={height} fill={nodeFill} fillOpacity={0.9} radius={2} />
      <text
        x={isOut ? x - 6 : x + width + 6}
        y={y + height / 2}
        textAnchor={isOut ? 'end' : 'start'}
        dominantBaseline="middle"
        className="fill-ink-l1 dark:fill-ink-1"
        fontSize={12}
      >
        <title>{payload.name}</title>
        {payload.name.length > 16 ? `${payload.name.slice(0, 15)}…` : payload.name}
      </text>
    </Layer>
  );
}

/** Each flow ribbon is tinted by its destination and drawn opaque enough to read
 *  on the warm-paper (light) background — the flat 22%-brass links were invisible. */
function SankeyLink(props: any) {
  const { sourceX, sourceY, sourceControlX, targetControlX, targetX, targetY, linkWidth, index, payload, nodes } = props;
  const tgt = payload?.target;
  const targetName = typeof tgt === 'object' ? tgt?.name : nodes?.[tgt]?.name;
  const color = sankeyColor(targetName ?? '');
  return (
    <path
      key={`link-${index}`}
      d={`M${sourceX},${sourceY}C${sourceControlX},${sourceY} ${targetControlX},${targetY} ${targetX},${targetY}`}
      fill="none"
      stroke={color}
      strokeWidth={Math.max(1, linkWidth)}
      strokeOpacity={0.4}
    />
  );
}

/**
 * One spending figure per month across both books.
 *
 * No double counting: the euros sent to India are not euro-book spending (they are
 * transfers to the external sink), and they are not counted here either — what is
 * counted is where that money actually went once it landed, taken from the Indian
 * book and converted at the ECB monthly rate. Family support stays its own line,
 * the same way "Sent to India" is kept out of euro spending.
 */
function CombinedPanel({ d }: { d: CombinedSpending }) {
  const rows = d.months;
  if (rows.length === 0) return <Panel title="Monthly spending in euros"><EmptyState title="No months yet" /></Panel>;
  const deOnly = rows.filter((r) => r.germany > 0 && r.indiaOwn + r.indiaFamily === 0).length;
  const inOnly = rows.filter((r) => r.germany === 0 && r.indiaOwn + r.indiaFamily > 0).length;
  const shareIndia = d.totals.total > 0 ? (d.totals.indiaOwn + d.totals.indiaFamily) / d.totals.total : 0;

  return (
    <Panel title="Monthly spending in euros">
      <div className="kpi-band mb-4">
        <KpiCard label="Monthly average" value={eur(d.averages.total)} hero
          sub={`${rows.length} months · ${Math.round(shareIndia * 100)}% in India`} />
        <KpiCard label="Germany" value={eur(d.averages.germany)} sub="Monthly average" />
        <KpiCard label="India · personal" value={eur(d.averages.indiaOwn)} sub="Monthly average, converted" />
        <KpiCard label="India · family" value={eur(d.averages.indiaFamily)} sub="Monthly average, converted" />
      </div>

      <ResponsiveContainer width="100%" height={300}>
        <BarChart accessibilityLayer data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid {...REPORT_GRID} vertical={false} />
          <XAxis dataKey="month" tickFormatter={formatMonth} {...REPORT_AXIS} minTickGap={18} />
          <YAxis tickFormatter={eur} width={76} {...REPORT_AXIS} />
          <Tooltip {...MONTHLY_EUR_TOOLTIP} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="germany" name="Germany" stackId="a" fill={PALETTE[0]} isAnimationActive={false} />
          <Bar dataKey="indiaOwn" name="India · personal" stackId="a" fill={PALETTE[2]} isAnimationActive={false} />
          <Bar dataKey="indiaFamily" name="India · family" stackId="a" fill={PALETTE[3]} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>

      <p className="mt-3 text-[13px] leading-relaxed text-[var(--muted)]">
        Personal spending averages <strong className="text-[var(--ink)]">{eur(d.averages.consumption)} a month</strong> excluding family support.
        Transfers between ledgers are excluded. INR spending uses the local ECB monthly rates.
        {inOnly + deOnly > 0 && ` Only one ledger shows spending in ${inOnly + deOnly} of these months.`}
      </p>

      <div className="record-list mt-4">
        <table className="w-full">
          <thead>
            <tr>
              <th className="th">Month</th>
              <th className="th text-right">Germany</th>
              <th className="th text-right">India · personal</th>
              <th className="th text-right">India · family</th>
              <th className="th text-right">Total</th>
              <th className="th text-right">₹/€</th>
            </tr>
          </thead>
          <tbody>
            {[...rows].reverse().map((r) => (
              <tr key={r.month} className="border-b border-hairline-light last:border-0 dark:border-hairline">
                <td className="td font-medium">{formatMonth(r.month)}</td>
                <td data-label="Germany" className="td text-right tabular-nums">{eur(r.germany)}</td>
                <td data-label="India · personal" className="td text-right tabular-nums">{r.indiaOwn ? eur(r.indiaOwn) : '–'}</td>
                <td data-label="India · family" className="td text-right tabular-nums">{r.indiaFamily ? eur(r.indiaFamily) : '–'}</td>
                <td data-label="Total" className="td text-right font-semibold tabular-nums">{eur(r.total)}</td>
                <td data-label="₹/€" className="td text-right tabular-nums text-ink-l3 dark:text-ink-3">
                  {r.eurInr ? num(r.eurInr, 1) : '–'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>


    </Panel>
  );
}
