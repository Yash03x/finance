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
import { CHART_TOOLTIP, MONTHLY_EUR_TOOLTIP, PALETTE, REPORT_AXIS, REPORT_GRID } from '../lib/chartTheme';

export default function Reports() {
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
      <PageHeader title="Reports" subtitle="Year-by-year totals for tax/records, and where your money flows." />

      <div className="mb-4">
        {combinedQ.loading && !combinedQ.data ? (
          <Panel title="Total monthly spending — Germany + India"><Spinner /></Panel>
        ) : combinedQ.error ? (
          <Panel title="Total monthly spending — Germany + India"><ErrorNote error={combinedQ.error} /></Panel>
        ) : combinedQ.data ? (
          <CombinedPanel d={combinedQ.data} />
        ) : null}
      </div>

      <Panel
        title="Yearly summary"
        actions={
          yearlyQ.data && yearlyQ.data.length > 0 ? (
            <button className="btn-outline text-xs" onClick={() => downloadCsv(yearlyQ.data!)}>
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
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px]">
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
                      <td className="td font-semibold">{y.year}</td>
                      <td className="td text-right tabular-nums text-pos-deep dark:text-pos">{eur(y.income)}</td>
                      <td className="td text-right tabular-nums text-neg-deep dark:text-neg">{eur(y.spending)}</td>
                      <td className={cx('td text-right font-medium tabular-nums', y.net >= 0 ? 'text-pos-deep dark:text-pos' : 'text-neg-deep dark:text-neg')}>{eur(y.net)}</td>
                      <td className="td text-right tabular-nums">{eur(y.eur_sent_india)}</td>
                      <td className="td text-right tabular-nums">{inr(y.inr_received)}</td>
                      <td className="td text-right tabular-nums text-ink-l2 dark:text-ink-2">{y.blended_rate != null ? num(y.blended_rate, 2) : '–'}</td>
                      <td className="td text-right tabular-nums text-ink-l2 dark:text-ink-2">{eur(y.interest_fees)}</td>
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
        <Panel title="Cashflow — money in vs out by month">
          {cashflowQ.data && cashflowQ.data.flow.length > 0 ? (
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={cashflowQ.data.flow} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                <CartesianGrid {...REPORT_GRID} vertical={false} />
                <XAxis dataKey="month" tickFormatter={formatMonth} {...REPORT_AXIS} />
                <YAxis tickFormatter={eur} width={70} {...REPORT_AXIS} />
                <Tooltip {...MONTHLY_EUR_TOOLTIP} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="inflow" name="In" fill="#5BC98A" fillOpacity={0.85} radius={[2, 2, 0, 0]}  isAnimationActive={false}/>
                <Bar dataKey="outflow" name="Out (spending)" fill="#E36B62" fillOpacity={0.85} radius={[2, 2, 0, 0]}  isAnimationActive={false}/>
                <Bar dataKey="india" name="To India" fill="#A79BE0" radius={[2, 2, 0, 0]}  isAnimationActive={false}/>
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <EmptyState title="No cashflow yet" />
          )}
        </Panel>

        <Panel title="Where income goes">
          {cashflowQ.data && cashflowQ.data.sankey.links.length > 0 ? (
            <>
              <ResponsiveContainer width="100%" height={300}>
                <Sankey
                  data={cashflowQ.data.sankey}
                  nodePadding={16}
                  margin={{ top: 8, right: 90, bottom: 8, left: 8 }}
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

      <div className="mt-4">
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
      </div>

      {/* Reads on from the financing chart: what the ledger is committed to, and
          what shape the money has once the bills are paid. */}
      <div className="mt-4 empty:hidden">
        <InsightPanel
          state={insightsQ}
          title="Commitments & shape — what the numbers say"
          groups={['commitment', 'shape']}
        />
      </div>

      <div className="mt-4">
        <Panel title="Shared expenses">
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
        </Panel>
      </div>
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
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <KpiCard
          label="All-time cost of financing"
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
        <BarChart data={rows} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
          <CartesianGrid {...REPORT_GRID} vertical={false} />
          <XAxis dataKey="month" tickFormatter={formatMonth} {...REPORT_AXIS} />
          <YAxis tickFormatter={eur} width={70} {...REPORT_AXIS} />
          <Tooltip {...MONTHLY_EUR_TOOLTIP} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="interest" name="Interest" stackId="fin" fill={PALETTE[2]}  isAnimationActive={false}/>
          <Bar dataKey="cardFees" name="Bank/card fees" stackId="fin" fill={PALETTE[0]}  isAnimationActive={false}/>
          <Bar dataKey="remitFees" name="Remittance fees" stackId="fin" fill={PALETTE[3]} radius={[2, 2, 0, 0]}  isAnimationActive={false}/>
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
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px]">
          <thead>
            <tr>
              <th className="th">Counterparty</th>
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
                  <span className="text-[10.5px] font-normal text-ink-l3 dark:text-ink-3">· {r.txnCount} txn{r.txnCount === 1 ? '' : 's'}</span>
                </td>
                <td className="td text-right tabular-nums text-ink-l2 dark:text-ink-2">{eur(Math.abs(r.fronted))}</td>
                <td className="td text-right tabular-nums text-ink-l2 dark:text-ink-2">{eur(r.repaid)}</td>
                <td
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
                <td className="td text-right tabular-nums text-ink-l2 dark:text-ink-2">{formatDate(r.lastDate)}</td>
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
  if (index === 0 || name === 'Income') return '#C9A96D'; // brass source
  if (name === 'To India') return '#A79BE0'; // transfer
  if (name === 'Saved') return '#5BC98A'; // saved
  return '#E36B62'; // spending category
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
        fontSize={11}
      >
        {payload.name}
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
  if (rows.length === 0) return <Panel title="Total monthly spending — Germany + India"><EmptyState title="No months yet" /></Panel>;
  const deOnly = rows.filter((r) => r.germany > 0 && r.indiaOwn + r.indiaFamily === 0).length;
  const inOnly = rows.filter((r) => r.germany === 0 && r.indiaOwn + r.indiaFamily > 0).length;
  const shareIndia = d.totals.total > 0 ? (d.totals.indiaOwn + d.totals.indiaFamily) / d.totals.total : 0;

  return (
    <Panel title="Total monthly spending — Germany + India">
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Germany" value={eur(d.averages.germany)} sub="avg / month" tone="neg" />
        <KpiCard label="India — your own" value={eur(d.averages.indiaOwn)} sub="avg / month, converted" tone="neg" />
        <KpiCard label="India — family" value={eur(d.averages.indiaFamily)} sub="avg / month, converted" />
        <KpiCard
          label="Everything"
          value={eur(d.averages.total)}
          sub={`avg / month · India is ${Math.round(shareIndia * 100)}% of it`}
          tone="neg"
        />
      </div>

      <ResponsiveContainer width="100%" height={300}>
        <BarChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid {...REPORT_GRID} vertical={false} />
          <XAxis dataKey="month" tickFormatter={formatMonth} tick={{ fontSize: 9, fill: '#716C61' }} minTickGap={6} />
          <YAxis tickFormatter={eur} width={76} tick={{ fontSize: 9, fill: '#716C61' }} />
          <Tooltip {...MONTHLY_EUR_TOOLTIP} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Bar dataKey="germany" name="Germany" stackId="a" fill={PALETTE[0]}  isAnimationActive={false}/>
          <Bar dataKey="indiaOwn" name="India — own spending" stackId="a" fill={PALETTE[2]}  isAnimationActive={false}/>
          <Bar dataKey="indiaFamily" name="India — family support" stackId="a" fill={PALETTE[3]} radius={[3, 3, 0, 0]}  isAnimationActive={false}/>
        </BarChart>
      </ResponsiveContainer>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[620px]">
          <thead>
            <tr>
              <th className="th">Month</th>
              <th className="th text-right">Germany</th>
              <th className="th text-right">India — own</th>
              <th className="th text-right">India — family</th>
              <th className="th text-right">Total</th>
              <th className="th text-right">₹/€</th>
            </tr>
          </thead>
          <tbody>
            {[...rows].reverse().map((r) => (
              <tr key={r.month} className="border-b border-hairline-light last:border-0 dark:border-hairline">
                <td className="td font-medium">{formatMonth(r.month)}</td>
                <td className="td text-right tabular-nums">{eur(r.germany)}</td>
                <td className="td text-right tabular-nums">{r.indiaOwn ? eur(r.indiaOwn) : '–'}</td>
                <td className="td text-right tabular-nums">{r.indiaFamily ? eur(r.indiaFamily) : '–'}</td>
                <td className="td text-right font-semibold tabular-nums">{eur(r.total)}</td>
                <td className="td text-right tabular-nums text-ink-l3 dark:text-ink-3">
                  {r.eurInr ? num(r.eurInr, 1) : '–'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="mt-3 text-xs text-ink-l3 dark:text-ink-3">
        The report excludes transfers between books and converts INR expenses at the ECB monthly reference rate.
        Personal spending across both books, excluding family support, averages <span className="text-ink-l2 dark:text-ink-2">{eur(d.averages.consumption)}/month</span>.
        {inOnly > 0 || deOnly > 0
          ? ` Data coverage differs. The Indian book starts ${formatMonth(rows[0].month)} and the euro book ${formatMonth(
              rows.find((r) => r.germany > 0)?.month ?? rows[0].month,
            )}, so ${inOnly} early month${inOnly === 1 ? ' is' : 's are'} India-only${
              deOnly > 0 ? ` and ${deOnly} Germany-only` : ''
            } — the combined line is only fully comparable where both overlap.`
          : ''}
      </p>
    </Panel>
  );
}
