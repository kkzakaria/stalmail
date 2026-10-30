import { describe, expect, it } from 'vitest';
import { formatRoute, parseRoute, withThread, type Route } from './route';

const roundTrip = (r: Route) => {
  const u = new URL(formatRoute(r), 'https://m');
  return parseRoute(u.pathname, u.search);
};

describe('routes (spec §7.1)', () => {
  it.each<[string, string, Route]>([
    ['/mail/inbox', '', { name: 'folder', folder: 'inbox' }],
    ['/mail/archive/T1', '', { name: 'folder', folder: 'archive', threadId: 'T1' }],
    ['/mail/starred', '', { name: 'folder', folder: 'starred' }],
    ['/label/Mb%2F1/T2', '', { name: 'label', id: 'Mb/1', threadId: 'T2' }],
    ['/search', '?q=devis+projet&thread=T3', { name: 'search', q: 'devis projet', threadId: 'T3' }],
    ['/settings/appearance', '', { name: 'settings', section: 'appearance' }],
    ['/help', '', { name: 'help' }],
    ['/contacts', '', { name: 'contacts', tab: 'contacts' }],
    ['/contacts/c1', '', { name: 'contacts', tab: 'contacts', id: 'c1' }],
    ['/contacts/groups', '', { name: 'contacts', tab: 'groups' }],
    ['/contacts/groups/abc', '', { name: 'contacts', tab: 'groups', id: 'abc' }],
  ])('%s%s', (path, search, route) => {
    expect(parseRoute(path, search)).toEqual(route);
    expect(roundTrip(route)).toEqual(route);
  });

  it.each(['/', '/mail', '/mail/snoozed', '/inconnu'])('%s → réception', (path) => {
    expect(parseRoute(path)).toEqual({ name: 'folder', folder: 'inbox' });
  });

  it('withThread : ouvre/ferme un fil sur les routes de liste, ignore réglages et aide', () => {
    expect(withThread({ name: 'folder', folder: 'inbox' }, 'T')).toEqual({ name: 'folder', folder: 'inbox', threadId: 'T' });
    expect(withThread({ name: 'search', q: 'x', threadId: 'T' }, undefined)).toEqual({ name: 'search', q: 'x' });
    expect(withThread({ name: 'help' }, 'T')).toEqual({ name: 'help' });
  });

  it('URLs mal encodées ne plantent pas', () => {
    expect(parseRoute('/label/%')).toEqual({ name: 'label', id: '%' });
    expect(parseRoute('/mail/inbox/%E0%A4%A')).toEqual({ name: 'folder', folder: 'inbox', threadId: '%E0%A4%A' });
  });
});
