import { useState } from 'react';
import { type paydayDefaults, project, type Cycle } from '../../shared/payday';
import { api, useApi } from '../api/client';
import { EmptyState, ErrorNote, PageHeader, Spinner } from '../components/ui';
import { IconSwap } from '../components/icons';
import { cx, eur, formatDate, formatMonth } from '../lib/format';

const money = (cents: number) => eur(cents / 100);
const muted = 'text-ink-l2 dark:text-ink-2';
const gold = 'text-brass-deep dark:text-brass';
const line = 'border-hairline-light dark:border-hairline';
const red = 'text-neg-deep dark:text-neg';
const monthName = (month: string) => formatMonth(month).split(' ')[0];

export default function PaydayForecast() {
  const { data, error, loading, refetch } = useApi(api.payday);
  if (loading) return <Spinner label="Reading balances and fixed bills…" />;
  if (error) return <ErrorNote error={error} />;
  if (!data) return <EmptyState title="Forecast unavailable" hint="Check the account names in your payday profile, the card limit and the dates of your transactions." />;
  return <Planner key={data.plan.first.month} source={data} refresh={refetch} />;
}

type Source = NonNullable<ReturnType<typeof paydayDefaults>>;

// Persist the total, never the derived remainder. Refreshing or correcting a
// transaction can then recompute the plan without accumulating deductions.
function useSpendingTarget(cardId: number, month: string, fallback: number) {
  const key = `payday.target.v1.${cardId}.${month}`;
  const [target, setTarget] = useState(() => {
    try {
      const saved = localStorage.getItem(key);
      if (saved && /^\d+$/.test(saved) && Number.isSafeInteger(Number(saved))) return Number(saved);
    } catch { /* The forecast can still run without browser storage. */ }
    return fallback;
  });
  const [unsaved, setUnsaved] = useState(false);
  const save = (amount: number) => {
    setTarget(amount);
    try {
      localStorage.setItem(key, String(amount));
      setUnsaved(false);
    } catch {
      setUnsaved(true);
    }
  };
  return { target, save, unsaved };
}

// Accept decimal commas as well as dots. Keep partial input local while typing.
function Amount({ label, value, max = 99999999, change }: {
  label: string; value: number; max?: number; change: (n: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="relative w-32 max-w-full">
      <input className="input !py-1.5 !pl-2 !pr-6 text-right font-medium tabular-nums"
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
      <span className={cx('pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs', muted)}>€</span>
    </div>
  );
}

function Spending({ month, period, amount, cap, change, target, used = 0 }: {
  month: string; period: string; amount: number; cap: number; change: (n: number) => void;
  target: number; used?: number;
}) {
  const title = monthName(month);
  return (
    <section className="card min-w-0 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{formatMonth(month)}</h2>
        <span className={cx('text-xs', muted)}>{period}</span>
      </div>
      <p className={cx('mt-5 text-xs', muted)}>Maximum additional card spending</p>
      <output className={cx('mt-1 block text-3xl font-semibold tracking-tight', gold)}
        aria-label={title + ' spending cap'}>{money(cap)}</output>
      <div className="mt-5 flex items-center justify-between gap-2">
        <span className="text-sm">Planned spending left</span>
        <Amount label={title + ' planned spending'} value={amount} max={cap} change={change} />
      </div>
      <input type="range" min={0} max={cap} step={1} value={amount} disabled={!cap}
        aria-label={title + ' spending slider'} aria-valuetext={money(amount)}
        className="mt-2 block h-6 w-full cursor-pointer accent-brass-deep dark:accent-brass"
        onChange={e => change(Number(e.target.value))} />
      <div className="flex items-center justify-between gap-1 text-xs">
        <button className={cx('py-1 underline-offset-2 hover:underline', muted)} onClick={() => change(0)}>Zero</button>
        <span className={cx('font-medium', amount === cap ? 'text-warn-deep dark:text-warn' : muted)}>
          {amount === cap ? 'No room left' : money(cap - amount) + ' below cap'}
        </span>
        <button className={cx('py-1 font-semibold hover:underline', gold)} aria-label={'Set ' + title + ' to maximum'}
          onClick={() => change(cap)}>Max</button>
      </div>
      <div className={cx('mt-3 flex flex-wrap justify-between gap-1 border-t pt-3 text-xs', line, muted)}>
        <span>Target <strong>{money(target)}</strong></span>
        <span className={used > target ? red : undefined}>
          {used > target ? money(used - target) + ' over target' : money(used) + ' used'}
        </span>
        {target - used > cap && <span className="w-full">Remaining plan limited by the repayment cap.</span>}
      </div>
    </section>
  );
}

function Row({ label, value, total = false }: { label: string; value: number; total?: boolean }) {
  return (
    <div className={cx('flex justify-between gap-3 py-1.5 text-[13px]',
      total ? 'mt-1 border-t pt-3 font-semibold' : muted, line)}>
      <span>{label}</span><span className="whitespace-nowrap tabular-nums">{money(value)}</span>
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
      {(['beforePay', 'afterPay'] as const).map(group => (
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

function Planner({ source, refresh }: { source: Source; refresh: () => void }) {
  const [plan, setPlan] = useState(source.plan);
  const { cardId, since, used, reserved } = source.tracking;
  const current = useSpendingTarget(cardId, plan.first.month, source.target);
  const next = useSpendingTarget(cardId, plan.second.month, source.nextTarget);
  const p = project(plan, current.target - used, next.target);
  const first = monthName(plan.first.month);
  const second = monthName(plan.second.month);
  const reset = () => {
    setPlan(source.plan);
    current.save(source.target);
    next.save(source.nextTarget);
  };
  const updateCycle = (key: 'first' | 'second', cycle: Cycle) => setPlan({ ...plan, [key]: cycle });
  return (
    <div className="relative space-y-3">
      <PageHeader title="Payday forecast" subtitle={'Current account and credit card · Ledger as of ' + formatDate(source.asOf)}
        actions={<>
          <button className="btn-ghost text-xs" onClick={reset}>Reset scenario</button>
          <button className="btn-outline text-xs" onClick={refresh}>Refresh from ledger</button>
        </>} />
      <div className="grid gap-3 md:grid-cols-2">
        <Spending month={plan.first.month} period={source.salaryReceived ? 'Salary received' :
          source.payday?.startsWith(plan.first.month) ? 'Until ' + formatDate(source.payday) : 'Until payday'}
          amount={p.spend} cap={p.firstCap} target={current.target} used={used}
          change={amount => current.save(used + amount)} />
        <Spending month={plan.second.month} period={'After reset to ' + second + ' payday'}
          amount={p.nextSpend} cap={p.secondCap} target={next.target} change={next.save} />
      </div>
      <p className={cx('px-1 text-xs leading-relaxed', muted)}>
        Card purchases since {formatDate(since)} include {money(reserved)} pending.
        {' '}Refunds reduce usage. Transfers are excluded. Editing the amount left updates your target.
        {current.unsaved || next.unsaved
          ? <strong className={red}> Browser storage unavailable. Changes may be lost on refresh.</strong>
          : ' Targets are saved in this browser.'}
      </p>
      <section className="card-hero grid items-center gap-5 p-4 sm:p-5 md:grid-cols-[2fr_3fr]" aria-live="polite">
        <div>
          <div className={cx('flex items-center gap-2 text-sm font-medium', gold)}>
            <IconSwap className="h-4 w-4" />{p.shortfall ? 'Funding shortfall' : 'Transfer after card reset'}
          </div>
          <div className={cx('my-1 text-3xl font-semibold tracking-tight', p.shortfall > 0 && red)}>
            {money(p.shortfall || p.transfer)}
          </div>
          <p className={cx('text-xs leading-relaxed', muted)}>
            {p.shortfall ? 'The plan exceeds a limit even with no new spending. Check the balances and assumptions.' :
              p.transfer ? 'From the card to checking, before the next bills. Already deducted from the ' + second + ' cap.' :
              'Checking can cover the next bills without a transfer.'}
          </p>
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap justify-between gap-1 text-sm font-medium">
            <span>{second} salary allocation</span><span>{money(plan.second.salary)}</span>
          </div>
          <div className="my-3 flex h-3 overflow-hidden rounded-full bg-surface-l3 dark:bg-surface-3" aria-hidden="true">
            <div className="bg-trf" style={{ width: 100 * p.fundedOnCard / Math.max(1, plan.second.salary) + '%' }} />
            <div className="bg-brass" style={{ width: 100 * p.nextSpend / Math.max(1, plan.second.salary) + '%' }} />
            <div className="flex-1 bg-pos" />
          </div>
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-2">
            {([['Transfer + fees', p.fundedOnCard, 'bg-trf'], ['Purchases', p.nextSpend, 'bg-brass'],
              ['Salary left', plan.second.salary - p.nextDebit, 'bg-pos']] as const).map(([label, n, color]) => (
              <div key={label}>
                <span className={cx('flex items-center gap-1.5 text-xs', muted)}>
                  <span className={cx('h-2 w-2 rounded-full', color)} />{label}
                </span>
                <div className={cx('mt-1 text-sm font-semibold', n < 0 && red)}>{money(n)}</div>
              </div>
            ))}
          </div>
        </div>
      </section>
      <div className={cx('flex flex-wrap items-center justify-between gap-3 rounded-card border px-4 py-3', line)}>
        <div className="max-w-2xl text-xs leading-relaxed">
          <strong>{plan.overdraft > 0 ? 'These caps use your overdraft.' : 'These caps assume no overdraft.'}</strong> Both salaries must clear before the card debits.
          {p.transfer > 0 && ' The transfer depends on approval and available limits.'}
          {plan.reserve === 0 && ' At the maximum, Checking can reach its limit.'}
        </div>
        <div className="min-w-[220px] flex-1 md:max-w-[270px]">
          <Setting label="Keep in reserve" value={plan.reserve} change={reserve => setPlan({ ...plan, reserve })} />
        </div>
      </div>
      <details className="card">
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium">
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
      <div className="grid gap-3 md:grid-cols-2">
        <section className="card p-4">
          <h2 className="mb-3 text-sm font-semibold">{first} · Checking</h2>
          <Row label="Starting balance" value={plan.current} />
          <Row label="Overdraft limit" value={plan.overdraft} />
          <Row label="Remaining monthly bills" value={-p.before} />
          <Row label="Room before salary" value={p.beforePay} total />
          <Row label={source.salaryReceived ? 'Salary already posted' : 'Expected salary'} value={plan.first.salary} />
          <Row label="Card balance incl. holds" value={-plan.cardDebt} />
          <Row label="New purchases" value={-p.spend} />
          <Row label="Month-end bills" value={-p.later} />
          <Row label="Room after repayment and bills" value={p.remaining} total />
        </section>
        <section className="card p-4">
          <h2 className="mb-3 text-sm font-semibold">{second} · Checking</h2>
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
      <p className={cx('px-1 text-xs leading-relaxed', muted)}>
        {first} card debit <strong>{money(p.debit)}</strong> including {money(Math.abs(source.pending))} pending.
        {' '}{second} card debit <strong>{money(p.nextDebit)}</strong>. Card limit {money(plan.cardLimit)}.
        {' '}“Room” includes available overdraft. Enter only additional spending beyond the ledger.
      </p>
    </div>
  );
}
