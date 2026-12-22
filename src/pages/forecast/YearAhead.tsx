import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { simulate, budget } from '../../../shared/simulation';
import { splitMonthly } from '../../../shared/scenario';
import { Panel } from '../../components/ui';
import { cx, displayDate, formatMonth } from '../../lib/format';
import { calendar, Commitments, Line, money, Parameters, RiskLine, sign } from './Controls';
import { PathChart } from './PathChart';
import type { Model } from './useOutlook';

const metrics = {
  net: 'After cards',
  cash: 'Checking',
  card: 'Main card owed',
  secondary: 'Second card owed',
} as const;

export function YearAhead({ model }: { model: Model }) {
  const { s, run, input, prediction: h, source } = model;
  const [metric, select] = useState<keyof typeof metrics>('net');
  const [expanded, setExpanded] = useState(false);
  const controls = useRef<HTMLDivElement>(null);
  const outlook = useMemo(() => {
    const recent =
      h.median == null ? null : simulate(input, { ...s, living: h.median, shopping: 0, remit: h.sent ?? 0 });
    const range = [h.low, h.high].map((n) =>
      n == null ? null : simulate(input, { ...s, living: Math.max(0, n), shopping: 0, remit: h.sent ?? 0 })
    );
    return { recent, range };
  }, [input, s, h]);
  const { recent, range } = outlook;
  const ceiling = useMemo(() => budget(input, s, input.months[6].key + '-01'), [input, s]);
  const last = run.months.at(-1)!;
  const low = run.months.reduce((a, b) => (a.low.lowRoom <= b.low.lowRoom ? a : b)).low;
  const year = last.month.slice(0, 4);
  const checkpoints = [model.projection.first, model.projection.second].map((period) => {
    const events = run.days.find((day) => day.date === period.sweep)?.events ?? [];
    return {
      month: period.key,
      sweep: period.sweep!,
      debit: events.find((e) => e.kind === 'debit')?.amount ?? 0,
      transfer: events.find((e) => e.kind === 'funding' && !e.openingFunding)?.amount ?? 0,
    };
  });
  const transfers = run.months.reduce((n, m) => n + m.transfer, 0);
  return (
    <>
      <div className="forecast-split">
        <div className="plan-stack">
          <Panel
            title={'Through ' + formatMonth(last.month)}
            actions={
              <select
                className="input !w-auto"
                aria-label="Projected balance"
                value={metric}
                onChange={(e) => select(e.target.value as keyof typeof metrics)}
              >
                {Object.entries(metrics)
                  .filter(([k]) => k !== 'secondary' || source.schedule.other)
                  .map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
              </select>
            }
          >
            <div className="plan-lead" aria-live="polite">
              <p>
                {metric === 'net' ? 'Your balance after cards' : metrics[metric]} goes from{' '}
                <strong>{money(run.opening[metric])}</strong> to <strong>{money(last[metric])}</strong>.
              </p>
              <p className="plan-note">
                {metric === 'net' ? 'Checking and planned wallets less outstanding cards. ' : ''}
                {run.firstRisk
                  ? 'This projection shows what you’d owe if all charges went through, even beyond a limit.'
                  : 'Month-end balances after estimated payments.'}
              </p>
              <div className="flex items-center flex-wrap gap-x-4 gap-y-1 mt-2">
                <button
                  type="button"
                  className="text-link"
                  aria-expanded={expanded}
                  aria-controls="balance-breakdown"
                  onClick={() => setExpanded(!expanded)}
                >
                  {expanded ? 'Hide' : 'Show'} balance breakdown
                </button>
                <button
                  type="button"
                  className="text-link monthly-jump"
                  onClick={() => {
                    controls.current?.scrollIntoView({ block: 'start' });
                    controls.current?.querySelector('input')?.focus({ preventScroll: true });
                  }}
                >
                  Edit monthly amounts
                </button>
              </div>
              <div hidden={!expanded} id="balance-breakdown">
                <dl className="compare-rows">
                  <div>
                    <dt>Account</dt>
                    <dd>{displayDate(source.asOf)}</dd>
                    <dd>{formatMonth(last.month)}</dd>
                  </div>
                  <div>
                    <dt>{source.currentAccount}</dt>
                    <dd>{money(run.opening.cash)}</dd>
                    <dd>{money(last.cash)}</dd>
                  </div>
                  <div>
                    <dt>Planned wallets</dt>
                    <dd>{money(run.opening.wallet)}</dd>
                    <dd>{money(last.wallet)}</dd>
                  </div>
                  <div>
                    <dt>Less {source.mainCard}</dt>
                    <dd>{money(-run.opening.card)}</dd>
                    <dd>{money(-last.card)}</dd>
                  </div>
                  {source.schedule.other && (
                    <div>
                      <dt>Less {source.schedule.other.name}</dt>
                      <dd>{money(-run.opening.secondary)}</dd>
                      <dd>{money(-last.secondary)}</dd>
                    </div>
                  )}
                  <div className="font-semibold">
                    <dt>After cards</dt>
                    <dd>{money(run.opening.net)}</dd>
                    <dd>{money(last.net)}</dd>
                  </div>
                </dl>
              </div>
            </div>
            <PathChart
              months={run.months.map((m) => m.month)}
              lines={[
                { label: 'Your plan', values: run.months.map((m) => m[metric]) },
                ...(recent ? [{ label: 'Recent pace', values: recent.months.map((m) => m[metric]) }] : []),
              ]}
              caption={
                'Month-end ' +
                metrics[metric] +
                ' through ' +
                year +
                '. The monthly table lists each planned balance.'
              }
            />
            {run.risks.length ? (
              <div aria-live="polite">
                <h3 className="font-semibold mt-3">First shortfall on each account</h3>
                {run.risks.map((r) => (
                  <RiskLine key={r.account} risk={r} model={model} />
                ))}
              </div>
            ) : (
              <RiskLine risk={null} model={model} />
            )}
            <dl className="mt-4">
              <Line
                label={
                  <Link className="text-link" to={calendar(low.date)}>
                    Lowest checking room · {displayDate(low.date)}
                  </Link>
                }
              >
                {money(low.lowRoom)}
              </Line>
              <Line label="Total borrowed to top up checking">{money(transfers)}</Line>
              <Line label="Change after cards" strong>
                <span className={last.net < run.opening.net ? 'risk-text' : 'positive-text'}>
                  {sign(last.net - run.opening.net)}
                </span>
              </Line>
            </dl>
            <p className="plan-note mt-3">
              Checking room includes overdraft. Top-ups are transfers and add to the following card debit.
            </p>
          </Panel>
          <Panel
            title="Next two card debits"
            actions={
              <Link className="text-link" to="/forecast">
                Payday forecast
              </Link>
            }
          >
            <dl className="compare-rows">
              <div>
                <dt>Payment</dt>
                <dd>Payday forecast</dd>
                <dd>Year ahead</dd>
              </div>
              {checkpoints.map((m, i) => (
                <div key={m.month}>
                  <dt>
                    <Link className="text-link" to={calendar(m.sweep!)}>
                      {displayDate(m.sweep!)}
                    </Link>
                  </dt>
                  <dd>{money(i === 0 ? model.projection.debit : model.projection.nextDebit)}</dd>
                  <dd>{money(m.debit)}</dd>
                </div>
              ))}
              <div>
                <dt>Top-up after reset</dt>
                <dd>{money(model.projection.transfer)}</dd>
                <dd>{money(checkpoints[0].transfer)}</dd>
              </div>
            </dl>
            <p className="plan-note mt-3">
              Both start with {money(s.first)} left and include scheduled payments, {money(s.remit)} per month to
              India and dated plans. After reset the payday plan leaves {money(model.projection.nextSpend)}. The
              year view uses {money(s.living + s.shopping)} per cycle, less purchases already made.
              {model.projection.transferNow > 0 &&
                ' The outstanding top-up is ' + money(model.projection.transferNow) + '.'}{' '}
              Checking top-ups increase your card debit.
            </p>
          </Panel>
          <Commitments model={model} />
        </div>
        <div className="plan-stack">
          <div ref={controls} className="scroll-mt-20">
            <Parameters model={model} />
          </div>
          <section className="forecast-cap">
            <h2 className="section-title">What fits each month</h2>
            {ceiling.monthly > 0 ? (
              <>
                <p className="mt-2">
                  Up to <strong>{money(ceiling.monthly)}</strong> for living costs and shopping combined.
                </p>
                {ceiling.monthly !== s.living + s.shopping && (
                  <button
                    type="button"
                    className="text-link mt-3"
                    onClick={() => model.change(splitMonthly(ceiling.monthly, s.shopping))}
                  >
                    Test this ceiling
                  </button>
                )}
              </>
            ) : (
              <p className="mt-2">
                Even with everyday spending at zero, a payment may exceed a limit or debt may grow. Check the
                first shortfall and dated payments.
              </p>
            )}
            <p className="plan-note mt-2">
              Tests account limits through the following statement. Combined debt must finish no higher than it
              began. The ceiling can use every cent of overdraft.
            </p>
            <Link to="/forecast/purchase" className="text-link mt-3">
              Check a purchase
            </Link>
          </section>
        </div>
      </div>
      <Panel
        title="Month by month"
        actions={
          <Link className="text-link" to="/forecast/calendar">
            Open calendar
          </Link>
        }
      >
        <div className="plan-scroll" tabIndex={0} role="region" aria-label="Projected monthly balances">
          <table className="plan-table monthly-balances">
            <thead>
              <tr>
                <th scope="col">Month</th>
                <th>Salary</th>
                <th>Outgoings</th>
                <th>Card debit</th>
                <th>Top-up</th>
                <th>Checking</th>
                <th>Main card</th>
                {source.schedule.other && <th>{source.schedule.other.name}</th>}
                <th>After cards</th>
              </tr>
            </thead>
            <tbody>
              {run.months.map((m) => (
                <tr key={m.month}>
                  <th scope="row">
                    <Link className="text-link" to={calendar(m.risk?.date ?? m.low.date)}>
                      {formatMonth(m.month)}
                    </Link>
                    {m.risk && <span className="risk-text block font-medium text-xs">Shortfall</span>}
                  </th>
                  <td>{money(m.salary)}</td>
                  <td>{money(m.spending)}</td>
                  <td>{money(m.debit)}</td>
                  <td>{money(m.transfer)}</td>
                  <td>{money(m.cash)}</td>
                  <td>{money(m.card)}</td>
                  {source.schedule.other && <td>{money(m.secondary)}</td>}
                  <td className="font-semibold">{money(m.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="plan-note mt-3">
          The first month covers remaining days only. Outgoings include spending, interest and remittances. Card
          debits and top-ups move balances. Select a month to inspect its tightest day.
        </p>
      </Panel>
      <Panel
        title="Prediction accuracy"
        actions={
          <Link to="/forecast/history" className="text-link">
            Monthly history
          </Link>
        }
      >
        <div className="grid gap-6 xl:grid-cols-2">
          <div>
            <div className="flex flex-wrap gap-2 mb-4">
              {model.history.map((p) => (
                <button
                  type="button"
                  key={p.size}
                  className={cx('btn-outline', p.size === h.size && 'selected-plan')}
                  aria-pressed={p.size === h.size}
                  disabled={p.median == null}
                  onClick={() => model.change({ window: p.size })}
                >
                  {p.size} months
                </button>
              ))}
            </div>
            {h.median == null ? (
              <p>At least three consecutive complete months are needed for a prediction.</p>
            ) : (
              <>
                <p className="reading">
                  From {formatMonth(h.sample[0].month)} to {formatMonth(h.sample.at(-1)!.month)}, typical everyday
                  spending was <strong>{money(h.median)}</strong> a month. The middle half fell between{' '}
                  {money(h.low)} and {money(h.high)}.
                </p>
                <p className="plan-note mt-3">
                  Recent pace uses the median spending and median remittance for those months. Trips, matched
                  bills and internal transfers are excluded from everyday costs. It uses the same fixed
                  commitments and dated plans as your projection.
                </p>
                <dl className="mt-3">
                  <Line label="Typical monthly remittance">{money(h.sent)}</Line>
                  <Line label="Typical shopping">{money(h.shopping)}</Line>
                  <Line label="Average absolute error" strong>
                    {h.error == null ? 'No test months' : money(h.error)}
                  </Line>
                </dl>
                {range[0] && range[1] && (
                  <p className="plan-note mt-3">
                    At the higher and lower everyday spending levels, the ending balance after cards ranges from{' '}
                    {money(range[1].months.at(-1)!.net)} to {money(range[0].months.at(-1)!.net)}. These are
                    estimates based on past spending levels.
                  </p>
                )}
              </>
            )}
          </div>
          <div>
            {h.backtest.length ? (
              <>
                <PathChart
                  months={h.backtest.map((m) => m.month)}
                  lines={[
                    { label: 'Recorded', values: h.backtest.map((m) => m.actual) },
                    { label: 'Predicted', values: h.backtest.map((m) => m.predicted) },
                  ]}
                  caption="Everyday spending predicted using only the preceding complete months, compared with actual spending."
                />
                <details className="plan-details">
                  <summary>See {h.backtest.length} test months</summary>
                  <table className="plan-table">
                    <thead>
                      <tr>
                        <th>Month</th>
                        <th>Predicted</th>
                        <th>Actual</th>
                        <th>Miss</th>
                      </tr>
                    </thead>
                    <tbody>
                      {h.backtest.map((t) => (
                        <tr key={t.month}>
                          <th>{formatMonth(t.month)}</th>
                          <td>{money(t.predicted)}</td>
                          <td>{money(t.actual)}</td>
                          <td>{sign(t.actual - t.predicted)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
                <p className="plan-note mt-2">
                  For each test month the prediction uses only the {h.size} complete months immediately before it.
                  Error measures everyday spending only.
                </p>
              </>
            ) : (
              <p className="plan-note">Testing starts once there is a later complete month to compare.</p>
            )}
          </div>
        </div>
      </Panel>
    </>
  );
}
