// Contacts JMAP (JSContact, RFC 9553) : types des cartes et petits utilitaires purs.
type Ctx = Record<string, boolean>;
type Components = { kind: string; value: string }[];

export interface Card {
  id: string; uid: string; kind?: 'individual' | 'group'; addressBookIds: Record<string, true>;
  name?: { full?: string; components?: Components };
  emails?: Record<string, { address: string; contexts?: Ctx; label?: string }>;
  phones?: Record<string, { number: string; contexts?: Ctx; features?: Ctx; label?: string }>;
  addresses?: Record<string, { full?: string; components?: Components; contexts?: Ctx }>;
  organizations?: Record<string, { name?: string }>; titles?: Record<string, { name: string }>;
  notes?: Record<string, { note: string }>; keywords?: Record<string, true>; members?: Record<string, true>;
  media?: Record<string, { kind: string; uri: string }>;
  // Stalwart l'omet des propriétés par défaut : à demander (la couleur y est stockée).
  vCard?: { properties?: [string, Record<string, unknown>, string, string][] };
}
export type NewCard = Omit<Card, 'id' | 'addressBookIds'>;

export const CARD_PROPS = ['id', 'uid', 'kind', 'addressBookIds', 'name', 'emails', 'phones', 'addresses', 'organizations',
  'titles', 'notes', 'keywords', 'members', 'media', 'vCard'];
export const FAVORITE = 'favorite';

export const newUid = () => `urn:uuid:${crypto.randomUUID()}`;
export const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const join = (c?: Components) => (c ?? []).map((x) => x.value).join(' ');

export function emailsOf(c: NewCard): string[] {
  return Object.values(c.emails ?? {}).map((e) => e.address.toLowerCase());
}

export function fullName(c: NewCard): string {
  const parts = (kinds: string[]) => kinds.flatMap((k) => (c.name?.components ?? []).filter((x) => x.kind === k).map((x) => x.value));
  return c.name?.full || parts(['given', 'surname']).join(' ') || Object.values(c.emails ?? {})[0]?.address || '';
}

export const isGroup = (c: NewCard) => c.kind === 'group';
export const isFavorite = (c: NewCard) => !!c.keywords?.[FAVORITE];

export function membersOf(group: Card, cards: Card[]): Card[] {
  return Object.keys(group.members ?? {}).flatMap((uid) => cards.find((c) => c.uid === uid) ?? []);
}

export const addressText = (a: NonNullable<Card['addresses']>[string]) => a.full || join(a.components);
