// Rédaction (spec §7.3) : destinataires, réponses, citations, structure MIME, enveloppe. Fonctions pures.
// htmlToText s'appuie sur DOMParser (document inerte : aucun script, aucune ressource chargée).
import { t } from '../strings';
import type { Address, FullEmail } from './mail';

export interface Recipients { valid: Address[]; invalid: string[] }
export type ReplyMode = 'reply' | 'replyAll' | 'forward';
export interface Attachment { blobId: string; name: string; type: string; size: number }
export interface Inline { blobId: string; type: string; cid: string }
export interface Draft {
  from: Address;
  replyTo?: Address[] | null; // adresse de réponse du profil (Identity.replyTo)
  to: Address[];
  cc: Address[];
  bcc: Address[];
  subject: string;
  html: string;
  text: string;
  attachments: Attachment[];
  inline: Inline[];
  inReplyTo: string[] | null;
  references: string[] | null;
}
// État initial de l'éditeur : destinataires en texte libre, corps HTML (assaini à l'insertion).
export interface ComposeInit {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  html: string;
  attachments: Attachment[];
  inline: Inline[]; // images intégrées d'un brouillon rouvert (cid → blob), rechargées par l'éditeur
  inReplyTo: string[] | null;
  references: string[] | null;
  draftId?: string;
  unsaved?: boolean; // le brouillon sur le serveur ne reflète pas ce contenu (Cci perdues) : à réenregistrer
}

// Adresse Internet : domaine avec au moins un point (« user@localhost » refusé, voulu : pas de livraison locale).
const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:".]{2,}$/;

// « Nom <adresse> » ou « adresse », séparés par virgule ou point-virgule (hors guillemets).
export function parseRecipients(input: string): Recipients {
  const parts: string[] = [];
  let cur = '';
  let quoted = false;
  for (const ch of input) {
    if (ch === '"') quoted = !quoted;
    if ((ch === ',' || ch === ';') && !quoted) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  parts.push(cur);
  const out: Recipients = { valid: [], invalid: [] };
  for (const raw of parts.map((p) => p.trim()).filter(Boolean)) {
    // « Nom <adresse> » découpé sans expression régulière : un nom choisi par l'expéditeur (longue suite d'espaces)
    // ne doit pas déclencher de retour arrière quadratique (audit F3, ReDoS).
    const lt = raw.lastIndexOf('<');
    const inner = lt >= 0 && raw.endsWith('>') ? raw.slice(lt + 1, -1) : null;
    const m = inner && !inner.includes('>') ? inner : null;
    const email = (m ?? raw).trim();
    const name = m !== null ? raw.slice(0, lt).trim().replace(/^"(.*)"$/, '$1').trim() : '';
    if (EMAIL_RE.test(email)) out.valid.push(name ? { name, email } : { email });
    else out.invalid.push(raw);
  }
  return out;
}

export const formatAddress = (a: Address) => (a.name ? `${/[,;"<>]/.test(a.name) ? `"${a.name.replace(/"/g, '')}"` : a.name} <${a.email}>` : a.email);
export const formatRecipients = (list: Address[]) => list.map(formatAddress).join(', ');

// « Re: » et « Fwd: » (reconnus par le regroupement des fils), préfixes existants fusionnés.
export function replySubject(subject: string | null, mode: ReplyMode) {
  const base = (subject ?? '').replace(/^((re|fwd?|tr)\s*:\s*)+/i, '').trim();
  return (mode === 'forward' ? 'Fwd: ' : 'Re: ') + base;
}

export function replyRecipients(e: FullEmail, mode: ReplyMode, me: string): { to: Address[]; cc: Address[] } {
  if (mode === 'forward') return { to: [], cc: [] };
  const mine = (a: Address) => a.email.toLowerCase() === me.toLowerCase();
  const viaReplyTo = !!e.replyTo?.length;
  const from = viaReplyTo ? e.replyTo! : (e.from ?? []);
  // Réponse à son propre message : on répond aux destinataires d'origine, sauf à soi (une note à soi-même reste à soi).
  // Plusieurs expéditeurs dont soi : on répond aux autres.
  const others = (e.to ?? []).filter((a) => !mine(a));
  const fromOthers = from.filter((a) => !mine(a));
  const to = fromOthers.length ? fromOthers : from.length ? (others.length ? others : (e.to ?? [])) : from;
  if (mode === 'reply') return { to, cc: [] };
  const seen = new Set(to.map((a) => a.email.toLowerCase()));
  // Avec Reply-To, l'expéditeur d'origine reste en copie de « Répondre à tous ».
  const cc = [...(viaReplyTo ? (e.from ?? []) : []), ...(e.to ?? []), ...(e.cc ?? [])].filter((a) => {
    const k = a.email.toLowerCase();
    if (mine(a) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { to, cc };
}

// « Répondre à tous » n'est proposé que s'il vise plus de monde que « Répondre » (soi et doublons exclus).
export function replyAllAdds(e: FullEmail, me: string): boolean {
  const key = (r: { to: Address[]; cc: Address[] }) => new Set([...r.to, ...r.cc].map((a) => a.email.toLowerCase()));
  const one = key(replyRecipients(e, 'reply', me));
  return [...key(replyRecipients(e, 'replyAll', me))].some((k) => !one.has(k));
}

export function threadHeaders(e: FullEmail): { inReplyTo: string[] | null; references: string[] | null } {
  if (!e.messageId?.length) return { inReplyTo: null, references: null };
  return { inReplyTo: e.messageId, references: [...new Set([...(e.references ?? []), ...e.messageId])] };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const textToHtml = (s: string) => esc(s).replace(/\r?\n/g, '<br>');

export function htmlToText(html: string): string {
  const d = new DOMParser().parseFromString(html, 'text/html');
  d.querySelectorAll('script, style').forEach((el) => el.remove());
  d.querySelectorAll('br').forEach((el) => el.replaceWith('\n'));
  d.querySelectorAll('p, div, li, tr, h1, h2, h3, h4, h5, h6, blockquote').forEach((el) => el.append('\n'));
  return (d.body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
}

const valueOf = (e: FullEmail, partId: string | null) => (partId ? (e.bodyValues[partId]?.value ?? '') : '');

// Texte de l'original : partie text/plain si elle existe, sinon le HTML converti.
export function bodyText(e: FullEmail): string {
  const text = e.textBody.filter((p) => p.type === 'text/plain').map((p) => valueOf(e, p.partId)).join('\n');
  if (text.trim()) return text.trim();
  return htmlToText(e.htmlBody.filter((p) => p.type === 'text/html').map((p) => valueOf(e, p.partId)).join(''));
}

// Citation construite depuis le texte de l'original (écart n° 4) : jamais son HTML.
export function quoteOf(e: FullEmail, mode: ReplyMode, date: string): { html: string; text: string } {
  const from = e.from?.[0];
  const text = bodyText(e);
  if (mode === 'forward') {
    const head = [
      t.compose.fwdHeader,
      `${t.compose.fromLabel} ${from ? formatAddress(from) : ''}`,
      `${t.compose.dateLabel} ${date}`,
      `${t.compose.subjectLabel} ${e.subject ?? ''}`,
      `${t.compose.toLabel} ${formatRecipients(e.to ?? [])}`,
    ].join('\n');
    return { text: `\n\n${head}\n\n${text}`, html: `<br><br><div class="stalmail-fwd">${textToHtml(head)}<br><br>${textToHtml(text)}</div>` };
  }
  const intro = t.compose.wrote(date, from?.name || from?.email || '');
  return {
    text: `\n\n${intro}\n${text.split('\n').map((l) => `> ${l}`).join('\n')}`,
    html: `<br><br><div class="stalmail-quote">${esc(intro)}<blockquote type="cite" style="margin:0 0 0 .8ex;border-left:2px solid #ccc;padding-left:1ex">${textToHtml(text)}</blockquote></div>`,
  };
}

// Objet Email pour Email/set (spec §7.3) : texte + HTML, images intégrées, pièces jointes. Champs vides omis (Stalwart refuse null).
export function buildEmail(d: Draft, mailboxId: string, forDraft: boolean) {
  const alt = { type: 'multipart/alternative', subParts: [{ partId: 't', type: 'text/plain' }, { partId: 'h', type: 'text/html' }] };
  const related = d.inline.length
    ? { type: 'multipart/related', subParts: [alt, ...d.inline.map((i) => ({ blobId: i.blobId, type: i.type, disposition: 'inline', cid: i.cid }))] }
    : alt;
  const body = d.attachments.length
    ? { type: 'multipart/mixed', subParts: [related, ...d.attachments.map((a) => ({ blobId: a.blobId, type: a.type, name: a.name, disposition: 'attachment' }))] }
    : related;
  return {
    mailboxIds: { [mailboxId]: true },
    keywords: { $draft: true, $seen: true },
    from: [d.from],
    ...(d.replyTo?.length && { replyTo: d.replyTo }),
    ...(d.to.length && { to: d.to }),
    ...(d.cc.length && { cc: d.cc }),
    ...(forDraft && d.bcc.length && { bcc: d.bcc }), // écart n° 2 : Cci seulement dans l'enveloppe à l'envoi
    subject: d.subject,
    ...(d.inReplyTo && { inReplyTo: d.inReplyTo }),
    ...(d.references && { references: d.references }),
    bodyStructure: body,
    bodyValues: { t: { value: d.text }, h: { value: d.html } },
  };
}

export function envelopeFor(d: Draft, delay: number) {
  const rcpt = [...new Set([...d.to, ...d.cc, ...d.bcc].map((a) => a.email.toLowerCase()))];
  return {
    mailFrom: { email: d.from.email, parameters: delay > 0 ? { HOLDFOR: String(delay) } : null },
    rcptTo: rcpt.map((email) => ({ email, parameters: null })),
  };
}

export function replyDraft(e: FullEmail, mode: 'reply' | 'replyAll', text: string, from: Address, me: string, date: string): Draft {
  const { to, cc } = replyRecipients(e, mode, me);
  const q = quoteOf(e, mode, date);
  return { from, to, cc, bcc: [], subject: replySubject(e.subject, mode), html: textToHtml(text) + q.html, text: text + q.text, attachments: [], inline: [], ...threadHeaders(e) };
}

export function replyInit(e: FullEmail, mode: 'reply' | 'replyAll', text: string, me: string, date: string): ComposeInit {
  const { to, cc } = replyRecipients(e, mode, me);
  return { to: formatRecipients(to), cc: formatRecipients(cc), bcc: '', subject: replySubject(e.subject, mode), html: textToHtml(text) + quoteOf(e, mode, date).html, attachments: [], inline: [], ...threadHeaders(e) };
}

const fileAttachments = (e: FullEmail): Attachment[] =>
  e.attachments
    .filter((a) => a.blobId && a.disposition !== 'inline')
    .map((a) => ({ blobId: a.blobId!, name: a.name ?? 'piece-jointe', type: a.type, size: a.size }));

export function forwardInit(e: FullEmail, date: string): ComposeInit {
  return { to: '', cc: '', bcc: '', subject: replySubject(e.subject, 'forward'), html: quoteOf(e, 'forward', date).html, attachments: fileAttachments(e), inline: [], inReplyTo: null, references: null };
}

export function draftInit(d: Draft, draftId?: string): ComposeInit {
  return { to: formatRecipients(d.to), cc: formatRecipients(d.cc), bcc: formatRecipients(d.bcc), subject: d.subject, html: d.html, attachments: d.attachments, inline: d.inline, inReplyTo: d.inReplyTo, references: d.references, draftId };
}

// Images du brouillon rouvert encore référencées en cid: dans le corps (rechargement échoué) : ajoutées à celles de l'inliner.
export function keepInline(html: string, found: Inline[], keep: Inline[]): Inline[] {
  return [...found, ...keep.filter((i) => html.includes(`cid:${i.cid}`) && !found.some((f) => f.cid === i.cid))];
}

// Brouillon existant rouvert dans l'éditeur (écart n° 6).
export function emailInit(e: FullEmail): ComposeInit {
  const html = e.htmlBody.some((p) => p.type === 'text/html')
    ? e.htmlBody.map((p) => valueOf(e, p.partId)).join('')
    : textToHtml(e.textBody.map((p) => valueOf(e, p.partId)).join('\n'));
  return {
    to: formatRecipients(e.to ?? []),
    cc: formatRecipients(e.cc ?? []),
    bcc: formatRecipients(e.bcc ?? []),
    subject: e.subject ?? '',
    html,
    attachments: fileAttachments(e),
    inline: e.attachments.filter((a) => a.cid && a.blobId && a.disposition === 'inline').map((a) => ({ blobId: a.blobId!, type: a.type, cid: a.cid!.replace(/^<|>$/g, '') })),
    inReplyTo: e.inReplyTo,
    references: e.references,
    draftId: e.id,
  };
}
