// Actions selon le dossier courant (écart n° 6) et messages des toasts.
import type { Action } from '../jmap/mail';
import { t } from '../strings';
import type { Label } from '../ui/bits';
import type { Route } from './route';

export interface ViewAction { a: Action; label: string; icon: string }
// organize : favori, épingle, étiquettes — absents des dossiers qu'on vide (brouillons, indésirables, corbeille).
export interface ViewActions { primary: ViewAction | null; del: ViewAction; spam: ViewAction | null; organize: boolean }

export function viewActions(r: Route): ViewActions {
  const f = r.name === 'folder' ? r.folder : null;
  const toInbox = (label: string): ViewAction => ({ a: { type: 'inbox' }, label, icon: 'inbox' });
  const trash: ViewAction = { a: { type: 'trash' }, label: t.act.trash, icon: 'trash2' };
  const spam: ViewAction = { a: { type: 'spam' }, label: t.act.spam, icon: 'spam' };
  switch (f) {
    case 'drafts':
      return { primary: null, del: { a: { type: 'destroy' }, label: t.act.destroyDraft, icon: 'trash2' }, spam: null, organize: false };
    case 'junk':
      return { primary: toInbox(t.act.notSpam), del: trash, spam: null, organize: false };
    case 'trash':
      return { primary: toInbox(t.act.restore), del: { a: { type: 'destroy' }, label: t.act.destroy, icon: 'trash2' }, spam: null, organize: false };
    case 'sent':
      return { primary: null, del: trash, spam: null, organize: true };
    case 'archive':
      return { primary: toInbox(t.act.toInbox), del: trash, spam, organize: true };
    default:
      return { primary: { a: { type: 'archive' }, label: t.act.archive, icon: 'archive' }, del: trash, spam, organize: true };
  }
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
