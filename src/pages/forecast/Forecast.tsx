import { Link, useLocation } from 'react-router-dom';
import { api, useLedgerApi, useLedgerRevision } from '../../api/client';
import { ForecastTabs, forecastLinks, RefreshLedger } from '../../components/ForecastTabs';
import { EmptyState, ErrorNote, PageHeader, Spinner } from '../../components/ui';
import { displayDate } from '../../lib/format';
import type { Outlook } from '../../../shared/simulation';
import { useOutlook } from './useOutlook';
import { Calendar } from './Calendar';
import { Purchase } from './Purchase';
import { Debt } from './Debt';
import { TripBudget } from './TripBudget';
import { YearAhead } from './YearAhead';
import { Method, money } from './Controls';

const views = {
  '/forecast/year': YearAhead,
  '/forecast/calendar': Calendar,
  '/forecast/purchase': Purchase,
  '/forecast/debt': Debt,
  '/forecast/travel': TripBudget,
};

export default function Forecast() {
  const revision = useLedgerRevision();
  const { pathname } = useLocation();
  const path = pathname.replace(/\/$/, '') as keyof typeof views;
  const { data, error, loading, refetch } = useLedgerApi(revision, api.outlook);
  return (
    <div className="forecast-page">
      <PageHeader
        className="view-head"
        title={forecastLinks[path]}
        subtitle={
          data
            ? (data.sample ? 'Sample data · ' : '') +
              'Projection from ledger balances through ' +
              displayDate(data.asOf)
            : undefined
        }
        actions={<RefreshLedger loading={loading} refresh={refetch} />}
      />
      <ForecastTabs />
      {error ? (
        <ErrorNote error={error} />
      ) : data?.schedule.salary ? (
        <Content source={data} path={path} key={data.tracking.cardId + data.plan.first.month} />
      ) : loading ? (
        <Spinner label="Checking balances, commitments and previous months…" />
      ) : (
        <EmptyState
          title="A salary and repayment account are needed"
          hint="Check your payday settings, card limit and recent salary deposits."
        />
      )}
    </div>
  );
}

function Content({ source, path }: { source: Outlook; path: keyof typeof views }) {
  const model = useOutlook(source);
  const Active = views[path];
  return (
    <div className="plan-stack">
      {model.unsaved && (
        <p role="alert" className="risk-text">
          Browser storage is unavailable or the saved plan was unreadable. Check your inputs before leaving this
          page.
        </p>
      )}
      {Active !== YearAhead && (
        <div className="plan-actions plan-note">
          <span>
            {money(model.s.first)} left in this cycle’s plan · {money(model.s.living + model.s.shopping)} each
            month after reset
          </span>
          <Link to="/forecast/year" className="text-link">
            Edit year plan
          </Link>
        </div>
      )}
      <Active model={model} />
      <Method model={model} />
    </div>
  );
}
