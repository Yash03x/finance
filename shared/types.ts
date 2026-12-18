// Shared types used by the API server, the pure calc engine, and the React app.
// Kept dependency-free so it can be imported from Node, the browser, and Vitest.

export type AccountType = 'current' | 'savings' | 'credit_card' | 'wallet' | 'external';
export type TxnType = 'income' | 'expense' | 'transfer';
export type CategoryKind = 'income' | 'expense';

// SQLite has no boolean; we store 0/1 as numbers.
export type SqlBool = 0 | 1;

export interface Account {
  id: number;
  name: string;
  type: AccountType;
  currency: string;
  opening_balance: number;
  liquid: SqlBool;
  sort_order: number;
  notes: string | null;
  /** Credit limit for credit-card accounts (used for the safety-net figure). */
  credit_limit?: number | null;
  /** Statement-cycle day of month. */
  cycle_day?: number | null;
  /**
   * Which book this account belongs to: 'EU' (the euro life) or 'IN' (the Indian one).
   * The two are tracked separately and never summed — money sent to India has already
   * left the euro books as spent-and-gone, and arrives in the Indian book as its own inflow.
   */
  book?: Book;
  /** A wallet used to track borrowing, not spendable cash (negative = owed). */
  is_liability?: SqlBool;
  /** Confirmed activity coverage, independent of the newest transaction date. */
  data_through?: string | null;
  /** Evidence and scope of the coverage confirmation (not a valuation). */
  coverage_note?: string | null;
}

/** The two separate ledgers. See Account.book. */
export type Book = 'EU' | 'IN';

export interface Transaction {
  id: number;
  date: string; // ISO yyyy-mm-dd
  account_id: number;
  type: TxnType;
  category: string | null;
  description: string | null;
  /** Signed EUR: money IN = positive, money OUT = negative. */
  amount: number;
  /** Foreign amount, e.g. INR received on a Wise send. */
  fx_amount: number | null;
  fx_currency: string | null;
  /** Links the two legs of a transfer (and any fee expense booked with it). */
  transfer_group_id: string | null;
  is_cash_advance: SqlBool;
  counterparty: string | null;
  notes: string | null;
  is_seed: SqlBool;
  /** Optional purpose-based grouping: which trip this transaction belongs to. */
  trip_id?: number | null;
  /** Signed share in the account currency. Null assigns the whole posting. */
  trip_amount?: number | null;
  /** Multiple trip allocations on one original posting. */
  trip_splits?: { trip_id: number; amount: number }[];
  /** Exclusive previous close, when a source establishes cycle membership but not posting date. */
  statement_cycle_start?: string | null;
}

export interface CardAuthorization {
  id: number;
  account_id: number;
  date: string;
  amount: number;
  description: string;
  category: string | null;
  observed_on: string;
  source_key: string;
  notes: string | null;
  status: 'pending' | 'posted' | 'released';
  posted_transaction_id: number | null;
  trip_id?: number | null;
}

export interface TripRecord {
  id: number;
  name: string;
  country: string | null;
  start_date: string | null;
  end_date: string | null;
  notes: string | null;
  /** Planned budget in EUR (null = no budget set). */
  budget: number | null;
}

export interface TripCurrencySpend {
  /** Currency actually billed by the account, not the merchant's FX currency. */
  currency: string;
  total: number;
  /** Charges only (negative expense rows, positive magnitude). */
  gross: number;
  /** Positive expense rows categorized 'Reimbursement' assigned to the trip. */
  reimbursed: number;
  /** gross − reimbursed − other refunds = what the trip really cost you. */
  net: number;
  count: number;
  byCategory: CategorySpend[];
  /** Net billed spending, grouped by the recorded original payment currency. */
  byCurrency: { currency: string; amount: number }[];
}

export interface TripTransaction extends Transaction {
  account_name: string;
  account_currency: string;
}

export interface TripBudget extends TripRecord, Omit<TripCurrencySpend, 'currency'> {
  /** Legacy summary fields remain EUR-only; never add INR to these amounts. */
  byAccountCurrency: TripCurrencySpend[];
  transactions: TripTransaction[];
}

export interface Category {
  id: number;
  name: string;
  kind: CategoryKind;
  sort_order: number;
}

export interface Holding {
  id: number;
  name: string;
  kind: 'asset' | 'liability';
  value: number;
  notes: string | null;
  updated_at: string | null;
}

export interface CardStatement {
  id: number;
  card_account_id: number;
  statement_month: string; // YYYY-MM
  statement_balance: number; // amount owed on the statement (positive)
  due_date: string | null;
  amount_paid: number;
  interest_charged: number;
  fees: number;
  notes: string | null;
  is_seed: SqlBool;
}

export interface Remittance {
  id: number;
  date: string;
  eur_sent: number;
  fee: number;
  /** Total debit awaiting its principal/fee split; excluded from known principal and fees. */
  unallocated_eur_cost?: number;
  inr_received: number;
  mid_market_rate: number | null;
  transaction_group_id: string | null;
  notes: string | null;
  is_seed: SqlBool;
}

export interface Goal {
  id: number;
  name: string;
  target: number;
  saved: number;
  monthly_contribution: number;
  notes: string | null;
}

/** Reconciliation checkpoint: "the statement said €X on date Y". */
export interface BalanceCheck {
  id: number;
  account_id: number;
  date: string; // ISO yyyy-mm-dd
  stated_balance: number;
  note: string | null;
  created_at: string | null;
}


// ---- Derived / computed shapes (never stored) ----

export interface AccountWithBalance extends Account {
  balance: number;
  /** Signed unsettled authorizations, excluded from balance and spending. */
  pending_balance?: number;
  balance_including_pending?: number;
  pending_as_of?: string | null;
  /** Date of the newest non-deleted transaction, not the coverage cutoff. */
  last_txn_date: string | null;
}

export interface MonthlySummary {
  income: number;
  spending: number;
  net: number;
  /** null when income === 0 (render as "–"). */
  savingsRate: number | null;
}

export interface MonthlyPoint extends MonthlySummary {
  month: string; // YYYY-MM
}

export interface CategorySpend {
  category: string;
  amount: number; // positive magnitude
}

export interface RemittanceDerived extends Remittance {
  total_eur_cost: number;
  effective_rate: number | null;
  markup_vs_mid: number | null;
}

export interface StatementDerived extends CardStatement {
  paid_in_full: boolean;
}

export interface GoalDerived extends Goal {
  remaining: number;
  months_to_goal: number | null;
  progress: number;
  est_completion: string | null; // YYYY-MM-DD
}

export interface BalanceCheckDerived extends BalanceCheck {
  /** opening_balance + SUM of non-deleted txn amounts with date <= check date (rule 2). */
  ledger_balance: number;
  /** round2(ledger_balance - stated_balance); 0 = the books match the statement. */
  drift: number;
}
