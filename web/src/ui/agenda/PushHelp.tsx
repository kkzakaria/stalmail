// Écran d'aide des rappels : pourquoi les notifications sont impossibles ici, et comment y remédier.
import { useRef } from 'react';
import { useFocusTrap } from '../../app/useFocusTrap';
import type { PushSupport } from '../../jmap/webpush';
import { t } from '../../strings';
import { Icon } from '../icons';

export type HelpCause = Exclude<PushSupport, 'ok'>;
export const isHelpCause = (s: string): s is HelpCause => s !== 'android' && Object.hasOwn(t.calendar.help, s);

export function PushHelp({ cause, onClose }: { cause: HelpCause; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose);
  // Android sans Web Push dans ce navigateur : l'application installée (Chrome) le reçoit.
  const text = cause === 'unsupported' && /Android/.test(navigator.userAgent) ? t.calendar.help.android : t.calendar.help[cause];
  return (
    <div className="modal-scrim" onClick={onClose}>
      <div ref={ref} className="modal" role="dialog" aria-modal="true" aria-labelledby="push-help-t" aria-describedby="push-help-d" onClick={(e) => e.stopPropagation()}>
        <div className="modal-ic">
          <Icon name="bell" size={20} />
        </div>
        <div className="modal-t" id="push-help-t">{t.calendar.helpTitle}</div>
        <p className="modal-d" id="push-help-d">{text}</p>
        <div className="modal-actions">
          <button type="button" className="btn-primary" onClick={onClose}>{t.calendar.helpOk}</button>
        </div>
      </div>
    </div>
  );
}
