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

  it('doublon signalé sur toute adresse d’un autre contact, au moins un e-mail', () => {
    const other: Card = { id: 'c2', uid: 'u2', addressBookIds: {}, name: { full: 'Paul' }, emails: { a: { address: 'z@x.fr' }, b: { address: 'B@X.fr' } } };
    const f = { ...fieldsOf({ uid: 'n' }, []), name: 'X', emails: [{ key: '', value: 'ok@x.fr' }, { key: '', value: 'b@x.fr' }] };
    expect(validate(f, [card, other], 'c1').email).toEqual({ i: 1, msg: 'Déjà enregistrée pour Paul' });
    expect(validate({ ...f, emails: [{ key: '', value: ' ' }] }, [], undefined).email?.msg).toBe('Au moins une adresse e-mail');
  });

  it('adresse saisie deux fois dans le même formulaire : signalée', () => {
    const f = { ...fieldsOf({ uid: 'n' }, []), name: 'X', emails: [{ key: '', value: 'a@x.fr' }, { key: '', value: 'A@x.fr ' }] };
    expect(validate(f, [], undefined).email).toEqual({ i: 1, msg: 'Adresse saisie deux fois' });
  });
});
