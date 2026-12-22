import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CHART, CHART_TICK, CHART_TOOLTIP, REPORT_GRID } from '../../lib/chartTheme';
import { eur, formatMonth } from '../../lib/format';

type Trace = { label: string; values: number[]; color?: string };
export function PathChart({ months, lines, caption }: { months: string[]; lines: Trace[]; caption: string }) {
  const data = months.map((month, i) => ({
    month,
    ...Object.fromEntries(lines.map((l) => [l.label, l.values[i] / 100])),
  }));
  const colors = [CHART.accent, CHART.transfer, CHART.income, CHART.spending];
  return (
    <figure className="min-w-0">
      <figcaption className="flex flex-wrap gap-y-2 gap-x-5 text-[13px] mb-4">
        {lines.map((l, i) => (
          <span className="inline-flex items-center gap-2" key={l.label}>
            <span
              aria-hidden="true"
              style={{
                width: 22,
                borderTop: '2px ' + (i === 1 ? 'dashed' : 'solid') + ' ' + (l.color ?? colors[i]),
              }}
            />
            {l.label}
          </span>
        ))}
      </figcaption>
      <div role="img" aria-label={caption} className="forecast-plot">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <LineChart data={data} margin={{ top: 8, right: 15, bottom: 0, left: 0 }}>
            <CartesianGrid {...REPORT_GRID} vertical={false} />
            <XAxis
              dataKey="month"
              tick={{ ...CHART_TICK, fill: 'var(--muted)' }}
              tickLine={false}
              minTickGap={20}
              axisLine={false}
              interval="preserveStartEnd"
              tickFormatter={(m) => (months.length > 22 ? formatMonth(m) : formatMonth(m).slice(0, 3))}
            />
            <YAxis
              width={62}
              tick={{ ...CHART_TICK, fill: 'var(--muted)' }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(n) =>
                Math.abs(n) >= 1000 ? Number((n / 1000).toFixed(1)) + 'k €' : Math.round(n) + ' €'
              }
            />
            <ReferenceLine y={0} stroke="var(--border)" strokeWidth={1.5} />
            <Tooltip
              contentStyle={CHART_TOOLTIP}
              labelFormatter={(value) => formatMonth(String(value))}
              formatter={(v: number) => eur(v)}
              isAnimationActive={false}
            />
            {lines.map((l, i) => (
              <Line
                key={l.label}
                type="linear"
                dataKey={l.label}
                stroke={l.color ?? colors[i]}
                strokeWidth={i === 0 ? 2.6 : 1.9}
                strokeDasharray={i === 1 ? '6 4' : undefined}
                dot={months.length < 20 ? { r: i === 0 ? 3 : 2, fill: 'var(--panel)', strokeWidth: 1.5 } : false}
                activeDot={{ r: 4 }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
