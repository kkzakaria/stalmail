import { expect, test } from 'vitest';
import {
  checkVacation, conflict, formToRule, includesManaged, isFreeMail, matchesSender, nextPosition,
  normalizeEntry, ruleToForm, senderOf, summarize, vacationState,
  type MailRule, type RuleForm, type Vacation,
} from './filters';

test('normalizeEntry', () => {
  expect(normalizeEntry(' Promo@Exemple.COM ')).toBe('promo@exemple.com');
  expect(normalizeEntry('@Spam.Example')).toBe('@spam.example');
  for (const bad of ['', 'promo', '@', 'a@b', 'a b@c.fr', '@@x.fr']) expect(normalizeEntry(bad)).toBeNull();
});
test('conflict : identique puis couvert par un domaine', () => {
  const safe = [{ id: 's1', address: 'a@x.fr' }, { id: 's2', address: '@y.fr' }];
  expect(conflict('a@x.fr', safe)).toEqual({ same: safe[0] });
  expect(conflict('b@mail.y.fr', safe)).toEqual({ coveredBy: safe[1] });
  expect(conflict('b@x.fr', safe)).toBeNull();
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
