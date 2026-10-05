# Plan 4a — Lecture : routes, liste, lecteur, actions, clavier — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remplacer la vue provisoire du plan 3 par le webmail du design pour **lire et trier** son courrier : barre latérale (dossiers, Indésirables visibles, étiquettes), liste des conversations (recherche, filtres, période, tri, pagination, sélection), lecteur (HTML assaini dans une iframe, images distantes bloquées, pièces jointes, source), actions optimistes avec « Annuler » (archiver, supprimer, spam, restaurer, lu/non lu, favori, épingle, étiquettes), routes, raccourcis clavier et accessibilité.

**Architecture:** La logique JMAP reste dans `web/src/jmap/` et se teste sans navigateur : `mail.ts` (fonctions pures : filtres, lots d'appels, correctifs des actions), `store.ts` réécrit (boîtes, liste courante avec cache par paramètres, fil ouvert, actions optimistes, `/changes`). L'état d'interface vit dans `web/src/app/` (routeur maison, vue liste, toasts, raccourcis, thème). Les composants de `web/src/ui/` sont des portages de `design/mail-views.jsx` et `design/mail-app.jsx`, débarrassés des fonctions retirées par la spec §2. Le HTML des mails passe par DOMPurify puis une iframe `srcdoc` sandboxée sans scripts. Le parcours réel est vérifié par Playwright contre une vraie installation (`tests/e2e-web.sh`).

**Tech Stack:** React 19, TypeScript 7, Vite 8, Vitest 5 (+ jsdom pour l'assainissement), DOMPurify 3.4.16, Playwright (Chromium), Stalwart `v0.16.24`.

**Spec:** `docs/superpowers/specs/2026-09-30-stalmail-design.md` (rév. 5) — §2 (repris / retiré), §6 (couche JMAP, chargement, épinglés, actions, optimiste, correspondance), §7 (front), §7.1 (routes), §7.2 (affichage), §7.5 (accessibilité), §8.1, §8.2 (scénarios 4–6), §11 (suivi Indésirables).

**Découpage du plan 4** (validé le 2026-10-02) : **4a Lecture** (ce plan) · **4b Rédaction** (Composer, envoi + annulation, brouillons, pièces jointes, Identity, réponse rapide) · **4c Finition** (Réglages, Aide, PWA, polices, protocole de performance + `seed.ts`, CI de release GHCR et `v0.1.0`, sélecteur de comptes partagés, notifications).

## Sources vérifiées pour ce plan (règle : documentation d'abord, puis confirmation)

| Comportement | Documentation | Confirmation (installation locale, 2026-10-02) |
|---|---|---|
| Boîtes créées pour un nouveau compte : réception, brouillons, envoyés, indésirables, corbeille — **pas d'Archive** | stalw.art *Email › Settings › IMAP* (`defaultFolders`, clés `inbox` … `archive`) | `Mailbox/get` d'un compte neuf : `Inbox`, `Drafts`, `Sent Items`, `Junk Mail`, `Deleted Items` |
| Création d'une boîte avec rôle (`Mailbox/set` `create {name, role:"archive"}`) et d'une étiquette (`create {name}`) | RFC 8621 §2.5 | `created: {ar:{id}, lb:{id}}` |
| `unreadThreads` / `totalThreads` par boîte | RFC 8621 §2 | présents dans `Mailbox/get` |
| `collapseThreads: true` renvoie un email par fil, le plus récent selon le tri | RFC 8621 §4.4 | fil de 2 messages → l'id de la réponse |
| Fils regroupés par `In-Reply-To` / `References` ; `Thread/get` : `emailIds` du plus ancien au plus récent | RFC 8621 §3 | réponse rattachée au même `threadId`, `emailIds` dans l'ordre d'arrivée |
| Référence de résultat `"/list/*/emailIds"` aplatie en une seule liste | RFC 8620 §3.7 | — |
| `notKeyword: $pinned` + `collapseThreads` peut renvoyer **un autre email** d'un fil épinglé | RFC 8621 §4.4 (le regroupement s'applique après le filtre) | fil épinglé sur sa réponse : la requête « autres » renvoie le premier message du même fil |
| `Email/set` : correctifs `mailboxIds/<id>` et `keywords/<k>` (`true`/`null`), remplacement complet `mailboxIds` ; `Email/changes` liste les emails modifiés | RFC 8620 §5.3, RFC 8621 §4.6 | archivage d'un fil de 2 emails, `$seen`, `$flagged`, `$pinned`, puis retour à l'état d'avant |
| Corps : `htmlBody` peut contenir une partie `text/plain` (mail texte seul) ; `bodyValues[partId].value`, `isTruncated` | RFC 8621 §4.1.4 | mail HTML (`<script>` et image distante intacts côté serveur) et mail texte |
| Recherche plein texte : filtre `text` | RFC 8621 §4.4.1 | `{"text":"devis"}` → le fil attendu |
| `after` / `before` sur `receivedAt` (UTCDate, sans fraction de seconde) | RFC 8620 §1.4, RFC 8621 §4.4.1 | — |
| Téléchargement d'un blob : gabarit `downloadUrl` `{accountId}`, `{blobId}`, `{name}`, `{type}` | RFC 8620 §6.2 | URL de session vue au plan 3 |
| Une réponse **sans `Message-ID`** rattachée à un fil (`In-Reply-To`) est acceptée en SMTP puis écartée silencieusement ; avec un `Message-ID`, elle est livrée et rejoint le fil | — | essai réel (3 variantes) ; le plan 4b vérifiera que les emails créés par `Email/set` reçoivent un `Message-ID` |
| Classement anti-spam appris des actions de l'utilisateur ; mots-clés IMAP/JMAP `$junk` / `$notjunk` | stalw.art *Spam filter › Classifier › Training* ; registre IANA des mots-clés IMAP | — |
| DOMPurify : `FORBID_TAGS`, `ADD_TAGS`, `FORCE_BODY`, hooks `uponSanitizeElement` / `afterSanitizeAttributes`, instance dédiée `DOMPurify(window)` | github.com/cure53/DOMPurify (README, 3.4.16) | — |
| Une iframe `srcdoc` hérite de la CSP de la page ; `sandbox` sans `allow-scripts` n'exécute aucun script, même avec `allow-same-origin` | HTML Living Standard (*iframe sandbox*, *srcdoc*) ; MDN *iframe* | — |
| Vitest : environnement par fichier via le commentaire `// @vitest-environment jsdom` | vitest.dev *environment* | — |

## Écarts à la spec (à valider par l'utilisateur avant exécution ; la tâche 9 met la spec à jour)

1. **Boîte Archive créée à la demande** par le webmail (`Mailbox/set` `{name:"Archive", role:"archive"}`) à la première action qui en a besoin : Stalwart n'en crée pas pour un nouveau compte.
2. **Épinglés dédoublonnés par fil côté client** : la requête « autres » (`notKeyword: $pinned`) peut renvoyer un autre email d'un fil épinglé ; tout fil déjà présent est écarté (aussi lors des pages suivantes).
3. **Compteurs de la barre latérale = conversations** : `unreadThreads` pour Réception et **Indésirables** (rend ce dossier visible, suivi §11), `totalEmails` pour Brouillons, rien pour les autres.
4. **Iframe des mails : `sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"`** (au lieu de « sans `allow-same-origin` ») : sans même origine, la page ne peut pas mesurer la hauteur du contenu et l'iframe garde une hauteur fixe. Aucun script ne s'exécute (pas d'`allow-scripts`, DOMPurify, CSP `script-src 'self'` héritée).
5. **État d'une conversation dans la liste = son email représentatif** (celui que renvoie `collapseThreads` dans la vue) : non-lu, favori, épinglé, étiquettes. Favori et épingle sont **posés sur ce représentatif** (au lieu du « dernier email du fil » : dans la réception, le dernier email peut être une réponse envoyée, invisible dans la vue) et **retirés de tous** les emails du fil. « Marquer comme non lu » retire `$seen` du représentatif ; ouvrir un fil marque lus tous ses emails.
6. **Sémantique des déplacements** (par email du fil, calculée sur l'état serveur relu juste avant l'`Email/set`) : *archiver* = retirer de la réception et ajouter Archive (étiquettes conservées) ; *supprimer* et *spam* = remplacer toutes les boîtes par Corbeille / Indésirables (spam pose aussi `$junk`, retire `$notjunk`) ; *restaurer* (« Déplacer vers la réception », « Ce n'est pas un spam », depuis Archivés / Indésirables / Corbeille) = retirer Archive, Indésirables et Corbeille, ajouter la réception (`$notjunk` si l'email venait des Indésirables) ; dans la **Corbeille**, « Supprimer définitivement » (`Email/set destroy`) après confirmation, sans annulation ; retirer la dernière étiquette d'un email qui n'est dans aucune autre boîte le range dans Archive.
7. **Nom affiché = partie locale de l'adresse de connexion** ; le nom d'`Identity` arrive avec le profil (plan 4c).
8. **Ouvrir un fil depuis une recherche** : `/search?q=…&thread=<id>` (la spec ne donne pas de route de lecture pour la recherche).
9. **Reporté** : rédaction (bouton « Nouveau message », bouton flottant, réponse rapide, raccourci `c`) → 4b ; Réglages, Aide, raccourci `?`, sélecteur de comptes partagés, toast « Nouveau message » et notifications → 4c. **Retiré** : impression (absente de la spec). Les routes `/settings/…` et `/help` existent dès 4a mais renvoient vers la réception jusqu'au plan 4c.

## Global Constraints

- Runtime web : `react`, `react-dom`, `dompurify@3.4.16` (exactement). Aucune autre dépendance d'exécution. Dépendance de dev ajoutée : `jsdom@30.1.1`.
- Aucune ressource externe chargée par l'application ; CSP inchangée (`Caddyfile`).
- Toutes les chaînes UI en français dans `web/src/strings.ts` ; dates via `Intl.DateTimeFormat('fr', …)`.
- Iframe des mails : `sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"`, **jamais** `allow-scripts` ; HTML passé par `sanitizeEmailHtml` avant tout affichage.
- Clés `localStorage` : `stalmail.refresh` (plan 3), `stalmail.theme`, `stalmail.labelColors`, `stalmail.swipeHint`.
- Boutons à icône seule : `aria-label` obligatoire (un `title` ne suffit pas, spec §7.5).
- Fonctions retirées par la spec §2 : ne pas porter (Reporter/snooze, IA, Calendrier, Contacts, multi-compte/ajout de compte, Ignorer, Filtrer, Bloquer, Hameçonnage, « Options d'envoi », simulations, `tweaks-panel.jsx`).
- Palette des étiquettes et avatars : `['#2a6fdb', '#7a5ae0', '#1f8a5b', '#d6932b', '#c2417a', '#0a9396', '#d6493b']`.
- Liste : pages de `50` fils ; `maxBodyValueBytes` = `262144`.
- Toute tâche se termine par `cd web && npm run build && npm test` vert ; les tâches 5 à 8 aussi par `bash tests/e2e-web.sh` vert (installation localhost, plusieurs minutes, ports 25/80/443/465/993/4190/8443/18080 libres).
- Aucune dépendance système nouvelle (les dépendances Chromium de Playwright sont déjà installées).

## Review Focus

- **Conversation de plusieurs messages dont la réponse est dans Envoyés** : archiver depuis la réception ne doit pas déplacer la copie envoyée ; le favori posé depuis la liste reste visible sur la ligne — tâches 2 (unitaire `patchFor`) et 3 (store : email représentatif) ; étiqueter un fil de deux messages — tâche 7 (Playwright).
- **Push qui arrive pendant une action optimiste** : la ligne ne doit pas réapparaître puis disparaître — tâche 3 (`sync` différée tant qu'une action est en cours).
- **Mail HTML hostile** (scripts, `on*=`, `javascript:`, SVG, `url()` CSS, `@import`, `<meta refresh>`, `<base>`, `<form>`) et images distantes : rien n'est exécuté ni chargé avant « Afficher les images » — tâche 4 (corpus jsdom) et tâche 6 (Playwright).
- **Retour navigateur sur mobile (390 px)** : ferme la lecture et revient à la liste, sans sortir de l'application — tâche 6 (Playwright).
- **Parcours au clavier seul** (ouvrir, naviguer, archiver, aller dans un dossier) et focus visible — tâche 8 (Playwright).

---

## Structure des fichiers

| Fichier | Rôle |
|---|---|
| `web/package.json`, `web/package-lock.json` | `dompurify`, `jsdom` (dev). |
| `web/src/app/route.ts` (+ `.test.ts`) | Routes, `navigate`, `useRoute`. |
| `web/src/app/format.ts` (+ `.test.ts`) | Dates et tailles (Intl `fr`). |
| `web/src/app/theme.ts` | Thème clair/sombre par appareil. |
| `web/src/app/labels.ts` (+ `.test.ts`) | Étiquettes = boîtes sans rôle, couleurs (hash + surcharge locale). |
| `web/src/app/actions.ts` (+ `.test.ts`) | Actions selon le dossier, messages de toast. |
| `web/src/app/useMailView.ts` | Filtre rapide, période, tri, sélection. |
| `web/src/app/useToast.ts`, `useFocusTrap.ts`, `useMedia.ts`, `useShortcuts.ts` | Toasts, piège à focus, media queries, raccourcis. |
| `web/src/app/MailApp.tsx` | Assemblage : route ↔ store, push, actions, modales. |
| `web/src/app/App.tsx` | Choix Login / MailApp. |
| `web/src/jmap/mail.ts` (+ `.test.ts`) | Filtres, lots d'appels, correctifs (pur). |
| `web/src/jmap/client.ts` (+ `.test.ts`) | Ajout de `download`. |
| `web/src/jmap/store.ts` (+ `.test.ts`) | Réécrit : liste, fil, actions optimistes, `/changes`. |
| `web/src/ui/bits.tsx` | Avatar, Tag, couleurs, `saveBlob`. |
| `web/src/ui/Popover.tsx`, `Modal.tsx` | Popover, feuille tactile, modale de confirmation. |
| `web/src/ui/Sidebar.tsx`, `MailList.tsx`, `DateFilter.tsx`, `Reader.tsx`, `LabelMenu.tsx`, `RowMenu.tsx`, `useSwipe.ts` | Portages du design. |
| `web/src/ui/sanitize.ts` (+ `.test.ts`), `MessageBody.tsx` | Assainissement et affichage des mails. |
| `web/src/ui/Inbox.tsx` | **Supprimé** (vue provisoire du plan 3). |
| `web/src/strings.ts`, `web/src/mail.css`, `web/src/main.tsx` | Chaînes, styles ajoutés, thème au démarrage. |
| `web/e2e/helpers.ts`, `web/e2e/*.spec.ts` | Sélecteurs du nouveau design, API JMAP de vérification, nouveaux scénarios. |
| `docs/superpowers/specs/2026-09-30-stalmail-design.md`, `CHANGELOG.md`, `README.md` | Tâche 9. |

---

### Task 1: Socle — dépendances, routes, dates, thème

**Files:**
- Modify: `web/package.json`, `web/package-lock.json` (via npm)
- Create: `web/src/app/route.ts`, `web/src/app/route.test.ts`, `web/src/app/format.ts`, `web/src/app/format.test.ts`, `web/src/app/theme.ts`
- Modify: `web/src/main.tsx`

**Interfaces:**
- Consumes : rien.
- Produces :
  - `FOLDERS` (`['inbox','starred','sent','drafts','archive','junk','trash']`), `type Folder`, `type Route` (`folder` | `label` | `search` | `settings` | `help`), `parseRoute(pathname, search?) → Route`, `formatRoute(Route) → string`, `withThread(Route, threadId?) → Route`, `navigate(Route, {replace?, state?})`, `useRoute() → Route`.
  - `listDate(iso, now?) → string`, `fullDate(iso) → string`, `dayLabel(Date) → string`, `isoDay(Date) → 'YYYY-MM-DD'`, `formatSize(bytes) → string`.
  - `type Theme = 'light' | 'dark'`, `getTheme() → Theme`, `applyTheme(theme, persist?)`.

- [ ] **Step 1: Dépendances**

```bash
cd web && npm install --save-exact dompurify@3.4.16 && npm install --save-dev --save-exact jsdom@30.1.1
```

Expected : `package.json` contient `"dompurify": "3.4.16"` dans `dependencies` et `"jsdom": "30.1.1"` dans `devDependencies`.

- [ ] **Step 2: Tests des routes et des dates (rouges)**

`web/src/app/route.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { formatRoute, parseRoute, withThread, type Route } from './route';

const roundTrip = (r: Route) => {
  const u = new URL(formatRoute(r), 'https://m');
  return parseRoute(u.pathname, u.search);
};

describe('routes (spec §7.1)', () => {
  it.each<[string, string, Route]>([
    ['/mail/inbox', '', { name: 'folder', folder: 'inbox' }],
    ['/mail/archive/T1', '', { name: 'folder', folder: 'archive', threadId: 'T1' }],
    ['/mail/starred', '', { name: 'folder', folder: 'starred' }],
    ['/label/Mb%2F1/T2', '', { name: 'label', id: 'Mb/1', threadId: 'T2' }],
    ['/search', '?q=devis+projet&thread=T3', { name: 'search', q: 'devis projet', threadId: 'T3' }],
    ['/settings/appearance', '', { name: 'settings', section: 'appearance' }],
    ['/help', '', { name: 'help' }],
  ])('%s%s', (path, search, route) => {
    expect(parseRoute(path, search)).toEqual(route);
    expect(roundTrip(route)).toEqual(route);
  });

  it.each(['/', '/mail', '/mail/snoozed', '/inconnu'])('%s → réception', (path) => {
    expect(parseRoute(path)).toEqual({ name: 'folder', folder: 'inbox' });
  });

  it('withThread : ouvre/ferme un fil sur les routes de liste, ignore réglages et aide', () => {
    expect(withThread({ name: 'folder', folder: 'inbox' }, 'T')).toEqual({ name: 'folder', folder: 'inbox', threadId: 'T' });
    expect(withThread({ name: 'search', q: 'x', threadId: 'T' }, undefined)).toEqual({ name: 'search', q: 'x' });
    expect(withThread({ name: 'help' }, 'T')).toEqual({ name: 'help' });
  });
});
```

`web/src/app/format.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { formatSize, isoDay, listDate } from './format';

describe('listDate', () => {
  const now = new Date(2026, 9, 2, 18, 0);
  it('aujourd’hui : heure', () => expect(listDate(new Date(2026, 9, 2, 9, 5).toISOString(), now)).toBe('09:05'));
  it('cette année : jour et mois', () => expect(listDate(new Date(2026, 5, 8, 12).toISOString(), now)).toBe('8 juin'));
  it('année précédente : date courte', () => expect(listDate(new Date(2025, 5, 8, 12).toISOString(), now)).toBe('08/06/2025'));
});

describe('isoDay / formatSize', () => {
  it('jour local au format YYYY-MM-DD', () => expect(isoDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05'));
  it.each([[512, '512 o'], [2048, '2 Ko'], [1_572_864, '1,5 Mo']])('%d → %s', (n, s) => expect(formatSize(n)).toBe(s));
});
```

Run: `cd web && npx vitest run src/app`
Expected: FAIL (`Cannot find module './route'` / `'./format'`).

- [ ] **Step 3: `web/src/app/route.ts`**

```ts
// Routeur maison (spec §7.1) : routes de l'application sur history.pushState / popstate.
import { useMemo, useSyncExternalStore } from 'react';

export const FOLDERS = ['inbox', 'starred', 'sent', 'drafts', 'archive', 'junk', 'trash'] as const;
export type Folder = (typeof FOLDERS)[number];
export type Route =
  | { name: 'folder'; folder: Folder; threadId?: string }
  | { name: 'label'; id: string; threadId?: string }
  | { name: 'search'; q: string; threadId?: string }
  | { name: 'settings'; section: string }
  | { name: 'help' };

const isFolder = (s: string): s is Folder => (FOLDERS as readonly string[]).includes(s);
const dec = (s: string | undefined) => (s ? decodeURIComponent(s) : undefined);
const clean = <T extends object>(r: T): T => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined)) as T;

export function parseRoute(pathname: string, search = ''): Route {
  const [a, b, c] = pathname.split('/').filter(Boolean);
  if (a === 'mail' && b && isFolder(b)) return clean({ name: 'folder', folder: b, threadId: dec(c) });
  if (a === 'label' && b) return clean({ name: 'label', id: decodeURIComponent(b), threadId: dec(c) });
  if (a === 'search') {
    const p = new URLSearchParams(search);
    return clean({ name: 'search', q: p.get('q') ?? '', threadId: p.get('thread') ?? undefined });
  }
  if (a === 'settings') return { name: 'settings', section: dec(b) ?? 'profile' };
  if (a === 'help') return { name: 'help' };
  return { name: 'folder', folder: 'inbox' };
}

export function formatRoute(r: Route): string {
  const enc = encodeURIComponent;
  const thread = (id?: string) => (id ? '/' + enc(id) : '');
  switch (r.name) {
    case 'folder':
      return `/mail/${r.folder}${thread(r.threadId)}`;
    case 'label':
      return `/label/${enc(r.id)}${thread(r.threadId)}`;
    case 'search': {
      const p = new URLSearchParams({ q: r.q });
      if (r.threadId) p.set('thread', r.threadId);
      return `/search?${p}`;
    }
    case 'settings':
      return `/settings/${enc(r.section)}`;
    case 'help':
      return '/help';
  }
}

export function withThread(r: Route, threadId: string | undefined): Route {
  if (r.name !== 'folder' && r.name !== 'label' && r.name !== 'search') return r;
  return clean({ ...r, threadId });
}

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const href = () => location.pathname + location.search;

function subscribe(l: () => void) {
  listeners.add(l);
  if (listeners.size === 1) window.addEventListener('popstate', emit);
  return () => {
    listeners.delete(l);
    if (listeners.size === 0) window.removeEventListener('popstate', emit);
  };
}

export function navigate(r: Route, opts: { replace?: boolean; state?: unknown } = {}) {
  const url = formatRoute(r);
  if (url === href()) return;
  history[opts.replace ? 'replaceState' : 'pushState'](opts.state ?? null, '', url);
  emit();
}

export function useRoute(): Route {
  const h = useSyncExternalStore(subscribe, href);
  return useMemo(() => {
    const u = new URL(h, location.origin);
    return parseRoute(u.pathname, u.search);
  }, [h]);
}
```

- [ ] **Step 4: `web/src/app/format.ts`**

```ts
// Dates et tailles de l'interface (spec §7 : Intl, locale fr).
const time = new Intl.DateTimeFormat('fr', { hour: '2-digit', minute: '2-digit' });
const dayMonth = new Intl.DateTimeFormat('fr', { day: 'numeric', month: 'short' });
const short = new Intl.DateTimeFormat('fr', { dateStyle: 'short' });
const full = new Intl.DateTimeFormat('fr', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const decimal = new Intl.NumberFormat('fr', { maximumFractionDigits: 1 });

export function listDate(iso: string, now = new Date()) {
  const d = new Date(iso);
  if (d.toDateString() === now.toDateString()) return time.format(d);
  if (d.getFullYear() === now.getFullYear()) return dayMonth.format(d);
  return short.format(d);
}

export const fullDate = (iso: string) => full.format(new Date(iso));
export const dayLabel = (d: Date) => dayMonth.format(d);
export const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${decimal.format(bytes / 1024)} Ko`;
  return `${decimal.format(bytes / (1024 * 1024))} Mo`;
}
```

- [ ] **Step 5: `web/src/app/theme.ts` et thème au démarrage**

```ts
// Thème clair/sombre (spec §7.4 : apparence propre à chaque appareil, localStorage).
export type Theme = 'light' | 'dark';
const KEY = 'stalmail.theme';

export function getTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch {
    // stockage indisponible : préférence du système
  }
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(theme: Theme, persist = false) {
  document.documentElement.setAttribute('data-theme', theme);
  if (!persist) return;
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // stockage indisponible : thème appliqué pour cette session seulement
  }
}
```

Dans `web/src/main.tsx`, ajouter l'import `import { applyTheme, getTheme } from './app/theme';` et, juste avant `createRoot(...)`, la ligne `applyTheme(getTheme());`.

- [ ] **Step 6: Vérifier**

Run: `cd web && npx vitest run src/app && npm run build && npm test`
Expected: tests de `src/app` PASS (19 tests) ; build OK ; suite complète verte.

- [ ] **Step 7: Commit**

```bash
git add web/package.json web/package-lock.json web/src/app/route.ts web/src/app/route.test.ts web/src/app/format.ts web/src/app/format.test.ts web/src/app/theme.ts web/src/main.tsx
git commit -m "feat(web): routes, dates et thème ; dépendances DOMPurify et jsdom"
```

---

### Task 2: `jmap/mail.ts` — filtres, lots d'appels, correctifs ; téléchargement de blobs

**Files:**
- Create: `web/src/jmap/mail.ts`, `web/src/jmap/mail.test.ts`
- Modify: `web/src/jmap/client.ts`, `web/src/jmap/client.test.ts`

**Interfaces:**
- Consumes : `type Folder` (tâche 1) ; `result`, `JmapError`, `type Invocation` (`client.ts`, plan 3).
- Produces (utilisés par les tâches 3 à 8) :
  - Types : `Mailbox`, `Address`, `Flags`, `EmailState {id, mailboxIds, keywords}`, `ListItem`, `BodyPart`, `FullEmail`, `View`, `Chip`, `DateId`, `DateFilter`, `ListParams`, `Roles`, `Action`, `Patch`.
  - Constantes : `MAILBOX_PROPS`, `LIST_PROPS`, `BODY_PROPS`, `PAGE` (= 50), `MAX_BODY_BYTES` (= 262144).
  - `listKey(ListParams)`, `rolesOf(Mailbox[])`, `dateBounds(DateFilter, now?)`, `listConditions(ListParams, Roles, now?) → Cond[] | null`, `listCalls(Cond[], sort, position, limit?) → Invocation[]`, `parseList(Invocation[], position) → {pinned, others, total, fetched, emailState}`, `threadCalls(threadId) → Invocation[]`, `patchFor(Action, EmailState, Roles, lead) → Patch | null`, `applyPatch(EmailState, Patch)`, `inView(EmailState, View, Roles) → boolean`, `setResult(Invocation[], id)`.
  - `client.download(blobId, name, type) → Promise<Blob>`.

- [ ] **Step 1: Tests (rouges)**

`web/src/jmap/mail.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import type { Invocation } from './client';
import { applyPatch, dateBounds, inView, listCalls, listConditions, parseList, patchFor, rolesOf, type Action, type EmailState, type ListParams, type Mailbox } from './mail';

const mb = (id: string, role: string | null): Mailbox => ({ id, name: id, role, parentId: null, sortOrder: 0, totalEmails: 0, unreadEmails: 0, totalThreads: 0, unreadThreads: 0 });
const ROLES = rolesOf([mb('in', 'inbox'), mb('ar', 'archive'), mb('jk', 'junk'), mb('tr', 'trash'), mb('se', 'sent'), mb('lb', null)]);
const params = (p: Partial<ListParams> = {}): ListParams => ({ view: { kind: 'folder', folder: 'inbox' }, chip: 'all', date: { id: 'all' }, sort: 'desc', ...p });
const em = (mailboxIds: Record<string, boolean>, keywords: Record<string, boolean> = {}): EmailState => ({ id: 'e', mailboxIds, keywords });

describe('rolesOf', () => {
  it('rôle → id', () => expect(ROLES).toMatchObject({ inbox: 'in', archive: 'ar', junk: 'jk', trash: 'tr', sent: 'se' }));
});

describe('dateBounds (jour local, UTC sans fraction)', () => {
  const now = new Date(2026, 9, 2, 15, 30);
  const day = (d: number) => new Date(2026, 9, d).toISOString().replace(/\.\d{3}Z$/, 'Z');
  it.each([
    [{ id: 'today' as const }, { after: day(2) }],
    [{ id: 'yesterday' as const }, { after: day(1), before: day(2) }],
    [{ id: '7d' as const }, { after: new Date(2026, 8, 26).toISOString().replace(/\.\d{3}Z$/, 'Z') }],
    [{ id: 'custom' as const, from: '2026-10-01', to: '2026-10-01' }, { after: day(1), before: day(2) }],
    [{ id: 'all' as const }, {}],
  ])('%o', (f, expected) => expect(dateBounds(f, now)).toEqual(expected));
});

describe('listConditions', () => {
  it('dossier : inMailbox du rôle', () => expect(listConditions(params(), ROLES)).toEqual([{ inMailbox: 'in' }]));
  it('dossier absent (Archive pas encore créée) : null', () =>
    expect(listConditions(params({ view: { kind: 'folder', folder: 'archive' } }), rolesOf([mb('in', 'inbox')]))).toBeNull());
  it('favoris, étiquette, recherche : hors corbeille et indésirables', () => {
    const out = { inMailboxOtherThan: ['tr', 'jk'] };
    expect(listConditions(params({ view: { kind: 'folder', folder: 'starred' } }), ROLES)).toEqual([{ hasKeyword: '$flagged' }, out]);
    expect(listConditions(params({ view: { kind: 'label', id: 'lb' } }), ROLES)).toEqual([{ inMailbox: 'lb' }, out]);
    expect(listConditions(params({ view: { kind: 'search', q: 'devis' } }), ROLES)).toEqual([{ text: 'devis' }, out]);
  });
  it('filtres rapides et période', () => {
    expect(listConditions(params({ chip: 'unread' }), ROLES)).toEqual([{ inMailbox: 'in' }, { notKeyword: '$seen' }]);
    expect(listConditions(params({ chip: 'flagged', date: { id: 'custom', to: '2026-10-01' } }), ROLES, new Date(2026, 9, 2))).toEqual([
      { inMailbox: 'in' },
      { hasKeyword: '$flagged' },
      { before: new Date(2026, 9, 2).toISOString().replace(/\.\d{3}Z$/, 'Z') },
    ]);
  });
});

describe('listCalls / parseList', () => {
  it('première page : épinglés puis autres (notKeyword), chacun avec Email/get et Thread/get', () => {
    const calls = listCalls([{ inMailbox: 'in' }], 'desc', 0);
    expect(calls.map((c) => c[2])).toEqual(['p', 'pg', 'pt', 'o', 'og', 'ot']);
    expect(calls[0][1]).toMatchObject({ collapseThreads: true, filter: { operator: 'AND', conditions: [{ inMailbox: 'in' }, { hasKeyword: '$pinned' }] } });
    expect(calls[3][1]).toMatchObject({ position: 0, limit: 50, calculateTotal: true, sort: [{ property: 'receivedAt', isAscending: false }], filter: { conditions: [{ inMailbox: 'in' }, { notKeyword: '$pinned' }] } });
    expect(calls[5][1]).toEqual({ '#ids': { resultOf: 'og', name: 'Email/get', path: '/list/*/threadId' } });
  });
  it('pages suivantes : seulement les autres', () => expect(listCalls([], 'asc', 50).map((c) => c[2])).toEqual(['o', 'og', 'ot']));
  it('dédoublonne par fil et ordonne selon la requête', () => {
    const e = (id: string, threadId: string) => ({ id, threadId, mailboxIds: {}, keywords: {}, subject: id, from: null, to: null, receivedAt: '', preview: '', hasAttachment: false });
    const r: Invocation[] = [
      ['Email/query', { ids: ['p1'] }, 'p'],
      ['Email/get', { list: [e('p1', 'T1')], state: 'S' }, 'pg'],
      ['Thread/get', { list: [{ id: 'T1', emailIds: ['o1', 'p1'] }] }, 'pt'],
      ['Email/query', { ids: ['o2', 'o1'], total: 7 }, 'o'],
      ['Email/get', { list: [e('o1', 'T1'), e('o2', 'T2')], state: 'S' }, 'og'],
      ['Thread/get', { list: [{ id: 'T1', emailIds: ['o1', 'p1'] }, { id: 'T2', emailIds: ['o2'] }] }, 'ot'],
    ];
    const p = parseList(r, 0);
    expect(p.pinned.map((i) => [i.id, i.emailIds])).toEqual([['p1', ['o1', 'p1']]]);
    expect(p.others.map((i) => i.id)).toEqual(['o2']);
    expect(p).toMatchObject({ total: 7, fetched: 2, emailState: 'S' });
  });
});

describe('patchFor (écart n° 6)', () => {
  const run = (a: Action, e: EmailState, lead = true) => patchFor(a, e, ROLES, lead);
  it('archiver : retire la réception seulement ; la copie envoyée ne bouge pas', () => {
    expect(run({ type: 'archive' }, em({ in: true, lb: true }))).toEqual({ 'mailboxIds/in': null, 'mailboxIds/ar': true });
    expect(run({ type: 'archive' }, em({ se: true }))).toBeNull();
  });
  it('supprimer / spam : remplacent toutes les boîtes', () => {
    expect(run({ type: 'trash' }, em({ in: true, lb: true }))).toEqual({ mailboxIds: { tr: true } });
    expect(run({ type: 'trash' }, em({ tr: true }))).toBeNull();
    expect(run({ type: 'spam' }, em({ in: true }))).toEqual({ mailboxIds: { jk: true }, 'keywords/$junk': true, 'keywords/$notjunk': null });
  });
  it('restaurer : vers la réception, $notjunk depuis les indésirables', () => {
    expect(run({ type: 'inbox' }, em({ jk: true }))).toEqual({ 'mailboxIds/jk': null, 'mailboxIds/in': true, 'keywords/$notjunk': true, 'keywords/$junk': null });
    expect(run({ type: 'inbox' }, em({ ar: true, lb: true }))).toEqual({ 'mailboxIds/ar': null, 'mailboxIds/in': true });
    expect(run({ type: 'inbox' }, em({ in: true }))).toBeNull();
  });
  it('lu : tous les emails ; non lu : le représentatif seulement', () => {
    expect(run({ type: 'seen', on: true }, em({ in: true }), false)).toEqual({ 'keywords/$seen': true });
    expect(run({ type: 'seen', on: true }, em({ in: true }, { $seen: true }))).toBeNull();
    expect(run({ type: 'seen', on: false }, em({ in: true }, { $seen: true }), false)).toBeNull();
    expect(run({ type: 'seen', on: false }, em({ in: true }, { $seen: true }))).toEqual({ 'keywords/$seen': null });
  });
  it('favori / épingle : posés sur le représentatif, retirés de tous', () => {
    expect(run({ type: 'flag', on: true }, em({ in: true }), false)).toBeNull();
    expect(run({ type: 'flag', on: true }, em({ in: true }))).toEqual({ 'keywords/$flagged': true });
    expect(run({ type: 'pin', on: false }, em({ in: true }, { $pinned: true }), false)).toEqual({ 'keywords/$pinned': null });
  });
  it('étiquettes : ajout hors corbeille/indésirables ; retrait de la seule boîte → Archive', () => {
    expect(run({ type: 'label', id: 'lb', on: true }, em({ in: true }))).toEqual({ 'mailboxIds/lb': true });
    expect(run({ type: 'label', id: 'lb', on: true }, em({ tr: true }))).toBeNull();
    expect(run({ type: 'label', id: 'lb', on: false }, em({ in: true, lb: true }))).toEqual({ 'mailboxIds/lb': null });
    expect(run({ type: 'label', id: 'lb', on: false }, em({ lb: true }))).toEqual({ mailboxIds: { ar: true } });
  });
});

describe('applyPatch / inView', () => {
  it('applique chemins et remplacements', () => {
    const e = applyPatch(em({ in: true }, { $seen: true }), { 'mailboxIds/in': null, 'mailboxIds/ar': true, 'keywords/$flagged': true });
    expect(e).toEqual({ id: 'e', mailboxIds: { ar: true }, keywords: { $seen: true, $flagged: true } });
    expect(applyPatch(e, { mailboxIds: { tr: true } }).mailboxIds).toEqual({ tr: true });
  });
  it('appartenance à la vue', () => {
    expect(inView(em({ ar: true }), { kind: 'folder', folder: 'inbox' }, ROLES)).toBe(false);
    expect(inView(em({ in: true }, { $flagged: true }), { kind: 'folder', folder: 'starred' }, ROLES)).toBe(true);
    expect(inView(em({ tr: true }, { $flagged: true }), { kind: 'folder', folder: 'starred' }, ROLES)).toBe(false);
    expect(inView(em({ lb: true, ar: true }), { kind: 'label', id: 'lb' }, ROLES)).toBe(true);
    expect(inView(em({ jk: true }), { kind: 'search', q: 'x' }, ROLES)).toBe(false);
  });
});
```

Ajouter à `web/src/jmap/client.test.ts` (dans le fichier existant, à la fin) :

```ts
describe('download', () => {
  it('remplit le gabarit downloadUrl (encodé) sur l’origine du webmail, avec le Bearer', async () => {
    const s = server((url) => (url.endsWith('/.well-known/jmap') ? json(SESSION) : new Response('blob!')));
    const c = createClient({ origin: ORIGIN, auth: authStub(['T', 'T']), fetch: s.fetch });
    const blob = await c.download('B 1', 'a b.pdf', 'application/pdf');
    expect(await blob.text()).toBe('blob!');
    const call = s.seen.at(-1)!;
    expect(call.url).toBe(`${ORIGIN}/jmap/download/acc1/B%201/a%20b.pdf?accept=application%2Fpdf`);
    expect(call.auth).toBe('Bearer T');
  });
});
```

Run: `cd web && npx vitest run src/jmap/mail.test.ts src/jmap/client.test.ts`
Expected: FAIL (`Cannot find module './mail'` ; `c.download is not a function`).

- [ ] **Step 2: `web/src/jmap/mail.ts`**

```ts
// Courrier JMAP (spec §6) : filtres de liste, lots d'appels, correctifs des actions. Fonctions pures, testées sans serveur.
import type { Folder } from '../app/route';
import { JmapError, result, type Invocation } from './client';

export interface Mailbox {
  id: string;
  name: string;
  role: string | null;
  parentId: string | null;
  sortOrder: number;
  totalEmails: number;
  unreadEmails: number;
  totalThreads: number;
  unreadThreads: number;
}
export const MAILBOX_PROPS = ['id', 'name', 'role', 'parentId', 'sortOrder', 'totalEmails', 'unreadEmails', 'totalThreads', 'unreadThreads'];

export interface Address { name?: string | null; email: string }
export type Flags = Record<string, boolean>;
export interface EmailState { id: string; mailboxIds: Flags; keywords: Flags }
export interface ListItem extends EmailState {
  threadId: string;
  emailIds: string[]; // emails du fil, du plus ancien au plus récent (Thread/get)
  subject: string | null;
  from: Address[] | null;
  to: Address[] | null;
  receivedAt: string;
  preview: string;
  hasAttachment: boolean;
}
export const LIST_PROPS = ['id', 'threadId', 'mailboxIds', 'keywords', 'from', 'to', 'subject', 'receivedAt', 'preview', 'hasAttachment'];

export interface BodyPart {
  partId: string | null;
  blobId: string | null;
  size: number;
  name: string | null;
  type: string;
  charset: string | null;
  disposition: string | null;
  cid: string | null;
}
export interface FullEmail extends EmailState {
  threadId: string;
  blobId: string;
  size: number;
  subject: string | null;
  from: Address[] | null;
  to: Address[] | null;
  cc: Address[] | null;
  replyTo: Address[] | null;
  sentAt: string | null;
  receivedAt: string;
  preview: string;
  hasAttachment: boolean;
  messageId: string[] | null;
  htmlBody: BodyPart[];
  textBody: BodyPart[];
  attachments: BodyPart[];
  bodyValues: Record<string, { value: string; isTruncated: boolean }>;
}
export const BODY_PROPS = [...LIST_PROPS, 'cc', 'replyTo', 'sentAt', 'blobId', 'size', 'messageId', 'htmlBody', 'textBody', 'attachments', 'bodyValues'];
export const PAGE = 50;
export const MAX_BODY_BYTES = 262_144;

export type View = { kind: 'folder'; folder: Folder } | { kind: 'label'; id: string } | { kind: 'search'; q: string };
export type Chip = 'all' | 'unread' | 'flagged';
export type DateId = 'all' | 'today' | 'yesterday' | '7d' | '30d' | 'custom';
export interface DateFilter { id: DateId; from?: string; to?: string } // from / to : 'YYYY-MM-DD' (jour local), pour 'custom'
export interface ListParams { view: View; chip: Chip; date: DateFilter; sort: 'desc' | 'asc' }
export const listKey = (p: ListParams) => JSON.stringify(p);

export type Roles = Partial<Record<'inbox' | 'sent' | 'drafts' | 'archive' | 'junk' | 'trash', string>>;
export function rolesOf(mailboxes: Mailbox[]): Roles {
  const r: Record<string, string> = {};
  for (const m of mailboxes) if (m.role && !(m.role in r)) r[m.role] = m.id;
  return r;
}

const utc = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z'); // UTCDate : pas de fraction nulle (RFC 8620 §1.4)
const startOfDay = (d: Date, shift = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + shift);
const parseDay = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export function dateBounds(f: DateFilter, now = new Date()): { after?: string; before?: string } {
  switch (f.id) {
    case 'today':
      return { after: utc(startOfDay(now)) };
    case 'yesterday':
      return { after: utc(startOfDay(now, -1)), before: utc(startOfDay(now)) };
    case '7d':
      return { after: utc(startOfDay(now, -6)) };
    case '30d':
      return { after: utc(startOfDay(now, -29)) };
    case 'custom': {
      const b: { after?: string; before?: string } = {};
      if (f.from) b.after = utc(parseDay(f.from));
      if (f.to) b.before = utc(startOfDay(parseDay(f.to), 1));
      return b;
    }
    default:
      return {};
  }
}

type Cond = Record<string, unknown>;

// null : la boîte du dossier n'existe pas (ex. Archive pas encore créée) → liste vide, sans requête.
export function listConditions(p: ListParams, roles: Roles, now = new Date()): Cond[] | null {
  const c: Cond[] = [];
  const v = p.view;
  if (v.kind === 'folder' && v.folder !== 'starred') {
    const id = roles[v.folder];
    if (!id) return null;
    c.push({ inMailbox: id });
  } else {
    if (v.kind === 'folder') c.push({ hasKeyword: '$flagged' });
    else if (v.kind === 'label') c.push({ inMailbox: v.id });
    else c.push({ text: v.q });
    const out = [roles.trash, roles.junk].filter((x): x is string => !!x);
    if (out.length) c.push({ inMailboxOtherThan: out });
  }
  if (p.chip === 'unread') c.push({ notKeyword: '$seen' });
  if (p.chip === 'flagged') c.push({ hasKeyword: '$flagged' });
  const { after, before } = dateBounds(p.date, now);
  if (after) c.push({ after });
  if (before) c.push({ before });
  return c;
}

const and = (c: Cond[], extra: Cond) => ({ operator: 'AND', conditions: [...c, extra] });

// Un aller-retour : épinglés (première page seulement) puis les autres ; chacun → Email/get → Thread/get (spec §6).
export function listCalls(c: Cond[], sort: 'desc' | 'asc', position: number, limit = PAGE): Invocation[] {
  const base = { sort: [{ property: 'receivedAt', isAscending: sort === 'asc' }], collapseThreads: true };
  const chain = (q: string, filter: Cond, extra: Cond): Invocation[] => [
    ['Email/query', { ...base, filter, ...extra }, q],
    ['Email/get', { '#ids': { resultOf: q, name: 'Email/query', path: '/ids' }, properties: LIST_PROPS }, q + 'g'],
    ['Thread/get', { '#ids': { resultOf: q + 'g', name: 'Email/get', path: '/list/*/threadId' } }, q + 't'],
  ];
  const others = chain('o', and(c, { notKeyword: '$pinned' }), { position, limit, calculateTotal: true });
  return position === 0 ? [...chain('p', and(c, { hasKeyword: '$pinned' }), { limit: PAGE }), ...others] : others;
}

export interface Page { pinned: ListItem[]; others: ListItem[]; total: number; fetched: number; emailState: string }

export function parseList(r: Invocation[], position: number): Page {
  const items = (q: string): ListItem[] => {
    const ids = result<{ ids: string[] }>(r, q).ids;
    const threads = new Map(result<{ list: { id: string; emailIds: string[] }[] }>(r, q + 't').list.map((t) => [t.id, t.emailIds]));
    const byId = new Map(result<{ list: Omit<ListItem, 'emailIds'>[] }>(r, q + 'g').list.map((e) => [e.id, e]));
    return ids.flatMap((id) => {
      const e = byId.get(id);
      return e ? [{ ...e, emailIds: threads.get(e.threadId) ?? [e.id] }] : [];
    });
  };
  const pinned = position === 0 ? items('p') : [];
  const seen = new Set(pinned.map((i) => i.threadId));
  const o = result<{ ids: string[]; total?: number }>(r, 'o');
  return {
    pinned,
    others: items('o').filter((i) => !seen.has(i.threadId)), // écart n° 2
    total: o.total ?? 0,
    fetched: o.ids.length,
    emailState: result<{ state: string }>(r, 'og').state,
  };
}

export function threadCalls(threadId: string): Invocation[] {
  return [
    ['Thread/get', { ids: [threadId] }, 't'],
    [
      'Email/get',
      {
        '#ids': { resultOf: 't', name: 'Thread/get', path: '/list/*/emailIds' },
        properties: BODY_PROPS,
        fetchHTMLBodyValues: true,
        fetchTextBodyValues: true,
        maxBodyValueBytes: MAX_BODY_BYTES,
      },
      'e',
    ],
  ];
}

export type Action =
  | { type: 'archive' | 'trash' | 'spam' | 'inbox' | 'destroy' }
  | { type: 'seen' | 'flag' | 'pin'; on: boolean }
  | { type: 'label'; id: string; on: boolean };
export type Patch = Record<string, unknown>;
const KEYWORD = { flag: '$flagged', pin: '$pinned' } as const;

// Correctif d'un email pour une action (écarts n° 5 et 6). lead : email représentatif du fil.
export function patchFor(a: Action, e: EmailState, roles: Roles, lead: boolean): Patch | null {
  const has = (id?: string) => !!id && !!e.mailboxIds[id];
  const boxes = Object.keys(e.mailboxIds).filter((k) => e.mailboxIds[k]);
  switch (a.type) {
    case 'archive':
      return has(roles.inbox) ? { [`mailboxIds/${roles.inbox}`]: null, [`mailboxIds/${roles.archive}`]: true } : null;
    case 'trash':
      return boxes.length === 1 && has(roles.trash) ? null : { mailboxIds: { [roles.trash!]: true } };
    case 'spam':
      return { mailboxIds: { [roles.junk!]: true }, 'keywords/$junk': true, 'keywords/$notjunk': null };
    case 'inbox': {
      const from = [roles.archive, roles.junk, roles.trash].filter((id): id is string => has(id));
      if (!from.length) return null;
      const p: Patch = Object.fromEntries(from.map((id) => [`mailboxIds/${id}`, null]));
      p[`mailboxIds/${roles.inbox}`] = true;
      if (has(roles.junk)) Object.assign(p, { 'keywords/$notjunk': true, 'keywords/$junk': null });
      return p;
    }
    case 'seen':
      if (a.on) return e.keywords.$seen ? null : { 'keywords/$seen': true };
      return lead && e.keywords.$seen ? { 'keywords/$seen': null } : null;
    case 'flag':
    case 'pin': {
      const k = KEYWORD[a.type];
      if (a.on) return lead && !e.keywords[k] ? { [`keywords/${k}`]: true } : null;
      return e.keywords[k] ? { [`keywords/${k}`]: null } : null;
    }
    case 'label':
      if (a.on) return has(roles.trash) || has(roles.junk) || has(a.id) ? null : { [`mailboxIds/${a.id}`]: true };
      if (!has(a.id)) return null;
      return boxes.length === 1 ? { mailboxIds: { [roles.archive!]: true } } : { [`mailboxIds/${a.id}`]: null };
    case 'destroy':
      return null;
  }
}

export function applyPatch<T extends EmailState>(e: T, p: Patch): T {
  const next = { ...e, mailboxIds: { ...e.mailboxIds }, keywords: { ...e.keywords } };
  for (const [k, v] of Object.entries(p)) {
    if (k === 'mailboxIds' || k === 'keywords') {
      next[k] = { ...(v as Flags) };
      continue;
    }
    const i = k.indexOf('/');
    const field = k.slice(0, i) as 'mailboxIds' | 'keywords';
    const key = k.slice(i + 1);
    if (v) next[field][key] = true;
    else delete next[field][key];
  }
  return next;
}

// La ligne reste-t-elle dans la vue après l'action ? (retrait optimiste)
export function inView(e: EmailState, v: View, roles: Roles): boolean {
  const out = [roles.trash, roles.junk].some((id) => !!id && !!e.mailboxIds[id]);
  if (v.kind === 'folder') {
    if (v.folder === 'starred') return !!e.keywords.$flagged && !out;
    const id = roles[v.folder];
    return !!id && !!e.mailboxIds[id];
  }
  if (v.kind === 'label') return !!e.mailboxIds[v.id] && !out;
  return !out;
}

interface SetError { type: string; description?: string }
interface SetResponse {
  created?: Record<string, { id: string }> | null;
  notCreated?: Record<string, SetError> | null;
  notUpdated?: Record<string, SetError> | null;
  notDestroyed?: Record<string, SetError> | null;
}

export function setResult(r: Invocation[], id: string): SetResponse {
  const s = result<SetResponse>(r, id);
  const err = Object.values({ ...s.notCreated, ...s.notUpdated, ...s.notDestroyed })[0];
  if (err) throw new JmapError(err.type, err.description ?? err.type);
  return s;
}
```

- [ ] **Step 3: `client.download`**

Dans `web/src/jmap/client.ts`, ajouter dans `createClient`, après `request` :

```ts
  // Pièces jointes, images cid:, source du message (spec §7.2) : gabarit downloadUrl, avec le Bearer.
  async function download(blobId: string, name: string, type: string): Promise<Blob> {
    const s = session ?? (await loadSession());
    const fill: Record<string, string> = { accountId: s.accountId, blobId, name, type };
    const url = s.downloadUrl.replace(/\{(accountId|blobId|name|type)\}/g, (_, k: string) => encodeURIComponent(fill[k]));
    const res = await authed(url);
    if (!res.ok) throw new JmapError('download', `HTTP ${res.status}`);
    return res.blob();
  }
```

et l'exposer : `return { loadSession, request, authed, download, session: () => session, reset() { … } };` (garder `reset` tel quel).

- [ ] **Step 4: Vérifier**

Run: `cd web && npx vitest run src/jmap && npm run build`
Expected: PASS (dont 21 tests dans `mail.test.ts` et le test `download`) ; build OK.

- [ ] **Step 5: Commit**

```bash
git add web/src/jmap/mail.ts web/src/jmap/mail.test.ts web/src/jmap/client.ts web/src/jmap/client.test.ts
git commit -m "feat(web): requêtes de liste, épinglés dédoublonnés, correctifs des actions ; téléchargement de blobs"
```

---
### Task 3: `jmap/store.ts` — liste, fil, actions optimistes, synchronisation

**Files:**
- Modify (réécriture complète): `web/src/jmap/store.ts`, `web/src/jmap/store.test.ts`

**Interfaces:**
- Consumes : tout `jmap/mail.ts` (tâche 2) ; `result`, `JmapError`, `type Client`, `type Invocation`.
- Produces (utilisés par les tâches 5 à 8) :
  - Types `ListState {key, params, items, next, total, status, loadingMore}`, `ThreadState {id, emails, status}`, `StoreState {status, error?, mailboxes, list, thread}`, `Undo = () => Promise<void>`, `Store`.
  - `createStore(client)` → `{ getState, subscribe, load, showList(params), retryList(), loadMore(), openThread(threadId), closeThread(), act(action, threadIds) → Promise<Undo | null>, createLabel(name) → Promise<string>, sync(), reset() }` ; `useStore(store)`.
  - Comportements : `showList` affiche une liste en cache immédiatement puis la rafraîchit ; `act` applique l'action localement **avant** toute requête, crée Archive si besoin, relit `mailboxIds`/`keywords` des emails visés, envoie `Email/set`, renvoie `Undo` (remplacement complet par l'état relu) ou `null` si rien n'a changé ; en cas d'échec, l'état d'avant revient et l'erreur remonte ; `sync` attend la fin des actions en cours ; un changement d'Email recharge la liste courante et le fil ouvert et vide le reste du cache.

- [ ] **Step 1: Tests (rouges)**

Remplacer `web/src/jmap/store.test.ts` par :

```ts
import { describe, expect, it } from 'vitest';
import type { Invocation } from './client';
import { applyPatch, type EmailState, type ListParams, type Mailbox, type Patch } from './mail';
import { createStore } from './store';

type Args = Record<string, any>;
type Res = Record<string, unknown> | ['error', Record<string, unknown>];
type Item = EmailState & { threadId: string; subject: string; from: null; to: null; receivedAt: string; preview: string; hasAttachment: boolean };

const mb = (id: string, role: string | null, name = id): Mailbox => ({ id, name, role, parentId: null, sortOrder: 0, totalEmails: 0, unreadEmails: 0, totalThreads: 0, unreadThreads: 0 });
const MAILBOXES = [mb('in', 'inbox'), mb('tr', 'trash'), mb('jk', 'junk'), mb('lb', null, 'Projets')];
const item = (n: number, more: Partial<Item> = {}): Item => ({
  id: `e${n}`, threadId: `t${n}`, mailboxIds: { in: true }, keywords: {}, subject: `S${n}`, from: null, to: null,
  receivedAt: '2026-10-01T00:00:00Z', preview: '', hasAttachment: false, ...more,
});
const folder = (f: 'inbox' | 'archive' | 'trash'): ListParams => ({ view: { kind: 'folder', folder: f }, chip: 'all', date: { id: 'all' }, sort: 'desc' });
const LABEL: ListParams = { ...folder('inbox'), view: { kind: 'label', id: 'lb' } };
const noChange = (newState: string) => ({ newState, created: [], updated: [], destroyed: [], hasMoreChanges: false });

// Faux serveur JMAP : la requête « o » filtre sur inMailbox, un fil par threadId ; chaque Email/set change l'état Email.
function fakeServer(emails: Item[]) {
  const db = new Map(emails.map((e) => [e.id, e]));
  const log: { method: string; args: Args; id: string }[] = [];
  let boxes = MAILBOXES;
  let page: string[] = [];
  let thread = '';
  let version = 1;
  let fail = false;
  let gate: Promise<void> | null = null;
  const inBox = (box: string) => [...db.values()].filter((e) => e.mailboxIds[box]).map((e) => e.id);
  const threadOf = (tid: string) => [...db.values()].filter((e) => e.threadId === tid).map((e) => e.id);
  const h: Record<string, (a: Args, id: string) => Res> = {
    'Mailbox/get': () => ({ list: boxes, state: 'M1' }),
    'Mailbox/set': (a) => {
      const [k, v] = Object.entries(a.create as Record<string, { name: string; role?: string }>)[0];
      const id = v.role ?? 'new';
      boxes = [...boxes, mb(id, v.role ?? null, v.name)];
      return { created: { [k]: { id } } };
    },
    'Email/query': (a, id) => {
      if (id === 'p') return { ids: [] };
      const box = (a.filter.conditions as Args[]).find((c) => c.inMailbox)?.inMailbox ?? 'in';
      const all = inBox(box);
      const pos = a.position ?? 0;
      page = all.slice(pos, pos + a.limit);
      return { ids: page, total: all.length, position: pos };
    },
    'Email/get': (a, id) => {
      if (id === 'pg') return { list: [], state: `E${version}` };
      const ids: string[] = id === 'og' ? page : id === 'e' ? threadOf(thread) : a.ids;
      return { list: ids.flatMap((x) => db.get(x) ?? []), state: `E${version}` };
    },
    'Thread/get': (a, id) => {
      if (id === 'pt') return { list: [] };
      const tids: string[] = id === 'ot' ? [...new Set(page.map((x) => db.get(x)!.threadId))] : a.ids;
      if (id === 't') thread = tids[0];
      return { list: tids.filter((tid) => threadOf(tid).length).map((tid) => ({ id: tid, emailIds: threadOf(tid) })) };
    },
    'Email/set': (a) => {
      const update = (a.update ?? {}) as Record<string, Patch>;
      if (fail) return { notUpdated: Object.fromEntries(Object.keys(update).map((k) => [k, { type: 'serverFail' }])) };
      for (const [eid, p] of Object.entries(update)) db.set(eid, applyPatch(db.get(eid)!, p));
      for (const eid of (a.destroy ?? []) as string[]) db.delete(eid);
      version++;
      return { updated: Object.fromEntries(Object.keys(update).map((k) => [k, null])), destroyed: a.destroy ?? [] };
    },
    'Mailbox/changes': () => noChange('M1'),
    'Email/changes': (a) => (a.sinceState === `E${version}` ? noChange(a.sinceState) : { ...noChange(`E${version}`), updated: ['x'] }),
  };
  return {
    db,
    h,
    calls: (m: string) => log.filter((l) => l.method === m),
    bump: () => void version++,
    setFail: (on: boolean) => void (fail = on),
    hold() {
      let open!: () => void;
      gate = new Promise<void>((r) => (open = r));
      return () => {
        gate = null;
        open();
      };
    },
    request: async (calls: Invocation[]) => {
      if (gate) await gate;
      return calls.map(([m, args, id]): Invocation => {
        log.push({ method: m, args, id });
        const r = h[m](args as Args, id);
        return Array.isArray(r) ? [r[0], r[1], id] : [m, r, id];
      });
    },
  };
}

async function ready(srv: ReturnType<typeof fakeServer>, params = folder('inbox')) {
  const s = createStore(srv);
  await s.load();
  await s.showList(params);
  return s;
}
const threads = (s: ReturnType<typeof createStore>) => s.getState().list!.items.map((i) => i.threadId);

describe('store', () => {
  it('liste : fils de la vue avec les emails de chaque fil', async () => {
    const s = await ready(fakeServer([item(1), item(2)]));
    expect(s.getState().list).toMatchObject({ status: 'ready', next: 2, total: 2 });
    expect(s.getState().list!.items.map((i) => [i.threadId, i.emailIds])).toEqual([['t1', ['e1']], ['t2', ['e2']]]);
  });

  it('dossier sans boîte (Archive absente) : liste vide, aucune requête', async () => {
    const srv = fakeServer([item(1)]);
    const s = createStore(srv);
    await s.load();
    await s.showList(folder('archive'));
    expect(s.getState().list).toMatchObject({ status: 'ready', items: [] });
    expect(srv.calls('Email/query')).toHaveLength(0);
  });

  it('loadMore : page suivante à la position atteinte', async () => {
    const srv = fakeServer(Array.from({ length: 60 }, (_, i) => item(i)));
    const s = await ready(srv);
    await s.loadMore();
    expect(srv.calls('Email/query').at(-1)!.args).toMatchObject({ position: 50, limit: 50 });
    expect(s.getState().list).toMatchObject({ next: 60, total: 60 });
    expect(s.getState().list!.items).toHaveLength(60);
  });

  it('archiver : retrait immédiat, Archive créée, correctif envoyé ; Annuler renvoie l’état d’avant', async () => {
    const srv = fakeServer([item(1), item(2, { mailboxIds: { in: true, lb: true } })]);
    const s = await ready(srv);
    const release = srv.hold();
    const done = s.act({ type: 'archive' }, ['t2']);
    expect(threads(s)).toEqual(['t1']); // avant toute réponse du serveur
    release();
    const undo = await done;
    expect(srv.calls('Mailbox/set')[0].args).toEqual({ create: { ar: { name: 'Archive', role: 'archive' } } });
    expect(srv.calls('Email/set')[0].args).toEqual({ update: { e2: { 'mailboxIds/in': null, 'mailboxIds/archive': true } } });
    expect(srv.db.get('e2')!.mailboxIds).toEqual({ lb: true, archive: true });
    await undo!();
    expect(srv.calls('Email/set')[1].args).toEqual({ update: { e2: { mailboxIds: { in: true, lb: true }, keywords: {} } } });
    expect(srv.db.get('e2')!.mailboxIds).toEqual({ in: true, lb: true });
    expect(threads(s)).toEqual(['t1', 't2']);
  });

  it('échec du serveur : la ligne revient et l’erreur remonte', async () => {
    const srv = fakeServer([item(1)]);
    const s = await ready(srv);
    srv.setFail(true);
    await expect(s.act({ type: 'trash' }, ['t1'])).rejects.toMatchObject({ type: 'serverFail' });
    expect(threads(s)).toEqual(['t1']);
  });

  it('une synchronisation pendant une action attend sa fin', async () => {
    const srv = fakeServer([item(1)]);
    const s = await ready(srv);
    const release = srv.hold();
    const done = s.act({ type: 'flag', on: true }, ['t1']);
    void s.sync();
    expect(srv.calls('Email/changes')).toHaveLength(0);
    release();
    await done;
    await s.sync();
    expect(srv.calls('Email/changes').length).toBeGreaterThan(0);
    expect(s.getState().list!.items[0].keywords).toEqual({ $flagged: true });
  });

  it('changement d’Email : liste et fil ouvert rechargés, autres listes en cache oubliées', async () => {
    const srv = fakeServer([item(1, { keywords: { $seen: true } })]);
    const s = createStore(srv);
    await s.load();
    await s.showList(LABEL);
    await s.showList(folder('inbox'));
    await s.openThread('t1');
    srv.db.set('e2', item(2));
    srv.bump();
    await s.sync();
    expect(threads(s)).toEqual(['t1', 't2']);
    expect(srv.calls('Thread/get').filter((c) => c.id === 't')).toHaveLength(2); // ouverture + rechargement
    const shown = s.showList(LABEL);
    expect(s.getState().list!.status).toBe('loading'); // plus en cache
    await shown;
  });

  it('openThread : emails du fil dans l’ordre, les non lus sont marqués lus', async () => {
    const srv = fakeServer([item(1), item(2, { threadId: 't1', keywords: { $seen: true } })]);
    const s = createStore(srv);
    await s.load();
    await s.openThread('t1');
    expect(s.getState().thread!.emails.map((e) => e.id)).toEqual(['e1', 'e2']);
    expect(srv.calls('Email/set')[0].args).toEqual({ update: { e1: { 'keywords/$seen': true } } });
    expect(s.getState().thread!.emails[0].keywords).toEqual({ $seen: true });
  });

  it('supprimer définitivement : Email/set destroy, sans annulation', async () => {
    const srv = fakeServer([item(1, { mailboxIds: { tr: true } })]);
    const s = await ready(srv, folder('trash'));
    expect(await s.act({ type: 'destroy' }, ['t1'])).toBeNull();
    expect(srv.calls('Email/set')[0].args).toEqual({ destroy: ['e1'] });
    expect(s.getState().list!.items).toEqual([]);
  });

  it('cannotCalculateChanges : boîtes et liste rechargées', async () => {
    const srv = fakeServer([item(1)]);
    const s = await ready(srv);
    srv.h['Email/changes'] = () => ['error', { type: 'cannotCalculateChanges' }];
    const queries = srv.calls('Email/query').length;
    await s.sync();
    expect(srv.calls('Mailbox/get')).toHaveLength(2);
    expect(srv.calls('Email/query').length).toBeGreaterThan(queries);
  });

  it('reset : une réponse arrivée après la déconnexion est ignorée', async () => {
    const srv = fakeServer([item(1)]);
    const s = createStore(srv);
    await s.load();
    const release = srv.hold();
    const shown = s.showList(folder('inbox'));
    s.reset();
    release();
    await shown;
    expect(s.getState()).toMatchObject({ status: 'idle', list: null, mailboxes: [] });
  });
});
```

Run: `cd web && npx vitest run src/jmap/store.test.ts`
Expected: FAIL (`s.showList is not a function`).

- [ ] **Step 2: `web/src/jmap/store.ts`**

Remplacer le fichier par :

```ts
// Cache JMAP du courrier (spec §6) : boîtes, liste courante (cache par paramètres), fil ouvert.
// Synchronisation par /changes ; actions optimistes ; « Annuler » renvoie au serveur l'état relu avant l'action.
import { useSyncExternalStore } from 'react';
import { JmapError, result, type Client, type Invocation } from './client';
import {
  applyPatch,
  inView,
  listCalls,
  listConditions,
  listKey,
  MAILBOX_PROPS,
  PAGE,
  parseList,
  patchFor,
  rolesOf,
  setResult,
  threadCalls,
  type Action,
  type EmailState,
  type FullEmail,
  type ListItem,
  type ListParams,
  type Mailbox,
  type Patch,
} from './mail';

export interface ListState {
  key: string;
  params: ListParams;
  items: ListItem[];
  next: number; // position de la prochaine page des « autres »
  total: number; // nombre total des « autres » (calculateTotal)
  status: 'loading' | 'ready' | 'error';
  loadingMore: boolean;
}
export interface ThreadState { id: string; emails: FullEmail[]; status: 'loading' | 'ready' | 'error' }
export interface StoreState { status: 'idle' | 'loading' | 'ready' | 'error'; error?: string; mailboxes: Mailbox[]; list: ListState | null; thread: ThreadState | null }
export type Undo = () => Promise<void>;
interface Changes { newState: string; created: string[]; updated: string[]; destroyed: string[]; hasMoreChanges: boolean }

export type Store = ReturnType<typeof createStore>;

export function createStore(client: Pick<Client, 'request'>) {
  let state: StoreState = { status: 'idle', mailboxes: [], list: null, thread: null };
  const listeners = new Set<() => void>();
  const cache = new Map<string, ListState>();
  const states: { Mailbox?: string; Email?: string } = {};
  let gen = 0; // incrémenté par reset() : les réponses d'une session précédente sont ignorées
  let pending = 0; // actions en cours : la synchronisation attend leur fin
  let syncing: Promise<void> | null = null;
  let again = false;

  const set = (patch: Partial<StoreState>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  };
  const setList = (l: ListState) => {
    cache.set(l.key, l);
    if (state.list?.key === l.key) set({ list: l });
  };
  const roles = () => rolesOf(state.mailboxes);
  const empty = (params: ListParams, status: ListState['status']): ListState => ({ key: listKey(params), params, items: [], next: 0, total: 0, status, loadingMore: false });

  async function loadMailboxes() {
    const r = await client.request([['Mailbox/get', { ids: null, properties: MAILBOX_PROPS }, 'm']]);
    return result<{ list: Mailbox[]; state: string }>(r, 'm');
  }

  async function load() {
    const g = gen;
    set({ status: 'loading', error: undefined });
    try {
      const mb = await loadMailboxes();
      if (g !== gen) return;
      states.Mailbox = mb.state;
      set({ status: 'ready', mailboxes: mb.list });
    } catch (e) {
      if (g === gen) set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
    }
  }

  async function fetchPage(params: ListParams, position: number, limit: number) {
    const c = listConditions(params, roles());
    if (!c) return { items: [] as ListItem[], total: 0, fetched: 0, emailState: undefined };
    const p = parseList(await client.request(listCalls(c, params.sort, position, limit)), position);
    return { items: [...p.pinned, ...p.others], total: p.total, fetched: p.fetched, emailState: p.emailState };
  }

  // Recharge le début de la liste (au moins autant de fils que déjà chargés). false : échec, l'ancienne liste reste.
  async function refreshList(params: ListParams): Promise<boolean> {
    const g = gen;
    const key = listKey(params);
    try {
      const p = await fetchPage(params, 0, Math.max(PAGE, cache.get(key)?.next ?? 0));
      if (g !== gen) return false;
      states.Email ??= p.emailState;
      setList({ key, params, items: p.items, next: p.fetched, total: p.total, status: 'ready', loadingMore: false });
      return true;
    } catch {
      if (g !== gen) return false;
      const cur = cache.get(key);
      if (!cur || cur.status !== 'ready') setList(empty(params, 'error'));
      return false;
    }
  }

  async function showList(params: ListParams) {
    const key = listKey(params);
    if (state.list?.key === key) return;
    set({ list: cache.get(key) ?? empty(params, 'loading') });
    await refreshList(params);
  }

  async function retryList() {
    const l = state.list;
    if (!l) return;
    setList({ ...l, status: 'loading' });
    await refreshList(l.params);
  }

  async function loadMore() {
    const l = state.list;
    if (!l || l.status !== 'ready' || l.loadingMore || l.next >= l.total) return;
    const g = gen;
    setList({ ...l, loadingMore: true });
    try {
      const p = await fetchPage(l.params, l.next, PAGE);
      if (g !== gen) return;
      const cur = cache.get(l.key) ?? l;
      const known = new Set(cur.items.map((i) => i.threadId)); // écart n° 2 : aussi d'une page à l'autre
      setList({ ...cur, items: [...cur.items, ...p.items.filter((i) => !known.has(i.threadId))], next: cur.next + p.fetched, total: p.total, loadingMore: false });
    } catch {
      if (g === gen) setList({ ...(cache.get(l.key) ?? l), loadingMore: false });
    }
  }

  async function reloadThread(id: string) {
    const g = gen;
    try {
      const r = await client.request(threadCalls(id));
      if (g !== gen || state.thread?.id !== id) return;
      const ids = result<{ list: { emailIds: string[] }[] }>(r, 't').list[0]?.emailIds ?? [];
      const byId = new Map(result<{ list: FullEmail[] }>(r, 'e').list.map((e) => [e.id, e]));
      const emails = ids.flatMap((x) => byId.get(x) ?? []);
      set({ thread: { id, emails, status: emails.length ? 'ready' : 'error' } });
    } catch {
      if (g === gen && state.thread?.id === id && state.thread.status === 'loading') set({ thread: { id, emails: [], status: 'error' } });
    }
  }

  async function openThread(id: string) {
    if (state.thread?.id === id && state.thread.status !== 'error') return;
    set({ thread: { id, emails: [], status: 'loading' } });
    await reloadThread(id);
    const t = state.thread;
    if (t?.id === id && t.emails.some((e) => !e.keywords.$seen)) await act({ type: 'seen', on: true }, [id]).catch(() => undefined);
  }

  function closeThread() {
    if (state.thread) set({ thread: null });
  }

  // Fils visés → emails, et email représentatif de chaque fil : la ligne de la liste, sinon le dernier email (écart n° 5).
  function targets(threadIds: string[]) {
    const emails = new Map<string, string[]>();
    const t = state.thread;
    if (t && threadIds.includes(t.id) && t.emails.length) emails.set(t.id, t.emails.map((e) => e.id));
    const rows = new Map((state.list?.items ?? []).map((i) => [i.threadId, i]));
    const leads = new Set<string>();
    for (const id of threadIds) {
      const row = rows.get(id);
      if (row && !emails.has(id)) emails.set(id, row.emailIds);
      const ids = emails.get(id);
      if (ids?.length) leads.add(row?.id ?? ids[ids.length - 1]);
    }
    return { emailIds: [...emails.values()].flat(), leads };
  }

  function optimistic(a: Action, threadIds: string[], leads: Set<string>) {
    const rl = roles();
    const patch = <T extends EmailState>(e: T): T => {
      const p = a.type === 'destroy' ? null : patchFor(a, e, rl, leads.has(e.id));
      return p ? applyPatch(e, p) : e;
    };
    const l = state.list;
    if (l)
      setList({
        ...l,
        items: l.items.flatMap((i) => {
          if (!threadIds.includes(i.threadId)) return [i];
          if (a.type === 'destroy') return [];
          const next = patch(i);
          return inView(next, l.params.view, rl) ? [next] : [];
        }),
      });
    const t = state.thread;
    if (t && threadIds.includes(t.id)) set({ thread: { ...t, emails: t.emails.map(patch) } });
  }

  async function ensureArchive() {
    if (roles().archive) return;
    const r = await client.request([
      ['Mailbox/set', { create: { ar: { name: 'Archive', role: 'archive' } } }, 's'],
      ['Mailbox/get', { ids: null, properties: MAILBOX_PROPS }, 'm'],
    ]);
    setResult(r, 's');
    const mb = result<{ list: Mailbox[]; state: string }>(r, 'm');
    states.Mailbox = mb.state;
    set({ mailboxes: mb.list });
  }

  async function act(a: Action, threadIds: string[]): Promise<Undo | null> {
    const { emailIds, leads } = targets(threadIds);
    if (!emailIds.length) return null;
    const g = gen;
    const before = { list: state.list, thread: state.thread };
    pending++;
    optimistic(a, threadIds, leads);
    try {
      if (a.type === 'destroy') {
        setResult(await client.request([['Email/set', { destroy: emailIds }, 'd']]), 'd');
        return null;
      }
      if (a.type === 'archive' || (a.type === 'label' && !a.on)) await ensureArchive();
      const rl = roles();
      const r = await client.request([['Email/get', { ids: emailIds, properties: ['mailboxIds', 'keywords'] }, 'g']]);
      const update: Record<string, Patch> = {};
      const snapshot: Record<string, Patch> = {};
      for (const e of result<{ list: EmailState[] }>(r, 'g').list) {
        const p = patchFor(a, e, rl, leads.has(e.id));
        if (!p) continue;
        update[e.id] = p;
        snapshot[e.id] = { mailboxIds: e.mailboxIds, keywords: e.keywords };
      }
      if (!Object.keys(update).length) return null;
      setResult(await client.request([['Email/set', { update }, 's']]), 's');
      return async () => {
        setResult(await client.request([['Email/set', { update: snapshot }, 'u']]), 'u');
        await sync();
      };
    } catch (e) {
      if (g === gen) {
        if (before.list && state.list?.key === before.list.key) setList(before.list);
        if (before.thread && state.thread?.id === before.thread.id) set({ thread: before.thread });
      }
      throw e;
    } finally {
      pending = Math.max(0, pending - 1);
      if (g === gen) void sync();
    }
  }

  async function createLabel(name: string): Promise<string> {
    const r = await client.request([
      ['Mailbox/set', { create: { l: { name } } }, 's'],
      ['Mailbox/get', { ids: null, properties: MAILBOX_PROPS }, 'm'],
    ]);
    const id = setResult(r, 's').created?.l?.id;
    if (!id) throw new JmapError('notCreated', name);
    const mb = result<{ list: Mailbox[]; state: string }>(r, 'm');
    states.Mailbox = mb.state;
    set({ mailboxes: mb.list });
    return id;
  }

  async function syncOnce() {
    if (!states.Mailbox) return load();
    if (pending > 0) return; // reprise à la fin de l'action (finally → sync)
    const g = gen;
    try {
      const calls: Invocation[] = [['Mailbox/changes', { sinceState: states.Mailbox, maxChanges: 500 }, 'mc']];
      if (states.Email) calls.push(['Email/changes', { sinceState: states.Email, maxChanges: 500 }, 'ec']);
      const r = await client.request(calls);
      const mc = result<Changes>(r, 'mc');
      const ec = states.Email ? result<Changes>(r, 'ec') : null;
      const changed = (c: Changes | null) => !!c && c.created.length + c.updated.length + c.destroyed.length > 0;
      let mailboxState = mc.newState;
      if (changed(mc)) {
        const mb = await loadMailboxes();
        if (g !== gen) return;
        mailboxState = mb.state;
        set({ mailboxes: mb.list });
      }
      let ok = true;
      if (changed(ec)) {
        const l = state.list;
        for (const k of [...cache.keys()]) if (k !== l?.key) cache.delete(k);
        if (l) ok = await refreshList(l.params);
        if (state.thread) await reloadThread(state.thread.id);
      }
      if (g !== gen) return;
      // États avancés seulement une fois les rechargements réussis : sinon le prochain sync rejoue la différence.
      states.Mailbox = mailboxState;
      if (ec && ok) states.Email = ec.newState;
      if (mc.hasMoreChanges || ec?.hasMoreChanges) again = true;
    } catch (e) {
      if (g !== gen) return;
      if (e instanceof JmapError && e.type === 'cannotCalculateChanges') {
        delete states.Email;
        cache.clear();
        await load();
        const l = state.list;
        if (l) await refreshList(l.params);
        if (state.thread) await reloadThread(state.thread.id);
      }
      // Erreur transitoire (réseau, 5xx) : état conservé, le prochain évènement push réessaie.
    }
  }

  function sync(): Promise<void> {
    if (syncing) {
      again = true;
      return syncing;
    }
    syncing = (async () => {
      do {
        again = false;
        await syncOnce();
      } while (again);
    })().finally(() => {
      syncing = null;
    });
    return syncing;
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    load,
    showList,
    retryList,
    loadMore,
    openThread,
    closeThread,
    act,
    createLabel,
    sync,
    reset() {
      gen++;
      pending = 0;
      cache.clear();
      delete states.Mailbox;
      delete states.Email;
      set({ status: 'idle', mailboxes: [], list: null, thread: null, error: undefined });
    },
  };
}

export const useStore = (store: Store) => useSyncExternalStore(store.subscribe, store.getState);
```

- [ ] **Step 3: Garder la vue provisoire compilable**

`web/src/ui/Inbox.tsx` (remplacé à la tâche 5) lit `s.inbox`, qui n'existe plus. Adaptation minimale :
- ajouter l'import `import type { ListParams } from '../jmap/mail';` et la constante `const INBOX: ListParams = { view: { kind: 'folder', folder: 'inbox' }, chip: 'all', date: { id: 'all' }, sort: 'desc' };` ;
- dans `loadRef.current`, remplacer `store.load().then(() => {` par `store.load().then(async () => { await store.showList(INBOX);` (le reste du bloc inchangé) ;
- remplacer les deux usages de `s.inbox` par `(s.list?.items ?? [])` ;
- le compteur lit `unreadEmails` de la boîte `inbox` : remplacer `?.unreadEmails` par `?.unreadThreads`.

- [ ] **Step 4: Vérifier**

Run: `cd web && npx vitest run src/jmap/store.test.ts`
Expected: PASS (11 tests).

Run: `cd web && npm run build && npm test`
Expected: build OK ; suite complète verte.

- [ ] **Step 5: Commit**

```bash
git add web/src/jmap/store.ts web/src/jmap/store.test.ts web/src/ui/Inbox.tsx
git commit -m "feat(web): store du courrier — liste en cache, fil ouvert, actions optimistes avec annulation"
```

---

### Task 4: Affichage sûr des mails — `sanitize.ts` et `MessageBody.tsx`

**Files:**
- Create: `web/src/ui/sanitize.ts`, `web/src/ui/sanitize.test.ts`, `web/src/ui/MessageBody.tsx`
- Modify: `web/src/mail.css` (ajouts en fin de fichier)

**Interfaces:**
- Consumes : `type FullEmail`, `type BodyPart` (tâche 2) ; `client.download` (tâche 2) ; `formatSize` (tâche 1) ; `t` (`strings.ts`) — les chaînes `t.reader.*` utilisées ici sont ajoutées à la tâche 5 : **ajouter dès maintenant** à `web/src/strings.ts`, dans l'objet `t`, la section ci-dessous (la tâche 5 la conserve telle quelle).
- Produces :
  - `sanitizeEmailHtml(html, {allowRemote, cid}) → {html, blocked}` ; `linkify(text) → ({text} | {href})[]`.
  - `<MessageBody email download allowRemote onAllowRemote />` (corps HTML dans une iframe ajustée à son contenu, ou texte avec liens ; bouton « Afficher les images » si des ressources distantes ont été bloquées ; « Afficher tout le message » si tronqué ; pièces jointes téléchargeables).
  - `saveBlob(blob, name)` (exporté par `MessageBody.tsx`, réutilisé par le lecteur).

Section à ajouter à `t` dans `web/src/strings.ts` :

```ts
  reader: {
    empty: 'Aucune conversation sélectionnée',
    emptyHint: 'Choisissez un message dans la liste pour le lire ici.',
    back: 'Retour',
    more: 'Plus d’actions',
    count: (n: number) => `${n} message${n > 1 ? 's' : ''}`,
    addLabel: 'Ajouter une étiquette',
    label: 'Étiqueter',
    removeLabel: (name: string) => `Retirer « ${name} »`,
    to: 'à',
    from: 'De',
    toFull: 'À',
    cc: 'Cc',
    showImages: 'Afficher les images',
    showAll: 'Afficher tout le message',
    download: (name: string) => `Télécharger ${name}`,
    downloadEml: 'Télécharger le message (.eml)',
    original: 'Afficher l’original',
    originalTitle: 'Message original',
    copy: 'Copier',
    close: 'Fermer',
    loading: 'Chargement du message',
    notFound: 'Cette conversation n’existe plus.',
    frame: 'Contenu du message',
    attachments: 'Pièces jointes',
    msgId: 'ID du message',
    date: 'Date',
    subject: 'Objet',
    downloadFailed: 'Téléchargement impossible.',
  },
```

- [ ] **Step 1: Tests (rouges)**

`web/src/ui/sanitize.test.ts` :

```ts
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
```

Run: `cd web && npx vitest run src/ui/sanitize.test.ts`
Expected: FAIL (`Cannot find module './sanitize'`).

- [ ] **Step 2: `web/src/ui/sanitize.ts`**

```ts
// Assainissement du HTML des mails (spec §7.2) : DOMPurify, ressources distantes bloquées, liens externes.
import DOMPurify from 'dompurify';

export interface SanitizeOptions { allowRemote: boolean; cid: (contentId: string) => string | undefined }
export interface Sanitized { html: string; blocked: number }

const REMOTE = /^(https?:)?\/\//i;
const CSS_URL = /url\(\s*(['"]?)(.*?)\1\s*\)/gi;
const FORBID = ['form', 'input', 'button', 'select', 'textarea', 'base', 'meta', 'link', 'iframe', 'frame', 'frameset', 'object', 'embed', 'svg', 'math'];

export function sanitizeEmailHtml(html: string, opts: SanitizeOptions): Sanitized {
  let blocked = 0;
  const purify = DOMPurify(window); // instance dédiée : les hooks ne fuient pas d'un mail à l'autre
  const css = (s: string) =>
    s
      .replace(/@import[^;]*;?/gi, () => {
        blocked++;
        return '';
      })
      .replace(CSS_URL, (m, _q: string, url: string) => {
        if (/^data:image\//i.test(url)) return m;
        if (/^cid:/i.test(url)) {
          const u = opts.cid(url.slice(4));
          return u ? `url("${u}")` : 'none';
        }
        if (REMOTE.test(url) && opts.allowRemote) return m;
        blocked++;
        return 'none';
      });
  purify.addHook('uponSanitizeElement', (node, data) => {
    if (data.tagName === 'style' && node.textContent) node.textContent = css(node.textContent);
  });
  purify.addHook('afterSanitizeAttributes', (node) => {
    const el = node as Element;
    const style = el.getAttribute('style');
    if (style) el.setAttribute('style', css(style));
    if (el.tagName === 'A') {
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    }
    el.removeAttribute('srcset');
    for (const attr of ['src', 'background', 'poster']) {
      const v = el.getAttribute(attr);
      if (v === null) continue;
      if (/^cid:/i.test(v)) {
        const u = opts.cid(v.slice(4).replace(/^<|>$/g, ''));
        if (u) el.setAttribute(attr, u);
        else el.removeAttribute(attr);
      } else if (REMOTE.test(v)) {
        if (!opts.allowRemote) {
          el.removeAttribute(attr);
          blocked++;
        }
      } else if (!/^data:image\//i.test(v)) {
        el.removeAttribute(attr); // chemins relatifs et autres schémas : rien à charger
      }
    }
  });
  const clean = purify.sanitize(html, { FORBID_TAGS: FORBID, FORBID_ATTR: ['srcset', 'action', 'formaction'], ADD_TAGS: ['style'], FORCE_BODY: true });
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
```

Run: `cd web && npx vitest run src/ui/sanitize.test.ts`
Expected: PASS (13 tests). Si DOMPurify de la version figée nomme autrement un hook ou une option, corriger d'après son README (3.4.16) sans affaiblir un test.

- [ ] **Step 3: `web/src/ui/MessageBody.tsx`**

```tsx
// Corps d'un message (spec §7.2) : HTML assaini dans une iframe sans scripts, ou texte avec liens ; pièces jointes.
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatSize } from '../app/format';
import type { FullEmail } from '../jmap/mail';
import { t } from '../strings';
import { Icon } from './icons';
import { linkify, sanitizeEmailHtml } from './sanitize';

export type Download = (blobId: string, name: string, type: string) => Promise<Blob>;

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function bodyOf(e: FullEmail) {
  const html = e.htmlBody.some((p) => p.type === 'text/html');
  const parts = html ? e.htmlBody : e.textBody;
  const value = (id: string | null) => (id ? (e.bodyValues[id]?.value ?? '') : '');
  return {
    html,
    parts,
    text: parts.map((p) => value(p.partId)).join(html ? '' : '\n'),
    truncated: parts.some((p) => !!p.partId && !!e.bodyValues[p.partId]?.isTruncated),
  };
}

// Iframe : sandbox sans allow-scripts ; allow-same-origin pour mesurer la hauteur du contenu (écart n° 4).
function EmailFrame({ html }: { html: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const doc = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:#fff;color:#1f2937;font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}</style></head><body>${html}</body></html>`;
  useEffect(() => {
    const f = ref.current;
    if (!f) return;
    let ro: ResizeObserver | undefined;
    const fit = () => {
      const d = f.contentDocument;
      if (d?.documentElement) f.style.height = `${d.documentElement.scrollHeight}px`;
    };
    const onLoad = () => {
      fit();
      const body = f.contentDocument?.body;
      if (body) {
        ro = new ResizeObserver(fit);
        ro.observe(body);
      }
    };
    f.addEventListener('load', onLoad);
    return () => {
      f.removeEventListener('load', onLoad);
      ro?.disconnect();
    };
  }, [doc]);
  return <iframe ref={ref} className="msg-frame" title={t.reader.frame} sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" srcDoc={doc} />;
}

export function MessageBody({ email, download, allowRemote, onAllowRemote }: { email: FullEmail; download: Download; allowRemote: boolean; onAllowRemote: () => void }) {
  const body = useMemo(() => bodyOf(email), [email]);
  const [full, setFull] = useState<string | null>(null);
  const [cids, setCids] = useState<Record<string, string>>({});
  const inline = useMemo(() => email.attachments.filter((a) => a.cid && a.blobId), [email]);
  const files = useMemo(() => email.attachments.filter((a) => a.blobId && a.disposition !== 'inline'), [email]);

  // Images cid: (spec §7.2) : blobs téléchargés avec le Bearer, révoqués au démontage.
  useEffect(() => {
    if (!body.html || !inline.length) return;
    let alive = true;
    const urls: string[] = [];
    void Promise.all(
      inline.map(async (a) => {
        const u = URL.createObjectURL(await download(a.blobId!, a.name ?? 'image', a.type));
        urls.push(u);
        return [a.cid!.replace(/^<|>$/g, ''), u] as const;
      }),
    )
      .then((pairs) => alive && setCids(Object.fromEntries(pairs)))
      .catch(() => undefined);
    return () => {
      alive = false;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [email.id, body.html, inline, download]);

  const source = full ?? body.text;
  const clean = useMemo(() => (body.html ? sanitizeEmailHtml(source, { allowRemote, cid: (id) => cids[id] }) : null), [body.html, source, allowRemote, cids]);

  const showAll = async () => {
    const texts = await Promise.all(body.parts.map(async (p) => (p.blobId ? (await download(p.blobId, 'message', p.type)).text() : '')));
    setFull(texts.join(body.html ? '' : '\n'));
  };

  return (
    <>
      {clean ? (
        <EmailFrame html={clean.html} />
      ) : (
        <div className="msg-text">{linkify(source).map((c, i) => ('href' in c ? <a key={i} href={c.href} target="_blank" rel="noopener noreferrer">{c.href}</a> : c.text))}</div>
      )}
      {(clean?.blocked ?? 0) > 0 && !allowRemote && (
        <button type="button" className="chip msg-more" onClick={onAllowRemote}>
          <Icon name="image" size={14} /> {t.reader.showImages}
        </button>
      )}
      {body.truncated && full === null && (
        <button type="button" className="chip msg-more" onClick={() => void showAll()}>
          {t.reader.showAll}
        </button>
      )}
      {files.length > 0 && (
        <div className="attach-row" aria-label={t.reader.attachments}>
          {files.map((a) => {
            const name = a.name ?? 'piece-jointe';
            const ext = (name.split('.').pop() ?? '').slice(0, 4).toUpperCase();
            return (
              <div className="attach" key={a.blobId}>
                <div className="fi">{ext || 'FIC'}</div>
                <div className="attach-tx">
                  <div className="fn">{name}</div>
                  <div className="fs">{formatSize(a.size)}</div>
                </div>
                <button type="button" className="icon-btn sm attach-dl" aria-label={t.reader.download(name)} onClick={() => void download(a.blobId!, name, a.type).then((b) => saveBlob(b, name))}>
                  <Icon name="download" size={16} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
```

- [ ] **Step 4: Styles**

Ajouter en fin de `web/src/mail.css` :

```css
/* ===== Plan 4a : corps des messages ===== */
.msg-frame { display: block; width: 100%; min-height: 60px; border: 0; border-radius: 8px; background: #fff; }
.msg-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.msg-more { margin: 10px 0 0; }
.attach .fi { background: var(--accent); }
.attach .attach-tx { min-width: 0; }
.attach .attach-dl { margin-left: auto; flex: none; }
```

- [ ] **Step 5: Vérifier**

Run: `cd web && npm run build && npm test`
Expected: build OK ; suite verte (dont 13 tests `sanitize`).

- [ ] **Step 6: Commit**

```bash
git add web/src/ui/sanitize.ts web/src/ui/sanitize.test.ts web/src/ui/MessageBody.tsx web/src/mail.css web/src/strings.ts
git commit -m "feat(web): affichage sûr des mails — DOMPurify, iframe sans scripts, images distantes bloquées, pièces jointes"
```

---

### Task 5: Interface — barre latérale, liste, toasts, modales ; la vue provisoire disparaît

**Files:**
- Modify: `web/src/strings.ts`, `web/src/app/App.tsx`, `web/src/mail.css`, `web/e2e/helpers.ts`, `web/e2e/login.spec.ts`, `web/e2e/push.spec.ts`
- Create: `web/src/ui/bits.tsx`, `web/src/app/labels.ts`, `web/src/app/labels.test.ts`, `web/src/app/actions.ts`, `web/src/app/actions.test.ts`, `web/src/app/useFocusTrap.ts`, `web/src/app/useMedia.ts`, `web/src/app/useToast.ts`, `web/src/app/useMailView.ts`, `web/src/ui/Popover.tsx`, `web/src/ui/Modal.tsx`, `web/src/ui/Sidebar.tsx`, `web/src/ui/DateFilter.tsx`, `web/src/ui/MailList.tsx`, `web/src/ui/Reader.tsx`, `web/src/app/MailApp.tsx`, `web/e2e/list.spec.ts`
- Delete: `web/src/ui/Inbox.tsx`

**Interfaces:**
- Consumes : routes, dates, thème (tâche 1) ; `jmap/mail.ts` (tâche 2) ; `Store`, `ListState`, `ThreadState`, `useStore` (tâche 3) ; `Download` (tâche 4) ; `startPush` (plan 3).
- Produces (utilisés par les tâches 6 à 8) :
  - `ui/bits.tsx` : `PALETTE`, `colorFor(s)`, `initialsOf(name)`, `nameOf(address?)`, `<Avatar name color size?>`, `type Label {id, name, color}`, `<Tag label onRemove?>`.
  - `app/labels.ts` : `labelsOf(mailboxes, colors)`, `loadLabelColors()`, `saveLabelColor(colors, id, color)`.
  - `app/actions.ts` : `type ViewAction {a, label, icon}`, `type ViewActions {primary, del, spam}`, `viewActions(route)`, `toastFor(action, n, labels)`, `isMove(action)`.
  - `app/useFocusTrap(ref, onClose)`, `useMedia(query)`, `useToast() → {toast, show(msg, action?), dismiss}`, `useMailView(viewKey) → {chip, setChip, date, setDate, sort, setSort, checked, toggleCheck(id, order, range), toggleAll(order), clearChecks}`.
  - `ui/Popover.tsx` : `type Point`, `below(el, width, align?)`, `<Popover at title? width? onClose>`, `<Sheet title sub? head? onClose>`.
  - `ui/Modal.tsx` : `<ConfirmModal icon title text cancel confirm onCancel onConfirm>`.
  - `ui/Reader.tsx` : `type ReaderProps {thread, labels, touch, acts, download, onAct, onBack}` (état vide ici, lecteur complet à la tâche 6).
  - Sélecteurs Playwright : titre `heading` du dossier (« Boîte de réception »…), `listbox` « Messages » et ses `option`, bouton « Menu du compte » → bouton « Se déconnecter de cet appareil » → `alertdialog` bouton « Se déconnecter », champ « Rechercher dans les messages », toasts dans `role="status"` avec le bouton « Annuler ».

- [ ] **Step 1: Scénarios Playwright (rouges)**

Dans `web/e2e/helpers.ts`, remplacer `expectInbox` et `sendMail`, et ajouter les fonctions suivantes (garder `env`, `totp`, `signIn` tels quels ; ajouter l'import de `Page` s'il manque) :

```ts
export async function expectInbox(page: Page) {
  await expect(page.getByRole('heading', { name: 'Boîte de réception' })).toBeVisible();
}

export const messages = (page: Page) => page.getByRole('listbox', { name: 'Messages' });
export const row = (page: Page, subject: string) => messages(page).getByRole('option').filter({ hasText: subject });

export async function logout(page: Page) {
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: 'Se déconnecter de cet appareil' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Se déconnecter' }).click();
}

export interface MailOptions { html?: string; messageId?: string; inReplyTo?: string }

// Soumission authentifiée (465, comme un vrai client) : un envoi anonyme depuis un domaine fictif est classé en « Indésirables » par le filtre anti-spam.
// Message-ID et Date toujours présents, comme un vrai client : Stalwart écarte une réponse sans Message-ID rattachée à un fil.
// Le mot de passe passe par l'environnement du processus, jamais par argv.
export function sendMail(to: string, subject: string, opts: MailOptions = {}) {
  execFileSync('python3', ['-c', [
    'import email.utils, json, os, smtplib, ssl, sys',
    'from email.message import EmailMessage',
    'o = json.loads(sys.argv[3])',
    'm = EmailMessage(); m["From"] = os.environ["E2E_ALICE_EMAIL"]; m["To"] = sys.argv[1]; m["Subject"] = sys.argv[2]',
    'm["Date"] = email.utils.formatdate(localtime=True)',
    'm["Message-ID"] = "<" + o["messageId"] + ">" if o.get("messageId") else email.utils.make_msgid(domain="e2e.test")',
    'if o.get("inReplyTo"): m["In-Reply-To"] = "<" + o["inReplyTo"] + ">"; m["References"] = "<" + o["inReplyTo"] + ">"',
    'm.set_content("e2e")',
    'if o.get("html"): m.add_alternative(o["html"], subtype="html")',
    'c = ssl.create_default_context(); c.check_hostname = False; c.verify_mode = ssl.CERT_NONE',
    's = smtplib.SMTP_SSL("127.0.0.1", 465, timeout=10, context=c)',
    's.user = os.environ["E2E_ALICE_EMAIL"]; s.password = os.environ["E2E_ALICE_PASSWORD"]; s.auth("PLAIN", s.auth_plain)',
    's.send_message(m); s.quit()',
  ].join('\n'), to, subject, JSON.stringify(opts)], { stdio: 'pipe' });
}

// Vérifications côté serveur : JMAP en Basic (compte alice) sur l'API locale publiée par install.sh.
type Call = [string, Record<string, unknown>, string];
export async function jmap(calls: Call[]): Promise<[string, Record<string, any>, string][]> {
  const api = process.env.E2E_API_URL ?? 'http://127.0.0.1:18080';
  const auth = 'Basic ' + Buffer.from(`${env('E2E_ALICE_EMAIL')}:${env('E2E_ALICE_PASSWORD')}`).toString('base64');
  const session = await (await fetch(`${api}/jmap/session`, { headers: { Authorization: auth } })).json();
  const accountId = session.primaryAccounts['urn:ietf:params:jmap:mail'];
  const r = await fetch(`${api}/jmap/`, {
    method: 'POST',
    headers: { Authorization: auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail'], methodCalls: calls.map(([m, a, id]) => [m, { accountId, ...a }, id]) }),
  });
  return (await r.json()).methodResponses;
}

export interface ServerEmail { id: string; threadId: string; subject: string; mailboxIds: Record<string, boolean>; keywords: Record<string, boolean> }
export async function emailsBySubject(subject: string): Promise<ServerEmail[]> {
  const r = await jmap([
    ['Email/query', { filter: { subject } }, 'q'],
    ['Email/get', { '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: ['id', 'threadId', 'subject', 'mailboxIds', 'keywords'] }, 'g'],
  ]);
  return r[1][1].list;
}

export async function roleId(role: string): Promise<string | undefined> {
  const r = await jmap([['Mailbox/query', { filter: { role } }, 'q']]);
  return r[0][1].ids[0];
}
```

Dans `web/e2e/login.spec.ts` : importer `logout` depuis `./helpers` et remplacer les deux `…getByRole('button', { name: 'Se déconnecter de cet appareil' }).click()` par `await logout(page)` (premier test) et `await logout(a)` (test des deux onglets).

Dans `web/e2e/push.spec.ts` : importer `messages` depuis `./helpers` et remplacer les deux `page.getByRole('list', { name: 'Messages' })` par `messages(page)`.

Créer `web/e2e/list.spec.ts` :

```ts
import { expect, test } from '@playwright/test';
import { emailsBySubject, env, expectInbox, roleId, row, sendMail, signIn } from './helpers';

test.beforeEach(async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
});

test('archiver puis annuler : vérifié côté serveur (spec §8.2 scénario 4)', async ({ page }) => {
  const subject = `archive ${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), subject);
  const r = row(page, subject);
  await expect(r).toBeVisible({ timeout: 15_000 });
  await r.hover();
  await r.getByRole('button', { name: 'Archiver' }).click();
  await expect(r).toHaveCount(0);
  await expect.poll(async () => {
    const [e] = await emailsBySubject(subject);
    const archive = await roleId('archive');
    return !!archive && !!e?.mailboxIds[archive];
  }).toBe(true);
  await page.getByRole('status').getByRole('button', { name: 'Annuler' }).click();
  await expect(r).toBeVisible();
  const inbox = (await roleId('inbox'))!;
  await expect.poll(async () => (await emailsBySubject(subject))[0]?.mailboxIds[inbox] ?? false).toBe(true);
});

test('recherche plein texte', async ({ page }) => {
  const word = `zebre${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), `recherche ${word}`);
  await expect(row(page, word)).toBeVisible({ timeout: 15_000 });
  const search = page.getByLabel('Rechercher dans les messages');
  // l'indexation plein texte est asynchrone : on relance la recherche jusqu'au résultat
  await expect(async () => {
    await search.fill('');
    await search.fill(word);
    await expect(page).toHaveURL(new RegExp(`/search\\?q=${word}`));
    await expect(page.getByRole('heading', { name: `Recherche : ${word}` })).toBeVisible();
    await expect(row(page, word)).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
});
```

Run: `bash tests/e2e-web.sh`
Expected: FAIL (le titre est encore « Boîte de réception » en `<h1>` de la vue provisoire, mais il n'y a ni `listbox` « Messages », ni « Menu du compte », ni recherche).

- [ ] **Step 2: Chaînes**

Dans `web/src/strings.ts`, ajouter en tête du fichier (après le commentaire) :

```ts
const plural = (n: number, one: string, many: string) => (n > 1 ? `${n} ${many}` : one);
```

puis **supprimer** la section `inbox` et ajouter, après `login` (garder `login` et `reader` tels quels) :

```ts
  common: { close: 'Fermer' },
  folders: { inbox: 'Boîte de réception', starred: 'Favoris', sent: 'Envoyés', drafts: 'Brouillons', archive: 'Archivés', junk: 'Indésirables', trash: 'Corbeille' },
  nav: {
    label: 'Navigation',
    folders: 'Dossiers',
    labels: 'Étiquettes',
    more: (n: number) => `${n} de plus`,
    less: 'Afficher moins',
    accountMenu: 'Menu du compte',
    account: 'Compte',
    menu: 'Menu',
    theme: 'Thème',
    light: 'Clair',
    dark: 'Sombre',
    logout: 'Se déconnecter de cet appareil',
  },
  logout: {
    title: 'Se déconnecter de cet appareil ?',
    text: 'Vos messages restent sur le serveur. Vous pourrez vous reconnecter à tout moment.',
    cancel: 'Annuler',
    confirm: 'Se déconnecter',
  },
  list: {
    label: 'Messages',
    search: 'Rechercher dans les messages…',
    searchLabel: 'Rechercher dans les messages',
    clearSearch: 'Effacer la recherche',
    searching: 'Recherche en cours',
    searchTitle: (q: string) => `Recherche : ${q}`,
    unread: (n: number) => `${n} non lu${n > 1 ? 's' : ''}`,
    chips: { all: 'Tous', unread: 'Non lus', flagged: 'Favoris' },
    sortDesc: 'Plus récents en premier',
    sortAsc: 'Plus anciens en premier',
    refresh: 'Actualiser',
    pinned: 'Épinglés',
    others: 'Autres',
    empty: 'Aucun message',
    emptyFolder: 'Ce dossier est vide.',
    emptySearch: 'Essayez d’autres mots-clés.',
    emptyDate: 'Aucun message sur cette période.',
    loading: 'Chargement des conversations',
    loadingMore: 'Chargement des messages…',
    end: (n: number) => `${n} conversations · fin de la liste`,
    error: 'Impossible de charger les messages.',
    retry: 'Réessayer',
    noSubject: '(sans objet)',
    to: 'À :',
    attachment: 'Pièce jointe',
    pinnedIcon: 'Épinglé',
  },
  date: {
    label: 'Filtrer par date',
    period: 'Période',
    all: 'Toutes les dates',
    allShort: 'Date',
    today: 'Aujourd’hui',
    yesterday: 'Hier',
    d7: '7 derniers jours',
    d7Short: '7 jours',
    d30: '30 derniers jours',
    d30Short: '30 jours',
    since: (d: string) => `depuis le ${d}`,
    custom: 'Personnalisée',
    customAny: 'Période personnalisée',
    range: (a: string, b: string) => `${a} – ${b}`,
    fromOnly: (d: string) => `Depuis le ${d}`,
    toOnly: (d: string) => `Jusqu’au ${d}`,
    from: 'Du',
    to: 'Au',
    apply: 'Appliquer',
    sheetText: 'Période d’affichage des messages',
  },
  act: {
    archive: 'Archiver',
    toInbox: 'Déplacer vers la réception',
    restore: 'Restaurer',
    notSpam: 'Ce n’est pas un spam',
    trash: 'Supprimer',
    destroy: 'Supprimer définitivement',
    spam: 'Signaler comme spam',
    star: 'Mettre en favori',
    unstar: 'Retirer des favoris',
    pin: 'Épingler',
    unpin: 'Désépingler',
    read: 'Marquer comme lu',
    unread: 'Marquer comme non lu',
    label: 'Étiqueter',
    select: 'Sélectionner',
    unselect: 'Désélectionner',
    open: 'Ouvrir',
  },
  toast: {
    archive: (n: number) => plural(n, 'Conversation archivée', 'conversations archivées'),
    trash: (n: number) => plural(n, 'Conversation supprimée', 'conversations supprimées'),
    spam: (n: number) => plural(n, 'Signalé comme spam', 'conversations signalées comme spam'),
    inbox: (n: number) => plural(n, 'Déplacé vers la réception', 'conversations déplacées vers la réception'),
    destroy: (n: number) => plural(n, 'Conversation supprimée définitivement', 'conversations supprimées définitivement'),
    pinned: 'Conversation épinglée',
    unpinned: 'Conversation désépinglée',
    label: (name: string) => `Étiquette « ${name} » mise à jour`,
    labelCreated: (name: string) => `Étiquette « ${name} » créée`,
    undo: 'Annuler',
    ok: 'OK',
    failed: 'L’action a échoué. Réessayez.',
    undoFailed: 'Impossible d’annuler.',
  },
  sel: {
    count: (n: number) => `${n} sélectionné${n > 1 ? 's' : ''}`,
    all: 'Tout sélectionner',
    none: 'Tout désélectionner',
    clear: 'Annuler la sélection',
    toolbar: 'Actions sur la sélection',
    labelTitle: (n: number) => `Étiqueter ${n} conversation${n > 1 ? 's' : ''}`,
  },
  destroy: {
    title: (n: number) => (n > 1 ? `Supprimer définitivement ${n} conversations ?` : 'Supprimer définitivement cette conversation ?'),
    text: 'Cette action est irréversible.',
    cancel: 'Annuler',
    confirm: 'Supprimer',
  },
  labels: {
    apply: 'Appliquer une étiquette',
    create: 'Nouvelle étiquette',
    name: 'Nom de l’étiquette',
    createBtn: 'Créer',
    cancel: 'Annuler',
    color: (c: string) => `Couleur ${c}`,
  },
  swipe: {
    archive: 'Archiver',
    trash: 'Supprimer',
    hintArchive: 'Glisser → archiver',
    hintTrash: 'Glisser ← supprimer',
    hintLong: 'Appui long : options',
    hide: 'Masquer l’astuce',
  },
```

- [ ] **Step 3: Tests unitaires des étiquettes et des actions (rouges)**

`web/src/app/labels.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import type { Mailbox } from '../jmap/mail';
import { colorFor, PALETTE } from '../ui/bits';
import { labelsOf } from './labels';

const mb = (id: string, role: string | null, name: string): Mailbox => ({ id, name, role, parentId: null, sortOrder: 0, totalEmails: 0, unreadEmails: 0, totalThreads: 0, unreadThreads: 0 });

describe('étiquettes (spec §6 : boîtes sans rôle, couleur hash(nom) + surcharge locale)', () => {
  it('couleur stable, dans la palette', () => {
    expect(colorFor('Projets')).toBe(colorFor('Projets'));
    expect(PALETTE).toContain(colorFor('Projets'));
  });
  it('boîtes sans rôle, triées par nom, surcharge locale prioritaire', () => {
    expect(labelsOf([mb('in', 'inbox', 'Inbox'), mb('b', null, 'Zèbre'), mb('a', null, 'Achats')], { b: '#000000' })).toEqual([
      { id: 'a', name: 'Achats', color: colorFor('Achats') },
      { id: 'b', name: 'Zèbre', color: '#000000' },
    ]);
  });
});
```

`web/src/app/actions.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { toastFor, viewActions } from './actions';

describe('actions selon le dossier (écart n° 6)', () => {
  it('réception : archiver, supprimer, spam', () =>
    expect(viewActions({ name: 'folder', folder: 'inbox' })).toMatchObject({ primary: { a: { type: 'archive' } }, del: { a: { type: 'trash' } }, spam: { a: { type: 'spam' } } }));
  it('archivés, indésirables, corbeille : retour à la réception ; corbeille : suppression définitive', () => {
    expect(viewActions({ name: 'folder', folder: 'archive' }).primary).toMatchObject({ a: { type: 'inbox' }, label: 'Déplacer vers la réception' });
    expect(viewActions({ name: 'folder', folder: 'junk' })).toMatchObject({ primary: { label: 'Ce n’est pas un spam' }, spam: null });
    expect(viewActions({ name: 'folder', folder: 'trash' })).toMatchObject({ primary: { label: 'Restaurer' }, del: { a: { type: 'destroy' } }, spam: null });
  });
  it('messages de toast', () => {
    expect(toastFor({ type: 'archive' }, 1, [])).toBe('Conversation archivée');
    expect(toastFor({ type: 'trash' }, 3, [])).toBe('3 conversations supprimées');
    expect(toastFor({ type: 'label', id: 'l', on: true }, 1, [{ id: 'l', name: 'Projets', color: '#000' }])).toBe('Étiquette « Projets » mise à jour');
    expect(toastFor({ type: 'seen', on: true }, 1, [])).toBeNull();
  });
});
```

Run: `cd web && npx vitest run src/app/labels.test.ts src/app/actions.test.ts`
Expected: FAIL (modules absents).

- [ ] **Step 4: `ui/bits.tsx`, `app/labels.ts`, `app/actions.ts`**

`web/src/ui/bits.tsx` :

```tsx
// Petits éléments partagés (portage de design/mail-icons.jsx : Avatar, Tag) et couleurs.
import type { CSSProperties } from 'react';
import type { Address } from '../jmap/mail';
import { t } from '../strings';
import { Icon } from './icons';

export const PALETTE = ['#2a6fdb', '#7a5ae0', '#1f8a5b', '#d6932b', '#c2417a', '#0a9396', '#d6493b'];

// Couleur stable (FNV-1a) : même nom → même couleur sur tous les appareils (spec §6).
export function colorFor(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return PALETTE[(h >>> 0) % PALETTE.length];
}

export function initialsOf(name: string) {
  const p = name.trim().split(/\s+/).filter(Boolean);
  if (!p.length) return '?';
  if (p.length === 1) return p[0].slice(0, 2).toUpperCase();
  return (p[0][0] + p[p.length - 1][0]).toUpperCase();
}

export const nameOf = (a?: Address | null) => (a ? a.name || a.email : '');

export function Avatar({ name, color, size = 'md' }: { name: string; color: string; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <div className={'avatar' + (size === 'md' ? '' : ` ${size}`)} style={{ background: color }} aria-hidden="true">
      {initialsOf(name)}
    </div>
  );
}

export interface Label { id: string; name: string; color: string }

export function Tag({ label, onRemove }: { label: Label; onRemove?: (id: string) => void }) {
  const style = { '--tag-fg': label.color, '--tag-bg': `color-mix(in oklab, ${label.color} 11%, var(--surface))` } as CSSProperties;
  return (
    <span className={'tag' + (onRemove ? ' removable' : '')} style={style}>
      <span className="tdot" />
      {label.name}
      {onRemove && (
        <button type="button" className="tag-x" aria-label={t.reader.removeLabel(label.name)} onClick={(e) => { e.stopPropagation(); onRemove(label.id); }}>
          <Icon name="x" size={11} />
        </button>
      )}
    </span>
  );
}
```

`web/src/app/labels.ts` :

```ts
// Étiquettes (spec §6) : boîtes sans rôle ; couleur = hash(nom), surchargeable sur cet appareil.
import type { Mailbox } from '../jmap/mail';
import { colorFor, type Label } from '../ui/bits';

const KEY = 'stalmail.labelColors';

export function loadLabelColors(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

export function saveLabelColor(colors: Record<string, string>, id: string, color: string) {
  const next = { ...colors, [id]: color };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // stockage indisponible : couleur gardée pour cette session
  }
  return next;
}

export const labelsOf = (mailboxes: Mailbox[], colors: Record<string, string>): Label[] =>
  mailboxes
    .filter((m) => !m.role)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'fr'))
    .map((m) => ({ id: m.id, name: m.name, color: colors[m.id] ?? colorFor(m.name) }));
```

`web/src/app/actions.ts` :

```ts
// Actions selon le dossier courant (écart n° 6) et messages des toasts.
import type { Action } from '../jmap/mail';
import { t } from '../strings';
import type { Label } from '../ui/bits';
import type { Route } from './route';

export interface ViewAction { a: Action; label: string; icon: string }
export interface ViewActions { primary: ViewAction; del: ViewAction; spam: ViewAction | null }

export function viewActions(r: Route): ViewActions {
  const f = r.name === 'folder' ? r.folder : null;
  const toInbox = (label: string): ViewAction => ({ a: { type: 'inbox' }, label, icon: 'inbox' });
  const primary: ViewAction =
    f === 'archive' ? toInbox(t.act.toInbox) : f === 'junk' ? toInbox(t.act.notSpam) : f === 'trash' ? toInbox(t.act.restore) : { a: { type: 'archive' }, label: t.act.archive, icon: 'archive' };
  const del: ViewAction = f === 'trash' ? { a: { type: 'destroy' }, label: t.act.destroy, icon: 'trash2' } : { a: { type: 'trash' }, label: t.act.trash, icon: 'trash2' };
  const spam: ViewAction | null = f === 'junk' || f === 'trash' ? null : { a: { type: 'spam' }, label: t.act.spam, icon: 'spam' };
  return { primary, del, spam };
}

export const isMove = (a: Action) => a.type === 'archive' || a.type === 'trash' || a.type === 'spam' || a.type === 'inbox' || a.type === 'destroy';

export function toastFor(a: Action, n: number, labels: Label[]): string | null {
  switch (a.type) {
    case 'archive':
    case 'trash':
    case 'spam':
    case 'inbox':
    case 'destroy':
      return t.toast[a.type](n);
    case 'pin':
      return a.on ? t.toast.pinned : t.toast.unpinned;
    case 'label':
      return t.toast.label(labels.find((l) => l.id === a.id)?.name ?? '');
    default:
      return null;
  }
}
```

Run: `cd web && npx vitest run src/app`
Expected: PASS.

- [ ] **Step 5: Hooks d'interface**

`web/src/app/useFocusTrap.ts` :

```ts
// Popovers, feuilles et modales (spec §7.5) : focus déplacé à l'ouverture, piégé, rendu à la fermeture ; Échap ferme.
import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function useFocusTrap(ref: RefObject<HTMLElement | null>, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const back = document.activeElement as HTMLElement | null;
    const items = () => [...el.querySelectorAll<HTMLElement>(FOCUSABLE)];
    (items()[0] ?? el).focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const f = items();
      if (!f.length) return;
      const i = f.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && i <= 0) {
        e.preventDefault();
        f[f.length - 1].focus();
      } else if (!e.shiftKey && i === f.length - 1) {
        e.preventDefault();
        f[0].focus();
      }
    };
    el.addEventListener('keydown', onKey);
    return () => {
      el.removeEventListener('keydown', onKey);
      back?.focus?.();
    };
  }, [ref]);
}
```

`web/src/app/useMedia.ts` :

```ts
import { useSyncExternalStore } from 'react';

export function useMedia(query: string) {
  return useSyncExternalStore(
    (cb) => {
      const m = matchMedia(query);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => matchMedia(query).matches,
  );
}
```

`web/src/app/useToast.ts` :

```ts
// Toasts (spec §7.5 : région aria-live, « Annuler » dans le toast).
import { useCallback, useEffect, useRef, useState } from 'react';

export interface ToastAction { label: string; run: () => void }
export interface Toast { msg: string; action?: ToastAction }

export function useToast() {
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dismiss = useCallback(() => {
    clearTimeout(timer.current);
    setToast(null);
  }, []);
  const show = useCallback((msg: string, action?: ToastAction) => {
    clearTimeout(timer.current);
    setToast({ msg, action });
    timer.current = setTimeout(() => setToast(null), action ? 6000 : 3600);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { toast, show, dismiss };
}
```

`web/src/app/useMailView.ts` :

```ts
// État de la vue liste (spec §7) : filtre rapide, période, tri, cases cochées — remis à zéro au changement de dossier.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Chip, DateFilter } from '../jmap/mail';

export function useMailView(viewKey: string) {
  const [chip, setChip] = useState<Chip>('all');
  const [date, setDate] = useState<DateFilter>({ id: 'all' });
  const [sort, setSort] = useState<'desc' | 'asc'>('desc');
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const last = useRef<string | null>(null);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setChip('all');
    setDate({ id: 'all' });
    setChecked(new Set());
    last.current = null;
  }, [viewKey]);

  // Maj+clic : plage depuis la dernière case cochée, dans l'ordre affiché.
  const toggleCheck = useCallback((id: string, order: string[], range: boolean) => {
    setChecked((prev) => {
      const next = new Set(prev);
      const a = last.current ? order.indexOf(last.current) : -1;
      const b = order.indexOf(id);
      if (range && a !== -1 && b !== -1 && a !== b) {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        for (let i = lo; i <= hi; i++) next.add(order[i]);
      } else if (next.has(id)) next.delete(id);
      else next.add(id);
      last.current = id;
      return next;
    });
  }, []);
  const toggleAll = useCallback((order: string[]) => setChecked((prev) => (order.length && order.every((i) => prev.has(i)) ? new Set() : new Set(order))), []);
  const clearChecks = useCallback(() => {
    setChecked(new Set());
    last.current = null;
  }, []);

  return { chip, setChip, date, setDate, sort, setSort, checked, toggleCheck, toggleAll, clearChecks };
}
```

- [ ] **Step 6: Popover, feuille, modale**

`web/src/ui/Popover.tsx` :

```tsx
// Popover (bureau) et feuille (tactile) : focus piégé, Échap ferme, focus rendu à la fermeture (spec §7.5).
import { useRef, type ReactNode } from 'react';
import { useFocusTrap } from '../app/useFocusTrap';
import { t } from '../strings';
import { Icon } from './icons';

export interface Point { x: number; y: number }

// Position sous un élément, sans déborder de la fenêtre.
export function below(el: HTMLElement, width: number, align: 'left' | 'right' = 'left'): Point {
  const r = el.getBoundingClientRect();
  const x = align === 'right' ? r.right - width : r.left;
  return { x: Math.max(8, Math.min(x, innerWidth - width - 8)), y: r.bottom + 6 };
}

export function Popover({ at, title, width = 252, onClose, children }: { at: Point; title?: string; width?: number; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose);
  return (
    <>
      <div className="pop-scrim" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />
      <div ref={ref} tabIndex={-1} role="dialog" aria-label={title} className="popover" style={{ position: 'fixed', left: at.x, top: Math.max(8, Math.min(at.y, innerHeight - 320)), minWidth: width, zIndex: 60 }}>
        {title && <div className="ph">{title}</div>}
        {children}
      </div>
    </>
  );
}

export function Sheet({ title, sub, head, onClose, children }: { title: string; sub?: string; head?: ReactNode; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose);
  return (
    <>
      <div className="sheet-scrim" onClick={onClose} />
      <div ref={ref} tabIndex={-1} className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-grab" />
        <div className="sheet-head">
          {head}
          <div className="sheet-meta">
            <b>{title}</b>
            {sub && <span>{sub}</span>}
          </div>
          <button type="button" className="icon-btn sm" onClick={onClose} aria-label={t.common.close}>
            <Icon name="x" size={17} />
          </button>
        </div>
        <div className="sheet-body scroll">{children}</div>
      </div>
    </>
  );
}
```

`web/src/ui/Modal.tsx` :

```tsx
// Modale de confirmation (portage de LogoutModal, design/mail-settings.jsx) : focus sur « Annuler », Échap ferme.
import { useRef } from 'react';
import { useFocusTrap } from '../app/useFocusTrap';
import { Icon } from './icons';

export function ConfirmModal({ icon, title, text, cancel, confirm, onCancel, onConfirm }: {
  icon: string;
  title: string;
  text: string;
  cancel: string;
  confirm: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onCancel);
  return (
    <div className="modal-scrim" onClick={onCancel}>
      <div ref={ref} className="modal" role="alertdialog" aria-modal="true" aria-labelledby="confirm-t" aria-describedby="confirm-d" onClick={(e) => e.stopPropagation()}>
        <div className="modal-ic">
          <Icon name={icon} size={20} />
        </div>
        <div className="modal-t" id="confirm-t">{title}</div>
        <p className="modal-d" id="confirm-d">{text}</p>
        <div className="modal-actions">
          <button type="button" className="btn-soft" onClick={onCancel}>{cancel}</button>
          <button type="button" className="btn-danger" onClick={onConfirm}>{confirm}</button>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 7: `ui/Sidebar.tsx`**

```tsx
// Barre latérale (portage de design/mail-views.jsx : Sidebar, NavLabels, ThemePicker, menu utilisateur).
import { useEffect, useRef, useState } from 'react';
import { FOLDERS, type Folder, type Route } from '../app/route';
import type { Theme } from '../app/theme';
import { useFocusTrap } from '../app/useFocusTrap';
import type { Mailbox } from '../jmap/mail';
import { t } from '../strings';
import { Avatar, colorFor, type Label } from './bits';
import { Icon } from './icons';

const ICONS: Record<Folder, string> = { inbox: 'inbox', starred: 'star', sent: 'send', drafts: 'draft', archive: 'archive', junk: 'spam', trash: 'trash' };
const NAV_LABELS_MAX = 5;

export interface User { name: string; email: string }

// Compteurs (écart n° 3) : conversations non lues en réception et en indésirables, nombre de brouillons.
export function folderCount(f: Folder, mailboxes: Mailbox[]) {
  const m = mailboxes.find((x) => x.role === f);
  if (!m) return 0;
  if (f === 'drafts') return m.totalEmails;
  return f === 'inbox' || f === 'junk' ? m.unreadThreads : 0;
}

function UserMenu({ user, theme, onTheme, onClose, onLogout }: { user: User; theme: Theme; onTheme: (v: Theme) => void; onClose: () => void; onLogout: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose);
  return (
    <>
      <div className="menu-scrim" onClick={onClose} />
      <div ref={ref} tabIndex={-1} className="user-menu fade-in" role="dialog" aria-label={t.nav.accountMenu}>
        <div className="um-acct">
          <Avatar name={user.name} color={colorFor(user.email)} />
          <div className="meta">
            <b>{user.name}</b>
            <span>{user.email}</span>
          </div>
        </div>
        <div className="um-sep" />
        <div className="theme-pick">
          <div className="tp-label">{t.nav.theme}</div>
          <div className="tp-options">
            {(['light', 'dark'] as const).map((o) => (
              <button key={o} type="button" className={'tp-opt' + (theme === o ? ' on' : '')} aria-pressed={theme === o} onClick={() => onTheme(o)}>
                <span className="tp-swatch" data-theme={o}>
                  <span className="tp-bar" />
                  <span className="tp-dot" />
                  <Icon name={o === 'light' ? 'sun' : 'moon'} size={15} className="tp-ico" />
                </span>
                <span className="tp-name">{t.nav[o]}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="um-sep" />
        <button type="button" className="pop-item danger" onClick={onLogout}>
          <Icon name="logout" size={16} className="ico" /> {t.nav.logout}
        </button>
      </div>
    </>
  );
}

function NavLabels({ labels, active, onPick }: { labels: Label[]; active: string | null; onPick: (id: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const overflow = labels.length > NAV_LABELS_MAX;
  let shown = expanded || !overflow ? labels : labels.slice(0, NAV_LABELS_MAX);
  if (!expanded && active && !shown.some((l) => l.id === active)) {
    const a = labels.find((l) => l.id === active);
    if (a) shown = [...shown, a]; // l'étiquette ouverte reste visible
  }
  const hidden = labels.length - shown.length;
  return (
    <>
      {shown.map((l) => (
        <button key={l.id} type="button" className={'nav-item' + (active === l.id ? ' active' : '')} aria-current={active === l.id ? 'page' : undefined} onClick={() => onPick(l.id)}>
          <span className="dot" style={{ background: l.color }} />
          <span className="txt">{l.name}</span>
        </button>
      ))}
      {overflow && (expanded || hidden > 0) && (
        <button type="button" className="nav-item nav-more" aria-expanded={expanded} onClick={() => setExpanded((e) => !e)}>
          <Icon name={expanded ? 'chevUp' : 'chevDown'} size={15} className="ico" />
          <span className="txt">{expanded ? t.nav.less : t.nav.more(hidden)}</span>
        </button>
      )}
    </>
  );
}

export function Sidebar({ user, mailboxes, labels, route, open, loading, theme, onTheme, onNavigate, onClose, onLogout }: {
  user: User;
  mailboxes: Mailbox[];
  labels: Label[];
  route: Route;
  open: boolean;
  loading: boolean;
  theme: Theme;
  onTheme: (v: Theme) => void;
  onNavigate: (r: Route) => void;
  onClose: () => void;
  onLogout: () => void;
}) {
  const [menu, setMenu] = useState(false);
  // Transition du tiroir activée après le premier rendu (sinon glissement parasite au chargement).
  const [anim, setAnim] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setAnim(true), 80);
    return () => clearTimeout(id);
  }, []);
  const folder = route.name === 'folder' ? route.folder : null;
  const label = route.name === 'label' ? route.id : null;
  return (
    <>
      <div className={'nav-scrim' + (open ? ' show' : '')} onClick={onClose} />
      <aside className={'nav' + (open ? ' open' : '') + (anim ? ' nav-anim' : '')} aria-label={t.nav.label}>
        <div className="account-wrap">
          <button type="button" className={'account' + (menu ? ' open' : '')} aria-label={t.nav.accountMenu} aria-haspopup="dialog" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
            <Avatar name={user.name} color={colorFor(user.email)} />
            <div className="meta">
              <b>{user.name}</b>
              <span>{user.email}</span>
            </div>
            <Icon name="chevDown" size={15} className={'acct-caret' + (menu ? ' up' : '')} />
          </button>
          {menu && (
            <UserMenu
              user={user}
              theme={theme}
              onTheme={onTheme}
              onClose={() => setMenu(false)}
              onLogout={() => {
                setMenu(false);
                onClose();
                onLogout();
              }}
            />
          )}
        </div>
        <div className="nav-scroll scroll">
          <nav className="nav-section" aria-label={t.nav.folders}>
            {FOLDERS.map((f) => {
              const n = folderCount(f, mailboxes);
              return (
                <button key={f} type="button" className={'nav-item' + (folder === f ? ' active' : '')} aria-current={folder === f ? 'page' : undefined} onClick={() => onNavigate({ name: 'folder', folder: f })}>
                  <Icon name={ICONS[f]} size={17} className="ico" />
                  <span className="txt">{t.folders[f]}</span>
                  {n > 0 && (loading ? <span className="sk sk-count" /> : <span className="count">{n}</span>)}
                </button>
              );
            })}
          </nav>
          {labels.length > 0 && (
            <nav className="nav-section" aria-label={t.nav.labels}>
              <div className="label">{t.nav.labels}</div>
              <NavLabels labels={labels} active={label} onPick={(id) => onNavigate({ name: 'label', id })} />
            </nav>
          )}
        </div>
      </aside>
    </>
  );
}
```

- [ ] **Step 8: `ui/DateFilter.tsx`**

```tsx
// Filtre par période (portage de design/mail-views.jsx : DateFilter), dates réelles via Intl.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { dayLabel, isoDay } from '../app/format';
import type { DateFilter as Value, DateId } from '../jmap/mail';
import { t } from '../strings';
import { Icon } from './icons';
import { Popover, Sheet, below, type Point } from './Popover';

interface Option { id: DateId; label: string; short: string; hint: string; icon: string }

function options(now: Date): Option[] {
  const day = (n: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - n);
  return [
    { id: 'all', label: t.date.all, short: t.date.allShort, hint: '', icon: 'calendar' },
    { id: 'today', label: t.date.today, short: t.date.today, hint: dayLabel(day(0)), icon: 'sun' },
    { id: 'yesterday', label: t.date.yesterday, short: t.date.yesterday, hint: dayLabel(day(1)), icon: 'clock' },
    { id: '7d', label: t.date.d7, short: t.date.d7Short, hint: t.date.since(dayLabel(day(6))), icon: 'calendar' },
    { id: '30d', label: t.date.d30, short: t.date.d30Short, hint: t.date.since(dayLabel(day(29))), icon: 'history' },
  ];
}

const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return dayLabel(new Date(y, m - 1, d));
};

function customLabel(v: Value) {
  if (v.from && v.to) return t.date.range(parse(v.from), parse(v.to));
  if (v.from) return t.date.fromOnly(parse(v.from));
  if (v.to) return t.date.toOnly(parse(v.to));
  return t.date.customAny;
}

export function DateFilter({ value, onChange, touch }: { value: Value; onChange: (v: Value) => void; touch: boolean }) {
  const [at, setAt] = useState<Point | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const now = new Date();
  const today = isoDay(now);
  const opts = options(now);
  const cur = opts.find((o) => o.id === value.id) ?? opts[0];
  const custom = value.id === 'custom';
  const close = () => setAt(null);

  useEffect(() => {
    setFrom(value.from ?? '');
    setTo(value.to ?? '');
  }, [value, at]);

  const items = (
    <>
      {opts.map((o) => (
        <button key={o.id} type="button" className="pop-item" aria-pressed={o.id === value.id} onClick={() => { onChange({ id: o.id }); close(); }}>
          <Icon name={o.icon} size={16} className="ico" />
          {o.label}
          {o.id === value.id ? <Icon name="check" size={16} className="pop-check" /> : o.hint ? <span className="when">{o.hint}</span> : null}
        </button>
      ))}
      <div className="um-sep" />
      <div className="date-custom">
        <div className="ph dc-head">
          {t.date.custom}
          {custom && <span className="dc-summary">{customLabel(value)}</span>}
        </div>
        <label className="dc-field">
          <span>{t.date.from}</span>
          <input type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="dc-field">
          <span>{t.date.to}</span>
          <input type="date" value={to} min={from || undefined} max={today} onChange={(e) => setTo(e.target.value)} />
        </label>
        <button type="button" className="btn-primary dc-apply" disabled={!from && !to} onClick={() => { onChange({ id: 'custom', from: from || undefined, to: to || undefined }); close(); }}>
          <Icon name="check" size={15} /> {t.date.apply}
        </button>
      </div>
    </>
  );

  return (
    <div className="date-filter">
      <button
        ref={btn}
        type="button"
        className={'chip date-chip' + (value.id !== 'all' ? ' on' : '') + (at ? ' open' : '')}
        aria-haspopup="dialog"
        aria-expanded={!!at}
        aria-label={custom ? customLabel(value) : t.date.label}
        onClick={() => (at ? close() : setAt(below(btn.current!, 268)))}
      >
        <Icon name={custom ? 'calendar' : cur.icon} size={14} className="ico" />
        {custom ? t.date.allShort : cur.short}
        {custom && <span className="date-dot" />}
        <Icon name="chevDown" size={13} className={'date-caret' + (at ? ' up' : '')} />
      </button>
      {at && !touch && (
        <Popover at={at} title={t.date.period} width={252} onClose={close}>
          {items}
        </Popover>
      )}
      {at && touch && createPortal(
        <Sheet title={t.date.label} sub={t.date.sheetText} onClose={close}>
          {items}
        </Sheet>,
        document.querySelector('.app-frame') ?? document.body,
      )}
    </div>
  );
}
```

- [ ] **Step 9: `ui/MailList.tsx`**

```tsx
// Liste des conversations (portage de design/mail-views.jsx : MailList, Row, squelettes).
// Accessibilité (spec §7.5) : listbox, options focusables (tabindex itinérant), Entrée ouvre, flèches déplacent le focus.
import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type UIEvent } from 'react';
import type { ViewActions } from '../app/actions';
import { listDate } from '../app/format';
import { PAGE, type Action, type Chip, type DateFilter as DateValue, type ListItem } from '../jmap/mail';
import type { ListState } from '../jmap/store';
import { t } from '../strings';
import { Avatar, Tag, colorFor, type Label } from './bits';
import { DateFilter } from './DateFilter';
import { Icon } from './icons';
import type { User } from './Sidebar';

const SK_WIDTHS = [[34, 70, 88], [46, 58, 74], [28, 76, 62], [40, 52, 84], [52, 66, 70], [30, 80, 58], [44, 60, 90], [36, 72, 66], [48, 56, 78]];

function SkeletonRows() {
  return (
    <div className="sk-rows" role="status" aria-label={t.list.loading}>
      {SK_WIDTHS.map((w, i) => (
        <div className="sk-row" key={i} style={{ ['--sk-d' as string]: `${i * 70}ms` }}>
          <span className="sk sk-dot" />
          <div className="sk-row-main">
            <span className="sk" style={{ width: `${w[0]}%`, height: 11 }} />
            <span className="sk" style={{ width: `${w[1]}%` }} />
            <span className="sk sk-soft" style={{ width: `${w[2]}%` }} />
          </div>
          <span className="sk" style={{ width: 34, height: 9 }} />
        </div>
      ))}
    </div>
  );
}

interface RowProps {
  item: ListItem;
  labels: Label[];
  lead: string;
  selected: boolean;
  checked: boolean;
  focusable: boolean;
  selecting: boolean;
  acts: ViewActions;
  rowRef: (el: HTMLDivElement | null) => void;
  onOpen: (threadId: string) => void;
  onCheck: (threadId: string, range: boolean) => void;
  onAct: (a: Action, threadIds: string[]) => void;
}

function Row({ item, labels, lead, selected, checked, focusable, selecting, acts, rowRef, onOpen, onCheck, onAct }: RowProps) {
  const unread = !item.keywords.$seen;
  const flagged = !!item.keywords.$flagged;
  const pinned = !!item.keywords.$pinned;
  const tags = labels.filter((l) => item.mailboxIds[l.id]);
  const count = item.emailIds.length;
  const ids = [item.threadId];
  const click = (e: MouseEvent) => {
    if (selecting || e.shiftKey) {
      e.preventDefault();
      onCheck(item.threadId, e.shiftKey);
      return;
    }
    onOpen(item.threadId);
  };
  const stop = (f: () => void) => (e: MouseEvent) => {
    e.stopPropagation();
    f();
  };
  return (
    <div
      ref={rowRef}
      role="option"
      aria-selected={selected}
      tabIndex={focusable ? 0 : -1}
      data-thread={item.threadId}
      className={'row' + (unread ? ' unread' : '') + (selected ? ' sel' : '') + (checked ? ' checked' : '')}
      onClick={click}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onOpen(item.threadId);
        }
      }}
    >
      <div className="row-fg">
        <div className="row-rail">
          <div className="rail-top">
            <button type="button" tabIndex={-1} className={'row-cb' + (checked ? ' on' : '')} aria-label={checked ? t.act.unselect : t.act.select} aria-pressed={checked} onClick={stop(() => onCheck(item.threadId, false))}>
              <Icon name="check" size={12} />
            </button>
            <span className="unread-dot" />
          </div>
        </div>
        <div className="row-main">
          <div className="row-line1">
            <span className="from-name">
              {lead}
              {count > 1 && <span className="thread-count"> · {count}</span>}
            </span>
          </div>
          <div className="subj">{item.subject || t.list.noSubject}</div>
          <div className="snippet">{item.preview}</div>
          {tags.length > 0 && (
            <div className="row-line3">
              {tags.slice(0, 2).map((l) => <Tag key={l.id} label={l} />)}
              {tags.length > 2 && <span className="tag tag-more" title={tags.slice(2).map((l) => l.name).join(', ')}>+{tags.length - 2}</span>}
            </div>
          )}
        </div>
        <div className="row-right">
          <button type="button" tabIndex={-1} className={'star-btn' + (flagged ? ' on' : '')} aria-label={flagged ? t.act.unstar : t.act.star} aria-pressed={flagged} onClick={stop(() => onAct({ type: 'flag', on: !flagged }, ids))}>
            <Icon name={flagged ? 'star-fill' : 'star'} size={17} />
          </button>
          {pinned && <span className="row-pin" role="img" aria-label={t.list.pinnedIcon}><Icon name="pin" size={16} /></span>}
          {item.hasAttachment && <span className="row-clip" role="img" aria-label={t.list.attachment}><Icon name="paperclip" size={16} /></span>}
          <span className="row-time">{listDate(item.receivedAt)}</span>
        </div>
        <div className="row-actions" onClick={(e) => e.stopPropagation()}>
          <button type="button" tabIndex={-1} className={'mini-btn' + (pinned ? ' on' : '')} aria-label={pinned ? t.act.unpin : t.act.pin} onClick={() => onAct({ type: 'pin', on: !pinned }, ids)}>
            <Icon name={pinned ? 'pinOff' : 'pin'} size={15} />
          </button>
          <button type="button" tabIndex={-1} className="mini-btn" aria-label={acts.primary.label} onClick={() => onAct(acts.primary.a, ids)}>
            <Icon name={acts.primary.icon} size={15} />
          </button>
          <button type="button" tabIndex={-1} className="mini-btn" aria-label={acts.del.label} onClick={() => onAct(acts.del.a, ids)}>
            <Icon name="trash2" size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}

export interface MailListProps {
  title: string;
  list: ListState | null;
  booting: boolean;
  error: boolean;
  labels: Label[];
  leadOf: (item: ListItem) => string;
  selectedId?: string;
  checked: Set<string>;
  touch: boolean;
  acts: ViewActions;
  user: User;
  query: string;
  chip: Chip;
  date: DateValue;
  sort: 'desc' | 'asc';
  refreshing: boolean;
  onRetry: () => void;
  onQuery: (q: string) => void;
  onChip: (c: Chip) => void;
  onDate: (d: DateValue) => void;
  onSort: () => void;
  onRefresh: () => void;
  onOpen: (threadId: string) => void;
  onMore: () => void;
  onCheck: (threadId: string, range: boolean) => void;
  onCheckAll: () => void;
  onClearChecks: () => void;
  onAct: (a: Action, threadIds: string[]) => void;
  onOpenNav: () => void;
}

export function MailList(p: MailListProps) {
  const { list } = p;
  const items = list?.items ?? [];
  const loading = p.booting || list?.status === 'loading';
  const scroller = useRef<HTMLDivElement>(null);
  const filters = useRef<HTMLDivElement>(null);
  const rows = useRef(new Map<string, HTMLDivElement>());
  const [q, setQ] = useState(p.query);

  // Recherche : la saisie suit la route, la route suit la saisie (300 ms).
  useEffect(() => setQ(p.query), [p.query]);
  useEffect(() => {
    if (q === p.query) return;
    const id = setTimeout(() => p.onQuery(q), 300);
    return () => clearTimeout(id);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  // Nouvelle liste : retour en haut.
  useEffect(() => {
    scroller.current?.scrollTo?.(0, 0);
  }, [list?.key]);

  // Le focus suit la conversation ouverte (j/k, clic) tant qu'il est dans la liste ou nulle part.
  useEffect(() => {
    const el = p.selectedId ? rows.current.get(p.selectedId) : undefined;
    const active = document.activeElement;
    if (el && (active === document.body || scroller.current?.contains(active))) el.focus();
  }, [p.selectedId]);

  // Molette verticale → défilement horizontal des filtres.
  useEffect(() => {
    const el = filters.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (list && list.next < list.total && !list.loadingMore && el.scrollHeight - el.scrollTop - el.clientHeight < 420) p.onMore();
  };

  const moveFocus = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const ids = items.map((i) => i.threadId);
    const cur = ids.indexOf((document.activeElement as HTMLElement | null)?.dataset.thread ?? '');
    const next = ids[Math.max(0, Math.min(ids.length - 1, cur + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (next) {
      e.preventDefault();
      rows.current.get(next)?.focus();
    }
  };

  const selecting = p.checked.size > 0;
  const allSel = items.length > 0 && items.every((i) => p.checked.has(i.threadId));
  const sel = [...p.checked];
  const picked = items.filter((i) => p.checked.has(i.threadId));
  const allRead = picked.every((i) => i.keywords.$seen);
  const allStar = picked.length > 0 && picked.every((i) => i.keywords.$flagged);
  const unread = items.filter((i) => !i.keywords.$seen).length;
  const pinnedOf = (i: ListItem) => !!i.keywords.$pinned;
  const hasPinned = items.some(pinnedOf);
  const focusId = items.some((i) => i.threadId === p.selectedId) ? p.selectedId : items[0]?.threadId;
  const emptyText = p.query ? t.list.emptySearch : p.date.id !== 'all' ? t.list.emptyDate : t.list.emptyFolder;

  return (
    <section className="list" aria-label={p.title}>
      <div className="list-top">
        <button type="button" className="icon-btn nav-toggle" aria-label={t.nav.menu} onClick={p.onOpenNav}>
          <Icon name="menu" size={20} />
        </button>
        <div className="search" role="search">
          {loading && p.query ? <span className="ring-spin" role="status" aria-label={t.list.searching} /> : <Icon name="search" size={17} className="search-ico" />}
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.list.search} aria-label={t.list.searchLabel} />
          {q ? (
            <button type="button" className="icon-btn sm search-x" aria-label={t.list.clearSearch} onClick={() => { setQ(''); p.onQuery(''); }}>
              <Icon name="x" size={14} />
            </button>
          ) : (
            <span className="kbd" aria-hidden="true">/</span>
          )}
        </div>
        <button type="button" className="top-avatar" aria-label={t.nav.account} onClick={p.onOpenNav}>
          <Avatar name={p.user.name} color={colorFor(p.user.email)} size="sm" />
        </button>
      </div>

      <div className="list-toolbar">
        <div className="lt-title-row">
          <h1 className="title">
            {p.title}
            {unread > 0 && <small>{t.list.unread(unread)}</small>}
          </h1>
        </div>
        {selecting ? (
          <div className="sel-bar" role="toolbar" aria-label={t.sel.toolbar}>
            <button type="button" role="checkbox" className={'sel-check' + (allSel ? ' on' : ' ind')} aria-checked={allSel ? 'true' : 'mixed'} aria-label={allSel ? t.sel.none : t.sel.all} onClick={p.onCheckAll}>
              {allSel ? <Icon name="check" size={14} /> : <span className="dash" />}
            </button>
            <span className="sel-count">{t.sel.count(p.checked.size)}</span>
            <div className="sel-actions">
              <button type="button" className="icon-btn sm" aria-label={p.acts.primary.label} onClick={() => p.onAct(p.acts.primary.a, sel)}>
                <Icon name={p.acts.primary.icon} size={17} />
              </button>
              <button type="button" className="icon-btn sm" aria-label={p.acts.del.label} onClick={() => p.onAct(p.acts.del.a, sel)}>
                <Icon name="trash2" size={17} />
              </button>
              <button type="button" className="icon-btn sm" aria-label={allRead ? t.act.unread : t.act.read} onClick={() => p.onAct({ type: 'seen', on: !allRead }, sel)}>
                <Icon name={allRead ? 'mail' : 'mailOpen'} size={17} />
              </button>
              <button type="button" className={'icon-btn sm' + (allStar ? ' act-star on' : '')} aria-label={allStar ? t.act.unstar : t.act.star} onClick={() => p.onAct({ type: 'flag', on: !allStar }, sel)}>
                <Icon name={allStar ? 'star-fill' : 'star'} size={17} />
              </button>
              <div className="sel-sep" />
              <button type="button" className="icon-btn sm" aria-label={t.sel.clear} onClick={p.onClearChecks}>
                <Icon name="x" size={17} />
              </button>
            </div>
          </div>
        ) : (
          <div className="lt-actions">
            <div className="lt-filters" ref={filters}>
              {(['all', 'unread', 'flagged'] as const).map((c) => (
                <button key={c} type="button" className={'chip' + (p.chip === c ? ' on' : '')} aria-pressed={p.chip === c} onClick={() => p.onChip(c)}>
                  {t.list.chips[c]}
                </button>
              ))}
              <DateFilter value={p.date} onChange={p.onDate} touch={p.touch} />
            </div>
            <div className="lt-tools">
              <button type="button" className="icon-btn sm" aria-label={p.sort === 'desc' ? t.list.sortDesc : t.list.sortAsc} onClick={p.onSort}>
                <Icon name={p.sort === 'desc' ? 'sortDesc' : 'sortAsc'} size={17} />
              </button>
              <button type="button" className="icon-btn sm lt-refresh" aria-label={t.list.refresh} onClick={p.onRefresh}>
                <Icon name="refresh" size={16} className={p.refreshing ? 'spin' : ''} />
              </button>
            </div>
          </div>
        )}
        {p.refreshing && <div className="list-progress" role="status" aria-label={t.list.refresh}><span /></div>}
      </div>

      <div className={'list-rows scroll' + (selecting ? ' selecting' : '')} ref={scroller} onScroll={onScroll}>
        {p.error ? (
          <div className="empty fade-in">
            <div>
              <h3>{t.list.error}</h3>
              <button type="button" className="btn-soft" onClick={p.onRetry}>{t.list.retry}</button>
            </div>
          </div>
        ) : loading && !items.length ? (
          <SkeletonRows />
        ) : !items.length ? (
          <div className="empty fade-in">
            <div>
              <div className="glyph"><Icon name="search" size={26} /></div>
              <h3>{t.list.empty}</h3>
              <p>{emptyText}</p>
            </div>
          </div>
        ) : (
          <div className="rows-in" role="listbox" aria-label={t.list.label} aria-multiselectable="true" onKeyDown={moveFocus}>
            {items.map((it, i) => (
              <Fragment key={it.threadId}>
                {hasPinned && (i === 0 || (pinnedOf(items[i - 1]) && !pinnedOf(it))) && (
                  <div className="list-group" role="presentation">{pinnedOf(it) ? t.list.pinned : t.list.others}</div>
                )}
                <Row
                  item={it}
                  labels={p.labels}
                  lead={p.leadOf(it)}
                  selected={it.threadId === p.selectedId}
                  checked={p.checked.has(it.threadId)}
                  focusable={it.threadId === focusId}
                  selecting={selecting}
                  acts={p.acts}
                  rowRef={(el) => {
                    if (el) rows.current.set(it.threadId, el);
                    else rows.current.delete(it.threadId);
                  }}
                  onOpen={p.onOpen}
                  onCheck={p.onCheck}
                  onAct={p.onAct}
                />
              </Fragment>
            ))}
          </div>
        )}
        {list && items.length > 0 && list.next < list.total && (
          <div className="list-loader" role="status" aria-label={t.list.loadingMore}>
            <span className="ldot" />
            <span className="ldot" />
            <span className="ldot" />
            <span className="ltxt">{t.list.loadingMore}</span>
          </div>
        )}
        {list && items.length > PAGE && list.next >= list.total && <div className="list-end">{t.list.end(items.length)}</div>}
      </div>
    </section>
  );
}
```

Note : le commentaire `eslint-disable-line` n'a pas d'effet (pas d'ESLint en V1) ; il documente l'omission volontaire de `p.onQuery` des dépendances. Le remplacer par `// p.onQuery change à chaque rendu : volontairement hors dépendances` si l'implémenteur le préfère.

- [ ] **Step 10: `ui/Reader.tsx` (état vide, interface définitive)**

```tsx
// Lecteur de conversation : état vide ici, lecteur complet à la tâche 6 (même interface).
import type { ViewActions } from '../app/actions';
import type { Action } from '../jmap/mail';
import type { ThreadState } from '../jmap/store';
import { t } from '../strings';
import type { Label } from './bits';
import { Icon } from './icons';
import type { Download } from './MessageBody';

export interface ReaderProps {
  thread: ThreadState | null;
  labels: Label[];
  touch: boolean;
  acts: ViewActions;
  download: Download;
  onAct: (a: Action, threadIds: string[]) => void;
  onBack: () => void;
}

export function Reader(_props: ReaderProps) {
  return (
    <section className="reader">
      <div className="empty">
        <div>
          <div className="glyph"><Icon name="mailOpen" size={28} /></div>
          <h3>{t.reader.empty}</h3>
          <p>{t.reader.emptyHint}</p>
        </div>
      </div>
    </section>
  );
}
```

- [ ] **Step 11: `app/MailApp.tsx`, `App.tsx`, suppression de la vue provisoire**

`web/src/app/MailApp.tsx` :

```tsx
// Application de messagerie (spec §7) : route ↔ store, push, actions optimistes avec annulation, modales, toasts.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Client } from '../jmap/client';
import type { Action, ListItem, ListParams, View } from '../jmap/mail';
import { startPush } from '../jmap/push';
import { useStore, type Store } from '../jmap/store';
import { t } from '../strings';
import { nameOf } from '../ui/bits';
import { MailList } from '../ui/MailList';
import { ConfirmModal } from '../ui/Modal';
import { Reader } from '../ui/Reader';
import { Sidebar } from '../ui/Sidebar';
import { isMove, toastFor, viewActions } from './actions';
import { labelsOf, loadLabelColors } from './labels';
import { navigate, useRoute, withThread, type Route } from './route';
import { applyTheme, getTheme, type Theme } from './theme';
import { useMailView } from './useMailView';
import { useMedia } from './useMedia';
import { useToast } from './useToast';

const viewOf = (r: Route): View | null =>
  r.name === 'folder' ? { kind: 'folder', folder: r.folder } : r.name === 'label' ? { kind: 'label', id: r.id } : r.name === 'search' ? { kind: 'search', q: r.q } : null;
const threadOf = (r: Route) => (r.name === 'folder' || r.name === 'label' || r.name === 'search' ? r.threadId : undefined);

export function MailApp({ client, store, onLogout }: { client: Client; store: Store; onLogout: () => void }) {
  const route = useRoute();
  const s = useStore(store);
  const touch = useMedia('(hover: none) and (pointer: coarse)');
  const [theme, setTheme] = useState<Theme>(getTheme);
  const [navOpen, setNavOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ kind: 'logout' } | { kind: 'destroy'; ids: string[] } | null>(null);
  const [colors] = useState(loadLabelColors);
  const [boot, setBoot] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const { toast, show, dismiss } = useToast();
  const view = viewOf(route);
  const viewKey = view ? JSON.stringify(view) : '';
  const threadId = threadOf(route);
  const mv = useMailView(viewKey);
  const labels = useMemo(() => labelsOf(s.mailboxes, colors), [s.mailboxes, colors]);
  const acts = viewActions(route);
  const username = client.session()?.username ?? '';
  const user = { email: username, name: username.split('@')[0] }; // écart n° 7

  // Réglages et Aide arrivent au plan 4c : d'ici là, retour à la réception.
  useEffect(() => {
    if (!viewKey) navigate({ name: 'folder', folder: 'inbox' }, { replace: true });
  }, [viewKey]);

  // Boîtes, puis push une fois la session connue (sans elle, l'URL d'évènements est vide).
  useEffect(() => {
    let push: { stop: () => void } | undefined;
    let cancelled = false;
    void store.load().then(() => {
      if (cancelled || !client.session()) return;
      push = startPush({ url: () => client.session()?.eventSourceUrl ?? '', authed: client.authed, onChange: () => void store.sync() });
    });
    return () => {
      cancelled = true;
      push?.stop();
    };
  }, [store, client, boot]);

  const params = useMemo<ListParams | null>(() => (view ? { view, chip: mv.chip, date: mv.date, sort: mv.sort } : null), [viewKey, mv.chip, mv.date, mv.sort]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (s.status === 'ready' && params) void store.showList(params);
  }, [s.status, params, store]);

  useEffect(() => {
    if (s.status !== 'ready') return;
    if (threadId) void store.openThread(threadId);
    else store.closeThread();
  }, [s.status, threadId, store]);

  // Ouvrir pousse une entrée d'historique (le retour ferme la lecture) ; passer d'un fil à l'autre la remplace.
  const openThread = useCallback((id: string) => navigate(withThread(route, id), { replace: !!threadId, state: { opened: true } }), [route, threadId]);
  const closeThread = useCallback(() => {
    if ((history.state as { opened?: boolean } | null)?.opened) history.back();
    else navigate(withThread(route, undefined), { replace: true });
  }, [route]);

  const act = useCallback(
    async (a: Action, ids: string[]) => {
      if (!ids.length) return;
      if (a.type === 'destroy') {
        setConfirm({ kind: 'destroy', ids });
        return;
      }
      if (isMove(a)) {
        if (threadId && ids.includes(threadId)) closeThread();
        mv.clearChecks(); // les lignes quittent la vue ; étiqueter ou marquer garde la sélection
      }
      try {
        const undo = await store.act(a, ids);
        const msg = toastFor(a, ids.length, labels);
        if (!msg || (isMove(a) && !undo)) return;
        show(msg, undo ? { label: t.toast.undo, run: () => void undo().catch(() => show(t.toast.undoFailed)) } : undefined);
      } catch {
        show(t.toast.failed);
      }
    },
    [threadId, closeThread, mv, store, labels, show],
  );

  const destroy = async (ids: string[]) => {
    setConfirm(null);
    if (threadId && ids.includes(threadId)) closeThread();
    mv.clearChecks();
    try {
      await store.act({ type: 'destroy' }, ids);
      show(t.toast.destroy(ids.length));
    } catch {
      show(t.toast.failed);
    }
  };

  const refresh = async () => {
    setRefreshing(true);
    await store.sync();
    setRefreshing(false);
  };

  const onQuery = (q: string) => {
    if (q.trim()) navigate({ name: 'search', q: q.trim() }, { replace: route.name === 'search' });
    else if (route.name === 'search') navigate({ name: 'folder', folder: 'inbox' });
  };

  const title =
    route.name === 'folder' ? t.folders[route.folder] : route.name === 'label' ? (labels.find((l) => l.id === route.id)?.name ?? '') : route.name === 'search' ? t.list.searchTitle(route.q) : '';
  const sentLike = route.name === 'folder' && (route.folder === 'sent' || route.folder === 'drafts');
  const leadOf = (i: ListItem) => (sentLike ? `${t.list.to} ${(i.to ?? []).map(nameOf).join(', ')}` : nameOf(i.from?.[0]));
  const order = (s.list?.items ?? []).map((i) => i.threadId);
  const onAct = (a: Action, ids: string[]) => void act(a, ids);

  return (
    <div className="app-frame" data-screen="auto">
      <div className={'app' + (threadId ? ' reading' : '') + (touch ? ' touch' : '') + (navOpen ? ' nav-open' : '')}>
        <Sidebar
          user={user}
          mailboxes={s.mailboxes}
          labels={labels}
          route={route}
          open={navOpen}
          loading={s.status !== 'ready'}
          theme={theme}
          onTheme={(v) => {
            applyTheme(v, true);
            setTheme(v);
          }}
          onNavigate={(r) => {
            setNavOpen(false);
            navigate(r);
          }}
          onClose={() => setNavOpen(false)}
          onLogout={() => setConfirm({ kind: 'logout' })}
        />
        <MailList
          title={title}
          list={s.list}
          booting={s.status === 'idle' || s.status === 'loading'}
          error={s.status === 'error' || s.list?.status === 'error'}
          labels={labels}
          leadOf={leadOf}
          selectedId={threadId}
          checked={mv.checked}
          touch={touch}
          acts={acts}
          user={user}
          query={route.name === 'search' ? route.q : ''}
          chip={mv.chip}
          date={mv.date}
          sort={mv.sort}
          refreshing={refreshing}
          onRetry={() => (s.status === 'error' ? setBoot((b) => b + 1) : void store.retryList())}
          onQuery={onQuery}
          onChip={mv.setChip}
          onDate={mv.setDate}
          onSort={() => mv.setSort((d) => (d === 'desc' ? 'asc' : 'desc'))}
          onRefresh={() => void refresh()}
          onOpen={openThread}
          onMore={() => void store.loadMore()}
          onCheck={(id, range) => mv.toggleCheck(id, order, range)}
          onCheckAll={() => mv.toggleAll(order)}
          onClearChecks={mv.clearChecks}
          onAct={onAct}
          onOpenNav={() => setNavOpen(true)}
        />
        <Reader thread={s.thread} labels={labels} touch={touch} acts={acts} download={client.download} onAct={onAct} onBack={closeThread} />
      </div>
      <div className="toast-wrap" role="status" aria-live="polite">
        {toast && (
          <div className="toast">
            <span className="toast-msg">{toast.msg}</span>
            <button type="button" onClick={() => { toast.action?.run(); dismiss(); }}>
              {toast.action?.label ?? t.toast.ok}
            </button>
          </div>
        )}
      </div>
      {confirm?.kind === 'logout' && (
        <ConfirmModal icon="logout" title={t.logout.title} text={t.logout.text} cancel={t.logout.cancel} confirm={t.logout.confirm} onCancel={() => setConfirm(null)} onConfirm={() => { setConfirm(null); onLogout(); }} />
      )}
      {confirm?.kind === 'destroy' && (
        <ConfirmModal icon="trash2" title={t.destroy.title(confirm.ids.length)} text={t.destroy.text} cancel={t.destroy.cancel} confirm={t.destroy.confirm} onCancel={() => setConfirm(null)} onConfirm={() => void destroy(confirm.ids)} />
      )}
    </div>
  );
}
```

`web/src/app/App.tsx` : remplacer l'import `Inbox` par `import { MailApp } from './MailApp';` et le rendu par :

```tsx
  return authenticated ? <MailApp client={client} store={store} onLogout={auth.logout} /> : <Login auth={auth} />;
```

Supprimer `web/src/ui/Inbox.tsx` (`git rm web/src/ui/Inbox.tsx`).

- [ ] **Step 12: Styles**

Ajouter en fin de `web/src/mail.css` :

```css
/* ===== Plan 4a : structure ===== */
.list-toolbar h1.title { margin: 0; }
.thread-subject { margin: 0; }
.account .acct-caret { color: var(--muted); transition: transform .15s; }
.account .acct-caret.up { transform: rotate(180deg); }
.pop-scrim { position: fixed; inset: 0; z-index: 55; }
.pop-check { margin-left: auto; color: var(--accent); }
.search .search-ico { color: var(--muted); }
.search .search-x { min-width: 24px; height: 24px; }
.date-custom .dc-head { display: flex; align-items: center; }
.empty .btn-soft { margin-top: 10px; }
.rail-top .unread-dot { pointer-events: none; } /* sinon elle capte le clic de la case « Sélectionner » posée dessus */
```

- [ ] **Step 13: Vérifier**

Run: `cd web && npm run build && npm test`
Expected: build OK ; suite verte.

Run: `bash tests/e2e-web.sh`
Expected: PASS (9 tests : 5 connexion, 2 push, 2 liste).

- [ ] **Step 14: Commit**

```bash
git add -A web/src web/e2e
git commit -m "feat(web): barre latérale, liste des conversations, recherche, filtres, toasts avec annulation ; fin de la vue provisoire"
```

---

### Task 6: Lecteur — conversation, messages, source ; retour mobile

**Files:**
- Modify (réécriture): `web/src/ui/Reader.tsx`
- Modify: `web/src/mail.css`
- Create: `web/e2e/reader.spec.ts`

**Interfaces:**
- Consumes : `ReaderProps` (tâche 5, inchangée) ; `MessageBody`, `saveBlob`, `Download` (tâche 4) ; `Popover`, `Sheet`, `below`, `Point` (tâche 5) ; `useFocusTrap` ; `fullDate`.
- Produces : lecteur complet. Sélecteurs Playwright : titre `heading` = objet du fil ; un `article` par message ; iframe `title="Contenu du message"` ; bouton « Afficher les images » ; bouton « Plus d’actions » → « Marquer comme non lu », « Télécharger le message (.eml) », « Afficher l’original » ; bouton « Retour ».

- [ ] **Step 1: Scénarios Playwright (rouges)**

`web/e2e/reader.spec.ts` :

```ts
import { expect, test } from '@playwright/test';
import { emailsBySubject, env, expectInbox, messages, row, sendMail, signIn } from './helpers';

test.beforeEach(async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
});

test('mail HTML : assaini, images distantes bloquées puis affichées sur demande', async ({ page }) => {
  const subject = `html ${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), subject, {
    html: '<p>Bonjour <b>lecteur</b></p><img alt="distante" src="https://example.com/x.png"><script>parent.document.title="pwned"</script><a href="javascript:alert(1)">piège</a>',
  });
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  await row(page, subject).click();
  await expect(page.getByRole('heading', { name: subject })).toBeVisible();
  const frame = page.frameLocator('iframe[title="Contenu du message"]');
  await expect(frame.getByText('lecteur')).toBeVisible();
  await expect(frame.locator('script')).toHaveCount(0);
  await expect(frame.locator('img[alt="distante"]')).not.toHaveAttribute('src', /.+/);
  await expect(frame.locator('a', { hasText: 'piège' })).not.toHaveAttribute('href', /javascript/);
  expect(await page.title()).not.toBe('pwned');
  await page.getByRole('button', { name: 'Afficher les images' }).click();
  await expect(frame.locator('img[alt="distante"]')).toHaveAttribute('src', 'https://example.com/x.png');
});

test('fil de deux messages : lu à l’ouverture, puis marqué non lu', async ({ page }) => {
  const id = `fil-${Date.now()}`;
  const subject = `fil ${id}`;
  sendMail(env('E2E_ALICE_EMAIL'), subject, { messageId: `${id}@e2e.test` });
  // la réponse n'est rattachée au fil que si le message parent est déjà livré
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  sendMail(env('E2E_ALICE_EMAIL'), `Re: ${subject}`, { inReplyTo: `${id}@e2e.test` });
  const r = row(page, subject);
  await expect(r).toContainText('· 2', { timeout: 20_000 });
  await r.click();
  await expect(page.getByText('2 messages')).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(2);
  await expect.poll(async () => (await emailsBySubject(subject)).every((e) => e.keywords.$seen)).toBe(true);
  await page.getByRole('button', { name: 'Plus d’actions' }).click();
  await page.getByRole('button', { name: 'Marquer comme non lu' }).click();
  await expect(page.getByRole('article')).toHaveCount(0);
  await expect.poll(async () => (await emailsBySubject(subject)).some((e) => !e.keywords.$seen)).toBe(true);
});

test.describe('mobile 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('le retour navigateur ferme la lecture (spec §8.2 scénario 5)', async ({ page }) => {
    const subject = `mobile ${Date.now()}`;
    sendMail(env('E2E_ALICE_EMAIL'), subject);
    await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
    await row(page, subject).click();
    await expect(page.getByRole('heading', { name: subject })).toBeVisible();
    await expect(messages(page)).toBeHidden();
    await page.goBack();
    await expect(messages(page)).toBeVisible();
    await expect(page.getByRole('heading', { name: subject })).toBeHidden();
    await expect(page).not.toHaveURL(/\/mail\/inbox\/.+/);
  });
});
```

Run: `bash tests/e2e-web.sh`
Expected: FAIL (le lecteur n'affiche que son état vide).

- [ ] **Step 2: `web/src/ui/Reader.tsx`**

Remplacer le fichier par :

```tsx
// Lecteur de conversation (portage de design/mail-views.jsx : Reader, MessageItem, OriginalModal, ReaderSkeleton).
import { useEffect, useRef, useState } from 'react';
import type { ViewActions } from '../app/actions';
import { fullDate } from '../app/format';
import { useFocusTrap } from '../app/useFocusTrap';
import type { Action, Address, FullEmail } from '../jmap/mail';
import type { ThreadState } from '../jmap/store';
import { t } from '../strings';
import { Avatar, Tag, colorFor, nameOf, type Label } from './bits';
import { Icon } from './icons';
import { MessageBody, saveBlob, type Download } from './MessageBody';
import { Popover, Sheet, below, type Point } from './Popover';

export interface ReaderProps {
  thread: ThreadState | null;
  labels: Label[];
  touch: boolean;
  acts: ViewActions;
  download: Download;
  onAct: (a: Action, threadIds: string[]) => void;
  onBack: () => void;
}

const fileName = (subject: string | null) =>
  `${(subject || 'message').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'message'}.eml`;
const addrs = (list: Address[] | null) => (list ?? []).map((a) => (a.name ? `${a.name} <${a.email}>` : a.email)).join(', ');

function ReaderSkeleton() {
  return (
    <div className="sk-reader" role="status" aria-label={t.reader.loading}>
      <div className="msg sk-msg">
        <div className="sk-msg-head">
          <span className="sk sk-av" />
          <div className="sk-msg-who">
            <span className="sk" style={{ width: '38%', height: 11 }} />
            <span className="sk sk-soft" style={{ width: '24%', height: 9 }} />
          </div>
          <span className="sk" style={{ width: 40, height: 9 }} />
        </div>
        <div className="sk-msg-body">
          {[96, 88, 92, 54].map((w, i) => <span key={i} className="sk" style={{ width: `${w}%` }} />)}
        </div>
      </div>
    </div>
  );
}

function Recipients({ k, list }: { k: string; list: Address[] | null }) {
  if (!list?.length) return null;
  return (
    <div className="recip-row">
      <span className="rk">{k}</span>
      <span className="rv">
        {list.map((r, i) => (
          <span key={i} className="recip-chip">
            {nameOf(r)}
            {r.name ? <span className="rem">{r.email}</span> : null}
          </span>
        ))}
      </span>
    </div>
  );
}

function MessageItem({ email, defaultOpen, download, remote, onRemote }: { email: FullEmail; defaultOpen: boolean; download: Download; remote: boolean; onRemote: () => void }) {
  const [open, setOpen] = useState(defaultOpen);
  const [details, setDetails] = useState(false);
  const from = email.from?.[0];
  const recips = [...(email.to ?? []), ...(email.cc ?? [])];
  const summary = recips.slice(0, 2).map(nameOf).join(', ') + (recips.length > 2 ? ` +${recips.length - 2}` : '');
  const toggle = () => setOpen((o) => !o);
  return (
    <article className={'msg' + (open ? '' : ' collapsed')} aria-label={nameOf(from)}>
      <div
        className="msg-head"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={toggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggle();
          }
        }}
      >
        <Avatar name={nameOf(from)} color={colorFor(from?.email ?? '')} />
        <div className="who">
          <div className="nm">
            {nameOf(from)} <span>{open && from?.name ? from.email : ''}</span>
          </div>
          {open ? (
            <div className="to-wrap">
              <button type="button" className="to to-toggle" aria-expanded={details} onKeyDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); setDetails((d) => !d); }}>
                {t.reader.to} {summary}
                <Icon name="chevDown" size={13} className={'recip-caret' + (details ? ' up' : '')} />
              </button>
              {details && (
                <div className="recip-detail" onClick={(e) => e.stopPropagation()}>
                  <Recipients k={t.reader.from} list={email.from} />
                  <Recipients k={t.reader.toFull} list={email.to} />
                  <Recipients k={t.reader.cc} list={email.cc} />
                </div>
              )}
            </div>
          ) : (
            <div className="preview">{email.preview}</div>
          )}
        </div>
        <time className="when" dateTime={email.receivedAt}>{fullDate(email.receivedAt)}</time>
      </div>
      {open && (
        <div className="msg-body">
          <MessageBody email={email} download={download} allowRemote={remote} onAllowRemote={onRemote} />
        </div>
      )}
    </article>
  );
}

function OriginalModal({ email, download, onClose }: { email: FullEmail; download: Download; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose);
  const [raw, setRaw] = useState<string | null>(null);
  const file = fileName(email.subject);
  useEffect(() => {
    let alive = true;
    download(email.blobId, file, 'message/rfc822')
      .then((b) => b.text())
      .then((s) => alive && setRaw(s), () => alive && setRaw(''));
    return () => {
      alive = false;
    };
  }, [email.blobId, file, download]);
  return (
    <div className="modal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className="modal orig-modal" role="dialog" aria-modal="true" aria-label={t.reader.originalTitle}>
        <div className="orig-head">
          <div className="orig-t">
            <Icon name="code" size={18} />
            <b>{t.reader.originalTitle}</b>
          </div>
          <button type="button" className="icon-btn" aria-label={t.reader.close} onClick={onClose}>
            <Icon name="x" size={18} />
          </button>
        </div>
        <div className="orig-body scroll">
          <dl className="orig-meta">
            <dt>{t.reader.msgId}</dt>
            <dd className="mono">{email.messageId?.[0] ?? ''}</dd>
            <dt>{t.reader.date}</dt>
            <dd>{fullDate(email.sentAt ?? email.receivedAt)}</dd>
            <dt>{t.reader.from}</dt>
            <dd>{addrs(email.from)}</dd>
            <dt>{t.reader.toFull}</dt>
            <dd>{addrs(email.to)}</dd>
            <dt>{t.reader.subject}</dt>
            <dd>{email.subject}</dd>
          </dl>
          <pre className="orig-raw">{raw ?? t.reader.loading}</pre>
        </div>
        <div className="modal-actions orig-actions">
          <button type="button" className="btn-soft" disabled={!raw} onClick={() => void navigator.clipboard?.writeText(raw ?? '')}>
            <Icon name="copy" size={15} /> {t.reader.copy}
          </button>
          <button type="button" className="btn-soft" disabled={!raw} onClick={() => saveBlob(new Blob([raw ?? ''], { type: 'message/rfc822' }), file)}>
            <Icon name="download" size={15} /> {t.reader.downloadEml}
          </button>
          <span className="set-top-sp" />
          <button type="button" className="btn-primary" onClick={onClose}>{t.reader.close}</button>
        </div>
      </div>
    </div>
  );
}

export function Reader({ thread, labels, touch, acts, download, onAct, onBack }: ReaderProps) {
  const [menu, setMenu] = useState<Point | null>(null);
  const [orig, setOrig] = useState(false);
  const [remote, setRemote] = useState(false); // « Afficher les images » vaut pour le fil ouvert
  const moreBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setMenu(null);
    setOrig(false);
    setRemote(false);
  }, [thread?.id]);

  if (!thread) {
    return (
      <section className="reader">
        <div className="empty">
          <div>
            <div className="glyph"><Icon name="mailOpen" size={28} /></div>
            <h3>{t.reader.empty}</h3>
            <p>{t.reader.emptyHint}</p>
          </div>
        </div>
      </section>
    );
  }

  const emails = thread.emails;
  const last: FullEmail | undefined = emails[emails.length - 1];
  const ids = [thread.id];
  const flagged = emails.some((e) => e.keywords.$flagged);
  const pinned = emails.some((e) => e.keywords.$pinned);
  const tags = labels.filter((l) => emails.some((e) => e.mailboxIds[l.id]));
  const spam = acts.spam;
  const close = () => setMenu(null);
  const items = last && (
    <>
      <button type="button" className="pop-item" onClick={() => { close(); onAct({ type: 'seen', on: false }, ids); onBack(); }}>
        <Icon name="mail" size={16} className="ico" /> {t.act.unread}
      </button>
      <div className="um-sep" />
      <button type="button" className="pop-item" onClick={() => { close(); const f = fileName(last.subject); void download(last.blobId, f, 'message/rfc822').then((b) => saveBlob(b, f), () => undefined); }}>
        <Icon name="download" size={16} className="ico" /> {t.reader.downloadEml}
      </button>
      <button type="button" className="pop-item" onClick={() => { close(); setOrig(true); }}>
        <Icon name="code" size={16} className="ico" /> {t.reader.original}
      </button>
    </>
  );

  return (
    <section className="reader" aria-label={last?.subject || t.reader.loading}>
      <div className="reader-bar">
        <button type="button" className="icon-btn sm" aria-label={t.reader.back} onClick={onBack}>
          <Icon name="chevLeft" size={18} />
        </button>
        <button type="button" className="icon-btn sm act-pos" aria-label={acts.primary.label} onClick={() => onAct(acts.primary.a, ids)}>
          <Icon name={acts.primary.icon} size={17} />
        </button>
        <button type="button" className="icon-btn sm act-danger" aria-label={acts.del.label} onClick={() => onAct(acts.del.a, ids)}>
          <Icon name="trash2" size={17} />
        </button>
        {spam && (
          <button type="button" className="icon-btn sm act-danger" aria-label={spam.label} onClick={() => onAct(spam.a, ids)}>
            <Icon name="spam" size={17} />
          </button>
        )}
        <span className="sp" />
        <button type="button" className={'icon-btn sm act-pin' + (pinned ? ' on' : '')} aria-label={pinned ? t.act.unpin : t.act.pin} aria-pressed={pinned} onClick={() => onAct({ type: 'pin', on: !pinned }, ids)}>
          <Icon name={pinned ? 'pinOff' : 'pin'} size={17} />
        </button>
        <button type="button" className={'icon-btn sm act-star' + (flagged ? ' on' : '')} aria-label={flagged ? t.act.unstar : t.act.star} aria-pressed={flagged} onClick={() => onAct({ type: 'flag', on: !flagged }, ids)}>
          <Icon name={flagged ? 'star-fill' : 'star'} size={17} />
        </button>
        <button ref={moreBtn} type="button" className={'icon-btn sm' + (menu ? ' on-soft' : '')} aria-label={t.reader.more} aria-haspopup="dialog" aria-expanded={!!menu} onClick={() => setMenu(menu ? null : below(moreBtn.current!, 240, 'right'))}>
          <Icon name="moreV" size={17} />
        </button>
      </div>

      <div className="reader-scroll scroll">
        <div className="reader-inner">
          {thread.status === 'loading' ? (
            <ReaderSkeleton />
          ) : thread.status === 'error' || !last ? (
            <div className="empty">
              <div>
                <h3>{t.reader.notFound}</h3>
              </div>
            </div>
          ) : (
            <>
              <div className="thread-head">
                <h1 className="thread-subject">{last.subject || t.list.noSubject}</h1>
                <div className="thread-meta">
                  {tags.map((l) => <Tag key={l.id} label={l} />)}
                  <span className="thread-n">{t.reader.count(emails.length)}</span>
                </div>
              </div>
              <div className="rows-in">
                {emails.map((e, i) => (
                  <MessageItem key={e.id} email={e} defaultOpen={i === emails.length - 1 || !e.keywords.$seen} download={download} remote={remote} onRemote={() => setRemote(true)} />
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {menu && items && (touch ? (
        <Sheet title={t.reader.more} onClose={close}>{items}</Sheet>
      ) : (
        <Popover at={menu} width={240} onClose={close}>{items}</Popover>
      ))}
      {orig && last && <OriginalModal email={last} download={download} onClose={() => setOrig(false)} />}
    </section>
  );
}
```

- [ ] **Step 3: Styles**

Ajouter en fin de `web/src/mail.css` :

```css
/* ===== Plan 4a : lecteur ===== */
.thread-meta .thread-n { margin-left: auto; color: var(--muted); font-size: 12px; }
.recip-caret { transition: transform .15s; }
.recip-caret.up { transform: rotate(180deg); }
.msg-head:focus-visible { outline-offset: -2px; }
```

- [ ] **Step 4: Vérifier**

Run: `cd web && npm run build && npm test`
Expected: build OK ; suite verte.

Run: `bash tests/e2e-web.sh`
Expected: PASS (12 tests).

- [ ] **Step 5: Commit**

```bash
git add web/src/ui/Reader.tsx web/src/mail.css web/e2e/reader.spec.ts
git commit -m "feat(web): lecteur — fil de messages, HTML assaini, images sur demande, source, non lu ; retour mobile"
```

---

### Task 7: Étiquettes, menu contextuel, gestes tactiles, sélection multiple

**Files:**
- Create: `web/src/ui/LabelMenu.tsx`, `web/src/ui/RowMenu.tsx`, `web/src/ui/useSwipe.ts`, `web/e2e/labels.spec.ts`
- Modify: `web/src/ui/MailList.tsx`, `web/src/ui/Reader.tsx`, `web/src/app/MailApp.tsx`, `web/src/mail.css`

**Interfaces:**
- Consumes : `Label`, `PALETTE` (tâche 5) ; `Popover`, `Sheet`, `below`, `Point` (tâche 5) ; `store.createLabel` (tâche 3) ; `saveLabelColor` (tâche 5).
- Produces :
  - `<LabelMenu labels active onToggle(id, on) onCreate(name, color)>`.
  - `<RowMenu item labels acts touch at onClose onOpen onSelect onAct onCreateLabel>`.
  - `useSwipe({enabled, onRight, onLeft, onLongPress}) → {dx, snap, consumed, handlers}`, `SWIPE_TRIGGER` (= 84).
  - Nouvelles props : `MailListProps.onMenu(threadId, at)`, `MailListProps.onCreateLabel(name, color, threadIds)`, `ReaderProps.onCreateLabel(name, color, threadIds)`.
  - Sélecteurs Playwright : bouton « Ajouter une étiquette » (lecteur), « Nouvelle étiquette », champ « Nom de l’étiquette », bouton « Créer » ; navigation « Étiquettes » ; case « Sélectionner » d'une ligne ; `toolbar` « Actions sur la sélection » ; menu contextuel (`dialog`) ; « Supprimer définitivement » + `alertdialog`.

- [ ] **Step 1: Scénarios Playwright (rouges)**

`web/e2e/labels.spec.ts` :

```ts
import { expect, test } from '@playwright/test';
import { emailsBySubject, env, expectInbox, jmap, roleId, row, sendMail, signIn } from './helpers';

const alice = () => env('E2E_ALICE_EMAIL');

test.beforeEach(async ({ page }) => {
  await signIn(page, alice(), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
});

test('étiqueter un fil de deux messages : les deux emails reçoivent l’étiquette (spec §8.2 scénario 4)', async ({ page }) => {
  const id = `etq-${Date.now()}`;
  const subject = `étiquette ${id}`;
  const name = `Projet ${id}`;
  sendMail(alice(), subject, { messageId: `${id}@e2e.test` });
  // la réponse n'est rattachée au fil que si le message parent est déjà livré
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  sendMail(alice(), `Re: ${subject}`, { inReplyTo: `${id}@e2e.test` });
  const r = row(page, subject);
  await expect(r).toContainText('· 2', { timeout: 20_000 });
  await r.click();
  await page.getByRole('button', { name: 'Ajouter une étiquette' }).click();
  await page.getByRole('button', { name: 'Nouvelle étiquette' }).click();
  await page.getByLabel('Nom de l’étiquette').fill(name);
  await page.getByRole('button', { name: 'Créer' }).click();
  await expect(page.getByRole('navigation', { name: 'Étiquettes' }).getByRole('button', { name })).toBeVisible();
  await expect.poll(async () => {
    const label = (await jmap([['Mailbox/query', { filter: { name } }, 'q']]))[0][1].ids[0];
    const emails = await emailsBySubject(subject);
    return !!label && emails.length === 2 && emails.every((e) => e.mailboxIds[label]);
  }).toBe(true);
});

test('sélection multiple : archiver deux conversations', async ({ page }) => {
  const a = `lot-a ${Date.now()}`;
  const b = `lot-b ${Date.now()}`;
  // envois espacés : deux soumissions coup sur coup ne sont pas livrées dans le délai du test
  sendMail(alice(), a);
  await expect(row(page, a)).toBeVisible({ timeout: 15_000 });
  sendMail(alice(), b);
  await expect(row(page, b)).toBeVisible({ timeout: 15_000 });
  await row(page, a).hover();
  await row(page, a).getByRole('button', { name: 'Sélectionner' }).click();
  await row(page, b).click(); // en mode sélection, un clic coche la ligne
  const bar = page.getByRole('toolbar', { name: 'Actions sur la sélection' });
  await expect(bar).toContainText('2 sélectionnés');
  await bar.getByRole('button', { name: 'Archiver' }).click();
  await expect(row(page, a)).toHaveCount(0);
  await expect(row(page, b)).toHaveCount(0);
  const archive = await roleId('archive');
  await expect.poll(async () => [...(await emailsBySubject(a)), ...(await emailsBySubject(b))].every((e) => !!archive && e.mailboxIds[archive])).toBe(true);
});

test('menu contextuel : mettre en favori', async ({ page }) => {
  const subject = `contexte ${Date.now()}`;
  sendMail(alice(), subject);
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  await row(page, subject).click({ button: 'right' });
  await page.getByRole('dialog').getByRole('button', { name: 'Mettre en favori' }).click();
  await expect.poll(async () => (await emailsBySubject(subject))[0]?.keywords.$flagged ?? false).toBe(true);
});

test('corbeille : suppression définitive après confirmation', async ({ page }) => {
  const subject = `définitif ${Date.now()}`;
  sendMail(alice(), subject);
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  await row(page, subject).hover();
  await row(page, subject).getByRole('button', { name: 'Supprimer' }).click();
  await page.getByRole('navigation', { name: 'Dossiers' }).getByRole('button', { name: 'Corbeille' }).click();
  await expect(page.getByRole('heading', { name: 'Corbeille' })).toBeVisible();
  await row(page, subject).hover();
  await row(page, subject).getByRole('button', { name: 'Supprimer définitivement' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(row(page, subject)).toHaveCount(0);
  await expect.poll(async () => (await emailsBySubject(subject)).length).toBe(0);
});
```

Run: `bash tests/e2e-web.sh`
Expected: FAIL (pas de bouton « Ajouter une étiquette », pas de menu contextuel ; la sélection et la corbeille passent déjà).

- [ ] **Step 2: `ui/LabelMenu.tsx`**

```tsx
// Menu d'étiquettes (portage de design/mail-views.jsx : LabelMenu) : appliquer, retirer, créer.
import { useEffect, useRef, useState } from 'react';
import { t } from '../strings';
import { PALETTE, type Label } from './bits';
import { Icon } from './icons';

export function LabelMenu({ labels, active, onToggle, onCreate }: { labels: Label[]; active: string[]; onToggle: (id: string, on: boolean) => void; onCreate: (name: string, color: string) => void }) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState(PALETTE[0]);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (creating) input.current?.focus();
  }, [creating]);
  const submit = () => {
    const n = name.trim();
    if (!n) return;
    onCreate(n, color);
    setName('');
    setCreating(false);
  };
  return (
    <div className="label-menu" onClick={(e) => e.stopPropagation()}>
      <div className="label-list scroll">
        {labels.map((l) => {
          const on = active.includes(l.id);
          return (
            <button key={l.id} type="button" className="pop-item" aria-pressed={on} onClick={() => onToggle(l.id, !on)}>
              <span className="dot lm-dot" style={{ background: l.color }} />
              {l.name}
              {on && <Icon name="check" size={16} className="pop-check" />}
            </button>
          );
        })}
      </div>
      <div className="um-sep" />
      {creating ? (
        <div className="label-create">
          <input
            ref={input}
            value={name}
            aria-label={t.labels.name}
            placeholder={t.labels.name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit();
              if (e.key === 'Escape') {
                e.stopPropagation();
                setCreating(false);
              }
            }}
          />
          <div className="swatches">
            {PALETTE.map((c) => (
              <button key={c} type="button" className={'sw' + (color === c ? ' on' : '')} style={{ background: c }} aria-label={t.labels.color(c)} aria-pressed={color === c} onClick={() => setColor(c)} />
            ))}
          </div>
          <div className="lc-foot">
            <button type="button" className="btn-primary lc-create" disabled={!name.trim()} onClick={submit}>{t.labels.createBtn}</button>
            <button type="button" className="icon-btn sm" onClick={() => { setCreating(false); setName(''); }}>{t.labels.cancel}</button>
          </div>
        </div>
      ) : (
        <button type="button" className="pop-item create" onClick={() => setCreating(true)}>
          <Icon name="plus" size={16} className="ico" /> {t.labels.create}
        </button>
      )}
    </div>
  );
}
```

- [ ] **Step 3: `ui/RowMenu.tsx`**

```tsx
// Menu d'une conversation (portage de design/mail-app.jsx : clic droit, appui long, bouton « Étiqueter »).
import { useState } from 'react';
import type { ViewActions } from '../app/actions';
import type { Action, ListItem } from '../jmap/mail';
import { t } from '../strings';
import type { Label } from './bits';
import { Icon } from './icons';
import { LabelMenu } from './LabelMenu';
import { Popover, Sheet, type Point } from './Popover';

export function RowMenu({ item, labels, acts, touch, at, onClose, onOpen, onSelect, onAct, onCreateLabel }: {
  item: ListItem;
  labels: Label[];
  acts: ViewActions;
  touch: boolean;
  at: Point;
  onClose: () => void;
  onOpen: (threadId: string) => void;
  onSelect: (threadId: string) => void;
  onAct: (a: Action, threadIds: string[]) => void;
  onCreateLabel: (name: string, color: string, threadIds: string[]) => void;
}) {
  const [tab, setTab] = useState<'actions' | 'labels'>('actions');
  const ids = [item.threadId];
  const flagged = !!item.keywords.$flagged;
  const active = labels.filter((l) => item.mailboxIds[l.id]).map((l) => l.id);
  const run = (f: () => void) => () => {
    f();
    onClose();
  };
  const labelMenu = <LabelMenu labels={labels} active={active} onToggle={(id, on) => onAct({ type: 'label', id, on }, ids)} onCreate={(n, c) => onCreateLabel(n, c, ids)} />;
  const actions = (
    <>
      <button type="button" className="pop-item" onClick={run(() => onOpen(item.threadId))}>
        <Icon name="mailOpen" size={16} className="ico" /> {t.act.open}
      </button>
      <button type="button" className="pop-item" onClick={run(() => onSelect(item.threadId))}>
        <Icon name="check" size={16} className="ico" /> {t.act.select}
      </button>
      <button type="button" className="pop-item" onClick={run(() => onAct({ type: 'flag', on: !flagged }, ids))}>
        <Icon name={flagged ? 'star-fill' : 'star'} size={16} className="ico" /> {flagged ? t.act.unstar : t.act.star}
      </button>
      <button type="button" className="pop-item" onClick={run(() => onAct(acts.primary.a, ids))}>
        <Icon name={acts.primary.icon} size={16} className="ico" /> {acts.primary.label}
      </button>
      {touch ? (
        <button type="button" className="pop-item sheet-nav" onClick={() => setTab('labels')}>
          <Icon name="tag" size={16} className="ico" /> {t.act.label}
          <span className="sheet-nav-end">
            {active.length > 0 && <span className="sheet-nav-val">{active.length}</span>}
            <Icon name="chevRight" size={17} className="sheet-nav-caret" />
          </span>
        </button>
      ) : (
        <>
          <div className="um-sep" />
          <div className="ph">{t.labels.apply}</div>
          {labelMenu}
        </>
      )}
      <div className="um-sep" />
      <button type="button" className="pop-item danger" onClick={run(() => onAct(acts.del.a, ids))}>
        <Icon name="trash2" size={16} className="ico" /> {acts.del.label}
      </button>
    </>
  );
  if (touch) {
    return (
      <Sheet title={tab === 'labels' ? t.act.label : item.subject || t.list.noSubject} onClose={onClose}>
        {tab === 'labels' ? labelMenu : actions}
      </Sheet>
    );
  }
  return (
    <Popover at={at} width={248} onClose={onClose}>
      {actions}
    </Popover>
  );
}
```

- [ ] **Step 4: `ui/useSwipe.ts`**

```ts
// Gestes tactiles (portage de design/mail-views.jsx : useSwipe) : glisser → action principale, glisser ← suppression, appui long → menu.
import { useEffect, useRef, useState, type PointerEvent } from 'react';

export const SWIPE_TRIGGER = 84; // px à dépasser pour déclencher l'action

export function useSwipe({ enabled, onRight, onLeft, onLongPress }: { enabled: boolean; onRight: () => void; onLeft: () => void; onLongPress: (x: number, y: number) => void }) {
  const [dx, setDx] = useState(0);
  const [snap, setSnap] = useState(false);
  const st = useRef<{ id: number | null; x0: number; y0: number; dir: null | 'h' | 'v' | 'lp' }>({ id: null, x0: 0, y0: 0, dir: null });
  const dxRef = useRef(0);
  const lp = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const consumed = useRef(false); // le clic qui suit un geste ne doit pas ouvrir la conversation
  const set = (v: number) => {
    dxRef.current = v;
    setDx(v);
  };
  const clearLP = () => clearTimeout(lp.current);
  useEffect(() => clearLP, []);

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (!enabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const s = st.current;
    Object.assign(s, { id: e.pointerId, x0: e.clientX, y0: e.clientY, dir: null });
    consumed.current = false;
    setSnap(false);
    clearLP();
    lp.current = setTimeout(() => {
      if (s.dir !== null) return;
      s.dir = 'lp';
      consumed.current = true;
      navigator.vibrate?.(12);
      onLongPress(s.x0, s.y0);
    }, 460);
  };

  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const s = st.current;
    if (!enabled || s.id === null || e.pointerId !== s.id || s.dir === 'lp' || s.dir === 'v') return;
    const ax = e.clientX - s.x0;
    const ay = e.clientY - s.y0;
    if (s.dir === null) {
      if (Math.abs(ax) > 9 && Math.abs(ax) > Math.abs(ay)) {
        s.dir = 'h';
        clearLP();
        e.currentTarget.setPointerCapture?.(s.id);
      } else if (Math.abs(ay) > 9) {
        s.dir = 'v';
        clearLP();
        return;
      } else return;
    }
    const max = 150;
    set(Math.abs(ax) > max ? Math.sign(ax) * (max + (Math.abs(ax) - max) * 0.22) : ax);
  };

  const end = () => {
    const s = st.current;
    if (!enabled || s.id === null) return;
    clearLP();
    const horizontal = s.dir === 'h';
    s.id = null;
    s.dir = null;
    if (!horizontal) return;
    consumed.current = true;
    setSnap(true);
    const v = dxRef.current;
    if (v > SWIPE_TRIGGER) {
      set(480);
      setTimeout(onRight, 190);
    } else if (v < -SWIPE_TRIGGER) {
      set(-480);
      setTimeout(onLeft, 190);
    } else set(0);
  };

  return { dx, snap, consumed, handlers: { onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end } };
}
```

- [ ] **Step 5: `ui/MailList.tsx` — menu, gestes, étiquetage groupé, astuce**

1. Imports : ajouter `import { LabelMenu } from './LabelMenu';`, `import { Popover, below, type Point } from './Popover';`, `import { SWIPE_TRIGGER, useSwipe } from './useSwipe';`.
2. `RowProps` : ajouter `touch: boolean;` et `onMenu: (threadId: string, at: Point) => void;`.
3. Dans `Row`, après `const ids = [item.threadId];` :

```tsx
  const sw = useSwipe({
    enabled: touch,
    onRight: () => onAct(acts.primary.a, ids),
    onLeft: () => onAct(acts.del.a, ids),
    onLongPress: (x, y) => onMenu(item.threadId, { x, y }),
  });
```

   et au début de `click` : `if (sw.consumed.current) { sw.consumed.current = false; return; }`.
4. Sur la `div` `role="option"` : ajouter `{...sw.handlers}` et `onContextMenu={(e) => { e.preventDefault(); if (!touch) onMenu(item.threadId, { x: e.clientX, y: e.clientY }); }}`. Juste avant `<div className="row-fg">`, insérer :

```tsx
      {touch && (
        <>
          <div className={'row-swipe-bg arch' + (sw.dx > 0 ? ' live' : '') + (sw.dx > SWIPE_TRIGGER ? ' armed' : '')} aria-hidden="true">
            <Icon name={acts.primary.icon} size={19} />
            <span>{acts.primary.label}</span>
          </div>
          <div className={'row-swipe-bg del' + (sw.dx < 0 ? ' live' : '') + (sw.dx < -SWIPE_TRIGGER ? ' armed' : '')} aria-hidden="true">
            <span>{acts.del.label}</span>
            <Icon name="trash2" size={19} />
          </div>
        </>
      )}
```

   et remplacer `<div className="row-fg">` par :

```tsx
      <div className="row-fg" style={touch ? { transform: `translateX(${sw.dx}px)`, transition: sw.snap ? 'transform .22s cubic-bezier(.2,.8,.2,1)' : 'none' } : undefined}>
```

5. Dans `row-actions`, entre le bouton principal et le bouton de suppression, ajouter :

```tsx
          <button type="button" tabIndex={-1} className="mini-btn" aria-label={t.act.label} onClick={(e) => onMenu(item.threadId, below(e.currentTarget, 248, 'right'))}>
            <Icon name="tag" size={15} />
          </button>
```

6. `MailListProps` : ajouter `onMenu: (threadId: string, at: Point) => void;` et `onCreateLabel: (name: string, color: string, threadIds: string[]) => void;`. Passer `touch={p.touch}` et `onMenu={p.onMenu}` à chaque `<Row>`.
7. Dans `MailList`, après les autres `useState`/`useRef` :

```tsx
  const [bulkAt, setBulkAt] = useState<Point | null>(null);
  const [hint, setHint] = useState(false);
  useEffect(() => {
    if (!p.touch) return setHint(false);
    try {
      setHint(!localStorage.getItem('stalmail.swipeHint'));
    } catch {
      setHint(false);
    }
  }, [p.touch]);
  const dismissHint = () => {
    setHint(false);
    try {
      localStorage.setItem('stalmail.swipeHint', '1');
    } catch {
      // stockage indisponible : l'astuce reviendra au prochain chargement
    }
  };
```

   et, après la déclaration de `selecting` : `useEffect(() => { if (!selecting) setBulkAt(null); }, [selecting]);` puis `const common = p.labels.filter((l) => picked.length > 0 && picked.every((i) => i.mailboxIds[l.id])).map((l) => l.id);` (après `picked`).
8. Dans la barre de sélection, avant `<div className="sel-sep" />` :

```tsx
              <button type="button" className={'icon-btn sm' + (bulkAt ? ' on-soft' : '')} aria-label={t.act.label} aria-haspopup="dialog" aria-expanded={!!bulkAt} onClick={(e) => setBulkAt(bulkAt ? null : below(e.currentTarget, 234, 'right'))}>
                <Icon name="tag" size={17} />
              </button>
              {bulkAt && (
                <Popover at={bulkAt} title={t.sel.labelTitle(p.checked.size)} width={234} onClose={() => setBulkAt(null)}>
                  <LabelMenu labels={p.labels} active={common} onToggle={(id, on) => p.onAct({ type: 'label', id, on }, sel)} onCreate={(n, c) => p.onCreateLabel(n, c, sel)} />
                </Popover>
              )}
```

9. Juste avant `<div className={'list-rows scroll' …`, insérer l'astuce :

```tsx
      {hint && !selecting && (
        <div className="swipe-hint">
          <span className="sh-seg"><Icon name="archive" size={14} /> {t.swipe.hintArchive}</span>
          <span className="sh-seg">{t.swipe.hintTrash} <Icon name="trash2" size={14} /></span>
          <span className="sh-seg sh-lp">{t.swipe.hintLong}</span>
          <button type="button" className="sh-x" aria-label={t.swipe.hide} onClick={dismissHint}>
            <Icon name="x" size={14} />
          </button>
        </div>
      )}
```

- [ ] **Step 6: `ui/Reader.tsx` — étiquettes du fil**

1. Imports : ajouter `import { LabelMenu } from './LabelMenu';`.
2. `ReaderProps` : ajouter `onCreateLabel: (name: string, color: string, threadIds: string[]) => void;` et le déstructurer dans `Reader`.
3. Dans `Reader`, à côté de `menu` : `const [labelAt, setLabelAt] = useState<Point | null>(null);` ; remettre `setLabelAt(null)` dans l'effet qui suit `thread?.id`.
4. Remplacer `{tags.map((l) => <Tag key={l.id} label={l} />)}` par :

```tsx
                  {tags.map((l) => <Tag key={l.id} label={l} onRemove={(id) => onAct({ type: 'label', id, on: false }, ids)} />)}
                  <button type="button" className="add-label" aria-haspopup="dialog" aria-expanded={!!labelAt} onClick={(e) => setLabelAt(labelAt ? null : below(e.currentTarget, 234))}>
                    <Icon name="tag" size={13} /> {tags.length ? t.reader.label : t.reader.addLabel}
                  </button>
```

5. Avant `{orig && last && …}`, ajouter :

```tsx
      {labelAt && (() => {
        const lm = <LabelMenu labels={labels} active={tags.map((l) => l.id)} onToggle={(id, on) => onAct({ type: 'label', id, on }, ids)} onCreate={(n, c) => onCreateLabel(n, c, ids)} />;
        return touch ? (
          <Sheet title={t.reader.label} sub={last?.subject ?? ''} onClose={() => setLabelAt(null)}>{lm}</Sheet>
        ) : (
          <Popover at={labelAt} title={t.labels.apply} width={234} onClose={() => setLabelAt(null)}>{lm}</Popover>
        );
      })()}
```

- [ ] **Step 7: `app/MailApp.tsx` — menu de ligne, création d'étiquette**

1. Imports : ajouter `import { RowMenu } from '../ui/RowMenu';`, `import type { Point } from '../ui/Popover';` et `saveLabelColor` à l'import de `./labels`.
2. Remplacer `const [colors] = useState(loadLabelColors);` par `const [colors, setColors] = useState(loadLabelColors);` et ajouter `const [rowMenu, setRowMenu] = useState<{ threadId: string; at: Point } | null>(null);`.
3. Après `destroy`, ajouter :

```tsx
  // Étiquette créée depuis un menu : couleur choisie gardée sur cet appareil, appliquée aux fils visés.
  const createLabel = async (name: string, color: string, ids: string[]) => {
    try {
      const id = await store.createLabel(name);
      setColors((c) => saveLabelColor(c, id, color));
      if (ids.length) await store.act({ type: 'label', id, on: true }, ids);
      show(t.toast.labelCreated(name));
    } catch {
      show(t.toast.failed);
    }
  };
  const menuItem = rowMenu ? s.list?.items.find((i) => i.threadId === rowMenu.threadId) : undefined;
```

4. Passer à `<MailList>` : `onMenu={(threadId, at) => setRowMenu({ threadId, at })}` et `onCreateLabel={(n, c, ids) => void createLabel(n, c, ids)}` ; à `<Reader>` : `onCreateLabel={(n, c, ids) => void createLabel(n, c, ids)}`.
5. Après la `div` `.app` (avant la région des toasts), ajouter :

```tsx
      {rowMenu && menuItem && (
        <RowMenu
          item={menuItem}
          labels={labels}
          acts={acts}
          touch={touch}
          at={rowMenu.at}
          onClose={() => setRowMenu(null)}
          onOpen={openThread}
          onSelect={(id) => mv.toggleCheck(id, order, false)}
          onAct={onAct}
          onCreateLabel={(n, c, ids) => void createLabel(n, c, ids)}
        />
      )}
```

- [ ] **Step 8: Styles**

Ajouter en fin de `web/src/mail.css` :

```css
/* ===== Plan 4a : étiquettes ===== */
.label-menu .lm-dot { width: 10px; height: 10px; }
.label-create .lc-create { height: 30px; font-size: 12.5px; }
```

- [ ] **Step 9: Vérifier**

Run: `cd web && npm run build && npm test`
Expected: build OK ; suite verte.

Run: `bash tests/e2e-web.sh`
Expected: PASS (16 tests).

- [ ] **Step 10: Commit**

```bash
git add web/src/ui/LabelMenu.tsx web/src/ui/RowMenu.tsx web/src/ui/useSwipe.ts web/src/ui/MailList.tsx web/src/ui/Reader.tsx web/src/app/MailApp.tsx web/src/mail.css web/e2e/labels.spec.ts
git commit -m "feat(web): étiquettes (création, application, retrait), menu contextuel, gestes tactiles, sélection multiple"
```

---

### Task 8: Clavier et accessibilité

**Files:**
- Create: `web/src/app/useShortcuts.ts`, `web/e2e/keyboard.spec.ts`
- Modify: `web/src/app/MailApp.tsx`, `web/src/mail.css`

**Interfaces:**
- Consumes : `Folder` (tâche 1) ; dans `MailApp` : `openThread`, `closeThread`, `onAct`, `acts`, `mv`, `order`, `s`, `setNavOpen`, `setRowMenu` (tâches 5 et 7).
- Produces : `useShortcuts(handlers)` avec `interface Shortcuts { search(); escape(); go(folder); step(dir); close(); archive(); trash(); star(); select() }`. Raccourcis (design + spec §7.5) : `/` recherche, `Échap` (vide la sélection, ferme menus et tiroir), `g` puis `i` réception · `f` favoris · `e` envoyés · `b` brouillons · `a` archivés · `j` indésirables · `c` corbeille, `j`/`k` conversation suivante/précédente, `u` fermer la lecture, `e` action principale (archiver/restaurer), `#` supprimer, `s` favori, `x` cocher ; `Entrée` ouvre la ligne qui a le focus, `↑`/`↓` déplacent le focus (tâche 5). Inactifs dans un champ de saisie, avec Ctrl/Alt/Méta, ou quand une modale (`aria-modal="true"`) est ouverte. Règle `:focus-visible` globale.

- [ ] **Step 1: Scénario Playwright (rouge)**

`web/e2e/keyboard.spec.ts` :

```ts
import { expect, test } from '@playwright/test';
import { env, expectInbox, row, sendMail, signIn } from './helpers';

test('parcours au clavier seul : j/k, flèches, Entrée, archiver, aller aux archives, recherche (spec §8.2 scénario 6)', async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  const a = `clavier-a ${Date.now()}`;
  const b = `clavier-b ${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), a);
  await expect(row(page, a)).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1_100); // receivedAt est à la seconde : b doit être strictement plus récent que a
  sendMail(env('E2E_ALICE_EMAIL'), b);
  await expect(row(page, b)).toBeVisible({ timeout: 15_000 });

  await page.keyboard.press('j'); // le plus récent en premier
  await expect(page.getByRole('heading', { name: b })).toBeVisible();
  await page.keyboard.press('j');
  await expect(page.getByRole('heading', { name: a })).toBeVisible();
  await page.keyboard.press('k');
  await expect(page.getByRole('heading', { name: b })).toBeVisible();
  await expect(row(page, b)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(row(page, a)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: a })).toBeVisible();

  await page.keyboard.press('e');
  await expect(row(page, a)).toHaveCount(0);
  await expect(page.getByRole('status').getByText('Conversation archivée')).toBeVisible();

  await page.keyboard.press('g');
  await page.keyboard.press('a');
  await expect(page.getByRole('heading', { name: 'Archivés' })).toBeVisible();
  await expect(row(page, a)).toBeVisible();

  await page.keyboard.press('/');
  await expect(page.getByLabel('Rechercher dans les messages')).toBeFocused();
});
```

Run: `bash tests/e2e-web.sh`
Expected: FAIL (`j` n'ouvre rien).

- [ ] **Step 2: `web/src/app/useShortcuts.ts`**

```ts
// Raccourcis clavier du design (spec §7.5) : inactifs dans un champ, avec un modificateur ou sous une modale.
import { useEffect, useRef } from 'react';
import type { Folder } from './route';

export interface Shortcuts {
  search(): void;
  escape(): void;
  go(folder: Folder): void;
  step(dir: 1 | -1): void;
  close(): void;
  archive(): void;
  trash(): void;
  star(): void;
  select(): void;
}

const GO: Record<string, Folder> = { i: 'inbox', f: 'starred', e: 'sent', b: 'drafts', a: 'archive', j: 'junk', c: 'trash' };

export function useShortcuts(handlers: Shortcuts) {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    let awaitingG = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const inField = () => {
      const el = document.activeElement as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
    };
    const onKey = (e: KeyboardEvent) => {
      const k = ref.current;
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        awaitingG = false;
        k.escape();
        return;
      }
      if (inField() || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('[aria-modal="true"]')) return;
      if (awaitingG) {
        awaitingG = false;
        clearTimeout(timer);
        const f = GO[e.key.toLowerCase()];
        if (f) {
          e.preventDefault();
          k.go(f);
        }
        return;
      }
      const run = (f: () => void) => {
        e.preventDefault();
        f();
      };
      switch (e.key) {
        case '/':
          return run(k.search);
        case 'g':
        case 'G':
          awaitingG = true;
          clearTimeout(timer);
          timer = setTimeout(() => (awaitingG = false), 1200);
          return;
        case 'j':
        case 'J':
          return run(() => k.step(1));
        case 'k':
        case 'K':
          return run(() => k.step(-1));
        case 'u':
        case 'U':
          return run(k.close);
        case 'e':
        case 'E':
          return run(k.archive);
        case '#':
          return run(k.trash);
        case 's':
        case 'S':
          return run(k.star);
        case 'x':
        case 'X':
          return run(k.select);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      clearTimeout(timer);
    };
  }, []);
}
```

- [ ] **Step 3: Brancher les raccourcis dans `MailApp.tsx`**

Ajouter l'import `import { useShortcuts } from './useShortcuts';` puis, juste avant le `return` du composant :

```tsx
  const items = s.list?.items ?? [];
  // Conversation visée : celle qui est ouverte, sinon la ligne qui a le focus.
  const current = () => threadId ?? (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-thread]')?.dataset.thread;
  useShortcuts({
    search: () => document.querySelector<HTMLInputElement>('.search input')?.focus(),
    escape: () => {
      mv.clearChecks();
      setNavOpen(false);
      setRowMenu(null);
    },
    go: (folder) => navigate({ name: 'folder', folder }),
    step: (dir) => {
      if (!order.length) return;
      const i = order.indexOf(current() ?? '');
      const next = order[i === -1 ? 0 : Math.max(0, Math.min(order.length - 1, i + dir))];
      if (next !== threadId) openThread(next);
    },
    close: () => {
      if (threadId) closeThread();
    },
    archive: () => {
      const id = current();
      if (id) onAct(acts.primary.a, [id]);
    },
    trash: () => {
      const id = current();
      if (id) onAct(acts.del.a, [id]);
    },
    star: () => {
      const id = current();
      if (!id) return;
      const row = items.find((i) => i.threadId === id);
      const flagged = row ? !!row.keywords.$flagged : !!s.thread?.emails.some((e) => e.keywords.$flagged);
      onAct({ type: 'flag', on: !flagged }, [id]);
    },
    select: () => {
      const id = current();
      if (id) mv.toggleCheck(id, order, false);
    },
  });
```

- [ ] **Step 4: Focus visible**

Ajouter en fin de `web/src/mail.css` :

```css
/* ===== Plan 4a : focus visible (spec §7.5, absent du prototype) ===== */
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.row:focus-visible { outline-offset: -2px; }
```

- [ ] **Step 5: Vérifier**

Run: `cd web && npm run build && npm test`
Expected: build OK ; suite verte.

Run: `bash tests/e2e-web.sh`
Expected: PASS (17 tests).

- [ ] **Step 6: Commit**

```bash
git add web/src/app/useShortcuts.ts web/src/app/MailApp.tsx web/src/mail.css web/e2e/keyboard.spec.ts
git commit -m "feat(web): raccourcis clavier, focus visible ; parcours au clavier seul testé"
```

---

### Task 9: Spec, README, CHANGELOG

**Files:**
- Modify: `docs/superpowers/specs/2026-09-30-stalmail-design.md`, `README.md`, `CHANGELOG.md`

**Interfaces:** aucune (documentation).

- [ ] **Step 1: Spec (rév. 6)**

Dans `docs/superpowers/specs/2026-09-30-stalmail-design.md` :
1. En-tête : `Statut : en revue (rév. 6, après plan 4a ; rév. 5 : après plan 3 ; …)`.
2. §6, paragraphe **Épinglés** : ajouter « La requête des autres fils (`notKeyword: $pinned`) peut renvoyer un autre email d'un fil épinglé : le client écarte tout fil déjà présent, y compris d'une page à l'autre. »
3. §6, **Actions par conversation** : remplacer la phrase « Favori et épingle : dernier email du fil. » par « Favori, épingle et « non lu » : posés sur l'email représentatif du fil dans la vue (celui que renvoie `collapseThreads`), retirés de tous les emails du fil. » ; ajouter la sémantique des déplacements de l'écart n° 6 (archiver = retirer de la réception ; supprimer et spam = remplacer les boîtes, `$junk`/`$notjunk` ; restaurer ; Corbeille : suppression définitive après confirmation, sans annulation ; dernière étiquette retirée → Archive) et « La boîte Archive est créée à la demande (`Mailbox/set`, rôle `archive`) : Stalwart n'en crée pas pour un nouveau compte. »
4. §6, **Mises à jour optimistes** : ajouter « La synchronisation (`/changes`) attend la fin des actions en cours. Les emails visés sont relus juste avant l'`Email/set` : « Annuler » renvoie cet état (remplacement complet de `mailboxIds` et `keywords`). »
5. §7.1 : ajouter `/search?q=…&thread=<id>` (lecture depuis une recherche).
6. §7.2 : remplacer « **sans** `allow-scripts` ni `allow-same-origin` » par « `sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"`, **jamais** `allow-scripts` (même origine nécessaire pour ajuster la hauteur de l'iframe ; aucun script ne s'exécute) ».
7. §7 (bloc « Plan 3 (livré) ») : ajouter un bloc « **Plan 4a (livré)** : routes, barre latérale (compteurs : non lus en Réception et Indésirables, brouillons), liste (recherche, filtres, période, tri, pagination, sélection), lecteur, actions optimistes avec annulation, étiquettes, clavier. Rédaction : plan 4b ; Réglages, Aide, PWA, polices, performance, release : plan 4c. Nom affiché = partie locale de l'adresse jusqu'au profil (4c). »
8. §8.2 : « Scénarios 1–2 livrés au plan 3 ; 4 (archiver + annuler, étiqueter un fil de deux messages, lu/non lu, recherche), 5 (390 px) et 6 (sans la rédaction) au plan 4a ; 3, la rédaction du 6 et le 7 suivent. »
9. §11, tableau : ajouter les lignes « Boîtes par défaut | Pas d'Archive pour un nouveau compte → créée à la demande : docs (`defaultFolders`) + essai réel » et « Épinglés + `collapseThreads` | `notKeyword: $pinned` renvoie un autre email d'un fil épinglé → dédoublonnage client : essai réel ». Retirer le paragraphe « Suivi produit (plan 4) » sur les Indésirables (traité : compteur dans la barre latérale).

- [ ] **Step 2: README et CHANGELOG**

`README.md`, section « Développement », après la ligne des comptes de dev : ajouter « Raccourcis du webmail : `/` rechercher, `j`/`k` conversation suivante/précédente, `Entrée` ouvrir, `u` fermer, `e` archiver, `#` supprimer, `s` favori, `x` sélectionner, `g` puis `i`/`f`/`e`/`b`/`a`/`j`/`c` pour changer de dossier. »

`CHANGELOG.md`, section `[Unreleased]` → `### Ajouté`, ajouter :

```markdown
- Webmail : lecture du courrier — dossiers (compteurs de non-lus, Indésirables visibles), étiquettes, recherche plein texte, filtres (non lus, favoris, période), tri, pagination ; lecteur de conversations (HTML assaini, images distantes bloquées, pièces jointes, source du message) ; archiver, supprimer, spam, restaurer, lu/non lu, favori, épingle avec « Annuler » ; sélection multiple, menu contextuel, gestes tactiles ; raccourcis clavier ; thème clair/sombre.
```

- [ ] **Step 3: Commit**

```bash
git add docs/superpowers/specs/2026-09-30-stalmail-design.md README.md CHANGELOG.md
git commit -m "docs: spec rév. 6 (plan 4a), raccourcis dans le README, CHANGELOG"
```
