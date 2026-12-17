// Bloquer / toujours accepter un expéditeur depuis un message (spec « Tri et alertes » §5.4).
import { conflict, isFreeMail, matchesSender, normalizeEntry, senderOf, type FiltersApi, type SenderKind } from '../jmap/filters';
import type { Action, Address } from '../jmap/mail';
import type { Undo } from '../jmap/store';

// Dernier email (ordre du fil) dont l'expéditeur n'est pas à l'utilisateur ; `mine` en minuscules.
export function blockTarget(emails: { from: Address[] | null }[], mine: string[]): string | null {
  for (const e of [...emails].reverse()) {
    const f = e.from?.[0];
    const a = f && senderOf(f);
    // From mal formé (« @gmail.com », « a@ », plusieurs « @ ») : jamais une cible, on passe au précédent.
    if (a && normalizeEntry(a) === a && a[0] !== '@' && !mine.includes(a)) return a;
  }
  return null;
}

export const canBlock = (folder: string | null, target: string | null, shared: boolean): boolean =>
  !!target && !shared && folder !== 'sent' && folder !== 'drafts';

export const domainOf = (address: string): string => address.slice(address.lastIndexOf('@') + 1);

// Pas de « tout le domaine » pour une messagerie grand public ni pour un domaine de l'utilisateur (parent ou sous-domaine).
export const canBlockDomain = (target: string, mine: string[]): boolean => {
  const d = domainOf(target);
  // ni le domaine de l'utilisateur, ni un de ses sous-domaines, ni un domaine qui en est un sous-domaine
  return !isFreeMail(d) && !mine.some((m) => matchesSender('@' + d, m) || matchesSender('@' + domainOf(m), target));
};

type ActFn = (a: Action, ids: string[], only: { from: string; except: string[] }) => Promise<Undo | null>;
export type Applied = { kind: 'done'; undo: () => Promise<void> } | { kind: 'covered'; domain: string };

// Le déplacement a échoué et l'entrée n'a pas pu être retirée : l'expéditeur reste dans la liste.
export class StillListed extends Error {}

// Inscrit `entry` dans la liste `kind` (en la retirant de l'autre) puis déplace les messages de cet expéditeur.
// Un domaine (« @d ») n'est écrit que dans la liste des bloqués, si `canBlockDomain` l'autorise.
export async function applySender(kind: SenderKind, entry: string, threadId: string, mine: string[], api: FiltersApi, act: ActFn): Promise<Applied> {
  const isDomain = entry[0] === '@';
  if (normalizeEntry(entry) !== entry || (isDomain && (kind !== 'blocked' || !canBlockDomain('x' + entry, mine)))) throw new Error('entrée refusée');
  const other: SenderKind = kind === 'blocked' ? 'safe' : 'blocked';
  const c = conflict(kind, entry, await api.senders(other));
  if (c && 'coveredBy' in c) return { kind: 'covered', domain: c.coveredBy.address };
  const removed = c?.same;
  let added: { id: string } | null = null;
  if (removed) {
    // Relance après un échange partiel : déjà dans la liste d'arrivée, on ne fait que la retirer de l'autre.
    const there = (await api.senders(kind)).find((e) => e.address.toLowerCase() === entry);
    if (there) {
      await api.removeSender(other, removed.id);
      added = there;
    } else added = await api.swapSender(kind, entry, removed.id);
  } else if (!(await api.senders(kind)).some((e) => e.address.toLowerCase() === entry)) added = await api.addSender(kind, entry); // déjà listée : rien à écrire
  // Annuler un échange : recréer dans la liste de départ avant de retirer de l'arrivée.
  const revert = async () => {
    if (!added) return;
    if (removed) await api.swapSender(other, removed.address, added.id);
    else await api.removeSender(kind, added.id);
  };
  let moved: Undo | null;
  try {
    moved = await act({ type: kind === 'blocked' ? 'spam' : 'inbox' }, [threadId], { from: entry, except: mine });
  } catch (e) {
    try {
      await revert();
    } catch {
      throw new StillListed();
    }
    throw e;
  }
  return {
    kind: 'done',
    undo: async () => {
      const r = await Promise.allSettled([revert(), moved?.()]);
      const bad = r.find((x) => x.status === 'rejected');
      if (bad) throw (bad as PromiseRejectedResult).reason;
    },
  };
}
