// Suggestions de contacts (correspondants fréquents absents du carnet) et conversations récentes d'un contact.
import type { Invocation } from './client';
import type { Correspondent } from './contactStore';
import { emailsOf, type Card } from './contacts';
import { LIST_PROPS, type ListItem } from './mail';

export type RecentMail = Pick<ListItem, 'id' | 'threadId' | 'subject' | 'preview' | 'receivedAt' | 'keywords'>;

const AUTO = /noreply|no-reply|mailer-daemon|postmaster|notifications?@|newsletter/i;

export function suggestedContacts(correspondents: Correspondent[], cards: Card[], me: string): Correspondent[] {
  const known = new Set(cards.flatMap(emailsOf));
  const self = me.toLowerCase();
  return correspondents
    .filter((c) => c.sent + c.received >= 2 && c.email.toLowerCase() !== self && !known.has(c.email.toLowerCase()) && !AUTO.test(c.email))
    .sort((a, b) => b.sent + b.received - (a.sent + a.received));
}

// Cinq derniers fils échangés avec l'une des adresses (expéditeur ou destinataire), compte actif.
export function recentCalls(emails: string[]): Invocation[] {
  return [
    ['Email/query', { filter: { operator: 'OR', conditions: emails.flatMap((e) => [{ from: e }, { to: e }]) }, sort: [{ property: 'receivedAt', isAscending: false }], collapseThreads: true, limit: 5 }, 'q'],
    ['Email/get', { '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: LIST_PROPS }, 'g'],
  ];
}
