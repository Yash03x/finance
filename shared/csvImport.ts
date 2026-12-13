export type AmountMode = 'single' | 'split';

export interface ColumnMapping {
  dateCol: string;
  descCol: string;
  amountMode: AmountMode;
  amountCol: string;
  debitCol: string;
  creditCol: string;
  currencyCol: string;
  decimalComma: boolean;
}

export const EMPTY_MAPPING: ColumnMapping = {
  dateCol: '',
  descCol: '',
  amountMode: 'single',
  amountCol: '',
  debitCol: '',
  creditCol: '',
  currencyCol: '',
  decimalComma: false,
};

/** Parse a money string into a number given the decimal-comma preference. */
function parseAmount(raw: unknown, decimalComma: boolean): number {
  if (raw == null) return NaN;
  let s = String(raw).trim();
  if (!s) return NaN;
  // Strip currency symbols, letters and spaces; keep digits, separators, sign.
  s = s.replace(/[^\d.,\-+]/g, '');
  if (!s || s === '-' || s === '+') return NaN;
  if (decimalComma) {
    // de-DE: 1.234,56 -> remove "." thousands, then "," -> "."
    s = s.replace(/\./g, '').replace(',', '.');
  } else {
    // en: 1,234.56 -> remove "," thousands
    s = s.replace(/,/g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

/** Normalize a date cell to ISO yyyy-mm-dd. Supports ISO and dd.mm.yyyy / dd/mm/yyyy. */
function normalizeDate(raw: unknown): string {
  if (raw == null) return '';
  const s = String(raw).trim();
  if (!s) return '';
  // Already ISO-ish.
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  // dd.mm.yyyy or dd/mm/yyyy or dd-mm-yyyy
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/.exec(s);
  if (m) {
    let [, d, mo, y] = m;
    if (y.length === 2) y = (Number(y) > 70 ? '19' : '20') + y;
    return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  // Fallback: let Date try.
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
  }
  return '';
}

export function computeRow(
  r: Record<string, unknown>,
  map: ColumnMapping,
): { date: string; description: string; amount: number } {
  const iso = normalizeDate(r[map.dateCol]);
  const timestamp = Date.parse(iso);
  const date = Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === iso ? iso : '';
  const description = map.descCol ? String(r[map.descCol] ?? '') : '';
  let amount = NaN;
  if (map.amountMode === 'split') {
    const debit = map.debitCol ? parseAmount(r[map.debitCol], map.decimalComma) : NaN;
    const credit = map.creditCol ? parseAmount(r[map.creditCol], map.decimalComma) : NaN;
    const d = Number.isFinite(debit) ? Math.abs(debit) : 0;
    const c = Number.isFinite(credit) ? Math.abs(credit) : 0;
    // An empty opposite column is typical. Two blanks or a malformed
    // populated cell must not turn into a plausible zero-value entry.
    const malformed = (key: string, value: number) => key && String(r[key] ?? '').trim() && !Number.isFinite(value);
    if ((Number.isFinite(credit) || Number.isFinite(debit))
        && !malformed(map.debitCol, debit) && !malformed(map.creditCol, credit)) amount = c - d;
  } else {
    // Single amount column: use its sign as-is (many exports already sign outflows negative).
    amount = map.amountCol ? parseAmount(r[map.amountCol], map.decimalComma) : NaN;
  }
  return { date, description, amount };
}
