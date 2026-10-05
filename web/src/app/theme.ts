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

export function applyTheme(theme: Theme, persist = false) {
  document.documentElement.setAttribute('data-theme', theme);
  if (!persist) return;
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // stockage indisponible : thème appliqué pour cette session seulement
  }
}
