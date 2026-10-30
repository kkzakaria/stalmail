// Petits éléments partagés du carnet : menu déroulant et ses options, icône de groupe (portage de CtMenu, CtOpt,
// GroupIcon, design/mail-contacts.jsx).
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { colorOf } from '../../jmap/cardColor';
import { photoOf, type Card } from '../../jmap/contacts';
import { Icon } from '../icons';

// Échap ferme le menu (ou la palette) ouvert et rien d'autre : écouteur en capture sur window, avant celui de la vue
// qui fermerait la fiche, quel que soit l'élément qui a le focus.
export function useEscape(close: () => void) {
  const ref = useRef(close);
  ref.current = close;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      ref.current();
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, []);
}

export function CtMenu({ onClose, children, width }: { onClose: () => void; children: ReactNode; width?: number }) {
  useEscape(onClose);
  return (
    <>
      <div className="ct-menu-scrim" onClick={onClose} />
      <div className="popover ct-menu" role="menu" style={{ minWidth: width ?? 230 }}>
        {children}
      </div>
    </>
  );
}

export function CtOpt({ on, dot, icon, label, n, onClick }: { on?: boolean; dot?: string; icon?: string; label: string; n?: number; onClick: () => void }) {
  return (
    <button type="button" role="menuitemradio" aria-checked={!!on} className={'pop-item ct-opt' + (on ? ' on' : '')} onClick={onClick}>
      {dot ? <span className="ct-dot" style={{ background: dot }} /> : <Icon name={icon ?? 'tag'} size={16} className="ico" />}
      <span className="ct-opt-l">{label}</span>
      {n != null && <small>{n}</small>}
      {on && <Icon name="check" size={15} className="ct-opt-ck" />}
    </button>
  );
}

export function GroupIcon({ group, size = 16, xl }: { group: Card; size?: number; xl?: boolean }) {
  const img = photoOf(group);
  const style = { '--c': colorOf(group), ...(img && { backgroundImage: `url("${img}")` }) } as CSSProperties;
  return (
    <span className={'ct-gic' + (img ? ' img' : '') + (xl ? ' xl' : '')} style={style} aria-hidden="true">
      {!img && <Icon name="users" size={size} />}
    </span>
  );
}
