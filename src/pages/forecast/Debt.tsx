import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { payoff, simulate } from '../../../shared/simulation';
import { Panel } from '../../components/ui';
import { formatMonth, num } from '../../lib/format';
import { Line, money, Parameter, RiskLine, sign } from './Controls';
import { PathChart } from './PathChart';
import type { Model } from './useOutlook';

const when = (month: string | null) => (month ? formatMonth(month) : 'Beyond 10 years');

export function Debt({ model }: { model: Model }) {
  const { input, s, source } = model;
  const other = source.schedule.other;
  const run = useMemo(() => simulate(input, s, 120), [input, s]);
  const minimum = useMemo(() => (s.extra ? simulate(input, { ...s, extra: 0 }, 120) : run), [input, s, run]);
  const result = payoff(run),
    base = payoff(minimum);
  const start = run.opening;
  const index = Math.max(
    12,
    ...[result.clear, base.clear].map((k) => (k ? run.months.findIndex((m) => m.month === k) + 3 : 119))
  );
  const span = run.months.slice(0, index + 1);
  const cardName = other?.name ?? 'Second card';
  const extra = run.months.reduce((n, m) => n + m.extra, 0);
  return (
    <>
      <div className="forecast-split">
        <Panel title="When could you cover the debt?">
          <div className="plan-lead" aria-live="polite">
            <p>
              {result.clear ? (
                <>
                  By <strong>{when(result.clear)}</strong> in this scenario.
                </>
              ) : (
                'These balances take longer than the ten-year forecast.'
              )}
            </p>
            <p className="plan-note">
              Checking must cover the main card with the other card paid off at every remaining month end.
              {run.firstRisk ? ' This path depends on resolving the shortfall.' : ''}
            </p>
          </div>
          <PathChart
            months={span.map((m) => m.month)}
            lines={[
              { label: 'Still uncovered', values: span.map((m) => Math.max(0, m.card + m.secondary - m.cash)) },
              { label: 'Overdraft', values: span.map((m) => Math.max(0, -m.cash)) },
              ...(other ? [{ label: cardName, values: span.map((m) => m.secondary) }] : []),
            ]}
            caption="Remaining combined debt, checking overdraft and secondary balance by month."
          />
          <RiskLine risk={run.firstRisk} model={model} />
          <dl className="mt-3">
            <Line label="Opening overdraft">{money(Math.max(0, -start.cash))}</Line>
            <Line label={source.mainCard + ' with holds'}>{money(start.card)}</Line>
            {other && <Line label={cardName + ' with holds'}>{money(start.secondary)}</Line>}
            <Line label="Opening debt after checking" strong>
              {money(Math.max(0, start.card + start.secondary - start.cash))}
            </Line>
          </dl>
        </Panel>
        <Panel title="Repayment choices">
          {other ? (
            <>
              <Parameter name="extra" label="Extra each month" model={model} />
              <Parameter name="rate" label="Monthly interest" model={model} />
              <p className="plan-note mt-3">
                Up to {money(other.minimum)} monthly goes to {cardName}. Extra payments use positive checking
                balances left after the next bills. The model never borrows to make a monthly extra payment.
              </p>
              <p className="plan-note mt-3">
                Interest starts at {num(source.pattern.rate / 100)}% per month based on {source.pattern.count}{' '}
                recent statements. Actual interest can vary.
              </p>
            </>
          ) : (
            <p className="plan-note">
              The current profile has one repayment card. Reduce monthly spending to see its effect on your
              overdraft.
            </p>
          )}
          <div className="mt-4">
            <Parameter name="living" label="Living costs" model={model} />
            <Parameter name="shopping" label="Shopping" model={model} />
          </div>
          <Link className="text-link mt-4" to="/forecast/year">
            Edit dated plans and remittances
          </Link>
        </Panel>
      </div>
      <Panel title="Payoff comparison">
        <dl className="compare-rows">
          <div>
            <dt>Checkpoint</dt>
            <dd>Without monthly extras</dd>
            <dd>Your plan</dd>
          </div>
          {other && (
            <div>
              <dt>{cardName} paid off</dt>
              <dd>{when(base.secondary)}</dd>
              <dd>{when(result.secondary)}</dd>
            </div>
          )}
          <div>
            <dt>Checking stays positive or zero</dt>
            <dd>{when(base.checking)}</dd>
            <dd>{when(result.checking)}</dd>
          </div>
          <div>
            <dt>Both cards covered</dt>
            <dd>{when(base.clear)}</dd>
            <dd>{when(result.clear)}</dd>
          </div>
          <div>
            <dt>Estimated interest and fees</dt>
            <dd>{money(base.interest)}</dd>
            <dd>{money(result.interest)}</dd>
          </div>
        </dl>
        <p className="plan-note mt-4">
          Over the same ten years, all extra payments total {money(extra)}. Interest and fee difference ·{' '}
          {sign(result.interest - base.interest)}. Results cover the modeled accounts only and assume the plan
          continues.
        </p>
        <details className="plan-details mt-4">
          <summary>Annual balances</summary>
          <div className="plan-scroll">
            <table className="plan-table">
              <thead>
                <tr>
                  <th>Month</th>
                  <th>Checking</th>
                  <th>Main card</th>
                  {other && <th>{cardName}</th>}
                  <th>After cards</th>
                </tr>
              </thead>
              <tbody>
                {run.months
                  .filter((_, i) => i % 12 === 11 || i === run.months.length - 1)
                  .map((m) => (
                    <tr key={m.month}>
                      <th>{formatMonth(m.month)}</th>
                      <td>{money(m.cash)}</td>
                      <td>{money(m.card)}</td>
                      {other && <td>{money(m.secondary)}</td>}
                      <td>{money(m.net)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </details>
      </Panel>
    </>
  );
}
