// Confirmation du blocage d'un expéditeur : adresse seule, ou tout le domaine quand c'est permis.
import { useRef, useState } from 'react';
import { domainOf } from '../app/block';
import { useFocusTrap } from '../app/useFocusTrap';
import { t } from '../strings';
import { Icon } from './icons';

export function BlockModal({ target, domainOk, warn, onCancel, onConfirm }: {
  target: string;
  domainOk: boolean;
  warn: boolean; // script Sieve personnel actif : il sera remplacé
  onCancel: () => void;
  onConfirm: (entry: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [domain, setDomain] = useState(false);
  useFocusTrap(ref, onCancel);
  const d = domainOf(target);
  return (
    <div className="modal-scrim" onClick={onCancel}>
      <div ref={ref} className="modal" role="dialog" aria-modal="true" aria-labelledby="block-t" aria-describedby="block-d" onClick={(e) => e.stopPropagation()}>
        <div className="modal-ic"><Icon name="ban" size={20} /></div>
        <div className="modal-t" id="block-t">{t.block.block}</div>
        <p className="modal-d" id="block-d">{t.block.blockText(target)}</p>
        {domainOk && (
          <div role="radiogroup" aria-label={t.block.choice} style={{ margin: '0 0 12px', textAlign: 'left' }}>
            <label style={{ display: 'block' }}><input type="radio" name="scope" checked={!domain} onChange={() => setDomain(false)} /> {t.block.thisAddress(target)}</label>
            <label style={{ display: 'block' }}><input type="radio" name="scope" checked={domain} onChange={() => setDomain(true)} /> {t.block.wholeDomain(d)}</label>
          </div>
        )}
        {!domainOk && (
          <label style={{ display: 'block', textAlign: 'left', margin: '0 0 12px' }}><input type="radio" name="scope" checked readOnly /> {t.block.thisAddress(target)}</label>
        )}
        {warn && <p className="modal-d">{t.filters.sieveWarning}</p>}
        <div className="modal-actions">
          <button type="button" className="btn-soft" onClick={onCancel}>{t.block.cancel}</button>
          <button type="button" className="btn-danger" onClick={() => onConfirm(domain && domainOk ? '@' + d : target)}>{t.block.confirm}</button>
        </div>
      </div>
    </div>
  );
}
