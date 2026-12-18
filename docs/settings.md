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
  "target": 15000,
  "nextTarget": 20000,
  "bills": [
    { "label": "Rent", "contains": ["rent"], "amount": 120000 },
    { "label": "Electricity", "contains": ["electricity"], "amount": 9500 },
    { "label": "Desk", "contains": ["example store"], "amount": 4000, "through": "2032-04", "afterPay": true }
  ]
}
```

- A bill matches any case-insensitive description fragment in `contains`.
  An optional `also` string must match as well. Choose unambiguous labels
  and patterns. Matching uses the last three months of current-account debits.
- Regular bills use the last matched amount or the configured fallback.
  A bill with `through` runs through that month inclusive and requires an
  exact amount match. Set `afterPay` for month-end bills.
- Optional `otherCard` and `minimum` reserve a payment on a secondary card.
  `quarterlyInterest` reserves an estimate at each quarter end.
- Optional `initialPlanDate` starts purchase tracking partway through the
  first cycle. `payday` supplies the display date for one cycle. Use
  `YYYY-MM-DD` dates. The model still assumes salary arrives before the sweep.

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
