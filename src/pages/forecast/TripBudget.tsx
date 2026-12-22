import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { quantile } from '../../../shared/explore';
import { cents } from '../../../shared/payday';
import { completedTrips } from '../../../shared/travel';
import { budget, tripSlots } from '../../../shared/simulation';
import { api, useApi } from '../../api/client';
import { Amount } from '../../components/Amount';
import { Panel, ErrorNote } from '../../components/ui';
import { displayDate, formatMonth } from '../../lib/format';
import { DateEntry, Line, money, RiskLine } from './Controls';
import type { Model } from './useOutlook';

export function TripBudget({ model }: { model: Model }) {
  const trips = useApi(api.trips.report, [model.source]);
  const { s, input, source, run, end } = model;
  const samples = completedTrips(trips.data?.trips ?? [], source.asOf, trips.data?.fromMonth).filter(
    (t) => t.netEur != null && t.netEur > 0 && !t.pending.length
  );
  const typical = quantile(samples.map((t) => cents(t.netEur!)));
  const [custom, price] = useState<number | null>(null);
  const [selected, select] = useState('');
  const [date, choose] = useState(input.months[2].key + '-01');
  const amount = custom ?? typical ?? 0;
  const valid = date >= input.start && date <= end;
  const cap = useMemo(() => (valid ? budget(input, s, date) : null), [input, s, date, valid]);
  const slots = useMemo(() => (valid ? tripSlots(input, s, date, amount) : []), [input, s, date, amount, valid]);
  const [notice, setNotice] = useState('');
  return (
    <>
      <div className="forecast-split">
        <Panel title={'Trip budget through ' + formatMonth(end.slice(0, 7))}>
          {!cap ? (
            <p>Choose a date in the forecast to check this booking.</p>
          ) : (
            <>
              <div className="plan-lead" aria-live="polite">
                <p>
                  {!cap.baseFits ? (
                    'The current plan needs attention first.'
                  ) : (
                    <>
                      Up to <strong>{money(cap.travel)}</strong> for an extra booking on {displayDate(date)}.
                    </>
                  )}
                </p>
                <p className="plan-note">
                  Tests a new charge on {source.mainCard} after existing commitments. The test includes the
                  statement after the last month.
                </p>
              </div>
              <RiskLine risk={run.firstRisk} model={model} />
              {!cap.baseFits && !run.firstRisk && (
                <p className="risk-text">The following statement runs short or combined debt would grow.</p>
              )}
              <dl className="mt-4">
                <Line label="Extra trip spending on this date" strong>
                  {money(cap.travel)}
                </Line>
                <Line label="Typical completed trip">{money(typical)}</Line>
                <Line label="Test price per booking">{money(amount)}</Line>
                <Line label="Bookings that fit" strong>
                  {amount ? slots.length : '–'}
                </Line>
              </dl>
              {amount > 0 && (
                <p className="plan-note mt-3">
                  Tests one booking each month starting on the selected date. Each accepted booking stays in the
                  test. The model skips months that breach a limit or raise total debt by the end.
                </p>
              )}
              {slots.length > 0 && !notice && (
                <div className="mt-4">
                  <h3 className="font-semibold">Dates that fit together</h3>
                  <p className="reading mt-1">{slots.map((p) => displayDate(p.date)).join(' · ')}</p>
                  <button
                    type="button"
                    className="btn-outline mt-3"
                    onClick={() => {
                      model.change({ plans: [...(model.saved.plans ?? []), ...slots] });
                      setNotice(slots.length + ' added to your plan.');
                    }}
                  >
                    Add these bookings · {money(amount * slots.length)}
                  </button>
                </div>
              )}
              {notice && (
                <p role="status" className="plan-note mt-3">
                  {notice}
                </p>
              )}
            </>
          )}
          <Link className="text-link mt-4" to="/forecast/year">
            Review monthly spending and trips
          </Link>
        </Panel>
        <Panel title="Try a booking">
          <DateEntry
            label="First booking date"
            min={input.start}
            max={end}
            date={date}
            onChange={(d) => {
              setNotice('');
              choose(d);
            }}
          />
          <div className="my-4">
            <span className="label">Estimated cost</span>
            <Amount
              prominent
              value={amount}
              change={(n) => {
                setNotice('');
                select('');
                price(n);
              }}
              label="Estimated trip cost"
            />
          </div>
          {trips.error && <ErrorNote error={trips.error} />}
          {samples.length > 0 ? (
            <label>
              <span className="label">Use a previous trip’s cost</span>
              <select
                className="input"
                value={selected}
                onChange={(e) => {
                  const t = samples.find((x) => x.id === Number(e.target.value));
                  select(e.target.value);
                  setNotice('');
                  price(t ? cents(t.netEur!) : null);
                }}
              >
                <option value="">Choose a trip</option>
                {samples.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.displayName || t.name} · {money(cents(t.netEur!))}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="plan-note">Enter a booking cost to try the plan.</p>
          )}
          {typical != null && (
            <>
              <button
                className="text-link mt-3"
                onClick={() => {
                  setNotice('');
                  select('');
                  price(null);
                }}
              >
                Use median · {money(typical)}
              </button>
              <p className="plan-note mt-3">
                Median of {samples.length} completed trips with positive costs, after reimbursements. Excludes
                unresolved holds and missing rates.
              </p>
            </>
          )}
          <Link className="text-link mt-3" to="/explore/travel">
            Review travel history
          </Link>
        </Panel>
      </div>
    </>
  );
}
