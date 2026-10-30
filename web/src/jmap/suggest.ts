// Suggestions de destinataires : fonction pure sur le carnet et les correspondants.
import type { Address } from './mail';
import type { Card } from './contacts';
import type { Correspondent } from './contactStore';
import { emailsOf, fullName, isFavorite, isGroup, membersOf, norm } from './contacts';
import { parseRecipients } from './compose';

export interface Suggestion { kind: 'contact' | 'group' | 'recent'; key: string; name: string; email: string; favorite: boolean; members?: Address[] }

export function suggest(q: string, cards: Card[], correspondents: Correspondent[], exclude: string[], limit = 8): Suggestion[] {
  const terms = norm(q).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  // Chaque mot saisi : préfixe d'un mot du nom/adresse, ou sous-chaîne de l'adresse.
  const matches = (name: string, email: string) => {
    const words = norm(`${name} ${email}`).split(/[\s\-'.@_]+/);
    const addr = norm(email);
    return terms.every((t) => words.some((w) => w.startsWith(t)) || addr.includes(t));
  };
  const out = (favorite: boolean) => cards.filter((c) => !isGroup(c) && isFavorite(c) === favorite).flatMap((c): Suggestion[] =>
    emailsOf(c).filter((e) => !exclude.includes(e) && matches(fullName(c), e))
      .map((email) => ({ kind: 'contact', key: `contact:${c.id}:${email}`, name: fullName(c), email, favorite })));
  const groups = cards.filter((c) => isGroup(c) && matches(fullName(c), '')).flatMap((g): Suggestion[] => {
    const members = membersOf(g, cards).flatMap((m) => emailsOf(m)[0] ? [{ name: fullName(m), email: emailsOf(m)[0] }] : []);
    return members.length ? [{ kind: 'group', key: `group:${g.id}`, name: fullName(g), email: '', favorite: isFavorite(g), members }] : [];
  });
  const book = new Set(cards.flatMap(emailsOf));
  const recent = correspondents.filter((c) => c.sent > 0 && !book.has(c.email.toLowerCase()) && !exclude.includes(c.email.toLowerCase()) && matches(c.name, c.email))
    .sort((a, b) => b.sent - a.sent)
    .map((c): Suggestion => ({ kind: 'recent', key: `recent:${c.email}`, name: c.name, email: c.email, favorite: false }));
  return [...out(true), ...out(false), ...groups, ...recent].slice(0, limit);
}

// Entrée/Tab : suggestion retenue, ou null pour garder le texte tapé. Une adresse complète tapée n'est jamais remplacée
// par une suggestion qui ne fait que la contenir (ann@ → joann@), sauf choix explicite avec ↑/↓.
export function pick(text: string, list: Suggestion[], active: number, moved: boolean): Suggestion | null {
  const typed = parseRecipients(text).valid;
  if (moved || typed.length !== 1) return list[active];
  return list.find((s) => s.email.toLowerCase() === typed[0].email.toLowerCase()) ?? null;
}
