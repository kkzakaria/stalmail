// Plan d'import (Gmail) : rapprochement par e-mail, sinon par téléphone, et complément sans écrasement (spec §6).
// Jamais de patch de notes, keywords, media ni vCard ; les libellés deviennent des groupes.
import { addressText, emailsOf, fullName, isGroup, memberPatch, newUid, norm, type Card, type NewCard } from './contacts';

export interface Gain { field: 'emails' | 'phones' | 'addresses' | 'organizations' | 'titles' | 'name' | 'groups'; values: string[] }
export interface Update { id: string; name: string; patch: Partial<NewCard>; gains: Gain[] }
export interface ImportPlan {
  added: NewCard[]; updated: Update[]; same: number; noEmailNoPhone: number;
  ambiguous: { name: string; emails: string[]; phones?: string[]; reason: 'several' | 'shared' }[]; // phones : rapprochement par téléphone
  groups: { create: string[]; join: Record<string, string[]> }; // nom du groupe → uids (nouveaux ou existants)
}
// Libellés système et automatiques de Google (« Importés le 01/01/2020 », « Copiés depuis l'appareil … »).
export const SYSTEM_LABEL = /^\*|^(mycontacts|starred)$|^(importés le|imported on|copiés depuis l['’]appareil|copied from device) /i;

const key = (s: string) => norm(s).replace(/\s+/g, ' ').trim();
// Numéro comparé chiffres seuls : « +33 (0)6 », « + 33 6 », « +33 0 6 », « 0033 6 » = « 06 ».
export const phoneKey = (n: string) => n.replace(/\(0\)/g, '').replace(/[^\d+]/g, '').replace(/^(\+|00)330?/, '0').replace(/\D/g, '');
const named = <T extends { name?: string }>(m?: Record<string, T>) => Object.values(m ?? {}).map((x) => x.name?.trim() ?? '').filter(Boolean);
const hasName = (c: NewCard) => !!(c.name?.full?.trim() || c.name?.components?.some((x) => x.value.trim()));
// Adresses rapprochées : sans espaces ni casse ; une adresse vide n'en est pas une.
const mails = (c: NewCard) => [...new Set(emailsOf(c).map((e) => e.trim()).filter(Boolean))];
export const tels = (c: NewCard) => [...new Set(Object.values(c.phones ?? {}).map((p) => phoneKey(p.number)).filter(Boolean))];
// Rapprochement : un numéro court (moins de 6 chiffres : services, extensions) ne vaut qu'avec le même nom.
const short = (p: string) => p.length < 6;
const shown = (c: NewCard) => Object.values(c.phones ?? {}).map((p) => p.number).filter((n) => phoneKey(n));
// Premier groupe du nom (norm) : même règle pour le plan et les appels.
const findGroup = (cards: Card[], name: string) => cards.find((g) => isGroup(g) && key(fullName(g)) === key(name));

// Ajoute à `base` les valeurs absentes (comparées par `k`) ; clés d'origine gardées, nouvelles clés libres.
function complete<T>(base: Record<string, T> | undefined, extra: Record<string, T> | undefined, k: (v: T) => string) {
  const out = { ...base };
  const seen = new Set(Object.values(out).map(k));
  const added: T[] = [];
  let n = 0;
  for (const v of Object.values(extra ?? {})) {
    const s = k(v);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    while (`i${++n}` in out);
    out[`i${n}`] = v;
    added.push(v);
  }
  return { out, added };
}

export function planImport(incoming: NewCard[], existing: Card[], targetGroup?: string): ImportPlan {
  const plan: ImportPlan = { added: [], updated: [], same: 0, noEmailNoPhone: 0, ambiguous: [], groups: { create: [], join: Object.create(null) as Record<string, string[]> } }; // libellés quelconques (« constructor »…)
  const owners = new Map<string, Card[]>(), phoneOwners = new Map<string, Card[]>();
  const own = (m: Map<string, Card[]>, k: string, c: Card) => m.set(k, [...(m.get(k) ?? []), c]);
  for (const c of existing) if (!isGroup(c)) { for (const e of mails(c)) own(owners, e, c); for (const p of tels(c)) own(phoneOwners, p, c); }

  // Adresses écrites sans espaces ; une adresse vide n'est pas reprise.
  const trimmed = incoming.map((c) => (c.emails ? { ...c, emails: Object.fromEntries(Object.entries(c.emails).flatMap(([k, e]) => (e.address.trim() ? [[k, { ...e, address: e.address.trim() }]] : []))) } : c));
  const usable = trimmed.filter((c) => mails(c).length || tels(c).length || (plan.noEmailNoPhone++, false));
  // Rapprochement par téléphone : entrées dont aucune adresse n'est dans le carnet ; noms portés par chaque numéro
  // parmi elles seules (même nom deux fois : doublon ; noms différents : foyer, importés séparément).
  const byPhone = (c: NewCard) => !mails(c).some((e) => owners.has(e));
  // Sans nom : premier e-mail, sinon premier numéro normalisé (« 06 12… » = « 0612… »).
  const nameKey = (c: NewCard) => (hasName(c) ? key(fullName(c)) : mails(c)[0] ?? tels(c)[0] ?? '');
  const count = new Map<string, number>(), phoneNames = new Map<string, string[]>();
  for (const c of usable) {
    for (const e of mails(c)) count.set(e, (count.get(e) ?? 0) + 1);
    if (byPhone(c)) for (const p of tels(c)) phoneNames.set(p, [...(phoneNames.get(p) ?? []), nameKey(c)]);
  }

  // Libellé → groupe existant, sinon groupe à créer (première graphie rencontrée). Renvoie le nom si l'uid y entre.
  const created = new Map<string, string>();
  const join = (label: string, uid: string) => {
    const g = findGroup(existing, label);
    if (g?.members?.[uid]) return false;
    const l = label.trim();
    const name = g ? fullName(g) : created.get(key(l)) ?? (created.set(key(l), l), plan.groups.create.push(l), l);
    if (plan.groups.join[name]?.includes(uid)) return false;
    (plan.groups.join[name] ??= []).push(uid);
    return name;
  };
  const labels = (c: NewCard) => [...Object.keys(c.keywords ?? {}), ...(targetGroup ? [targetGroup] : [])].filter((l) => l.trim() && !SYSTEM_LABEL.test(l.trim()));

  // Une seule mise à jour par contact : chaque entrée complète l'état déjà complété par les précédentes.
  const updates = new Map<string, Update>();
  for (const c of usable) {
    const emails = mails(c);
    const name = fullName(c);
    if (emails.some((e) => count.get(e)! > 1)) { plan.ambiguous.push({ name, emails, reason: 'shared' }); continue; }
    let match = [...new Set(emails.flatMap((e) => owners.get(e) ?? []))];
    if (match.length > 1) { plan.ambiguous.push({ name, emails, reason: 'several' }); continue; }
    if (!match.length) {
      const ps = tels(c), n = nameKey(c);
      if (ps.some((p) => phoneNames.get(p)!.filter((x) => x === n).length > 1)) { plan.ambiguous.push({ name, emails, phones: shown(c), reason: 'shared' }); continue; }
      // Numéro faible (court, ou de foyer dans le fichier) : ne désigne que le contact de même nom ; un autre numéro
      // suffit seul (contact renommé). Plusieurs candidats : départagés par le nom.
      const weak = (p: string) => short(p) || new Set(phoneNames.get(p)).size > 1;
      match = [...new Set(ps.flatMap((p) => (phoneOwners.get(p) ?? []).filter((e) => !weak(p) || nameKey(e) === n)))];
      // Plusieurs contacts sur un numéro (hors numéro court), aucun du même nom : pas de départage, mis à part.
      const reached = new Set(ps.flatMap((p) => (short(p) ? [] : phoneOwners.get(p) ?? [])));
      if (!match.length && reached.size > 1) { plan.ambiguous.push({ name, emails, phones: shown(c), reason: 'several' }); continue; }
      if (match.length > 1) {
        const same = match.filter((e) => nameKey(e) === n);
        if (same.length !== 1) { plan.ambiguous.push({ name, emails, phones: shown(c), reason: 'several' }); continue; }
        match = same;
      }
    }

    if (!match.length) {
      const { keywords: _k, media: _m, ...card } = c; // photos Gmail non importées
      const uid = newUid();
      plan.added.push({ ...card, uid });
      for (const l of labels(c)) join(l, uid);
      continue;
    }

    const e = match[0];
    const u = updates.get(e.id) ?? { id: e.id, name: fullName(e), patch: {}, gains: [] };
    const cur: NewCard = { ...e, ...u.patch };
    const patch: Partial<NewCard> = {};
    const gains: Gain[] = [];
    const em = complete(cur.emails, c.emails, (x) => x.address.trim().toLowerCase());
    if (em.added.length) { patch.emails = em.out; gains.push({ field: 'emails', values: em.added.map((x) => x.address) }); }
    const ph = complete(cur.phones, c.phones, (x) => phoneKey(x.number));
    if (ph.added.length) { patch.phones = ph.out; gains.push({ field: 'phones', values: ph.added.map((x) => x.number) }); }
    const ad = complete(cur.addresses, c.addresses, (x) => key(addressText(x)));
    if (ad.added.length) { patch.addresses = ad.out; gains.push({ field: 'addresses', values: ad.added.map(addressText) }); }
    // Valeur unique : remplie seulement si vide dans le carnet ; les entrées existantes (sans nom) sont gardées.
    if (!hasName(cur) && hasName(c)) { patch.name = c.name; gains.push({ field: 'name', values: [name] }); }
    for (const f of ['organizations', 'titles'] as const) {
      if (named(cur[f]).length) continue;
      const r = complete<{ name?: string }>(cur[f], c[f], (x) => (x.name?.trim() ? key(x.name) : ''));
      if (r.added.length) { patch[f] = r.out as never; gains.push({ field: f, values: r.added.map((x) => x.name!.trim()) }); }
    }
    const joined = labels(c).flatMap((l) => join(l, e.uid) || []);
    if (joined.length) gains.push({ field: 'groups', values: joined });

    if (!gains.length) { plan.same++; continue; }
    Object.assign(u.patch, patch);
    if (patch.name) u.name = name;
    for (const g of gains) {
      const prev = u.gains.find((x) => x.field === g.field);
      if (prev) prev.values.push(...g.values);
      else u.gains.push(g);
    }
    updates.set(e.id, u);
  }
  plan.updated = [...updates.values()];
  return plan;
}

// Appels : contacts à créer (nouveaux + nouveaux groupes avec leurs membres), patchs par id.
// `chosen` : ids des Update et uids des nouveaux cochés ; rien d'autre n'est écrit, appartenances comprises.
// Les groupes existants reçoivent des chemins members/<uid> (memberPatch).
export function importCalls(plan: ImportPlan, chosen: Set<string>, existing: Card[]): { create: NewCard[]; update: Record<string, Record<string, unknown>> } {
  const added = plan.added.filter((c) => chosen.has(c.uid));
  const updates = plan.updated.filter((u) => chosen.has(u.id));
  const ok = new Set([...added.map((c) => c.uid), ...updates.flatMap((u) => existing.find((c) => c.id === u.id)?.uid ?? [])]);
  const create: NewCard[] = [...added];
  const update: Record<string, Record<string, unknown>> = Object.fromEntries(updates.filter((u) => Object.keys(u.patch).length).map((u) => [u.id, u.patch]));
  for (const [name, uids] of Object.entries(plan.groups.join)) {
    const members = uids.filter((u) => ok.has(u));
    if (!members.length) continue;
    const g = findGroup(existing, name);
    if (g) update[g.id] = memberPatch(g, members, true);
    else create.push({ uid: newUid(), kind: 'group', name: { full: name }, members: Object.fromEntries(members.map((u) => [u, true])) });
  }
  return { create, update };
}

// Plan refait sur le carnet à jour (push reçu pendant la validation) : les cases cochées sont reportées, nouveaux par
// adresses, téléphones et nom (les uid sont tirés à chaque plan), mises à jour par id. Ce qui n'était pas affiché
// n'est pas coché.
export function carryChoice(prev: ImportPlan, chosen: Set<string>, next: ImportPlan): Set<string> {
  const k = (c: NewCard) => [mails(c).sort().join(' '), tels(c).sort().join(' '), key(fullName(c))].join('|');
  const added = new Set(prev.added.filter((c) => chosen.has(c.uid)).map(k));
  return new Set([...next.added.filter((c) => added.has(k(c))).map((c) => c.uid), ...next.updated.filter((u) => chosen.has(u.id)).map((u) => u.id)]);
}
