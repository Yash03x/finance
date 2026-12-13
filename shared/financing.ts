import type { Remittance, Transaction } from './types';

/** Allocate only explicitly linked fee expenses to the remittance register.
 * Equal dates/amounts alone are not identity. Each ledger cent is used once. */
export function bookedRemittanceFees(txns: Transaction[], remittances: Remittance[]): Map<number, number> {
  const remaining = new Map<string, number>();
  for (const r of remittances) {
    if (!r.transaction_group_id || r.fee <= 0) continue;
    remaining.set(r.transaction_group_id,
      (remaining.get(r.transaction_group_id) ?? 0) + Math.round(r.fee * 100));
  }
  const matched = new Map<number, number>();
  for (const t of txns) {
    if (t.type !== 'expense' || t.category !== 'Bank/Card Fees' || t.amount >= 0 || !t.transfer_group_id) continue;
    const available = remaining.get(t.transfer_group_id) ?? 0;
    const cents = Math.min(available, Math.round(-t.amount * 100));
    if (cents > 0) {
      matched.set(t.id, cents / 100);
      remaining.set(t.transfer_group_id, available - cents);
    }
  }
  return matched;
}
