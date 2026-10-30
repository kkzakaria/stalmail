import { describe, expect, it } from 'vitest';
import { parseVcf, toVcf } from './vcard';
import type { Card } from './contacts';

const vcf = [
  'BEGIN:VCARD', 'VERSION:3.0', 'FN:Amélie Ro', ' ux', 'N:Roux;Amélie;;;', 'item1.EMAIL;TYPE=INTERNET;TYPE=WORK:amelie@x.fr', 'item1.X-ABLabel:Pro',
  'TEL;TYPE=CELL:+33 6 00 00 00 00', 'ADR;TYPE=HOME:;;12 rue Neuve;Lyon;;69001;France', 'ORG:Acme;Dépt', 'TITLE:CTO',
  'NOTE:a\\, b\\nc', 'CATEGORIES:Famille,myContacts', 'PHOTO;ENCODING=b;TYPE=JPEG:AAAA', 'END:VCARD',
  'BEGIN:VCARD', 'VERSION:3.0', 'FN:Bob', 'EMAIL:bob@x.fr', 'END:VCARD',
  'BEGIN:VCARD', 'VERSION:3.0', 'NOTE:orpheline', 'END:VCARD',
  'BEGIN:VCARD', 'VERSION:3.0', 'item1.TEL:06 01', 'item1.X-ABLabel:Maison', 'CATEGORIES:myContacts', 'END:VCARD',
].join('\r\n');

describe('parseVcf', () => {
  const [a, b, tel, ...rest] = parseVcf('\uFEFF' + vcf);
  it('cartes valides seulement, lignes dépliées, item1. ignoré', () => {
    expect(rest).toEqual([]);
    expect(Object.values(tel.phones!)).toEqual([{ number: '06 01' }]); // sans nom ni e-mail : gardée pour son numéro
    expect(a.name?.full).toBe('Amélie Roux');
    expect(Object.values(a.emails!)).toEqual([{ address: 'amelie@x.fr', contexts: { work: true } }]);
    expect(b.name?.full).toBe('Bob');
    expect(a.uid).toMatch(/^urn:uuid:/);
  });
  it('téléphone, adresse, org, titre, note, catégories', () => {
    expect(Object.values(a.phones!)[0]).toEqual({ number: '+33 6 00 00 00 00', features: { mobile: true } });
    expect(Object.values(a.addresses!)[0]).toEqual({ contexts: { private: true }, components: [
      { kind: 'name', value: '12 rue Neuve' }, { kind: 'locality', value: 'Lyon' }, { kind: 'postcode', value: '69001' }, { kind: 'country', value: 'France' }] });
    expect(a.organizations).toEqual({ o1: { name: 'Acme' } });
    expect(a.titles).toEqual({ t1: { name: 'CTO' } });
    expect(a.notes!.n1.note).toBe('a, b\nc');
    expect(a.keywords).toEqual({ Famille: true, myContacts: true });
    expect(a.media).toBeUndefined();
  });
  it('LF seuls acceptés', () => expect(parseVcf('BEGIN:VCARD\nFN:X\nEND:VCARD\n')).toHaveLength(1));
});

describe('toVcf', () => {
  it('aller-retour, groupes en CATEGORIES, sans favori', () => {
    const [a] = parseVcf(vcf);
    const card: Card = { ...a, id: '1', addressBookIds: { b: true }, keywords: { ...a.keywords, favorite: true } };
    const g: Card = { id: '2', uid: 'g', kind: 'group', addressBookIds: { b: true }, name: { full: 'Collègues, proches' }, members: { [a.uid]: true } };
    const out = toVcf([card, g], [card, g]);
    expect(out).toContain('\r\n');
    expect(out).not.toMatch(/favorite/);
    expect(out).toContain('Collègues\\, proches');
    const [r] = parseVcf(out);
    expect(r.name?.full).toBe('Amélie Roux');
    expect(r.emails && Object.values(r.emails)).toEqual(Object.values(a.emails!));
    expect(Object.values(r.phones!)).toEqual(Object.values(a.phones!));
    expect(Object.values(r.addresses!)).toEqual(Object.values(a.addresses!));
    expect(r.notes!.n1.note).toBe('a, b\nc');
    expect(r.keywords).toEqual({ Famille: true, myContacts: true, 'Collègues, proches': true });
    expect(parseVcf(out)).toHaveLength(1);
  });
});

describe('parseVcf : robustesse', () => {
  it('échappements \\n \\; et N', () => {
    const [c] = parseVcf('BEGIN:VCARD\nFN:X\nN:Ro\\;ux;Al;;;\nNOTE:x\\ny\\;z\nNOTE:suite\nEND:VCARD');
    expect(c.notes!.n1.note).toBe('x\ny;z\nsuite');
    expect(c.name!.components![0].value).toBe('Ro;ux');
  });
  it('favori jamais importé', () => expect(parseVcf('BEGIN:VCARD\nFN:X\nCATEGORIES:favorite,Famille\nEND:VCARD')[0].keywords).toEqual({ Famille: true }));
  it('carte tronquée ou BEGIN sans END conservées', () => {
    const r = parseVcf('BEGIN:VCARD\nFN:A\nEMAIL:a@x.fr\nBEGIN:VCARD\nFN:B\nEMAIL:b@x.fr');
    expect(r.map((c) => c.name?.full)).toEqual(['A', 'B']);
    expect(Object.values(r[1].emails!)[0].address).toBe('b@x.fr');
  });
  it('export : \\r isolé et contrôles neutralisés (pas d\'injection)', () => {
    const c: Card = { id: '1', uid: 'u', addressBookIds: {}, name: { full: 'X' }, notes: { n: { note: 'a\rEMAIL:evil@x.fr\u0001' } } };
    const out = toVcf([c], [c]);
    expect(out).not.toMatch(/^EMAIL/m);
    const [r] = parseVcf(out);
    expect(r.emails).toBeUndefined();
    expect(r.notes!.n1.note).toBe('a\nEMAIL:evil@x.fr');
  });
});
