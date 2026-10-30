import { describe, expect, it } from 'vitest';
import { looksLikeCsv, parseGoogleCsv } from './gcsv';

const cur = [
  'First Name,Middle Name,Last Name,Organization Name,Organization Title,Notes,Labels,E-mail 1 - Label,E-mail 1 - Value,Phone 1 - Label,Phone 1 - Value,Address 1 - Label,Address 1 - Formatted,Address 1 - Street,Address 1 - City,Address 1 - Region,Address 1 - Postal Code,Address 1 - Country',
  'Amélie,,Roux,Acme,CTO,"a, b\n""c""",* myContacts ::: Famille,Work,a@x.fr ::: b@x.fr,Mobile,+33 6 00,Home,"12 rue Neuve\n69001 Lyon",12 rue Neuve,Lyon,,69001,France',
  ',,,,,,,,,,,,,,,,,',
  'Sans,,Courriel,,,,,,,,,,,,,,,',
].join('\r\n');
const old = [
  'Name,Given Name,Additional Name,Family Name,Group Membership,E-mail 1 - Type,E-mail 1 - Value,Phone 1 - Type,Phone 1 - Value,Organization 1 - Name,Organization 1 - Title',
  'Amélie Roux,Amélie,,Roux,* myContacts ::: Famille,* Work,a@x.fr,Mobile,+33 6 00,Acme,CTO',
].join('\n');

describe('parseGoogleCsv : robustesse', () => {
  it('guillemet isolé ne mange pas la suite ; favori ignoré', () => {
    const r = parseGoogleCsv('First Name,Notes,Labels,E-mail 1 - Value\nA,bad "quote,favorite ::: Famille,a@x.fr\nB,,,b@x.fr\nC,,,c@x.fr');
    expect(r.map((c) => Object.values(c.emails!)[0].address)).toEqual(['a@x.fr', 'b@x.fr', 'c@x.fr']);
    expect(r[0].keywords).toEqual({ Famille: true });
  });
});

describe('parseGoogleCsv', () => {
  const [a, b, ...rest] = parseGoogleCsv('\uFEFF' + cur);
  it('format actuel', () => {
    expect(rest).toEqual([]);
    expect(a.name).toEqual({ full: 'Amélie Roux', components: [{ kind: 'given', value: 'Amélie' }, { kind: 'surname', value: 'Roux' }] });
    expect(a.notes!.n1.note).toBe('a, b\n"c"');
    expect(Object.values(a.emails!).map((e) => e.address)).toEqual(['a@x.fr', 'b@x.fr']);
    expect(Object.values(a.emails!)[0].contexts).toEqual({ work: true });
    expect(a.keywords).toEqual({ '* myContacts': true, Famille: true });
    expect(Object.values(a.phones!)[0]).toEqual({ number: '+33 6 00', features: { mobile: true } });
    expect(Object.values(a.addresses!)[0].components).toHaveLength(4);
    expect(a.organizations).toEqual({ o1: { name: 'Acme' } });
    expect(b.name?.full).toBe('Sans Courriel');
  });
  it('ancien format équivalent', () => {
    const [o] = parseGoogleCsv(old);
    expect(o.keywords).toEqual(a.keywords);
    expect(Object.values(o.emails!)[0]).toEqual({ address: 'a@x.fr', contexts: { work: true } });
    expect(o.name?.full).toBe('Amélie Roux');
    expect(o.organizations).toEqual(a.organizations);
    expect(o.titles).toEqual({ t1: { name: 'CTO' } });
  });
  it('looksLikeCsv', () => {
    expect(looksLikeCsv('x.csv', '')).toBe(true);
    expect(looksLikeCsv('x.vcf', 'BEGIN:VCARD')).toBe(false);
    expect(looksLikeCsv('export', '\uFEFFBEGIN:VCARD\n')).toBe(false);
    expect(looksLikeCsv('export', 'Name,Given Name')).toBe(true);
  });
});
