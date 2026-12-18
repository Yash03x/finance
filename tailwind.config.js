/** @type {import('tailwindcss').Config} */
// Private Ledger tokens — warm graphite near-black + one champagne-brass accent.
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: { DEFAULT: '#0F0E0C', light: '#F3F0E9' },
        surface: {
          1: '#181712', 2: '#1D1B16', 3: '#24211A',
          l1: '#FFFDF9', l2: '#FFFFFF', l3: '#EFEBE0',
        },
        ink: {
          1: '#F4F1E9', 2: '#BEB7A9', 3: '#A19A8D',
          l1: '#252119', l2: '#6C6557', l3: '#686154',
        },
        brass: {
          DEFAULT: '#D6B678', bright: '#E2CB96', deep: '#76541E',
          dim: 'rgb(201 169 109 / 0.14)', line: 'rgb(201 169 109 / 0.32)',
        },
        pos: { DEFAULT: '#5BC98A', deep: '#12653B', dim: 'rgb(91 201 138 / 0.12)' },
        neg: { DEFAULT: '#F18476', deep: '#AC3028', dim: 'rgb(227 107 98 / 0.12)' },
        trf: { DEFAULT: '#A79BE0', deep: '#59469D', dim: 'rgb(167 155 224 / 0.12)' },
        warn: { DEFAULT: '#DFAE52', deep: '#79540E', dim: 'rgb(223 174 82 / 0.13)' },
        hairline: {
          DEFAULT: 'rgb(233 221 197 / 0.14)', 2: 'rgb(233 221 197 / 0.26)',
          light: 'rgb(46 39 25 / 0.15)', light2: 'rgb(46 39 25 / 0.30)',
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
