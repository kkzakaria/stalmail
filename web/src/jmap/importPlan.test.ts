import { describe, expect, it } from 'vitest';
import type { Card, NewCard } from './contacts';
import { carryChoice, importCalls, planImport } from './importPlan';

const book = { b: true as const };
const ex = (id: string, p: Partial<Card> = {}): Card => ({ id, uid: `u-${id}`, addressBookIds: book, ...p });
const inc = (p: Partial<NewCard> = {}): NewCard => ({ uid: 'x', ...p });
const mail = (...a: string[]) => Object.fromEntries(a.map((address, i) => [`e${i}`, { address }]));
const anne = ex('1', { name: { full: 'Anne' }, emails: mail('anne@x.fr'), phones: { p: { number: '06 00' } } });

describe('planImport', () => {
  it('nouveau : ajouté avec un nouvel uid, sans keywords', () => {
    const p = planImport([inc({ name: { full: 'Bob' }, emails: mail('bob@x.fr'), keywords: { Famille: true } })], [anne]);
    expect(p.added).toHaveLength(1);
    expect(p.added[0].uid).toMatch(/^urn:uuid:/);
    expect(p.added[0].keywords).toBeUndefined();
    expect(p.updated).toEqual([]);
  });

  it('identique → same', () => {
    const p = planImport([inc({ name: { full: 'Anne' }, emails: mail('ANNE@x.fr'), phones: { q: { number: '0600' } } })], [anne]);
    expect(p).toMatchObject({ added: [], updated: [], same: 1 });
  });

  it('même e-mail + nouveau téléphone → updated, patch avec ancien et nouveau', () => {
    const p = planImport([inc({ emails: mail('anne@x.fr'), phones: { p: { number: '07 11' } } })], [anne]);
    expect(p.updated).toHaveLength(1);
    const u = p.updated[0];
    expect(u).toMatchObject({ id: '1', name: 'Anne', gains: [{ field: 'phones', values: ['07 11'] }] });
    expect(Object.values(u.patch.phones!).map((x) => x.number)).toEqual(['06 00', '07 11']);
    expect(u.patch.phones!.p.number).toBe('06 00'); // clé d'origine gardée
  });

  it('nom différent déjà rempli → same, nom inchangé', () => {
    const p = planImport([inc({ name: { full: 'Annie' }, emails: mail('anne@x.fr') })], [anne]);
    expect(p.same).toBe(1);
    expect(p.updated).toEqual([]);
  });

  it('entreprise vide remplie (et nom vide rempli), entrées existantes gardées', () => {
    const e = ex('2', { emails: mail('c@x.fr'), organizations: { o: { name: '', units: [{ name: 'R&D' }] } as never } });
    const p = planImport([inc({ name: { full: 'Carl' }, emails: mail('c@x.fr'), organizations: { o1: { name: 'Acme' } }, titles: { t1: { name: 'CTO' } } })], [e]);
    expect(p.updated[0].patch).toEqual({
      name: { full: 'Carl' }, organizations: { o: { name: '', units: [{ name: 'R&D' }] }, i1: { name: 'Acme' } }, titles: { i1: { name: 'CTO' } },
    });
    expect(p.updated[0].gains.map((g) => g.field)).toEqual(['name', 'organizations', 'titles']);
  });

  it('entreprise déjà remplie → gardée, pas de gain', () => {
    const e = ex('2', { emails: mail('c@x.fr'), organizations: { o: { name: 'Initech' } } });
    expect(planImport([inc({ emails: mail('c@x.fr'), organizations: { o1: { name: 'Acme' } } })], [e]).same).toBe(1);
  });

  it('plusieurs entrées pour le même contact → une seule mise à jour avec tous les gains', () => {
    const a = ex('1', { name: { full: 'Anne' }, emails: mail('anne@x.fr', 'anne2@x.fr', 'anne3@x.fr'), phones: { p: { number: '06 00' } } });
    const p = planImport([
      inc({ emails: mail('anne@x.fr'), phones: { p: { number: '07 11' } } }),
      inc({ emails: mail('anne2@x.fr'), phones: { p: { number: '07 22' }, q: { number: '0711' } }, organizations: { o: { name: 'Acme' } } }),
      inc({ emails: mail('anne3@x.fr') }),
    ], [a]);
    expect(p.updated).toHaveLength(1);
    expect(p.updated[0].gains).toEqual([{ field: 'phones', values: ['07 11', '07 22'] }, { field: 'organizations', values: ['Acme'] }]);
    expect(Object.values(p.updated[0].patch.phones!).map((x) => x.number)).toEqual(['06 00', '07 11', '07 22']);
    expect(p.updated[0].patch.organizations).toEqual({ i1: { name: 'Acme' } });
    expect(p.same).toBe(1);
    expect(importCalls(p, new Set(['1']), [a]).update['1']).toBe(p.updated[0].patch);
  });

  it('e-mail avec espaces rapproché ; e-mail vide sans téléphone → ignoré', () => {
    const p = planImport([inc({ emails: mail(' Anne@x.fr ') }), inc({ emails: mail(' ') })], [anne]);
    expect(p).toMatchObject({ same: 1, noEmailNoPhone: 1, added: [] });
  });

  it('adresses enregistrées sans espaces (nouveau et complément), vides retirées', () => {
    const p = planImport([inc({ emails: mail('anne@x.fr', ' a2@x.fr ') }), inc({ name: { full: 'Bob' }, emails: mail(' bob@x.fr ', ' ') })], [anne]);
    expect(Object.values(p.updated[0].patch.emails!).map((x) => x.address)).toEqual(['anne@x.fr', 'a2@x.fr']);
    expect(p.updated[0].gains).toEqual([{ field: 'emails', values: ['a2@x.fr'] }]);
    expect(Object.values(p.added[0].emails!).map((x) => x.address)).toEqual(['bob@x.fr']);
  });

  it('nom vide rempli par une entrée → nom à jour dans le récapitulatif', () => {
    const p = planImport([inc({ name: { full: 'Carl' }, emails: mail('c@x.fr') })], [ex('2', { emails: mail('c@x.fr') })]);
    expect(p.updated[0].name).toBe('Carl');
  });

  it('téléphone +33 (0)6 … = 06 …', () => {
    const e = ex('3', { emails: mail('d@x.fr'), phones: { p: { number: '06 12 34 56 78' } } });
    expect(planImport([inc({ emails: mail('d@x.fr'), phones: { p: { number: '+33 (0)6 12 34 56 78' } } })], [e]).same).toBe(1);
  });

  it('photo Gmail non reprise sur une carte créée', () => {
    const p = planImport([inc({ emails: mail('n@x.fr'), media: { m: { kind: 'photo', uri: 'https://g' } } })], []);
    expect(p.added[0].media).toBeUndefined();
  });

  it('+33 6 12 34 56 78 = 06 12 34 56 78 : pas de gain', () => {
    const e = ex('3', { emails: mail('d@x.fr'), phones: { p: { number: '06 12 34 56 78' } } });
    expect(planImport([inc({ emails: mail('d@x.fr'), phones: { p: { number: '+33 6 12 34 56 78' } } })], [e]).same).toBe(1);
  });

  it('adresse postale comparée sans casse ni accents', () => {
    const e = ex('4', { emails: mail('e@x.fr'), addresses: { a: { full: '12 Rue Évry' } } });
    expect(planImport([inc({ emails: mail('e@x.fr'), addresses: { a: { components: [{ kind: 'name', value: '12 rue evry' }] } } })], [e]).same).toBe(1);
  });

  it('adresse partagée par 2 entrées → 2 ambiguous shared', () => {
    const p = planImport([inc({ name: { full: 'A' }, emails: mail('s@x.fr') }), inc({ name: { full: 'B' }, emails: mail('S@x.fr', 'b@x.fr') })], []);
    expect(p.ambiguous).toEqual([{ name: 'A', emails: ['s@x.fr'], reason: 'shared' }, { name: 'B', emails: ['s@x.fr', 'b@x.fr'], reason: 'shared' }]);
    expect(p.added).toEqual([]);
  });

  it('e-mails sur 2 contacts → several', () => {
    const b = ex('5', { emails: mail('bob@x.fr') });
    const p = planImport([inc({ name: { full: 'AB' }, emails: mail('anne@x.fr', 'bob@x.fr') })], [anne, b]);
    expect(p.ambiguous).toEqual([{ name: 'AB', emails: ['anne@x.fr', 'bob@x.fr'], reason: 'several' }]);
    expect(p.updated).toEqual([]);
  });

  it('ni e-mail ni téléphone → ignoré (compté)', () => {
    const p = planImport([inc({ name: { full: 'Z' }, phones: { p: { number: ' - ' } } })], []);
    expect(p).toMatchObject({ noEmailNoPhone: 1, added: [] });
  });

  it('sans e-mail, avec téléphone → nouveau', () => {
    const p = planImport([inc({ name: { full: 'Zoé' }, phones: { p: { number: '07 00 00 00 01' } } })], [anne]);
    expect(p).toMatchObject({ noEmailNoPhone: 0, same: 0, updated: [] });
    expect(p.added.map((c) => c.name?.full)).toEqual(['Zoé']);
  });

  it('sans e-mail commun : rapproché par téléphone (+33 = 0), complété', () => {
    const e = ex('7', { name: { full: 'Eve' }, phones: { p: { number: '06 12 34 56 78' } } });
    const p = planImport([inc({ name: { full: 'Eve G' }, emails: mail('eve@x.fr'), phones: { p: { number: '+33 (0)6 12 34 56 78' }, q: { number: '07 99' } } })], [e]);
    expect(p.added).toEqual([]);
    expect(p.updated).toHaveLength(1);
    expect(p.updated[0]).toMatchObject({ id: '7', gains: [{ field: 'emails', values: ['eve@x.fr'] }, { field: 'phones', values: ['07 99'] }] });
  });

  it('e-mail commun prioritaire sur le téléphone', () => {
    const e = ex('7', { name: { full: 'Eve' }, phones: { p: { number: '06 00 00 00 01' } } });
    const p = planImport([inc({ emails: mail('anne@x.fr'), phones: { p: { number: '06 00 00 00 01' } } })], [anne, e]);
    expect(p.ambiguous).toEqual([]);
    expect(p.updated.map((u) => u.id)).toEqual(['1']);
  });

  const tel = (name: string, number: string, p: Partial<NewCard> = {}) => inc({ name: { full: name }, phones: { p: { number } }, ...p });
  it('numéro partagé, noms différents (foyer) : importés séparément', () => {
    const q = planImport([tel('Awa K', '01 02 03 04 05'), tel('Yao K', '0102030405', { emails: mail('y@x.fr') })], []);
    expect(q.ambiguous).toEqual([]);
    expect(q.added.map((c) => c.name?.full)).toEqual(['Awa K', 'Yao K']);
  });

  it('numéro partagé, même nom (doublon Google) : mis à part', () => {
    const q = planImport([tel('Awa K', '01 02 03 04 05'), tel('awa  k', '+33 1 02 03 04 05'), tel('Yao K', '01 02 03 04 05')], []);
    expect(q.ambiguous).toEqual([
      { name: 'Awa K', emails: [], phones: ['01 02 03 04 05'], reason: 'shared' },
      { name: 'awa  k', emails: [], phones: ['+33 1 02 03 04 05'], reason: 'shared' },
    ]);
    expect(q.added.map((c) => c.name?.full)).toEqual(['Yao K']);
  });

  it('réimport du foyer : départagé par le nom, 0 nouveau, 0 ambigu', () => {
    const file = [tel('Awa K', '01 02 03 04 05'), tel('Yao K', '01 02 03 04 05', { phones: { p: { number: '01 02 03 04 05' }, q: { number: '07 07 07 07 07' } } })];
    const book = planImport(file, []).added.map((c, i) => ({ ...c, id: `h${i}`, addressBookIds: { b: true as const } }));
    expect(planImport(file, book)).toMatchObject({ added: [], updated: [], ambiguous: [], same: 2 });
  });

  it('plusieurs contacts par téléphone : nom unique → rapproché ; sinon mis à part', () => {
    const a = ex('a', { name: { full: 'Awa K' }, phones: { p: { number: '01 02 03 04 05' } } });
    const b = ex('b', { name: { full: 'Yao K' }, phones: { p: { number: '01 02 03 04 05' } } });
    expect(planImport([tel('Awa K', '0102030405', { emails: mail('awa@x.fr') })], [a, b]).updated.map((u) => u.id)).toEqual(['a']);
    expect(planImport([tel('Ama K', '0102030405')], [a, b]).ambiguous).toEqual([{ name: 'Ama K', emails: [], phones: ['0102030405'], reason: 'several' }]);
  });

  it('nouveau membre du foyer, un seul contact connu sur le numéro : pas fusionné avec lui', () => {
    const a = ex('a', { name: { full: 'Awa K' }, phones: { p: { number: '01 02 03 04 05' } } });
    const p = planImport([tel('Awa K', '01 02 03 04 05'), tel('Yao K', '01 02 03 04 05')], [a]);
    expect(p).toMatchObject({ same: 1, updated: [], ambiguous: [] });
    expect(p.added.map((c) => c.name?.full)).toEqual(['Yao K']);
  });

  it('numéro de moins de 6 chiffres : rapproché seulement si le nom est identique', () => {
    const e = ex('7', { name: { full: 'Eve' }, phones: { p: { number: '3 6 3 1' } } });
    const same = planImport([tel('eve', '36 31', { emails: mail('eve@x.fr') })], [e]);
    expect(same.updated.map((u) => u.id)).toEqual(['7']);
    const other = planImport([tel('Ève B', '3631')], [e]);
    expect(other).toMatchObject({ updated: [], ambiguous: [], same: 0 });
    expect(other.added).toHaveLength(1);
    // Réimport : rien de recréé.
    const file = [tel('Taxi', '3631'), tel('Mairie', '36 31')];
    const book = planImport(file, []).added.map((c, i) => ({ ...c, id: `s${i}`, addressBookIds: { b: true as const } }));
    expect(book).toHaveLength(2);
    expect(planImport(file, book)).toMatchObject({ added: [], ambiguous: [], same: 2 });
  });

  it('foyer : plusieurs contacts sur le numéro, aucun du même nom → mis à part ; un seul contact connu → nouveau', () => {
    const a = ex('a', { name: { full: 'Awa K' }, phones: { p: { number: '01 40 00 00 00' } } });
    const b = ex('b', { name: { full: 'Yao K' }, phones: { p: { number: '01 40 00 00 00' } } });
    const p = planImport([tel('Awa Koné', '01 40 00 00 00'), tel('Yao K', '01 40 00 00 00')], [a, b]);
    expect(p.ambiguous).toEqual([{ name: 'Awa Koné', emails: [], phones: ['01 40 00 00 00'], reason: 'several' }]);
    expect(p).toMatchObject({ added: [], same: 1 });
    const q = planImport([tel('Awa K', '01 40 00 00 00'), tel('Yao K', '01 40 00 00 00')], [a]);
    expect(q).toMatchObject({ same: 1, ambiguous: [] });
    expect(q.added.map((c) => c.name?.full)).toEqual(['Yao K']);
  });

  it('contact renommé avec un numéro de foyer : rapproché par son autre numéro (pas de doublon)', () => {
    const e = ex('e', { name: { full: 'Eve Martin' }, phones: { m: { number: '06 11 11 11 11' }, h: { number: '01 40 00 00 00' } } });
    const p = planImport([tel('Eve', '06 11 11 11 11', { phones: { m: { number: '06 11 11 11 11' }, h: { number: '01 40 00 00 00' } } }), tel('Paul', '01 40 00 00 00')], [e]);
    expect(p).toMatchObject({ same: 1, updated: [], ambiguous: [] });
    expect(p.added.map((c) => c.name?.full)).toEqual(['Paul']);
  });

  it('contact renommé avec un numéro court partagé : rapproché par son autre numéro', () => {
    const e = ex('e', { name: { full: 'Eve Martin' }, phones: { m: { number: '06 11 11 11 11' }, s: { number: '3631' } } });
    const p = planImport([tel('Eve', '', { phones: { m: { number: '06 11 11 11 11' }, s: { number: '36 31' } } }), tel('Taxi', '3631')], [e]);
    expect(p).toMatchObject({ same: 1, updated: [], ambiguous: [] });
    expect(p.added.map((c) => c.name?.full)).toEqual(['Taxi']);
  });

  it('sans nom : même numéro écrit autrement = même entrée (doublon mis à part)', () => {
    const q = planImport([inc({ phones: { p: { number: '06 12 34 56 78' } } }), inc({ phones: { p: { number: '0612345678' } } })], []);
    expect(q.ambiguous.map((a) => a.reason)).toEqual(['shared', 'shared']);
  });

  it('phoneKey : +33 avec espaces, +33 0, (0), 0033', () => {
    const e = ex('7', { name: { full: 'Eve' }, phones: { p: { number: '06 12 34 56 78' } } });
    for (const n of ['+ 33 6 12 34 56 78', '+33 0 6 12 34 56 78', '+33 (0)6 12 34 56 78', '0033 6 12 34 56 78'])
      expect(planImport([tel('Eve', n)], [e]).same).toBe(1);
  });

  it('téléphone partagé mais entrées rapprochées par e-mail : pas d’ambiguïté', () => {
    const p = planImport([inc({ emails: mail('anne@x.fr'), phones: { p: { number: '01 02 03 04 05' } } }), tel('B', '0102030405')], [anne]);
    expect(p.ambiguous).toEqual([]);
    expect(p.added).toHaveLength(1);
  });

  it('libellés « constructor », « __proto__ », « toString » : groupes ordinaires, pas de plantage', () => {
    const p = planImport([inc({ emails: mail('n@x.fr'), keywords: { constructor: true, ['__proto__']: true, toString: true } as Record<string, true> })], []);
    expect([...p.groups.create].sort()).toEqual(['__proto__', 'constructor', 'toString']);
    expect(Object.keys(p.groups.join).sort()).toEqual(['__proto__', 'constructor', 'toString']);
  });
  it('libellé Famille → groups.create + join', () => {
    const p = planImport([inc({ emails: mail('n@x.fr'), keywords: { Famille: true } }), inc({ emails: mail('anne@x.fr'), keywords: { famille: true } })], [anne]);
    expect(p.groups.create).toEqual(['Famille']);
    expect(p.groups.join).toEqual({ Famille: [p.added[0].uid, 'u-1'] });
    expect(p.updated[0].gains).toEqual([{ field: 'groups', values: ['Famille'] }]);
  });

  it('* myContacts, myContacts, starred et libellés automatiques ignorés', () => {
    const auto = ['Importés le 01/01/2020', "Copiés depuis l'appareil TEST-0000", 'Copiés depuis l’appareil TEST-0001', 'Imported on 1/1/20', 'Copied from device TEST-0002'];
    const p = planImport([inc({ emails: mail('n@x.fr'), keywords: Object.fromEntries(['* myContacts', 'myContacts', 'Starred', ...auto].map((k) => [k, true as const])) })], []);
    expect(p.groups).toEqual({ create: [], join: {} });
  });

  it('groupe existant « famille » réutilisé', () => {
    const g = ex('g', { kind: 'group', name: { full: 'famille' }, members: {} });
    const p = planImport([inc({ emails: mail('n@x.fr'), keywords: { Famille: true } })], [g]);
    expect(p.groups).toEqual({ create: [], join: { famille: [p.added[0].uid] } });
  });

  it('contact existant déjà membre → pas de gain', () => {
    const g = ex('g', { kind: 'group', name: { full: 'Famille' }, members: { 'u-1': true } });
    const p = planImport([inc({ emails: mail('anne@x.fr'), keywords: { Famille: true } })], [anne, g]);
    expect(p).toMatchObject({ same: 1, updated: [], groups: { create: [], join: {} } });
  });

  it('targetGroup ajouté à toutes les entrées', () => {
    const p = planImport([inc({ emails: mail('n@x.fr') }), inc({ emails: mail('anne@x.fr') })], [anne], 'Club');
    expect(p.groups).toEqual({ create: ['Club'], join: { Club: [p.added[0].uid, 'u-1'] } });
  });

  it('notes et keywords (favori) existants jamais dans un patch', () => {
    const e = ex('6', { emails: mail('f@x.fr'), notes: { n: { note: 'carnet' } }, keywords: { favorite: true }, media: { m: { kind: 'photo', uri: 'data:' } } });
    const p = planImport([inc({ emails: mail('f@x.fr', 'f2@x.fr'), notes: { n: { note: 'gmail' } }, keywords: { Famille: true }, media: { m: { kind: 'photo', uri: 'https://g' } } })], [e]);
    const patch = p.updated[0].patch;
    expect(Object.keys(patch)).toEqual(['emails']);
    for (const k of ['notes', 'keywords', 'media', 'vCard']) expect(patch).not.toHaveProperty(k);
  });
});

describe('importCalls', () => {
  it('chosen vide → rien ; seuls les nouveaux cochés sont créés', () => {
    const p = planImport([inc({ emails: mail('n@x.fr') }), inc({ emails: mail('m@x.fr'), keywords: { Neuf: true } }), inc({ emails: mail('anne@x.fr'), phones: { p: { number: '07' } } })], [anne]);
    expect(importCalls(p, new Set(), [anne])).toEqual({ create: [], update: {} });
    expect(importCalls(p, new Set([p.added[0].uid]), [anne])).toEqual({ create: [p.added[0]], update: {} });
  });

  it('update choisi : patch fusionné ; groupes par chemins ou créés avec leurs membres', () => {
    const g = ex('g', { kind: 'group', name: { full: 'Club' }, members: { z: true } });
    const h = ex('h', { kind: 'group', name: { full: 'Vide' } });
    const all = [anne, g, h];
    const p = planImport([
      inc({ emails: mail('anne@x.fr', 'a2@x.fr'), keywords: { Club: true, Vide: true, Neuf: true } }),
      inc({ emails: mail('n@x.fr'), keywords: { Club: true } }),
    ], all);
    const nu = p.added[0].uid;
    const r = importCalls(p, new Set(['1', nu]), all);
    expect(Object.values(r.update['1'].emails as object).map((e) => e.address)).toEqual(['anne@x.fr', 'a2@x.fr']);
    expect(r.update.g).toEqual({ 'members/u-1': true, [`members/${nu}`]: true });
    expect(r.update.h).toEqual({ members: { 'u-1': true } });
    const neuf = r.create.find((c) => c.kind === 'group')!;
    expect(neuf).toMatchObject({ name: { full: 'Neuf' }, members: { 'u-1': true } });
    expect(neuf.uid).toMatch(/^urn:uuid:/);
  });

  it('update dont le seul gain est un groupe : pas de patch vide', () => {
    const g = ex('g', { kind: 'group', name: { full: 'Club' }, members: {} });
    const p = planImport([inc({ emails: mail('anne@x.fr'), keywords: { Club: true } })], [anne, g]);
    expect(importCalls(p, new Set(['1']), [anne, g]).update).toEqual({ 'g': { 'members/u-1': true } });
  });

  it('groupes homonymes : le premier sert au plan et aux appels', () => {
    const g1 = ex('g1', { kind: 'group', name: { full: 'Club' }, members: { 'u-1': true } });
    const g2 = ex('g2', { kind: 'group', name: { full: 'club' }, members: {} });
    const p = planImport([inc({ emails: mail('anne@x.fr'), keywords: { club: true } })], [anne, g1, g2]);
    expect(p).toMatchObject({ same: 1, groups: { create: [], join: {} } });
  });

  it('non cochés (update ou nouveau) : leurs appartenances ne sont pas écrites', () => {
    const p = planImport([inc({ emails: mail('anne@x.fr'), keywords: { Neuf: true } }), inc({ emails: mail('n@x.fr'), keywords: { Neuf: true } })], [anne]);
    expect(importCalls(p, new Set(), [anne])).toEqual({ create: [], update: {} });
  });
});

describe('carryChoice', () => {
  it('plan refait : choix reportés par e-mail (nouveaux) et par id (mises à jour) ; ce qui a disparu ou est apparu est laissé', () => {
    const files = [
      inc({ name: { full: 'Bob' }, emails: mail('bob@x.fr') }),
      inc({ name: { full: 'Cid' }, emails: mail('cid@x.fr') }),
      inc({ emails: mail('anne@x.fr'), phones: { p: { number: '07 11' } } }),
      inc({ name: { full: 'Dan' }, emails: mail('dan@x.fr') }),
    ];
    const before = planImport(files, [anne]);
    const uid = (e: string) => before.added.find((c) => Object.values(c.emails!)[0].address === e)!.uid;
    const chosen = new Set([uid('bob@x.fr'), uid('dan@x.fr'), '1']);
    // Entre-temps : Dan créé ailleurs, le téléphone d'Anne ajouté ailleurs.
    const now = [{ ...anne, phones: { p: { number: '07 11' } } }, ex('9', { name: { full: 'Dan' }, emails: mail('dan@x.fr') })];
    const after = planImport(files, now);
    const c = carryChoice(before, chosen, after);
    expect(after.added.filter((x) => c.has(x.uid)).map((x) => x.name?.full)).toEqual(['Bob']);
    expect(after.updated).toEqual([]);
    expect(c.size).toBe(1);
    const again = planImport(files, [anne]);
    // Entrées sans e-mail : reportées une à une (pas toutes ensemble).
    const tel = [inc({ name: { full: 'T1' }, phones: { p: { number: '01' } } }), inc({ name: { full: 'T2' }, phones: { p: { number: '02' } } })];
    const t1 = planImport(tel, []), t2 = planImport(tel, []);
    expect(t2.added.filter((x) => carryChoice(t1, new Set([t1.added[0].uid]), t2).has(x.uid)).map((x) => x.name?.full)).toEqual(['T1']);
    expect(again.updated.filter((u) => carryChoice(before, chosen, again).has(u.id)).map((u) => u.id)).toEqual(['1']);
  });
});
