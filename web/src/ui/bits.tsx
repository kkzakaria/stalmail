// Petits éléments partagés (portage de design/mail-icons.jsx : Avatar, Tag) et couleurs.
import type { CSSProperties } from 'react';
import type { Address } from '../jmap/mail';
import { t } from '../strings';
import { Icon } from './icons';

export const PALETTE = ['#2a6fdb', '#7a5ae0', '#1f8a5b', '#d6932b', '#c2417a', '#0a9396', '#d6493b'];

// Couleur stable (FNV-1a) : même nom → même couleur sur tous les appareils (spec §6).
export function colorFor(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return PALETTE[(h >>> 0) % PALETTE.length];
}

export function initialsOf(name: string) {
  const p = name.trim().split(/\s+/).filter(Boolean);
  if (!p.length) return '?';
  if (p.length === 1) return p[0].slice(0, 2).toUpperCase();
  return (p[0][0] + p[p.length - 1][0]).toUpperCase();
}

export const nameOf = (a?: Address | null) => (a ? a.name || a.email : '');

export function Avatar({ name, color, size = 'md' }: { name: string; color: string; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <div className={'avatar' + (size === 'md' ? '' : ` ${size}`)} style={{ background: color }} aria-hidden="true">
      {initialsOf(name)}
    </div>
  );
}

export interface Label { id: string; name: string; color: string }

export function Tag({ label, onRemove }: { label: Label; onRemove?: (id: string) => void }) {
  const style = { '--tag-fg': label.color, '--tag-bg': `color-mix(in oklab, ${label.color} 11%, var(--surface))` } as CSSProperties;
  return (
    <span className={'tag' + (onRemove ? ' removable' : '')} style={style}>
      <span className="tdot" />
      {label.name}
      {onRemove && (
        <button type="button" className="tag-x" aria-label={t.reader.removeLabel(label.name)} title={t.reader.removeLabel(label.name)} onClick={(e) => { e.stopPropagation(); onRemove(label.id); }}>
          <Icon name="x" size={11} />
        </button>
      )}
    </span>
  );
}
