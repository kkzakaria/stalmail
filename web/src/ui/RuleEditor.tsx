// Éditeur de règle (spec §5.3) : « Si <champ> <opérateur> <valeurs> alors <actions> », une seule condition.
import { useRef, useState } from 'react';
import { useFocusTrap } from '../app/useFocusTrap';
import { forwardError, parseForwardTarget, parseValues, summarize, type Field, type Op, type RuleForm } from '../jmap/filters';
import type { Mailbox, Roles } from '../jmap/mail';
import { t } from '../strings';
import type { Label } from './bits';

const L = t.filters;
export const ARCHIVE_PENDING = '__archive'; // « Archivés » pas encore créée : l'id vient d'ensureArchive à l'enregistrement
const OPS: Record<Field, Op[]> = { from: ['is', 'contains', 'domain'], to: ['is', 'contains', 'domain'], subject: ['contains', 'is'] };
const opName = (f: Field, o: Op) => (f === 'subject' && o === 'is' ? L.summary.op.exactly : L.summary.op[o]);

export function RuleEditor({ initial, mailboxes, labels, roles, mine, title, onSave, ensureArchive, onClose }: {
  initial: RuleForm; mailboxes: Mailbox[]; labels: Label[]; roles: Roles; mine: string[]; title: string;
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
  const [fwdOn, setFwdOn] = useState(!!initial.forward);
  const [fwdTo, setFwdTo] = useState(initial.forward?.to ?? '');
  const [keep, setKeep] = useState(initial.forward?.keepCopy ?? true);
  const [name, setName] = useState(initial.name);
  const [touched, setTouched] = useState(!!initial.name);
  const ghosts = initial.labels.filter((id) => !labels.some((l) => l.id === id)); // étiquette supprimée mais encore citée par la règle
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const boxName = (id: string) =>
    id === ARCHIVE_PENDING ? t.folders.archive : mailboxes.find((m) => m.id === id)?.name ?? labels.find((l) => l.id === id)?.name ?? null;
  const ghostName = (id: string) => {
    const m = mailboxes.find((x) => x.id === id);
    return m ? (m.role && m.role in t.folders ? t.folders[m.role as keyof typeof t.folders] : m.name) : L.editor.deletedLabel;
  };
  const noCopy = fwdOn && !keep; // rien n'est gardé : ranger, étiquettes, lu et favori n'ont plus d'objet
  const draft = (values: string[]): RuleForm => ({
    name, field, op, values, moveTo: !noCopy && moveTo || null, labels: noCopy ? [] : lbls, seen: !noCopy && seen, flag: !noCopy && flag,
    forward: fwdOn ? { to: fwdTo.trim().toLowerCase(), keepCopy: keep } : null,
  });
  const summary = summarize(draft(raw.split(',').map((v) => v.trim()).filter(Boolean)), boxName).slice(0, 60);
  const shown = touched ? name : summary;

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
    if (!moveTo && !lbls.length && !seen && !flag && !fwdOn) return setErr(L.needAction);
    const fwd = fwdOn ? parseForwardTarget(fwdTo, mine) : null;
    if (fwd && 'error' in fwd) return setErr(fwd.error);
    setErr(null);
    setBusy(true);
    try {
      const target = moveTo === ARCHIVE_PENDING && !noCopy ? await ensureArchive() : moveTo; // l'id renvoyé : `mailboxes` n'est pas encore à jour
      await onSave({ ...draft(v.values), name: (touched ? name.trim() : '') || summary, moveTo: !noCopy && target || null, forward: fwd && 'to' in fwd ? { to: fwd.to, keepCopy: keep } : null });
    } catch (e) {
      setErr(forwardError(e));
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
            <select className="set-input" aria-label={L.editor.moveTo} disabled={noCopy} value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
              <option value="">{L.editor.moveNone}</option>
              {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
            {(!!labels.length || !!ghosts.length) && (
              <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
                <legend>{L.editor.addLabels}</legend>
                {labels.map((l) => (
                  <label key={l.id} style={{ display: 'block' }}>
                    <input type="checkbox" disabled={noCopy} checked={lbls.includes(l.id)} onChange={(e) => setLbls(e.target.checked ? [...lbls, l.id] : lbls.filter((x) => x !== l.id))} /> {l.name}
                  </label>
                ))}
                {ghosts.map((id) => (
                  <label key={id} style={{ display: 'block' }}>
                    <input type="checkbox" disabled={noCopy} checked={lbls.includes(id)} onChange={(e) => setLbls(e.target.checked ? [...lbls, id] : lbls.filter((x) => x !== id))} /> {ghostName(id)}
                  </label>
                ))}
              </fieldset>
            )}
            <label style={{ display: 'block' }}><input type="checkbox" disabled={noCopy} checked={seen} onChange={(e) => setSeen(e.target.checked)} /> {L.editor.seen}</label>
            <label style={{ display: 'block' }}><input type="checkbox" disabled={noCopy} checked={flag} onChange={(e) => setFlag(e.target.checked)} /> {L.editor.flag}</label>
            <label style={{ display: 'block' }}><input type="checkbox" checked={fwdOn} onChange={(e) => setFwdOn(e.target.checked)} /> {L.editor.forward}</label>
            {fwdOn && (
              <>
                <input className="set-input" type="email" aria-label={L.editor.forwardTo} value={fwdTo} onChange={(e) => setFwdTo(e.target.value)} />
                <label style={{ display: 'block' }}><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> {L.editor.forwardKeep}</label>
                {!keep && <div className="set-row-desc">{L.forward.lossNote}</div>}
                {!mine.length && <div className="set-row-desc">{L.forward.noMine}</div>}
              </>
            )}
          </div>
          <label className="ctf-field wide">
            <span>{L.editor.name}</span>
            <input className="set-input" value={shown} onChange={(e) => { setName(e.target.value); setTouched(true); }} />
          </label>
        </div>
        {err && <div className="set-row-desc" role="alert" style={{ color: '#d6493b', padding: '0 0 8px' }}>{err}</div>}
        <div className="modal-actions">
          <button type="button" className="btn-soft" onClick={onClose}>{L.cancel}</button>
          <button type="submit" className="btn-primary" disabled={busy || (fwdOn && !mine.length)}>{L.save}</button>
        </div>
      </form>
    </div>
  );
}
