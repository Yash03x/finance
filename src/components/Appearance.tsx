import { useTheme } from '../lib/theme';
import { IconMoon, IconSun } from './icons';
import { Panel } from './ui';

// Fixed examples keep both previews comparable and independent of the ledger.
const sample = [[52, 18], [36, 30], [54, 25], [49, 18], [44, 30], [56, 16]] as const;
const net = sample.map(([income, spent], i) => `${20 + 40 * i},${63 - (income - spent)}`).join(' ');

export function Appearance() {
  const { theme, setTheme, palette, setPalette } = useTheme();
  return (
    <Panel title="Appearance" className="max-w-4xl" actions={
      <div className="segments" role="group" aria-label="Display mode">
        <button type="button" className="inline-flex items-center gap-2" aria-pressed={theme === 'light'} onClick={() => setTheme('light')}>
          <IconSun className="h-4 w-4" />Light
        </button>
        <button type="button" className="inline-flex items-center gap-2" aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}>
          <IconMoon className="h-4 w-4" />Dark
        </button>
      </div>
    }>
      <fieldset>
        <legend className="mb-3 text-[var(--muted)]">Choose a palette for both modes.</legend>
        <div className="palette-choices">
          {(['ink', 'classic'] as const).map(id => (
            <label key={id} className="palette-choice">
              <span className="palette-preview" data-palette={id} aria-hidden="true">
                <span className="font-display text-xl font-semibold">Cash flow</span>
                <svg viewBox="0 0 240 64" className="my-3 w-full" aria-hidden="true">
                  <path d="M0 63H240 M0 32H240" stroke="var(--rule)" />
                  {sample.map(([income, spent], i) => (
                    <g key={i} transform={`translate(${i * 40 + 10}, 63)`}>
                      <rect width="8" height={income} y={-income} rx="1" fill="var(--income)" />
                      <rect width="8" height={spent} x="12" y={-spent} rx="1" fill="var(--spending)" />
                    </g>
                  ))}
                  <polyline points={net} stroke="var(--accent)"
                    strokeWidth="2" fill="none" strokeLinejoin="round" />
                </svg>
                <span className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium">
                  <span className="text-[var(--income)]">Income</span>
                  <span className="text-[var(--spending)]">Spending</span>
                  <span className="text-[var(--accent)]">Net</span>
                </span>
              </span>
              <span className="flex items-center gap-3 p-3">
                <input type="radio" name="palette" className="h-4 w-4" checked={palette === id} onChange={() => setPalette(id)} />
                <span className="font-semibold">{id === 'ink' ? 'Ink' : 'Classic'}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <p className="mt-4 text-[13px] text-[var(--muted)]">This browser remembers your palette and display mode.</p>
    </Panel>
  );
}
