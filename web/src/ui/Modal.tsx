// Modale de confirmation (portage de LogoutModal, design/mail-settings.jsx) : focus sur « Annuler », Échap ferme.
import { useRef } from 'react';
import { useFocusTrap } from '../app/useFocusTrap';
import { Icon } from './icons';

export function ConfirmModal({ icon, title, text, cancel, confirm, onCancel, onConfirm, primary }: {
  icon: string;
  title: string;
  text: string;
  cancel: string;
  confirm: string;
  onCancel: () => void;
  onConfirm: () => void;
  primary?: boolean; // action non destructive (bouton d'accent)
}) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onCancel);
  return (
    <div className="modal-scrim" onClick={onCancel}>
      <div ref={ref} className="modal" role="alertdialog" aria-modal="true" aria-labelledby="confirm-t" aria-describedby="confirm-d" onClick={(e) => e.stopPropagation()}>
        <div className="modal-ic">
          <Icon name={icon} size={20} />
        </div>
        <div className="modal-t" id="confirm-t">{title}</div>
        <p className="modal-d" id="confirm-d">{text}</p>
        <div className="modal-actions">
          <button type="button" className="btn-soft" onClick={onCancel}>{cancel}</button>
          <button type="button" className={primary ? 'btn-primary' : 'btn-danger'} onClick={onConfirm}>{confirm}</button>
        </div>
      </div>
    </div>
  );
}
