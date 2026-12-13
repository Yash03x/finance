import type { Transaction, TxnType } from '../../../shared/types';

// ---------------------------------------------------------------------------
// Types & small helpers
// ---------------------------------------------------------------------------

export interface Filters {
  account_id?: string;
  type?: string;
  category?: string;
  from?: string;
  to?: string;
  q?: string;
  /** Min/max |amount| in EUR — applied client-side, never sent to the API. */
  min?: string;
  max?: string;
}

export function typeBadgeTone(type: TxnType): 'green' | 'slate' | 'violet' {
  if (type === 'income') return 'green';
  if (type === 'transfer') return 'violet';
  return 'slate';
}

export function shortGroup(id: string | null): string {
  return id ? id.slice(0, 6) : '';
}

/** Build a lookup of transfer_group_id -> its transfer legs present in the current rows. */
export function groupLegs(rows: Transaction[]): Map<string, Transaction[]> {
  const m = new Map<string, Transaction[]>();
  for (const r of rows) {
    if (r.type === 'transfer' && r.transfer_group_id) {
      const arr = m.get(r.transfer_group_id) ?? [];
      arr.push(r);
      m.set(r.transfer_group_id, arr);
    }
  }
  return m;
}
