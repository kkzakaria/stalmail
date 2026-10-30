// Import de contacts (spec §6, maquette import.html) : fichier vCard ou CSV (Google, Outlook) déposé, plan affiché, rien n'est
// écrit avant validation. Ordre : cartes et groupes créés (par lots), puis mises à jour (complément et membres).
import { useMemo, useRef, useState, type DragEvent } from 'react';
import { useFocusTrap } from '../../app/useFocusTrap';
import type { ContactStore } from '../../jmap/contactStore';
import { addressText, emailsOf, fullName, isGroup, type Card, type NewCard } from '../../jmap/contacts';
import { looksLikeCsv, parseGoogleCsv } from '../../jmap/gcsv';
import { carryChoice, importCalls, planImport, type Gain, type ImportPlan } from '../../jmap/importPlan';
import { parseVcf } from '../../jmap/vcard';
import { t } from '../../strings';
import { Icon } from '../icons';

const SHOWN = 5; // lignes visibles par liste avant « … N autres »
const STEP = 200; // « … N autres » : lignes ajoutées par clic (plusieurs milliers d'entrées possibles)
const LABEL: Record<Gain['field'], string> = {
  emails: t.contacts.email, phones: t.contacts.phone, addresses: t.contacts.address, organizations: t.contacts.company,
  titles: t.contacts.role, name: t.contacts.fullName, groups: t.contacts.groupsCard,
};

// Valeurs actuelles du carnet pour un champ complété.
function current(c: Card | undefined, field: Gain['field'], cards: Card[]): string[] {
  if (!c) return [];
  const v = <T,>(m: Record<string, T> | undefined, f: (x: T) => string | undefined) => Object.values(m ?? {}).map(f).filter((x): x is string => !!x?.trim());
  switch (field) {
    case 'emails': return v(c.emails, (x) => x.address);
    case 'phones': return v(c.phones, (x) => x.number);
    case 'addresses': return v(c.addresses, addressText);
    case 'organizations': return v(c.organizations, (x) => x.name);
    case 'titles': return v(c.titles, (x) => x.name);
    case 'name': return c.name?.full?.trim() || c.name?.components?.length ? [fullName(c)] : [];
    case 'groups': return cards.filter((g) => isGroup(g) && g.members?.[c.uid]).map(fullName);
  }
}

export function ImportDialog({ store, target, onClose, onToast }: {
  store: ContactStore;
  target?: string; // nom du groupe : « Importer dans… »
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [plan, setPlan] = useState<{ p: ImportPlan; existing: Card[]; incoming: NewCard[] } | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState({ added: SHOWN, updated: SHOWN, ambiguous: SHOWN });
  const more = (k: keyof typeof shown) => setShown((s) => ({ ...s, [k]: s[k] + STEP }));
  const [over, setOver] = useState(false);
  useFocusTrap(ref, () => !busy && onClose());

  const read = async (file?: File) => {
    if (!file) return;
    setMsg(t.contacts.importReading);
    try {
      const text = await file.text();
      const incoming = looksLikeCsv(file.name, text) ? parseGoogleCsv(text) : parseVcf(text);
      if (!incoming.length) return setMsg(t.contacts.importUnreadable);
      // P. ex. un CSV d'une autre source : des lignes lues, aucune colonne d'e-mail ni de téléphone reconnue.
      if (!incoming.some((c) => emailsOf(c).some((e) => e.trim()) || Object.values(c.phones ?? {}).some((p) => p.number.trim()))) return setMsg(t.contacts.importNoCoords);
      const existing = store.getState().cards;
      const p = planImport(incoming, existing, target);
      setPlan({ p, existing, incoming });
      setChosen(new Set([...p.added.map((c) => c.uid), ...p.updated.map((u) => u.id)]));
      setMsg(null);
    } catch {
      setMsg(t.contacts.importUnreadable);
    }
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void read(e.dataTransfer.files[0]);
  };
  const toggle = (k: string) => setChosen((s) => {
    const n = new Set(s);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    return n;
  });

  const p = plan?.p;
  const byId = useMemo(() => new Map(plan?.existing.map((c) => [c.id, c])), [plan]);
  const joins = p ? Object.values(p.groups.join).reduce((n, l) => n + l.length, 0) : 0;
  const nNew = p ? p.added.filter((c) => chosen.has(c.uid)).length : 0;
  const nUpd = p ? p.updated.filter((u) => chosen.has(u.id)).length : 0;

  const apply = async () => {
    if (!plan) return;
    setBusy(true);
    try {
      // Plan refait sur le carnet à jour : un changement reçu pendant la validation n'est pas écrasé.
      const existing = store.getState().cards;
      const next = planImport(plan.incoming, existing, target);
      const keep = carryChoice(plan.p, chosen, next);
      const { create, update } = importCalls(next, keep, existing);
      if (create.length) await store.create(create);
      await store.updateMany(update);
      onToast(t.contacts.imported(next.added.filter((c) => keep.has(c.uid)).length, next.updated.filter((u) => keep.has(u.id)).length));
      onClose();
    } catch {
      // Rien de masqué : le message reste ; un nouvel essai repasse par le plan (sans doublon).
      setFailed(true);
      setBusy(false);
    }
  };

  const sum: [number, string, string][] = p ? [
    [p.added.length, t.contacts.sumNew(p.added.length), 'new'],
    [p.updated.length, t.contacts.sumUpd, 'upd'],
    [p.same, t.contacts.sumSame(p.same), ''],
    [p.noEmailNoPhone, t.contacts.sumNoEmailNoPhone(p.noEmailNoPhone), ''],
    [p.ambiguous.length, t.contacts.sumAmbiguous, 'amb'],
    [p.groups.create.length, t.contacts.sumGroups(p.groups.create.length), ''],
    [joins, t.contacts.sumJoins(joins), ''],
  ] : [];
  const added = p ? p.added.slice(0, shown.added) : [];
  const updated = p ? p.updated.slice(0, shown.updated) : [];
  const ambiguous = p ? p.ambiguous.slice(0, shown.ambiguous) : [];

  return (
    <div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => e.preventDefault()}>
      <div ref={ref} className="modal ct-imp" role="dialog" aria-modal="true" aria-labelledby="imp-t">
        <div className="ct-imp-hd">
          <div className="modal-t" id="imp-t">{target ? t.contacts.importTitleInto(target) : t.contacts.importTitle}</div>
          <button type="button" className="icon-btn sm" onClick={onClose} disabled={busy} aria-label={t.contacts.close} title={t.contacts.close}><Icon name="x" size={15} /></button>
        </div>

        {!p ? (
          <div className={'ct-imp-drop' + (over ? ' over' : '')} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
            <Icon name="upload" size={22} />
            <p>{t.contacts.importDrop}</p>
            <button type="button" className="btn-soft" onClick={() => input.current?.click()}>{t.contacts.importPick}</button>
            <input ref={input} type="file" hidden accept=".vcf,.csv,text/vcard,text/csv" aria-label={t.contacts.importInput}
              onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} />
            {msg && <p className="ct-imp-msg" role="status">{msg}</p>}
          </div>
        ) : (
          <>
            <div className="ct-imp-sum" aria-label={t.contacts.importTitle}>
              {sum.filter(([n], i) => n || i < 2).map(([n, label, cls]) => <span key={label} className={cls}><b>{n}</b> {label}</span>)}
            </div>
            <div className="ct-imp-body scroll">
              {!p.added.length && !p.updated.length && <p className="ct-hint">{t.contacts.nothingNew}</p>}
              {p.added.length > 0 && (
                <section aria-label={t.contacts.secNew}>
                  <div className="ct-imp-sec">{t.contacts.secNew}</div>
                  {added.map((c) => (
                    <label className="ct-imp-row" key={c.uid}>
                      <input type="checkbox" checked={chosen.has(c.uid)} onChange={() => toggle(c.uid)} disabled={busy} />
                      <b>{fullName(c)}</b><span>{Object.values(c.emails ?? {})[0]?.address ?? Object.values(c.phones ?? {})[0]?.number}</span>
                    </label>
                  ))}
                  {p.added.length > shown.added && <button type="button" className="ct-imp-more" onClick={() => more('added')}>{t.contacts.more(p.added.length - shown.added)}</button>}
                </section>
              )}
              {p.updated.length > 0 && (
                <section aria-label={t.contacts.secUpd}>
                  <div className="ct-imp-sec">{t.contacts.secUpd}</div>
                  <p className="ct-hint">{t.contacts.secUpdHint}</p>
                  {updated.map((u) => (
                    <div className="ct-imp-row upd" key={u.id}>
                      <label><input type="checkbox" checked={chosen.has(u.id)} onChange={() => toggle(u.id)} disabled={busy} /><b>{u.name}</b></label>
                      <div className="ct-imp-diff">
                        <span /><span className="h">{t.contacts.inBook}</span><span className="h">{t.contacts.inFile}</span>
                        {u.gains.map((g) => (
                          <div className="ct-imp-g" key={g.field}>
                            <span className="h">{LABEL[g.field]}</span>
                            <span className="old">{current(byId.get(u.id), g.field, plan!.existing).join(', ') || '—'}</span>
                            <span className="nw">{g.values.map((v) => `+ ${v}`).join(', ')}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                  {p.updated.length > shown.updated && <button type="button" className="ct-imp-more" onClick={() => more('updated')}>{t.contacts.more(p.updated.length - shown.updated)}</button>}
                </section>
              )}
              {p.ambiguous.length > 0 && (
                <section aria-label={t.contacts.secAmbiguous}>
                  <div className="ct-imp-sec">{t.contacts.secAmbiguous}</div>
                  {ambiguous.map((a, i) => (
                    <div className="ct-imp-row amb" key={i}>
                      <b>{a.name}</b><span>{[...a.emails, ...(a.phones ?? [])].join(', ')}</span>
                      <small>{a.phones ? (a.reason === 'several' ? t.contacts.ambSeveralPhone : t.contacts.ambSharedPhone) : a.reason === 'several' ? t.contacts.ambSeveral : t.contacts.ambShared}</small>
                    </div>
                  ))}
                  {p.ambiguous.length > shown.ambiguous && <button type="button" className="ct-imp-more" onClick={() => more('ambiguous')}>{t.contacts.more(p.ambiguous.length - shown.ambiguous)}</button>}
                </section>
              )}
            </div>
            {failed && <p className="ct-imp-msg err" role="alert">{t.contacts.importFailed}</p>}
            <div className="modal-actions">
              <button type="button" className="btn-soft" onClick={onClose} disabled={busy}>{failed ? t.contacts.close : t.contacts.cancel}</button>
              {!failed && (
                <button type="button" className="btn-primary" onClick={() => void apply()} disabled={busy || !(nNew + nUpd)}>
                  {busy ? t.contacts.importing : t.contacts.importGo(nNew, nUpd)}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
