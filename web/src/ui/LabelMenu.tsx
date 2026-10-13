// Menu d'étiquettes (portage de design/mail-views.jsx : LabelMenu) : appliquer, retirer, créer.
import { useEffect, useRef, useState } from 'react';
import { t } from '../strings';
import { PALETTE, type Label } from './bits';
import { Icon } from './icons';

// Formulaire de création : nom et couleur. Échap ou « Annuler » appellent onCancel.
export function LabelCreate({ onCreate, onCancel }: { onCreate: (name: string, color: string) => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(PALETTE[0]);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const submit = () => {
    const n = name.trim();
    if (n) onCreate(n, color);
  };
  return (
    <div className="label-create">
      <input
        ref={input}
        value={name}
        aria-label={t.labels.name}
        placeholder={t.labels.name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submit();
          if (e.key === 'Escape') {
            e.stopPropagation();
            onCancel();
          }
        }}
      />
      <div className="swatches">
        {PALETTE.map((c) => (
          <button key={c} type="button" className={'sw' + (color === c ? ' on' : '')} style={{ background: c }} aria-label={t.labels.color(c)} title={t.labels.color(c)} aria-pressed={color === c} onClick={() => setColor(c)} />
        ))}
      </div>
      <div className="lc-foot">
        <button type="button" className="btn-primary lc-create" disabled={!name.trim()} onClick={submit}>{t.labels.createBtn}</button>
        <button type="button" className="icon-btn sm" onClick={onCancel}>{t.labels.cancel}</button>
      </div>
    </div>
  );
}

export function LabelMenu({ labels, active, onToggle, onCreate }: { labels: Label[]; active: string[]; onToggle: (id: string, on: boolean) => void; onCreate: (name: string, color: string) => void }) {
  const [creating, setCreating] = useState(false);
  return (
    <div className="label-menu" onClick={(e) => e.stopPropagation()}>
      <div className="label-list scroll">
        {labels.map((l) => {
          const on = active.includes(l.id);
          return (
            <button key={l.id} type="button" className="pop-item" aria-pressed={on} onClick={() => onToggle(l.id, !on)}>
              <span className="dot lm-dot" style={{ background: l.color }} />
              {l.name}
              {on && <Icon name="check" size={16} className="pop-check" />}
            </button>
          );
        })}
      </div>
      <div className="um-sep" />
      {creating ? (
        <LabelCreate
          onCreate={(n, c) => {
            onCreate(n, c);
            setCreating(false);
          }}
          onCancel={() => setCreating(false)}
        />
      ) : (
        <button type="button" className="pop-item create" onClick={() => setCreating(true)}>
          <Icon name="plus" size={16} className="ico" /> {t.labels.create}
        </button>
      )}
    </div>
  );
}
