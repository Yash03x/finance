import { IconRefresh } from './icons';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';

export const forecastLinks = {
  '/forecast': 'Payday plan',
  '/forecast/year': 'Year ahead',
  '/forecast/calendar': 'Calendar',
  '/forecast/purchase': 'Purchase check',
  '/forecast/debt': 'Debt payoff',
  '/forecast/travel': 'Trip budget',
  '/forecast/history': 'Monthly history',
};
export const exploreLinks = {
  '/explore': 'Ask the ledger',
  '/explore/lifestyle': 'Everyday costs',
  '/explore/habits': 'Spending habits',
  '/explore/travel': 'Travel wrapped',
  '/explore/india': 'India money trail',
};

export function ViewTabs({ links, label }: { links: Record<string, string>; label: string }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  return (
    <nav aria-label={label} className="view-tabs" data-size={Object.keys(links).length > 5 ? 'long' : 'short'}>
      <label className="flex items-center justify-between gap-3">
        <span className="text-[var(--muted)]">{label}</span>
        <select className="input !w-auto max-w-[64%]" value={pathname} onChange={(e) => navigate(e.target.value)}>
          {Object.entries(links).map(([to, title]) => (
            <option key={to} value={to}>
              {title}
            </option>
          ))}
        </select>
      </label>
      <div className="tab-strip">
        {Object.entries(links).map(([to, title]) => (
          <NavLink key={to} end className="tab-link" to={to}>
            {title}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

export function ForecastTabs() {
  return <ViewTabs label="Forecast views" links={forecastLinks} />;
}

export function RefreshLedger({ loading, refresh }: { loading: boolean; refresh: () => void }) {
  return (
    <button type="button" className="btn-ghost ledger-refresh" disabled={loading} onClick={refresh}
      title="Refresh from ledger" aria-busy={loading}>
      <IconRefresh className="h-4 w-4" />
      <span>{loading ? 'Refreshing…' : 'Refresh from ledger'}</span>
    </button>
  );
}
