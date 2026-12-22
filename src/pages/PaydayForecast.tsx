import { Amount } from '../components/Amount';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { LiveLimits } from '../../shared/limits';
import type { Flow } from '../../shared/simulation';
import { subscriptionTotal, type Cycle } from '../../shared/payday';
import { useSpendingPlan, type PaydaySource } from '../lib/useSpendingPlan';
import { ForecastTabs, RefreshLedger } from '../components/ForecastTabs';
import { api, useLedgerApi, useLedgerRevision } from '../api/client';
import { EmptyState, ErrorNote, PageHeader, Spinner } from '../components/ui';
import { IconCalendar, IconReset, IconSwap } from '../components/icons';
import { cx, eur, formatDate, formatMonth } from '../lib/format';

const money = (cents: number) => eur(cents / 100);
const muted = 'text-ink-l2 dark:text-ink-2';
const accent = 'text-brand';
const line = 'border-hairline-light dark:border-hairline';
const red = 'text-neg-deep dark:text-neg';
const monthName = (month: string) => formatMonth(month).split(' ')[0];

export default function PaydayForecast() {
  const revision = useLedgerRevision();
  const { data, error, loading, refetch } = useLedgerApi(revision, api.outlook);
  if (error || !data) return <>
    <PageHeader title="Payday forecast" /><ForecastTabs />
    {error ? <ErrorNote error={error} /> : loading ? <Spinner label="Reading balances and fixed bills…" />
      : <EmptyState title="Forecast unavailable" hint="Check the account names in your payday profile, the card limit and the dates of your transactions." />}
  </>;
  return <Planner key={data.tracking.cardId + ':' + data.plan.first.month} source={data} refresh={refetch} loading={loading} />;
}

function Spending({ cycle, renewals, period, amount, cap, change, target, used = 0, basis }: {
  renewals: LiveLimits['firstRenewals'];
  basis?: string;
  cycle: Cycle; period: string; amount: number; cap: number; change: (n: number) => void;
  target: number; used?: number;
}) {
  const { month } = cycle;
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
      <div className="slider-ends">
        <button className="text-link" disabled={!cap} aria-label={'Set ' + title + ' to zero'} onClick={() => change(0)}>Zero</button>
        <span>Repayment cap <output className="font-semibold" aria-label={title + ' spending cap'}>{money(cap)}</output></span>
        <button className="text-link" disabled={!cap} aria-label={'Set ' + title + ' to maximum'}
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
      {basis && <p className={cx('mt-2 text-xs leading-relaxed', muted)}>{basis}</p>}
      {renewals.length > 0 && (
        <details className={cx('mt-3 border-t pt-2 text-[13px]', line)}>
          <summary className="renewal-toggle">
            Subscriptions included <span className="float-right ml-2 tabular-nums">{money(subscriptionTotal(cycle))}</span>
          </summary>
          {renewals.map(({ label, date, amount, account, wallet, fromWallet, debitMonth }) => {
            let route = account;
            if (wallet && amount <= fromWallet) route = wallet + ' balance';
            else {
              if (wallet) route = `${wallet} · ${debitMonth ? 'Manual top-up of' : 'Reserve'} ${money(amount - fromWallet)} from ${account}`;
              if (debitMonth) route += ` · ${monthName(debitMonth)} card debit`;
            }
            return <div key={label} className="flex items-start justify-between gap-3 py-1.5">
              <div>{label}<div className={cx('mt-0.5 text-xs', muted)}>{formatDate(date)} · {route}</div></div>
              <span className="whitespace-nowrap tabular-nums">{money(amount)}</span>
            </div>;
          })}
        </details>
      )}
    </section>
  );
}

function Row({ label, value, total = false }: { label: string; value: number; total?: boolean }) {
  return (
    <div className={cx('flex justify-between gap-3 py-2 text-[13px]',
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
      {(['beforePay', 'afterPay', 'cardSubscriptions'] as const).map(group => Object.keys(cycle[group] ?? {}).length > 0 && (
        <div key={group} className={cx('mt-2 border-t pt-2', line)}>
          <div className="microlabel mb-1">{group === 'cardSubscriptions' ? 'Credit card subscriptions' :
            group === 'beforePay' ? 'Monthly bills' : 'Month end'}</div>
          {Object.entries(cycle[group] ?? {}).map(([label, amount]) =>
            <Setting key={label} prefix={prefix} label={label} value={amount}
              change={n => change({ ...cycle, [group]: { ...cycle[group], [label]: n } })} />)}
        </div>
      ))}
    </div>
  );
}

function Planner({ source, refresh, loading }: { source: PaydaySource; refresh: () => void; loading: boolean }) {
  const [scenario, setScenario] = useState<{ source: PaydaySource; plan: PaydaySource['plan'] }>();
  const plan = scenario?.source === source ? scenario.plan : source.plan;
  const setPlan = (plan?: PaydaySource['plan']) => setScenario(plan ? { source, plan } : undefined);
  const { since, used, reserved, nextUsed, nextReserved } = source.tracking;
  const { current, next, projection: p, saved, change, unsaved } = useSpendingPlan(source, plan);
  const first = monthName(plan.first.month);
  const second = monthName(plan.second.month);
  const reset = () => {
    setPlan(undefined);
    current.save(undefined);
    next.save(undefined);
    change({ early: undefined });
  };
  const updateCycle = (key: 'first' | 'second', cycle: Cycle) => setPlan({ ...plan, [key]: cycle });
  return (
    <div className="forecast-page">
      <PageHeader className="view-head" title="Payday forecast" subtitle={(source.sample ? 'Sample data · ' : '') + 'Ledger through ' + formatDate(source.asOf) + ' · Updates automatically'}
        actions={<>
          <button className="btn-ghost plan-reset" title="Reset scenario" onClick={reset}>
            <IconReset className="h-4 w-4" />Reset<span className="sr-only"> scenario</span>
          </button>
          <RefreshLedger loading={loading} refresh={() => { setPlan(undefined); refresh(); }} />
        </>} />
      <ForecastTabs />
      <section id="results" tabIndex={-1} className="cycle-pair cycle-impact" aria-live="polite" aria-label="Scenario results">
        <div>
          {p.transferNow > 0 && <div className="mb-4">
            <h2 className={cx('text-sm font-medium', accent)}>Still to top up in {source.currentAccount}</h2>
            <div className="my-1 text-3xl font-semibold tracking-tight">{money(p.transferNow)}</div>
            <p className="plan-note">{p.nowBy ? 'Needed before ' + formatDate(p.nowBy) + '.' : 'Needed this cycle.'} Already counted in the {first} debit.</p>
          </div>}
          <h2 className={cx('flex items-center gap-2 text-sm font-medium', accent)}>
            <IconSwap className="h-4 w-4" />{source.currentAccount} top-up after reset
          </h2>
          <div className="my-1 text-3xl font-semibold tracking-tight">
            <output aria-label="Top-up after reset">{money(p.transfer)}</output>
          </div>
          <p className="plan-note">
            {p.transfer ? <>After {source.mainCard} resets{p.first.sweep && ' around ' + formatDate(p.first.sweep)}
              {p.transferBy && ', before ' + formatDate(p.transferBy)}. Included in the {second} debit.</>
              : p.shortfall ? 'Check the limits below before making plans.' : 'No additional transfer needed for the next bills.'}
          </p>
          {p.firstRenewals.filter(r => r.wallet && r.debitMonth && r.amount > r.fromWallet).map(r =>
            <p key={r.label} className="mt-2 text-xs leading-relaxed">
              Top up {r.wallet} separately with <strong>{money(r.amount - r.fromWallet)}</strong> from {r.account}
              {r.debitMonth === plan.first.month ? '' : ' after reset'} before {formatDate(r.date)}.
            </p>
          )}
        </div>
        <div>
          {p.risks.length > 0 && <div role="alert" className={cx('mb-3 text-sm', red)}>
            <strong>Shortfall even with no extra spending</strong>
            {p.risks.map(r => <p key={r.account}>{formatDate(r.date)} · {r.reason} exceeded by {money(r.amount)} · {r.label}</p>)}
          </div>}
          <Row label={first + ' card debit' + (p.first.sweep ? ' · ' + formatDate(p.first.sweep) : '')} value={p.debit} />
          <Row label={second + ' card debit · ' + formatDate(p.through)} value={p.nextDebit} />
          <Row label={'Room after ' + second + ' debit, including overdraft'} value={p.endingRoom} total />
          <p className="plan-note mt-2">Before any new borrowing for the following cycle.</p>
        </div>
      </section>
      <div className="cycle-pair">
        <Spending cycle={plan.first} renewals={p.firstRenewals} period={plan.statementClosed ? 'Statement closed' : source.salaryReceived ? 'Salary received' :
          p.first.pay ? 'Until ' + formatDate(p.first.pay) : 'Until payday'}
          amount={p.spend} cap={p.firstCap} target={current.target} used={used}
          change={amount => current.save(used + amount)} />
        <Spending cycle={plan.second} renewals={p.secondRenewals} period={'After reset to ' + second + ' payday'}
          basis={'Assumes ' + money(p.spend) + ' in ' + first + ' purchases' +
            (p.transfer ? ' and a ' + money(p.transfer) + ' top-up to ' + source.currentAccount : '') + '.' +
            (source.roundPlanTo && next.automatic && p.nextSpend < p.secondCap && source.nextTarget > p.secondCap + nextUsed
              ? ' The automatic plan rounds the cycle total down to a multiple of ' + money(source.roundPlanTo) + '.' : '')}
          amount={p.nextSpend} cap={p.secondCap} target={next.target} used={nextUsed} change={amount => next.save(nextUsed + amount)} />
      </div>
      <a className="text-link result-jump" href="#results">Review top-ups and repayments</a>
      <p className={cx('my-5 max-w-[75ch] text-[13px] leading-relaxed', muted)}>
        Used includes card purchases since {formatDate(since)}{reserved > 0 && ' and ' + money(reserved) + ' in holds'}, less refunds.
        {nextReserved > 0 && ' The next statement includes ' + money(nextReserved) + ' in holds.'}
        {' '}Transfers and scheduled subscriptions are excluded from Used. Editing the amount left updates your target.
        {unsaved
          ? <strong className={red}> Browser storage unavailable. Changes may be lost on refresh.</strong>
          : ' Targets are saved in this browser.'}
      </p>
      {source.earlyPayment && source.earlyPayment.remaining > 0 && <div className="commitment-line">
        <div>
          <strong>{source.schedule.other?.name} early payment · {money(source.earlyPayment.remaining)}</strong>
          <p className={muted}>Planned for {formatDate(source.earlyPayment.date)} after salary. The regular payment stays in the forecast.</p>
        </div>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={saved.early !== 0}
            onChange={event => change({ early: event.target.checked ? undefined : 0 })} />
          Include until it posts
        </label>
      </div>}
      {source.schedule.other && p.secondaryRoom != null && <div className="commitment-line">
        <div>
          <strong>{source.schedule.other.name} · {p.secondaryRoom < 0 ? 'Projected shortfall' : 'Lowest available credit'}</strong>
          <p className={muted}>Includes estimated interest and repayments. No new purchases on this card are assumed.</p>
        </div>
        <strong className={p.secondaryRoom < 0 ? red : ''}>{money(Math.abs(p.secondaryRoom))}</strong>
      </div>}
      {p.commitments.map(item => <section key={item.label} className="commitment-line">
        <div>
          <Link className="text-link" to={'/trips/'+item.tripId}>{item.label}</Link>
          <p className={muted}>{money(item.paid)} paid of {money(item.total)} · Due {formatDate(item.date)}</p>
        </div>
        <div>
          <strong>{money(item.remaining)} left to pay from {item.wallet}</strong>
          <p className={muted}>{item.topUp
            ? 'Top up '+money(item.topUp)+' from '+source.mainCard+'. Included in the '+monthName(item.debitMonth)+' debit.'
            : 'Covered by the wallet balance.'}</p>
        </div>
      </section>)}
      <div className={cx('flex flex-wrap items-center justify-between gap-4 py-4', line)}>
        <div className="max-w-2xl text-xs leading-relaxed">
          <strong>{plan.overdraft > 0 ? 'These caps use your overdraft.' : 'These caps assume no overdraft.'}</strong> Both salaries must clear before the card debits.
          {(p.transfer > 0 || p.transferNow > 0) && ' Transfers are manual and depend on approval and available limits.'}
          {' '}No money moves automatically.
          {plan.reserve === 0 && ' At the maximum, Checking can reach its limit.'}
        </div>
        <Link className="text-link" to="/forecast/year">See the year ahead</Link>
      </div>
      <details className={cx("border-y", line)}>
        <summary className="cursor-pointer py-4 text-sm font-semibold text-brand">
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
              Review projected balances and automatic debits in the calendar.
            </p>
          </div>
          <p className={cx('text-xs leading-relaxed', muted)}>
            Estimates use recent Checking payments and your fixed bill plan. Review the amounts each cycle,
            especially card payments and interest. Subscription estimates cover this cycle and renewals through the next payday.
            {' '}Matching charges replace those estimates. Expected refunds are excluded.
            Salary, fee and bill edits reset with the next ledger update. Spending targets and forecast preferences persist.
          </p>
        </div>
      </details>
      <div className="cycle-pair mt-5">
        <CashCycle title={'Through ' + first + ' debit'} opening={plan.current} overdraft={plan.overdraft} events={p.firstFlows} />
        <CashCycle title={'Through ' + second + ' debit'} opening={p.closingBalance} overdraft={plan.overdraft} events={p.secondFlows} />
      </div>
      <p className={cx('mt-4 text-[13px] leading-relaxed', muted)}>
        {source.mainCard} · {money(plan.cardDebt)} used, including {money(Math.abs(source.pending))} pending.
        {' '}Limit {money(plan.cardLimit)}. {source.schedule.other && <>
          {source.schedule.other.name} · {money(source.schedule.other.debt)} used
          {source.schedule.other.limit > 0 && ' of ' + money(source.schedule.other.limit)}.
        </>}
        {' '}Spending caps cover purchases on {source.mainCard}. Room includes available overdraft.
      </p>
    </div>
  );
}

function CashCycle({ title, opening, overdraft, events }: {
  title: string; opening: number; overdraft: number; events: Flow[];
}) {
  const close = events.reduce((n,e) => n + e.cash, opening);
  return <section>
    <h2 className="section-title mb-3">{title}</h2>
    <Row label="Starting balance" value={opening} />
    {events.map((e,i) => <Row key={e.date + e.label + i} label={formatDate(e.date) + ' · ' + e.label} value={e.cash} />)}
    <Row label="Projected balance" value={close} total />
    <Row label="Room including overdraft" value={close + overdraft} />
  </section>;
}
