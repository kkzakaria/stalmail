// Actions selon le dossier courant (écart n° 6) et messages des toasts.
import type { Action } from '../jmap/mail';
import { t } from '../strings';
import type { Label } from '../ui/bits';
import type { Route } from './route';

export interface ViewAction { a: Action; label: string; icon: string }
export interface ViewActions { primary: ViewAction; del: ViewAction; spam: ViewAction | null }

export function viewActions(r: Route): ViewActions {
  const f = r.name === 'folder' ? r.folder : null;
  const toInbox = (label: string): ViewAction => ({ a: { type: 'inbox' }, label, icon: 'inbox' });
  const primary: ViewAction =
    f === 'archive' ? toInbox(t.act.toInbox) : f === 'junk' ? toInbox(t.act.notSpam) : f === 'trash' ? toInbox(t.act.restore) : { a: { type: 'archive' }, label: t.act.archive, icon: 'archive' };
  const del: ViewAction = f === 'trash' ? { a: { type: 'destroy' }, label: t.act.destroy, icon: 'trash2' } : { a: { type: 'trash' }, label: t.act.trash, icon: 'trash2' };
  const spam: ViewAction | null = f === 'junk' || f === 'trash' ? null : { a: { type: 'spam' }, label: t.act.spam, icon: 'spam' };
  return { primary, del, spam };
}

export const isMove = (a: Action) => a.type === 'archive' || a.type === 'trash' || a.type === 'spam' || a.type === 'inbox' || a.type === 'destroy';

export function toastFor(a: Action, n: number, labels: Label[]): string | null {
  switch (a.type) {
    case 'archive':
    case 'trash':
    case 'spam':
    case 'inbox':
    case 'destroy':
      return t.toast[a.type](n);
    case 'pin':
      return a.on ? t.toast.pinned : t.toast.unpinned;
    case 'label':
      return t.toast.label(labels.find((l) => l.id === a.id)?.name ?? '');
    default:
      return null;
  }
}
