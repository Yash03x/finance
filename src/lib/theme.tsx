import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';

type Theme = 'dark' | 'light';
type Palette = 'ink' | 'classic';

interface ThemeCtx {
  theme: Theme;
  palette: Palette;
  setPalette: (palette: Palette) => void;
  setTheme: (theme: Theme) => void;
  toggle: () => void;
}

const Ctx = createContext<ThemeCtx | null>(null);

function save(key: 'theme' | 'palette', value: Theme | Palette) {
  try {
    localStorage.setItem(key, value);
  } catch { /* Continue with a per-tab preference. */ }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  // public/theme.js applies both preferences before first paint.
  const root = document.documentElement;
  const [theme, applyTheme] = useState<Theme>(() => root.classList.contains('dark') ? 'dark' : 'light');
  const [palette, applyPalette] = useState<Palette>(() => root.dataset.palette === 'classic' ? 'classic' : 'ink');

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === 'theme' || event.key === null) applyTheme(event.newValue === 'light' ? 'light' : 'dark');
      if (event.key === 'palette' || event.key === null) applyPalette(event.newValue === 'classic' ? 'classic' : 'ink');
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  useLayoutEffect(() => {
    root.classList.toggle('dark', theme === 'dark');
    root.dataset.palette = palette;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(document.body).backgroundColor);
  }, [root, theme, palette]);

  function setTheme(next: Theme) {
    applyTheme(next);
    save('theme', next);
  }
  function setPalette(next: Palette) {
    applyPalette(next);
    save('palette', next);
  }
  return <Ctx.Provider value={{
    theme, palette, setPalette, setTheme, toggle: () => setTheme(theme === 'dark' ? 'light' : 'dark'),
  }}>{children}</Ctx.Provider>;
}

export function useTheme() {
  const value = useContext(Ctx);
  if (!value) throw new Error('useTheme requires ThemeProvider');
  return value;
}
