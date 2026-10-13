// Popover (bureau) et feuille (tactile) : focus piégé, Échap ferme, focus rendu à la fermeture (spec §7.5).
import { useRef, type ReactNode } from 'react';
import { useFocusTrap } from '../app/useFocusTrap';
import { t } from '../strings';
import { Icon } from './icons';

export interface Point { x: number; y: number }

// Position sous un élément, sans déborder de la fenêtre.
export function below(el: HTMLElement, width: number, align: 'left' | 'right' = 'left'): Point {
  const r = el.getBoundingClientRect();
  const x = align === 'right' ? r.right - width : r.left;
  return { x: Math.max(8, Math.min(x, innerWidth - width - 8)), y: r.bottom + 6 };
}

export function Popover({ at, title, width = 252, onClose, children }: { at: Point; title?: string; width?: number; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose);
  return (
    <>
      <div className="pop-scrim" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />
      <div ref={ref} tabIndex={-1} role="dialog" aria-label={title} className="popover" style={{ position: 'fixed', left: at.x, top: Math.max(8, Math.min(at.y, innerHeight - 320)), minWidth: width, zIndex: 60 }}>
        {title && <div className="ph">{title}</div>}
        {children}
      </div>
    </>
  );
}

export function Sheet({ title, sub, head, label, className, onClose, children }: { title: string; sub?: string; head?: ReactNode; label?: string; className?: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose);
  return (
    <>
      <div className="sheet-scrim" onClick={onClose} />
      <div ref={ref} tabIndex={-1} className={'sheet' + (className ? ` ${className}` : '')} role="dialog" aria-modal="true" aria-label={label ?? title}>
        <div className="sheet-grab" />
        <div className="sheet-head">
          {head}
          <div className="sheet-meta">
            <b>{title}</b>
            {sub && <span>{sub}</span>}
          </div>
          <button type="button" className="icon-btn sm" onClick={onClose} aria-label={t.common.close} title={t.common.close}>
            <Icon name="x" size={17} />
          </button>
        </div>
        <div className="sheet-body scroll">{children}</div>
      </div>
    </>
  );
}
