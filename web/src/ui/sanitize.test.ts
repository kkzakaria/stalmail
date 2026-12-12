// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { linkify, sanitizeEmailHtml } from './sanitize';

const clean = (html: string, allowRemote = false) =>
  sanitizeEmailHtml(html, { allowRemote, cid: (id) => (id === 'logo@x' ? 'blob:https://m/logo' : undefined) });
const dom = (html: string) => new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');

describe('corpus XSS (spec §8.1) : rien d’exécutable ne passe', () => {
  it.each([
    '<script>alert(1)</script><p>ok</p>',
    '<img src=x onerror="alert(1)"><p onclick="alert(1)">ok</p>',
    '<a href="javascript:alert(1)">ok</a>',
    '<svg><script>alert(1)</script><a xlink:href="javascript:alert(1)"><text>ok</text></a></svg>',
    '<meta http-equiv="refresh" content="0;url=https://evil.example">',
    '<base href="https://evil.example/">',
    '<form action="https://evil.example"><input name="p"><button>ok</button></form>',
    '<iframe src="https://evil.example"></iframe><object data="x"></object><embed src="x">',
  ])('%s', (html) => {
    const d = dom(clean(html).html);
    expect(d.querySelectorAll('script, svg, meta, base, form, input, button, iframe, object, embed')).toHaveLength(0);
    expect([...d.querySelectorAll('*')].some((el) => [...el.attributes].some((a) => a.name.startsWith('on')))).toBe(false);
    expect(d.body.innerHTML).not.toMatch(/javascript:/i);
  });

  it('CSS : url() et @import distants neutralisés et comptés', () => {
    const r = clean('<style>@import "https://evil.example/x.css"; p{background:url(https://evil.example/t.png)}</style><div style="background-image:url(\'https://evil.example/p.gif\')">x</div>');
    expect(r.html).not.toMatch(/evil\.example/);
    expect(r.blocked).toBe(3);
    expect(r.html).toMatch(/<style>/); // les styles du mail restent
  });
});

describe('images et liens (spec §7.2)', () => {
  it('images distantes bloquées par défaut, rétablies sur demande', () => {
    const html = '<img alt="a" src="https://cdn.example/a.png" srcset="https://cdn.example/a2.png 2x">';
    const off = clean(html);
    expect(dom(off.html).querySelector('img')!.hasAttribute('src')).toBe(false);
    expect(dom(off.html).querySelector('img')!.hasAttribute('srcset')).toBe(false);
    expect(off.blocked).toBe(1);
    const on = clean(html, true);
    expect(dom(on.html).querySelector('img')!.getAttribute('src')).toBe('https://cdn.example/a.png');
    expect(on.blocked).toBe(0);
  });

  it('cid: résolu vers l’URL blob de la pièce jointe, inconnu retiré ; data: image conservée', () => {
    const d = dom(clean('<img alt="1" src="cid:logo@x"><img alt="2" src="cid:autre@x"><img alt="3" src="data:image/png;base64,AAAA">').html);
    expect(d.querySelector('[alt="1"]')!.getAttribute('src')).toBe('blob:https://m/logo');
    expect(d.querySelector('[alt="2"]')!.hasAttribute('src')).toBe(false);
    expect(d.querySelector('[alt="3"]')!.getAttribute('src')).toMatch(/^data:image\/png/);
  });

  it('liens : nouvel onglet, sans referrer ni opener', () => {
    const a = dom(clean('<a href="https://site.example/x">x</a>').html).querySelector('a')!;
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toBe('noopener noreferrer');
  });
});

describe('CSS non analysable : rejeté et compté', () => {
  it('url( suivi d\'une longue suite d\'espaces : temps linéaire (ReDoS à l\'ouverture d\'un mail)', () => {
    const t0 = performance.now();
    const r = clean(`<div style="background:url(${' '.repeat(50000)}x">a</div><style>p{background:url(${' '.repeat(50000)}x}</style><p>b</p>`);
    expect(performance.now() - t0).toBeLessThan(500);
    expect(r.html).not.toMatch(/url\(/);
    expect(r.blocked).toBeGreaterThan(0);
  });
  it.each([
    `<div style="background-image:image-set('https://evil.example/a.png' 1x)">x</div>`,
    '<div style="background:-webkit-image-set(&quot;https://evil.example/b.png&quot; 1x)">x</div>',
    '<div style="background:\\75rl(https://evil.example/c.png)">x</div>',
    '<style>p{background:url("https://evil.exa\\\nmple/f.png")}</style><p>x</p>',
    '<style>@\\69mport "https://evil.example/e.css";</style><p>x</p>',
    "<style>.j{background:url('data:image/png,x\n);} .k{background-image:url(https://evil.example/k.png)} .l{x:')}</style><p class=k>k</p>",
    '<div style="background:url(https://evil.example/a.png">x</div>',
    '<style>p{background:url(https://evil.example/b.png</style><p>x</p>',
  ])('%s', (html) => {
    const r = clean(html);
    expect(r.html).not.toMatch(/evil\.example/);
    expect(r.blocked).toBeGreaterThan(0);
  });
});

describe('linkify (mails texte)', () => {
  it('découpe texte et liens, sans la ponctuation finale', () =>
    expect(linkify('voir https://a.example/x, et http://b.example.')).toEqual([
      { text: 'voir ' },
      { href: 'https://a.example/x' },
      { text: ', et ' },
      { href: 'http://b.example' },
      { text: '.' },
    ]));
});

describe('cid résolu en data:', () => {
  it('l’URL data: renvoyée par cid est conservée', () => {
    const h = sanitizeEmailHtml('<img alt="a" src="cid:logo@x">', { allowRemote: false, cid: () => 'data:image/png;base64,AAAA' }).html;
    expect(h).toContain('src="data:image/png;base64,AAAA"');
  });
});

describe('http:// après consentement, cid: encodés', () => {
  it('allowRemote : http:// et //hôte réécrits en https://, y compris en CSS', () => {
    const d = dom(clean('<img alt="1" src="http://cdn.example/a.png"><img alt="2" src="//cdn.example/b.png"><div style="background:url(http://cdn.example/c.png)">x</div>', true).html);
    expect(d.querySelector('img[alt="1"]')?.getAttribute('src')).toBe('https://cdn.example/a.png');
    expect(d.querySelector('img[alt="2"]')?.getAttribute('src')).toBe('https://cdn.example/b.png');
    expect(d.querySelector('div')?.getAttribute('style')).toContain('https://cdn.example/c.png');
    expect(d.querySelector('div')?.getAttribute('style')).not.toContain('http://');
  });
  it('sans consentement : http:// retiré et compté', () => {
    const r = clean('<img alt="1" src="http://cdn.example/a.png">');
    expect(dom(r.html).querySelector('img')?.hasAttribute('src')).toBe(false);
    expect(r.blocked).toBe(1);
  });
  it('cid: encodé en pourcentage, et url(cid:<…>) en CSS', () => {
    expect(dom(clean('<img src="cid:logo%40x">').html).querySelector('img')?.getAttribute('src')).toBe('blob:https://m/logo');
    expect(dom(clean('<div style="background:url(cid:<logo@x>)">x</div>').html).querySelector('div')?.getAttribute('style')).toContain('blob:https://m/logo');
    expect(dom(clean('<img src="cid:%E0%A4%A">').html).querySelector('img')?.hasAttribute('src')).toBe(false);
  });
});

describe('cid conservé', () => {
  it('une URL cid: renvoyée par le rappel est conservée', () => {
    expect(sanitizeEmailHtml('<img alt="a" src="cid:logo@x">', { allowRemote: false, cid: (id) => `cid:${id}` }).html).toContain('src="cid:logo@x"');
  });
});

describe('éditeur (contenu inséré dans la page elle-même)', () => {
  it('ni <style>, ni class, ni positionnement : le contenu reste dans l’éditeur', () => {
    const h = sanitizeEmailHtml('<style>body{display:none}</style><div class="composer" style="position:fixed;inset:0;z-index:99999;color:red">x</div>', { allowRemote: false, cid: () => undefined, editor: true }).html;
    expect(h).not.toMatch(/<style|class=|position|z-index|inset/i);
    expect(h).toMatch(/color:\s*red/);
  });
  it('positionnement caché derrière un commentaire CSS : retiré aussi (liste blanche)', () => {
    const h = sanitizeEmailHtml('<div style="color:red;/**/position:fixed;/**/z-index:9;font-weight:bold;text-align:center">x</div>', { allowRemote: false, cid: () => undefined, editor: true }).html;
    expect(h).not.toMatch(/position|z-index/i);
    expect(h).toMatch(/color: red/);
    expect(h).toMatch(/font-weight: bold/);
    expect(h).toMatch(/text-align: center/);
  });
  it('raccourcis admis dépliés par le CSSOM (white-space, border-radius) : gardés, border-image non', () => {
    const h = sanitizeEmailHtml('<div style="white-space:pre;border-radius:3px;border:1px solid red;border-image:url(https://x.test/a.png) 1;position:absolute">x</div>', { allowRemote: true, cid: () => undefined, editor: true }).html;
    expect(h).not.toMatch(/position|border-image|url\(/i);
    expect(h).toMatch(/white-space: pre/);
    expect(h).toMatch(/border-radius: 3px/);
  });
  it('variables, échappements, commentaires, border-image, !important : seule la liste blanche passe', () => {
    const ed = (style: string) => sanitizeEmailHtml(`<div style='${style}'>x</div>`, { allowRemote: true, cid: () => undefined, editor: true }).html;
    expect(ed('--x:fixed;position:var(--x);z-index:9')).not.toMatch(/style=/);
    expect(ed('\\70 osition:fixed;color:red')).toMatch(/style="color: red;?"/);
    expect(ed('color:red/*x*/;inset:0')).toMatch(/style="color: red;?"/);
    expect(ed('border:1px solid red;border-image:url(//x/a) 1')).not.toMatch(/border-image|url\(/i);
    expect(ed('font-family:"\\70"')).not.toMatch(/\\/);
    const imp = ed('position:fixed!important;color:red!important');
    expect(imp).not.toMatch(/position/);
    expect(imp).toMatch(/color: red !important/);
  });
  it('les classes de stalmail (citation, signature) restent', () => {
    const h = sanitizeEmailHtml('<div class="stalmail-quote composer">q</div><div class="cmp-sig">s</div>', { allowRemote: false, cid: () => undefined, editor: true }).html;
    expect(h).toBe('<div class="stalmail-quote">q</div><div class="cmp-sig">s</div>');
  });
});
