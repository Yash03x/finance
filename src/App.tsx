import { useState } from 'react';
import { NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useTheme } from './lib/theme';
import { cx } from './lib/format';
import {
  IconDashboard,
  IconChart,
  IconLedger,
  IconWallet,
  IconCard,
  IconGlobe,
  IconTarget,
  IconGear,
  IconPlane,
  IconRepeat,
  IconTrend,
  IconReport,
  IconRupee,
} from './components/icons';

import Dashboard from './pages/Dashboard';
import PaydayForecast from './pages/PaydayForecast';
import MonthlyHistory from './pages/MonthlyHistory';
import Transactions from './pages/Transactions';
import Accounts from './pages/Accounts';
import Cards from './pages/Cards';
import Remittances from './pages/Remittances';
import India from './pages/India';
import Trips from './pages/Trips';
import TripDetail from './pages/TripDetail';
import Recurring from './pages/Recurring';
import Trends from './pages/Trends';
import Reports from './pages/Reports';
import Goals from './pages/Goals';
import SettingsPage from './pages/Settings';

const NAV = [
  { to: '/', label: 'Dashboard', icon: IconDashboard, end: true },
  { to: '/forecast', label: 'Payday forecast', icon: IconChart },
  { to: '/transactions', label: 'Transactions', icon: IconLedger },
  { to: '/accounts', label: 'Accounts', icon: IconWallet },
  { to: '/cards', label: 'Cards & Cycles', icon: IconCard },
  { to: '/remittances', label: 'Remittances', icon: IconGlobe },
  { to: '/india', label: 'India', icon: IconRupee },
  { to: '/trips', label: 'Trips', icon: IconPlane },
  { to: '/recurring', label: 'Recurring', icon: IconRepeat },
  { to: '/trends', label: 'Trends', icon: IconTrend },
  { to: '/reports', label: 'Reports', icon: IconReport },
  { to: '/goals', label: 'Goals', icon: IconTarget },
  { to: '/settings', label: 'Settings / Data', icon: IconGear },
];

export default function App() {
  const { theme, toggle } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  const active = NAV.find((n) => (n.to === '/' ? location.pathname === '/' : location.pathname.startsWith(n.to)));
  const pageLabel = (active?.label ?? 'Dashboard').replace(' / Data', '');

  return (
    <div className="min-h-screen">
      {/* Sidebar */}
      <aside
        className={cx(
          'fixed inset-y-0 left-0 z-40 flex w-[212px] shrink-0 flex-col border-r border-hairline-light bg-surface-l1 dark:border-hairline dark:bg-surface-1',
          'transition-transform',
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
        )}
      >
        <div className="flex h-[50px] items-center gap-2.5 px-4">
          <span className="flex h-[30px] w-[30px] items-center justify-center rounded-ctl border border-brass-line bg-brass-dim font-mono text-[15px] font-semibold text-brass-deep dark:text-brass">
            €
          </span>
          <div className="leading-tight">
            <div className="text-[14px] font-[650] tracking-tight text-ink-l1 dark:text-ink-1">Finance</div>
            <div className="font-mono text-[8.5px] uppercase tracking-[0.22em] text-brass-deep dark:text-brass">Local · Private</div>
          </div>
        </div>
        <nav className="mt-1 flex-1 space-y-0.5 overflow-y-auto px-2.5 pb-4">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                cx(
                  'group relative flex items-center gap-2.5 rounded-ctl px-2.5 py-[6.5px] text-[12.5px] transition-colors',
                  isActive
                    ? 'bg-brass-dim font-semibold text-brass-deep shadow-[inset_2px_0_0_0_#c9a96d] dark:text-brass'
                    : 'font-medium text-ink-l2 hover:bg-surface-l3 hover:text-ink-l1 dark:text-ink-2 dark:hover:bg-surface-2 dark:hover:text-ink-1',
                )
              }
            >
              <n.icon className="h-[15px] w-[15px] shrink-0" />
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="p-2.5">
          <div className="rounded-ctl border border-hairline-light bg-surface-l3/60 p-2.5 dark:border-hairline dark:bg-surface-2/60">
            <div className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-ink-l1 dark:text-ink-1">
              <span className="relative inline-flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-pos opacity-60" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-pos" />
              </span>
              127.0.0.1 only
            </div>
            <div className="mt-1 font-mono text-[9px] leading-relaxed text-ink-l3 dark:text-ink-3">
              finances.db · sqlite<br />0 network calls
            </div>
          </div>
        </div>
      </aside>

      {/* Backdrop for mobile */}
      {mobileOpen && (
        <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setMobileOpen(false)} />
      )}

      {/* Main column */}
      <div className="lg:pl-[212px]">
        <header className="sticky top-0 z-20 flex h-[50px] items-center justify-between border-b border-hairline-light bg-bg-light/[0.88] px-4 backdrop-blur-xl dark:border-hairline dark:bg-bg/[0.88] sm:px-5">
          <div className="flex items-center gap-3">
            <button className="btn-ghost px-2 lg:hidden" onClick={() => setMobileOpen((v) => !v)} aria-label="Menu">
              ☰
            </button>
            <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-l3 dark:text-ink-3">
              Finance <span className="mx-1 text-ink-l3/60 dark:text-ink-3/60">/</span>
              <span className="text-brass-deep dark:text-brass">{pageLabel}</span>
            </div>
          </div>
          <button
            className="rounded-ctl border border-hairline-light2 bg-surface-l2 px-2.5 py-1 font-mono text-[9.5px] uppercase tracking-[0.14em] text-ink-l2 transition hover:border-brass-line hover:text-brass-deep dark:border-hairline-2 dark:bg-surface-2 dark:text-ink-2 dark:hover:text-brass-bright"
            onClick={toggle}
            aria-label="Toggle theme"
          >
            Theme · {theme}
          </button>
        </header>

        <main className="mx-auto max-w-[1180px] animate-fade-up p-5">
          <ErrorBoundary key={location.pathname}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/forecast" element={<ForecastLayout />}>
                <Route index element={<PaydayForecast />} />
                <Route path="history" element={<MonthlyHistory />} />
              </Route>
              <Route path="/transactions" element={<Transactions />} />
              <Route path="/accounts" element={<Accounts />} />
              <Route path="/cards" element={<Cards />} />
              <Route path="/remittances" element={<Remittances />} />
              <Route path="/india" element={<India />} />
              <Route path="/trips" element={<Trips />} />
              <Route path="/trips/:id" element={<TripDetail />} />
              <Route path="/recurring" element={<Recurring />} />
              <Route path="/trends" element={<Trends />} />
              <Route path="/reports" element={<Reports />} />
              <Route path="/goals" element={<Goals />} />
              <Route path="/settings" element={<SettingsPage />} />
            </Routes>
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}

function ForecastLayout() {
  const tab = ({ isActive }: { isActive: boolean }) => cx(
    'border-b-2 px-3 py-2 text-[13px] font-medium',
    isActive ? 'border-brass text-brass-deep dark:text-brass' :
      'border-transparent text-ink-l2 hover:border-brass-line dark:text-ink-2',
  );
  return <>
    <nav aria-label="Forecast views" className="mb-5 flex gap-1 border-b border-hairline-light dark:border-hairline">
      <NavLink end className={tab} to="/forecast">Payday plan</NavLink>
      <NavLink className={tab} to="/forecast/history">Monthly history</NavLink>
    </nav>
    <Outlet />
  </>;
}
