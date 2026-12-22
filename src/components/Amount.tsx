import { useState } from 'react';
import { cx } from '../lib/format';

// Accept decimal commas as well as dots. Keep partial input local while typing.
export function Amount({
  label,
  value,
  max = 99999999,
  change,
  prominent = false,
  unit = '€',
}: {
  label: string;
  value: number;
  max?: number;
  prominent?: boolean;
  unit?: string;
  change: (n: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className={cx('relative max-w-full', prominent ? 'mt-2' : 'w-32')}>
      <input
        className={cx(
          'input tabular-nums',
          prominent
            ? 'pr-12 text-[28px] font-semibold leading-tight tracking-tight sm:text-[32px]'
            : '!py-1.5 !pl-2 !pr-6 text-right font-medium'
        )}
        name={label}
        autoComplete="off"
        aria-label={label}
        type="text"
        inputMode="decimal"
        disabled={max === 0}
        value={draft ?? (value / 100).toFixed(2).replace('.', ',')}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const raw = e.target.value;
          if (!/^\d{0,6}([.,]\d{0,2})?$/.test(raw)) return;
          const amount = Math.round(Number(raw.replace(',', '.')) * 100) || 0;
          setDraft(amount > max ? null : raw);
          change(Math.min(amount, max));
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        onBlur={() => setDraft(null)}
      />
      <span
        className={cx(
          'pointer-events-none absolute top-1/2 -translate-y-1/2',
          prominent ? 'right-4 text-xl' : 'right-2 text-xs',
          'text-[var(--muted)]'
        )}
      >
        {unit}
      </span>
    </div>
  );
}
