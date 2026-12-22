import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api, useApi } from '../../api/client';
import type { Evidence } from '../../../shared/explore';
import { shiftMonth } from '../../../shared/explore';
import { exploreLinks, ViewTabs, RefreshLedger } from '../../components/ForecastTabs';
import { PageHeader, Spinner, EmptyState, ErrorNote } from '../../components/ui';
import { displayDate, formatMonth } from '../../lib/format';
import { Ask } from './Questions';
import { Habits, Lifestyle } from './Patterns';
import { IndiaTrail, Travel } from './Journeys';

export default function Explore() {
  const { pathname } = useLocation();
  const path = pathname.replace(/\/$/, '') as keyof typeof exploreLinks;
  const { data, loading, error, refetch } = useApi(api.explore);
  const title = exploreLinks[path];
  const end = data?.through[path === '/explore/india' ? 'IN' : 'EU'];
  return (
    <div>
      <PageHeader
        className="view-head"
        title={title}
        subtitle={
          (data?.sample ? 'Sample data · ' : '') +
          (end ? 'Local records through ' + displayDate(end) : 'Local records')
        }
        actions={<RefreshLedger loading={loading} refresh={refetch} />}
      />
      <ViewTabs label="Explore views" links={exploreLinks} />
      {error ? (
        <ErrorNote error={error} />
      ) : !data ? (
        <Spinner label="Reading local records…" />
      ) : !data.rows.length ? (
        <EmptyState title="No posted transactions" hint="Add transactions to explore your ledger." />
      ) : (
        <div className="plan-stack">
          {path === '/explore/india' ? (
            <IndiaTrail evidence={data} />
          ) : path === '/explore/travel' ? (
            <Travel evidence={data} />
          ) : path === '/explore/lifestyle' || path === '/explore/habits' ? (
            <Periods evidence={data} compare={path === '/explore/lifestyle'} />
          ) : (
            <Ask evidence={data} />
          )}
        </div>
      )}
    </div>
  );
}

function Periods({ evidence, compare }: { evidence: Evidence; compare: boolean }) {
  const [window, change] = useState(6);
  const sizes = [1, 3, 6, 12].filter((n) => {
    const count = (compare ? 2 : 1) * n;
    const first = evidence.months.at(-count);
    return first && shiftMonth(first, count - 1) === evidence.months.at(-1);
  });
  const n = sizes.includes(window) ? window : sizes.at(-1);
  if (!n)
    return (
      <EmptyState
        title="More complete months needed"
        hint={compare ? 'Comparisons need at least two complete months.' : 'This report skips partial months.'}
      />
    );
  const period = evidence.months.slice(-n);
  const previous = evidence.months.slice(-2 * n, -n);
  return (
    <>
      <div className="plan-actions">
        <label className="flex flex-wrap gap-3 items-center">
          <select
            className="input !w-auto"
            aria-label="Months per period"
            value={n}
            onChange={(e) => change(Number(e.target.value))}
          >
            {sizes.map((k) => (
              <option key={k} value={k}>
                {k} complete {k === 1 ? 'month' : 'months'}
              </option>
            ))}
          </select>
          <span>
            {formatMonth(period[0])}
            {n > 1 && ' – ' + formatMonth(period.at(-1)!)}
          </span>
        </label>
        <Link to="/forecast/year" className="text-link">
          See the year ahead
        </Link>
      </div>
      {compare ? (
        <Lifestyle evidence={evidence} previous={previous} period={period} />
      ) : (
        <Habits evidence={evidence} period={period} />
      )}
    </>
  );
}
