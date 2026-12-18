// Formatting helpers. Money is de-DE (1.234,56 €), INR is en-IN (₹1,23,456.78).
// Green = money in / positive, Red = money out / negative.

const eurFmt = new Intl.NumberFormat('de-DE', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// Rupees use the Indian grouping system (last three digits, then pairs):
// 99,99,99,999.99 — i.e. thousand / lakh / crore, not the western 999,999,999.99.
const inrFmt = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Plain Indian-grouped number, no symbol (for amounts expressed in lakh). */
const inrNumFmt = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** e.g. 1234.56 -> "1.234,56 €". Negatives get a leading minus. */
export function eur(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–';
  return eurFmt.format(n === 0 ? 0 : n);
}

/**
 * Accounting style: negatives shown in parentheses, e.g. (1.234,56 €).
 * Reads well in balance/owed columns.
 */
export function eurAccounting(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–';
  if (n < 0) return `(${eurFmt.format(Math.abs(n))})`;
  return eurFmt.format(n === 0 ? 0 : n);
}

/** e.g. 12345678 -> "₹1,23,45,678.00" — Indian lakh/crore grouping. */
export function inr(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–';
  // Strip whatever spacing/symbol Intl emits and put ₹ tight in front.
  return '₹' + inrFmt.format(n === 0 ? 0 : n).replace(/[₹\s ]/g, '');
}

/** Account-billed currency for cross-currency trip views. Never converts amounts. */
export function moneyIn(n: number, currency: string): string {
  currency = currency.trim().toUpperCase();
  if (currency === 'EUR') return eur(n);
  if (currency === 'INR') return inr(n);
  // An unrecognised statement label should not prevent the ledger from rendering.
  if (!/^[A-Z]{3}$/.test(currency)) return [num(n), currency].filter(Boolean).join(' ');
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(n);
}

/** Indian-grouped plain number (no symbol), e.g. 16.24 -> "16.24". */
export function inrNum(n: number | null | undefined, digits?: number): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–';
  if (digits === undefined) return inrNumFmt.format(n);
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
}

export function num(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–';
  return new Intl.NumberFormat('de-DE', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
}

/** null => "–". Otherwise a percentage like "52,7 %". */
export function pct(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–';
  return (
    new Intl.NumberFormat('de-DE', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(n * 100) + ' %'
  );
}

/** Tailwind text-color class for a signed amount (Private Ledger tokens). */
export function moneyColor(n: number | null | undefined): string {
  if (n === null || n === undefined || n === 0) return 'text-ink-l2 dark:text-ink-2';
  return n > 0 ? 'text-pos-deep dark:text-pos' : 'text-neg-deep dark:text-neg';
}

/** "2026-06-22" -> "22.06.2026" (de-DE). Passthrough if unparseable. */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${m[3]}.${m[2]}.${m[1]}`;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Calendar date without a timezone conversion. */
export function displayDate(iso: string, year = true): string {
  const [y, month, day] = iso.split('-').map(Number);
  return day + ' ' + MONTH_SHORT[month - 1] + (year ? ' ' + y : '');
}

/** "2026-07-15" -> "Jul 15". */
export function formatShortDay(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${MONTH_SHORT[(m - 1) % 12]} ${d}`;
}

/** "2026-06" -> "Jun 2026". */
export function formatMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTH_SHORT[(m - 1) % 12]} ${y}`;
}

/** The year is in the table heading. Keep both years for cross-year journeys. */
export function tripDateRange(start: string | null, end: string | null): string {
  if (!start) return 'Dates unset';
  const [year, month, day] = start.split('-').map(Number);
  const first = `${day} ${MONTH_SHORT[month - 1]}`;
  if (!end) return `From ${first}`;
  if (end === start) return first;
  const [lastYear, lastMonth, lastDay] = end.split('-').map(Number);
  const last = `${lastDay} ${MONTH_SHORT[lastMonth - 1]}`;
  if (year !== lastYear) return `${first} ${year} – ${last} ${lastYear}`;
  return month === lastMonth ? `${day}–${last}` : `${first} – ${last}`;
}

export function todayISO(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function thisMonth(): string {
  return todayISO().slice(0, 7);
}

/** Tiny classnames helper (avoids a clsx dependency). */
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}
