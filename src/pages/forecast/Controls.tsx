import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { shiftDay } from '../../../shared/explore';
import { splitMonthly, validItem, type SavedScenario } from '../../../shared/scenario';
import type { PlanItem, Risk } from '../../../shared/simulation';
import { Amount } from '../../components/Amount';
import { IconCalendar, IconPlus, IconReset, IconTrash } from '../../components/icons';
import { Panel } from '../../components/ui';
import { cx, displayDate, eur, formatMonth, num } from '../../lib/format';
import type { Model } from './useOutlook';

export const money = (n: number | null) => (n == null ? '–' : eur(n / 100));
export const sign = (n: number) => (n > 0 ? '+' + money(n) : money(n));
export const calendar = (date: string) => '/forecast/calendar?day=' + date;

export function Line({
  label,
  children,
  strong = false,
}: {
  label: ReactNode;
  children: ReactNode;
  strong?: boolean;
}) {
  return (
    <div className={cx('statement-row', strong && 'statement-total')}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function Parameter({
  name,
  label,
  model,
}: {
  name: keyof Pick<SavedScenario, 'living' | 'shopping' | 'extra' | 'rate' | 'remit'>;
  label: string;
  model: Model;
}) {
  return (
    <div className="planning-input">
      <span>{label}</span>
      <Amount
        label={label}
        value={model.s[name]}
        change={(n) => model.change({ [name]: n })}
        unit={name === 'rate' ? '%' : '€'}
        max={name === 'rate' ? 10000 : 99999999}
      />
    </div>
  );
}

export function DateEntry({
  label,
  date,
  min,
  max,
  onChange,
}: {
  label: string;
  date: string;
  min: string;
  max: string;
  onChange: (s: string) => void;
}) {
  const invalid = !date || date < min || date > max;
  return (
    <label className="block min-w-0">
      <span className="label">{label}</span>
      <input
        type="date"
        name={label}
        aria-label={label}
        className="input"
        required
        value={date}
        min={min}
        max={max}
        aria-invalid={invalid}
        onChange={(e) => onChange(e.target.value)}
      />
      {invalid && (
        <span className="risk-text text-xs">
          Choose {displayDate(min)} to {displayDate(max)}.
        </span>
      )}
    </label>
  );
}

export function Parameters({ model }: { model: Model }) {
  const { s, restore, source, change, prediction, projection } = model;
  return (
    <Panel
      title="Monthly forecast"
      actions={
        <button className="text-link text-[13px]" type="button" onClick={restore}>
          <IconReset className="h-4 w-4" />
          Reset amounts
        </button>
      }
    >
      <div className="form-lines">
        <Parameter model={model} label="Living costs" name="living" />
        <Parameter model={model} label="Shopping" name="shopping" />
        <div className="statement-row statement-total">
          <span>Everyday spending</span>
          <strong>{money(s.living + s.shopping)}</strong>
        </div>
        <Parameter model={model} label="Send to India" name="remit" />
      </div>
      <p className="plan-note mt-3">
        {model.saved.living != null || model.saved.shopping != null
          ? 'Custom amounts repeat after the next card debit.'
          : 'After the next card debit, the forecast follows the ' +
            formatMonth(source.plan.second.month) +
            ' payday plan. New transactions update the amount left.'}
        {model.saved.remit == null && ' India transfers use the local forecast setting.'}
      </p>
      <div className="flex flex-wrap gap-2 mt-4">
        <button
          className="btn-outline text-[13px]"
          disabled={prediction.median == null}
          onClick={() => {
            if (prediction.median != null)
              change({ ...splitMonthly(prediction.median, prediction.shopping), remit: prediction.sent ?? 0 });
          }}
        >
          Use recent pace
        </button>
        <button
          className="btn-ghost text-[13px]"
          onClick={() =>
            change({
              living: undefined,
              shopping: undefined,
              remit: undefined,
            })
          }
        >
          Use payday plan
        </button>
      </div>
      <p className="plan-note mt-3">
        Payday plan · {money(projection.nextSpend)}.{' '}
        {prediction.median != null && (
          <>
            Recent pace · {money(prediction.median)} plus {money(prediction.sent)} sent to India.
          </>
        )}
      </p>
      {source.schedule.other && (
        <details className="plan-details mt-4">
          <summary>{source.schedule.other.name} assumptions</summary>
          <Parameter model={model} label="Extra repayment" name="extra" />
          <Parameter model={model} label="Monthly interest" name="rate" />
          <p className="plan-note mt-2">
            Extra repayments use surplus cash only.{' '}
            {source.pattern.count
              ? 'The estimate uses the median interest charge as a share of the last ' +
                source.pattern.count +
                ' statement balances.'
              : 'No statement estimate is available. Enter an assumed monthly rate.'}{' '}
            This percentage is a model input.
          </p>
        </details>
      )}
    </Panel>
  );
}

export function RiskLine({ risk, model }: { risk: Risk | null; model: Model }) {
  const other = model.source.schedule.other;
  const earlier = risk && shiftDay(risk.date, -1);
  const test =
    other &&
    risk &&
    risk.account === 'secondary' &&
    risk.label === other.name + ' estimated interest' &&
    earlier &&
    earlier >= model.input.start &&
    risk.date <= model.end &&
    model.run.risks.some((r) => r.account === 'secondary' && r.date === risk.date && r.amount === risk.amount);
  if (!risk) return <p className="plan-note">The projected payments stay within the modeled limits.</p>;
  return (
    <div className="risk-line">
      <p>
        {risk.date <= model.end ? (
          <Link className="text-link" to={calendar(risk.date)}>
            <IconCalendar className="h-4 w-4" />
            {displayDate(risk.date)}
          </Link>
        ) : (
          displayDate(risk.date)
        )}
        {' · '}
        <strong className="risk-text">{money(risk.amount)} over</strong> the {risk.reason}
        {risk.label === 'Opening balance' ? ' at the start of the day.' : ' after ' + risk.label + '.'}
      </p>
      {test && (
        <div className="flex items-center flex-wrap gap-x-3 gap-y-1">
          <button
            type="button"
            className="text-link text-[13px]"
            onClick={() =>
              model.add({
                label: other.name + ' early payment',
                kind: 'repayment',
                via: 'checking',
                date: earlier,
                amount: risk.amount,
              })
            }
          >
            Test {money(risk.amount)} earlier on {displayDate(earlier, false)}
          </button>
          <span className="plan-note">Scenario only. The regular minimum stays in the plan.</span>
        </div>
      )}
    </div>
  );
}

const kinds: Record<PlanItem['kind'], string> = {
  trip: 'Trip',
  purchase: 'One-off purchase',
  subscription: 'Monthly subscription',
  raise: 'Monthly raise',
  income: 'One-off income',
  repayment: 'Extra card repayment',
};

export function ItemForm({ model, initial, onDone }: { model: Model; initial?: PlanItem; onDone: () => void }) {
  const { source, input, end } = model;
  const [item, setItem] = useState<PlanItem>(
    initial ?? { label: '', date: input.months[1].key + '-01', amount: 0, kind: 'trip', via: 'card' }
  );
  const [error, setError] = useState('');
  const route = ['trip', 'purchase', 'subscription'].includes(item.kind);
  const change = (patch: Partial<PlanItem>) => {
    setError('');
    setItem({ ...item, ...patch });
  };
  return (
    <form
      className="add-plan"
      onSubmit={(e) => {
        e.preventDefault();
        const next = {
          ...item,
          label: item.label.trim() || kinds[item.kind],
          via: route ? item.via : ('checking' as const),
        };
        if (!validItem(next) || next.date < input.start || next.date > end) {
          setError('Enter an amount above zero and a date in the forecast.');
          return;
        }
        model.change({
          plans: initial
            ? model.saved.plans?.map((p) => (p === initial ? next : p))
            : [...(model.saved.plans ?? []), next],
        });
        onDone();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          <span className="label">Type</span>
          <select
            className="input"
            value={item.kind}
            onChange={(e) => change({ kind: e.target.value as PlanItem['kind'] })}
          >
            {Object.entries(kinds)
              .filter(([k]) => k !== 'repayment' || source.schedule.other)
              .map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
          </select>
        </label>
        <label>
          <span className="label">Name</span>
          <input
            className="input"
            autoComplete="off"
            maxLength={72}
            value={item.label}
            placeholder={kinds[item.kind]}
            onChange={(e) => change({ label: e.target.value })}
          />
        </label>
        <DateEntry
          label={item.kind === 'raise' ? 'Effective from' : 'Payment date'}
          date={item.date}
          min={input.start}
          max={end}
          onChange={(date) => change({ date })}
        />
        {route && (
          <label>
            <span className="label">Pay with</span>
            <select
              className="input"
              value={item.via}
              onChange={(e) => change({ via: e.target.value as PlanItem['via'] })}
            >
              <option value="card">{source.mainCard}</option>
              <option value="checking">{source.currentAccount}</option>
            </select>
          </label>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 mt-4">
        <div className="planning-input gap-3">
          <span>Amount</span>
          <Amount label="Plan amount" value={item.amount} change={(amount) => change({ amount })} />
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn-ghost" onClick={onDone}>
            Cancel
          </button>
          <button className="btn-primary">{initial ? 'Save changes' : 'Add to plan'}</button>
        </div>
      </div>
      {error && (
        <p role="alert" className="risk-text">
          {error}
        </p>
      )}
    </form>
  );
}

export function Commitments({ model }: { model: Model }) {
  const [editing, edit] = useState<PlanItem | 'new' | null>(null);
  const [removed, remember] = useState<PlanItem | null>(null);
  const { saved, source, remove } = model;
  const fixed = source.commitments.filter((c) => c.remaining);
  const scenarios = [...(saved.plans ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  return (
    <Panel
      title="Dated plans"
      actions={
        !editing && (
          <button className="text-link" onClick={() => edit('new')}>
            <IconPlus className="h-4 w-4" />
            Add a plan
          </button>
        )
      }
    >
      {editing && (
        <ItemForm
          key={editing === 'new' ? 'new' : scenarios.indexOf(editing)}
          model={model}
          initial={editing === 'new' ? undefined : editing}
          onDone={() => edit(null)}
        />
      )}
      {removed && (
        <div role="status" className="plan-actions py-3">
          <span>{removed.label} removed.</span>
          <button
            type="button"
            className="text-link"
            onClick={() => {
              model.add(removed);
              remember(null);
            }}
          >
            Undo
          </button>
        </div>
      )}
      {!fixed.length && !scenarios.length && !editing && (
        <p className="plan-note">
          Try a trip, a raise, a subscription or a one-time expense. Pick the date and the account.
        </p>
      )}
      {fixed.map((c) => (
        <div key={c.label} className="plan-entry">
          <div>
            <Link className="text-link" to={'/trips/' + c.tripId}>
              {c.label}
            </Link>
            <p className="plan-note">
              {displayDate(c.date)} · {money(c.paid)} paid of {money(c.total)}
            </p>
            <p className="plan-note">
              Committed · {source.mainCard} to {c.wallet}
            </p>
          </div>
          <strong>{money(c.remaining)}</strong>
        </div>
      ))}
      {scenarios.map((p, i) => (
        <div className="plan-entry" key={i}>
          <div>
            <button className="text-link" onClick={() => edit(p)} title={'Edit ' + p.label}>
              {p.label}
            </button>
            <p className="plan-note">
              {displayDate(p.date)} · {kinds[p.kind]} ·{' '}
              {model.s.plans.includes(p)
                ? p.via === 'card'
                  ? source.mainCard
                  : source.currentAccount
                : 'Past date, excluded'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <strong>
              {['raise', 'income'].includes(p.kind) ? '+' : ''}
              {money(p.amount)}
            </strong>
            <button
              className="icon-btn"
              aria-label={'Remove ' + p.label}
              onClick={() => {
                remove(p);
                remember(p);
                if (editing === p) edit(null);
              }}
            >
              <IconTrash className="h-4 w-4" />
            </button>
          </div>
        </div>
      ))}
      {(fixed.length > 0 || scenarios.length > 0) && (
        <p className="plan-note pt-3">
          Test plans stay in this browser. Remove a recurring plan when the ledger starts covering it.
        </p>
      )}
    </Panel>
  );
}

export function Method({ model }: { model: Model }) {
  const { source, s } = model;
  const other = source.schedule.other;
  return (
    <details className="plan-details">
      <summary>What the forecast includes</summary>
      <div className="reading mt-1 space-y-3">
        <p>
          Opening balances come from {displayDate(source.asOf)}. {source.currentAccount} starts at{' '}
          {money(source.plan.current)}. {source.mainCard} has {money(source.plan.cardDebt)} in use, including{' '}
          {money(Math.abs(source.pending))} pending. Checking room includes an overdraft of{' '}
          {money(source.plan.overdraft)}.
        </p>
        <p>
          After cards means checking and reserved wallets less the cards shown here. Other accounts, holdings and
          INR balances stay separate. Only recorded reimbursements count unless you add a future income item.
        </p>
        <p>
          Monthly salary uses the latest deposit of {money(source.schedule.salary)}. Dates come from your settings
          and recent payments. Weekends and holidays can change them. On payday, regular checking bills and the
          card minimum are tested before salary. The main card debit clears before any manual top-up.
        </p>
        <p>
          The plan spreads everyday costs over the days after each reset until payday or the card cutoff. The
          first period uses {money(s.first)} from the saved{' '}
          <Link className="text-link" to="/forecast">
            payday plan
          </Link>
          . Only its targets carry over. Temporary edits to bills or fees stay on that page.
        </p>
        <p>
          Manual card top-ups cover estimated checking needs until the next pay, including earmarked instalments.{' '}
          Each one increases the following card bill. Availability and fees may change. The calendar assumes{' '}
          {money(source.plan.fee)} per transfer.
        </p>
        {other && (
          <p>
            {other.name} begins at {money(other.debt)}. The model uses up to {money(other.minimum)} monthly, plus
            assumed interest of {num(s.rate / 100)}% on the remaining balance at statement close. Actual charges
            and minimums may differ. No new purchases use this card.
          </p>
        )}
        <p>
          Amounts after a shortfall assume every obligation still clears. These are estimates. No transactions or
          payments are created.
        </p>
      </div>
    </details>
  );
}
