import { describe, expect, it } from 'vitest';
import type { Card } from '../../jmap/contacts';
import { cardPatch, fieldsOf, validate } from './ContactForm';

const card: Card = {
  id: 'c1', uid: 'u1', addressBookIds: { b: true }, name: { full: 'Amélie Roux' },
  emails: { e1: { address: 'a@x.fr', contexts: { work: true } }, e2: { address: 'b@x.fr' } },
  phones: { k2: { number: '01' } }, notes: { x: { note: 'garde' } }, organizations: { o1: { name: 'Atelier' }, o2: { name: 'Autre' } },
};

describe('formulaire de contact', () => {
  it('sans modification : patch vide', () => {
    expect(cardPatch(card, fieldsOf(card, []))).toEqual({});
  });

  it('seule la propriété modifiée part, clés d’origine gardées, nouvelles en n<index>', () => {
    const f = fieldsOf(card, []);
    f.emails = [f.emails[1], { key: '', value: 'c@x.fr' }];
    f.phones = [{ key: 'k2', value: '02' }];
    expect(cardPatch(card, f)).toEqual({ emails: { e2: { address: 'b@x.fr' }, n1: { address: 'c@x.fr' } }, phones: { k2: { number: '02' } } });
  });

  it('une nouvelle clé n’écrase pas une clé existante', () => {
    const c = { ...card, emails: { n0: { address: 'a@x.fr' }, n1: { address: 'b@x.fr' } } };
    const f = fieldsOf(c, []);
    f.emails = [f.emails[1], { key: '', value: 'c@x.fr' }];
    expect(cardPatch(c, f).emails).toEqual({ n1: { address: 'b@x.fr' }, n2: { address: 'c@x.fr' } });
  });

  it('entreprise : seule la première entrée change ; notes vidées → null', () => {
    const f = { ...fieldsOf(card, []), company: 'Nouveau', notes: '' };
    expect(cardPatch(card, f)).toEqual({ organizations: { o1: { name: 'Nouveau' }, o2: { name: 'Autre' } }, notes: null });
  });

  it('note modifiée : les autres notes et attributs de la note restent', () => {
    const c = { ...card, notes: { x: { note: 'garde', author: { name: 'A' } }, y: { note: 'autre' } } } as Card;
    expect(cardPatch(c, { ...fieldsOf(c, []), notes: 'neuve' }).notes).toEqual({ x: { note: 'neuve', author: { name: 'A' } }, y: { note: 'autre' } });
  });

  it('adresse sans texte affichable : ni montrée ni perdue', () => {
    const c = { ...card, addresses: { a1: { components: [] }, a2: { full: '1 rue' } } } as Card;
    const f = fieldsOf(c, []);
    expect(f.addresses).toEqual([{ key: 'a2', value: '1 rue' }]);
    expect(cardPatch(c, f)).toEqual({});
    expect(cardPatch(c, { ...f, addresses: [{ key: 'a2', value: '2 rue' }] }).addresses).toEqual({ a2: { full: '2 rue' }, a1: { components: [] } });
  });

  it('doublon signalé sur toute adresse d’un autre contact ; e-mail facultatif', () => {
    const other: Card = { id: 'c2', uid: 'u2', addressBookIds: {}, name: { full: 'Paul' }, emails: { a: { address: 'z@x.fr' }, b: { address: 'B@X.fr' } } };
    const f = { ...fieldsOf({ uid: 'n' }, []), name: 'X', emails: [{ key: '', value: 'ok@x.fr' }, { key: '', value: 'b@x.fr' }] };
    expect(validate(f, [card, other], 'c1').email).toEqual({ i: 1, msg: 'Déjà enregistrée pour Paul' });
    expect(validate({ ...f, emails: [{ key: '', value: ' ' }] }, [], undefined)).toEqual({ name: null, email: null, birthday: null });
  });

  it('création sans e-mail : ni emails vide ni null dans le patch', () => {
    const f = { ...fieldsOf({ uid: 'n' }, []), name: 'Tel', emails: [{ key: '', value: '' }], phones: [{ key: '', value: '06 00' }] };
    expect(cardPatch({ uid: 'n' }, f)).toEqual({ name: { full: 'Tel' }, phones: { n0: { number: '06 00' } } });
  });

  it('adresse saisie deux fois dans le même formulaire : signalée', () => {
    const f = { ...fieldsOf({ uid: 'n' }, []), name: 'X', emails: [{ key: '', value: 'a@x.fr' }, { key: '', value: 'A@x.fr ' }] };
    expect(validate(f, [], undefined).email).toEqual({ i: 1, msg: 'Adresse saisie deux fois' });
  });

  it('anniversaire : lu, modifié (mariage gardé), retiré ; date impossible signalée', () => {
    const c = { ...card, anniversaries: { k: { kind: 'birth', date: { year: 1990, month: 3, day: 14 } }, w: { kind: 'wedding', date: { month: 6, day: 20 } } } } as Card;
    const f = fieldsOf(c, []);
    expect(f.birthday).toEqual({ day: '14', month: '3', year: '1990' });
    expect(cardPatch(c, f)).toEqual({});
    expect(cardPatch(c, { ...f, birthday: { day: '14', month: '3', year: '' } }).anniversaries).toEqual({
      k: { '@type': 'Anniversary', kind: 'birth', date: { '@type': 'PartialDate', month: 3, day: 14 } }, w: { kind: 'wedding', date: { month: 6, day: 20 } },
    });
    expect(cardPatch(c, { ...f, birthday: { day: '', month: '', year: '' } }).anniversaries).toEqual({ w: { kind: 'wedding', date: { month: 6, day: 20 } } });
    expect(cardPatch({ uid: 'n' }, { ...fieldsOf({ uid: 'n' }, []), name: 'X' })).toEqual({ name: { full: 'X' } });
    const bad = (birthday: { day: string; month: string; year: string }) => validate({ ...f, birthday }, [], 'c1').birthday;
    expect(bad({ day: '30', month: '2', year: '' })).toBe('Date impossible');
    expect(bad({ day: '29', month: '2', year: '1990' })).toBe('Date impossible');
    expect(bad({ day: '14', month: '', year: '' })).toBe('Date impossible');
    expect(bad({ day: '14', month: '3', year: '19a' })).toBe('Date impossible');
    expect(bad({ day: '29', month: '2', year: '' })).toBeNull();
    expect(bad({ day: '', month: '', year: '' })).toBeNull();
  });
});
