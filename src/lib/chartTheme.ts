// Shared Recharts styling for the Private Ledger theme.
// One source of truth for chart colors, tooltip, axis ticks, and grid — instead
// of copy-pasting the same hex/rgb literals across every chart page.

import { eur, formatMonth } from './format';

export const CHART = {
  income: '#5BC98A',
  spending: '#E36B62',
  net: '#C9A96D',
  pos: '#5BC98A',
  neg: '#E36B62',
  brass: '#C9A96D',
  brassBright: '#E2CB96',
  warn: '#DFAE52',
  transfer: '#A79BE0',
  axis: '#716C61',
  grid: 'rgba(160,150,130,0.15)',
} as const;

/** Categorical palette; order is stable so a category keeps its color. */
export const PALETTE = [
  '#C9A96D', '#5BC98A', '#E36B62', '#A79BE0', '#DFAE52', '#E2CB96',
  '#8E6F33', '#6D5BB8', '#1B7C48', '#C13B31', '#A9A296', '#716C61',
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

/** Axis tick style — mono, faint. Spread into a Recharts `tick` prop. */
export const CHART_TICK = { fontSize: 9, fill: CHART.axis, fontFamily: 'ui-monospace, monospace' } as const;

/** Hover cursor fill for bar charts. */
export const CHART_CURSOR = { fill: 'rgba(201,169,109,0.06)' } as const;

// Keep the wider report font stack and lighter grid distinct from the compact dashboard.
export const REPORT_GRID = { strokeDasharray: '3 3', stroke: 'rgb(233 221 197 / 0.10)' };
export const REPORT_AXIS = {
  tick: { ...CHART_TICK, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' },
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
