// Éditeur de règle (spec §5.3) : « Si <champ> <opérateur> <valeurs> alors <actions> », une seule condition.
import { useRef, useState } from 'react';
import { useFocusTrap } from '../app/useFocusTrap';
import { normalizeEntry, summarize, type Field, type Op, type RuleForm } from '../jmap/filters';
import type { Mailbox, Roles } from '../jmap/mail';
import { t } from '../strings';
import type { Label } from './bits';

const L = t.filters;
export const ARCHIVE_PENDING = '__archive'; // « Archivés » pas encore créée : l'id vient d'ensureArchive à l'enregistrement
const OPS: Record<Field, Op[]> = { from: ['is', 'contains', 'domain'], to: ['is', 'contains', 'domain'], subject: ['contains', 'is'] };
const opName = (f: Field, o: Op) => (f === 'subject' && o === 'is' ? L.summary.op.exactly : L.summary.op[o]);

// Valeurs normalisées, ou message d'erreur
function parseValues(raw: string, field: Field, op: Op): { values: string[] } | { error: string } {
  const values = raw.split(',').map((v) => v.trim()).filter(Boolean);
  if (!values.length) return { error: L.editor.needValue };
  if (values.length > 64) return { error: L.editor.tooMany };
  if (field === 'subject') return { values };
  if (op === 'is') {
    const bad = values.find((v) => !normalizeEntry(v) || v.startsWith('@'));
    return bad ? { error: L.editor.badAddress(bad) } : { values: values.map((v) => v.toLowerCase()) };
  }
  if (op === 'domain') {
    const bad = values.find((v) => v.includes('@') || /\s/.test(v));
    return bad ? { error: L.editor.badDomain(bad) } : { values: values.map((v) => v.toLowerCase()) };
  }
  return { values: values.map((v) => v.toLowerCase()) };
}

export function RuleEditor({ initial, mailboxes, labels, roles, title, onSave, ensureArchive, onClose }: {
  initial: RuleForm; mailboxes: Mailbox[]; labels: Label[]; roles: Roles; title: string;
  onSave: (f: RuleForm) => Promise<void>; ensureArchive: () => Promise<string>; onClose: () => void;
}) {
  const ref = useRef<HTMLFormElement>(null);
  useFocusTrap(ref, onClose);
  const [field, setField] = useState(initial.field);
  const [op, setOp] = useState(initial.op);
  const [raw, setRaw] = useState(initial.values.join(', '));
  const [moveTo, setMoveTo] = useState(initial.moveTo ?? '');
  const [lbls, setLbls] = useState(initial.labels);
  const [seen, setSeen] = useState(initial.seen);
  const [flag, setFlag] = useState(initial.flag);
  const [name, setName] = useState(initial.name);
  const [touched, setTouched] = useState(!!initial.name);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const boxName = (id: string) =>
    id === ARCHIVE_PENDING ? t.folders.archive : mailboxes.find((m) => m.id === id)?.name ?? labels.find((l) => l.id === id)?.name ?? null;
  const draft = (values: string[]): RuleForm => ({ name, field, op, values, moveTo: moveTo || null, labels: lbls, seen, flag });
  const shown = touched ? name : summarize(draft(raw.split(',').map((v) => v.trim()).filter(Boolean)), boxName).slice(0, 60);

  const folders: { id: string; name: string }[] = [
    { id: roles.archive ?? ARCHIVE_PENDING, name: t.folders.archive },
    ...(['trash', 'junk'] as const).filter((r) => roles[r]).map((r) => ({ id: roles[r]!, name: t.folders[r] })),
    ...labels.map((l) => ({ id: l.id, name: l.name })),
  ];
  // règle existante rangeant dans une boîte hors de la liste (Envoyés, supprimée…) : on la garde choisie
  if (moveTo && !folders.some((f) => f.id === moveTo)) folders.push({ id: moveTo, name: boxName(moveTo) ?? L.summary.deleted });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = parseValues(raw, field, op);
    if ('error' in v) return setErr(v.error);
    if (!moveTo && !lbls.length && !seen && !flag) return setErr(L.needAction);
    setErr(null);
    setBusy(true);
    try {
      const target = moveTo === ARCHIVE_PENDING ? await ensureArchive() : moveTo; // l'id renvoyé : `mailboxes` n'est pas encore à jour
      await onSave({ ...draft(v.values), name: shown.trim() || shown, moveTo: target || null });
    } catch {
      setErr(L.saveFailed);
      setBusy(false);
    }
  };

  return (
    <div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form ref={ref} className="modal ctf" role="dialog" aria-modal="true" aria-label={title} noValidate onSubmit={(e) => void submit(e)}>
        <div className="ctf-head"><div className="modal-t">{title}</div></div>
        <div className="ctf-grid">
          <div className="ctf-field wide">
            <span>{L.editor.if}</span>
            <select className="set-input" aria-label={L.editor.if} value={field} onChange={(e) => {
              const f = e.target.value as Field;
              setField(f);
              if (!OPS[f].includes(op)) setOp(OPS[f][0]);
            }}>
              {(['from', 'to', 'subject'] as Field[]).map((f) => <option key={f} value={f}>{L.summary.who[f]}</option>)}
            </select>
            <select className="set-input" aria-label={L.editor.operator} value={op} onChange={(e) => setOp(e.target.value as Op)}>
              {OPS[field].map((o) => <option key={o} value={o}>{opName(field, o)}</option>)}
            </select>
            <input className="set-input" aria-label={L.editor.values} placeholder={L.editor.valuesHint} value={raw} onChange={(e) => setRaw(e.target.value)} />
          </div>
          <div className="ctf-field wide">
            <span>{L.editor.then}</span>
            <select className="set-input" aria-label={L.editor.moveTo} value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
              <option value="">{L.editor.moveNone}</option>
              {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
            {!!labels.length && (
              <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
                <legend>{L.editor.addLabels}</legend>
                {labels.map((l) => (
                  <label key={l.id} style={{ display: 'block' }}>
                    <input type="checkbox" checked={lbls.includes(l.id)} onChange={(e) => setLbls(e.target.checked ? [...lbls, l.id] : lbls.filter((x) => x !== l.id))} /> {l.name}
                  </label>
                ))}
              </fieldset>
            )}
            <label style={{ display: 'block' }}><input type="checkbox" checked={seen} onChange={(e) => setSeen(e.target.checked)} /> {L.editor.seen}</label>
            <label style={{ display: 'block' }}><input type="checkbox" checked={flag} onChange={(e) => setFlag(e.target.checked)} /> {L.editor.flag}</label>
          </div>
          <label className="ctf-field wide">
            <span>{L.editor.name}</span>
            <input className="set-input" value={shown} onChange={(e) => { setName(e.target.value); setTouched(true); }} />
          </label>
        </div>
        {err && <div className="set-row-desc" role="alert" style={{ color: '#d6493b', padding: '0 0 8px' }}>{err}</div>}
        <div className="modal-actions">
          <button type="button" className="btn-soft" onClick={onClose}>{L.cancel}</button>
          <button type="submit" className="btn-primary" disabled={busy}>{L.save}</button>
        </div>
      </form>
    </div>
  );
}
