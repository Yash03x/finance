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
          1: '#161511', 2: '#1D1B16', 3: '#24211A',
          l1: '#FBFAF6', l2: '#FFFFFF', l3: '#EFEBE0',
        },
        ink: {
          1: '#EFEBE1', 2: '#A9A296', 3: '#716C61',
          l1: '#252119', l2: '#6C6557', l3: '#9C9484',
        },
        brass: {
          DEFAULT: '#C9A96D', bright: '#E2CB96', deep: '#8E6F33',
          dim: 'rgb(201 169 109 / 0.14)', line: 'rgb(201 169 109 / 0.32)',
        },
        pos: { DEFAULT: '#5BC98A', deep: '#1B7C48', dim: 'rgb(91 201 138 / 0.12)' },
        neg: { DEFAULT: '#E36B62', deep: '#C13B31', dim: 'rgb(227 107 98 / 0.12)' },
        trf: { DEFAULT: '#A79BE0', deep: '#6D5BB8', dim: 'rgb(167 155 224 / 0.12)' },
        warn: { DEFAULT: '#DFAE52', deep: '#9A6E14', dim: 'rgb(223 174 82 / 0.13)' },
        hairline: {
          DEFAULT: 'rgb(233 221 197 / 0.08)', 2: 'rgb(233 221 197 / 0.15)',
          light: 'rgb(46 39 25 / 0.10)', light2: 'rgb(46 39 25 / 0.18)',
        },
      },
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
        mono: ['ui-monospace', 'SF Mono', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      borderRadius: { card: '12px', ctl: '7px', badge: '5px' },
      boxShadow: { pop: '0 12px 32px rgb(0 0 0 / 0.45)' },
      keyframes: {
        'fade-up': { from: { opacity: '0', transform: 'translateY(6px)' }, to: { opacity: '1', transform: 'none' } },
        rise: { from: { transform: 'scaleY(0)' }, to: { transform: 'scaleY(1)' } },
        growx: { from: { transform: 'scaleX(0)' }, to: { transform: 'scaleX(1)' } },
        drift: {
          '0%,100%': { transform: 'translate(0,0) scale(1)' },
          '50%': { transform: 'translate(60px,18px) scale(1.08)' },
        },
      },
      animation: {
        'fade-up': 'fade-up 0.3s ease-out',
        drift: 'drift 22s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
