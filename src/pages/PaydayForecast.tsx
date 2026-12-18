import { useState } from 'react';
import type { Cycle } from '../../shared/payday';
import { useSpendingPlan, type PaydaySource } from '../lib/useSpendingPlan';
import { ForecastTabs } from '../components/ForecastTabs';
import { api, useApi } from '../api/client';
import { EmptyState, ErrorNote, PageHeader, Spinner } from '../components/ui';
import { IconCalendar, IconRefresh, IconReset, IconSwap } from '../components/icons';
import { cx, eur, formatDate, formatMonth } from '../lib/format';

const money = (cents: number) => eur(cents / 100);
const muted = 'text-ink-l2 dark:text-ink-2';
const gold = 'text-brass-deep dark:text-brass';
const line = 'border-hairline-light dark:border-hairline';
const red = 'text-neg-deep dark:text-neg';
const monthName = (month: string) => formatMonth(month).split(' ')[0];

export default function PaydayForecast() {
  const { data, error, loading, refetch } = useApi(api.payday);
  if (error || !data) return <>
    <PageHeader title="Payday forecast" /><ForecastTabs />
    {error ? <ErrorNote error={error} /> : loading ? <Spinner label="Reading balances and fixed bills…" />
      : <EmptyState title="Forecast unavailable" hint="Check the account names in your payday profile, the card limit and the dates of your transactions." />}
  </>;
  return <Planner key={data.tracking.cardId + ':' + data.plan.first.month} source={data} refresh={refetch} loading={loading} />;
}

// Accept decimal commas as well as dots. Keep partial input local while typing.
function Amount({ label, value, max = 99999999, change, prominent = false }: {
  label: string; value: number; max?: number; prominent?: boolean; change: (n: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className={cx('relative max-w-full', prominent ? 'mt-2' : 'w-32')}>
      <input className={cx('input tabular-nums', prominent ? 'pr-12 text-[28px] font-semibold leading-tight tracking-tight sm:text-[32px]' : '!py-1.5 !pl-2 !pr-6 text-right font-medium')}
        name={label} autoComplete="off"
        aria-label={label} type="text" inputMode="decimal" disabled={max === 0}
        value={draft ?? (value / 100).toFixed(2).replace('.', ',')}
        onFocus={e => e.currentTarget.select()}
        onChange={e => {
          const raw = e.target.value;
          if (!/^\d{0,6}([.,]\d{0,2})?$/.test(raw)) return;
          const amount = Math.round(Number(raw.replace(',', '.')) * 100) || 0;
          setDraft(amount > max ? null : raw);
          change(Math.min(amount, max));
        }}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        onBlur={() => setDraft(null)}
      />
      <span className={cx('pointer-events-none absolute top-1/2 -translate-y-1/2', prominent ? 'right-4 text-xl' : 'right-2 text-xs', muted)}>€</span>
    </div>
  );
}

function Spending({ month, period, amount, cap, change, target, used = 0 }: {
  month: string; period: string; amount: number; cap: number; change: (n: number) => void;
  target: number; used?: number;
}) {
  const title = monthName(month);
  return (
    <section className="min-w-0">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="section-title text-2xl">{formatMonth(month)}</h2>
        <span className={cx('flex items-center gap-1.5 text-[13px]', muted)}>
          <IconCalendar className="h-4 w-4" />{period}
        </span>
      </div>
      <label className="block font-medium">Planned spending left
        <Amount prominent label={title + ' planned spending'} value={amount} max={cap} change={change} />
      </label>
      <input type="range" min={0} max={cap} step={1} value={amount} disabled={!cap}
        aria-label={title + ' spending slider'} aria-valuetext={money(amount)}
        className="plan-slider mt-2"
        style={{ backgroundSize: (cap ? amount / cap * 100 : 0) + '% 5px, 100% 5px' }}
        onChange={e => change(Number(e.target.value))} />
      <div className="flex items-center justify-between gap-1 text-[13px]">
        <button className="text-link min-h-8" aria-label={'Set ' + title + ' to zero'} onClick={() => change(0)}>Zero</button>
        <span>Repayment cap <output className="font-semibold" aria-label={title + ' spending cap'}>{money(cap)}</output></span>
        <button className="text-link min-h-8" aria-label={'Set ' + title + ' to maximum'}
          onClick={() => change(cap)}>Max</button>
      </div>
      <div className={cx('mt-3 flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-[13px]', line, muted)}>
        <div>Target<strong className="mt-0.5 block text-sm text-ink-l1 dark:text-ink-1">{money(target)}</strong></div>
        <div>Used<strong className={cx('mt-0.5 block text-sm', used > target ? red : 'text-ink-l1 dark:text-ink-1')}>{money(used)}</strong></div>
        <div className={cx('font-medium', amount === cap ? 'text-warn-deep dark:text-warn' : 'text-pos-deep dark:text-pos')}>
          {!cap ? 'No spending room' : amount === cap ? 'At the cap' : money(cap - amount) + ' below cap'}
        </div>
        {used > target && <span className={cx('w-full', red)}>{money(used - target)} over target</span>}
        {target - used > cap && <span className="w-full">The repayment cap limits the amount left.</span>}
      </div>
    </section>
  );
}

function Row({ label, value, total = false }: { label: string; value: number; total?: boolean }) {
  return (
    <div className={cx('flex justify-between gap-3 py-1.5 text-[13px]',
      total ? 'mt-1 border-t pt-3 font-semibold' : muted, line)}>
      <span>{label}</span><span className={cx('whitespace-nowrap tabular-nums', value < 0 && red)}>{money(value)}</span>
    </div>
  );
}

function Setting({ label, value, change, prefix = '' }: {
  label: string; value: number; change: (n: number) => void; prefix?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-2 py-1 text-[13px]">
      <span>{label}</span><Amount label={prefix + label} value={value} change={change} />
    </div>
  );
}

function Bills({ cycle, change, received }: { cycle: Cycle; change: (c: Cycle) => void; received?: boolean }) {
  const prefix = monthName(cycle.month) + ' ';
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">{formatMonth(cycle.month)}</h3>
      {received ? <p className="py-2 text-xs">Salary already included in Checking</p> :
        <Setting label="Expected salary" prefix={prefix} value={cycle.salary} change={salary => change({ ...cycle, salary })} />}
      {(['beforePay', 'afterPay'] as const).map(group => Object.keys(cycle[group]).length > 0 && (
        <div key={group} className={cx('mt-2 border-t pt-2', line)}>
          <div className="microlabel mb-1">{group === 'beforePay' ? 'Monthly bills' : 'Month end'}</div>
          {Object.entries(cycle[group]).map(([label, amount]) =>
            <Setting key={label} prefix={prefix} label={label} value={amount}
              change={n => change({ ...cycle, [group]: { ...cycle[group], [label]: n } })} />)}
        </div>
      ))}
    </div>
  );
}

function Planner({ source, refresh, loading }: { source: PaydaySource; refresh: () => void; loading: boolean }) {
  const [scenario, setPlan] = useState<PaydaySource['plan']>();
  const plan = scenario ?? source.plan;
  const { since, used, reserved } = source.tracking;
  const { current, next, projection: p } = useSpendingPlan(source, plan);
  const first = monthName(plan.first.month);
  const second = monthName(plan.second.month);
  const reset = () => {
    setPlan(undefined);
    current.save(source.target);
    next.save(source.nextTarget);
  };
  const updateCycle = (key: 'first' | 'second', cycle: Cycle) => setPlan({ ...plan, [key]: cycle });
  return (
    <div className="forecast-page">
      <PageHeader title="Payday forecast" subtitle={'Ledger through ' + formatDate(source.asOf)}
        actions={<>
          <button className="btn-ghost text-xs" onClick={reset}><IconReset className="h-4 w-4" />Reset scenario</button>
          <button className="btn-ghost text-xs" disabled={loading} onClick={() => { setPlan(undefined); refresh(); }}>
            <IconRefresh className="h-4 w-4" />{loading ? 'Refreshing…' : 'Refresh from ledger'}
          </button>
        </>} />
      <ForecastTabs />
      <div className="cycle-pair">
        <Spending month={plan.first.month} period={source.salaryReceived ? 'Salary received' :
          source.payday?.startsWith(plan.first.month) ? 'Until ' + formatDate(source.payday) : 'Until payday'}
          amount={p.spend} cap={p.firstCap} target={current.target} used={used}
          change={amount => current.save(used + amount)} />
        <Spending month={plan.second.month} period={'After reset to ' + second + ' payday'}
          amount={p.nextSpend} cap={p.secondCap} target={next.target} change={next.save} />
      </div>
      <p className={cx('my-5 text-[13px] leading-relaxed', muted)}>
        Used includes card purchases since {formatDate(since)}{reserved > 0 && ' and ' + money(reserved) + ' in holds'}, less refunds.
        {' '}Transfers are excluded. Editing the amount left updates your target.
        {current.unsaved || next.unsaved
          ? <strong className={red}> Browser storage unavailable. Changes may be lost on refresh.</strong>
          : ' Targets are saved in this browser.'}
      </p>
      <section className="cycle-pair cycle-impact" aria-live="polite" aria-label="Scenario results">
        <div>
          <div className={cx('flex items-center gap-2 text-sm font-medium', p.shortfall ? red : gold)}>
            <IconSwap className="h-4 w-4" />{p.shortfall ? 'Funding shortfall' : 'Transfer after card reset'}
          </div>
          <div className={cx('my-1 text-3xl font-semibold tracking-tight', p.shortfall > 0 && red)}>
            {money(p.shortfall || p.transfer)}
          </div>
          <p className={cx('text-xs leading-relaxed', muted)}>
            {p.shortfall ? 'Even with no new spending, one or more limits would be exceeded. The amount above is the largest gap.' :
              p.transfer ? 'From the card to checking, before the next bills. Already deducted from the ' + second + ' cap.' :
              'Checking can cover the next bills without a transfer.'}
          </p>
        </div>
        {p.shortfall > 0 ? <div role="alert">
          <h2 className="section-title mb-2">Where the plan falls short</h2>
          {p.gaps.beforePay > 0 && <Row label={first + ' bills before payday'} value={p.gaps.beforePay} />}
          {p.gaps.cardLimit > 0 && <Row label="Amount above card limit" value={p.gaps.cardLimit} />}
          {p.gaps.repayment > 0 && <Row label={first + ' repayment and reserve'} value={p.gaps.repayment} />}
          {p.gaps.nextBills > 0 && <Row label={second + ' bills after permitted transfer'} value={p.gaps.nextBills} />}
        </div> : <div className="min-w-0">
          <div className="flex flex-wrap justify-between gap-1 text-sm font-medium">
            <span>{second} salary allocation</span><span>{money(plan.second.salary)}</span>
          </div>
          <div className="my-3 flex h-5 overflow-hidden rounded bg-surface-l3 dark:bg-surface-3" aria-hidden="true">
            <div className="bg-[var(--transfer)]" style={{ width: 100 * p.fundedOnCard / Math.max(1, plan.second.salary) + '%' }} />
            <div className="bg-[var(--spending)]" style={{ width: 100 * p.nextSpend / Math.max(1, plan.second.salary) + '%' }} />
            {plan.second.salary > 0 && <div className="flex-1 bg-[var(--income)]" />}
          </div>
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-2">
            {([['Transfer + fees', p.fundedOnCard, 'bg-[var(--transfer)]'], ['Purchases', p.nextSpend, 'bg-[var(--spending)]'],
              ['After card debit', plan.second.salary - p.nextDebit, 'bg-[var(--income)]']] as const).map(([label, n, color]) => (
              <div key={label}>
                <span className={cx('flex items-center gap-1.5 text-xs', muted)}>
                  <span className={cx('h-2 w-2 rounded-full', color)} />{label}
                </span>
                <div className={cx('mt-1 text-sm font-semibold', n < 0 && red)}>{money(n)}</div>
              </div>
            ))}
          </div>
        </div>}
      </section>
      <div className={cx('flex flex-wrap items-center justify-between gap-4 py-4', line)}>
        <div className="max-w-2xl text-xs leading-relaxed">
          <strong>{plan.overdraft > 0 ? 'These caps use your overdraft.' : 'These caps assume no overdraft.'}</strong> Both salaries must clear before the card debits.
          {p.transfer > 0 && ' The transfer depends on approval and available limits.'}
          {plan.reserve === 0 && ' At the maximum, Checking can reach its limit.'}
        </div>
        <div className="flex-[1_1_240px] md:max-w-[270px]">
          <Setting label="Keep in reserve" value={plan.reserve} change={reserve => setPlan({ ...plan, reserve })} />
        </div>
      </div>
      <details className={cx("border-y", line)}>
        <summary className="cursor-pointer py-4 text-sm font-semibold text-brass-deep dark:text-brass">
          Edit salaries, fixed bills and fees
        </summary>
        <div className={cx('space-y-4 border-t p-4', line)}>
          <div className="grid gap-4 md:grid-cols-2 md:gap-8">
            <Bills cycle={plan.first} received={source.salaryReceived} change={cycle => updateCycle('first', cycle)} />
            <Bills cycle={plan.second} change={cycle => updateCycle('second', cycle)} />
            <div>
              <Setting label="Overdraft limit" value={plan.overdraft} change={overdraft => setPlan({ ...plan, overdraft })} />
              <Setting label="Transfer limit" value={plan.transferLimit} change={transferLimit => setPlan({ ...plan, transferLimit })} />
              <Setting label="Card transfer fee" value={plan.fee} change={fee => setPlan({ ...plan, fee })} />
            </div>
            <p className={cx('text-xs leading-relaxed', muted)}>
              Set the transfer limit to zero to see whether you can cover the bills without a transfer.
              The reserve protects room in Checking after each repayment. A larger reserve can increase the transfer.
            </p>
          </div>
          <p className={cx('text-xs leading-relaxed', muted)}>
            Estimates use recent Checking payments and your fixed bill plan. Review the amounts each cycle,
            especially card payments and interest. Add any extra subscriptions under Other fixed costs. Expected refunds are excluded.
            Only spending targets persist across refreshes. No payments are sent.
          </p>
        </div>
      </details>
      <div className="cycle-pair mt-5">
        <section>
          <h2 className="section-title mb-3">{first} · Checking</h2>
          <Row label="Starting balance" value={plan.current} />
          <Row label="Overdraft limit" value={plan.overdraft} />
          <Row label="Remaining monthly bills" value={-p.before} />
          <Row label={source.salaryReceived ? 'Room after bills' : 'Room before salary'} value={p.beforePay} total />
          {!source.salaryReceived && <Row label="Expected salary" value={plan.first.salary} />}
          <Row label="Card balance incl. holds" value={-plan.cardDebt} />
          <Row label="New purchases" value={-p.spend} />
          <Row label="Month-end bills" value={-p.later} />
          <Row label="Room after repayment and bills" value={p.remaining} total />
        </section>
        <section>
          <h2 className="section-title mb-3">{second} · Checking</h2>
          <Row label="Room carried forward" value={p.remaining} />
          <Row label="Transfer into Checking" value={p.transfer} />
          <Row label="Fixed bills incl. instalments" value={-p.nextBills} />
          <Row label="Room after bills" value={p.remaining + p.transfer - p.nextBills} total />
          <Row label="Expected salary" value={plan.second.salary} />
          <Row label="Card-funded transfer and fees" value={-p.fundedOnCard} />
          <Row label="New purchases" value={-p.nextSpend} />
          <Row label="Room after repayment and bills" value={p.endingRoom} total />
        </section>
      </div>
      <p className={cx('mt-4 text-[13px] leading-relaxed', muted)}>
        {first} card debit <strong>{money(p.debit)}</strong> including {money(Math.abs(source.pending))} pending.
        {' '}{second} card debit <strong>{money(p.nextDebit)}</strong>. Card limit {money(plan.cardLimit)}.
        {' '}“Room” includes available overdraft. Enter only additional spending beyond the ledger.
      </p>
    </div>
  );
}
