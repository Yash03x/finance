import { tripAmount } from '../../shared/calc';
import type { ReportTrip } from '../../shared/tripCosts';
import { cx, eur, formatDate, moneyColor, moneyIn } from '../lib/format';

export function TripAmount({ transaction }: { transaction: ReportTrip['transactions'][number] }) {
  const share = tripAmount(transaction);
  const { amount, account_currency, euro } = transaction;
  return (
    <>
      <span className={cx('tabular-nums', moneyColor(share))}>{moneyIn(share, account_currency)}</span>
      {account_currency !== 'EUR' && transaction.type === 'expense' && (
        <div className="whitespace-nowrap text-xs tabular-nums text-ink-l2 dark:text-ink-2"
          title={euro?.rate && `ECB · ${formatDate(euro.rate.date)} · ₹${euro.rate.inrPerEuro} per euro`}>
          {euro ? eur(euro.amount) : 'Rate needed'}
        </div>
      )}
      {share !== amount && (
        <div className="text-xs text-ink-l3 dark:text-ink-3">
          Trip share of {moneyIn(amount, account_currency)}
        </div>
      )}
    </>
  );
}

export function TripHolds({ trip }: { trip: ReportTrip }) {
  if (!trip.pending.length) return null;
  return (
    <ul className="space-y-1 rounded-ctl bg-warn-dim px-3 py-2 text-xs text-warn-deep dark:text-warn">
      {trip.pending.map(h => (
        <li key={h.id}>
          Pending · {h.description} · {formatDate(h.date)} · {moneyIn(-h.amount, h.account_currency)}
          {h.euro && ' included in your cost'}
        </li>
      ))}
    </ul>
  );
}
