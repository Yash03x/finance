// All palettes share the roles defined in src/styles/palettes.css.
const color = (role, alpha = '<alpha-value>') => `rgb(var(--${role}) / ${alpha})`;
const status = (role) => ({
  DEFAULT: color('night-' + role), deep: color('day-' + role), dim: color('night-' + role, 0.12),
});

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: { DEFAULT: color('night-paper'), light: color('day-paper') },
        surface: {
          1: color('night-panel'), 2: color('night-field'), 3: color('night-soft'),
          l1: color('day-panel'), l2: color('day-field'), l3: color('day-soft'),
        },
        ink: {
          1: color('night-ink'), 2: color('night-muted'), 3: color('night-quiet'),
          l1: color('day-ink'), l2: color('day-muted'), l3: color('day-quiet'),
        },
        brand: {
          DEFAULT: 'var(--accent)',
          dim: color('tint', 0.14), line: color('tint', 0.32),
        },
        pos: status('gain'), neg: status('loss'), trf: status('move'), warn: status('warning'),
        hairline: {
          DEFAULT: color('night-line', 0.16), 2: color('night-line', 0.34),
          light: color('day-line', 0.16), light2: color('day-line', 0.36),
        },
      },
      fontFamily: {
        display: ['Georgia', 'Iowan Old Style', 'Times New Roman', 'serif'],
        sans: ['system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
        mono: ['ui-monospace', 'SF Mono', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      borderRadius: { card: '12px', ctl: '8px', badge: '5px' },
      boxShadow: { pop: '0 12px 32px rgb(0 0 0 / 0.45)' },
    },
  },
  plugins: [],
};
