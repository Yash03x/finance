# Local settings

Keep optional profiles in `data/`. These files stay on your machine.
Copy them separately when moving a ledger. The examples below use fictional
amounts. Replace them with your own terms before using the projections.

## Payday forecast

Use `data/payday.local.json`. All monetary values in this file are **integer
cents**. Use exact account names from the EUR book. The two targets supply
initial values when the browser has no saved target for the corresponding cycle.

```json
{
  "current": "Checking",
  "card": "Travel card",
  "overdraft": 0,
  "usualPayday": 21,
  "target": 15000,
  "nextTarget": 20000,
  "bills": [
    { "label": "Rent", "contains": ["rent"], "amount": 120000 },
    { "label": "Electricity", "contains": ["electricity"], "amount": 9500 },
    { "label": "Music", "contains": ["melody"], "amount": 700, "subscriptionDay": 14 },
    { "label": "Desk", "contains": ["example store"], "amount": 4000, "through": "2032-04", "afterPay": true }
  ]
}
```

- A bill matches any case-insensitive description fragment in `contains`.
  An optional `also` string must match as well. Choose unambiguous labels
  and patterns. Matching uses the last three months of current-account debits.
- Regular bills use the last matched amount or the configured fallback.
  A bill with `through` runs through that month inclusive and requires an
  exact amount match. Principal and interest may be on separate rows on the
  same date. Set `lastAmount` if the final instalment differs. Use `dueDay`
  (1–31) to specify the expected day in the calendar, otherwise the most
  recent matching date supplies the day. Set `afterPay` for month-end bills.
- Use `subscriptionDay` (1–31) for a monthly renewal. The first cycle includes
  the whole month. The second includes renewals through payday, inclusive.
  The dated `payday` overrides `usualPayday` (1–31, default 31) for that month.
  Omit `afterPay` on subscriptions. Remove cancelled plans or set `through`.
  Set `from` to the first month of a new or restarted bill. Both `from` and
  `through` use YYYY-MM and include the specified month.
  Set `onCard: true` for a subscription billed directly to the main card.
  This reserves card limit and salary for repayment without increasing the
  transfer for that cycle's checking bills. A renewal on or after the card's
  cycle start day is assigned to the next statement. Amounts due beyond the
  second debit still count against available credit when charged.
  For a wallet payment, set `wallet` to the exact EUR wallet name and omit
  `onCard`. The two cycles share the wallet's positive balance after holds.
  Renewals consume it in date order and reserve any remainder in checking.
  For a manual top-up after the card resets and before a wallet renewal,
  set `cardTopUpMonth` to the renewal month (`YYYY-MM`). Only that month's
  uncovered amount moves to the next card debit. This assumes the reset
  happens in time and the top-up is fee-free. No money moves automatically.
  Other renewals reserve checking funds directly.
- Subscription estimates use the configured price. A matching expense in
  the EUR book or a hold on Checking, the main card or a configured wallet replaces that month's
  allowance. Match by merchant and exact amount. Update the price if it changes.
  Scheduled subscriptions are excluded from discretionary spending totals.
- Optional `otherCard` and `minimum` reserve a payment on a secondary card.
  `quarterlyInterest` reserves an estimate at each quarter end.
- Optional `earlyPayment` sets a one-time repayment on `otherCard`. For
  example, `{"date":"2032-04-22","amount":7000}` assumes a payment after
  salary. The payday page can exclude this assumption. Identifiable card
  repayments from that date reduce it until the next statement closes.
  A matching dated repayment in a scenario covers the same amount once.
- Optional `remitFrom` is the first forecast month for regular remittances
  (`YYYY-MM`). Until a matching amount appears in the remittance ledger,
  the current month's outstanding portion stays in the forecast. Without
  this field, the estimate starts next month.
- Optional `roundPlanTo` is a positive increment in cents. When the default
  next target exceeds the cap, the automatic plan rounds the affordable
  cycle total down to a multiple of this amount before deducting purchases.
  User-entered amounts are capped exactly. Reset the scenario to resume
  automatic defaults. With an initial plan date, later cycles default to
  `nextTarget` after the statement resets.
- Optional `initialPlanDate` starts purchase tracking partway through the
  first cycle. `payday` supplies the salary date for one cycle. Use
  `YYYY-MM-DD` dates. The short forecast assumes salary arrives before the sweep.

For a future trip purchase with a deposit, add a `commitments` array to the
same profile. Each entry describes an agreed total and a payment from an
existing EUR wallet. Use the trip ID from the local trip page.

```json
{
  "commitments": [
    {
      "label": "Workshop",
      "tripId": 8,
      "date": "2032-05-17",
      "total": 24000,
      "wallet": "Travel wallet",
      "contains": ["example studio"]
    }
  ]
}
```

Only posted expenses with the same trip, wallet and a matching merchant
fragment reduce the unpaid amount. A refund increases it again. The lookup
includes older deposits. Use a single commitment per trip and wallet, with
a unique label. Earlier wallet renewals draw on the balance first. The
projection charges any remainder to the main card as a manual wallet top-up.
Remove the setting if the obligation is cancelled. Unmatched overdue amounts
stay in the projection. No ledger entries are created.

Refresh the forecast after saving. Without a local profile, the planner uses
the demo account names, rent and electricity, with zero overdraft and targets.

## Analytics and payoff projections

Use `data/analytics.local.json`. Monetary values in this file are **euros**.
Restart the API to load changes. Without a profile the app assumes zero monthly
remittances, no installment plans and no automatic full-card payment.

```json
{
  "indiaAssumed": 0,
  "sweepCard": "Travel card",
  "recurringLabels": { "example utility": "Electricity" },
  "installments": [
    {
      "label": "Desk",
      "via": "Checking",
      "merchantContains": ["example store"],
      "term": 6,
      "monthly": 40,
      "total": 240
    }
  ]
}
```

Use the card's exact name for `sweepCard` and set its cycle day in Accounts.
An installment matches the merchant text and payment amount. The term is in
months. The optional `statementWrapWidth` joins wrapped statement descriptions.
`salaryCategory`, `rentCategory` and `educationCategory` adapt reporting to
your category names.

## Trip costs

The Trips page groups journeys by departure year. Each daily cost divides
the net cost by the number of calendar days, including departure and return.
A trip without both dates has no daily cost. A future trip shows the cost of
bookings recorded so far.

The calculation uses the assigned portion of each expense. Posted refunds
and reimbursements reduce the cost. Linked pending card charges are marked
and included only while outstanding. When a hold is matched to its posting,
the posting inherits the trip unless it already has a trip or split.

For INR entries, download the [ECB historical CSV archive](https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.zip)
and extract `eurofxref-hist.csv` into `data/`. Replace the CSV and refresh the
page to update rates. The app reads the local file without making network
requests. It divides each INR share by the INR per euro on the posting date
or the most recent published rate up to five days earlier. An unavailable
rate leaves the affected euro totals incomplete. EUR account amounts are
already billed in euros. Merchant currency values are for reference only.

By default all trips are visible. An optional `data/trips.local.json` sets
the initial month and alternate display names keyed by the saved trip name.
The **All trips** filter still includes older and undated journeys.

```json
{
  "fromMonth": "2031-04",
  "displayNames": { "Conference week · May 2031": "Conference" }
}
```
