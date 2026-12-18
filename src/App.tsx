import { useEffect, useRef } from 'react';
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
    { to: '/goals', label: 'Goals', icon: IconTarget },
  ] },
  { title: 'Insights', pages: [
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
  return <Link onClick={close} to="/" className="inline-flex items-center gap-3 font-display text-2xl font-bold tracking-tight lg:text-[28px]">
    <IconBook className="h-7 w-7 text-brass-deep dark:text-brass lg:h-8 lg:w-8" />Finance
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

function Navigation({ close }: { close?: () => void }) {
  const link = (n: typeof settings) => (
    <NavLink key={n.to} to={n.to} onClick={close} className={({ isActive }) => cx('nav-item', isActive && 'current')}>
      <n.icon className="h-[18px] w-[18px] shrink-0" />{n.label}
    </NavLink>
  );
  return <div className="flex h-full flex-col">
    <div className="flex h-[74px] shrink-0 items-center justify-between pl-6 pr-3">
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
    const wide = window.matchMedia('(min-width: 1024px)');
    const onResize = () => { if (wide.matches) drawer.current?.close(); };
    wide.addEventListener('change', onResize);
    return () => wide.removeEventListener('change', onResize);
  }, []);
  useEffect(() => {
    const page = pages.find(n => n.to === pathname || pathname.startsWith(n.to + '/'));
    const title = pathname === '/forecast/history' ? 'Monthly history' : page?.label ?? 'Page unavailable';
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
      <aside className="fixed inset-y-0 left-0 hidden w-[232px] border-r border-hairline-light dark:border-hairline lg:block">
        <Navigation />
      </aside>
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
      <div className="lg:pl-[232px]">
        <main id="main" ref={main} tabIndex={-1} className="mx-auto max-w-[1440px] px-4 pb-14 pt-5 sm:px-6 sm:pt-6 xl:px-9">
          <ErrorBoundary key={pathname}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/forecast">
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
              <Route path="*" element={<div><h1 className="page-title">Page unavailable</h1><Link className="text-link mt-5" to="/">Back to dashboard</Link></div>} />
            </Routes>
          </ErrorBoundary>
        </main>
      </div>
    </>
  );
}
