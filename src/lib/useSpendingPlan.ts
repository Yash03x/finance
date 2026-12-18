import { useEffect, useState } from 'react';
import { project, type paydayDefaults } from '../../shared/payday';

export type PaydaySource = NonNullable<ReturnType<typeof paydayDefaults>>;

// Persist the total, never the derived remainder. Refreshing or correcting a
// transaction can then recompute the plan without accumulating deductions.
function useSpendingTarget(cardId: number, month: string, fallback: number) {
  const key = `payday.target.v1.${cardId}.${month}`;
  function read() {
    try {
      const saved = localStorage.getItem(key);
      if (saved && /^\d+$/.test(saved) && Number.isSafeInteger(Number(saved))) return Number(saved);
    } catch { /* The forecast can still run without browser storage. */ }
    return fallback;
  }
  const [target, setTarget] = useState(read);
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === key || event.key === null) setTarget(read());
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key, fallback]);
  const [unsaved, setUnsaved] = useState(false);
  const save = (amount: number) => {
    setTarget(amount);
    try {
      localStorage.setItem(key, String(amount));
      setUnsaved(false);
    } catch {
      setUnsaved(true);
    }
  };
  return { target, save, unsaved };
}

export function useSpendingPlan(source: PaydaySource, plan = source.plan) {
  const { cardId, used } = source.tracking;
  const current = useSpendingTarget(cardId, plan.first.month, source.target);
  const next = useSpendingTarget(cardId, plan.second.month, source.nextTarget);
  return { current, next, projection: project(plan, current.target - used, next.target) };
}
