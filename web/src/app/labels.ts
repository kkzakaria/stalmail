// Étiquettes (spec §6) : boîtes sans rôle ; couleur = hash(nom), surchargeable sur cet appareil.
import type { Mailbox } from '../jmap/mail';
import { colorFor, type Label } from '../ui/bits';

const KEY = 'stalmail.labelColors';

export function loadLabelColors(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

export function saveLabelColor(colors: Record<string, string>, id: string, color: string) {
  const next = { ...colors, [id]: color };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // stockage indisponible : couleur gardée pour cette session
  }
  return next;
}

export const labelsOf = (mailboxes: Mailbox[], colors: Record<string, string>): Label[] =>
  mailboxes
    .filter((m) => !m.role)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'fr'))
    .map((m) => ({ id: m.id, name: m.name, color: colors[m.id] ?? colorFor(m.name) }));
