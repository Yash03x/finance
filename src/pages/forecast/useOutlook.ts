import { useMemo } from 'react';
import { estimate } from '../../../shared/explore';
import { splitMonthly } from '../../../shared/scenario';
import { simulate, type Outlook, type PlanItem, type Scenario } from '../../../shared/simulation';
import { useSpendingPlan } from '../../lib/useSpendingPlan';

export function useOutlook(source: Outlook) {
  const { input, projection, saved, change, restore, unsaved } = useSpendingPlan(source);
  const sizes = [3, 6, 12] as const;
  const history = useMemo(
    () => sizes.map((size) => ({ size, ...estimate(source.history, size) })),
    [source.history]
  );
  const prediction =
    history.find((h) => h.size === saved.window && h.median != null) ??
    [...history].reverse().find((h) => h.median != null) ??
    history[0];
  const initial = splitMonthly(projection.nextSpend + source.tracking.nextUsed, prediction.shopping);
  const s = useMemo<Scenario>(
    () => ({
      first: projection.spend,
      living: saved.living ?? initial.living,
      shopping: saved.shopping ?? initial.shopping,
      ...projection.settings,
    }),
    [saved, initial.living, initial.shopping, projection]
  );
  const run = useMemo(() => simulate(input, s), [input, s]);
  const end = input.months[12].end;
  const add = (item: PlanItem) => change({ plans: [...(saved.plans ?? []), item] });
  const remove = (item: PlanItem) => change({ plans: saved.plans?.filter((x) => x !== item) });
  return {
    input,
    s,
    run,
    source,
    history,
    prediction,
    projection,
    end,
    saved,
    unsaved,
    change,
    restore,
    add,
    remove,
  };
}
export type Model = ReturnType<typeof useOutlook>;
