# Forecasts and ledger evidence

Open **Payday forecast → Year ahead** to start with the latest balances.
The model uses integer cents, the [local profile](settings.md) and dated
postings. A projection never changes transactions, schedules payments or
sets money aside for a goal.

## Reading the projection

- **Payday plan** covers the next two card debits. Card purchases and holds
  reduce the current spending amount. Refunds can restore it. A posted
  purchase replaces its linked hold. Once a statement closes, charges for
  the new cycle count against the next amount.
- **Year ahead** starts with the same remaining amounts. After reset it
  repeats the second cycle's plan, deducting purchases already made for
  that cycle. *Use recent pace* tries historical spending. *Use payday plan*
  restores the live amount and configured India transfer. Custom monthly
  amounts can intentionally exceed a limit. Compare the projected payments
  under *Next two card debits*.
- **Calendar** shows estimated events, balances and the lowest checking room
  during each day. Room includes the overdraft. A limit breach remains
  visible even if a later deposit or transfer restores the closing balance.
  Projections continue past a breach to show the size of the problem.
- **After cards** is checking plus the included wallet balances less the
  two modeled card balances. It is a measure of these accounts together.
  It excludes other loans, investments, other accounts and the INR ledger.
- **Purchase check** tests the next three salaries and the associated bills,
  through the end of the third salary month. The limits for checking and the
  card are two ways to fund the same purchase. They share repayment capacity.
- **Trip budget** tests a single booking and then a sequence of equally
  priced bookings, at most one per month. Each accepted booking stays in the
  test. The model skips dates that would breach a limit or increase debt
  by the end. The price suggestion uses the median positive net cost of
  completed trips with exchange rates and no unresolved holds.
- **Debt payoff** projects up to ten years, with and without recurring extra
  payments. An account is clear from the first month-end when it meets the
  stated condition and keeps meeting it for the rest of the projection.
  Long horizons assume pay and costs continue unchanged except for explicit
  plans and ending instalments.

Purchase and trip limits require that balances stay within the modeled
credit and overdraft limits and that combined debt finishes no higher than
it started. Monthly and trip limits include the statement after the displayed
year. These ceilings can use the entire overdraft. They are conditional on
the dates, payments and fees in the model.

## When the ledger changes

A committed upload, edit or deletion refreshes open forecast and dashboard
views. A visible tab also checks the local database revision every few
seconds and checks again on focus. This catches reconciliations made by
another SQLite connection, including corrections on the same booking date.
Previews have no effect. If a reader loses contact with the server, the
forecast shows a warning until it can verify the ledger again.

Only a target for the whole cycle is saved in this browser. The remaining
amount is calculated from that target and net discretionary card purchases.
A new purchase within the plan lowers the remainder without increasing the
projected debit twice. Spending from checking changes the cash available
for bills. The first cap allows for the second period's fixed obligations.
The second cap assumes the selected first amount. Both use a cent-by-cent
boundary search over the same daily balances through the second debit.
A breach from fixed obligations alone sets the discretionary caps to zero.

After a recorded reset the top-up shown as outstanding covers the bills
still due before the next pay. Incoming transfers already affect the
checking balance. Borrowing appears on the card and must be repaid. Record
both sides of a transfer, and reconcile posted purchases with their holds.
The app does not initiate transfers. A later top-up shown for the following
reset belongs to the next cycle.

## How amounts and dates are estimated

1. The latest recorded salary supplies the pay amount. The profile supplies
   payday. The card's cycle day determines the statement cutoff. A recorded
   statement cycle takes precedence for a posted charge. The recent card
   collection date supplies the estimated automatic debit day. Weekends
   and holidays can change actual dates.
2. The calendar checks ordinary bills and card minimums before same-day
   payroll. If the main card resets, a manual top-up can move borrowing
   capacity into checking to cover upcoming bills. The next card debit
   includes that borrowing. The model assumes these transfers are possible
   up to the stated limits. Check provider terms and fees separately.
3. For the other card, an estimated monthly interest percentage is the
   median of interest divided by statement balance over at most three
   recent positive statements. A missing history starts at zero. The
   configured minimum is capped by the balance owed. Extra monthly repayments
   use positive cash after planned bills. A dated early payment is additional
   and does not cancel the regular minimum.
4. The recent pace option uses the median of the selected consecutive
   complete months. Trip shares, matched bills, interest, fees, transfers
   and amounts fronted for others are excluded. The model spreads expenses
   across eligible days in each card cycle. It uses no future refunds or
   reimbursements unless the user explicitly adds income.
5. The comparison line uses the historical median for both everyday spending
   and remittances. The range uses the historical lower and upper quartiles
   of everyday spending. It represents two spending levels, without assigning
   probabilities to either. The error table predicts each complete month
   from earlier months alone and measures the average absolute difference
   for everyday spending.

Monthly assumptions and dated test plans live in this browser on this
device. **Reset amounts** returns to the current ledger estimates while
preserving dated plans. Remove a recurring subscription when it becomes a
regular bill. A raise applies until a salary on or after its effective date
is posted. A past one-off drops out even if it has no matching posting.
Refresh from the ledger after imports. Check stale or unmatched items.

## Exploring the evidence

**Explore** offers local, limited English queries by book, category,
description, account and period. Try “dining outside trips last month” or
“biggest purchase this year”. Relative dates follow the latest records in
the selected book. The query view shows posted evidence only.

**Everyday costs** includes ordinary bills. **Spending habits** focuses on
variable purchases. Both remove only the assigned share of a split trip
posting. **Travel wrapped** groups by departure year and counts overlapping
dates once per selection. **India money trail** pairs sends and receipts
only for a unique exact rupee amount within three days. Spending from mixed
funds is shown separately. No purchase is attributed to a specific send.
