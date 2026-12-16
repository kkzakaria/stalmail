import { expect, test, vi } from 'vitest';
import { JmapError, type Invocation } from './client';
import {
  checkVacation, conflict, createFiltersApi, formToRule, includesManaged, isFreeMail, matchesSender, nextPosition,
  normalizeEntry, parseValues, ruleToForm, senderOf, summarize, vacationState,
  type MailRule, type RuleForm, type Vacation,
} from './filters';

test('normalizeEntry', () => {
  expect(normalizeEntry(' Promo@Exemple.COM ')).toBe('promo@exemple.com');
  expect(normalizeEntry('@Spam.Example')).toBe('@spam.example');
  for (const bad of ['', 'promo', '@', 'a@b', 'a b@c.fr', '@@x.fr']) expect(normalizeEntry(bad)).toBeNull();
});
test('conflict : identique puis couvert par un domaine', () => {
  const safe = [{ id: 's1', address: 'a@x.fr' }, { id: 's2', address: '@y.fr' }];
  expect(conflict('blocked', 'a@x.fr', safe)).toEqual({ same: safe[0] });
  expect(conflict('blocked', 'b@mail.y.fr', safe)).toEqual({ coveredBy: safe[1] });
  expect(conflict('blocked', 'b@x.fr', safe)).toBeNull();
  expect(conflict('safe', 'b@mail.y.fr', safe)).toBeNull(); // sûre dans un domaine bloqué : exception valable
});
test('senderOf', () => { expect(senderOf({ name: 'Promo', email: 'Promo@Exemple.COM' })).toBe('promo@exemple.com'); });
test('matchesSender', () => {
  expect(matchesSender('@x.fr', 'A@Mail.X.fr')).toBe(true);
  expect(matchesSender('@x.fr', 'a@xx.fr')).toBe(false);
  expect(matchesSender('a@x.fr', 'A@X.FR')).toBe(true);
});
test('isFreeMail : les 22 domaines du brief', () => {
  const D = 'gmail.com googlemail.com outlook.com outlook.fr hotmail.com hotmail.fr live.com live.fr msn.com yahoo.com yahoo.fr icloud.com me.com orange.fr wanadoo.fr free.fr sfr.fr laposte.net gmx.fr gmx.com proton.me protonmail.com'.split(' ');
  expect(D).toHaveLength(22);
  for (const d of D) expect(isFreeMail(d)).toBe(true);
  expect(isFreeMail('aol.com')).toBe(false);
});
test('isFreeMail', () => { expect(isFreeMail('GMAIL.com')).toBe(true); expect(isFreeMail('exemple.fr')).toBe(false); });
const form: RuleForm = { name: 'Factures', field: 'from', op: 'domain', values: ['fournisseur.fr'], moveTo: 'f', labels: ['g'], seen: true, flag: false };
test('formToRule → ruleToForm : aller-retour sans perte', () => {
  const r = { id: 'r', position: 10, isEnabled: true, ...formToRule(form) };
  expect(r.conditions).toEqual({ matchAll: { '0': { '@type': 'From', operator: 'domain', values: { 'fournisseur.fr': true } } } });
  expect(r.actions).toEqual({ moveTo: { f: true }, copyTo: { g: true }, addKeywords: { $seen: true } }); // forme selon LABEL_MODE (Task 0)
  expect(ruleToForm(r)).toEqual(form);
});
test('ruleToForm : null hors sous-ensemble', () => {
  const base = { id: 'r', position: 0, isEnabled: true, ...formToRule(form) };
  const cases = [
    { conditions: { ...base.conditions, matchAny: { '0': { '@type': 'From', operator: 'is', values: { 'a@b.fr': true } } } } },
    { conditions: { matchAll: { '0': { '@type': 'SizeOver', kilobytes: 1000 } } } },
    { conditions: { matchAll: { '0': { '@type': 'Subject', operator: 'matches', values: { 'x*': true } } } } },
    { conditions: { matchAll: { '0': { '@type': 'Subject', operator: 'domain', values: { 'x.fr': true } } } } },
    { actions: { ...base.actions, redirect: { addresses: { 'x@y.fr': true }, keepCopy: true } } },
    { actions: { moveTo: { f: true, h: true } } },
    { actions: { addKeywords: { $seen: true, perso: true } } },
    { actions: { stopProcessing: true } },
    { conditions: { matchAll: { '0': { '@type': 'From', operator: 'is', values: { 'a@b.fr,c@d.fr': true } } } } },
    { conditions: { matchAll: { '0': { '@type': 'From', operator: 'is', values: { 'a@b.fr': true }, caseSensitive: true } } } },
    { conditions: { matchAll: { '0': null } } },
    { conditions: { matchAll: { '0': 'x' } } },
    { conditions: { matchAll: { '0': { '@type': 'constructor', operator: 'is', values: { a: true } } } } },
  ];
  for (const c of cases) expect(ruleToForm({ ...base, ...c } as MailRule)).toBeNull();
});
test('ruleToForm accepte la forme complète renvoyée par le serveur (valeurs par défaut)', () => {
  const server = { id: 'r', name: 'n', position: 0, isEnabled: true,
    conditions: { matchAll: { '0': { '@type': 'Subject', operator: 'contains', values: { promo: true } } }, matchAny: {}, matchNone: {} },
    actions: { addKeywords: { $flagged: true }, removeKeywords: {}, clearKeywords: false, setImportance: null, redirect: null, reply: null, copyTo: {}, moveTo: {}, discard: false, reject: null, stopProcessing: false } };
  expect(ruleToForm(server as MailRule)).toEqual({ name: 'n', field: 'subject', op: 'contains', values: ['promo'], moveTo: null, labels: [], seen: false, flag: true });
});
test('ToOrCc ↔ to, Subject is/contains', () => {
  const f = { ...form, field: 'to' as const, op: 'is' as const, values: ['moi@x.fr', 'toi@x.fr'] };
  expect(formToRule(f).conditions).toEqual({ matchAll: { '0': { '@type': 'ToOrCc', operator: 'is', values: { 'moi@x.fr': true, 'toi@x.fr': true } } } });
});
test('summarize', () => {
  const name = (id: string) => ({ f: 'Factures', g: 'Compta' })[id] ?? null;
  expect(summarize(form, name)).toBe("Si l'expéditeur est du domaine fournisseur.fr alors ranger dans « Factures », ajouter l'étiquette « Compta », marquer comme lu");
  expect(summarize({ ...form, moveTo: 'zz', labels: [] }, name)).toContain('« dossier supprimé »');
});
test('nextPosition', () => { expect(nextPosition([])).toBe(0); expect(nextPosition([{ position: 5 }, { position: 30 }] as MailRule[])).toBe(40); });
test('vacationState et checkVacation', () => {
  const now = new Date('2026-12-20T10:00:00Z');
  const v: Vacation = { isEnabled: true, fromDate: null, toDate: null, subject: null, textBody: 'x', htmlBody: null };
  expect(vacationState(v, now)).toEqual({ kind: 'active' });
  expect(vacationState({ ...v, toDate: '2026-12-19T00:00:00Z' }, now)).toBeNull();
  expect(vacationState({ ...v, fromDate: '2026-12-22T00:00:00Z' }, now)).toEqual({ kind: 'scheduled', from: new Date('2026-12-22T00:00:00Z') });
  expect(vacationState({ ...v, isEnabled: false }, now)).toBeNull();
  expect(checkVacation({ ...v, fromDate: '2026-12-22T00:00:00Z', toDate: '2026-12-21T00:00:00Z' })).toBe('endBeforeStart');
});
test('includesManaged', () => {
  expect(includesManaged('require "include";\ninclude "managed";\n')).toBe(true);
  expect(includesManaged('include :personal "managed";')).toBe(true);
  expect(includesManaged('include :global "managed";')).toBe(false);
  expect(includesManaged('# include "managed";')).toBe(false);
});

// --- createFiltersApi : faux client ---
type Call = [string, Record<string, unknown>, string];
function fake(respond: (calls: Call[]) => Invocation[] = () => [], blob?: () => Promise<Blob>) {
  const sent: { calls: Call[]; opts: unknown }[] = [];
  const request = vi.fn(async (calls: Invocation[], opts?: unknown) => (sent.push({ calls: calls as Call[], opts }), respond(calls as Call[])));
  const download = vi.fn(blob ?? (async () => new Blob([''])));
  return { api: createFiltersApi({ request, download } as never), sent, download };
}

test('addSender : create {address}, renvoie { id, address }', async () => {
  const f = fake((c) => [['x:BlockedSender/set', { created: { n: { id: 'b1' } } }, c[0][2]]]);
  expect(await f.api.addSender('blocked', 'a@x.fr')).toEqual({ id: 'b1', address: 'a@x.fr' });
  expect(f.sent[0].calls[0][0]).toBe('x:BlockedSender/set');
  expect(f.sent[0].calls[0][1]).toEqual({ create: { n: { address: 'a@x.fr' } } });
  expect(f.sent[0].opts).toMatchObject({ caps: ['urn:stalwart:jmap'] });
});
test('addSender : notCreated → JmapError', async () => {
  const f = fake((c) => [['x:SafeSender/set', { notCreated: { n: { type: 'invalidProperties' } } }, c[0][2]]]);
  await expect(f.api.addSender('safe', 'a@x.fr')).rejects.toBeInstanceOf(JmapError);
});
test('swapSender : retrait de l’autre liste et ajout dans une seule requête', async () => {
  const f = fake((c) => [['x:SafeSender/set', {}, c[0][2]], ['x:BlockedSender/set', { created: { n: { id: 'b2' } } }, c[1][2]]]);
  expect(await f.api.swapSender('blocked', 'a@x.fr', 's1')).toEqual({ id: 'b2', address: 'a@x.fr' });
  expect(f.sent).toHaveLength(1);
  expect(f.sent[0].calls[0].slice(0, 2)).toEqual(['x:SafeSender/set', { destroy: ['s1'] }]);
  expect(f.sent[0].calls[1].slice(0, 2)).toEqual(['x:BlockedSender/set', { create: { n: { address: 'a@x.fr' } } }]);
});
test('setVacation : n’envoie que les champs donnés', async () => {
  const f = fake((c) => [['VacationResponse/set', {}, c[0][2]]]);
  await f.api.setVacation({ isEnabled: false });
  expect(f.sent[0].calls[0][0]).toBe('VacationResponse/set');
  expect(f.sent[0].calls[0][1]).toEqual({ update: { singleton: { isEnabled: false } } });
});
test('updateRule : seul le patch est envoyé', async () => {
  const f = fake((c) => [['x:MailRule/set', {}, c[0][2]]]);
  await f.api.updateRule('r', { isEnabled: false });
  expect(f.sent[0].calls).toHaveLength(1);
  expect(f.sent[0].calls[0][1]).toEqual({ update: { r: { isEnabled: false } } });
});
test('rules : triées par position', async () => {
  const f = fake((c) => [['x:MailRule/get', { list: [{ id: 'a', position: 10 }, { id: 'b', position: 0 }] }, c[0][2]]]);
  expect((await f.api.rules()).map((r) => r.position)).toEqual([0, 10]);
});
const sieve = (list: unknown[]) => (c: Call[]): Invocation[] => [['SieveScript/get', { list }, c[0][2]]];
test('foreignSieve', async () => {
  expect(await fake(sieve([{ name: 'managed', isActive: true }])).api.foreignSieve()).toBe(false);
  const perso = [{ name: 'perso', isActive: true, blobId: 'b' }];
  expect(await fake(sieve(perso), async () => new Blob(['keep;'])).api.foreignSieve()).toBe(true);
  expect(await fake(sieve(perso), async () => new Blob(['include "managed";\nkeep;'])).api.foreignSieve()).toBe(false);
  expect(await fake(sieve(perso), async () => { throw new Error('x'); }).api.foreignSieve()).toBe(true);
  const f = fake(() => { throw new Error('x'); });
  expect(await f.api.foreignSieve()).toBe(false);
  const g = fake(sieve(perso), async () => new Blob(['keep;']));
  await g.api.foreignSieve();
  expect(g.download).toHaveBeenCalledWith('b', 'script.siv', 'application/sieve', { primary: true });
});

test('parseValues', () => {
  expect(parseValues(' A@B.fr , ,c@d.fr', 'from', 'is')).toEqual({ values: ['a@b.fr', 'c@d.fr'] });
  expect(parseValues('@x.fr', 'from', 'is')).toHaveProperty('error');
  expect(parseValues('x', 'from', 'is')).toHaveProperty('error');
  expect(parseValues('Ex.FR', 'to', 'domain')).toEqual({ values: ['ex.fr'] });
  expect(parseValues('@', 'from', 'domain')).toHaveProperty('error');
  expect(parseValues('a@x.fr', 'from', 'domain')).toHaveProperty('error');
  expect(parseValues('Promo, SOLDES', 'from', 'contains')).toEqual({ values: ['promo', 'soldes'] });
  expect(parseValues('Promo, SOLDES', 'subject', 'contains')).toEqual({ values: ['Promo', 'SOLDES'] });
  expect(parseValues(' , ,', 'subject', 'contains')).toHaveProperty('error');
  const n = (k: number) => Array.from({ length: k }, (_, i) => `v${i}`).join(',');
  expect(parseValues(n(64), 'subject', 'contains')).toHaveProperty('values');
  expect(parseValues(n(65), 'subject', 'contains')).toHaveProperty('error');
});
