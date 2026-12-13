import { useMemo } from 'react';
import type { Account } from '../api/client';

/** Index the accounts already loaded by the page. Each view chooses its missing-name label. */
export function useAccountNames(accounts: readonly Account[] | undefined): ReadonlyMap<number, string> {
  return useMemo(() => new Map(accounts?.map(({ id, name }) => [id, name])), [accounts]);
}
