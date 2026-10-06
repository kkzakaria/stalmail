// Envoi depuis l'interface (écart n° 1) : délai réglé sur l'appareil, toast « Annuler » pendant le délai,
// annulation côté serveur puis réouverture du brouillon dans l'éditeur.
import { useCallback } from 'react';
import type { Client } from '../jmap/client';
import { draftInit, type ComposeInit, type Draft } from '../jmap/compose';
import { rolesOf } from '../jmap/mail';
import { deleteDraft, sendDraft, SendRefused, undoSend } from '../jmap/send';
import type { Store } from '../jmap/store';
import { t } from '../strings';
import type { ToastAction } from './useToast';

const DELAYS = [0, 10, 30];

export function sendDelay(): number {
  try {
    const v = localStorage.getItem('stalmail.sendDelay');
    if (v !== null && DELAYS.includes(Number(v))) return Number(v);
  } catch {
    // stockage indisponible : délai par défaut
  }
  return 10;
}

export function setSendDelay(v: number) {
  try {
    localStorage.setItem('stalmail.sendDelay', String(v));
  } catch {
    // stockage indisponible : délai par défaut à la prochaine session
  }
}

export function useSend(client: Client, store: Store, show: (msg: string, action?: ToastAction, ms?: number) => void, reopen: (init: ComposeInit) => void) {
  return useCallback(
    async (identityId: string, d: Draft, draftId?: string, keep?: (draftId: string) => void): Promise<boolean> => {
      const roles = rolesOf(store.getState().mailboxes);
      const delay = sendDelay();
      const acct = client.session()?.accountId;
      try {
        const sent = await sendDraft(client, roles, identityId, d, delay, draftId);
        if (!delay) show(t.compose.sent);
        else
          show(
            t.compose.sending(delay),
            { label: t.toast.undo, run: () => {
                if (client.session()?.accountId !== acct) return show(t.compose.otherAccount);
                void undoSend(client, roles, sent, d).then((r) => reopen({ ...draftInit(d, r.id), unsaved: !r.saved }), () => show(t.compose.tooLate));
              } },
            delay * 1000,
          );
        return true;
      } catch (e) {
        // Soumission refusée : le message créé est la seule copie serveur ; l'éditeur le reprend comme brouillon,
        // la réponse rapide (pas de brouillon, texte resté dans le champ) le supprime.
        if (e instanceof SendRefused) {
          if (keep) keep(e.draftId);
          else void deleteDraft(client, e.draftId).catch(() => undefined);
        }
        show(t.compose.failed);
        return false;
      }
    },
    [client, store, show, reopen],
  );
}
