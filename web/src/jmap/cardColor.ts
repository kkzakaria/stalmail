// Couleur d'un contact : propriété vCard `x-stalmail-color` (Stalwart 0.16 refuse les propriétés vendeur JSContact).
// Seul point d'écriture de la couleur : à basculer vers `privateMetadata` avec Stalwart 1.0.
import type { NewCard } from './contacts';

export const CT_COLORS = ['#2a6fdb', '#7a5ae0', '#1f8a5b', '#d6932b', '#e1664d', '#c2417a', '#0a9396', '#6b7280'];
const PROP = 'x-stalmail-color';

export function colorOf(c: NewCard): string {
  const v = c.vCard?.properties?.find((p) => p[0] === PROP)?.[3];
  if (v && /^#[0-9a-f]{6}$/i.test(v)) return v;
  let h = 2166136261; // FNV-1a sur l'uid : même couleur partout
  for (let i = 0; i < c.uid.length; i++) h = Math.imul(h ^ c.uid.charCodeAt(i), 16777619);
  return CT_COLORS[(h >>> 0) % CT_COLORS.length];
}

export function colorPatch(c: NewCard, color: string): Partial<NewCard> {
  const rest = (c.vCard?.properties ?? []).filter((p) => p[0] !== PROP);
  return { vCard: { ...c.vCard, properties: [...rest, [PROP, {}, 'unknown', color]] } };
}
