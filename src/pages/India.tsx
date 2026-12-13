// The INR ledger is separate from the EUR net worth summary.

import {
  ResponsiveContainer,
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from 'recharts';
import { api, useApi } from '../api/client';
import type { IndiaOverview, IndiaCardPoint } from '../api/client';
import { Panel, PageHeader, KpiCard, Badge, Spinner, ErrorNote, EmptyState } from '../components/ui';
import { InsightPanel } from '../components/Insights';
import { inr, inrNum, pct, formatDate, formatMonth, cx } from '../lib/format';
import { CHART, CHART_CURSOR, CHART_TICK, CHART_TOOLTIP, CHART_TOOLTIP_LABEL, PALETTE } from '../lib/chartTheme';

/** Put the minus sign before the currency symbol. */
const inrSigned = (n: number) => (n < 0 ? '−' : '') + inr(Math.abs(n));

/** One lakh is 100,000. */
const lakh = (n: number) => `${inrNum(n / 100000, 1)} lakh`;

/** Short labels for rupee amounts in thousands and lakhs. */
const axisInr = (v: number) => {
  const a = Math.abs(v);
  if (a >= 100000) return `₹${inrNum(v / 100000, a >= 1000000 ? 0 : 1)}L`;
  if (a >= 1000) return `₹${inrNum(Math.round(v / 1000))}k`;
  return `₹${inrNum(v, 0)}`;
};

/** "2025-08" -> "Aug 25". Short enough for a dense axis, still unambiguous across years. */
const monthTick = (m: string) => `${formatMonth(m).slice(0, 3)} ${m.slice(2, 4)}`;

const monthAxis = {
  dataKey: 'month',
  tickFormatter: (m: string) => monthTick(String(m)),
  tick: CHART_TICK,
  tickLine: false,
  axisLine: { stroke: CHART.grid },
};
const rupeeAxis = { tickFormatter: axisInr, tick: CHART_TICK, tickLine: false, axisLine: false };
const rupeeTooltip = {
  formatter: (v: number | string, name: string): [string, string] => [inr(Number(v)), name],
  labelFormatter: (m: string) => formatMonth(String(m)),
  contentStyle: CHART_TOOLTIP,
  labelStyle: CHART_TOOLTIP_LABEL,
};

const C = {
  fromGermany: PALETTE[1], // green — money arriving
  family: PALETTE[0], // brass — money passed on
  card: PALETTE[2], // red — debt being paid down
  investment: PALETTE[3],
};

export default function India() {
  const q = useApi(() => api.india(), []);
  const insightsQ = useApi(() => api.insights('IN'), []);

  if (q.loading && !q.data) {
    return (
      <div>
        <PageHeader title="India" />
        <Spinner label="Reading the Indian book…" />
      </div>
    );
  }
  if (q.error) {
    return (
      <div>
        <PageHeader title="India" />
        <ErrorNote error={q.error} />
      </div>
    );
  }
  const d = q.data!;
  const { totals, card, conduit } = d;
  const dataThrough = d.accounts.length > 0 && d.accounts.every((a) => a.data_through)
    ? d.accounts.map((a) => a.data_through!).sort()[0]
    : null;

  const conduitRows = conduit.months.map((month, i) => ({
    month,
    fromGermany: conduit.fromGermany[i] ?? 0,
    familySupport: conduit.familySupport[i] ?? 0,
    cardPayments: conduit.cardPayments[i] ?? 0,
    invested: conduit.invested[i] ?? 0,
  }));
  const conduitIn = conduitRows.reduce((s, r) => s + r.fromGermany, 0);
  const conduitOut = conduitRows.reduce((s, r) => s + r.familySupport + r.cardPayments + r.invested, 0);
  const latestContribution = [...conduit.invested].reverse().find((v) => v > 0) ?? 0;

  const famTotal = d.familyMonthly.reduce((s, m) => s + m.amount, 0);
  const famAvg = d.familyMonthly.length > 0 ? famTotal / d.familyMonthly.length : 0;

  const spendTotal = d.spendByCategory.reduce((s, c) => s + c.amount, 0);
  // Bars are scaled against the listed rows; the sentence quotes the true all-time
  // figure, which is larger when more than 10 people are involved.
  const peopleListed = d.topPeople.reduce((s, p) => s + p.total, 0);

  return (
    <div>
      <PageHeader
        title="India"
        subtitle="Balances and transactions are shown in rupees. The euro net worth summary excludes these accounts."
        actions={
          <div className="flex flex-wrap justify-end gap-2">
            {dataThrough && <Badge tone="green">updated through {formatDate(dataThrough)}</Badge>}
            {d.completeThrough && <Badge tone="indigo">complete months through {formatMonth(d.completeThrough)}</Badge>}
          </div>
        }
      />

      {/* ---- Hero KPIs ---- */}
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Remittances received"
          value={inr(totals.fromGermany)}
          tone="brass"
          sub={`all-time inflow · ${lakh(totals.fromGermany)}`}
        />
        <KpiCard
          label="Family support"
          value={inr(totals.familySupport)}
          sub={`all-time · ${lakh(totals.familySupport)}`}
        />
        <KpiCard
          label="Card balance"
          value={inrSigned(card.balance)}
          tone="neg"
          sub={
            card.limit
              ? `limit ${inr(card.limit)} · ${pct(card.utilisation, 0)} used`
              : 'no credit limit recorded'
          }
        />
        <KpiCard
          label="Investment balance"
          value={inr(totals.invested)}
          tone="pos"
          sub={latestContribution > 0 ? `latest monthly contribution · ${inr(latestContribution)}` : undefined}
        />
      </div>

      <div className="mb-4 empty:hidden">
        <InsightPanel state={insightsQ} title="INR account insights" />
      </div>

      <PaymentBreakdown d={d} />

      <div className="mt-4">
        <Panel title="Monthly remittances and payments">
          {conduitRows.length === 0 ? (
            <EmptyState title="No months to show yet" />
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-baseline gap-x-5 gap-y-1 text-[12.5px]">
                <span className="text-ink-l2 dark:text-ink-2">
                  Remittances received{' '}
                  <span className="font-semibold tabular-nums text-pos-deep dark:text-pos">{inr(conduitIn)}</span>
                </span>
                <span className="text-ink-l2 dark:text-ink-2">
                  Payments and contributions{' '}
                  <span className="font-semibold tabular-nums text-ink-l1 dark:text-ink-1">{inr(conduitOut)}</span>
                </span>
                <span className="text-ink-l3 dark:text-ink-3">
                  over {conduitRows.length} months
                </span>
              </div>
              <div className="w-full">
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={conduitRows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} vertical={false} />
                    <XAxis {...monthAxis} minTickGap={8} />
                    <YAxis {...rupeeAxis} width={78} />
                    <Tooltip {...rupeeTooltip} cursor={CHART_CURSOR} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="fromGermany" name="Remittances received" stackId="in" fill={C.fromGermany} radius={[3, 3, 0, 0]}  isAnimationActive={false}/>
                    <Bar dataKey="familySupport" name="To family" stackId="out" fill={C.family}  isAnimationActive={false}/>
                    <Bar dataKey="cardPayments" name="Card payments" stackId="out" fill={C.card}  isAnimationActive={false}/>
                    <Bar dataKey="invested" name="Investment contributions" stackId="out" fill={C.investment} radius={[3, 3, 0, 0]}  isAnimationActive={false}/>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-2 text-xs text-ink-l3 dark:text-ink-3">
                Each left bar shows incoming remittances. The stacked bar combines family support,
                card payments and investment contributions recorded that month.
              </p>
            </>
          )}
        </Panel>
      </div>

      <div className="mt-4">
        <MonthlyIncomeChart rows={d.monthlyHistory} />
      </div>

      <div className="mt-4">
        <CardPanel card={card} />
      </div>

      {/* ---- Family support over time ---- */}
      <div className="mt-4">
        <Panel title={`Family support, month by month${d.familyMonthly.length ? ` (last ${d.familyMonthly.length})` : ''}`}>
          {d.familyMonthly.length === 0 ? (
            <EmptyState title="No family support in this window" />
          ) : (
            <>
              <div className="w-full">
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={d.familyMonthly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} vertical={false} />
                    <XAxis {...monthAxis} minTickGap={8} />
                    <YAxis {...rupeeAxis} width={78} />
                    <Tooltip {...rupeeTooltip} cursor={CHART_CURSOR} />
                    {famAvg > 0 && <ReferenceLine y={famAvg} stroke={CHART.brass} strokeDasharray="4 4" />}
                    <Bar dataKey="amount" name="To family" fill={C.family} radius={[3, 3, 0, 0]}  isAnimationActive={false}/>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-2 text-xs text-ink-l3 dark:text-ink-3">
                A total of {inr(famTotal)} over {d.familyMonthly.length} months, averaging{' '}
                <span className="text-ink-l2 dark:text-ink-2">{inr(famAvg)}</span> per month.
                The average includes months with no recorded payments.
              </p>
            </>
          )}
        </Panel>
      </div>

      {/* ---- Where it goes / people ---- */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Spending by category">
          {d.spendByCategory.length === 0 ? (
            <EmptyState title="No spending categorised yet" />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[380px]">
                  <thead>
                    <tr>
                      <th className="th">Category</th>
                      <th className="th text-right">Total</th>
                      <th className="th text-right">Txns</th>
                      <th className="th w-[32%]">Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.spendByCategory.map((c, i) => (
                      <ShareRow key={c.category} amount={c.amount} count={c.count} total={spendTotal} index={i}>
                        <td className="td font-medium">{c.category}</td>
                      </ShareRow>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-ink-l3 dark:text-ink-3">
                Personal spending totals {inr(spendTotal)}. This excludes family support, transfers to individuals,
                interest and fees.
              </p>
            </>
          )}
        </Panel>

        <Panel title="Person transfers">
          {d.topPeople.length === 0 ? (
            <EmptyState title="No person-to-person transfers found" hint="Nothing in the Indian book is categorised as a transfer to a person." />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[380px]">
                  <thead>
                    <tr>
                      <th className="th">Person</th>
                      <th className="th text-right">Sent</th>
                      <th className="th text-right">Times</th>
                      <th className="th w-[28%]">Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.topPeople.map((p, i) => (
                      <ShareRow key={p.counterparty} amount={p.total} count={p.count} total={peopleListed} index={i}>
                        <td className="td max-w-[200px] truncate font-medium" title={p.counterparty}>
                          {p.counterparty}
                        </td>
                      </ShareRow>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-ink-l3 dark:text-ink-3">
                Total transfers to individuals amount to {inr(totals.personTransfers)}.
                Each bar shows a share of the {inr(peopleListed)} sent to the recipients listed above.
              </p>
            </>
          )}
        </Panel>
      </div>

      {/* ---- Accounts ---- */}
      <div className="mt-4">
        <div className="microlabel mb-2">Indian accounts · all balances in ₹</div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {d.accounts.map((a) => (
            <div key={a.id} className="card relative z-[1] p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="truncate text-[12.5px] font-medium text-ink-l1 dark:text-ink-1" title={a.name}>
                  {a.name}
                </div>
                <Badge tone={a.type === 'credit_card' ? 'red' : a.type === 'wallet' ? 'violet' : 'slate'}>
                  {a.type.replace('_', ' ')}
                </Badge>
              </div>
              <div
                className={cx(
                  'mt-2 text-[17px] font-semibold tabular-nums',
                  a.balance < 0 ? 'text-neg-deep dark:text-neg' : a.balance > 0 ? 'text-pos-deep dark:text-pos' : 'text-ink-l2 dark:text-ink-2',
                )}
              >
                {inrSigned(a.balance)}
              </div>
              <div className="mt-1 text-[10.5px] text-ink-l3 dark:text-ink-3" title={a.coverage_note ?? undefined}>
                {a.data_through ? `updated through ${formatDate(a.data_through)}` : 'coverage not confirmed'}
              </div>
              <div className="mt-1 text-[10.5px] text-ink-l3 dark:text-ink-3">
                {a.lastTxnDate ? `last transaction ${formatDate(a.lastTxnDate)}` : 'no transactions'}
                {a.credit_limit ? ` · limit ${inr(a.credit_limit)}` : ''}
              </div>
              {a.lastBalanceCheck && (
                <div className="mt-1 text-[10.5px] text-ink-l3 dark:text-ink-3">
                  {a.lastBalanceCheck.drift === 0
                    ? `balance matched ${formatDate(a.lastBalanceCheck.date)}`
                    : `balance difference ${inr(a.lastBalanceCheck.drift)} at ${formatDate(a.lastBalanceCheck.date)}`}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function ShareRow({ children, amount, count, total, index }: {
  children: React.ReactNode;
  amount: number;
  count: number;
  total: number;
  index: number;
}) {
  const width = total > 0 ? Math.max(1.5, (amount / total) * 100) : 0;
  return (
    <tr className="border-b border-hairline-light last:border-0 dark:border-hairline">
      {children}
      <td className="td text-right tabular-nums">{inr(amount)}</td>
      <td className="td text-right tabular-nums text-ink-l3 dark:text-ink-3">{count}</td>
      <td className="td">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-l3 dark:bg-surface-3">
          <div
            className="h-full rounded-full"
            style={{ width: `${width}%`, backgroundColor: PALETTE[index % PALETTE.length] }}
          />
        </div>
      </td>
    </tr>
  );
}

/** The breakdown combines time periods. Show the period behind each figure. */
function PaymentBreakdown({ d }: { d: IndiaOverview }) {
  const { totals, conduit } = d;
  const cardPaid = conduit.cardPayments.reduce((s, v) => s + v, 0);
  const legs = [
    { label: 'Family support', value: totals.familySupport, cls: 'bg-brass' },
    { label: 'Card payments', value: cardPaid, cls: 'bg-neg' },
    { label: 'Transfers to individuals', value: totals.personTransfers, cls: 'bg-trf' },
    { label: 'Personal spending', value: totals.ownSpending, cls: 'bg-ink-l3 dark:bg-ink-3' },
    { label: 'Investment balance', value: totals.invested, cls: 'bg-pos' },
  ].filter((l) => l.value > 0);
  const out = legs.reduce((s, l) => s + l.value, 0) || 1;
  const arrived = totals.fromGermany;

  return (
    <Panel title="Payments and investments">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="text-[12.5px] text-ink-l2 dark:text-ink-2">Total remittances received</span>
        <span className="text-[19px] font-semibold tabular-nums text-pos-deep dark:text-pos">{inr(arrived)}</span>
      </div>

      <div className="mt-3 flex h-3 w-full overflow-hidden rounded-full bg-surface-l3 dark:bg-surface-3">
        {legs.map((l) => (
          <div key={l.label} className={cx('h-full', l.cls)} style={{ width: `${(l.value / out) * 100}%` }} title={l.label} />
        ))}
      </div>

      <ul className="mt-4 space-y-2">
        {legs.map((l) => (
          <li key={l.label} className="flex items-baseline justify-between gap-3 text-[12.5px]">
            <span className="flex items-center gap-2 text-ink-l2 dark:text-ink-2">
              <span className={cx('h-2 w-2 shrink-0 rounded-full', l.cls)} />
              {l.label}
            </span>
            <span className="tabular-nums text-ink-l1 dark:text-ink-1">
              {inr(l.value)}
              <span className="ml-2 text-ink-l3 dark:text-ink-3">{Math.round((l.value / out) * 100)}%</span>
            </span>
          </li>
        ))}
      </ul>

      <p className="mt-4 text-[12.5px] leading-relaxed text-ink-l2 dark:text-ink-2">
        Percentages use the sum of the listed amounts.
        {cardPaid > 0 && ` Card payments cover the ${conduit.months.length} months in the chart below.`}
        {' '}Other expenses cover the full history. Investments use the current balance.
      </p>
    </Panel>
  );
}

function CardPanel({ card }: { card: IndiaOverview['card'] }) {
  const decline = findBalanceDecline(card.trajectory);
  const owedNow = Math.max(0, -card.balance);

  return (
    <Panel title="Credit card history">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Interest and fees"
          value={inr(card.totalBled)}
          tone="neg"
          sub={`interest ${inr(card.interestPaid)} + fees ${inr(card.feesPaid)}`}
        />
        <Stat
          label="Late payment fees"
          value={inr(card.lateFeeTotal)}
          tone="warn"
          sub={
            card.lateFeeCount > 0
              ? `${card.lateFeeCount} recorded · avg ${inr(card.lateFeeTotal / card.lateFeeCount)}`
              : 'none recorded'
          }
        />
        <Stat
          label="Highest amount owed"
          value={inr(card.peakDebt)}
          tone="neg"
          sub={card.peakMonth ? `owed in ${formatMonth(card.peakMonth)}` : undefined}
        />
        <Stat
          label="Current balance"
          value={inrSigned(card.balance)}
          tone={owedNow > 0 ? 'neg' : 'pos'}
          sub={card.limit ? `${pct(card.utilisation, 0)} of the ${inr(card.limit)} limit` : undefined}
        />
      </div>

      {card.trajectory.length > 1 && (
        <div className="mt-4 w-full">
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={card.trajectory} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="inrCardBalance" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={CHART.neg} stopOpacity={0.05} />
                  <stop offset="100%" stopColor={CHART.neg} stopOpacity={0.32} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} vertical={false} />
              <XAxis {...monthAxis} minTickGap={16} />
              <YAxis
                {...rupeeAxis}
                tickFormatter={(v: number) => (Number(v) < 0 ? '−' : '') + axisInr(Math.abs(Number(v)))}
                width={86}
              />
              <Tooltip {...rupeeTooltip} formatter={(v: number | string) => [inrSigned(Number(v)), 'Month-end balance']} />
              <ReferenceLine y={0} stroke={CHART.pos} strokeDasharray="4 4" />
              <Area
                dataKey="balance"
                name="Month-end balance"
                stroke={CHART.neg}
                strokeWidth={2}
                fill="url(#inrCardBalance)"
                dot={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      {decline && (
        <div className="mt-4 rounded-ctl border border-warn/35 bg-warn-dim px-3 py-2.5 text-[12.5px] leading-relaxed text-ink-l1 dark:text-ink-1">
          The month-end balance changed from{' '}
          <span className="font-medium tabular-nums">{inrSigned(decline.before.balance)}</span> in {formatMonth(decline.before.month)}
          {' '}to <span className="font-medium tabular-nums">{inrSigned(decline.after.balance)}</span> in {formatMonth(decline.after.month)}.
        </div>
      )}

      <p className="mt-3 text-xs text-ink-l3 dark:text-ink-3">
        Negative month-end balances indicate debt. Recorded interest and fees total {inr(card.totalBled)}.
      </p>
    </Panel>
  );
}

/** Show a decline after the highest prior month-end balance if that balance still exceeds or equals today's. */
function findBalanceDecline(traj: IndiaCardPoint[]): { before: IndiaCardPoint; after: IndiaCardPoint } | null {
  if (traj.length < 3) return null;
  const last = traj[traj.length - 1];
  let bestIdx = -1;
  for (let i = 0; i < traj.length - 1; i++) {
    if (bestIdx === -1 || traj[i].balance > traj[bestIdx].balance) bestIdx = i;
  }
  if (bestIdx < 0) return null;
  const before = traj[bestIdx];
  const after = traj[bestIdx + 1];
  if (before.balance < last.balance || after.balance >= before.balance) return null;
  return { before, after };
}

function Stat({
  label,
  value,
  sub,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: 'neutral' | 'pos' | 'neg' | 'warn';
}) {
  const toneClass =
    tone === 'pos'
      ? 'text-pos-deep dark:text-pos'
      : tone === 'neg'
        ? 'text-neg-deep dark:text-neg'
        : tone === 'warn'
          ? 'text-warn-deep dark:text-warn'
          : 'text-ink-l1 dark:text-ink-1';
  return (
    <div className="rounded-ctl border border-hairline-light bg-surface-l3/40 p-3 dark:border-hairline dark:bg-surface-2/40">
      <div className="microlabel">{label}</div>
      <div className={cx('mt-1.5 text-[17px] font-semibold tabular-nums', toneClass)}>{value}</div>
      {sub && <div className="mt-1 text-[10.5px] leading-snug text-ink-l3 dark:text-ink-3">{sub}</div>}
    </div>
  );
}

/** Compare recorded expenses with selected income categories over the full history. */
function MonthlyIncomeChart({ rows }: { rows: IndiaOverview['monthlyHistory'] }) {
  if (!rows || rows.length === 0) return null;
  const active = rows.filter((r) => r.spending || r.fromFamily || r.salary || r.fromGermany);
  if (active.length === 0) return null;

  const feeRows = rows.filter((r) => r.fees > 0);
  const firstFee = feeRows[0]?.month;
  const lastFee = feeRows[feeRows.length - 1]?.month;
  const famTotal = rows.reduce((s, r) => s + r.fromFamily, 0);
  const feeTotal = rows.reduce((s, r) => s + r.fees, 0);
  const periodSpending = firstFee && lastFee
    ? rows.filter((r) => r.month >= firstFee && r.month <= lastFee).reduce((s, r) => s + r.spending, 0)
    : 0;
  const activeMonths = firstFee && lastFee
    ? rows.filter((r) => r.month >= firstFee && r.month <= lastFee && r.spending > 0).length
    : 0;

  return (
    <Panel title={`Spending and income since ${formatMonth(rows[0].month)}`}>
      <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-[12.5px]">
        <span className="text-ink-l2 dark:text-ink-2">
          Total received from family{' '}
          <span className="font-semibold tabular-nums text-pos-deep dark:text-pos">{inr(famTotal)}</span>
        </span>
        {feeRows.length > 0 && (
          <span className="text-ink-l2 dark:text-ink-2">
            Education fees{' '}
            <span className="font-semibold tabular-nums text-ink-l1 dark:text-ink-1">{inr(feeTotal)}</span>
          </span>
        )}
        {activeMonths > 0 && (
          <span className="text-ink-l3 dark:text-ink-3">
            {inr(periodSpending)} spent over {activeMonths} active months between the first and last education fees
            {' '}(~{inr(periodSpending / activeMonths)}/mo)
          </span>
        )}
      </div>

      <ResponsiveContainer width="100%" height={320}>
        <BarChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} vertical={false} />
          <XAxis {...monthAxis} minTickGap={14} />
          <YAxis {...rupeeAxis} width={72} />
          <Tooltip {...rupeeTooltip} cursor={CHART_CURSOR} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Bar dataKey="spending" name="Spent" fill={C.family} isAnimationActive={false} />
          <Bar dataKey="fromFamily" name="From family" fill={C.fromGermany} isAnimationActive={false} />
          <Bar dataKey="salary" name="Salary" fill={C.investment} isAnimationActive={false} />
          <Bar dataKey="fromGermany" name="Remittances" fill={C.card} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>

      <p className="mt-3 text-[12.5px] leading-relaxed text-ink-l2 dark:text-ink-2">
        Each group compares monthly expenses with family transfers received, salary and remittances.
        {firstFee && lastFee && ` Education fees were recorded from ${formatMonth(firstFee)} to ${formatMonth(lastFee)}.`}
      </p>
    </Panel>
  );
}
