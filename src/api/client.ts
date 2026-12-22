// Typed client for the local API. All requests go to /api (same-origin: Vite
// proxies to the Express server in dev; Express serves both in production).

import { useCallback, useEffect, useRef, useState } from 'react';
import type { History } from '../../shared/monthlyHistory';
import type { TripReport } from '../../shared/tripCosts';
import type {
  Account,
  AccountType,
  AccountWithBalance,
  Transaction,
  Category,
  StatementDerived,
  RemittanceDerived,
  GoalDerived,
  MonthlyPoint,
  MonthlySummary,
  CategorySpend,
  TripRecord,
  TripBudget,
  Holding,
  BalanceCheckDerived,
  CardAuthorization,
} from '../../shared/types';

export type {
  Account,
  AccountType,
  AccountWithBalance,
  Transaction,
  Category,
  StatementDerived,
  RemittanceDerived,
  GoalDerived,
  MonthlyPoint,
  MonthlySummary,
  CategorySpend,
  TripRecord,
  TripBudget,
  Holding,
  BalanceCheckDerived,
};

export interface NetWorth {
  net_liquid: number;
  money_out: number;
  assets: number;
  liabilities: number;
  total_net_worth: number;
  holdings: Holding[];
}
export interface YearSummary {
  year: string;
  income: number;
  spending: number;
  net: number;
  by_category: CategorySpend[];
  eur_sent_india: number;
  inr_received: number;
  blended_rate: number | null;
  interest_fees: number;
}
export interface Cashflow {
  flow: { month: string; inflow: number; outflow: number; india: number; net: number }[];
  sankey: { nodes: { name: string }[]; links: { source: number; target: number; value: number }[] };
  totals: { income: number; spending: number; india: number; netFlow: number };
  completeThrough: string | null;
}
export interface FinancingCosts {
  months: string[]; // capped at the last complete month
  series: { interest: number[]; cardFees: number[]; remitFees: number[] };
  totals: { interest: number; cardFees: number; remitFees: number; all: number };
}
export interface CombinedMonth {
  month: string;
  germany: number;       // € spent in Germany
  indiaOwn: number;      // personal spending in India, converted to EUR
  indiaFamily: number;   // € equivalent of money passed to family
  consumption: number;   // germany + indiaOwn
  total: number;         // + indiaFamily
  eurInr: number | null; // rate used for the month
}
export interface CombinedSpending {
  months: CombinedMonth[];
  totals: { germany: number; indiaOwn: number; indiaFamily: number; consumption: number; total: number };
  averages: { germany: number; indiaOwn: number; indiaFamily: number; consumption: number; total: number };
  completeThrough: string | null;
}
export type InsightTone = 'good' | 'bad' | 'neutral';
/** Section the UI groups by: momentum, habits, fixed commitments, composition. */
export type InsightGroup = 'trend' | 'rhythm' | 'commitment' | 'shape';
export interface Insight {
  key: string;
  title: string;
  value: number;
  unit: 'money' | 'count' | 'percent' | 'days';
  detail: string;
  sub?: string;
  /** Whether this is a good thing, a bad thing, or just a fact. */
  tone?: InsightTone;
  /** Which section this belongs to. */
  group?: InsightGroup;
}
export interface InsightsResponse {
  book: string;
  insights: Insight[];
  span: { from: string; to: string } | null;
}
export interface FriendLedgerRow {
  counterparty: string;
  fronted: number; // negative = you fronted
  repaid: number; // positive = they repaid
  net: number; // fronted + repaid; negative = they still owe you
  lastDate: string;
  txnCount: number;
}

import type { RecurringGroup, Trip, Cadence, PriceStep } from '../../shared/analysis';
export type { RecurringGroup, Trip, Cadence, PriceStep };

export interface RecurringResponse {
  groups: RecurringGroup[];
  candidates: RecurringGroup[]; // subscription-like near-misses to confirm/dismiss
  summary: { monthlyTotal: number; annualTotal: number; count: number };
  hidden: { key: string; label: string; monthlyCost: number }[];
}
export interface TripsResponse {
  trips: Trip[];
}

const BASE = '/api';
const ledgerEvent = 'finance.ledger.changed';

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(BASE + path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const j = await res.json();
      if (j?.error) msg = j.error;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  if (method !== 'GET' && path !== '/import-mappings' &&
      !(path === '/import' && (body as {dry_run?: boolean})?.dry_run)) {
    // Signal only that something changed. Never put ledger data in the event.
    window.dispatchEvent(new Event(ledgerEvent));
    try { localStorage.setItem(ledgerEvent, String(Date.now())); } catch { /* Version checks still work. */ }
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

// ---- response shapes only defined by the server ----

export interface Summary {
  net_liquid_position: number;
  owed_on_cards: number;
  all_time_interest_and_fees: number;
  liquid_accounts: { id: number; name: string; type: string }[];
  safety_net: number;
  available_cash: number;
  available_credit: number;
  credit_cards: { id: number; name: string; limit: number; owed: number; pending: number; total_with_pending: number; available: number }[];
  borrowing_accounts: { id: number; name: string; owed: number }[];
}

export interface Dashboard {
  month: string;
  net_liquid_position: number;
  owed_on_cards: number;
  all_time_interest_and_fees: number;
  this_month: MonthlySummary;
  prev_month: MonthlySummary & { month: string };
  prev_year: MonthlySummary & { month: string };
  series: (MonthlyPoint & { partial: boolean })[];
  spending_by_category: CategorySpend[];
  top_expenses: Transaction[];
  top_merchants: { merchant: string; amount: number; count: number }[];
  recent: Transaction[];
  available_months: string[];
}

export interface OverviewRange {
  from: string;
  to: string;
  months: number;
  income: number;
  spending: number;
  net: number;
  avgMonthlyNet: number;
  avgMonthlySpending: number;
}

export interface Overview {
  anchor: string;
  completeThrough: string;
  net_liquid_position: number;
  owed_on_cards: number;
  money_out: number;
  all_time_interest_and_fees: number;
  month: OverviewRange;
  monthIsPartial: boolean;
  sixMonths: OverviewRange;
  allTime: OverviewRange;
}

export interface CategoryTrend {
  category: string;
  total: number;
  monthly: number[];
  avg: number;
  activeAvg: number;
  trend: 'up' | 'down' | 'flat';
  last: number;
}
export interface NetWorthPoint {
  month: string;
  netLiquid: number;
  total: number;
}
export interface Trends {
  months: string[];
  series: MonthlyPoint[];
  categories: CategoryTrend[];
  netWorth: NetWorthPoint[];
  currentNetLiquid: number;
  completeThrough: string | null;
}

export interface Runway {
  salary: number;
  fixedCosts: number;
  fixedItems: { label: string; amount: number; category: string | null }[];
  indiaAssumed: number;
  payoffNet: number;
  medianSpend: number;
  discretionary: number;
  realisticNet: number;
  realisticMonthsToZero: number | null;
  realisticTargetMonth: string | null;
  currentNetLiquid: number;
  monthsToZero: number | null;
  targetMonth: string | null;
  anchor: string;
  projection: { month: string; best: number; real: number }[];
  completeThrough: string | null;
  cardDebt: number;
  bnplLoans: { label: string; via: string; monthly: number; outstanding: number; monthsLeft: number; payoffMonth: string }[];
  bnplTotal: number;
  totalDebtToday: number;
  cardClearMonth: string | null;
  fullyDebtFreeMonth: string | null;
  monthsToDebtFree: number | null;
}

export interface UpcomingItem {
  date: string; // ISO yyyy-mm-dd
  label: string;
  amount: number; // positive magnitude (money due out)
  source: 'recurring' | 'statement' | 'sweep';
}

export interface RemittancesResponse {
  rows: RemittanceDerived[];
  blended_rate: number | null;
  total_eur_cost: number;
  total_inr: number;
}

// ---- the Indian book (GET /india) ----
// Amounts come from book='IN'. Keep INR balances separate from EUR net worth.

export interface IndiaAccount {
  id: number;
  name: string;
  type: AccountType;
  /** opening_balance + sum of non-deleted transactions. Negative = owed. */
  balance: number;
  /** Only set for the credit card; null everywhere else. */
  credit_limit: number | null;
  /** Newest non-deleted transaction, separate from a later confirmed balance. */
  lastTxnDate: string | null;
  data_through: string | null;
  coverage_note: string | null;
  lastBalanceCheck: { date: string; drift: number } | null;
}

export interface IndiaTotals {
  /** Incoming remittances from Germany. */
  fromGermany: number;
  /** Incoming family transfers. */
  fromFamily: number;
  /** Other income, including bank interest. */
  otherIncome: number;
  /** Positive magnitude of 'Family Support'. */
  familySupport: number;
  /** Positive magnitude of 'Person transfer'. */
  personTransfers: number;
  /** Positive magnitude of real consumption (everything that isn't family, people or financing). */
  ownSpending: number;
  /** Positive magnitude of 'Interest Paid' + 'Bank/Card Fees', book-wide. */
  interestAndFees: number;
  /** Investment account balance. */
  invested: number;
}

/** Parallel arrays, all aligned to `months`: where the money that arrives goes. */
export interface IndiaConduit {
  months: string[]; // last 12 complete months, ascending YYYY-MM
  fromGermany: number[];
  familySupport: number[];
  /** Positive rows on the credit card — debt being paid down. */
  cardPayments: number[];
  /** Investment contributions. */
  invested: number[];
}

export interface IndiaReversal {
  received: number;
  sent: number;
  /** sent / received; null when nothing was ever received. */
  ratio: number | null;
  firstReceived: string | null;
  lastReceived: string | null;
  firstSent: string | null;
  lastSent: string | null;
}

export interface IndiaCardPoint {
  month: string;
  /** Month-end balance; negative = owed. */
  balance: number;
}

export interface IndiaCard {
  /** Live balance; negative = owed. */
  balance: number;
  limit: number | null;
  /** owed / limit (0-1); null when there is no limit to divide by. */
  utilisation: number | null;
  interestPaid: number;
  feesPaid: number;
  /** interestPaid + feesPaid — what this card has cost to carry. */
  totalBled: number;
  lateFeeCount: number;
  lateFeeTotal: number;
  /** Deepest the card ever went, as a positive magnitude. */
  peakDebt: number;
  peakMonth: string | null;
  trajectory: IndiaCardPoint[];
}

/** One month of the whole Indian history. All INR, positive magnitudes. */
export interface IndiaMonthHistory {
  month: string;
  spending: number;
  fees: number;
  fromFamily: number;
  salary: number;
  fromGermany: number;
}

export interface IndiaMonthPoint {
  month: string;
  amount: number; // positive magnitude
}

export interface IndiaPerson {
  counterparty: string;
  total: number; // positive magnitude
  count: number;
}

export interface IndiaCategorySpend {
  category: string;
  amount: number; // positive magnitude, net of refunds
  count: number;
}

export interface IndiaOverview {
  accounts: IndiaAccount[];
  totals: IndiaTotals;
  conduit: IndiaConduit;
  reversal: IndiaReversal;
  card: IndiaCard;
  /** Last 24 complete months of 'Family Support', gap-filled with zeros. */
  familyMonthly: IndiaMonthPoint[];
  /** Full monthly history for the INR book. */
  monthlyHistory: IndiaMonthHistory[];

  topPeople: IndiaPerson[]; // biggest first, max 10
  spendByCategory: IndiaCategorySpend[]; // biggest first
  /** Last month fully covered by the Indian book. */
  completeThrough: string | null;
}

export interface TransferInput {
  from_account_id: number;
  to_account_id: number;
  amount: number;
  date: string;
  description?: string | null;
  fee?: number | null;
  is_cash_advance?: boolean;
  fx_amount?: number | null;
  fx_currency?: string | null;
  counterparty?: string | null;
  notes?: string | null;
}

export interface TransferResult {
  transfer_group_id: string;
  legs: Transaction[];
  fee: Transaction | null;
}

/** A likely pair of unpaired transfer legs (same amount, opposite sign, ≤3 days apart). */
export interface TransferMatchCandidate {
  out: Transaction; // money-out leg (amount < 0)
  in: Transaction; // money-in leg (amount > 0)
  daysApart: number;
  exact: boolean; // within ±1 day — safe to bulk-link
}

/** Where a credit card stands in its current statement cycle. */
export interface CardCycle {
  account_id: number;
  name: string;
  cycle_day: number;
  cycleStart: string;
  cycleEnd: string;
  daysUntilClose: number;
  spendThisCycle: number; // positive magnitude
  paymentsThisCycle: number; // transfer inflows (repayments)
  projectedStatement: number; // owed on the ledger right now (positive)
  balance: number; // signed ledger balance (negative = owed)
  pending: number;
  totalIncludingPending: number;
  pendingAsOf: string | null;
}

/** Statement plus the replayed ledger balance at its close date (cross-check). */
export interface StatementWithLedger extends StatementDerived {
  statement_date: string;
  ledger_balance_asof: number; // negative = owed
  ledger_delta: number; // ledger_balance_asof + statement_balance; 0 = match
  source_rows: number | null;
  source_matched_rows: number | null;
  source_verified: boolean | null;
}

export interface ImportRow {
  date: string;
  amount: number;
  description?: string | null;
  category?: string | null;
  counterparty?: string | null;
  fx_amount?: number | null;
  fx_currency?: string | null;
}

export interface ImportVerdict {
  index: number; // position within the submitted rows array
  status: 'new' | 'duplicate' | 'invalid';
  duplicate_of?: number;
  existing?: { id: number; date: string; description: string | null; amount: number };
  reason?: string;
}

export interface ImportResult {
  imported: number;
  skipped: number;
  verdicts: ImportVerdict[];
}

/** Whole-database snapshot file in data/backups. */
export interface BackupInfo {
  file: string;
  mtime: string; // ISO timestamp
  size: number; // bytes
}

export const api = {
  explore: () => request<import('../../shared/explore').Evidence>('GET', '/explore'),
  ledgerRevision: () => request<{version:string}>('GET', '/ledger-revision'),
  outlook: () => request<import('../../shared/simulation').Outlook | null>('GET', '/outlook'),
  payday: () => request<ReturnType<typeof import('../../shared/payday').paydayDefaults>>('GET', '/payday'),
  health: () => request<{ ok: boolean; driver: string; db_path: string }>('GET', '/health'),

  accounts: {
    list: () => request<AccountWithBalance[]>('GET', '/accounts'),
    create: (a: Partial<Account>) => request<Account>('POST', '/accounts', a),
    update: (id: number, a: Partial<Account>) => request<Account>('PUT', `/accounts/${id}`, a),
    remove: (id: number) => request<{ ok: boolean }>('DELETE', `/accounts/${id}`),
  },

  transactions: {
    list: (params: Record<string, string | number | undefined> = {}) => {
      const q = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') q.set(k, String(v));
      const qs = q.toString();
      return request<Transaction[]>('GET', `/transactions${qs ? `?${qs}` : ''}`);
    },
    create: (t: Partial<Transaction>) => request<Transaction>('POST', '/transactions', t),
    update: (id: number, t: Partial<Transaction>) => request<Transaction>('PUT', `/transactions/${id}`, t),
    remove: (id: number) => request<{ ids: number[] }>('DELETE', `/transactions/${id}`),
    setTrip: (id: number, trip_id: number | null, trip_amount?: number | null) =>
      request<{ ok: boolean }>('PUT', `/transactions/${id}/trip`, { trip_id, trip_amount }),
    bulkUpdate: (ids: number[], set: { category?: string | null; trip_id?: number | null; is_cash_advance?: boolean }) =>
      request<{ updated: number }>('POST', '/transactions/bulk-update', { ids, set }),
    bulkDelete: (ids: number[]) => request<{ ids: number[] }>('POST', '/transactions/bulk-delete', { ids }),
    restore: (ids: number[]) => request<{ ok: boolean }>('POST', '/transactions/restore', { ids }),
    trash: () => request<(Transaction & { account_currency: string; account_name: string })[]>('GET', '/transactions/trash'),
    purge: (ids?: number[]) => request<{ purged: number }>('POST', '/transactions/purge', ids ? { ids } : {}),
  },

  transfers: {
    create: (t: TransferInput) => request<TransferResult>('POST', '/transfers', t),
    get: (group: string) => request<TransferResult>('GET', `/transfers/${group}`),
    update: (group: string, t: TransferInput) => request<TransferResult>('PUT', `/transfers/${group}`, t),
    remove: (group: string) => request<{ ok: boolean }>('DELETE', `/transfers/${group}`),
    reclassify: (group: string) => request<Transaction>('POST', `/transfers/${group}/reclassify`),
    matchCandidates: () => request<TransferMatchCandidate[]>('GET', '/transfers/match-candidates'),
    link: (ids: [number, number]) => request<TransferResult>('POST', '/transfers/link', { ids }),
  },

  cashAdvances: {
    suggestions: () => request<Transaction[]>('GET', '/cash-advances/suggestions'),
  },

  categories: {
    list: () => request<Category[]>('GET', '/categories'),
    create: (c: Partial<Category>) => request<Category>('POST', '/categories', c),
    update: (id: number, c: Partial<Category>) => request<Category>('PUT', `/categories/${id}`, c),
    merge: (id: number, into: number) => request<{ moved: number }>('POST', `/categories/${id}/merge`, { into }),
    remove: (id: number) => request<{ ok: boolean }>('DELETE', `/categories/${id}`),
  },

  statements: {
    list: () => request<StatementWithLedger[]>('GET', '/statements'),
    create: (s: Partial<StatementDerived>) => request<StatementDerived>('POST', '/statements', s),
    update: (id: number, s: Partial<StatementDerived>) => request<StatementDerived>('PUT', `/statements/${id}`, s),
    remove: (id: number) => request<{ ok: boolean }>('DELETE', `/statements/${id}`),
  },
  cardCycles: () => request<CardCycle[]>('GET', '/card-cycles'),
  cardAuthorizations: (includePosted = false) =>
    request<CardAuthorization[]>('GET', '/card-authorizations' + (includePosted ? '?include_posted=1' : '')),

  remittances: {
    list: () => request<RemittancesResponse>('GET', '/remittances'),
    create: (r: Partial<RemittanceDerived>) => request<unknown>('POST', '/remittances', r),
    update: (id: number, r: Partial<RemittanceDerived>) => request<unknown>('PUT', `/remittances/${id}`, r),
    remove: (id: number) => request<{ ok: boolean }>('DELETE', `/remittances/${id}`),
    fillMidRates: (rates: { date: string; rate: number }[]) =>
      request<{ updated: number; missing: number }>('POST', '/remittances/mid-rates', { rates }),
  },

  goals: {
    list: () => request<GoalDerived[]>('GET', '/goals'),
    create: (g: Partial<GoalDerived>) => request<unknown>('POST', '/goals', g),
    update: (id: number, g: Partial<GoalDerived>) => request<unknown>('PUT', `/goals/${id}`, g),
    remove: (id: number) => request<{ ok: boolean }>('DELETE', `/goals/${id}`),
  },

  summary: () => request<Summary>('GET', '/summary'),
  overview: () => request<Overview>('GET', '/overview'),
  recurring: () => request<RecurringResponse>('GET', '/recurring'),
  recurringIgnore: (key: string, label: string) => request<{ ok: boolean }>('POST', '/recurring/ignore', { key, label }),
  recurringUnignore: (key: string) => request<{ ok: boolean }>('DELETE', `/recurring/ignore/${encodeURIComponent(key)}`),
  recurringForce: (key: string, label: string) => request<{ ok: boolean }>('POST', '/recurring/force', { key, label }),
  recurringUnforce: (key: string) => request<{ ok: boolean }>('DELETE', `/recurring/force/${encodeURIComponent(key)}`),
  trends: () => request<Trends>('GET', '/trends'),
  monthlyHistory: () => request<History>('GET', '/monthly-history'),
  runway: () => request<Runway>('GET', '/runway'),
  upcoming: () => request<UpcomingItem[]>('GET', '/upcoming'),
  netWorth: () => request<NetWorth>('GET', '/net-worth'),
  yearly: () => request<YearSummary[]>('GET', '/yearly'),
  cashflow: () => request<Cashflow>('GET', '/cashflow'),
  financingCosts: () => request<FinancingCosts>('GET', '/financing-costs'),
  friends: () => request<FriendLedgerRow[]>('GET', '/friends'),
  /** The Indian book. All amounts INR — format with inr(), never sum with euro totals. */
  india: () => request<IndiaOverview>('GET', '/india'),
  combinedSpending: () => request<CombinedSpending>('GET', '/combined-spending'),
  insights: (book: 'EU' | 'IN' = 'IN') => request<InsightsResponse>('GET', `/insights?book=${book}`),
  holdings: {
    list: () => request<Holding[]>('GET', '/holdings'),
    create: (h: Partial<Holding>) => request<Holding>('POST', '/holdings', h),
    update: (id: number, h: Partial<Holding>) => request<Holding>('PUT', `/holdings/${id}`, h),
    remove: (id: number) => request<{ ok: boolean }>('DELETE', `/holdings/${id}`),
  },
  trips: {
    list: () => request<TripBudget[]>('GET', '/trips'),
    report: () => request<TripReport>('GET', '/trips/report'),
    suggestions: () => request<TripsResponse>('GET', '/trips/suggestions'),
    create: (t: Partial<TripRecord>) => request<TripRecord>('POST', '/trips', t),
    update: (id: number, t: Partial<TripRecord>) => request<TripRecord>('PUT', `/trips/${id}`, t),
    remove: (id: number) => request<{ ok: boolean }>('DELETE', `/trips/${id}`),
    assign: (id: number, transaction_ids: number[]) =>
      request<{ ok: boolean }>('POST', `/trips/${id}/assign`, { transaction_ids }),
    suggested: (id: number) => request<Transaction[]>('GET', `/trips/${id}/suggested`),
    unassign: (id: number, txnId: number) =>
      request<{ ok: boolean }>('DELETE', `/trips/${id}/transactions/${txnId}`),
  },
  dashboard: (month?: string) => request<Dashboard>('GET', `/dashboard${month ? `?month=${month}` : ''}`),

  balanceChecks: {
    list: () => request<BalanceCheckDerived[]>('GET', '/balance-checks'),
    create: (c: { account_id: number; date: string; stated_balance: number; note?: string | null }) =>
      request<BalanceCheckDerived>('POST', '/balance-checks', c),
    remove: (id: number) => request<{ ok: boolean }>('DELETE', `/balance-checks/${id}`),
  },

  importer: {
    run: (
      account_id: number,
      default_type: 'income' | 'expense',
      rows: ImportRow[],
      opts?: { dry_run?: boolean; overrides?: number[] },
    ) => request<ImportResult>('POST', '/import', { account_id, default_type, rows, ...opts }),
    mappings: () => request<any[]>('GET', '/import-mappings'),
    getMapping: (account: number, source: string) =>
      request<any>('GET', `/import-mappings/${account}/${encodeURIComponent(source)}`),
    saveMapping: (account_id: number, source_key: string, mapping: unknown) =>
      request<{ ok: boolean }>('POST', '/import-mappings', { account_id, source_key, mapping }),
  },

  data: {
    export: () => request<any>('GET', '/data/export'),
    import: (backup: unknown) => request<{ ok: boolean }>('POST', '/data/import', backup),
    wipeSeed: () => request<{ removed: Record<string, number> }>('POST', '/data/wipe-seed'),
    csvUrl: (table: string) => `${BASE}/data/csv/${table}`,
    backups: () => request<{ backups: BackupInfo[] }>('GET', '/data/backups'),
    snapshot: (label?: string) => request<{ ok: boolean; backups: BackupInfo[] }>('POST', '/data/snapshot', { label }),
    restore: (file: string) => request<{ ok: boolean; backups: BackupInfo[] }>('POST', '/data/restore', { file }),
  },
};

// ---- hooks -----------------------------------------------------------------

export interface AsyncState<T> {
  data: T | undefined;
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

/** Fetch on mount and whenever `deps` change. Returns data + refetch. */
export function useApi<T>(fn: () => Promise<T>, deps: unknown[] = [], enabled = true): AsyncState<T> {
  const [data, setData] = useState<T>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fnRef
      .current()
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick, enabled]);

  const refetch = useCallback(() => setTick((t) => t + 1), []);
  return { data, loading, error, refetch };
}

// Share one revision check per visible page. Imports from another tab signal
// immediately. Local reconciliation scripts commit directly to SQLite, so
// also check the cheap version token while the page is in use.
export function useLedgerRevision() {
  const [version, setVersion] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let checking = false;
    let pending = false;
    async function check() {
      if (!active || document.hidden) return;
      if (checking) {
        pending = true;
        return;
      }
      checking = true;
      try {
        const result = await api.ledgerRevision();
        if (active) {
          setVersion(result.version);
          setFailed(false);
        }
      } catch {
        if (active) setFailed(true);
      } finally {
        checking = false;
        if (pending) {
          pending = false;
          void check();
        }
      }
    }
    const storage = (e: StorageEvent) => { if (e.key === ledgerEvent) void check(); };
    void check();
    const timer = window.setInterval(check, 3500);
    window.addEventListener(ledgerEvent, check);
    window.addEventListener('focus', check);
    window.addEventListener('storage', storage);
    document.addEventListener('visibilitychange', check);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener(ledgerEvent, check);
      window.removeEventListener('focus', check);
      window.removeEventListener('storage', storage);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return {version, failed};
}

export function useLedgerApi<T>(revision: ReturnType<typeof useLedgerRevision>, fn: () => Promise<T>, deps: unknown[] = []) {
  const state = useApi(fn, [revision.version, ...deps], !!revision.version);
  return revision.failed
    ? { ...state, error: 'Could not verify the latest ledger. Reconnecting…' }
    : state;
}

/** For mutations: returns [run, { loading, error }]. */
export function useAction<Args extends unknown[]>(
  fn: (...args: Args) => Promise<unknown>,
): [(...args: Args) => Promise<boolean>, { loading: boolean; error: string | null }] {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(
    async (...args: Args) => {
      setLoading(true);
      setError(null);
      try {
        await fn(...args);
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        return false;
      } finally {
        setLoading(false);
      }
    },
    [fn],
  );
  return [run, { loading, error }];
}
