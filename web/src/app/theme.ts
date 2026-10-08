// Thème clair/sombre (spec §7.4 : apparence propre à chaque appareil, localStorage).
export type Theme = 'light' | 'dark';
const KEY = 'stalmail.theme';

export function getTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch {
    // stockage indisponible : préférence du système
  }
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

// Couleur de la barre du système (PWA installée, navigateur mobile) : fond de l'application dans le thème choisi.
const THEME_COLOR: Record<Theme, string> = { light: '#f6f6f4', dark: '#0e0f12' };

export function applyTheme(theme: Theme, persist = false) {
  document.documentElement.setAttribute('data-theme', theme);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', THEME_COLOR[theme]));
  if (!persist) return;
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // stockage indisponible : thème appliqué pour cette session seulement
  }
}
