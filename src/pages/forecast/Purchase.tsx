import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { comparePurchase, purchaseLimits, type PlanItem } from '../../../shared/simulation';
import { Amount } from '../../components/Amount';
import { Panel } from '../../components/ui';
import { cx, displayDate } from '../../lib/format';
import { calendar, DateEntry, Line, money, RiskLine, sign } from './Controls';
import type { Model } from './useOutlook';

export function Purchase({ model }: { model: Model }) {
  const { input, s, source, end } = model;
  const [amount, price] = useState(0);
  const [name, rename] = useState('');
  const [date, choose] = useState(input.start);
  const [via, route] = useState<PlanItem['via']>('card');
  const [saved, save] = useState<PlanItem | null>(null);
  const item: PlanItem = { amount, label: name.trim() || 'Purchase', date, via, kind: 'purchase' };
  const valid = date >= input.start && date <= end;
  const limits = useMemo(() => (valid ? purchaseLimits(input, s, date) : null), [input, s, date, valid]);
  const comparison = useMemo(
    () =>
      comparePurchase(input, s, {
        amount,
        label: name.trim() || 'Purchase',
        date: valid ? date : input.start,
        via,
        kind: 'purchase',
      }),
    [input, s, amount, date, via, name, valid]
  );
  const { original, revised, checks, fits } = comparison;
  const baselineIssue = original.firstRisk;
  const extraDebt = (checks.at(-1)?.revised.net ?? 0) < Math.min(0, revised.opening.net);
  const title = !valid
    ? 'Choose a date in the forecast'
    : !amount
      ? 'Enter a purchase amount'
      : !checks.length
        ? 'Salary dates needed'
        : baselineIssue
          ? 'The existing plan already runs short'
          : revised.firstRisk
            ? 'This would exceed a limit'
            : fits
              ? 'Fits the next three paydays'
              : 'This leaves more debt';
  return (
    <>
      <div className="forecast-split purchase-layout">
        <Panel title="Try a purchase">
          <label>
            <span className="label">Purchase name</span>
            <input
              className="input"
              placeholder="Optional"
              maxLength={72}
              autoComplete="off"
              value={name}
              onChange={(e) => rename(e.target.value)}
            />
          </label>
          <div className="mt-4">
            <span className="label">Price</span>
            <Amount prominent label="Purchase price" value={amount} change={price} />
          </div>
          <div className="grid gap-3 mt-4">
            <DateEntry label="When would you pay?" date={date} onChange={choose} min={input.start} max={end} />
            <label>
              <span className="label">Payment account</span>
              <select className="input" value={via} onChange={(e) => route(e.target.value as PlanItem['via'])}>
                <option value="card">{source.mainCard}</option>
                <option value="checking">{source.currentAccount}</option>
              </select>
            </label>
          </div>
          <button
            type="button"
            className="btn-primary mt-5"
            disabled={!amount || !valid}
            onClick={() => {
              model.add(item);
              save(item);
              price(0);
              rename('');
            }}
          >
            Add to plan
          </button>
          {saved && (
            <p role="status" className="plan-note mt-2">
              {saved.label} added.{' '}
              <Link className="text-link" to="/forecast/year">
                Review plans
              </Link>
            </p>
          )}
        </Panel>
        <Panel title={title}>
          <div aria-live="polite">
            {!!amount && valid && checks.length > 0 ? (
              <>
                <p className="reading mb-4">
                  {money(amount)} from {via === 'checking' ? source.currentAccount : source.mainCard} on{' '}
                  {displayDate(date)}. This tests the plan through {displayDate(revised.days.at(-1)!.date)},
                  including the third payday and its bills.
                </p>
                <RiskLine risk={revised.firstRisk} model={model} />
                <dl className="my-4">
                  <Line label="Lowest checking room">
                    {money(Math.min(...revised.days.map((d) => d.lowRoom)))}
                  </Line>
                  <Line label="Lowest main card room">
                    {money(Math.min(...revised.days.map((d) => d.lowCardRoom)))}
                  </Line>
                  <Line label="End balance after cards" strong>
                    {money(checks.at(-1)!.revised.net)}
                  </Line>
                  <Line label="Change vs current plan">{sign(checks.at(-1)!.change)}</Line>
                </dl>
                {extraDebt && <p className="risk-text mb-3">Combined debt would exceed the opening level.</p>}
                {baselineIssue && (
                  <p className="plan-note">
                    Without the purchase, the first gap is {money(baselineIssue.amount)} on{' '}
                    {displayDate(baselineIssue.date)}.
                  </p>
                )}
              </>
            ) : valid ? (
              <>
                <p className="reading mb-4">
                  Test a purchase on either account and see how it affects your next three paydays.
                </p>
                {baselineIssue && <RiskLine risk={baselineIssue} model={model} />}
              </>
            ) : null}
            {limits && (
              <div className="my-4">
                <h3 className="font-semibold">Maximum single purchase on {displayDate(date)}</h3>
                <dl>
                  {(['checking', 'card'] as const).map((account) => (
                    <Line key={account} label={account === 'card' ? source.mainCard : source.currentAccount}>
                      {limits[account] ? (
                        <button
                          type="button"
                          className="text-link"
                          aria-label={
                            'Test ' +
                            money(limits[account]) +
                            ' on ' +
                            (account === 'card' ? source.mainCard : source.currentAccount)
                          }
                          onClick={() => {
                            route(account);
                            price(limits[account]);
                            save(null);
                          }}
                        >
                          {money(limits[account])}
                        </button>
                      ) : (
                        money(0)
                      )}
                    </Line>
                  ))}
                </dl>
                <p className="plan-note mt-2">
                  {limits.card || limits.checking
                    ? 'Choose a figure to test it. Each uses the same repayment capacity. Do not add them together.'
                    : 'No additional purchase fits the current forecast.'}
                </p>
              </div>
            )}
            <p className="plan-note">
              A purchase fits only if the accounts stay within their limits and combined debt finishes no higher
              than today. The check includes your monthly plan and all saved commitments.
            </p>
            <Link className="text-link mt-3" to="/forecast/year">
              Edit expected costs
            </Link>
          </div>
        </Panel>
      </div>
      {valid && (
        <Panel title="The next three salaries">
          <p className="plan-note mb-3">
            Select a payday to open its current calendar. Added purchases appear there after you save them.
          </p>
          <div className="plan-scroll" tabIndex={0} role="region" aria-label="Before and after the purchase">
            <table className="plan-table">
              <thead>
                <tr>
                  <th>Salary date</th>
                  <th>Salary</th>
                  <th>Card debit</th>
                  <th>Top-up</th>
                  <th>After cards now</th>
                  <th>With purchase</th>
                  <th>Change</th>
                </tr>
              </thead>
              <tbody>
                {checks.map(({ original: a, revised: b, change }) => (
                  <tr key={a.month}>
                    <th>
                      {a.pay! <= end ? (
                        <Link className="text-link" to={calendar(a.pay!)}>
                          {displayDate(a.pay!)}
                        </Link>
                      ) : (
                        displayDate(a.pay!)
                      )}
                    </th>
                    <td>{money(b.salary)}</td>
                    <td>{money(b.debit)}</td>
                    <td>{money(b.transfer)}</td>
                    <td>{money(a.net)}</td>
                    <td className="font-semibold">{money(b.net)}</td>
                    <td className={cx(change < 0 && 'risk-text')}>{sign(change)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="plan-note mt-3">
            Balances use month end. A card purchase on or after the cutoff increases the following bill.
          </p>
        </Panel>
      )}
    </>
  );
}
