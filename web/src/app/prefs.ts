// Préférences de cet appareil (spec §7.4 : apparence, notifications, confidentialité ; localStorage).
// Une seule source partagée : Réglages, lecteur et notifications lisent les mêmes valeurs.
import { useSyncExternalStore } from 'react';

export const ACCENTS = ['#2a6fdb', '#1f8a5b', '#d97757', '#7a5ae0', '#c2417a'];
export const DENSITIES = ['compact', 'regular', 'comfy'] as const;
export type Density = (typeof DENSITIES)[number];
export const LIST_WIDTH = { min: 320, max: 460, step: 4 };

export interface Prefs {
  accent: string;
  density: Density;
  listWidth: number;
  blockImages: boolean; // images distantes bloquées à l'ouverture (spec §7.2)
  notify: boolean; // notification système à l'arrivée d'un message
  sound: boolean;
}

export const DEFAULT_PREFS: Prefs = { accent: ACCENTS[0], density: 'regular', listWidth: 392, blockImages: true, notify: false, sound: false };
const KEY = 'stalmail.prefs';

// Valeurs relues du stockage : tout ce qui n'est pas reconnu retombe sur le défaut.
export function sanitizePrefs(raw: unknown): Prefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const bool = (k: keyof Prefs) => (typeof r[k] === 'boolean' ? (r[k] as boolean) : (DEFAULT_PREFS[k] as boolean));
  const w = Number(r.listWidth);
  return {
    accent: ACCENTS.includes(r.accent as string) ? (r.accent as string) : DEFAULT_PREFS.accent,
    density: (DENSITIES as readonly unknown[]).includes(r.density) ? (r.density as Density) : DEFAULT_PREFS.density,
    listWidth: Number.isFinite(w) ? Math.min(LIST_WIDTH.max, Math.max(LIST_WIDTH.min, Math.round(w))) : DEFAULT_PREFS.listWidth,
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

function subscribe(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export const usePrefs = () => useSyncExternalStore(subscribe, getPrefs);

const ROW_PAD: Record<Density, string> = { compact: '7px', regular: '9px', comfy: '13px' };

export function applyAppearance(p: Prefs) {
  const s = document.documentElement.style;
  s.setProperty('--accent', p.accent);
  s.setProperty('--row-pad-y', ROW_PAD[p.density]);
  s.setProperty('--list-w', `${p.listWidth}px`);
}
