// Plan d'import (Gmail) : rapprochement par e-mail et complément sans écrasement (spec §6).
// Jamais de patch de notes, keywords, media ni vCard ; les libellés deviennent des groupes.
import { addressText, emailsOf, fullName, isGroup, memberPatch, newUid, norm, type Card, type NewCard } from './contacts';

export interface Gain { field: 'emails' | 'phones' | 'addresses' | 'organizations' | 'titles' | 'name' | 'groups'; values: string[] }
export interface Update { id: string; name: string; patch: Partial<NewCard>; gains: Gain[] }
export interface ImportPlan {
  added: NewCard[]; updated: Update[]; same: number; noEmail: number;
  ambiguous: { name: string; emails: string[]; reason: 'several' | 'shared' }[];
  groups: { create: string[]; join: Record<string, string[]> }; // nom du groupe → uids (nouveaux ou existants)
}
export const SYSTEM_LABEL = /^\*|^(mycontacts|starred)$/i;

const key = (s: string) => norm(s).replace(/\s+/g, ' ').trim();
const phoneKey = (n: string) => n.trim().replace(/^(\+|00)33/, '0').replace(/\D/g, '');
const named = <T extends { name?: string }>(m?: Record<string, T>) => Object.values(m ?? {}).map((x) => x.name?.trim() ?? '').filter(Boolean);
const hasName = (c: NewCard) => !!(c.name?.full?.trim() || c.name?.components?.some((x) => x.value.trim()));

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
  const plan: ImportPlan = { added: [], updated: [], same: 0, noEmail: 0, ambiguous: [], groups: { create: [], join: {} } };
  const people = existing.filter((c) => !isGroup(c));
  const groups = existing.filter(isGroup);
  const owners = new Map<string, Card[]>();
  for (const c of people) for (const e of new Set(emailsOf(c))) owners.set(e, [...(owners.get(e) ?? []), c]);

  const withMail = incoming.filter((c) => emailsOf(c).length || (plan.noEmail++, false));
  const count = new Map<string, number>();
  for (const c of withMail) for (const e of new Set(emailsOf(c))) count.set(e, (count.get(e) ?? 0) + 1);

  // Libellé → nom du groupe (existant, sinon le premier libellé rencontré, à créer).
  const groupName = new Map(groups.map((g) => [key(fullName(g)), fullName(g)]));
  const join = (label: string, uid: string, member: boolean) => {
    const k = key(label);
    if (!groupName.has(k)) { groupName.set(k, label.trim()); plan.groups.create.push(label.trim()); }
    const name = groupName.get(k)!;
    if (member || plan.groups.join[name]?.includes(uid)) return false;
    (plan.groups.join[name] ??= []).push(uid);
    return name;
  };
  const labels = (c: NewCard) => [...Object.keys(c.keywords ?? {}), ...(targetGroup ? [targetGroup] : [])].filter((l) => l.trim() && !SYSTEM_LABEL.test(l.trim()));

  for (const c of withMail) {
    const emails = [...new Set(emailsOf(c))];
    const name = fullName(c);
    if (emails.some((e) => count.get(e)! > 1)) { plan.ambiguous.push({ name, emails, reason: 'shared' }); continue; }
    const match = [...new Set(emails.flatMap((e) => owners.get(e) ?? []))];
    if (match.length > 1) { plan.ambiguous.push({ name, emails, reason: 'several' }); continue; }

    if (!match.length) {
      const { keywords: _, ...card } = c;
      const uid = newUid();
      plan.added.push({ ...card, uid });
      for (const l of labels(c)) join(l, uid, false);
      continue;
    }

    const e = match[0];
    const patch: Partial<NewCard> = {};
    const gains: Gain[] = [];
    const em = complete(e.emails, c.emails, (x) => x.address.trim().toLowerCase());
    if (em.added.length) { patch.emails = em.out; gains.push({ field: 'emails', values: em.added.map((x) => x.address) }); }
    const ph = complete(e.phones, c.phones, (x) => phoneKey(x.number));
    if (ph.added.length) { patch.phones = ph.out; gains.push({ field: 'phones', values: ph.added.map((x) => x.number) }); }
    const ad = complete(e.addresses, c.addresses, (x) => key(addressText(x)));
    if (ad.added.length) { patch.addresses = ad.out; gains.push({ field: 'addresses', values: ad.added.map(addressText) }); }
    // Valeur unique : remplie seulement si vide dans le carnet.
    if (!hasName(e) && hasName(c)) { patch.name = c.name; gains.push({ field: 'name', values: [name] }); }
    for (const f of ['organizations', 'titles'] as const) {
      if (!named(e[f]).length && named(c[f]).length) {
        patch[f] = Object.fromEntries(Object.entries(c[f]!).filter(([, x]) => x.name?.trim())) as never;
        gains.push({ field: f, values: named(c[f]) });
      }
    }
    const joined = labels(c).flatMap((l) => join(l, e.uid, !!groups.find((g) => key(fullName(g)) === key(l))?.members?.[e.uid]) || []);
    if (joined.length) gains.push({ field: 'groups', values: joined });

    if (gains.length) plan.updated.push({ id: e.id, name: fullName(e), patch, gains });
    else plan.same++;
  }
  return plan;
}

// Appels : contacts à créer (nouveaux + nouveaux groupes avec leurs membres), patchs par id.
// Les groupes existants reçoivent des chemins members/<uid> (memberPatch). Seuls les Update cochés (`chosen`) sont écrits.
export function importCalls(plan: ImportPlan, chosen: Set<string>, existing: Card[]): { create: NewCard[]; update: Record<string, Record<string, unknown>> } {
  const updates = plan.updated.filter((u) => chosen.has(u.id));
  const ok = new Set([...plan.added.map((c) => c.uid), ...updates.flatMap((u) => existing.find((c) => c.id === u.id)?.uid ?? [])]);
  const create: NewCard[] = [...plan.added];
  const update: Record<string, Record<string, unknown>> = Object.fromEntries(updates.map((u) => [u.id, u.patch]));
  for (const [name, uids] of Object.entries(plan.groups.join)) {
    const members = uids.filter((u) => ok.has(u));
    if (!members.length) continue;
    const g = existing.find((c) => isGroup(c) && key(fullName(c)) === key(name));
    if (g) update[g.id] = memberPatch(g, members, true);
    else create.push({ uid: newUid(), kind: 'group', name: { full: name }, members: Object.fromEntries(members.map((u) => [u, true])) });
  }
  return { create, update };
}
