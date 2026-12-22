import { useSearchParams, Link } from 'react-router-dom';
import { monthKey } from '../../../shared/calc';
import type { Flow } from '../../../shared/simulation';
import { IconChevron } from '../../components/icons';
import { Panel } from '../../components/ui';
import { cx, displayDate, formatMonth } from '../../lib/format';
import { calendar, Line, money, RiskLine } from './Controls';
import type { Model } from './useOutlook';

const heads = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const marks = {
  salary: 'Salary',
  debit: 'Card debit',
  funding: 'Top-up',
  commitment: 'Due',
  minimum: 'Minimum',
  interest: 'Interest',
  remit: 'India',
  plan: 'Plan',
  bill: 'Bill',
  renewal: 'Renewal',
  extra: 'Repay',
  fee: 'Fee',
  everyday: 'Daily',
};

function route(e: Flow, model: Model) {
  const { source } = model;
  const { mainCard: card, currentAccount: checking } = source;
  const other = source.schedule.other?.name;
  if (e.kind === 'debit') return checking + ' to ' + card;
  if (e.kind === 'funding') return card + ' to ' + checking;
  if (e.kind === 'extra' || e.kind === 'minimum') return checking + ' to ' + other;
  if (e.secondary) return other;
  const account = e.card ? card : checking;
  if (e.route && e.wallet)
    return (
      money(-e.wallet) +
      ' from ' +
      e.route +
      (e.card || e.cash ? ' plus ' + money(e.card || -e.cash) + ' from ' + account : '')
    );
  return e.route ? account + ' to ' + e.route : account;
}

function EventList({ events, model }: { events: Flow[]; model: Model }) {
  return (
    <ul className="calendar-events">
      {events.map((event, j) => {
        const neutral = ['debit', 'funding', 'extra', 'minimum'].includes(event.kind);
        return (
          <li key={j}>
            <div className="min-w-0">
              <span className="font-medium">{event.label}</span>
              <p className="plan-note">
                {route(event, model)}
                {event.due ? ' · overdue estimate from ' + displayDate(event.due) : ''}
              </p>
            </div>
            <span
              className={cx(
                'font-semibold whitespace-nowrap',
                neutral ? 'transfer-text' : event.cash > 0 ? 'positive-text' : ''
              )}
            >
              {neutral ? '' : event.cash > 0 ? '+' : '−'}
              {money(event.amount)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function Calendar({ model }: { model: Model }) {
  const { run, source } = model;
  const [params, set] = useSearchParams();
  const day =
    run.days.find((d) => d.date === params.get('day')) ??
    run.days.find((d) => d.date === run.firstRisk?.date) ??
    run.days.find((d) => d.events.length) ??
    run.days[0];
  const key = monthKey(day.date);
  const index = run.months.findIndex((m) => m.month === key);
  const month = run.months[index];
  const days = run.days.filter((d) => d.date.startsWith(key));
  const lead = (new Date(days[0].date).getUTCDay() + 6) % 7;
  const choose = (date: string) => set({ day: date }, { replace: true });
  const go = (i: number) => choose(run.days.find((d) => d.date.startsWith(run.months[i].month))!.date);
  const important = days.filter((d) => d.events.some((e) => e.kind !== 'everyday'));
  return (
    <>
      <div className="forecast-split calendar-layout">
        <Panel
          title={formatMonth(key)}
          actions={
            <div className="flex items-center gap-1">
              <button
                className="icon-btn"
                disabled={!index}
                aria-label="Previous month"
                onClick={() => go(index - 1)}
              >
                <IconChevron className="h-4 w-4 rotate-180" />
              </button>
              <select
                className="input !w-auto"
                aria-label="Forecast month"
                value={index}
                onChange={(e) => go(Number(e.target.value))}
              >
                {run.months.map((m, i) => (
                  <option value={i} key={m.month}>
                    {formatMonth(m.month)}
                  </option>
                ))}
              </select>
              <button
                className="icon-btn"
                disabled={index === run.months.length - 1}
                aria-label="Next month"
                onClick={() => go(index + 1)}
              >
                <IconChevron className="h-4 w-4" />
              </button>
            </div>
          }
        >
          <div className="calendar-grid" role="group" aria-label={'Projected dates in ' + formatMonth(key)}>
            {heads.map((d) => (
              <span className="weekday" key={d}>
                {d}
              </span>
            ))}
            {Array.from({ length: lead }, (_, i) => (
              <span key={i} aria-hidden="true" />
            ))}
            {days.map((d) => {
              const events = d.events.filter((e) => e.kind !== 'everyday');
              const main =
                events.find((e) => e.kind === 'salary' || e.kind === 'debit') ??
                events.find((e) => e.kind === 'commitment') ??
                events[0];
              return (
                <button
                  key={d.date}
                  type="button"
                  className={cx('calendar-day', d.risk && 'is-risk', d.date === month.low.date && 'is-low')}
                  aria-label={
                    displayDate(d.date) +
                    ', ' +
                    (d.risk ? 'shortfall, ' : '') +
                    d.events.map((e) => e.label).join(', ') +
                    ', checking ' +
                    money(d.cash)
                  }
                  aria-pressed={day.date === d.date}
                  onClick={() => choose(d.date)}
                >
                  <span className="day-head">
                    {Number(d.date.slice(-2))}
                    {d.risk && <b aria-hidden="true">!</b>}
                  </span>
                  <span className="event-markers">
                    {events.map((e, i) => (
                      <i key={i} className={'mark-' + (e.cash > 0 && e.kind === 'plan' ? 'salary' : e.kind)} />
                    ))}
                  </span>
                  {main && <span className="day-name">{marks[main.kind]}</span>}
                </button>
              );
            })}
          </div>
          <div className="calendar-key plan-note">
            <span>
              <i className="mark-salary" />
              Income
            </span>
            <span>
              <i className="mark-bill" />
              Payment
            </span>
            <span>
              <i className="mark-funding" />
              Transfer
            </span>
            <span className="risk-text">
              <b>!</b> Shortfall
            </span>
          </div>
          <div className="plan-actions mt-4">
            <button className="text-link" onClick={() => choose(month.low.date)}>
              Lowest room · {displayDate(month.low.date, false)} · {money(month.low.lowRoom)}
            </button>
            {run.firstRisk && (
              <button className="text-link" onClick={() => choose(run.firstRisk!.date)}>
                First shortfall
              </button>
            )}
          </div>
          <p className="plan-note mt-3">
            Dates are estimates. Everyday spending is spread across days and omitted from the dots.
          </p>
        </Panel>
        <Panel title={displayDate(day.date)}>
          <div aria-live="polite">
            {day.risks.map((r) => (
              <RiskLine key={r.account} risk={r} model={model} />
            ))}
            {day.events.length ? (
              <EventList events={day.events} model={model} />
            ) : (
              <p className="plan-note">No forecast activity on this date.</p>
            )}
            <h3 className="font-semibold mt-5 mb-1">After the day’s payments</h3>
            <dl>
              <Line label={source.currentAccount}>{money(day.cash)}</Line>
              <Line label="Lowest checking room">{money(day.lowRoom)}</Line>
              <Line label={source.mainCard + ' owed'}>{money(day.card)}</Line>
              <Line label="Lowest main card room">{money(day.lowCardRoom)}</Line>
              {source.schedule.other && (
                <Line label={source.schedule.other.name + ' owed'}>{money(day.secondary)}</Line>
              )}
              {!!day.wallet && <Line label="Wallet balances">{money(day.wallet)}</Line>}
              <Line label="After cards" strong>
                {money(day.net)}
              </Line>
            </dl>
            <p className="plan-note mt-3">
              Room includes the overdraft and checks the balance before each manual top-up.
            </p>
            <Link className="text-link mt-3" to="/forecast/year">
              Change the plan
            </Link>
          </div>
        </Panel>
      </div>
      <Panel title={'Scheduled payments · ' + formatMonth(key)}>
        {!important.length && <p>No dated bills in this month.</p>}
        <div className="calendar-agenda">
          {important.map((d) => (
            <div key={d.date}>
              <Link className="text-link" to={calendar(d.date)} onClick={() => window.scrollTo(0, 0)}>
                {displayDate(d.date, false)}
              </Link>
              <EventList events={d.events.filter((e) => e.kind !== 'everyday')} model={model} />
              <div className="text-right">
                <span className="plan-note">Checking</span>
                <p>{money(d.cash)}</p>
              </div>
            </div>
          ))}
        </div>
      </Panel>
    </>
  );
}
