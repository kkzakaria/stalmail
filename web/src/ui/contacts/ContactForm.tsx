// Formulaire de contact (portage de ContactForm, design/mail-contacts.jsx). Écart voulu : e-mails, téléphones et
// adresses en listes. La mise à jour n'envoie que les propriétés modifiées et garde les clés d'origine.
import { useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { useFocusTrap } from '../../app/useFocusTrap';
import { birthdayOf, birthdayPatch, validDay } from '../../jmap/birthdays';
import { colorOf, colorPatch, CT_COLORS } from '../../jmap/cardColor';
import { addressText, emailsOf, fullName, isGroup, norm, type Card, type NewCard } from '../../jmap/contacts';
import { t } from '../../strings';
import { Avatar } from '../bits';
import { Icon } from '../icons';

interface Row { key: string; value: string }
export interface ContactFields {
  name: string; emails: Row[]; phones: Row[]; addresses: Row[]; company: string; role: string; notes: string; color: string; groups: string[];
  birthday: { day: string; month: string; year: string };
}
type Patch = { [K in keyof NewCard]?: NewCard[K] | null };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const monthName = new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'UTC' });
const MONTHS = Array.from({ length: 12 }, (_, i) => monthName.format(Date.UTC(2000, i, 1)));
// Valeurs sans texte affichable (adresse en composants vides…) : ni montrées ni perdues (cf. merge).
const rows = <T,>(rec: Record<string, T> | undefined, get: (v: T) => string): Row[] => {
  const r = Object.entries(rec ?? {}).map(([key, v]) => ({ key, value: get(v) })).filter((x) => x.value);
  return r.length ? r : [{ key: '', value: '' }];
};
const first = <T,>(rec: Record<string, T> | undefined) => Object.entries(rec ?? {})[0] as [string, T] | undefined;
// Ordre des clés indifférent (merge ajoute en fin les valeurs non affichées).
const sorted = (x: unknown) => JSON.stringify(Object.entries(x ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)));
const same = (a: unknown, b: unknown) => sorted(a) === sorted(b);

const str = (n?: number) => (n ? String(n) : '');

export function fieldsOf(c: NewCard, groups: Card[]): ContactFields {
  const b = birthdayOf(c);
  return {
    name: fullName(c),
    emails: rows(c.emails, (e) => e.address),
    phones: rows(c.phones, (p) => p.number),
    addresses: rows(c.addresses, addressText),
    company: first(c.organizations)?.[1].name ?? '',
    role: first(c.titles)?.[1].name ?? '',
    notes: first(c.notes)?.[1].note ?? '',
    color: colorOf(c),
    groups: groups.filter((g) => g.members?.[c.uid]).map((g) => g.id),
    birthday: { day: str(b?.day), month: str(b?.month), year: str(b?.year) },
  };
}

// Anniversaire saisi : vide → null ; jour, mois et année (facultative) d'une date qui existe, sinon undefined (erreur).
function birthdayIn(b: ContactFields['birthday']) {
  const year = b.year.trim();
  if (!b.day && !b.month && !year) return null;
  if (year && !/^\d{1,4}$/.test(year)) return undefined;
  const d = validDay({ day: Number(b.day), month: Number(b.month), ...(year && { year: Number(year) }) });
  return d && (!year || d.year) ? d : undefined;
}

// Valeurs gardées : clé d'origine (et attributs : contextes, libellé) ; nouvelles valeurs : clés n<index> libres.
function merge<T>(orig: Record<string, T> | undefined, list: Row[], get: (v: T) => string, make: (v: string, o?: T) => T) {
  const out: Record<string, T> = {};
  list.forEach((r, i) => {
    const v = r.value.trim();
    if (!v) return;
    const o = r.key ? orig?.[r.key] : undefined;
    let key = r.key;
    if (!o) for (let j = i; !key || orig?.[key] || out[key]; j++) key = `n${j}`;
    out[key] = o && get(o) === v ? o : make(v, o);
  });
  for (const [k, o] of Object.entries(orig ?? {})) if (!get(o) && !out[k]) out[k] = o;
  return out;
}

// Champ à valeur unique (entreprise, fonction, note) : seule la première entrée est éditée, les autres restent.
function single<F extends string>(orig: Record<string, { [P in F]?: string }> | undefined, field: F, v: string) {
  const out = { ...orig };
  const k = first(orig)?.[0];
  if (v) out[k ?? 'o'] = { ...(k ? orig![k] : {}), [field]: v } as { [P in F]?: string };
  else if (k) delete out[k];
  return out;
}

// Propriétés modifiées par rapport à la carte (pour une création : une carte réduite à son uid).
export function cardPatch(c: NewCard, f: ContactFields): Patch {
  const p: Patch = {};
  const put = <K extends keyof NewCard>(k: K, next: NewCard[K] & object) => {
    if (same(next, c[k])) return;
    p[k] = Object.keys(next).length ? next : null;
  };
  const name = f.name.trim();
  if (name !== fullName(c)) p.name = { ...c.name, full: name };
  put('emails', merge(c.emails, f.emails, (e) => e.address, (v, o) => ({ ...o, address: v })));
  put('phones', merge(c.phones, f.phones, (x) => x.number, (v, o) => ({ ...o, number: v })));
  put('addresses', merge(c.addresses, f.addresses, addressText, (v, o) => ({ contexts: o?.contexts, full: v })));
  put('organizations', single(c.organizations, 'name', f.company.trim()));
  put('titles', single(c.titles, 'name', f.role.trim()) as NewCard['titles'] & object);
  if (f.notes.trim() !== (first(c.notes)?.[1].note ?? '')) put('notes', single(c.notes, 'note', f.notes.trim()) as NewCard['notes'] & object);
  if (f.color !== colorOf(c)) Object.assign(p, colorPatch(c, f.color));
  const b = birthdayIn(f.birthday);
  if (b !== undefined && JSON.stringify(b) !== JSON.stringify(birthdayOf(c))) Object.assign(p, birthdayPatch(c, b));
  return p;
}

// Erreurs du formulaire : index de la ligne d'e-mail fautive. Les e-mails sont facultatifs (spec §5).
export function validate(f: ContactFields, cards: Card[], self?: string) {
  let email: { i: number; msg: string } | null = null;
  const filled = f.emails.map((r, i) => ({ v: r.value.trim(), i })).filter((r) => r.v);
  const seen = new Set<string>();
  for (const { v, i } of filled) {
    const dup = cards.find((c) => c.id !== self && !isGroup(c) && emailsOf(c).includes(v.toLowerCase()));
    if (!EMAIL.test(v)) email = { i, msg: t.contacts.emailInvalid };
    else if (seen.has(v.toLowerCase())) email = { i, msg: t.contacts.duplicateSelf };
    else if (dup) email = { i, msg: t.contacts.duplicate(fullName(dup)) };
    seen.add(v.toLowerCase());
    if (email) break;
  }
  return { name: f.name.trim() ? null : t.contacts.nameRequired, email, birthday: birthdayIn(f.birthday) === undefined ? t.contacts.dateInvalid : null };
}

function RowList({ label, item, list, kind, error, onChange }: { label: string; item: string; list: Row[]; kind: 'email' | 'tel' | 'text'; error?: { i: number; msg: string } | null; onChange: (l: Row[]) => void }) {
  return (
    <div className="ctf-field wide">
      <span>{label}</span>
      {list.map((r, i) => (
        <div className="ctf-row" key={i}>
          <input className={'set-input' + (error?.i === i ? ' bad' : '')} aria-label={`${item} ${i + 1}`} value={r.value} inputMode={kind === 'text' ? undefined : kind}
            onChange={(e) => onChange(list.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
          {list.length > 1 && (
            <button type="button" className="icon-btn sm" aria-label={t.contacts.removeRow(`${item} ${i + 1}`)} title={t.contacts.removeRow(`${item} ${i + 1}`)} onClick={() => onChange(list.filter((_, j) => j !== i))}>
              <Icon name="x" size={14} />
            </button>
          )}
        </div>
      ))}
      {error && <em>{error.msg}</em>}
      <button type="button" className="ct-chip add ctf-addrow" onClick={() => onChange([...list, { key: '', value: '' }])}>
        <Icon name="plus" size={13} />{t.contacts.addRow(item)}
      </button>
    </div>
  );
}

export interface FormResult { patch: Patch; groups: { add: string[]; remove: string[] } }

export function ContactForm({ card, seed, cards, onCancel, onSave, onCreateGroup }: {
  card: NewCard & { id?: string };
  seed?: Partial<ContactFields>;
  cards: Card[];
  onCancel: () => void;
  onSave: (r: FormResult) => Promise<boolean>;
  onCreateGroup: (name: string) => Promise<string | null>;
}) {
  const groups = cards.filter(isGroup).sort((a, b) => fullName(a).localeCompare(fullName(b), 'fr'));
  const [f, setF] = useState<ContactFields>(() => ({ ...fieldsOf(card, groups), ...seed }));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [newG, setNewG] = useState<string | null>(null);
  const skipNewG = useRef(false);
  // Dernière création à la volée et son groupe : la soumission l'attend (le clic sur « Créer » peut la précéder).
  const pendingG = useRef<Promise<string | null> | null>(null);
  const lastG = useRef<string | null>(null);
  const ref = useRef<HTMLFormElement>(null);
  useFocusTrap(ref, onCancel);
  const err = validate(f, cards, card.id);
  const setB = (b: Partial<ContactFields['birthday']>) => setF((x) => ({ ...x, birthday: { ...x.birthday, ...b } }));
  const set = (k: 'name' | 'company' | 'role' | 'notes') => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (err.name || err.email || err.birthday || busy) return;
    setBusy(true);
    const gid = await pendingG.current;
    const chosen = gid && !f.groups.includes(gid) ? [...f.groups, gid] : f.groups;
    const before = new Set(fieldsOf(card, groups).groups);
    const now = new Set(chosen);
    const ok = await onSave({ patch: cardPatch(card, f), groups: { add: chosen.filter((g) => !before.has(g)), remove: [...before].filter((g) => !now.has(g)) } });
    if (!ok) setBusy(false);
  };
  // Groupe créé à la volée (un nom déjà pris reprend le groupe existant) puis coché.
  const addGroup = async (name: string) => {
    const gid = groups.find((g) => norm(fullName(g)) === norm(name))?.id ?? await onCreateGroup(name);
    if (gid) setF((x) => ({ ...x, groups: x.groups.includes(gid) ? x.groups : [...x.groups, gid] }));
    lastG.current = gid;
    return gid;
  };
  const title = card.id ? t.contacts.formEdit : t.contacts.formNew;
  return (
    <div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <form ref={ref} className="modal ctf" onSubmit={(e) => void submit(e)} role="dialog" aria-modal="true" aria-label={title} noValidate>
        <div className="ctf-head">
          <Avatar name={f.name || '?'} color={f.color} size="lg" />
          <div className="modal-t">{title}</div>
        </div>
        <div className="ctf-grid">
          <label className="ctf-field wide">
            <span>{t.contacts.fullName}</span>
            <input className={'set-input' + (tried && err.name ? ' bad' : '')} value={f.name} onChange={set('name')} placeholder={t.contacts.namePh} />
            {tried && err.name && <em>{err.name}</em>}
          </label>
          <RowList label={t.contacts.emails} item={t.contacts.email} kind="email" list={f.emails} error={tried ? err.email : null} onChange={(emails) => setF((x) => ({ ...x, emails }))} />
          <RowList label={t.contacts.phones} item={t.contacts.phone} kind="tel" list={f.phones} onChange={(phones) => setF((x) => ({ ...x, phones }))} />
          <label className="ctf-field">
            <span>{t.contacts.company}</span>
            <input className="set-input" value={f.company} onChange={set('company')} />
          </label>
          <label className="ctf-field">
            <span>{t.contacts.role}</span>
            <input className="set-input" value={f.role} onChange={set('role')} />
          </label>
          <div className="ctf-field wide">
            <span>{t.contacts.birthday}</span>
            <div className="ctf-row">
              <select className={'set-input' + (tried && err.birthday ? ' bad' : '')} aria-label={t.contacts.birthdayDay} value={f.birthday.day} onChange={(e) => setB({ day: e.target.value })}>
                <option value="">{t.contacts.birthdayDay}</option>
                {Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
              </select>
              <select className={'set-input' + (tried && err.birthday ? ' bad' : '')} aria-label={t.contacts.birthdayMonth} value={f.birthday.month} onChange={(e) => setB({ month: e.target.value })}>
                <option value="">{t.contacts.birthdayMonth}</option>
                {MONTHS.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}
              </select>
              <input className={'set-input' + (tried && err.birthday ? ' bad' : '')} inputMode="numeric" aria-label={t.contacts.birthdayYear} placeholder={t.contacts.birthdayYear} value={f.birthday.year} onChange={(e) => setB({ year: e.target.value })} />
            </div>
            {tried && err.birthday && <em>{err.birthday}</em>}
          </div>
          <RowList label={t.contacts.addresses} item={t.contacts.address} kind="text" list={f.addresses} onChange={(addresses) => setF((x) => ({ ...x, addresses }))} />
          <div className="ctf-field wide">
            <span>{t.contacts.groups}</span>
            <div className="ct-chips">
              {groups.map((g) => {
                const on = f.groups.includes(g.id);
                return (
                  <button type="button" key={g.id} className={'ct-chip' + (on ? ' on' : '')} style={{ '--c': colorOf(g) } as CSSProperties} aria-pressed={on}
                    onClick={() => {
                      if (g.id === lastG.current) pendingG.current = null; // décoché ensuite : la soumission ne le remet pas
                      setF((x) => ({ ...x, groups: on ? x.groups.filter((y) => y !== g.id) : [...x.groups, g.id] }));
                    }}>
                    {on ? <Icon name="check" size={13} /> : <span className="ct-dot" />}
                    {fullName(g)}
                  </button>
                );
              })}
              {newG === null ? (
                <button type="button" className="ct-chip add" onClick={() => (skipNewG.current = false, setNewG(''))}>
                  <Icon name="plus" size={13} />{t.contacts.newGroup}
                </button>
              ) : (
                // Échap n'annule que la saisie du groupe : arrêté en capture, avant le piège de focus qui fermerait le formulaire.
                <span className="ct-newg">
                  <input autoFocus value={newG} placeholder={t.contacts.groupNamePh} aria-label={t.contacts.groupNamePh} onChange={(e) => setNewG(e.target.value)}
                    onKeyDownCapture={(e) => {
                      if (e.key !== 'Escape') return;
                      e.stopPropagation();
                      skipNewG.current = true;
                      setNewG(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      e.preventDefault();
                      e.currentTarget.blur();
                    }}
                    onBlur={(e) => {
                      const n = e.currentTarget.value.trim();
                      setNewG(null);
                      if (!skipNewG.current && n) pendingG.current = addGroup(n);
                      skipNewG.current = false;
                    }} />
                </span>
              )}
            </div>
          </div>
          <div className="ctf-field wide">
            <span>{t.contacts.colorLabel}</span>
            <div className="ct-swatches">
              {CT_COLORS.map((c) => (
                <button type="button" key={c} className={'ct-sw' + (f.color === c ? ' on' : '')} style={{ background: c }} title={c} aria-label={c} aria-pressed={f.color === c} onClick={() => setF((x) => ({ ...x, color: c }))} />
              ))}
            </div>
          </div>
          <label className="ctf-field wide">
            <span>{t.contacts.notes}</span>
            <textarea className="set-input" rows={3} value={f.notes} onChange={set('notes')} placeholder={t.contacts.notesPh} />
          </label>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-soft" onClick={onCancel}>{t.contacts.cancel}</button>
          <button type="submit" className="btn-primary" disabled={busy}>{card.id ? t.contacts.save : t.contacts.create}</button>
        </div>
      </form>
    </div>
  );
}
