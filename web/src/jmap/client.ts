// Client JMAP (spec §6) : session, lots d'appels, 401 → un renouvellement puis rejeu.
import type { Auth } from './auth';

export type Invocation = [string, Record<string, unknown>, string];

// Comptes de courrier accessibles (spec §6 : sélecteur de compte) : le sien, ceux des groupes, les boîtes partagées.
// isReadOnly n'est pas repris : Stalwart le laisse à false même en lecture seule (droits par boîte : myRights).
export interface JmapAccount { id: string; name: string; isPersonal: boolean }

export interface JmapSession {
  apiUrl: string;
  eventSourceUrl: string;
  downloadUrl: string;
  uploadUrl: string;
  maxSizeUpload: number;
  maxObjectsInGet: number;
  accountId: string; // compte actif : celui de tous les appels
  primaryAccountId: string;
  accounts: JmapAccount[];
  username: string;
  contacts: boolean; // capacité Contacts sur le compte principal
  calendars: boolean; // capacité Calendars sur le compte principal
  sieve: boolean; // capacité Sieve sur le compte principal (Stalwart ne l'annonce qu'avec le droit de lecture des scripts)
  vapidKey: string | null; // clé du serveur Web Push (base64url), null si le serveur n'en annonce pas
}

const MAIL = 'urn:ietf:params:jmap:mail';
const CONTACTS = 'urn:ietf:params:jmap:contacts';
const CALENDARS = 'urn:ietf:params:jmap:calendars';
const SIEVE = 'urn:ietf:params:jmap:sieve';
const VAPID = 'urn:ietf:params:jmap:webpush-vapid';
type RawAccount = { name?: string; isPersonal?: boolean; accountCapabilities?: Record<string, unknown> };

export class JmapError extends Error {
  constructor(public type: string, message = type) {
    super(message);
  }
}

// Stalwart construit les URL de session sur son nom d'hôte, sans le port du webmail :
// on garde chemin, gabarits {…} et requête, et on vise l'origine courante.
export const localize = (url: string, origin: string) => url.replace(/^https?:\/\/[^/]+/, origin);

export function result<T>(responses: Invocation[], id: string): T {
  const found = responses.find((r) => r[2] === id);
  if (!found) throw new JmapError('missingResponse', `réponse ${id} absente`);
  if (found[0] === 'error') throw new JmapError(String(found[1].type), String(found[1].description ?? found[1].type));
  return found[1] as T;
}

export type Client = ReturnType<typeof createClient>;

export interface UploadOptions { onProgress?: (loaded: number, total: number) => void; signal?: AbortSignal }
export interface UploadResult { blobId: string; type: string; size: number }

export function createClient(deps: { origin: string; auth: Pick<Auth, 'getAccessToken' | 'handleUnauthorized'>; fetch?: typeof fetch; xhr?: () => XMLHttpRequest }) {
  const http = deps.fetch ?? fetch.bind(globalThis);
  const xhr = deps.xhr ?? (() => new XMLHttpRequest());
  let session: JmapSession | null = null;
  let chosen: string | null = null; // compte choisi par l'utilisateur (sinon le principal)
  let gen = 0; // reset() invalide un chargement de session en cours

  async function authed(url: string, init: RequestInit = {}): Promise<Response> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await deps.auth.getAccessToken();
      if (!token) break;
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${token}`);
      const res = await http(url, { ...init, headers });
      if (res.status !== 401) return res;
      if (attempt === 0 && !(await deps.auth.handleUnauthorized())) break;
    }
    throw new JmapError('unauthenticated');
  }

  async function loadSession(): Promise<JmapSession> {
    const g = gen;
    const res = await authed(`${deps.origin}/.well-known/jmap`);
    if (!res.ok) throw new JmapError('session', `session HTTP ${res.status}`);
    const s = await res.json();
    const primary = s.primaryAccounts?.[MAIL];
    if (typeof primary !== 'string') throw new JmapError('session', 'session sans compte mail');
    const accounts = Object.entries((s.accounts ?? {}) as Record<string, RawAccount>)
      .filter(([, a]) => a.accountCapabilities?.[MAIL])
      .map(([id, a]) => ({ id, name: a.name ?? id, isPersonal: !!a.isPersonal }))
      .sort((a, b) => Number(b.id === primary) - Number(a.id === primary));
    const accountId = chosen && accounts.some((a) => a.id === chosen) ? chosen : primary;
    const loaded: JmapSession = {
      apiUrl: localize(s.apiUrl, deps.origin),
      eventSourceUrl: localize(s.eventSourceUrl, deps.origin),
      downloadUrl: localize(s.downloadUrl, deps.origin),
      uploadUrl: localize(s.uploadUrl, deps.origin),
      maxSizeUpload: Number(s.capabilities?.['urn:ietf:params:jmap:core']?.maxSizeUpload) || 50_000_000,
      maxObjectsInGet: Number(s.capabilities?.['urn:ietf:params:jmap:core']?.maxObjectsInGet) || 500,
      accountId,
      primaryAccountId: primary,
      accounts,
      username: s.username,
      contacts: !!(s.accounts as Record<string, RawAccount> | undefined)?.[primary]?.accountCapabilities?.[CONTACTS],
      calendars: !!(s.accounts as Record<string, RawAccount> | undefined)?.[primary]?.accountCapabilities?.[CALENDARS],
      sieve: !!(s.accounts as Record<string, RawAccount> | undefined)?.[primary]?.accountCapabilities?.[SIEVE],
      vapidKey: s.capabilities?.[VAPID]?.applicationServerKey ?? null,
    };
    if (g === gen) session = loaded;
    return loaded;
  }

  // contacts / calendars: true → compte principal (ils ne suivent pas les boîtes partagées) et capacité correspondante.
  // noAccount: true → aucun accountId injecté (PushSubscription/get|set, RFC 8620 §7.2).
  // caps: capacités ajoutées à using ; elles portent sur le compte principal (tri et alertes), qui est alors visé.
  async function request(calls: Invocation[], opts: { contacts?: boolean; calendars?: boolean; noAccount?: boolean; caps?: string[] } = {}): Promise<Invocation[]> {
    const s = session ?? (await loadSession());
    const accountId = opts.contacts || opts.calendars || opts.caps ? s.primaryAccountId : s.accountId;
    const body = JSON.stringify({
      using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail', 'urn:ietf:params:jmap:submission', ...(opts.contacts ? [CONTACTS] : []), ...(opts.calendars ? [CALENDARS, `${CALENDARS}:parse`] : []), ...(opts.caps ?? [])],
      methodCalls: calls.map(([m, args, id]) => [m, opts.noAccount ? args : { accountId, ...args }, id]),
    });
    // Stalwart refuse au-delà de maxConcurrentRequests (4 par défaut, EventSource compris) par une 400
    // « …maximum number of concurrent requests » : passagère, rejouée après une courte attente.
    for (let attempt = 0; ; attempt++) {
      const res = await authed(s.apiUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      if (res.ok) return (await res.json()).methodResponses;
      if (res.status === 400 && attempt < 5 && /concurrent requests/i.test(await res.text())) {
        await new Promise((r) => setTimeout(r, 100 * 2 ** attempt));
        continue;
      }
      throw new JmapError('http', `HTTP ${res.status}`);
    }
  }

  // Pieces jointes, images cid:, source du message (spec §7.2) : gabarit downloadUrl, avec le Bearer.
  // primary: true → compte principal (scripts Sieve), non le compte actif.
  async function download(blobId: string, name: string, type: string, opts: { primary?: boolean } = {}): Promise<Blob> {
    const s = session ?? (await loadSession());
    const fill: Record<string, string> = { accountId: opts.primary ? s.primaryAccountId : s.accountId, blobId, name, type };
    const url = s.downloadUrl.replace(/\{(accountId|blobId|name|type)\}/g, (_, k: string) => encodeURIComponent(fill[k]));
    const res = await authed(url);
    if (!res.ok) throw new JmapError('download', `HTTP ${res.status}`);
    return res.blob();
  }

  // Pièces jointes et images de l'éditeur (spec §7.3) : contenu brut sur uploadUrl, avec le Bearer.
  // Avec onProgress ou signal (pièces jointes de l'éditeur) : XMLHttpRequest, seul à suivre l'avancement d'un envoi ;
  // mêmes règles que authed (401 → un renouvellement puis rejeu). Annulation : rejet AbortError, comme fetch.
  async function upload(blob: Blob, opts: UploadOptions = {}): Promise<UploadResult> {
    const s = session ?? (await loadSession());
    const url = s.uploadUrl.replace('{accountId}', encodeURIComponent(s.accountId));
    const type = blob.type || 'application/octet-stream';
    if (!opts.onProgress && !opts.signal) {
      const res = await authed(url, { method: 'POST', headers: { 'Content-Type': type }, body: blob });
      if (!res.ok) throw new JmapError('upload', `HTTP ${res.status}`);
      return res.json();
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await deps.auth.getAccessToken();
      if (!token) break;
      const res = await xhrPost(url, type, blob, token, opts);
      if (res.status !== 401) {
        if (res.status < 200 || res.status >= 300) throw new JmapError('upload', `HTTP ${res.status}`);
        return JSON.parse(res.body);
      }
      if (attempt === 0 && !(await deps.auth.handleUnauthorized())) break;
    }
    throw new JmapError('unauthenticated');
  }

  function xhrPost(url: string, type: string, blob: Blob, token: string, { onProgress, signal }: UploadOptions) {
    return new Promise<{ status: number; body: string }>((resolve, reject) => {
      const aborted = () => reject(new DOMException('Envoi annulé', 'AbortError'));
      if (signal?.aborted) return aborted();
      const x = xhr();
      const abort = () => x.abort();
      const done = () => signal?.removeEventListener('abort', abort);
      try {
        x.open('POST', url);
        x.setRequestHeader('Authorization', `Bearer ${token}`);
        x.setRequestHeader('Content-Type', type);
        x.upload.onprogress = (e) => onProgress?.(e.loaded, e.lengthComputable ? e.total : blob.size);
        x.onload = () => (done(), resolve({ status: x.status, body: x.responseText }));
        x.onerror = () => (done(), reject(new JmapError('upload', 'erreur réseau')));
        x.onabort = () => (done(), aborted());
        signal?.addEventListener('abort', abort);
        x.send(blob);
      } catch (e) {
        done(); // open/send refusé d'emblée : plus d'écoute sur le signal
        reject(e);
      }
    });
  }

  return { loadSession, request, authed, download, upload, session: () => session,
    // Changer de compte : les appels suivants (requêtes, téléchargements, envois de fichiers) visent ce compte.
    setAccount(id: string) {
      chosen = id;
      if (session && session.accounts.some((a) => a.id === id)) session = { ...session, accountId: id };
    },
    reset() {
      gen++;
      session = null;
      chosen = null;
    },
  };
}
