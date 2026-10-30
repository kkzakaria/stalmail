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

// Export « CSV Outlook » de Google Contacts : en-têtes réels, données fictives.
const OUTLOOK_HEAD = "First Name,Middle Name,Last Name,Title,Suffix,Web Page,Birthday,Anniversary,Notes,E-mail Address,E-mail 2 Address,E-mail 3 Address,Primary Phone,Home Phone,Home Phone 2,Mobile Phone,Pager,Home Fax,Home Address,Home Street,Home Street 2,Home Street 3,Home Address PO Box,Home City,Home State,Home Postal Code,Home Country,Spouse,Children,Manager's Name,Assistant's Name,Referred By,Company Main Phone,Business Phone,Business Phone 2,Business Fax,Assistant's Phone,Company,Job Title,Department,Business Address,Business Street,Business Street 2,Business Street 3,Business Address PO Box,Business City,Business State,Business Postal Code,Business Country,Other Phone,Other Fax,Other Address,Other Street,Other Street 2,Other Street 3,Other Address PO Box,Other City,Other State,Other Postal Code,Other Country,Callback,Car Phone,ISDN,Radio Phone,TTY/TDD Phone,Telex,Categories";
const outlookRow = (v: Record<string, string>) => OUTLOOK_HEAD.split(',').map((h) => (v[h] ?? '').includes(',') || (v[h] ?? '').includes('\n') ? `"${v[h]}"` : v[h] ?? '').join(',');

describe('parseGoogleCsv : CSV Outlook', () => {
  const text = [OUTLOOK_HEAD,
    outlookRow({ 'First Name': 'Léa', 'Middle Name': 'M', 'Last Name': 'Durand', Title: 'Dr', Suffix: 'Jr', Notes: 'ligne 1\nligne 2', 'E-mail Address': 'lea@x.fr', 'E-mail 2 Address': 'lea2@x.fr',
      'Primary Phone': '01 00', 'Home Phone': '02 00', 'Mobile Phone': '+33 6 00', 'Business Phone': '03 00', 'Business Fax': '04 00', 'Other Phone': '05 00', 'Car Phone': '06 00',
      'Home Street': '1 rue A', 'Home Street 2': 'Bât. B', 'Home City': 'Lyon', 'Home Postal Code': '69001', 'Home Country': 'France',
      'Business Street': '2 av. C', 'Business City': 'Paris', 'Other Address': '3 place D, Nantes',
      Company: 'Acme', 'Job Title': 'CTO', Categories: "Importés le 01/01/2020;Famille;Copiés depuis l'appareil TEST-0000;myContacts" }),
    outlookRow({ 'First Name': 'Tel', 'Mobile Phone': '07 00', Categories: 'myContacts' }),
    outlookRow({ 'Mobile Phone': '08 00' }),
    outlookRow({ Categories: 'myContacts' }),
  ].join('\r\n');
  const [a, b, c, ...rest] = parseGoogleCsv(text);
  it('nom, notes, e-mails, entreprise, fonction, catégories', () => {
    expect(rest).toEqual([]); // ligne sans nom, e-mail ni téléphone
    expect(a.name).toEqual({ full: 'Léa M Durand', components: [{ kind: 'title', value: 'Dr' }, { kind: 'given', value: 'Léa' }, { kind: 'given2', value: 'M' }, { kind: 'surname', value: 'Durand' }, { kind: 'generation', value: 'Jr' }] });
    expect(a.notes!.n1.note).toBe('ligne 1\nligne 2');
    expect(Object.values(a.emails!).map((e) => e.address)).toEqual(['lea@x.fr', 'lea2@x.fr']);
    expect(a.organizations).toEqual({ o1: { name: 'Acme' } });
    expect(a.titles).toEqual({ t1: { name: 'CTO' } });
    expect(Object.keys(a.keywords!)).toEqual(['Importés le 01/01/2020', 'Famille', "Copiés depuis l'appareil TEST-0000", 'myContacts']);
  });
  it('téléphones avec leurs contextes', () => {
    expect(Object.values(a.phones!)).toEqual([
      { number: '01 00' }, { number: '02 00', contexts: { private: true } }, { number: '+33 6 00', features: { mobile: true } },
      { number: '03 00', contexts: { work: true } }, { number: '04 00', contexts: { work: true }, features: { fax: true } }, { number: '05 00' }, { number: '06 00' },
    ]);
  });
  it('adresses domicile, travail, autre', () => {
    expect(Object.values(a.addresses!)).toEqual([
      { contexts: { private: true }, components: [{ kind: 'name', value: '1 rue A, Bât. B' }, { kind: 'locality', value: 'Lyon' }, { kind: 'postcode', value: '69001' }, { kind: 'country', value: 'France' }] },
      { contexts: { work: true }, components: [{ kind: 'name', value: '2 av. C' }, { kind: 'locality', value: 'Paris' }] },
      { full: '3 place D, Nantes' },
    ]);
  });
  it('contact sans e-mail gardé ; sans nom mais avec numéro gardé', () => {
    expect(b).toMatchObject({ name: { full: 'Tel' }, phones: { [Object.keys(b.phones!)[0]]: { number: '07 00', features: { mobile: true } } } });
    expect(b.emails).toBeUndefined();
    expect(c.name).toBeUndefined();
    expect(Object.values(c.phones!)[0].number).toBe('08 00');
  });
});

describe('parseGoogleCsv : CSV Outlook, débordement dans les notes', () => {
  it('« Téléphone (…) » et « Adresse (…) » repris ; le reste reste en note', () => {
    const note = 'vraie note\n\nTéléphone (Mobile): 06 11\nTéléphone: 01 22\nPhone (Work): 03 33\nAdresse (Domicile): 1 rue A\n69001 Lyon\n';
    const [c] = parseGoogleCsv([OUTLOOK_HEAD, outlookRow({ 'First Name': 'N', Notes: note })].join('\n'));
    expect(Object.values(c.phones!)).toEqual([{ number: '06 11', features: { mobile: true } }, { number: '01 22' }, { number: '03 33', contexts: { work: true } }]);
    expect(Object.values(c.addresses!)).toEqual([{ full: '1 rue A\n69001 Lyon', contexts: { private: true } }]);
    expect(c.notes).toEqual({ n1: { note: 'vraie note' } });
    const [d] = parseGoogleCsv([OUTLOOK_HEAD, outlookRow({ 'First Name': 'N', Notes: 'Téléphone (Mobile): 06 11\n' })].join('\n'));
    expect(d.notes).toBeUndefined();
  });
  const notes = (note: string) => parseGoogleCsv([OUTLOOK_HEAD, outlookRow({ 'First Name': 'N', Notes: note })].join('\n'))[0];
  it('vraie note : « Téléphone : » suivi de texte, valeur vide, espace avant les deux-points → gardés', () => {
    const note = 'Téléphone : ne répond pas le matin\nTéléphone: le soir seulement\nPhone:\nTéléphone (Mobile): 06 12 34 56 78';
    const c = notes(note);
    expect(Object.values(c.phones!).map((p) => p.number)).toEqual(['06 12 34 56 78']);
    expect(c.notes!.n1.note).toBe('Téléphone : ne répond pas le matin\nTéléphone: le soir seulement\nPhone:');
  });
  it('« Adresse » suivie d’une vraie note : rien n’est avalé', () => {
    const note = 'Adresse (Domicile): 3 rue B\nCode porte 1234\n\nAppeler avant de passer';
    const c = notes(note);
    expect(c.addresses).toBeUndefined();
    expect(c.notes!.n1.note).toBe(note);
  });
  it('« Adresse: » à valeur vide : ligne gardée, ligne suivante non avalée', () => {
    const c = notes('Adresse:\nchez Paul');
    expect(c.addresses).toBeUndefined();
    expect(c.notes!.n1.note).toBe('Adresse:\nchez Paul');
  });
  it('débordement en fin de note après une vraie note', () => {
    const c = notes('Vraie note\n\nTéléphone (Portable): 06 12 34 56 78\nAdresse (Maison): 1 rue A\n69001 Lyon\n');
    expect(Object.values(c.phones!)).toEqual([{ number: '06 12 34 56 78', features: { mobile: true } }]);
    expect(Object.values(c.addresses!)).toEqual([{ full: '1 rue A\n69001 Lyon', contexts: { private: true } }]);
    expect(c.notes!.n1.note).toBe('Vraie note');
  });
  it('« Téléphone: » au milieu d’une note (date) : reste dans la note', () => {
    const c = notes('Téléphone: 01/02/2023\nRappeler ensuite');
    expect(c.phones).toBeUndefined();
    expect(c.notes!.n1.note).toBe('Téléphone: 01/02/2023\nRappeler ensuite');
  });
  it('ligne « Téléphone » non numérique en fin de note : gardée, le débordement avant elle repris', () => {
    const c = notes('Vraie note\n\nTéléphone (Mobile): 06 12 34 56 78\nTéléphone (Mobile): *\n');
    expect(Object.values(c.phones!).map((p) => p.number)).toEqual(['06 12 34 56 78']);
    expect(c.notes!.n1.note).toBe('Vraie note\n\nTéléphone (Mobile): *');
  });
  it('libellés français : Portable, Bureau, Professionnel, Maison, Domicile', () => {
    const c = notes('Téléphone (Bureau): 01 00 00 00 01\nTéléphone (Professionnel): 01 00 00 00 02\nTéléphone (Maison): 01 00 00 00 03\n');
    expect(Object.values(c.phones!).map((p) => p.contexts)).toEqual([{ work: true }, { work: true }, { private: true }]);
  });
  it('CSV Google : les notes restent des notes', () => {
    const [c] = parseGoogleCsv('First Name,Notes\nN,Téléphone: 01');
    expect(c.notes).toEqual({ n1: { note: 'Téléphone: 01' } });
    expect(c.phones).toBeUndefined();
  });
});

it('CSV Google : cellule à plusieurs valeurs vides (« ::: » seul) ne donne pas « ::: » comme valeur', () => {
  const [c] = parseGoogleCsv('First Name,Address 1 - Street,Address 1 - City,Address 1 - Postal Code\nN,1 rue A ::: 2 rue B, ::: ,69001 ::: 75002');
  expect(Object.values(c.addresses!).map((a) => a.components)).toEqual([
    [{ kind: 'name', value: '1 rue A' }, { kind: 'postcode', value: '69001' }],
    [{ kind: 'name', value: '2 rue B' }, { kind: 'postcode', value: '75002' }],
  ]);
});
