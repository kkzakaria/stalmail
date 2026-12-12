// Assainissement du HTML des mails (spec §7.2) : DOMPurify, ressources distantes bloquées, liens externes.
import DOMPurify from 'dompurify';

// editor : HTML inséré dans la page même (éditeur), pas dans l'iframe isolée du lecteur — ni feuille de style, ni classe, ni positionnement.
export interface SanitizeOptions { allowRemote: boolean; cid: (contentId: string) => string | undefined; editor?: boolean }
export interface Sanitized { html: string; blocked: number }

const REMOTE = /^(https?:)?\/\//i;
// Identifiant cid: sans <…>, décodé (« cid:logo%40x ») ; valeur brute si le décodage échoue.
const cidOf = (ref: string) => {
  const id = ref.slice(4).replace(/^<|>$/g, '');
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
};
// L'iframe n'autorise que https: après consentement : http:// et //hôte y sont réécrits.
const toHttps = (u: string) => u.replace(/^(?:https?:)?\/\//i, 'https://');
// Une branche par forme (guillemets doubles, simples, sans guillemets), chacune excluant espaces et délimiteurs :
// pas de retour arrière quadratique sur `url(` suivi d'espaces (le CSS d'un mail est choisi par l'expéditeur).
// Les guillemets ne franchissent pas une fin de ligne : `url('…⏎…')` reste non analysé, donc rejeté par css().
const CSS_URL = /url\(\s*(?:"([^"\n\r\f]*)"|'([^'\n\r\f]*)'|([^\s'"()]+))\s*\)/gi;
// Éditeur : liste blanche des propriétés de mise en forme, lues par le CSSOM (commentaires et échappements déjà résolus).
// Le CSSOM ne liste que des propriétés longues : un raccourci admis (text-align, white-space, vertical-align, border-radius)
// se déplie, selon le moteur, en propriétés longues qui doivent figurer ici (border-image-* non : url()).
const EDITOR_CSS = /^(?:color|background-color|font(?:-[a-z-]+)?|text-(?:align(?:-all|-last)?|decoration(?:-[a-z]+)?|indent|transform|wrap-mode)|line-height|letter-spacing|word-spacing|white-space(?:-collapse|-trim)?|vertical-align|baseline-(?:source|shift)|alignment-baseline|(?:margin|padding)(?:-(?:top|right|bottom|left))?|border(?:-(?:top|right|bottom|left))?(?:-(?:width|style|color))?|border(?:-(?:top|bottom)-(?:left|right))?-radius|border-collapse|list-style-type|width|height|max-width)$/;
// Le reste est retiré du CSSOM, qui resérialise : les propriétés longues d'un même raccourci s'y regroupent.
const editorStyle = (st: CSSStyleDeclaration) => {
  for (const n of [...Array(st.length).keys()].map((i) => st[i])) if (!EDITOR_CSS.test(n)) st.removeProperty(n);
  return st.cssText;
};
const FORBID = ['form', 'input', 'button', 'select', 'textarea', 'base', 'meta', 'link', 'iframe', 'frame', 'frameset', 'object', 'embed', 'svg', 'math'];

export function sanitizeEmailHtml(html: string, opts: SanitizeOptions): Sanitized {
  let blocked = 0;
  const purify = DOMPurify(window); // instance dédiée : les hooks ne fuient pas d'un mail à l'autre
  const rewrite = (s: string) =>
    s
      .replace(/@import[^;]*;?/gi, () => {
        blocked++;
        return '';
      })
      .replace(CSS_URL, (m, dq: string | undefined, sq: string | undefined, bare: string | undefined) => {
        const url = dq ?? sq ?? bare ?? '';
        if (/^data:image\//i.test(url)) return m;
        if (/^cid:/i.test(url)) {
          const u = opts.cid(cidOf(url));
          return u ? `url("${u}")` : 'none';
        }
        if (REMOTE.test(url) && opts.allowRemote) return /^https:/i.test(url) ? m : `url("${toHttps(url).replace(/["\\]/g, '')}")`;
        blocked++;
        return 'none';
      });
  // Ce que les regex ne savent pas analyser (échappements, image-set, @import résiduel) est rejeté en bloc.
  const css = (s: string) => {
    const r = rewrite(s);
    // Un `url(` non fermé (valide en CSS : court jusqu'à la fin) n'est pas réécrit par CSS_URL : il reste après avoir retiré les url() bien formés.
    if (/\\|image-set\(|@import/i.test(r) || /url\(/i.test(r.replace(CSS_URL, ''))) {
      blocked++;
      return '';
    }
    return r;
  };
  purify.addHook('uponSanitizeElement', (node, data) => {
    if (data.tagName === 'style' && node.textContent) node.textContent = css(node.textContent);
  });
  purify.addHook('afterSanitizeAttributes', (node) => {
    const el = node as Element;
    const style = el.getAttribute('style');
    if (style) {
      const c = css(opts.editor ? editorStyle((el as HTMLElement).style) : style);
      if (c) el.setAttribute('style', c);
      else el.removeAttribute('style');
    }
    // Éditeur : seules les classes propres à stalmail (citation, transfert, signature) restent, pas celles de l'interface.
    if (opts.editor && el.hasAttribute('class')) {
      const keep = [...el.classList].filter((c) => /^stalmail-|^cmp-sig$/.test(c));
      if (keep.length) el.setAttribute('class', keep.join(' '));
      else el.removeAttribute('class');
    }
    if (el.tagName === 'A') {
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    }
    el.removeAttribute('srcset');
    for (const attr of ['src', 'background', 'poster']) {
      const v = el.getAttribute(attr);
      if (v === null) continue;
      if (/^cid:/i.test(v)) {
        const u = opts.cid(cidOf(v));
        if (u) el.setAttribute(attr, u);
        else el.removeAttribute(attr);
      } else if (REMOTE.test(v)) {
        if (!opts.allowRemote) {
          el.removeAttribute(attr);
          blocked++;
        } else el.setAttribute(attr, toHttps(v));
      } else if (!/^data:image\//i.test(v)) {
        el.removeAttribute(attr); // chemins relatifs et autres schémas : rien à charger
      }
    }
  });
  const clean = opts.editor
    ? purify.sanitize(html, { FORBID_TAGS: [...FORBID, 'style'], FORBID_ATTR: ['srcset', 'action', 'formaction', 'id'] })
    : purify.sanitize(html, { FORBID_TAGS: FORBID, FORBID_ATTR: ['srcset', 'action', 'formaction'], ADD_TAGS: ['style'], FORCE_BODY: true });
  return { html: clean, blocked };
}

export type Chunk = { text: string } | { href: string };
const URL_RE = /\bhttps?:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]]/gi;

export function linkify(text: string): Chunk[] {
  const out: Chunk[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const i = m.index ?? 0;
    if (i > last) out.push({ text: text.slice(last, i) });
    out.push({ href: m[0] });
    last = i + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}
