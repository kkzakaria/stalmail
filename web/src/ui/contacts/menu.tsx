// Menu déroulant ancré sous un bouton et ses options (portage de CtMenu, CtOpt, design/mail-contacts.jsx).
import type { ReactNode } from 'react';
import { Icon } from '../icons';

export function CtMenu({ onClose, children, width }: { onClose: () => void; children: ReactNode; width?: number }) {
  return (
    <>
      <div className="ct-menu-scrim" onClick={onClose} />
      <div className="popover ct-menu" role="menu" style={{ minWidth: width ?? 230 }} onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), onClose())}>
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
