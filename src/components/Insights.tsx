// Derived facts about how the money actually behaves, rendered the same way
// everywhere. One component, four call sites: India (the whole set, grouped),
// the Dashboard (a compact top-N), Trends (the momentum group) and Reports
// (commitments + composition).
//
// The book is read off the response rather than passed in, so a rupee figure
// can never be printed with a euro sign: /insights?book=IN answers with
// book:'IN' and every amount below is formatted with inr().

import type { ReactNode } from 'react';
import type { AsyncState, Insight, InsightGroup, InsightsResponse } from '../api/client';
import { Panel, Spinner, ErrorNote } from './ui';
import { cx, eur, inr, inrNum, num } from '../lib/format';

type Book = 'EU' | 'IN';

/** Section headings for Insight.group. */
export const INSIGHT_SECTIONS: Record<InsightGroup, string> = {
  trend: 'Where it is heading',
  rhythm: 'How the money actually moves',
  commitment: 'What is already decided',
  shape: 'The shape of it',
};

const TONE_CLASS: Record<NonNullable<Insight['tone']>, string> = {
  good: 'text-pos-deep dark:text-pos',
  bad: 'text-neg-deep dark:text-neg',
  neutral: 'text-brass-deep dark:text-brass',
};
/** An insight with no tone is a plain fact — brass, like every other neutral figure. */
const toneClass = (t: Insight['tone']) => TONE_CLASS[t ?? 'neutral'];

const groupOf = (i: Insight): InsightGroup => i.group ?? 'shape';
const bookOf = (r: InsightsResponse | undefined): Book => (r?.book === 'IN' ? 'IN' : 'EU');

function formatValue(i: Insight, book: Book): string {
  if (i.unit === 'money') return book === 'IN' ? inr(i.value) : eur(i.value);
  if (i.unit === 'percent') return `${Math.round(i.value)}%`;
  if (i.unit === 'days') return `${Math.round(i.value)} days`;
  return book === 'IN' ? inrNum(i.value, 0) : num(i.value, 0);
}

/** The server returns them ranked, so "the best n" is just the first n. */
function pick(data: InsightsResponse | undefined, groups?: InsightGroup[], limit?: number): Insight[] {
  const all = data?.insights ?? [];
  const rows = groups ? all.filter((i) => groups.includes(groupOf(i))) : all;
  return limit === undefined ? rows : rows.slice(0, limit);
}

/**
 * Sections in the order their strongest insight appears, so the best finding still
 * leads the panel — unless the caller asked for specific groups, in which case its
 * order wins (a page that puts commitments next to its financing chart means it).
 */
function sectionsOf(rows: Insight[], preferred?: InsightGroup[]): InsightGroup[] {
  const present = new Set(rows.map(groupOf));
  if (preferred) return preferred.filter((g) => present.has(g));
  const out: InsightGroup[] = [];
  for (const i of rows) if (!out.includes(groupOf(i))) out.push(groupOf(i));
  return out;
}

export function InsightCard({ insight, book, dense = false }: { insight: Insight; book: Book; dense?: boolean }) {
  return (
    <div className={cx('card relative z-[1] h-full', dense ? 'p-3' : 'p-3.5')}>
      <div className="microlabel">{insight.title}</div>
      <div
        className={cx(
          'mt-1 font-semibold leading-none tracking-[-0.01em] tabular-nums',
          dense ? 'text-[19px]' : 'text-[22px]',
          toneClass(insight.tone),
        )}
      >
        {formatValue(insight, book)}
      </div>
      <p className={cx('mt-2 leading-relaxed text-ink-l2 dark:text-ink-2', dense ? 'text-[11.5px]' : 'text-[12px]')}>
        {insight.detail}
      </p>
      {insight.sub && !dense && <p className="mt-1 text-[11px] text-ink-l3 dark:text-ink-3">{insight.sub}</p>}
    </div>
  );
}

/**
 * Flex rather than grid: a section holding one or two findings stretches them across
 * the row instead of leaving dead columns beside a lonely card. Wide rows still break
 * into thirds because the basis is a third of the panel at desktop width.
 */
function CardGrid({ rows, book, dense }: { rows: Insight[]; book: Book; dense?: boolean }) {
  return (
    <div className="flex flex-wrap gap-3">
      {rows.map((i) => (
        <div key={i.key} className={cx('min-w-0 flex-1', dense ? 'basis-[240px]' : 'basis-[300px]')}>
          <InsightCard insight={i} book={book} dense={dense} />
        </div>
      ))}
    </div>
  );
}

interface SurfaceProps {
  /** The result of useApi(() => api.insights(book)). */
  state: AsyncState<InsightsResponse>;
  /** Only these groups, in the server's ranked order. Omit for everything. */
  groups?: InsightGroup[];
  /** Keep only the best n after filtering. */
  limit?: number;
}

/**
 * The full treatment: a panel of cards, optionally split into labelled sections.
 * Renders nothing at all when the book has no insights to support — a book that
 * can't say anything should not leave an empty box behind.
 */
export function InsightPanel({
  state,
  title,
  groups,
  limit,
  grouped = true,
  dense = false,
  footer,
}: SurfaceProps & {
  title: ReactNode;
  grouped?: boolean;
  dense?: boolean;
  footer?: ReactNode;
}) {
  if (state.loading && !state.data) {
    return (
      <Panel title={title}>
        <Spinner label="Reading the numbers…" />
      </Panel>
    );
  }
  if (state.error) {
    return (
      <Panel title={title}>
        <ErrorNote error={state.error} />
      </Panel>
    );
  }
  const rows = pick(state.data, groups, limit);
  if (rows.length === 0) return null;
  const book = bookOf(state.data);

  return (
    <Panel title={title}>
      {grouped ? (
        sectionsOf(rows, groups).map((g) => (
          <div key={g} className="mb-4 last:mb-0">
            <div className="mb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-ink-l2 dark:text-ink-2">
              {INSIGHT_SECTIONS[g]}
            </div>
            <CardGrid rows={rows.filter((i) => groupOf(i) === g)} book={book} dense={dense} />
          </div>
        ))
      ) : (
        <CardGrid rows={rows} book={book} dense={dense} />
      )}
      {footer && <div className="mt-3 text-[11px] text-ink-l3 dark:text-ink-3">{footer}</div>}
    </Panel>
  );
}

/**
 * Bare labelled row, no panel chrome — for sitting directly above a chart that
 * is about the same thing. Cards stretch to fill, so one finding reads as a
 * banner rather than a lonely third of a grid.
 */
export function InsightStrip({ state, label, groups, limit }: SurfaceProps & { label: ReactNode }) {
  const heading = <div className="microlabel mb-2">{label}</div>;
  if (state.loading && !state.data) {
    return (
      <div>
        {heading}
        <Spinner label="Reading the numbers…" />
      </div>
    );
  }
  if (state.error) {
    return (
      <div>
        {heading}
        <ErrorNote error={state.error} />
      </div>
    );
  }
  const rows = pick(state.data, groups, limit);
  if (rows.length === 0) return null;
  const book = bookOf(state.data);

  return (
    <div>
      {heading}
      <div className="flex flex-wrap gap-3">
        {rows.map((i) => (
          <div key={i.key} className="min-w-0 flex-1 basis-[280px]">
            <InsightCard insight={i} book={book} />
          </div>
        ))}
      </div>
    </div>
  );
}
