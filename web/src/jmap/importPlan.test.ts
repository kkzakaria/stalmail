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
    const e = ex('7', { name: { full: 'Eve' }, phones: { p: { number: '06 00' } } });
    const p = planImport([inc({ emails: mail('anne@x.fr'), phones: { p: { number: '06 00' } } })], [anne, e]);
    expect(p).toMatchObject({ same: 1, ambiguous: [], updated: [] });
  });

  it('téléphone sur 2 contacts → several ; téléphone partagé par 2 entrées → shared', () => {
    const e = ex('7', { name: { full: 'Eve' }, phones: { p: { number: '06 00' } } });
    const p = planImport([inc({ name: { full: 'X' }, phones: { p: { number: '0600' } } })], [anne, e]);
    expect(p.ambiguous).toEqual([{ name: 'X', emails: [], phones: ['0600'], reason: 'several' }]);
    const q = planImport([inc({ name: { full: 'A' }, phones: { p: { number: '01 02' } } }), inc({ name: { full: 'B' }, emails: mail('b@x.fr'), phones: { p: { number: '0102' } } })], []);
    expect(q.ambiguous).toEqual([{ name: 'A', emails: [], phones: ['01 02'], reason: 'shared' }, { name: 'B', emails: ['b@x.fr'], phones: ['0102'], reason: 'shared' }]);
    expect(q.added).toEqual([]);
  });

  it('téléphone partagé mais entrées rapprochées par e-mail : pas d’ambiguïté', () => {
    const p = planImport([inc({ emails: mail('anne@x.fr'), phones: { p: { number: '01 02' } } }), inc({ name: { full: 'B' }, phones: { p: { number: '0102' } } })], [anne]);
    expect(p.ambiguous).toEqual([]);
    expect(p.added).toHaveLength(1);
  });

  it('libellé Famille → groups.create + join', () => {
    const p = planImport([inc({ emails: mail('n@x.fr'), keywords: { Famille: true } }), inc({ emails: mail('anne@x.fr'), keywords: { famille: true } })], [anne]);
    expect(p.groups.create).toEqual(['Famille']);
    expect(p.groups.join).toEqual({ Famille: [p.added[0].uid, 'u-1'] });
    expect(p.updated[0].gains).toEqual([{ field: 'groups', values: ['Famille'] }]);
  });

  it('* myContacts, myContacts, starred et libellés automatiques ignorés', () => {
    const auto = ['Importés le 21/07/2021', "Copiés depuis l'appareil 2203121C", 'Copiés depuis l’appareil X', 'Imported on 7/21/21', 'Copied from device SM-A1'];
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
