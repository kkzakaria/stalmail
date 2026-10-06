// Envoi (spec §6, §7.3) : identités, brouillons, envoi différé côté serveur (FUTURERELEASE), annulation, images intégrées.
import { JmapError, result, type Client, type Invocation } from './client';
import { buildEmail, envelopeFor, type Draft, type Inline } from './compose';
import { BODY_PROPS, MAX_BODY_BYTES, setResult, type Address, type FullEmail, type Roles } from './mail';

export interface Identity { id: string; name: string; email: string; replyTo: Address[] | null; htmlSignature: string; textSignature: string }
export interface Sent { emailId: string; submissionId: string }
type Api = Pick<Client, 'request'>;

export async function loadIdentities(c: Api): Promise<Identity[]> {
  return result<{ list: Identity[] }>(await c.request([['Identity/get', { ids: null }, 'i']]), 'i').list;
}

// Profil et signature (spec §7.4) : Identity/set ; l'adresse d'une identité n'est pas modifiable.
export type IdentityPatch = Partial<Pick<Identity, 'name' | 'replyTo' | 'htmlSignature' | 'textSignature'>>;
export async function updateIdentity(c: Api, id: string, patch: IdentityPatch): Promise<void> {
  setResult(await c.request([['Identity/set', { update: { [id]: patch } }, 'u']]), 'u');
}

export const pickIdentity = (list: Identity[], username: string): Identity | null =>
  list.find((i) => i.email.toLowerCase() === username.toLowerCase()) ?? list[0] ?? null;

// Nom affiché seulement s'il diffère de l'adresse : Stalwart met l'adresse comme nom par défaut (écart n° 7).
export const fromOf = (i: Identity): Address => (i.name && i.name.toLowerCase() !== i.email.toLowerCase() ? { name: i.name, email: i.email } : { email: i.email });

// Identifiant créé ; seules les erreurs de création comptent (un ancien brouillon déjà disparu n'est pas une erreur).
function createdId(r: Invocation[], callId: string, key: string): string {
  const s = result<{ created?: Record<string, { id: string }> | null; notCreated?: Record<string, { type: string; description?: string }> | null }>(r, callId);
  const err = s.notCreated?.[key];
  if (err) throw new JmapError(err.type, err.description ?? err.type);
  const id = s.created?.[key]?.id;
  if (!id) throw new JmapError('notCreated', key);
  return id;
}

// Un Email est immuable : le nouveau brouillon remplace l'ancien, détruit seulement une fois le nouveau créé
// (dans le même Email/set, la destruction aurait lieu même si la création échoue).
export async function saveDraft(c: Api, roles: Roles, d: Draft, previousId?: string): Promise<string> {
  const r = await c.request([['Email/set', { create: { d: buildEmail(d, roles.drafts!, true) } }, 's']]);
  const id = createdId(r, 's', 'd');
  if (previousId) await dropPrevious(c, previousId);
  return id;
}

// Ancien brouillon remplacé : un échec ne fait que laisser un doublon, jamais perdre le contenu.
const dropPrevious = (c: Api, id: string) => c.request([['Email/set', { destroy: [id] }, 'x']]).catch(() => undefined);

export async function deleteDraft(c: Api, id: string) {
  setResult(await c.request([['Email/set', { destroy: [id] }, 's']]), 's');
}

export async function loadEmail(c: Api, id: string): Promise<FullEmail> {
  const r = await c.request([['Email/get', { ids: [id], properties: BODY_PROPS, fetchHTMLBodyValues: true, fetchTextBodyValues: true, maxBodyValueBytes: MAX_BODY_BYTES }, 'g']]);
  const e = result<{ list: FullEmail[] }>(r, 'g').list[0];
  if (!e) throw new JmapError('notFound', id);
  return e;
}

// Envoi différé côté serveur (écart n° 1) : HOLDFOR dans l'enveloppe ; la copie va dans Envoyés dès la soumission acceptée.
export async function sendDraft(c: Api, roles: Roles, identityId: string, d: Draft, delay: number, draftId?: string): Promise<Sent> {
  const r = await c.request([
    ['Email/set', { create: { m: buildEmail(d, roles.drafts!, false) } }, 'e'],
    [
      'EmailSubmission/set',
      {
        create: { s: { identityId, emailId: '#m', envelope: envelopeFor(d, delay) } },
        onSuccessUpdateEmail: { '#s': { [`mailboxIds/${roles.drafts}`]: null, [`mailboxIds/${roles.sent}`]: true, 'keywords/$draft': null } },
      },
      's',
    ],
  ]);
  const emailId = createdId(r, 'e', 'm');
  if (draftId) await dropPrevious(c, draftId); // le message créé (envoyé, ou repris en brouillon si refusé) le remplace
  try {
    return { emailId, submissionId: createdId(r, 's', 's') };
  } catch (e) {
    // Soumission refusée : le message créé reste en Brouillons (l'ancien brouillon est déjà détruit), seule copie serveur.
    throw new SendRefused(emailId, e);
  }
}

export class SendRefused extends Error {
  constructor(readonly draftId: string, readonly cause: unknown) {
    super('submission refused');
  }
}

const cancelSubmission = async (c: Api, s: Sent) =>
  setResult(await c.request([['EmailSubmission/set', { update: { [s.submissionId]: { undoStatus: 'canceled' } } }, 'c']]), 'c');

async function moveBack(c: Api, roles: Roles, s: Sent) {
  setResult(
    await c.request([['Email/set', { update: { [s.emailId]: { [`mailboxIds/${roles.sent}`]: null, [`mailboxIds/${roles.drafts}`]: true, 'keywords/$draft': true } } }, 'm']]),
    'm',
  );
}

// « Annuler » depuis le toast : le message remis en Brouillons a été construit pour l'envoi (sans Cci) ;
// il est remplacé par le brouillon d'origine, Cci comprises. Si ce remplacement échoue (saved: false), l'éditeur rouvert réenregistre.
// Seul l'échec de l'annulation elle-même signifie « trop tard » : le brouillon d'origine remplace le message, où qu'il soit.
export async function undoSend(c: Api, roles: Roles, s: Sent, d: Draft): Promise<{ id: string; saved: boolean }> {
  await cancelSubmission(c, s);
  try {
    return { id: await saveDraft(c, roles, d, s.emailId), saved: true };
  } catch {
    await moveBack(c, roles, s).catch(() => undefined); // au mieux : hors d'Envoyés ; l'éditeur rouvert réenregistre
    return { id: s.emailId, saved: false };
  }
}

// Pas de fetch(data:) : la CSP (default-src 'self') l'interdit dans le navigateur.
function dataUrlToBlob(url: string): Blob {
  const comma = url.indexOf(',');
  const meta = url.slice(5, comma); // après « data: »
  const data = url.slice(comma + 1);
  const type = meta.split(';')[0] || 'application/octet-stream';
  if (meta.endsWith(';base64')) {
    const bin = atob(data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type });
  }
  return new Blob([decodeURIComponent(data)], { type });
}
// Formats affichés par tous les clients ; SVG exclu (inoffensif dans <img>, mais mal pris en charge et détournable).
const INLINE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const imageBlob = (src: string): Blob | null => {
  try {
    const b = dataUrlToBlob(src);
    return INLINE_TYPES.includes(b.type.toLowerCase()) ? b : null;
  } catch {
    return null; // data: mal formée
  }
};

// Images collées ou insérées (data:) → pièces intégrées cid: (spec §7.3), téléversées une seule fois par éditeur.
export function inliner(upload: (b: Blob) => Promise<{ blobId: string; type: string }>) {
  const cache = new Map<string, Inline>();
  return async (html: string): Promise<{ html: string; inline: Inline[] }> => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const used = new Map<string, Inline>();
    for (const img of doc.querySelectorAll<HTMLImageElement>('img[src^="data:"]')) {
      const src = img.getAttribute('src')!;
      let inl = cache.get(src);
      if (!inl) {
        const blob = imageBlob(src);
        if (!blob) {
          img.removeAttribute('src');
          continue;
        }
        const up = await upload(blob);
        inl = { blobId: up.blobId, type: up.type || blob.type, cid: `${crypto.randomUUID()}@stalmail` };
        cache.set(src, inl);
      }
      img.setAttribute('src', `cid:${inl.cid}`);
      used.set(inl.cid, inl);
    }
    return { html: doc.body.innerHTML, inline: [...used.values()] };
  };
}
