import { useEffect, useMemo, useState } from 'react';
import { liveLimits, preparePlan } from '../../shared/limits';
import { activeItems, readScenario, type SavedScenario } from '../../shared/scenario';
import type { Outlook } from '../../shared/simulation';

export type PaydaySource = Outlook;

// Persist the user's inputs only. Balances, spending, caps and funding always
// come from the same ledger revision, even across tabs or a cycle change.
function useStored<T>(key: string, read: (raw: string | null) => T, serialize: (value: T) => string | null) {
  const load = () => {
    try {
      return { data: read(localStorage.getItem(key)), error: false };
    } catch {
      return { data: read(null), error: true };
    }
  };
  const [stored, set] = useState(load);
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === key || event.key === null) set(load());
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key]);
  const save = (data: T) => {
    try {
      const encoded = serialize(data);
      if (encoded == null) localStorage.removeItem(key);
      else localStorage.setItem(key, encoded);
      set({ data, error: false });
    } catch {
      set({ data, error: true });
    }
  };
  return { ...stored, save };
}

function useSpendingTarget(cardId: number, month: string) {
  return useStored(
    'payday.target.v1.' + cardId + '.' + month,
    (raw) => (raw && /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : undefined),
    (value) => (value == null ? null : String(value))
  );
}

export function useSpendingPlan(source: PaydaySource, plan = source.plan) {
  const { cardId, used, nextUsed } = source.tracking;
  const current = useSpendingTarget(cardId, plan.first.month);
  const next = useSpendingTarget(cardId, plan.second.month);
  const stored = useStored('finance.outlook.v1.' + cardId, readScenario, (data) => JSON.stringify(data));
  const saved = stored.data;
  const input = useMemo(() => preparePlan(source, plan), [source, plan]);
  const projection = useMemo(
    () =>
      liveLimits(input, {
        target: current.data,
        nextTarget: next.data,
        settings: {
          remit: saved.remit ?? source.remittance ?? 0,
          rate: saved.rate ?? source.pattern.rate,
          early: saved.early,
          extra: saved.extra ?? 0,
          plans: activeItems(saved.plans ?? [], source.asOf, source.lastSalaryDate),
        },
      }),
    [input, current.data, next.data, saved, source]
  );
  const auto = source.roundPlanTo && source.rolledOver;
  const change = (patch: SavedScenario) => stored.save({ ...saved, ...patch });
  const restore = () => stored.save({ plans: saved.plans });
  return {
    projection,
    input,
    saved,
    change,
    restore,
    unsaved: stored.error || current.error || next.error,
    current: { save: current.save, target: current.data ?? (auto ? used + projection.spend : source.target) },
    next: {
      save: next.save,
      automatic: next.data === undefined,
      target: next.data ?? (source.roundPlanTo ? nextUsed + projection.nextSpend : source.nextTarget),
    },
  };
}
