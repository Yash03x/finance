# Finance

Finance is a local web app for reconciling bank accounts, tracking card statements
and planning spending between paydays. It keeps EUR and INR in separate books.
The demo starts with fictional accounts, transactions, transfers and goals.

## Run locally

Use Node.js 22.12 or later on a supported Node release, with npm.
Run these commands from the repository root.

```sh
npm ci
npm run build
npm start
```

Open [the app](http://127.0.0.1:4000). The server creates
`data/finances.db`, applies migrations and seeds the demo if there are no
accounts. In **Settings → Data**, deleting the sample activity keeps the starter
accounts, opening balances and categories. Review those balances and the card
limits before entering your own transactions.

For development, `npm run dev` starts Vite on port 5173 and Express on port
5174. Both bind to loopback. The app has no user authentication. Keep it on
a trusted machine and avoid exposing either port through a proxy or tunnel.

Open [Settings → Appearance](http://127.0.0.1:4000/settings?view=appearance)
to preview Ink or Classic. Each palette supports light and dark modes.
The sun or moon button switches modes without changing the palette. These
preferences stay in the browser and sync across tabs on the same origin.

## How it counts money

- Purchases count as expenses. Refunds reduce spending. Transfers and card
  repayments move balances. Interest and fees count separately.
- A transaction can belong to a trip even when you paid before departure.
  [Trips](http://127.0.0.1:4000/trips) shows your net euro cost and daily cost
  by start year. Open a row for the original amounts. For INR accounts, add
  the [local ECB rate history](docs/settings.md#trip-costs).
- Card holds reserve available funds. Linking a hold to its posted charge
  prevents the forecast from counting the purchase twice.
- The [monthly history](http://127.0.0.1:4000/forecast/history) shows opening
  and closing positions, income and spending. Partial months stay out of the
  historical estimate.
- The [payday forecast](http://127.0.0.1:4000/forecast) estimates two card
  cycles. It accounts for fixed payments, commitments and scheduled repayments.
  A card reset restores borrowing capacity. A transfer from the card
  creates a future repayment. Check the payment dates and fees before relying
  on a scenario.
- The browser stores spending targets by card and cycle. Refreshing compares
  each target with the latest purchases. A scenario never posts a transaction.
- [Year ahead](http://127.0.0.1:4000/forecast/year) projects balances from the
  ledger and complete months of spending. Test a future purchase, check the
  payment calendar, compare repayment dates and see which trips fit.
  Read the [forecast methods and limitations](docs/forecast.md).
- [Explore](http://127.0.0.1:4000/explore) answers common questions locally and
  shows the postings behind everyday costs, travel and transfers to India.

See [local settings](docs/settings.md) to select your accounts, set bills and
configure installment plans. Review these settings when replacing demo data.

## Storage and recovery

The app prefers `better-sqlite3`. If its native binding is unavailable, the
app can fall back to `sql.js`. Check the active driver in Settings. Use one
server per ledger. The fallback keeps the database in memory between writes.

Use **Settings → Data** to create a snapshot before making a large change.
The app also takes snapshots before JSON imports, restores and demo removal.
It retains the 20 most recent app snapshots in `data/backups/`. Copy important
snapshots to separate private storage. A JSON export includes exchange rates.
Neither backup format includes local JSON profiles or browser spending targets.

To move a ledger, stop the app, put a verified SQLite snapshot at
`data/finances.db` in a fresh checkout, copy your private profiles and then
start the app. Avoid copying a live SQLite file on its own because a write-ahead
log may still hold committed changes.

## Development checks

```sh
npm run check
npm audit
```

The check runs Git path checks, TypeScript, tests with temporary ledgers and
the production build. Optional `npm run check:local` parses private JavaScript,
TypeScript and Python helpers without executing them. It needs Python 3 when
Python files are present. It counts SQL files without running them.

Keep databases, statements, uploads, credentials, reports and screenshots
outside Git. Inspect staged content as well as file names. Personal information
can also appear in comments, tests, configuration and commit metadata.

## Publishing from a private checkout

Use the [local privacy gate](docs/privacy.md) when your checkout contains
private history. After one-time setup, commit locally and run `npm run push:public`.
It creates a separate public commit, checks the proposed history before sending
it, then verifies the result with a fresh anonymous clone. Use
`npm run push:public -- --dry-run` to rehearse without publishing.

The React interface is under `src/`, the Express API and SQLite store under
`server/`, and shared calculations under `shared/`. The
[Codex workspace](.codex/README.md) includes opt-in development skills and
their third-party license notices.
