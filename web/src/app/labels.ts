// Étiquettes (spec §6) : boîtes sans rôle ; couleur = hash(nom), surchargeable sur cet appareil.
import type { Mailbox } from '../jmap/mail';
import { colorFor, type Label } from '../ui/bits';

const KEY = 'stalmail.labelColors';
// Une table par compte : les identifiants de boîtes se recoupent d'un compte à l'autre. Compte principal : clé historique.
const keyOf = (scope?: string) => (scope ? `${KEY}.${scope}` : KEY);

export function loadLabelColors(scope?: string): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(keyOf(scope)) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

function store(next: Record<string, string>, scope?: string) {
  try {
    localStorage.setItem(keyOf(scope), JSON.stringify(next));
  } catch {
    // stockage indisponible : couleurs gardées pour cette session
  }
  return next;
}

export const saveLabelColor = (colors: Record<string, string>, id: string, color: string, scope?: string) => store({ ...colors, [id]: color }, scope);

// Étiquette supprimée : sa couleur ne doit pas revenir sur une future boîte du même identifiant.
export function removeLabelColor(colors: Record<string, string>, id: string, scope?: string) {
  const { [id]: _, ...rest } = colors;
  return store(rest, scope);
}

export const labelsOf = (mailboxes: Mailbox[], colors: Record<string, string>): Label[] =>
  mailboxes
    .filter((m) => !m.role)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'fr'))
    .map((m) => ({ id: m.id, name: m.name, color: colors[m.id] ?? colorFor(m.name) }));
