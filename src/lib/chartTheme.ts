// Shared Recharts styling for the Private Ledger theme.
// One source of truth for chart colors, tooltip, axis ticks, and grid — instead
// of copy-pasting the same hex/rgb literals across every chart page.

import { eur, formatMonth } from './format';

export const CHART = {
  income: 'var(--income)',
  spending: 'var(--spending)',
  net: 'var(--accent)',
  pos: 'var(--income)',
  neg: 'var(--spending)',
  brass: 'var(--accent)',
  brassBright: '#E2CB96',
  warn: '#DFAE52',
  transfer: 'var(--transfer)',
  axis: 'var(--quiet)',
  grid: 'var(--rule)',
} as const;

/** Categorical palette; order is stable so a category keeps its color. */
export const PALETTE = [
  'var(--accent)', 'var(--income)', 'var(--spending)', 'var(--transfer)', '#DFAE52', '#E2CB96',
  '#8E6F33', '#6D5BB8', '#1B7C48', '#C13B31', '#A9A296', 'var(--quiet)',
];

/** <Tooltip contentStyle={CHART_TOOLTIP} /> — theme-aware popover (light on paper, graphite on dark). */
export const CHART_TOOLTIP = {
  fontSize: 12,
  background: 'var(--tt-bg)',
  border: '1px solid var(--tt-border)',
  borderRadius: 8,
  color: 'var(--tt-fg)',
} as const;

/** <Tooltip labelStyle={CHART_TOOLTIP_LABEL} /> — the date/label line. */
export const CHART_TOOLTIP_LABEL = { color: 'var(--tt-fg-muted)' } as const;

/** Axis ticks follow the active theme. Spread into a Recharts `tick` prop. */
export const CHART_TICK = { fontSize: 11, fill: CHART.axis, fontFamily: 'system-ui, sans-serif' } as const;

/** Hover cursor fill for bar charts. */
export const CHART_CURSOR = { fill: 'rgba(201,169,109,0.06)' } as const;

// Use the same tick contrast for report charts and the dashboard.
export const REPORT_GRID = { strokeDasharray: '3 3', stroke: CHART.grid };
export const REPORT_AXIS = {
  tick: CHART_TICK,
  stroke: REPORT_GRID.stroke,
};

export function euroTooltip(value: number | string, name: string): [string, string] {
  return [eur(Number(value)), name];
}

export const MONTHLY_EUR_TOOLTIP = {
  formatter: euroTooltip,
  labelFormatter: formatMonth,
  contentStyle: CHART_TOOLTIP,
};
