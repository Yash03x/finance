import { useState } from 'react';
import { Link } from 'react-router-dom';
import { type Evidence, indiaTrail } from '../../../shared/explore';
import { completedTrips, travelSummary } from '../../../shared/travel';
import { api, useApi } from '../../api/client';
import { EmptyState, ErrorNote, Panel, Spinner } from '../../components/ui';
import { displayDate, eur, formatMonth, inr, tripDateRange } from '../../lib/format';
import { Line, money } from '../forecast/Controls';
import { Drill } from './Questions';

export function Travel({ evidence }: { evidence: Evidence }) {
  const { data, error, loading } = useApi(api.trips.report);
  const [year, change] = useState('');
  if (error) return <ErrorNote error={error} />;
  if (!data || loading) return <Spinner label="Checking trip costs…" />;
  const trips = completedTrips(data.trips, evidence.through.EU, data.fromMonth);
  if (!trips.length)
    return (
      <EmptyState
        title="No completed trips"
        hint="Add trip dates and assign a posted purchase or hold to see the travel report."
      />
    );
  const years = [...new Set(trips.map((t) => t.start_date!.slice(0, 4)))].sort().reverse();
  const choice = year || years[0];
  const a = travelSummary(trips, choice === 'all' ? undefined : choice);
  const prior = travelSummary(trips, String(Number(choice) - 1));
  const price = (n: number | null) => (n == null ? 'Rate needed' : eur(n));
  const changePerDay = prior.daily != null && a.daily != null ? a.daily - prior.daily : null;
  return (
    <>
      <div className="plan-actions">
        <select
          className="input !w-auto"
          aria-label="Departure year"
          value={choice}
          onChange={(e) => change(e.target.value)}
        >
          {years.map((y) => (
            <option value={y} key={y}>
              {y}
            </option>
          ))}
          <option value="all">
            {data.fromMonth ? 'Since ' + formatMonth(data.fromMonth) : 'All departures'}
          </option>
        </select>
        <Link to="/forecast/travel" className="text-link">
          Test a future trip
        </Link>
      </div>
      <div className="forecast-split">
        <Panel title={a.trips.length + ' completed ' + (a.trips.length === 1 ? 'trip' : 'trips')}>
          <div className="plan-lead">
            <p>
              <strong>{a.days}</strong> distinct travel days across <strong>{a.countries.length}</strong>{' '}
              countries.
            </p>
            <p className="plan-note">{a.countries.join(' · ')}</p>
          </div>
          <dl>
            <Line label="Days outside Germany">{a.foreignDays}</Line>
            <Line label="Posted cost after reimbursements">{price(a.posted)}</Line>
            {a.held !== 0 && <Line label="Pending charges">{price(a.held)}</Line>}
            <Line label="Cost including holds" strong>
              {price(a.net)}
            </Line>
            <Line label="Per distinct day">{price(a.daily)}</Line>
          </dl>
          <p className="plan-note mt-3">
            Trips are grouped by departure year. Each date counts once within a selection, even on overlapping
            trips. Foreign days exclude domestic trips and mixed routes through Germany.
          </p>
        </Panel>
        <div className="reading">
          <h2 className="section-title mb-3">Trip highlights</h2>
          <dl>
            {a.cheapest && (
              <Line label="Lowest cost">
                <Link to={'/trips/' + a.cheapest.id} className="text-link">
                  {a.cheapest.displayName || a.cheapest.name} · {price(a.cheapest.netEur)}
                </Link>
              </Line>
            )}
            {a.weekend && (
              <Line label="Most expensive weekend">
                <Link to={'/trips/' + a.weekend.id} className="text-link">
                  {a.weekend.displayName || a.weekend.name} · {price(a.weekend.netEur)}
                </Link>
              </Line>
            )}
          </dl>
          <p className="plan-note mt-2">
            Weekend trips run up to four days and include Saturday or Sunday. Rankings use trips with known costs.
          </p>
          {changePerDay != null && (
            <p className="mt-4">
              Compared with {Number(choice) - 1} departures, each travel day cost{' '}
              <strong>
                {eur(Math.abs(changePerDay))} {changePerDay > 0 ? 'more' : 'less'}
              </strong>{' '}
              on average.
            </p>
          )}
          {data.fromMonth && (
            <p className="plan-note mt-3">
              Coverage begins {formatMonth(data.fromMonth)}. The latest year includes completed trips through{' '}
              {displayDate(evidence.through.EU)}.
            </p>
          )}
        </div>
      </div>
      <Panel title="Cost by departure year">
        <div className="plan-scroll" tabIndex={0} role="region" aria-label="Annual travel costs">
          <table className="plan-table">
            <thead>
              <tr>
                <th>Departure year</th>
                <th>Trips</th>
                <th>Countries</th>
                <th>Days</th>
                <th>Cost per day</th>
                <th>Net cost</th>
              </tr>
            </thead>
            <tbody>
              {years.map((y) => {
                const summary = travelSummary(trips, y);
                return (
                  <tr key={y}>
                    <th>
                      <button className="text-link" onClick={() => change(y)}>
                        {y}
                      </button>
                    </th>
                    <td>{summary.trips.length}</td>
                    <td>{summary.countries.length}</td>
                    <td>{summary.days}</td>
                    <td>{price(summary.daily)}</td>
                    <td>{price(summary.net)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel
        title="Trip costs"
        actions={
          <Link className="text-link" to="/trips">
            View all trips
          </Link>
        }
      >
        {!!a.missing && (
          <p className="risk-text mb-3">Missing conversion rates for {a.missing} trips. Totals are withheld.</p>
        )}
        <div className="plan-scroll" tabIndex={0} role="region" aria-label="Your cost by trip">
          <table className="plan-table">
            <thead>
              <tr>
                <th>Trip</th>
                <th>Dates</th>
                <th>Days</th>
                <th>Per day</th>
                <th>Your cost</th>
              </tr>
            </thead>
            <tbody>
              {a.trips.map((t) => (
                <tr key={t.id}>
                  <th>
                    <Link className="text-link" to={'/trips/' + t.id}>
                      {t.displayName || t.name}
                    </Link>
                    {!!t.pending.length && <p className="plan-note">Includes holds</p>}
                  </th>
                  <td>
                    {tripDateRange(t.start_date, t.end_date)}
                    {choice === 'all' ? ' · ' + t.start_date!.slice(0, 4) : ''}
                  </td>
                  <td>{t.days}</td>
                  <td>{price(t.perDayEur)}</td>
                  <td>{price(t.netEur)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="plan-note mt-3">
          Includes assigned holds and recorded refunds. INR uses the trip report’s historical rates. Expected
          reimbursements are excluded.
        </p>
      </Panel>
    </>
  );
}

const rupee = (n: number) => inr(n / 100);
export function IndiaTrail({ evidence }: { evidence: Evidence }) {
  const { rows, sends } = evidence;
  const [year, choose] = useState('all');
  const months = [...new Set([...sends, ...rows.filter((t) => t.book === 'IN')].map((t) => t.date.slice(0, 7)))];
  const years = [...new Set(months.map((m) => m.slice(0, 4)))].sort().reverse();
  const x = indiaTrail(
    rows,
    sends,
    months.filter((m) => year === 'all' || m.startsWith(year))
  );
  const hits = x.matches.filter((m) => m.receipt);
  if (!months.length) return <EmptyState title="No remittances or rupee entries yet" />;
  return (
    <>
      <div className="plan-actions">
        <select
          className="input !w-auto"
          aria-label="Remittance year"
          value={year}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="all">All years</option>
          {years.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
        <Link className="text-link" to="/remittances">
          Open remittances
        </Link>
      </div>
      <div className="forecast-split">
        <Panel title="From euros to rupees">
          <div className="plan-lead">
            <p>
              <strong>{money(x.cost)}</strong> sent and <strong>{rupee(x.received)}</strong> recorded on
              remittances.
            </p>
            <p className="plan-note">
              Total euro cost includes fees. Sending dates determine the reporting period.
            </p>
          </div>
          <dl>
            <Line label="Known fees">{money(x.fees)}</Line>
            {!!x.pendingFees && <Line label="Fees not itemized">{x.pendingFees} transfers</Line>}
            <Line label="Matched Indian deposits" strong>
              {hits.length} of {x.matches.length}
            </Line>
            <Line label="Matched amount">{rupee(hits.reduce((n, r) => n + r.receipt!.amount, 0))}</Line>
          </dl>
          <p className="plan-note mt-3">
            A match needs one inbound entry for the exact rupee amount within three days and only one possible
            send.
          </p>
        </Panel>
        <Panel
          title="Flows in India"
          actions={
            <Link to="/india" className="text-link">
              Indian ledger
            </Link>
          }
        >
          <Drill title="Family support" rows={x.groups.family} total={rupee(x.family)} />
          <Drill title="Net investments" rows={x.groups.investments} total={rupee(x.investments)} />
          <Drill title="Payments to people" rows={x.groups.friends} total={rupee(x.friends)} />
          <Drill title="Personal expenses" rows={x.groups.personal} total={rupee(x.personal)} />
          <Drill title="Interest and bank fees" rows={x.groups.costs} total={rupee(x.costs)} />
          <p className="plan-note mt-3">
            All INR activity in the period. Deposits mix with other funds, so individual expenses cannot be traced
            to a particular transfer.
          </p>
        </Panel>
      </div>
      <Panel title="Deposit matches">
        {x.matches.length ? (
          <div className="plan-scroll" tabIndex={0} role="region" aria-label="Deposits and matching sends">
            <table className="plan-table">
              <thead>
                <tr>
                  <th>Sent</th>
                  <th>Total cost</th>
                  <th>Fee</th>
                  <th>Expected credit</th>
                  <th>Account</th>
                  <th>Received</th>
                </tr>
              </thead>
              <tbody>
                {x.matches.map(({ send: t, receipt: r }) => (
                  <tr key={t.id}>
                    <th>{displayDate(t.date)}</th>
                    <td>{money(t.cost)}</td>
                    <td>{t.fee == null ? 'Unknown' : money(t.fee)}</td>
                    <td>{rupee(t.received)}</td>
                    <td>{r?.account ?? 'Unmatched'}</td>
                    <td>{r ? displayDate(r.date) : 'Needs review'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="plan-note">No remittances during this period.</p>
        )}
      </Panel>
    </>
  );
}
