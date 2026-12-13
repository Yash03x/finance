import type { ReactNode } from 'react';
import { eur, eurAccounting, moneyColor, cx } from '../lib/format';

export function Panel({
  children,
  className,
  title,
  actions,
}: {
  children: ReactNode;
  className?: string;
  title?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section className={cx('card relative z-[1] p-4', className)}>
      {(title || actions) && (
        <header className="mb-3 flex items-center justify-between gap-2">
          {title && <h2 className="microlabel">{title}</h2>}
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[19px] font-[650] leading-tight tracking-[-0.015em] text-ink-l1 dark:text-ink-1">{title}</h1>
        {subtitle && <p className="mt-1 text-[12.5px] text-ink-l2 dark:text-ink-2">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  sub,
  tone = 'neutral',
  hero = false,
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  tone?: 'neutral' | 'pos' | 'neg' | 'warn' | 'brass';
  hero?: boolean;
}) {
  const toneClass =
    tone === 'pos'
      ? 'text-pos-deep dark:text-pos'
      : tone === 'neg'
        ? 'text-neg-deep dark:text-neg'
        : tone === 'warn'
          ? 'text-warn-deep dark:text-warn'
          : tone === 'brass'
            ? 'text-brass-deep dark:text-brass'
            : 'text-ink-l1 dark:text-ink-1';
  return (
    <div className={cx(hero ? 'card-hero' : 'card', 'relative z-[1] p-4')}>
      <div className={cx('microlabel', hero && 'text-brass-deep dark:text-brass')}>{label}</div>
      <div
        className={cx(
          'mt-2 font-semibold tabular-nums',
          hero ? 'text-[32px] leading-none tracking-[-0.02em]' : 'text-[21px] leading-tight tracking-[-0.01em]',
          toneClass,
        )}
      >
        {value}
      </div>
      {sub && <div className="mt-1.5 text-[10.5px] leading-snug text-ink-l3 dark:text-ink-3">{sub}</div>}
    </div>
  );
}

/** Colored, right-aligned money value. */
export function Money({
  value,
  accounting = false,
  className,
}: {
  value: number | null | undefined;
  accounting?: boolean;
  className?: string;
}) {
  return (
    <span className={cx('tabular-nums', moneyColor(value), className)}>
      {accounting ? eurAccounting(value) : eur(value)}
    </span>
  );
}

export function Badge({ children, tone = 'slate' }: { children: ReactNode; tone?: BadgeTone }) {
  return <span className={cx('badge', BADGE_TONES[tone])}>{children}</span>;
}
type BadgeTone = 'slate' | 'indigo' | 'green' | 'red' | 'amber' | 'violet';
const BADGE_TONES: Record<BadgeTone, string> = {
  slate: 'bg-surface-l3 text-ink-l2 dark:bg-surface-3 dark:text-ink-2',
  indigo: 'bg-brass-dim text-brass-deep dark:text-brass',
  green: 'bg-pos-dim text-pos-deep dark:text-pos',
  red: 'bg-neg-dim text-neg-deep dark:text-neg',
  amber: 'bg-warn-dim text-warn-deep dark:text-warn',
  violet: 'bg-trf-dim text-trf-deep dark:text-trf',
};

export function Field({
  label,
  children,
  className,
  hint,
}: {
  label: string;
  children: ReactNode;
  className?: string;
  hint?: string;
}) {
  return (
    <label className={cx('block', className)}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[10.5px] text-ink-l3 dark:text-ink-3">{hint}</span>}
    </label>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-8 text-sm text-ink-l2 dark:text-ink-2">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-hairline-light2 border-t-brass dark:border-hairline-2" />
      {label ?? 'Loading…'}
    </div>
  );
}

export function ErrorNote({ error }: { error: string }) {
  return (
    <div className="rounded-ctl border border-neg/35 bg-neg-dim px-3 py-2 text-sm text-neg-deep dark:text-neg">
      {error}
    </div>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="rounded-card border border-dashed border-hairline-light2 py-10 text-center dark:border-hairline-2">
      <p className="text-sm font-medium text-ink-l2 dark:text-ink-2">{title}</p>
      {hint && <p className="mt-1 text-[10.5px] text-ink-l3 dark:text-ink-3">{hint}</p>}
    </div>
  );
}
