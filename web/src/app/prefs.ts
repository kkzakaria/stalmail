// Préférences de cet appareil (spec §7.4 : apparence, notifications, confidentialité ; localStorage).
// Une seule source partagée : Réglages, lecteur et notifications lisent les mêmes valeurs.
import { useSyncExternalStore } from 'react';

export const ACCENTS = ['#2a6fdb', '#1f8a5b', '#d97757', '#7a5ae0', '#c2417a'];
export const DENSITIES = ['compact', 'regular', 'comfy'] as const;
export type Density = (typeof DENSITIES)[number];
export const LIST_WIDTH = { min: 320, max: 460, step: 4 };
// Polices auto-hébergées (main.tsx : @fontsource-variable) ; familles de repli si un fichier manque.
export const FONTS = {
  onest: `'Onest Variable', 'Onest', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`,
  inter: `'Inter Tight Variable', 'Inter Tight', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`,
  newsreader: `'Newsreader Variable', 'Newsreader', Georgia, serif`,
  geist: `'Geist Mono Variable', 'Geist Mono', ui-monospace, monospace`,
} as const;
export type Font = keyof typeof FONTS;

export interface Prefs {
  accent: string;
  density: Density;
  listWidth: number;
  font: Font;
  blockImages: boolean; // images distantes bloquées à l'ouverture (spec §7.2)
  notify: boolean; // notification système à l'arrivée d'un message
  sound: boolean;
}

export const DEFAULT_PREFS: Prefs = { accent: ACCENTS[0], density: 'regular', listWidth: 392, font: 'onest', blockImages: true, notify: false, sound: false };
const KEY = 'stalmail.prefs';
// Le délai d'annulation d'envoi reste sous sa propre clé (« stalmail.sendDelay », app/useSend.ts) : antérieur à ce
// magasin, lu au moment de l'envoi et posé tel quel par les scénarios de test.

// Valeurs relues du stockage : tout ce qui n'est pas reconnu retombe sur le défaut.
export function sanitizePrefs(raw: unknown): Prefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const bool = (k: keyof Prefs) => (typeof r[k] === 'boolean' ? (r[k] as boolean) : (DEFAULT_PREFS[k] as boolean));
  const w = typeof r.listWidth === 'number' ? r.listWidth : NaN;
  return {
    accent: ACCENTS.includes(r.accent as string) ? (r.accent as string) : DEFAULT_PREFS.accent,
    density: (DENSITIES as readonly unknown[]).includes(r.density) ? (r.density as Density) : DEFAULT_PREFS.density,
    listWidth: Number.isFinite(w) ? Math.min(LIST_WIDTH.max, Math.max(LIST_WIDTH.min, Math.round(w))) : DEFAULT_PREFS.listWidth,
    font: typeof r.font === 'string' && Object.hasOwn(FONTS, r.font) ? (r.font as Font) : DEFAULT_PREFS.font,
    blockImages: bool('blockImages'),
    notify: bool('notify'),
    sound: bool('sound'),
  };
}

function read(): Prefs {
  try {
    return sanitizePrefs(JSON.parse(localStorage.getItem(KEY) ?? '{}'));
  } catch {
    return DEFAULT_PREFS; // stockage indisponible ou valeur illisible
  }
}

let current: Prefs | null = null;
const listeners = new Set<() => void>();

export const getPrefs = (): Prefs => (current ??= read());

export function setPrefs(patch: Partial<Prefs>) {
  current = sanitizePrefs({ ...getPrefs(), ...patch });
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // stockage indisponible : réglage gardé pour cette session
  }
  listeners.forEach((l) => l());
}

// Réglage changé dans un autre onglet : relu ici aussi (évènement « storage »).
function onStorage(e: StorageEvent) {
  if (e.key !== KEY) return;
  current = read();
  listeners.forEach((l) => l());
}

export function subscribePrefs(l: () => void) {
  if (!listeners.size) window.addEventListener('storage', onStorage);
  listeners.add(l);
  return () => {
    listeners.delete(l);
    if (!listeners.size) window.removeEventListener('storage', onStorage);
  };
}

export const usePrefs = () => useSyncExternalStore(subscribePrefs, getPrefs);

const ROW_PAD: Record<Density, string> = { compact: '7px', regular: '9px', comfy: '13px' };

export function applyAppearance(p: Prefs) {
  const s = document.documentElement.style;
  s.setProperty('--accent', p.accent);
  s.setProperty('--row-pad-y', ROW_PAD[p.density]);
  s.setProperty('--list-w', `${p.listWidth}px`);
  s.setProperty('--ui-font', FONTS[p.font]);
}
