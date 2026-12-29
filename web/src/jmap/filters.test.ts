import { expect, test, vi } from 'vitest';
import { t } from '../strings';
import { JmapError, type Invocation } from './client';
import {
  canAddForward, ChangedElsewhereError, checkVacation, ForwardMaxError, forwardError, conflict, forwardCount, forwardRuleCount, globalForward, globalForwardRule, isGuard, parseForwardTarget, createFiltersApi, formToRule, sameForm, includesManaged, isFreeMail, matchesSender, nextPosition, PartialSwapError, SPAM_GUARD,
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
  expect(isFreeMail('example.fr')).toBe(false);
});
test('isFreeMail', () => { expect(isFreeMail('GMAIL.com')).toBe(true); expect(isFreeMail('exemple.fr')).toBe(false); });
const form: RuleForm = { name: 'Factures', field: 'from', op: 'domain', values: ['fournisseur.fr'], moveTo: 'f', labels: ['g'], seen: true, flag: false, forward: null };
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
  expect(ruleToForm(server as MailRule)).toEqual({ name: 'n', field: 'subject', op: 'contains', values: ['promo'], moveTo: null, labels: [], seen: false, flag: true, forward: null });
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
function fake(respond: (calls: Call[]) => Invocation[] = () => [], blob?: () => Promise<Blob>, sieveCap = true) {
  const sent: { calls: Call[]; opts: unknown }[] = [];
  const request = vi.fn(async (calls: Invocation[], opts?: unknown) => (sent.push({ calls: calls as Call[], opts }), respond(calls as Call[])));
  const download = vi.fn(blob ?? (async () => new Blob([''])));
  return { api: createFiltersApi({ request, download, session: () => ({ sieve: sieveCap }) } as never), sent, download };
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
test('swapSender : création puis retrait, en deux requêtes', async () => {
  const f = fake((c) => [[c[0][0], c[0][0].startsWith('x:Blocked') ? { created: { n: { id: 'b2' } } } : {}, c[0][2]]]);
  expect(await f.api.swapSender('blocked', 'a@x.fr', 's1')).toEqual({ id: 'b2', address: 'a@x.fr' });
  expect(f.sent).toHaveLength(2);
  expect(f.sent[0].calls[0].slice(0, 2)).toEqual(['x:BlockedSender/set', { create: { n: { address: 'a@x.fr' } } }]);
  expect(f.sent[1].calls[0].slice(0, 2)).toEqual(['x:SafeSender/set', { destroy: ['s1'] }]);
});
test('swapSender : création refusée → aucun retrait, erreur', async () => {
  const f = fake((c) => [[c[0][0], { notCreated: { n: { type: 'invalidProperties' } } }, c[0][2]]]);
  await expect(f.api.swapSender('blocked', 'a@x.fr', 's1')).rejects.toBeInstanceOf(JmapError);
  expect(f.sent).toHaveLength(1);
});
test('swapSender : retrait refusé → l’entrée créée est supprimée, erreur', async () => {
  const f = fake((c) => [[c[0][0], c[0][0].startsWith('x:Blocked')
    ? ('create' in c[0][1] ? { created: { n: { id: 'b2' } } } : {})
    : { notDestroyed: { s1: { type: 'forbidden' } } }, c[0][2]]]);
  await expect(f.api.swapSender('blocked', 'a@x.fr', 's1')).rejects.toBeInstanceOf(JmapError);
  expect(f.sent).toHaveLength(3);
  expect(f.sent[2].calls[0].slice(0, 2)).toEqual(['x:BlockedSender/set', { destroy: ['b2'] }]);
});
test('swapSender : erreur de transport au retrait → pas de compensation, PartialSwapError', async () => {
  const f = fake((c) => {
    if ('create' in c[0][1]) return [[c[0][0], { created: { n: { id: 'b2' } } }, c[0][2]]];
    throw new JmapError('http');
  });
  const e = await f.api.swapSender('blocked', 'a@x.fr', 's1').catch((x) => x);
  expect(e).toBeInstanceOf(PartialSwapError);
  expect(e.entry).toEqual({ id: 'b2', address: 'a@x.fr' });
  expect(f.sent).toHaveLength(2); // création, retrait : aucune suppression de l'entrée créée
});
test('swapSender : retrait notFound → succès, pas de compensation', async () => {
  const f = fake((c) => [[c[0][0], 'create' in c[0][1] ? { created: { n: { id: 'b2' } } } : { notDestroyed: { s1: { type: 'notFound' } } }, c[0][2]]]);
  expect(await f.api.swapSender('blocked', 'a@x.fr', 's1')).toEqual({ id: 'b2', address: 'a@x.fr' });
  expect(f.sent).toHaveLength(2);
});
test.each(['serverFail', 'serverUnavailable'])('swapSender : %s au retrait → pas de compensation, PartialSwapError', async (type) => {
  const f = fake((c) => [[c[0][0], 'create' in c[0][1] ? { created: { n: { id: 'b2' } } } : { notDestroyed: { s1: { type } } }, c[0][2]]]);
  const e = await f.api.swapSender('blocked', 'a@x.fr', 's1').catch((x) => x);
  expect(e).toBeInstanceOf(PartialSwapError);
  expect(f.sent).toHaveLength(2);
});
test('swapSender : retrait et compensation refusés → PartialSwapError avec l’entrée créée', async () => {
  const f = fake((c) => [[c[0][0], 'create' in c[0][1] ? { created: { n: { id: 'b2' } } } : { notDestroyed: { x: { type: 'forbidden' } } }, c[0][2]]]);
  const e = await f.api.swapSender('blocked', 'a@x.fr', 's1').catch((x) => x);
  expect(e).toBeInstanceOf(PartialSwapError);
  expect(e.entry).toEqual({ id: 'b2', address: 'a@x.fr' });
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
  const g = fake(sieve(perso), async () => new Blob(['keep;']));
  await g.api.foreignSieve();
  expect(g.download).toHaveBeenCalledWith('b', 'script.siv', 'application/sieve', { primary: true });
});
test('foreignSieve : sans capacité Sieve, false sans aucun appel', async () => {
  const f = fake(sieve([{ name: 'perso', isActive: true, blobId: 'b' }]), undefined, false);
  expect(await f.api.foreignSieve()).toBe(false);
  expect(f.sent).toHaveLength(0);
});
test('foreignSieve : lecture en erreur → prudence, sauf forbidden', async () => {
  expect(await fake(() => { throw new JmapError('http'); }).api.foreignSieve()).toBe(true);
  expect(await fake(() => [['error', { type: 'forbidden' }, 'g']]).api.foreignSieve()).toBe(false);
});

test('isFreeMail : messageries grand public étrangères', () => {
  for (const d of ['outlook.de', 'outlook.es', 'outlook.it', 'outlook.be', 'hotmail.co.uk', 'hotmail.de', 'hotmail.it', 'hotmail.es', 'hotmail.be', 'live.co.uk', 'live.be', 'live.ca', 'yahoo.co.uk', 'yahoo.de', 'yahoo.es', 'yahoo.it', 'ymail.com', 'rocketmail.com', 'aol.com', 'aol.fr', 'gmx.de', 'gmx.net', 'web.de', 'mail.com', 'yandex.com', 'yandex.ru', 'mail.ru', 'zoho.com', 'tutanota.com', 'tuta.io', 'pm.me', 'mac.com', 'neuf.fr', 'bbox.fr', 'numericable.fr', 'aliceadsl.fr', 'club-internet.fr', 'skynet.be', 'bluewin.ch'])
    expect(isFreeMail(d), d).toBe(true);
  expect(isFreeMail('example.fr')).toBe(false);
});
test('globalForward : la règle active l’emporte sur une désactivée plus prioritaire', () => {
  const g = (id: string, position: number, isEnabled: boolean): MailRule => ({ ...GLOBAL, id, position, isEnabled });
  expect(globalForward([g('off', 0, false), g('on', 5, true)])?.rule.id).toBe('on');
  expect(globalForward([g('off2', 9, false), g('off1', 3, false)])?.rule.id).toBe('off1');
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

// --- Transfert (1.6.0) ---
const DEF = { addKeywords: {}, removeKeywords: {}, clearKeywords: false, setImportance: null, reply: null, copyTo: {}, moveTo: {}, discard: false, reject: null, stopProcessing: false };
const GUARD = { '0': { percent: 50, '@type': 'SpamScore' } }; // clés réordonnées par le serveur
const redir = (keepCopy: unknown, ...to: string[]) => ({ redirect: { addresses: Object.fromEntries(to.map((a) => [a, true])), keepCopy } });
// réponses réelles de x:MailRule/get (Task 0)
const GLOBAL = { id: 'b', name: 'global', isEnabled: true, position: 0, conditions: { matchAll: {}, matchAny: {}, matchNone: GUARD }, actions: { ...DEF, ...redir(true, 'x@external.invalid') } } as MailRule;
const SELECTIVE = { id: 'd', name: 'sel', isEnabled: true, position: 0,
  conditions: { matchAll: { '0': { operator: 'contains', values: { zzfoo: true }, '@type': 'Subject' } }, matchAny: {}, matchNone: GUARD },
  actions: { ...DEF, ...redir(true, 'x@external.invalid') } } as MailRule;
const fwd = (keepCopy: boolean): RuleForm => ({ ...form, forward: { to: 'a@b.fr', keepCopy } });
const asRule = (f: RuleForm, extra: Partial<MailRule> = {}) => ({ id: 'r', position: 10, isEnabled: true, ...formToRule(f), ...extra }) as MailRule;

test('isGuard : champ par champ, tout ordre', () => {
  expect(isGuard(GUARD)).toBe(true);
  expect(isGuard({ '0': { '@type': 'SpamScore', percent: 50 } })).toBe(true);
  for (const bad of [null, {}, { '0': { '@type': 'SpamScore', percent: 60 } }, { '0': { '@type': 'SpamScore', percent: 50, x: 1 } }, { '0': { '@type': 'X', percent: 50 } }, { '1': GUARD['0'] }, { '0': GUARD['0'], '1': GUARD['0'] }]) expect(isGuard(bad)).toBe(false);
});
test('réponses serveur réelles : globalForward et ruleToForm', () => {
  expect(globalForward([GLOBAL])).toEqual({ rule: GLOBAL, to: 'x@external.invalid', keepCopy: true });
  // « arrêter le traitement » (créée ailleurs) : pas une règle de transfert global, jamais cachée ni réécrite par la carte
  expect(globalForward([{ ...GLOBAL, actions: { ...GLOBAL.actions, stopProcessing: true } }])).toBeNull();
  expect(ruleToForm(SELECTIVE)).toEqual({ name: 'sel', field: 'subject', op: 'contains', values: ['zzfoo'], moveTo: null, labels: [], seen: false, flag: false, forward: { to: 'x@external.invalid', keepCopy: true } });
  expect(ruleToForm(GLOBAL)).toBeNull(); // pas de condition : c'est le transfert global
});
test('transfert : aller-retour, copie gardée ou non', () => {
  for (const f of [fwd(true), { ...fwd(false), moveTo: null, labels: [], seen: false }]) {
    const r = asRule(f);
    expect(r.conditions.matchNone).toEqual(SPAM_GUARD);
    expect(ruleToForm(r)).toEqual(f);
  }
});
test('formToRule : sans copie, aucune autre action', () => {
  expect(formToRule(fwd(false)).actions).toEqual({ redirect: { addresses: { 'a@b.fr': true }, keepCopy: false } });
  expect(formToRule(fwd(true)).actions).toEqual({ moveTo: { f: true }, copyTo: { g: true }, addKeywords: { $seen: true }, redirect: { addresses: { 'a@b.fr': true }, keepCopy: true } });
});
test('ruleToForm : seule action redirect', () => {
  const r = asRule({ ...fwd(true), moveTo: null, labels: [], seen: false });
  expect(ruleToForm(r)?.forward).toEqual({ to: 'a@b.fr', keepCopy: true });
});
test('ruleToForm : transferts non représentables', () => {
  const base = asRule(fwd(true));
  const cases: Partial<MailRule>[] = [
    { actions: redir(true, 'a@b.fr', 'c@d.fr') },
    { conditions: { matchAll: base.conditions.matchAll } },
    { actions: { moveTo: { f: true } }, conditions: base.conditions },
    { conditions: { ...base.conditions, matchNone: { '0': { '@type': 'SpamScore', percent: 60 } } } },
    { actions: { redirect: { addresses: { 'a@b.fr': true } } } },
    { actions: { moveTo: { f: true }, ...redir(false, 'a@b.fr') } },
  ];
  for (const c of cases) expect(ruleToForm({ ...base, ...c })).toBeNull();
});
test('globalForward : plus petite position, sinon null', () => {
  const g = (position: number, over: Partial<MailRule> = {}) => ({ ...GLOBAL, id: `g${position}`, position, ...over }) as MailRule;
  expect(globalForward([g(20), g(5), g(30)])?.rule.id).toBe('g5');
  for (const over of [
    { conditions: SELECTIVE.conditions },
    { actions: { ...GLOBAL.actions, moveTo: { f: true } } },
    { actions: redir(true, 'a@b.fr', 'c@d.fr') },
    { conditions: { matchAll: {}, matchNone: {} } },
  ]) expect(globalForward([g(0, over)])).toBeNull();
});
test('globalForwardRule : position', () => {
  const at = (...p: number[]) => p.map((position) => ({ position }) as MailRule);
  expect(globalForwardRule('a@b.fr', true, at(0, 20), 'n')).toEqual({ name: 'n', conditions: { matchAll: {}, matchNone: SPAM_GUARD }, actions: redir(true, 'a@b.fr'), position: 0 });
  expect(globalForwardRule('a@b.fr', false, at(30), 'n').position).toBe(20);
  expect(globalForwardRule('a@b.fr', false, [], 'n').position).toBe(0);
});
test('forwardCount et canAddForward', () => {
  const rule = (isEnabled: boolean, ...to: string[]) => ({ isEnabled, actions: redir(true, ...to) }) as unknown as MailRule;
  expect(forwardCount([rule(true, 'a@b.fr'), rule(true, 'c@d.fr', 'e@f.fr'), rule(false, 'g@h.fr')])).toBe(3);
  const five = [rule(true, 'a@b.fr', 'b@b.fr', 'c@b.fr', 'd@b.fr', 'e@b.fr')];
  expect(forwardRuleCount([rule(true, 'a@b.fr'), rule(true, 'c@d.fr', 'e@f.fr'), rule(false, 'g@h.fr'), rule(true)])).toBe(2);
  expect(canAddForward(five, 1)).toBe(false);
  expect(canAddForward(five, 0)).toBe(true);
  expect(canAddForward([...five, rule(true, 'f@b.fr')], 0)).toBe(false); // 6 : au-dessus du plafond
});
test('parseForwardTarget', () => {
  expect(parseForwardTarget(' Moi@Perso.FR ', [])).toEqual({ to: 'moi@perso.fr' });
  for (const bad of ['@perso.fr', 'a@b.fr, c@d.fr', 'Nom <a@b.fr>', '<a@b.fr>', 'a@b.fr;', 'a@b', '']) expect(parseForwardTarget(bad, [])).toHaveProperty('error');
  expect(parseForwardTarget('Alice@Example.test', ['alice@example.test'])).toEqual({ error: expect.stringContaining('vos adresses') });
});
test('summarize : transfert', () => {
  const name = () => null;
  const f = { ...fwd(false), moveTo: null, labels: [], seen: false };
  expect(summarize({ ...f, forward: { to: 'a@b.fr', keepCopy: true } }, name)).toMatch(/ alors transférer à a@b\.fr$/);
  expect(summarize(f, name)).toMatch(/ alors transférer à a@b\.fr, sans garder de copie$/);
});

test('forwardError : liste fermée, détail technique seulement en console', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect(forwardError(new ForwardMaxError())).toBe(t.filters.forward.max);
  expect(forwardError(new JmapError('forbidden', 'x'))).toBe(t.filters.forward.forbidden);
  expect(forwardError(new ChangedElsewhereError())).toBe(t.filters.editor.changedElsewhere);
  expect(warn).not.toHaveBeenCalled();
  for (const e of [new JmapError('http', 'HTTP 400'), new JmapError('invalidProperties', 'Adresse refusée'), new Error('boom')]) {
    warn.mockClear();
    expect(forwardError(e)).toBe(t.filters.saveFailed);
    expect(warn).toHaveBeenCalledWith(e);
  }
  warn.mockRestore();
});

test('sameForm : ce que l’éditeur sait écrire, valeurs et étiquettes comme ensembles', () => {
  const a = ruleToForm(SELECTIVE)!;
  const reread = ruleToForm({ ...SELECTIVE, ...formToRule(a) } as MailRule);
  expect(sameForm(a, reread)).toBe(true);
  const f = { ...form, values: ['a', 'b'], labels: ['x', 'y'] };
  expect(sameForm(f, { ...f, values: ['b', 'a'], labels: ['y', 'x'] })).toBe(true);
  for (const d of [{ name: 'autre' }, { values: ['a', 'c'] }, { values: ['a'] }, { op: 'is' as const }, { moveTo: 'm' }, { labels: ['x'] }, { seen: !f.seen }, { flag: !f.flag }, { forward: { to: 'a@b.fr', keepCopy: true } }]) expect(sameForm(f, { ...f, ...d })).toBe(false);
  expect(sameForm({ ...f, forward: { to: 'a@b.fr', keepCopy: true } }, { ...f, forward: { to: 'a@b.fr', keepCopy: false } })).toBe(false);
  expect(sameForm(null, f)).toBe(false);
  expect(sameForm(f, null)).toBe(false);
});
test('removeSender : refus notFound → résout', async () => {
  const f = fake((c) => [[c[0][0], { notDestroyed: { s1: { type: 'notFound' } } }, c[0][2]]]);
  await expect(f.api.removeSender('safe', 's1')).resolves.toBeUndefined();
});
test('removeSender : refus forbidden → rejette', async () => {
  const f = fake((c) => [[c[0][0], { notDestroyed: { s1: { type: 'forbidden' } } }, c[0][2]]]);
  await expect(f.api.removeSender('safe', 's1')).rejects.toBeInstanceOf(JmapError);
});
