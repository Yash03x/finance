// Schema migrations, run automatically on boot. Versioned via PRAGMA user_version
// so each migration applies exactly once and boot is idempotent.

import type { Db } from './db';

type Migration = { version: number; rebuildsReferencedTable?: boolean; up: (db: Db) => void };

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    up: (db) => {
      db.exec(`
        CREATE TABLE accounts (
          id             INTEGER PRIMARY KEY AUTOINCREMENT,
          name           TEXT    NOT NULL,
          type           TEXT    NOT NULL CHECK (type IN ('current','credit_card','wallet','external')),
          currency       TEXT    NOT NULL DEFAULT 'EUR',
          opening_balance REAL   NOT NULL DEFAULT 0,
          liquid         INTEGER NOT NULL DEFAULT 1,
          sort_order     INTEGER NOT NULL DEFAULT 0,
          notes          TEXT
        );

        CREATE TABLE transactions (
          id                INTEGER PRIMARY KEY AUTOINCREMENT,
          date              TEXT    NOT NULL,
          account_id        INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
          type              TEXT    NOT NULL CHECK (type IN ('income','expense','transfer')),
          category          TEXT,
          description       TEXT,
          amount            REAL    NOT NULL,
          fx_amount         REAL,
          fx_currency       TEXT,
          transfer_group_id TEXT,
          is_cash_advance   INTEGER NOT NULL DEFAULT 0,
          counterparty      TEXT,
          notes             TEXT,
          is_seed           INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX idx_txn_account ON transactions(account_id);
        CREATE INDEX idx_txn_date    ON transactions(date);
        CREATE INDEX idx_txn_group   ON transactions(transfer_group_id);

        CREATE TABLE categories (
          id         INTEGER PRIMARY KEY AUTOINCREMENT,
          name       TEXT NOT NULL UNIQUE,
          kind       TEXT NOT NULL CHECK (kind IN ('income','expense')),
          sort_order INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE card_statements (
          id               INTEGER PRIMARY KEY AUTOINCREMENT,
          card_account_id  INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
          statement_month  TEXT    NOT NULL,
          statement_balance REAL   NOT NULL DEFAULT 0,
          due_date         TEXT,
          amount_paid      REAL    NOT NULL DEFAULT 0,
          interest_charged REAL    NOT NULL DEFAULT 0,
          fees             REAL    NOT NULL DEFAULT 0,
          notes            TEXT,
          is_seed          INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE remittances (
          id                   INTEGER PRIMARY KEY AUTOINCREMENT,
          date                 TEXT    NOT NULL,
          eur_sent             REAL    NOT NULL DEFAULT 0,
          fee                  REAL    NOT NULL DEFAULT 0,
          inr_received         REAL    NOT NULL DEFAULT 0,
          mid_market_rate      REAL,
          transaction_group_id TEXT,
          notes                TEXT,
          is_seed              INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE goals (
          id                   INTEGER PRIMARY KEY AUTOINCREMENT,
          name                 TEXT NOT NULL,
          target               REAL NOT NULL DEFAULT 0,
          saved                REAL NOT NULL DEFAULT 0,
          monthly_contribution REAL NOT NULL DEFAULT 0,
          notes                TEXT,
          is_seed              INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE settings (
          id                INTEGER PRIMARY KEY CHECK (id = 1),
          base_currency     TEXT    NOT NULL DEFAULT 'EUR',
          income_growth_pct REAL    NOT NULL DEFAULT 0,
          expense_growth_pct REAL   NOT NULL DEFAULT 0,
          forecast_months   INTEGER NOT NULL DEFAULT 12
        );

        -- Remembers a column mapping per (account, source) so re-imports are one click.
        CREATE TABLE import_mappings (
          id           INTEGER PRIMARY KEY AUTOINCREMENT,
          account_id   INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
          source_key   TEXT    NOT NULL,
          mapping_json TEXT    NOT NULL,
          updated_at   TEXT    NOT NULL,
          UNIQUE (account_id, source_key)
        );
      `);
    },
  },
];

MIGRATIONS.push({
  version: 2,
  up: (db) => {
    db.exec(`
      CREATE TABLE trips (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        name       TEXT NOT NULL,
        country    TEXT,
        start_date TEXT,
        end_date   TEXT,
        notes      TEXT
      );
      ALTER TABLE transactions ADD COLUMN trip_id INTEGER REFERENCES trips(id) ON DELETE SET NULL;
      CREATE INDEX idx_txn_trip ON transactions(trip_id);
    `);
  },
});

MIGRATIONS.push({
  version: 3,
  up: (db) => {
    // Credit limit per card, used for the "safety net" (available liquidity) figure.
    db.exec('ALTER TABLE accounts ADD COLUMN credit_limit REAL;');
  },
});

MIGRATIONS.push({
  version: 4,
  up: (db) => {
    // Soft-delete: keep deleted rows recoverable (Trash / Undo) instead of losing them.
    db.exec('ALTER TABLE transactions ADD COLUMN deleted_at TEXT;');
    // Manual holdings for true net worth: investments (assets) and loans (liabilities).
    db.exec(`
      CREATE TABLE holdings (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        name       TEXT NOT NULL,
        kind       TEXT NOT NULL CHECK (kind IN ('asset','liability')),
        value      REAL NOT NULL DEFAULT 0,
        notes      TEXT,
        updated_at TEXT
      );
    `);
  },
});

MIGRATIONS.push({
  version: 5,
  up: (db) => {
    // Manual override for the auto-detected recurring list: merchants the user
    // marked "not recurring" stay hidden. Keyed by the detector's merchant key.
    db.exec(`
      CREATE TABLE recurring_ignores (
        merchant_key TEXT PRIMARY KEY,
        label        TEXT,
        created_at   TEXT
      );
    `);
  },
});

MIGRATIONS.push({
  version: 6,
  up: (db) => {
    // Retire the `settings` table: base_currency did nothing (always €) and the
    // forecast fields died with the removed Forecast feature. No code reads it.
    db.exec('DROP TABLE IF EXISTS settings;');
  },
});

MIGRATIONS.push({
  version: 7,
  up: (db) => {
    // Manual "mark as recurring": force a merchant into the recurring list even
    // if the auto-detector lacks enough history (e.g. a just-started sub).
    db.exec(`
      CREATE TABLE recurring_forced (
        merchant_key TEXT PRIMARY KEY,
        label        TEXT,
        created_at   TEXT
      );
    `);
  },
});

MIGRATIONS.push({
  version: 8,
  up: (db) => {
    // Cycle days may only be set from the card's actual terms. Do not
    // assign a billing day based on a display name.
    db.exec(`
      ALTER TABLE trips ADD COLUMN budget REAL;
      ALTER TABLE accounts ADD COLUMN cycle_day INTEGER;
      CREATE TABLE balance_checks (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id     INTEGER NOT NULL REFERENCES accounts(id),
        date           TEXT NOT NULL,
        stated_balance REAL NOT NULL,
        note           TEXT,
        created_at     TEXT
      );
    `);
  },
});

MIGRATIONS.push({
  version: 9,
  up: (db) => {
    // TWO BOOKS. The euro life (book='EU') and the Indian one (book='IN') are kept
    // deliberately separate: they are never summed, because money sent to India has
    // already left the euro world for good (it lands in Money Out as spent-and-gone)
    // and arrives in the Indian book as its own inflow. Summing them would double-count.
    // Every existing aggregate scopes itself to 'EU' so the euro books keep reconciling
    // to €0 exactly as before; the Indian book reconciles independently in ₹.
    db.exec(`ALTER TABLE accounts ADD COLUMN book TEXT NOT NULL DEFAULT 'EU';`);
    db.prepare("UPDATE accounts SET book = 'EU'").run();
  },
});

MIGRATIONS.push({
  version: 10,
  up: (db) => {
    // Monthly EUR→INR reference rates (ECB), so the Indian book can be expressed in
    // euros for a combined view. Rates are public reference data fetched offline and
    // seeded here — the app itself still makes no outbound requests.
    db.exec(`
      CREATE TABLE fx_rates (
        month   TEXT PRIMARY KEY,   -- 'YYYY-MM'
        eur_inr REAL NOT NULL       -- 1 EUR = this many INR
      );
    `);
  },
});

MIGRATIONS.push({
  version: 11,
  up: (db) => {
    // Keep statement occurrence identity: identical purchases can both be real.
    // A statement may list transaction dates without posting dates.
    // Statement membership establishes the closing cutoff.
    db.exec(`
      CREATE TABLE card_statement_sources (
        statement_id INTEGER PRIMARY KEY REFERENCES card_statements(id) ON DELETE CASCADE,
        source_sha256 TEXT NOT NULL,
        source_file TEXT NOT NULL,
        period_start TEXT,
        closing_date TEXT NOT NULL,
        opening_balance REAL NOT NULL,
        closing_balance REAL NOT NULL,
        expected_rows INTEGER NOT NULL
      );
      CREATE TABLE card_statement_entries (
        statement_id INTEGER NOT NULL REFERENCES card_statements(id) ON DELETE CASCADE,
        ordinal INTEGER NOT NULL,
        source_page INTEGER NOT NULL,
        transaction_id INTEGER UNIQUE REFERENCES transactions(id) ON DELETE SET NULL,
        amount REAL NOT NULL,
        transaction_date TEXT NOT NULL,
        posted_date TEXT,
        description TEXT NOT NULL,
        PRIMARY KEY (statement_id, ordinal)
      );
    `);
  },
});

MIGRATIONS.push({
  version: 12,
  up: (db) => {
    db.exec(`
      -- Screenshots can identify the next billing cycle without a posting date.
      ALTER TABLE transactions ADD COLUMN statement_cycle_start TEXT;
      -- Authorizations are separate from settled spending and ledger balances.
      CREATE TABLE card_authorizations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        amount REAL NOT NULL,
        description TEXT NOT NULL,
        category TEXT,
        observed_on TEXT NOT NULL,
        source_key TEXT NOT NULL UNIQUE,
        notes TEXT,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','posted','released')),
        posted_transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL
      );
    `);
  },
});

MIGRATIONS.push({
  version: 13,
  up: (db) => {
    // A transfer summary can show the total debit without disclosing the fee.
    db.exec(`ALTER TABLE remittances ADD COLUMN unallocated_eur_cost REAL NOT NULL DEFAULT 0
      CHECK (unallocated_eur_cost >= 0 AND (unallocated_eur_cost = 0 OR (eur_sent = 0 AND fee = 0)));`);
  },
});

MIGRATIONS.push({
  version: 14,
  up: (db) => {
    db.exec(`ALTER TABLE accounts ADD COLUMN is_liability INTEGER NOT NULL DEFAULT 0
      CHECK (is_liability IN (0,1) AND (is_liability = 0 OR type = 'wallet'));`);
  },
});

MIGRATIONS.push({
  version: 15,
  rebuildsReferencedTable: true,
  up: (db) => {
    // SQLite cannot widen a CHECK constraint in place. Rebuild only the parent
    // table with foreign keys disabled outside the transaction, preserving IDs
    // so its transactions, statements and checkpoints remain attached.
    const sequence = db.prepare("SELECT seq FROM sqlite_sequence WHERE name='accounts'").get()?.seq ?? 0;
    const schemaObjects = db.prepare("SELECT sql FROM sqlite_master WHERE tbl_name='accounts' AND type IN ('index','trigger') AND sql IS NOT NULL").all() as { sql: string }[];
    db.exec(`
      CREATE TABLE accounts_v15 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        type TEXT NOT NULL CHECK (type IN ('current','savings','credit_card','wallet','external')),
        currency TEXT NOT NULL DEFAULT 'EUR',
        opening_balance REAL NOT NULL DEFAULT 0,
        liquid INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        credit_limit REAL,
        cycle_day INTEGER,
        book TEXT NOT NULL DEFAULT 'EU',
        is_liability INTEGER NOT NULL DEFAULT 0 CHECK (is_liability IN (0,1) AND (is_liability=0 OR type='wallet'))
      );
      INSERT INTO accounts_v15 (id,name,type,currency,opening_balance,liquid,sort_order,notes,credit_limit,cycle_day,book,is_liability)
        SELECT id,name,type,currency,opening_balance,liquid,sort_order,notes,credit_limit,cycle_day,book,is_liability FROM accounts;
      DROP TABLE accounts;
      ALTER TABLE accounts_v15 RENAME TO accounts;
    `);
    db.prepare("UPDATE sqlite_sequence SET seq=MAX(seq,?) WHERE name='accounts'").run(sequence);
    for (const object of schemaObjects) db.exec(object.sql);
    if (db.prepare('PRAGMA foreign_key_check').all().length) {
      throw new Error('Account migration would break foreign-key references');
    }
  },
});

MIGRATIONS.push({
  version: 16,
  up: (db) => {
    // Coverage can be confirmed without a new transaction or balance statement.
    // Leave it unknown until an import or explicit confirmation establishes it.
    db.exec(`
      ALTER TABLE accounts ADD COLUMN data_through TEXT;
      ALTER TABLE accounts ADD COLUMN coverage_note TEXT;
    `);
  },
});

MIGRATIONS.push({
  version: 17,
  up: (db) => {
    // A later screenshot can show a purchase dated on the day of an earlier
    // snapshot. Record the evidenced snapshot boundary without inventing a
    // posting date or a pending authorization that was never displayed.
    db.exec(`CREATE TABLE balance_check_exclusions (
      balance_check_id INTEGER NOT NULL REFERENCES balance_checks(id) ON DELETE CASCADE,
      transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
      reason TEXT NOT NULL,
      PRIMARY KEY (balance_check_id, transaction_id)
    );`);
  },
});

MIGRATIONS.push({
  version: 18,
  up: (db) => {
    // A single bank posting can include both trip and non-trip costs. Keep its
    // full amount for statements, balances and all non-trip calculations.
    db.exec(`
      ALTER TABLE transactions ADD COLUMN trip_amount REAL CHECK (
        trip_amount IS NULL OR (
          trip_id IS NOT NULL AND type = 'expense' AND trip_amount = round(trip_amount, 2)
          AND ((trip_amount > 0 AND trip_amount <= amount)
            OR (trip_amount < 0 AND trip_amount >= amount))
        )
      );
      CREATE TRIGGER clear_shares_before_trip_delete BEFORE DELETE ON trips
      BEGIN
        UPDATE transactions SET trip_amount = NULL WHERE trip_id = OLD.id AND trip_amount IS NOT NULL;
      END;
    `);
  },
});

MIGRATIONS.push({
  version: 19,
  up: (db) => {
    // A posting shared between trips uses explicit parts instead of a direct
    // trip tag. Unallocated cents stay outside travel. Deleting a trip removes
    // only its own part, without reallocating anything to the other trips.
    db.exec(`
      CREATE TABLE trip_splits (
        transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
        trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        amount REAL NOT NULL CHECK (amount != 0 AND amount = round(amount, 2)),
        PRIMARY KEY (transaction_id, trip_id)
      );
      CREATE INDEX idx_split_trip ON trip_splits(trip_id);
      CREATE TRIGGER protect_split_posting BEFORE UPDATE OF trip_id, amount, type ON transactions
      WHEN EXISTS (SELECT 1 FROM trip_splits WHERE transaction_id = OLD.id) AND (
        NEW.trip_id IS NOT NULL OR NEW.type != 'expense' OR NEW.amount * OLD.amount <= 0
        OR round(abs(NEW.amount) * 100) < (
          SELECT sum(round(abs(amount) * 100)) FROM trip_splits WHERE transaction_id = OLD.id
        )
      )
      BEGIN
        SELECT RAISE(ABORT, 'Posting conflicts with assigned trip shares');
      END;
    `);
    for (const event of ['INSERT', 'UPDATE']) {
      db.exec(`
        CREATE TRIGGER validate_trip_split_${event} AFTER ${event} ON trip_splits
        WHEN NOT EXISTS (
          SELECT 1 FROM transactions t WHERE t.id = NEW.transaction_id
            AND t.trip_id IS NULL AND t.type = 'expense' AND t.amount * NEW.amount > 0
            AND round(abs(t.amount) * 100) >= (
              SELECT sum(round(abs(amount) * 100)) FROM trip_splits WHERE transaction_id = t.id
            )
        )
        BEGIN
          SELECT RAISE(ABORT, 'Invalid trip split');
        END;
      `);
    }
  },
});

MIGRATIONS.push({
  version: 20,
  up: (db) => {
    // A linked hold contributes to the trip estimate only. When the importer
    // identifies its posting, keep an existing assignment or split intact.
    db.exec(`
      ALTER TABLE card_authorizations ADD COLUMN trip_id INTEGER REFERENCES trips(id) ON DELETE SET NULL;
      CREATE TRIGGER carry_trip_to_posting AFTER UPDATE OF status, posted_transaction_id ON card_authorizations
      WHEN NEW.trip_id IS NOT NULL AND NEW.status = 'posted' AND NEW.posted_transaction_id IS NOT NULL
        AND (OLD.status != 'posted' OR OLD.posted_transaction_id IS NOT NEW.posted_transaction_id)
      BEGIN
        UPDATE transactions SET trip_id = NEW.trip_id
        WHERE id = NEW.posted_transaction_id AND account_id = NEW.account_id
          AND type = 'expense' AND amount < 0 AND deleted_at IS NULL AND trip_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM trip_splits WHERE transaction_id = NEW.posted_transaction_id);
      END;
    `);
  },
});

export function migrate(db: Db): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  const current = row?.user_version ?? 0;
  for (const m of MIGRATIONS) {
    if (m.version > current) {
      const foreignKeys = db.prepare('PRAGMA foreign_keys').get()?.foreign_keys ?? 1;
      if (m.rebuildsReferencedTable) db.exec('PRAGMA foreign_keys = OFF');
      try {
        db.transaction(() => {
          m.up(db);
          // PRAGMA can't be parameterised; version is a trusted integer literal.
          db.exec(`PRAGMA user_version = ${m.version}`);
        });
      } finally {
        if (m.rebuildsReferencedTable) db.exec(`PRAGMA foreign_keys = ${foreignKeys ? 'ON' : 'OFF'}`);
      }
    }
  }
}
