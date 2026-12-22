import { lazy, Suspense, useEffect, useRef } from 'react';
import { exploreLinks, forecastLinks } from './components/ForecastTabs';
import { Spinner } from './components/ui';
import './planning.css';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useTheme } from './lib/theme';
import { cx } from './lib/format';
import {
  IconBook, IconClose, IconLock, IconMenu, IconMoon, IconSun, IconCalendar,
  IconDashboard,
  IconLedger,
  IconWallet,
  IconCard,
  IconGlobe,
  IconGear,
  IconPlane,
  IconRepeat,
  IconTrend,
  IconReport,
  IconSearch,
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

const Forecast = lazy(() => import('./pages/forecast/Forecast'));
const Explore = lazy(() => import('./pages/explore/Explore'));
const titles: Record<string,string> = { ...exploreLinks, ...forecastLinks, '/forecast':'Payday forecast' };

const groups = [
  { title: 'Workspace', pages: [
    { to: '/', label: 'Dashboard', icon: IconDashboard },
    { to: '/transactions', label: 'Transactions', icon: IconLedger },
    { to: '/accounts', label: 'Accounts', icon: IconWallet },
    { to: '/cards', label: 'Cards & cycles', icon: IconCard },
  ] },
  { title: 'Planning', pages: [
    { to: '/forecast', label: 'Payday forecast', icon: IconCalendar },
    { to: '/recurring', label: 'Recurring', icon: IconRepeat },
  ] },
  { title: 'Insights', pages: [
    { to: '/explore', label: 'Explore', icon: IconSearch },
    { to: '/trends', label: 'Trends', icon: IconTrend },
    { to: '/reports', label: 'Reports', icon: IconReport },
    { to: '/trips', label: 'Trips', icon: IconPlane },
    { to: '/remittances', label: 'Remittances', icon: IconGlobe },
    { to: '/india', label: 'India', icon: IconRupee },
  ] },
];
const settings = { to: '/settings', label: 'Settings', icon: IconGear };
const pages = [...groups.flatMap(g => g.pages), settings];

function Brand({ close }: { close?: () => void }) {
  return <Link onClick={close} to="/" className="inline-flex min-h-11 items-center gap-3 font-display text-2xl font-bold tracking-tight lg:text-[28px]">
    <IconBook className="h-7 w-7 text-brand lg:h-8 lg:w-8" />Finance
  </Link>;
}

function ThemeButton() {
  const { theme, toggle } = useTheme();
  const Icon = theme === 'dark' ? IconSun : IconMoon;
  return <button className="icon-btn" onClick={toggle} aria-label="Toggle theme"
    title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
    <Icon />
  </button>;
}

// Keep full accessible names in the compact rail. The drawer includes every destination.
const shortcuts: Record<string, string> = {
  '/': 'Home', '/transactions': 'Ledger', '/accounts': 'Accounts', '/cards': 'Cards',
  '/forecast': 'Forecast', '/explore': 'Explore', '/trips': 'Trips', '/settings': 'Settings',
};

function Rail({ open }: { open: () => void }) {
  const { pathname } = useLocation();
  const inMenu = !shortcuts['/' + pathname.split('/')[1]];
  return <nav className="nav-rail" aria-label="Main">
    <button className={cx('rail-item', inMenu && 'current')} onClick={open} aria-haspopup="dialog"
      aria-label="Open navigation menu">
      <IconMenu />Menu
    </button>
    {pages.filter(page => shortcuts[page.to]).map(({ to, label, icon: Icon }) => (
      <NavLink key={to} to={to} title={label} aria-label={label === shortcuts[to] ? label : shortcuts[to] + ' · ' + label}
        className={({ isActive }) => cx('rail-item', isActive && 'current')}>
        <Icon />{shortcuts[to]}
      </NavLink>
    ))}
    <ThemeButton />
  </nav>;
}

function Navigation({ close }: { close?: () => void }) {
  const link = (n: typeof settings) => (
    <NavLink key={n.to} to={n.to} onClick={close} className={({ isActive }) => cx('nav-item', isActive && 'current')}>
      <n.icon className="h-[18px] w-[18px] shrink-0" />{n.label}
    </NavLink>
  );
  return <div className="flex h-full flex-col">
    <div className="nav-brand">
      <Brand close={close} />
      {close && <button onClick={close} className="icon-btn" aria-label="Close navigation"><IconClose /></button>}
    </div>
    <nav aria-label="Main" className="nav-groups min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3">
      {groups.map(group => <div key={group.title}>
        <div className="microlabel mb-2 px-3">{group.title}</div>
        {group.pages.map(link)}
      </div>)}
    </nav>
    <div className="px-3 pb-2 pt-1">
      {link(settings)}
      <div className="mt-2 flex items-center justify-between border-t border-hairline-light pl-3 pt-2 text-[13px] text-ink-l2 dark:border-hairline dark:text-ink-2">
        <span className="flex items-center gap-3"><IconLock className="h-4 w-4" />Local only</span>
        <ThemeButton />
      </div>
    </div>
  </div>;
}

export default function App() {
  const { pathname } = useLocation();
  const drawer = useRef<HTMLDialogElement>(null);
  const main = useRef<HTMLElement>(null);
  const previous = useRef(pathname);
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 75rem)');
    const onResize = () => { if (wide.matches) drawer.current?.close(); };
    wide.addEventListener('change', onResize);
    return () => wide.removeEventListener('change', onResize);
  }, []);
  useEffect(() => {
    const page = pages.find(n => n.to === pathname || pathname.startsWith(n.to + '/'));
    const title = titles[pathname] ?? (pathname === '/goals' ? 'Goals' : page?.label ?? 'Page unavailable');
    document.title = title + ' · Finance';
    drawer.current?.close();
    if (previous.current !== pathname) {
      previous.current = pathname;
      window.scrollTo(0, 0);
      main.current?.focus({ preventScroll: true });
    }
  }, [pathname]);
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <aside className="nav-sidebar" aria-label="Workspace navigation">
        <Navigation />
      </aside>
      <Rail open={() => drawer.current?.showModal()} />
      <header className="mobile-header">
        <button className="icon-btn" onClick={() => drawer.current?.showModal()} aria-haspopup="dialog" aria-label="Open navigation">
          <IconMenu />
        </button>
        <Brand /><ThemeButton />
      </header>
      <dialog ref={drawer} className="nav-drawer" aria-label="Navigation"
        onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
        <Navigation close={() => drawer.current?.close()} />
      </dialog>
      <div className="workspace">
        <main id="main" ref={main} tabIndex={-1} className="page">
          <ErrorBoundary key={pathname}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/forecast">
                <Route index element={<PaydayForecast />} />
                <Route path="history" element={<MonthlyHistory />} />
                {Object.keys(forecastLinks).filter(path => !['/forecast','/forecast/history'].includes(path))
                  .map(path => <Route key={path} path={path.replace('/forecast/','')} element={
                    <Suspense fallback={<Spinner label="Opening forecast…" />}><Forecast /></Suspense>
                  } />)}
              </Route>
              {Object.keys(exploreLinks).map(path => <Route key={path} path={path} element={
                <Suspense fallback={<Spinner label="Opening ledger…" />}><Explore /></Suspense>
              } />)}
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
              <Route path="*" element={<div><h1 className="page-title">Page unavailable</h1><Link className="text-link mt-5" to="/">Back to dashboard</Link></div>} />
            </Routes>
          </ErrorBoundary>
        </main>
      </div>
    </>
  );
}
