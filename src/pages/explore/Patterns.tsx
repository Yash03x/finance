import type { Evidence } from '../../../shared/explore';
import { habits, lifestyle } from '../../../shared/explore';
import { Panel } from '../../components/ui';
import { cx, formatMonth, pct } from '../../lib/format';
import { Line, money, sign } from '../forecast/Controls';
import { Drill } from './Questions';

type Props = { evidence: Evidence; period: string[] };
const span = (list: string[]) =>
  formatMonth(list[0]) + (list.length === 1 ? '' : ' – ' + formatMonth(list.at(-1)!));

export function Lifestyle({ evidence, previous, period }: Props & { previous: string[] }) {
  const x = lifestyle(evidence.rows, previous, period);
  const max = Math.max(1, ...x.categories.map((c) => Math.abs(c.change)));
  const delta = x.after - x.before;
  return (
    <>
      <div className="forecast-split">
        <Panel title="Cost of everyday life">
          <div className="plan-lead">
            <p>
              Monthly costs {delta > 0 ? 'rose by ' : delta < 0 ? 'fell by ' : 'held at '}
              <strong>{money(delta ? Math.abs(delta) : x.after)}</strong>
              {delta !== 0 && x.before > 0 ? ' (' + pct(Math.abs(delta) / x.before) + ')' : ''}.
            </p>
            <p className="plan-note">
              Comparing consecutive groups of complete euro months. Adjusted for trip shares and refunds.
            </p>
          </div>
          <dl>
            <Line label={span(previous)}>{money(x.before)} / month</Line>
            <Line label={span(period)}>{money(x.after)} / month</Line>
            <Line label="Monthly change" strong>
              {sign(delta)}
            </Line>
          </dl>
        </Panel>
        <div className="reading">
          <h2 className="section-title mb-3">What changed?</h2>
          {x.categories.slice(0, 3).map((c) => (
            <p key={c.category} className="mb-1">
              <strong>{c.category}</strong> · {sign(c.change)} per month
            </p>
          ))}
          <p className="plan-note mt-3">
            Includes ordinary bills and purchases. Excludes holiday costs, interest, bank fees, transfers and
            spending on behalf of others. Changes reflect your mix of purchases as well as prices.
          </p>
        </div>
      </div>
      <Panel title="Changes by category">
        <p className="plan-note mb-3">
          Each line compares monthly averages. Open it for the underlying charges and credits.
        </p>
        {x.categories.map((c) => (
          <div key={c.category} className="shift-line">
            <Drill
              title={c.category}
              total={sign(c.change)}
              helper={money(c.before) + ' to ' + money(c.after)}
              rows={c.rows}
            />
            <div className="shift-scale" aria-hidden="true">
              <span
                style={{
                  width: (Math.abs(c.change) * 50) / max + '%',
                  [c.change < 0 ? 'right' : 'left']: '50%',
                  background: c.change > 0 ? 'var(--spending)' : 'var(--income)',
                }}
              />
            </div>
          </div>
        ))}
        {!x.categories.length && <p>No everyday purchases in these months.</p>}
      </Panel>
    </>
  );
}

export function Habits({ evidence, period }: Props) {
  const x = habits(evidence.rows, period);
  const payday = x.before != null && x.after != null ? x.after - x.before : null;
  const max = Math.max(...x.weekdays.map((d) => Math.abs(d.average)), 1);
  const whole = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const [biggest] = [...x.weekdays].sort((a, b) => b.average - a.average);
  return (
    <>
      <div className="forecast-split">
        <Panel title="A typical week">
          <p className="reading mb-4">
            {x.count ? (
              <>
                Spending averages <strong>{money(biggest.average)}</strong> on {whole[biggest.day]}s, the highest
                daily average.
              </>
            ) : (
              'No purchases in this period.'
            )}
          </p>
          <ul className="weekday-bars">
            {x.weekdays.map((d) => (
              <li key={d.day}>
                <span>{whole[d.day]}</span>
                <div aria-hidden="true">
                  <span
                    className={cx(d.day === biggest.day && 'peak-day')}
                    style={{ width: (100 * Math.abs(d.average)) / max + '%' }}
                  />
                </div>
                <strong>{money(d.average)}</strong>
              </li>
            ))}
          </ul>
          <p className="plan-note mt-4">
            Average per calendar day, including days with no purchases. Negative amounts reflect net credits.
          </p>
        </Panel>
        <Panel title="Around payday">
          {payday != null ? (
            <>
              <div className="plan-lead">
                <p>
                  {payday === 0 ? (
                    'Spending was level.'
                  ) : (
                    <>
                      <strong>
                        {money(Math.abs(payday))} {payday > 0 ? 'more' : 'less'}
                      </strong>{' '}
                      in the three days after payday.
                    </>
                  )}
                </p>
              </div>
              <dl>
                <Line label="Three days before">{money(x.before)}</Line>
                <Line label="Three days after">{money(x.after)}</Line>
              </dl>
              <p className="plan-note mt-3">
                Average totals across {x.paydays} matched salary dates. Both three-day windows must be fully
                covered. Payday itself is excluded.
              </p>
            </>
          ) : (
            <p className="plan-note">No salary dates with three complete days on either side.</p>
          )}
        </Panel>
      </div>
      <Panel title="Frequent purchases and refunds">
        <p className="plan-note mb-3">
          Of {x.count} purchases, {x.smallCount} cost €10 or less.{' '}
          {x.bought > 0 && (
            <>
              Shopping credits equal {pct(x.refunded / x.bought)} of gross shopping charges. A credit can relate
              to an earlier month.
            </>
          )}
        </p>
        <Drill
          title="Purchases up to €10"
          rows={x.small}
          total={money(x.smallCost)}
          helper={x.smallCount + ' charges'}
        />
        <Drill
          title="Shopping after credits"
          rows={x.shopping}
          total={money(x.bought - x.refunded)}
          helper={money(x.bought) + ' charged · ' + money(x.refunded) + ' credited'}
        />
        <h3 className="font-semibold mt-6 mb-2">Most frequent payment descriptions</h3>
        {x.repeat.slice(0, 8).map((group) => (
          <Drill
            key={group.label}
            title={group.label}
            rows={group.rows}
            total={money(group.cost)}
            helper={group.count + ' purchases'}
          />
        ))}
        {!x.repeat.length && <p className="plan-note">No repeated payment descriptions.</p>}
      </Panel>
      <p className="plan-note">
        Based on posted euro purchases outside trips. Excludes matched bills, financing costs, transfers,
        remittances and fronted expenses.
      </p>
    </>
  );
}
