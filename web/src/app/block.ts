// Bloquer / toujours accepter un expéditeur depuis un message (spec « Tri et alertes » §5.4).
import { conflict, isFreeMail, matchesSender, senderOf, type FiltersApi, type SenderKind } from '../jmap/filters';
import type { Action, Address } from '../jmap/mail';
import type { Undo } from '../jmap/store';

// Dernier email (ordre du fil) dont l'expéditeur n'est pas à l'utilisateur ; `mine` en minuscules.
export function blockTarget(emails: { from: Address[] | null }[], mine: string[]): string | null {
  for (const e of [...emails].reverse()) {
    const f = e.from?.[0];
    if (f && !mine.includes(senderOf(f))) return senderOf(f);
  }
  return null;
}

export const canBlock = (folder: string | null, target: string | null, shared: boolean): boolean =>
  !!target && !shared && folder !== 'sent' && folder !== 'drafts';

export const domainOf = (address: string): string => address.slice(address.lastIndexOf('@') + 1);

// Pas de « tout le domaine » pour une messagerie grand public ni pour un domaine (ou sous-domaine) de l'utilisateur.
export const canBlockDomain = (target: string, mine: string[]): boolean => {
  const d = domainOf(target);
  return !isFreeMail(d) && !mine.some((m) => matchesSender('@' + d, m));
};

type ActFn = (a: Action, ids: string[], only: { from: string; except: string[] }) => Promise<Undo | null>;
export type Applied = { kind: 'done'; undo: () => Promise<void> } | { kind: 'covered'; domain: string };

// Inscrit `entry` dans la liste `kind` (en la retirant de l'autre) puis déplace les messages de cet expéditeur.
export async function applySender(kind: SenderKind, entry: string, threadId: string, mine: string[], api: FiltersApi, act: ActFn): Promise<Applied> {
  const other: SenderKind = kind === 'blocked' ? 'safe' : 'blocked';
  const c = conflict(entry, await api.senders(other));
  if (c && 'coveredBy' in c) return { kind: 'covered', domain: c.coveredBy.address };
  const removed = c?.same;
  const added = removed ? await api.swapSender(kind, entry, removed.id) : await api.addSender(kind, entry);
  const revert = async () => {
    await api.removeSender(kind, added.id);
    if (removed) await api.addSender(other, removed.address);
  };
  let moved: Undo | null;
  try {
    moved = await act({ type: kind === 'blocked' ? 'spam' : 'inbox' }, [threadId], { from: entry, except: mine });
  } catch (e) {
    await revert().catch(() => undefined);
    throw e;
  }
  return { kind: 'done', undo: async () => { await revert(); await moved?.(); } };
}
