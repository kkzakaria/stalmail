// Client JMAP (spec §6) : session, lots d'appels, 401 → un renouvellement puis rejeu.
import type { Auth } from './auth';

export type Invocation = [string, Record<string, unknown>, string];

export interface JmapSession {
  apiUrl: string;
  eventSourceUrl: string;
  downloadUrl: string;
  uploadUrl: string;
  maxSizeUpload: number;
  accountId: string;
  username: string;
}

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

export function createClient(deps: { origin: string; auth: Pick<Auth, 'getAccessToken' | 'handleUnauthorized'>; fetch?: typeof fetch }) {
  const http = deps.fetch ?? fetch.bind(globalThis);
  let session: JmapSession | null = null;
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
    const accountId = s.primaryAccounts?.['urn:ietf:params:jmap:mail'];
    if (typeof accountId !== 'string') throw new JmapError('session', 'session sans compte mail');
    const loaded: JmapSession = {
      apiUrl: localize(s.apiUrl, deps.origin),
      eventSourceUrl: localize(s.eventSourceUrl, deps.origin),
      downloadUrl: localize(s.downloadUrl, deps.origin),
      uploadUrl: localize(s.uploadUrl, deps.origin),
      maxSizeUpload: Number(s.capabilities?.['urn:ietf:params:jmap:core']?.maxSizeUpload) || 50_000_000,
      accountId,
      username: s.username,
    };
    if (g === gen) session = loaded;
    return loaded;
  }

  async function request(calls: Invocation[]): Promise<Invocation[]> {
    const s = session ?? (await loadSession());
    const res = await authed(s.apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail', 'urn:ietf:params:jmap:submission'],
        methodCalls: calls.map(([m, args, id]) => [m, { accountId: s.accountId, ...args }, id]),
      }),
    });
    if (!res.ok) throw new JmapError('http', `HTTP ${res.status}`);
    return (await res.json()).methodResponses;
  }

  // Pieces jointes, images cid:, source du message (spec §7.2) : gabarit downloadUrl, avec le Bearer.
  async function download(blobId: string, name: string, type: string): Promise<Blob> {
    const s = session ?? (await loadSession());
    const fill: Record<string, string> = { accountId: s.accountId, blobId, name, type };
    const url = s.downloadUrl.replace(/\{(accountId|blobId|name|type)\}/g, (_, k: string) => encodeURIComponent(fill[k]));
    const res = await authed(url);
    if (!res.ok) throw new JmapError('download', `HTTP ${res.status}`);
    return res.blob();
  }

  // Pièces jointes et images de l'éditeur (spec §7.3) : contenu brut sur uploadUrl, avec le Bearer.
  async function upload(blob: Blob): Promise<{ blobId: string; type: string; size: number }> {
    const s = session ?? (await loadSession());
    const url = s.uploadUrl.replace('{accountId}', encodeURIComponent(s.accountId));
    const res = await authed(url, { method: 'POST', headers: { 'Content-Type': blob.type || 'application/octet-stream' }, body: blob });
    if (!res.ok) throw new JmapError('upload', `HTTP ${res.status}`);
    return res.json();
  }

  return { loadSession, request, authed, download, upload, session: () => session,
    reset() {
      gen++;
      session = null;
    },
  };
}
