import { describe, expect, it } from 'vitest';
import { exactRecent, recentCalls, suggestedContacts, type RecentMail } from './contactMail';
import type { Card } from './contacts';

const c = (email: string, sent: number, received = 0) => ({ email, name: '', sent, received });
const card = { id: '1', uid: 'u', addressBookIds: {}, emails: { e: { address: 'Known@x.fr' } } } as Card;

describe('suggestedContacts', () => {
  it('seuil 2, tri décroissant, exclut carnet, moi et automatiques', () => {
    const r = suggestedContacts([
      c('one@x.fr', 1), c('two@x.fr', 1, 1), c('five@x.fr', 3, 2), c('known@x.fr', 9), c('ME@x.fr', 9),
      c('no-reply@x.fr', 9), c('noreply@x.fr', 9), c('mailer-daemon@x.fr', 9), c('postmaster@x.fr', 9), c('notifications@x.fr', 9), c('newsletter@x.fr', 9),
    ], [card], 'me@x.fr');
    expect(r.map((x) => x.email)).toEqual(['five@x.fr', 'two@x.fr']);
  });
});

describe('recentCalls', () => {
  it('OR from/to, tri récent, fils réduits, marge de 20, puis LIST_PROPS + cc', () => {
    const [q, g] = recentCalls(['a@x.fr', 'b@x.fr']);
    expect(q[0]).toBe('Email/query');
    expect(q[1]).toMatchObject({
      filter: { operator: 'OR', conditions: [{ from: 'a@x.fr' }, { to: 'a@x.fr' }, { from: 'b@x.fr' }, { to: 'b@x.fr' }] },
      sort: [{ property: 'receivedAt', isAscending: false }], collapseThreads: true, limit: 20,
    });
    expect(g[0]).toBe('Email/get');
    expect((g[1] as any).properties).toContain('threadId');
    expect((g[1] as any).properties).toContain('cc');
  });
});

describe('exactRecent', () => {
  const m = (id: string, from: string, to: string[] = [], cc: string[] = []): RecentMail =>
    ({ id, threadId: id, subject: id, preview: '', receivedAt: '', keywords: {}, from: [{ email: from }], to: to.map((email) => ({ email })), cc: cc.map((email) => ({ email })) });
  it('adresse exacte seulement (« ann@x.fr » ne garde pas « joann@x.fr »), casse ignorée, copie comprise, 5 au plus', () => {
    const list = [m('1', 'joann@x.fr'), m('2', 'Ann@X.fr'), m('3', 'me@y.fr', ['joann@x.fr']), m('4', 'me@y.fr', [], ['ann@x.fr']),
      ...['5', '6', '7', '8', '9'].map((i) => m(i, 'me@y.fr', ['ann@x.fr']))];
    expect(exactRecent(list, ['ann@x.fr']).map((x) => x.id)).toEqual(['2', '4', '5', '6', '7']);
  });
});
