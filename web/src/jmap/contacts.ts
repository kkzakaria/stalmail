// Contacts JMAP (JSContact, RFC 9553) : types des cartes et petits utilitaires purs.
type Ctx = Record<string, boolean>;
type Components = { kind: string; value: string }[];
export interface PartialDate { '@type'?: 'PartialDate'; year?: number; month?: number; day?: number }

export interface Card {
  id: string; uid: string; kind?: 'individual' | 'group'; addressBookIds: Record<string, true>;
  name?: { full?: string; components?: Components };
  emails?: Record<string, { address: string; contexts?: Ctx; label?: string }>;
  phones?: Record<string, { number: string; contexts?: Ctx; features?: Ctx; label?: string }>;
  addresses?: Record<string, { full?: string; components?: Components; contexts?: Ctx }>;
  organizations?: Record<string, { name?: string }>; titles?: Record<string, { name: string }>;
  notes?: Record<string, { note: string }>; keywords?: Record<string, true>; members?: Record<string, true>;
  media?: Record<string, { kind: string; uri: string }>;
  anniversaries?: Record<string, { '@type'?: 'Anniversary'; kind?: string; date: PartialDate | { '@type': 'Timestamp'; utc: string } }> | null;
  // Stalwart l'omet des propriétés par défaut : à demander (la couleur y est stockée).
  vCard?: { properties?: [string, Record<string, unknown>, string, string][] };
}
export type NewCard = Omit<Card, 'id' | 'addressBookIds'>;

export const CARD_PROPS = ['id', 'uid', 'kind', 'addressBookIds', 'name', 'emails', 'phones', 'addresses', 'organizations',
  'titles', 'notes', 'keywords', 'members', 'media', 'anniversaries', 'vCard'];
export const FAVORITE = 'favorite';

export const newUid = () => `urn:uuid:${crypto.randomUUID()}`;
export const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const join = (c?: Components) => (c ?? []).map((x) => x.value).join(' ');

export function emailsOf(c: NewCard): string[] {
  return Object.values(c.emails ?? {}).map((e) => e.address.toLowerCase());
}

export function fullName(c: NewCard): string {
  const parts = (kinds: string[]) => kinds.flatMap((k) => (c.name?.components ?? []).filter((x) => x.kind === k).map((x) => x.value));
  return c.name?.full || parts(['given', 'surname']).join(' ') || Object.values(c.emails ?? {})[0]?.address || Object.values(c.phones ?? {})[0]?.number || '';
}

export const isGroup = (c: NewCard) => c.kind === 'group';
export const byName = (a: NewCard, b: NewCard) => fullName(a).localeCompare(fullName(b), 'fr');
// Création : pas de date sur la carte ; ordre des ids (Stalwart les attribue croissants, plus courts d'abord).
export const byId = (a: { id: string }, b: { id: string }) => a.id.length - b.id.length || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
export const isFavorite = (c: NewCard) => !!c.keywords?.[FAVORITE];

export function membersOf(group: Card, cards: Card[]): Card[] {
  return Object.keys(group.members ?? {}).flatMap((uid) => cards.find((c) => c.uid === uid) ?? []);
}

export const addressText = (a: NonNullable<Card['addresses']>[string]) => a.full || join(a.components);

// Membres ajoutés/retirés par chemins (members/<uid>, pointeur JSON échappé) : un changement concurrent n'est pas écrasé.
// Stalwart refuse un chemin quand `members` est absent : la map est alors envoyée entière.
export function memberPatch(g: Card, uids: string[], on: boolean): Record<string, unknown> {
  if (!g.members) return on ? { members: Object.fromEntries(uids.map((u) => [u, true])) } : {};
  return Object.fromEntries(uids.map((u) => [`members/${u.replace(/~/g, '~0').replace(/\//g, '~1')}`, on || null]));
}

// Image : `media` de type photo en URI data:image (Stalwart refuse blobId) ; une URI distante n'est jamais chargée.
const photoKey = (c: NewCard) => Object.entries(c.media ?? {}).find(([, m]) => m.kind === 'photo')?.[0];
export const photoOf = (c: NewCard) => {
  const uri = c.media?.[photoKey(c) ?? '']?.uri;
  return uri && /^data:image\/[\w.+-]+;base64,[A-Za-z0-9+/=]+$/.test(uri) ? uri : undefined; // sûr dans un url() CSS
};
// Map `media` entière : Stalwart refuse le chemin media/<clé> quand media est absent.
export function photoPatch(c: NewCard, uri: string | null): { media: NewCard['media'] | null } {
  const media = { ...c.media };
  const k = photoKey(c) ?? 'photo';
  if (uri) media[k] = { kind: 'photo', uri };
  else delete media[k];
  return { media: Object.keys(media).length ? media : null };
}
