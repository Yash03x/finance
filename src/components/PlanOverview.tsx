import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Area, AreaChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { checkingOutlook } from '../../shared/payday';
import { CHART, CHART_TICK, CHART_TOOLTIP } from '../lib/chartTheme';
import { cx, eur, displayDate, formatMonth, pct } from '../lib/format';
import { type PaydaySource, useSpendingPlan } from '../lib/useSpendingPlan';
import { IconArrow } from './icons';

const money = (cents: number) => eur(cents / 100);
const axisAmount = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });

function BalanceSteps({ points }: { points: ReturnType<typeof checkingOutlook> }) {
  const gradient = useId();
  const [width, setWidth] = useState(0);
  // Keep the full label separate from the chart if it would hit a neighbour.
  const slot = Math.max(78, ...points.map(p => money(p.balance).length * 7 + 7));
  const axisWidth = width >= points.length * slot + 58 ? 58 : 0;
  const showValues = width >= points.length * slot;
  const padding = showValues ? Math.ceil(slot / 2) : 30;
  const compact = width < points.length * 64;
  return <figure className="balance-steps min-w-0">
    <figcaption className="mb-3 flex flex-wrap items-baseline justify-between gap-1">
      <h2 className="section-title">Checking outlook</h2>
      <span className="text-xs text-ink-l2 dark:text-ink-2">With planned spending</span>
    </figcaption>
    <div aria-hidden="true" className="h-36 sm:h-[172px]">
      <ResponsiveContainer onResize={w => setWidth(Math.floor(w))}>
        <AreaChart data={points} margin={{ left: 0, right: 0, top: showValues ? 24 : 10, bottom: 0 }}>
          <defs>
            <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={CHART.brass} stopOpacity={0.28} />
              <stop offset="100%" stopColor={CHART.brass} stopOpacity={0.015} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={CHART.grid} />
          <XAxis dataKey="label" padding={{ left: padding, right: padding }} tick={CHART_TICK} tickLine={false} interval={0}
            tickFormatter={label => compact ? label.replace('After bills', 'Bills').replace('Card debit', 'Card').replace('Month end', 'End') : label}
            axisLine={{ stroke: CHART.grid }} tickMargin={7} />
          <YAxis hide={!axisWidth} width={axisWidth} axisLine={false} tickLine={false} tick={CHART_TICK}
            tickFormatter={v => axisAmount.format(v / 100)} domain={['auto', 'auto']} />
          <Tooltip contentStyle={CHART_TOOLTIP} formatter={v => [money(Number(v)), 'Checking']} />
          <Area dataKey="balance" type="step" baseValue="dataMin" stroke={CHART.brass} strokeWidth={2}
            fill={`url(#${gradient})`} dot={{ r: 3.5, strokeWidth: 2, fill: 'var(--panel)' }}
            activeDot={{ r: 4, fill: CHART.brass }} isAnimationActive={false}>
            {showValues && <LabelList dataKey="balance" position="top" offset={9} fill="var(--ink)" fontSize={12}
              formatter={(value: number) => money(value)} />}
          </Area>
        </AreaChart>
      </ResponsiveContainer>
    </div>
    <ol className={showValues ? 'sr-only' : 'mt-2 grid gap-1 text-xs text-ink-l2 dark:text-ink-2'}>
      {points.map(point => <li key={point.label} className="flex justify-between gap-3">
        <span>{point.label}</span><strong>{money(point.balance)}</strong>
      </li>)}
    </ol>
  </figure>;
}

export function PlanOverview({ source }: { source: PaydaySource }) {
  const { current, projection: p } = useSpendingPlan(source);
  const { plan, tracking, salaryReceived, payday } = source;
  const { used } = tracking;
  const { target } = current;
  const fraction = target > 0 ? used / target : 0;
  const horizon = !salaryReceived && payday?.startsWith(plan.first.month)
    ? 'until ' + displayDate(payday, false) : 'for ' + formatMonth(plan.first.month);
  return (
    <section className="plan-overview" aria-label="Spending plan">
      <div className="plan-remaining">
        <h2 className="flex flex-wrap items-baseline gap-1.5 text-ink-l2 dark:text-ink-2">
          <span className="font-display text-xl font-semibold">{p.shortfall ? 'Funding shortfall' : !target ? 'Card spending' : 'Left in plan'}</span> <span className="text-[13px]">{horizon}</span>
        </h2>
        <p className={cx('plan-figure', p.shortfall > 0 && 'text-neg-deep dark:text-neg')}>
          {money(p.shortfall || (target ? p.spend : used))}
        </p>
        {target > 0 && <div className="flex items-center gap-3">
          <div className="plan-meter" aria-hidden="true">
            <div className="h-full bg-brass-deep dark:bg-brass" style={{ width: Math.min(fraction * 100, 100) + '%' }} />
          </div>
          <span className="text-xs font-semibold text-brass-deep dark:text-brass">{pct(fraction, 0)}</span>
        </div>}
        {target > 0 && <div className="mt-1 flex flex-wrap justify-between gap-1 text-[13px] text-ink-l2 dark:text-ink-2">
          <span>{money(used)} used</span><span>{money(target)} target</span>
        </div>}
        <p className="mt-2 text-xs leading-relaxed text-ink-l2 dark:text-ink-2">
          {p.shortfall > 0 ? 'Review bills and balances before adding spending.'
            : !target ? 'Set a card spending target in your forecast.'
            : target - used > p.firstCap ? 'Limited by the repayment cap.'
            : used > target ? money(used - target) + ' over target.'
            : 'Card spending after bills and repayments.'}
          {plan.overdraft > 0 && ' Cap includes overdraft.'}
          {p.transfer > 0 && !p.shortfall && ' Assumes ' + money(p.transfer) + ' borrowed after reset.'}
        </p>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <Link className="text-link" to="/forecast">View forecast <IconArrow className="h-4 w-4" /></Link>
          <span className="text-xs text-ink-l3 dark:text-ink-3">As of {displayDate(source.asOf)}</span>
        </div>
      </div>
      <BalanceSteps points={checkingOutlook(plan, p, salaryReceived)} />
    </section>
  );
}
