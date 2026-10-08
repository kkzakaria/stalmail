# Version 0.1.1 — Finitions (issue #13) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Traiter les points mineurs reportés par les revues des plans 4c et 4d (issue #13, seule issue ouverte) et publier la version 0.1.1 avant l'essai en production.

**Architecture:** Aucune nouvelle brique : corrections ciblées dans les fichiers existants (Réglages, Aide, liste, store, notifications, éditeur, réponses), tests unitaires ou Playwright pour chaque comportement corrigé, CI mise à jour (actions Node 24), puis version 0.1.1 (`VERSION`, `web/package.json`, `CHANGELOG`).

**Tech Stack:** React 19, TypeScript 7, Vite 8, Vitest 5 (+ jsdom), Playwright (Chromium), `react-virtuoso` 4.18.16, GitHub Actions, Stalwart `v0.16.24`.

**Spec:** `docs/superpowers/specs/2026-09-30-stalmail-design.md` (rév. 9) — §7 (PWA), §7.4 (Réglages), §7.5 (accessibilité : focus déplacé à l'ouverture et restitué, clavier d'abord), §8, §9, §10. Issue : `gh issue view 13`.

**Méthode** : comme pour 4c et 4d, le code a été assemblé et validé hors du dépôt (worktree de brouillon, 2026-10-07) : Vitest 207/207, build, Playwright 40/40, `tests/stack.sh` 21/21, `tests/unit.sh` 62/62, `tests/e2e-install.sh` 81/81, `actionlint` et ShellCheck sans remarque nouvelle.

## Sources vérifiées

| Comportement | Documentation | Confirmation |
|---|---|---|
| Renommer ou créer une boîte avec un nom déjà pris : `notUpdated`/`notCreated` de type `alreadyExists` (avec `existingId`) | RFC 8621 §2.5 | Stalwart de dev, deux boîtes de test créées puis supprimées |
| Évènement `storage` : reçu par les autres onglets de la même origine quand `localStorage` change | HTML Living Standard *Web storage* | Playwright, deux pages du même contexte |
| Motif ARIA « radio group » : un seul arrêt de tabulation, flèches = option voisine sélectionnée | WAI-ARIA APG *Radio Group* | Playwright |
| `<meta name="theme-color" media="(prefers-color-scheme: …)">` : couleur selon le système avant le JS | HTML, MDN *theme-color* | Playwright (les deux balises suivent le thème choisi) |
| `@fontsource-variable/newsreader/wght-italic.css` : faces italiques | paquet `@fontsource-variable/newsreader` 5.3.0 | fichier présent |
| `actions/checkout` v7.0.1, `actions/setup-node` v7.0.0 (Node 24 ; Node 20 déprécié sur les runners) | notes de version GitHub | SHA lus par l'API GitHub ; `actionlint` |
| `install.sh upgrade` ne compare pas les numéros de version (seulement la version de Stalwart) | `install.sh` | `tests/e2e-install.sh` 81/81 avec versions fictives 90.0.x |

## Écarts et décisions (issue #13 : ce qui est traité, ce qui ne l'est pas)

Traités : voir les tâches 1 à 6 (et le `CHANGELOG` de la tâche 6). Points de l'issue **non retenus**, avec la raison (l'issue sera fermée avec cette liste) :

1. **Un toast d'action remplace le précédent** (dernier « Annuler » gagnant) : comportement voulu, une seule action proposée à la fois.
2. **`user@localhost` refusé** : voulu (adresses Internet), documenté dans `compose.ts`.
3. **`latest` peut reculer** avec un correctif sur une ancienne version : sans objet tant qu'il n'y a pas de branche de maintenance.
4. **Enregistrement au `beforeunload` sans `keepalive`** : impossible de garantir l'envoi d'images à téléverser pendant la fermeture ; la confirmation du navigateur et l'enregistrement reprogrammé (tâche 4) couvrent le cas « l'utilisateur reste ».
5. **Relève toutes les 60 s aussi pour les comptes de groupe** (qui ont le push) : sans effet visible ; Stalwart ne permet pas de distinguer les deux sortes de comptes partagés dans la session.
6. **Boîte partagée sans réception ni étiquette** : vue vide (cas rare : partage d'une boîte à rôle seulement).
7. **Plus de 50 arrivées d'un coup** : le toast compte celles des 50 dernières relues (une seule annonce désormais, tâche 3).
8. **Échecs e2e intermittents** (réponse juste après le redémarrage de Stalwart, vue mobile du lecteur) et **seuil des tâches longues sur les runners** : non reproduits depuis (une douzaine de passages complets verts) ; surveillés, pas de modification à l'aveugle.
9. **Tests unitaires de `Profile`/`SigEditor`** : pas de harnais de composants ; couverts par Playwright (tâche 2).

`tests/e2e-install.sh` utilisait les versions 0.1.1 à 0.1.3 comme versions « suivantes » fictives : avec `VERSION=0.1.1`, il passe aux versions fictives 90.0.x (tâche 5).

## Global Constraints

- Aucune nouvelle dépendance ; versions exactes inchangées (`react-virtuoso@4.18.16`, polices `@fontsource-variable/*`).
- Toutes les chaînes UI en français dans `web/src/strings.ts`.
- Accessibilité (spec §7.5) : focus déplacé à l'ouverture, restitué à la fermeture ; boutons à icône seule avec `aria-label`.
- Actions GitHub épinglées par SHA.
- Version : `VERSION` = `web/package.json` = `0.1.1` ; section `## [0.1.1] - 2026-10-07` dans `CHANGELOG.md` (le workflow `release` l'exige).
- Vérification de type : `npx tsc --noEmit` ou `npm run build`, **jamais `tsc -b`**.
- Chaque tâche se termine par `cd web && npm run build && npm test` vert et `bash tests/e2e-web.sh` vert ; tâche 5 aussi `bash tests/stack.sh`, `bash tests/e2e-install.sh` et `actionlint` ; tâche 6 aussi `bash tests/unit.sh`.

## Review Focus

- **Clavier dans une longue liste** : ligne focalisée sortie de l'écran à la molette → les flèches continuent depuis la liste — tâche 1 (Playwright, test de performance).
- **Deux onglets ouverts** : un réglage changé dans l'un s'applique dans l'autre — tâche 2 (Playwright).
- **Quitter les Réglages pendant une saisie** (retour navigateur) : le profil est enregistré — tâche 2 (Playwright, vérifié côté serveur).
- **Rafale d'arrivées** : un toast cumulé, un seul son — tâche 3 (Playwright, unitaire `chime`).
- **Annuler une action** sur un message déjà dans l'état visé : rien n'est renvoyé au serveur pour ce chemin — tâche 4 (unitaire `inversePatch`).

---

## Structure des fichiers

| Fichier | Rôle |
|---|---|
| `web/src/ui/Settings.tsx`, `web/src/ui/Help.tsx`, `web/src/ui/MailList.tsx`, `web/src/app/MailApp.tsx`, `web/src/mail.css`, `web/src/strings.ts` | Accessibilité, réglages, notifications, comptes. |
| `web/src/app/prefs.ts`, `web/src/app/labels.ts`, `web/src/app/notify.ts`, `web/src/app/useToast.ts`, `web/src/app/theme.ts` (+ tests) | Préférences, couleurs d'étiquettes, son, toasts, couleur de barre. |
| `web/src/jmap/store.ts`, `web/src/jmap/compose.ts`, `web/src/jmap/mail.ts` (+ tests) | Annonces groupées, réponses, correctif inverse. |
| `web/src/ui/Composer.tsx`, `web/src/ui/Reader.tsx` | Éditeur, « Répondre à tous ». |
| `web/e2e/*.spec.ts`, `web/e2e/seed.ts`, `tests/e2e-web.sh`, `tests/stack.sh`, `tests/e2e-install.sh`, `.github/workflows/*.yml` | Tests et CI. |
| `web/index.html`, `web/public/manifest.webmanifest`, `web/src/main.tsx`, `README.md`, `VERSION`, `web/package.json`, `CHANGELOG.md` | Finitions, version 0.1.1. |

---


### Task 1: Accessibilité : Réglages, Aide, liste

**Files:**
- Modify: `web/src/ui/Settings.tsx`, `web/src/ui/Help.tsx`, `web/src/ui/MailList.tsx`, `web/src/app/MailApp.tsx`, `web/src/mail.css`, `web/src/strings.ts`
- Test: `web/e2e/settings.spec.ts`, `web/e2e/perf.spec.ts`

**Interfaces:**
- Produces : `Seg` au motif radio (un arrêt de tabulation, flèches) ; titre de section `<h3 class="set-pane-title" tabIndex=-1>` focalisé à l'ouverture, au changement de section et au passage liste → panneau, focus rendu à la catégorie au retour (mobile) ; Aide : recherche focalisée à l'ouverture, un seul titre (`.hh-title`, chaînes `t.help.intro0` et `t.help.intro`) ; Échap ne quitte l'Aide que si rien n'est ouvert ; `?` sur `/help` sans entrée d'historique ; liste : `RowsList` `tabIndex=-1`, focus porté par la liste quand la ligne focalisée sort du rendu, flèches reprises depuis la dernière ligne focalisée.


- [ ] **Step 1: Implémentation**

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
      mv.clearChecks();
      setNavOpen(false);
      setRowMenu(null);
      if (route.name === 'help') leave();
    },
    go: (folder) => navigate({ name: 'folder', folder }),
    step: (dir) => {
```

par :

```tsx
      mv.clearChecks();
      setNavOpen(false);
      setRowMenu(null);
      if (route.name === 'help' && !navOpen && !rowMenu) leave(); // Échap ferme d'abord ce qui est ouvert
    },
    go: (folder) => navigate({ name: 'folder', folder }),
    step: (dir) => {
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
    compose: () => {
      if (!compose) newMessage();
    },
    help: () => navigate({ name: 'help' }),
  });

  return (
```

par :

```tsx
    compose: () => {
      if (!compose) newMessage();
    },
    help: () => {
      if (route.name !== 'help') navigate({ name: 'help' }); // pas d'entrée d'historique en double
    },
  });

  return (
```

Dans `web/src/mail.css`, remplacer :

```text
.set-pane { min-width: 0; overflow-y: auto; }
.set-pane-inner { max-width: 660px; margin: 0 auto; padding: 26px 28px 80px; }
.set-pane-head { margin-bottom: 18px; }
.set-pane-title { font-family: var(--heading-font); font-size: 22px; font-weight: 700; letter-spacing: -.02em; }
.set-pane-desc { font-size: 13px; color: var(--muted); margin-top: 3px; }

/* cartes */
```

par :

```text
.set-pane { min-width: 0; overflow-y: auto; }
.set-pane-inner { max-width: 660px; margin: 0 auto; padding: 26px 28px 80px; }
.set-pane-head { margin-bottom: 18px; }
.set-pane-title { font-family: var(--heading-font); font-size: 22px; font-weight: 700; letter-spacing: -.02em; margin: 0; outline: none; }
.set-pane-desc { font-size: 13px; color: var(--muted); margin-top: 3px; }

/* cartes */
```

Dans `web/src/mail.css`, remplacer :

```text
  background: linear-gradient(180deg, var(--accent-softer), transparent 80%), var(--surface);
  border: 1px solid color-mix(in oklab, var(--accent) 28%, var(--line));
}
.help-hero h1 { font-family: var(--heading-font); font-size: 24px; font-weight: 700; letter-spacing: -.02em; margin: 0; }
.help-hero p { margin: 4px 0 0; font-size: 13.5px; color: var(--muted); line-height: 1.45; }

/* recherche dans l'aide */
```

par :

```text
  background: linear-gradient(180deg, var(--accent-softer), transparent 80%), var(--surface);
  border: 1px solid color-mix(in oklab, var(--accent) 28%, var(--line));
}
.help-hero .hh-title { font-family: var(--heading-font); font-size: 24px; font-weight: 700; letter-spacing: -.02em; margin: 0; }
.help-hero p { margin: 4px 0 0; font-size: 13.5px; color: var(--muted); line-height: 1.45; }

/* recherche dans l'aide */
```

Dans `web/src/mail.css`, remplacer :

```text
  .app.help-mode { grid-template-columns: 1fr; }
  .help-inner { padding: 18px 14px 80px; }
  .kbd-list { grid-template-columns: 1fr; }
  .help-hero h1 { font-size: 21px; }
}

.tag.removable { padding-right: 4px; }
```

par :

```text
  .app.help-mode { grid-template-columns: 1fr; }
  .help-inner { padding: 18px 14px 80px; }
  .kbd-list { grid-template-columns: 1fr; }
  .help-hero .hh-title { font-size: 21px; }
}

.tag.removable { padding-right: 4px; }
```

Dans `web/src/strings.ts`, remplacer :

```ts
  help: {
    title: 'Aide et raccourcis',
    close: 'Fermer l’aide',
    intro: 'Travaillez plus vite au clavier : voici les raccourcis de votre messagerie.',
    search: 'Rechercher un raccourci ou une action…',
    clear: 'Effacer la recherche',
    none: (q: string) => `Aucun résultat pour « ${q} »`,
```

par :

```ts
  help: {
    title: 'Aide et raccourcis',
    close: 'Fermer l’aide',
    intro0: 'Travaillez plus vite au clavier',
    intro: 'Voici les raccourcis de votre messagerie.',
    search: 'Rechercher un raccourci ou une action…',
    clear: 'Effacer la recherche',
    none: (q: string) => `Aucun résultat pour « ${q} »`,
```

Dans `web/src/ui/Help.tsx`, remplacer :

```tsx
// Aide et raccourcis (portage de design/mail-help.jsx) : raccourcis réellement câblés, gestes tactiles, version.
// Retirés : liens « Centre d'aide », « Support », « Nouveautés » (pas de service derrière ; aucune ressource externe).
import { Fragment, useState } from 'react';
import { t } from '../strings';
import { Icon } from './icons';

```

par :

```tsx
// Aide et raccourcis (portage de design/mail-help.jsx) : raccourcis réellement câblés, gestes tactiles, version.
// Retirés : liens « Centre d'aide », « Support », « Nouveautés » (pas de service derrière ; aucune ressource externe).
import { Fragment, useEffect, useRef, useState } from 'react';
import { t } from '../strings';
import { Icon } from './icons';

```

Dans `web/src/ui/Help.tsx`, remplacer :

```tsx

export function Help({ onClose, onOpenNav }: { onClose: () => void; onOpenNav: () => void }) {
  const [q, setQ] = useState('');
  const { groups, gestures } = filterHelp(q);
  return (
    <section className="help" aria-label={t.help.title}>
```

par :

```tsx

export function Help({ onClose, onOpenNav }: { onClose: () => void; onOpenNav: () => void }) {
  const [q, setQ] = useState('');
  // À l'ouverture, le focus va à la recherche (spec §7.5 : focus déplacé à l'ouverture d'une vue).
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => search.current?.focus(), []);
  const { groups, gestures } = filterHelp(q);
  return (
    <section className="help" aria-label={t.help.title}>
```

Dans `web/src/ui/Help.tsx`, remplacer :

```tsx
              <Icon name="help" size={26} />
            </span>
            <div>
              <h1>{t.help.title}</h1>
              <p>{t.help.intro}</p>
            </div>
          </div>
          <div className="help-search">
            <Icon name="search" size={16} />
            <input value={q} aria-label={t.help.search} placeholder={t.help.search} onChange={(e) => setQ(e.target.value)} />
            {q && (
              <button type="button" className="icon-btn sm" aria-label={t.help.clear} onClick={() => setQ('')}>
                <Icon name="x" size={14} />
```

par :

```tsx
              <Icon name="help" size={26} />
            </span>
            <div>
              <p className="hh-title">{t.help.intro0}</p>
              <p>{t.help.intro}</p>
            </div>
          </div>
          <div className="help-search">
            <Icon name="search" size={16} />
            <input ref={search} value={q} aria-label={t.help.search} placeholder={t.help.search} onChange={(e) => setQ(e.target.value)} />
            {q && (
              <button type="button" className="icon-btn sm" aria-label={t.help.clear} onClick={() => setQ('')}>
                <Icon name="x" size={14} />
```

Dans `web/src/ui/MailList.tsx`, remplacer :

```tsx
}

// Conteneur des lignes (react-virtuoso) : la liste d'options au sens ARIA, flèches haut/bas.
function RowsList({ context, ...props }: ListProps & { context: { onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void; loaded: number } }) {
  return <div {...props} data-loaded={context.loaded} className="rows-in" role="listbox" aria-label={t.list.label} aria-multiselectable="true" onKeyDown={context.onKeyDown} />;
}

export function MailList(p: MailListProps) {
```

par :

```tsx
}

// Conteneur des lignes (react-virtuoso) : la liste d'options au sens ARIA, flèches haut/bas.
// La liste elle-même reçoit le focus (tabIndex -1) quand la ligne focalisée sort du rendu : les flèches continuent.
function RowsList({ context, ...props }: ListProps & { context: { onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void; onFocus: (id: string) => void; loaded: number } }) {
  return (
    <div
      {...props}
      data-loaded={context.loaded}
      className="rows-in"
      role="listbox"
      tabIndex={-1}
      aria-label={t.list.label}
      aria-multiselectable="true"
      onKeyDown={context.onKeyDown}
      onFocus={(e) => {
        const id = (e.target as HTMLElement).dataset.thread;
        if (id) context.onFocus(id);
      }}
    />
  );
}

export function MailList(p: MailListProps) {
```

Dans `web/src/ui/MailList.tsx`, remplacer :

```tsx
  // Rappels stables pour les lignes mémorisées : ils appellent toujours les props courantes.
  const latest = useRef(p);
  latest.current = p;
  const setRow = useCallback((threadId: string, el: HTMLDivElement | null) => {
    if (el) rows.current.set(threadId, el);
    else rows.current.delete(threadId);
  }, []);
  const onOpen = useCallback((id: string) => latest.current.onOpen(id), []);
  const onCheck = useCallback((id: string, range: boolean) => latest.current.onCheck(id, range), []);
```

par :

```tsx
  // Rappels stables pour les lignes mémorisées : ils appellent toujours les props courantes.
  const latest = useRef(p);
  latest.current = p;
  // Ligne focalisée retirée du rendu (défilement à la molette) : le focus passe à la liste au lieu de tomber sur la page.
  const lastFocus = useRef<string | null>(null);
  const setRow = useCallback((threadId: string, el: HTMLDivElement | null) => {
    if (el) return void rows.current.set(threadId, el);
    const prev = rows.current.get(threadId);
    rows.current.delete(threadId);
    if (!prev || document.activeElement !== prev) return;
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (rows.current.has(threadId) || (active && active !== document.body)) return; // simple nouveau rendu de la ligne
      scroller.current?.querySelector<HTMLElement>('[role="listbox"]')?.focus({ preventScroll: true });
    });
  }, []);
  const onOpen = useCallback((id: string) => latest.current.onOpen(id), []);
  const onCheck = useCallback((id: string, range: boolean) => latest.current.onCheck(id, range), []);
```

Dans `web/src/ui/MailList.tsx`, remplacer :

```tsx
  const moveFocus = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const ids = items.map((i) => i.threadId);
    const cur = ids.indexOf((document.activeElement as HTMLElement | null)?.dataset.thread ?? '');
    const next = ids[Math.max(0, Math.min(ids.length - 1, cur + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (next) {
      e.preventDefault();
```

par :

```tsx
  const moveFocus = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const ids = items.map((i) => i.threadId);
    const active = document.activeElement as HTMLElement | null;
    // Focus sur la liste elle-même : on repart de la dernière ligne focalisée.
    const cur = ids.indexOf(active?.dataset.thread ?? (active?.getAttribute('role') === 'listbox' ? (lastFocus.current ?? '') : ''));
    const next = ids[Math.max(0, Math.min(ids.length - 1, cur + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (next) {
      e.preventDefault();
```

Dans `web/src/ui/MailList.tsx`, remplacer :

```tsx
              computeItemKey={(_, it) => it.threadId}
              increaseViewportBy={600}
              rangeChanged={setRange}
              context={{ onKeyDown: moveFocus, loaded: items.length }}
              components={{ List: RowsList }}
              itemContent={(i, it) => (
                <>
```

par :

```tsx
              computeItemKey={(_, it) => it.threadId}
              increaseViewportBy={600}
              rangeChanged={setRange}
              context={{ onKeyDown: moveFocus, onFocus: (id: string) => (lastFocus.current = id), loaded: items.length }}
              components={{ List: RowsList }}
              itemContent={(i, it) => (
                <>
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
// Réglages (spec §7.4 ; portage de design/mail-settings.jsx) : catégories à gauche, panneau à droite,
// sur mobile liste puis panneau (« drill »). Compte : stocké sur le serveur ; appareil : localStorage.
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { canNotify, unlockAudio } from '../app/notify';
import { ACCENTS, DENSITIES, FONTS, LIST_WIDTH, setPrefs, usePrefs, type Font } from '../app/prefs';
import type { Theme } from '../app/theme';
```

par :

```tsx
// Réglages (spec §7.4 ; portage de design/mail-settings.jsx) : catégories à gauche, panneau à droite,
// sur mobile liste puis panneau (« drill »). Compte : stocké sur le serveur ; appareil : localStorage.
import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react';
import { canNotify, unlockAudio } from '../app/notify';
import { ACCENTS, DENSITIES, FONTS, LIST_WIDTH, setPrefs, usePrefs, type Font } from '../app/prefs';
import type { Theme } from '../app/theme';
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
  );
}

export function Seg<T extends string | number>({ value, options, label, onChange }: { value: T; options: { value: T; label: string }[]; label: string; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={'seg-opt' + (value === o.value ? ' on' : '')} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
```

par :

```tsx
  );
}

// Groupe de boutons radio (motif ARIA) : un seul arrêt de tabulation, les flèches choisissent l'option voisine.
export function Seg<T extends string | number>({ value, options, label, onChange }: { value: T; options: { value: T; label: string }[]; label: string; onChange: (v: T) => void }) {
  const current = Math.max(0, options.findIndex((o) => o.value === value));
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (current + step + options.length) % options.length;
    onChange(options[next].value);
    (e.currentTarget.children[next] as HTMLElement | undefined)?.focus();
  };
  return (
    <div className="seg" role="radiogroup" aria-label={label} onKeyDown={onKeyDown}>
      {options.map((o, i) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} tabIndex={i === current ? 0 : -1} className={'seg-opt' + (value === o.value ? ' on' : '')} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
export function Settings(p: SettingsProps) {
  const cat = sectionOf(p.section);
  const [drill, setDrill] = useState(false); // mobile : panneau ouvert
  const meta = t.settings.sections[cat];
  const group = SECTIONS.find((s) => s.id === cat)!.group;
  const panel = () => {
```

par :

```tsx
export function Settings(p: SettingsProps) {
  const cat = sectionOf(p.section);
  const [drill, setDrill] = useState(false); // mobile : panneau ouvert
  // Focus amené sur le titre de la section affichée (ouverture, changement de section, passage liste → panneau),
  // et rendu à la catégorie au retour à la liste sur mobile (spec §7.5).
  const heading = useRef<HTMLHeadingElement>(null);
  const navItem = useRef<HTMLButtonElement>(null);
  const backToList = useRef(false);
  useEffect(() => {
    if (backToList.current) {
      backToList.current = false;
      return navItem.current?.focus();
    }
    heading.current?.focus({ preventScroll: true });
  }, [cat, drill]);
  const meta = t.settings.sections[cat];
  const group = SECTIONS.find((s) => s.id === cat)!.group;
  const panel = () => {
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
          <Icon name="menu" size={20} />
        </button>
        {drill && (
          <button type="button" className="icon-btn sm set-back" aria-label={t.settings.back} onClick={() => setDrill(false)}>
            <Icon name="chevLeft" size={18} />
          </button>
        )}
```

par :

```tsx
          <Icon name="menu" size={20} />
        </button>
        {drill && (
          <button
            type="button"
            className="icon-btn sm set-back"
            aria-label={t.settings.back}
            onClick={() => {
              backToList.current = true;
              setDrill(false);
            }}
          >
            <Icon name="chevLeft" size={18} />
          </button>
        )}
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
              )}
              <button
                type="button"
                className={'set-nav-item' + (cat === s.id ? ' on' : '')}
                aria-current={cat === s.id ? 'page' : undefined}
                onClick={() => {
```

par :

```tsx
              )}
              <button
                type="button"
                ref={cat === s.id ? navItem : undefined}
                className={'set-nav-item' + (cat === s.id ? ' on' : '')}
                aria-current={cat === s.id ? 'page' : undefined}
                onClick={() => {
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
        <div className="set-pane scroll">
          <div className="set-pane-inner fade-in" key={cat}>
            <div className="set-pane-head">
              <div className="set-pane-title" role="heading" aria-level={3}>{meta.name}</div>
              <div className="set-pane-desc">{meta.desc}</div>
              <div className={'set-scope' + (group === 'device' ? ' is-app' : '')}>
                <Icon name={group === 'device' ? 'settings' : 'user'} size={14} />
```

par :

```tsx
        <div className="set-pane scroll">
          <div className="set-pane-inner fade-in" key={cat}>
            <div className="set-pane-head">
              <h3 ref={heading} tabIndex={-1} className="set-pane-title">{meta.name}</h3>
              <div className="set-pane-desc">{meta.desc}</div>
              <div className={'set-scope' + (group === 'device' ? ' is-app' : '')}>
                <Icon name={group === 'device' ? 'settings' : 'user'} size={14} />
```


- [ ] **Step 2: Scénarios Playwright**

Dans `web/e2e/perf.spec.ts`, remplacer :

```ts
    reached = await page.evaluate(() => document.activeElement?.getAttribute('role') === 'option');
  }
  expect(reached).toBe(true);

  // INP sur j : durée des évènements clavier (Event Timing), du keydown à l'image suivante.
  await page.evaluate(() => {
```

par :

```ts
    reached = await page.evaluate(() => document.activeElement?.getAttribute('role') === 'option');
  }
  expect(reached).toBe(true);
  // Ligne focalisée retirée du rendu par la molette : les flèches continuent depuis la liste.
  await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight / 2));
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('listbox');
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('option');

  // INP sur j : durée des évènements clavier (Event Timing), du keydown à l'image suivante.
  await page.evaluate(() => {
```

Dans `web/e2e/settings.spec.ts`, remplacer :

```ts
  }
});

test('aide : ? ouvre, recherche sans accents, version affichée, Échap revient à la réception', async ({ page }) => {
  await page.keyboard.press('?');
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.getByRole('heading', { name: 'Aide et raccourcis', level: 2 })).toBeVisible();
  await expect(page.getByText(/^stalmail · version \d+\.\d+\.\d+$/)).toBeVisible();
  await page.getByLabel('Rechercher un raccourci ou une action…').fill('corbeille');
  await expect(page.locator('.kbd-row')).toHaveCount(1);
```

par :

```ts
  }
});

test('réglages au clavier : titre de section focalisé, segments au motif radio (flèches)', async ({ page }) => {
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('navigation', { name: 'Réglages' }).getByRole('button', { name: /Apparence/ }).click();
  await expect(page.getByRole('heading', { name: 'Apparence', level: 3 })).toBeFocused();
  const normal = page.getByRole('radio', { name: 'Normale' });
  await expect(normal).toHaveAttribute('tabindex', '0');
  await expect(page.getByRole('radio', { name: 'Confort' })).toHaveAttribute('tabindex', '-1');
  await normal.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Confort' })).toBeFocused();
  await expect(page.getByRole('radio', { name: 'Confort' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(normal).toHaveAttribute('aria-checked', 'true');
});

test('aide : ? ouvre, recherche sans accents, version affichée, Échap revient à la réception', async ({ page }) => {
  await page.keyboard.press('?');
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.getByRole('heading', { name: 'Aide et raccourcis', level: 2 })).toBeVisible();
  await expect(page.getByLabel('Rechercher un raccourci ou une action…')).toBeFocused(); // focus déplacé à l'ouverture
  await expect(page.getByRole('heading', { name: 'Aide et raccourcis' })).toHaveCount(1); // un seul titre
  // Échap ferme d'abord le menu du compte, l'aide reste ouverte.
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Menu du compte' })).toHaveCount(0);
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.getByText(/^stalmail · version \d+\.\d+\.\d+$/)).toBeVisible();
  await page.getByLabel('Rechercher un raccourci ou une action…').fill('corbeille');
  await expect(page.locator('.kbd-row')).toHaveCount(1);
```


- [ ] **Step 3: Vérifications**

Run: `cd web && npm run build && npm test`
Expected: build OK, Vitest tout vert.

Run: `bash tests/e2e-web.sh`
Expected: tous les scénarios Playwright passent.

Avant le commit, `git status` ne montre aucun fichier généré.


- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "fix(web): accessibilité clavier des Réglages, de l'Aide et de la liste (issue #13)"
```


### Task 2: Préférences, profil, signature, étiquettes

**Files:**
- Modify: `web/src/app/prefs.ts`, `web/src/app/labels.ts`, `web/src/ui/Settings.tsx`, `web/src/app/MailApp.tsx`, `web/src/strings.ts`
- Test: `web/src/app/prefs.test.ts`, `web/src/app/labels.test.ts`, `web/e2e/settings.spec.ts`, `web/e2e/labels.spec.ts`

**Interfaces:**
- Produces : `subscribePrefs(listener)` (abonnement, écoute de `storage`) ; `sanitizePrefs` exige une chaîne pour `font` ; `loadLabelColors(scope?)`, `saveLabelColor(colors, id, color, scope?)`, `removeLabelColor(colors, id, scope?)` (`scope` = id du compte partagé, absent pour le compte principal) ; `MailApp` : `colorScope`, messages `t.settings.labelExists(name)` (erreur `alreadyExists`), `t.settings.sigTooBig` ; `Profile` enregistre au démontage et affiche l'échec dans le champ ; `SigEditor` : collage assaini, plafond `SIG_MAX` 200 000, image illisible signalée.


- [ ] **Step 1: Tests (rouges)**

Dans `web/e2e/labels.spec.ts`, remplacer :

```ts
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('navigation', { name: 'Réglages' }).getByRole('button', { name: /Étiquettes/ }).click();
  const field = page.getByLabel(`Renommer « ${name} »`);
  await field.fill(`${name} validés`);
  await field.press('Enter');
  await expect(page.getByRole('navigation', { name: 'Étiquettes' }).getByRole('button', { name: `${name} validés` })).toBeVisible();
```

par :

```ts
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('navigation', { name: 'Réglages' }).getByRole('button', { name: /Étiquettes/ }).click();
  // Nom déjà pris : message précis, le nom d'origine revient.
  const field = page.getByLabel(`Renommer « ${name} »`);
  const taken = `Pris ${id}`;
  await jmap([['Mailbox/set', { create: { t: { name: taken } } }, 't']]);
  await field.fill(taken);
  await field.press('Enter');
  await expect(page.getByRole('status').getByText(`Une étiquette « ${taken} » existe déjà.`)).toBeVisible();
  await expect(field).toHaveValue(name);
  await field.fill(`${name} validés`);
  await field.press('Enter');
  await expect(page.getByRole('navigation', { name: 'Étiquettes' }).getByRole('button', { name: `${name} validés` })).toBeVisible();
```

Dans `web/e2e/settings.spec.ts`, remplacer :

```ts
  await expect(normal).toHaveAttribute('aria-checked', 'true');
});

test('aide : ? ouvre, recherche sans accents, version affichée, Échap revient à la réception', async ({ page }) => {
  await page.keyboard.press('?');
  await expect(page).toHaveURL(/\/help$/);
```

par :

```ts
  await expect(normal).toHaveAttribute('aria-checked', 'true');
});

test('réglage changé dans un onglet : appliqué dans l’autre sans rechargement', async ({ page, context }) => {
  const other = await context.newPage();
  await other.goto('/');
  await expectInbox(other);
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('navigation', { name: 'Réglages' }).getByRole('button', { name: /Apparence/ }).click();
  await page.getByRole('button', { name: 'Accent #c2417a' }).click();
  await expect.poll(() => other.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())).toBe('#c2417a');
  await page.getByRole('button', { name: 'Accent #2a6fdb' }).click();
  await other.close();
});

test('profil : saisie enregistrée en quittant les réglages sans quitter le champ', async ({ page }) => {
  try {
    await page.getByRole('button', { name: 'Menu du compte' }).click();
    await page.getByRole('button', { name: 'Réglages' }).click();
    await page.getByLabel('Nom affiché').fill('Alice Départ');
    await page.evaluate(() => history.back()); // retour navigateur : le champ n'a pas perdu le focus avant le démontage
    await expectInbox(page);
    await expect
      .poll(async () => (await jmap([['Identity/get', {}, 'g']]))[0][1].list.find((i: { email: string }) => i.email === env('E2E_ALICE_EMAIL'))?.name)
      .toBe('Alice Départ');
  } finally {
    await resetIdentity();
  }
});

test('aide : ? ouvre, recherche sans accents, version affichée, Échap revient à la réception', async ({ page }) => {
  await page.keyboard.press('?');
  await expect(page).toHaveURL(/\/help$/);
```

Dans `web/src/app/labels.test.ts`, remplacer :

```ts
import { describe, expect, it } from 'vitest';
import type { Mailbox } from '../jmap/mail';
import { colorFor, PALETTE } from '../ui/bits';
import { labelsOf } from './labels';

const mb = (id: string, role: string | null, name: string): Mailbox => ({ id, name, role, parentId: null, sortOrder: 0, totalEmails: 0, unreadEmails: 0, totalThreads: 0, unreadThreads: 0 });

```

par :

```ts
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Mailbox } from '../jmap/mail';
import { colorFor, PALETTE } from '../ui/bits';
import { labelsOf, loadLabelColors, removeLabelColor, saveLabelColor } from './labels';

const mb = (id: string, role: string | null, name: string): Mailbox => ({ id, name, role, parentId: null, sortOrder: 0, totalEmails: 0, unreadEmails: 0, totalThreads: 0, unreadThreads: 0 });

```

Dans `web/src/app/labels.test.ts`, remplacer :

```ts
      { id: 'b', name: 'Zèbre', color: '#000000' },
    ]);
  });
});
```

par :

```ts
      { id: 'b', name: 'Zèbre', color: '#000000' },
    ]);
  });
  it('couleurs propres à chaque compte ; couleur d’une étiquette supprimée oubliée', () => {
    localStorage.clear();
    const mine = saveLabelColor(loadLabelColors(), 'h', '#111111');
    const group = saveLabelColor(loadLabelColors('f'), 'h', '#222222', 'f');
    expect([loadLabelColors().h, loadLabelColors('f').h]).toEqual(['#111111', '#222222']);
    expect(removeLabelColor(mine, 'h')).toEqual({});
    expect(loadLabelColors()).toEqual({});
    expect(loadLabelColors('f')).toEqual(group);
  });
});
```

Dans `web/src/app/prefs.test.ts`, remplacer :

```ts
    localStorage.setItem('stalmail.prefs', '{pas du json');
    expect((await import('./prefs')).getPrefs()).toEqual(DEFAULT_PREFS);
  });
  it('apparence appliquée au document', async () => {
    const { applyAppearance, DEFAULT_PREFS } = await import('./prefs');
    applyAppearance({ ...DEFAULT_PREFS, accent: '#7a5ae0', density: 'compact', listWidth: 360, font: 'inter' });
```

par :

```ts
    localStorage.setItem('stalmail.prefs', '{pas du json');
    expect((await import('./prefs')).getPrefs()).toEqual(DEFAULT_PREFS);
  });
  it('réglage changé dans un autre onglet : relu et signalé ; police qui n’est pas une chaîne refusée', async () => {
    const p = await import('./prefs');
    let calls = 0;
    const unsubscribe = p.subscribePrefs(() => calls++);
    localStorage.setItem('stalmail.prefs', JSON.stringify({ accent: '#c2417a' }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'stalmail.prefs' }));
    expect([p.getPrefs().accent, calls]).toEqual(['#c2417a', 1]);
    window.dispatchEvent(new StorageEvent('storage', { key: 'autre' }));
    expect(calls).toBe(1);
    unsubscribe();
    expect(p.sanitizePrefs({ font: ['inter'] }).font).toBe('onest');
  });
  it('apparence appliquée au document', async () => {
    const { applyAppearance, DEFAULT_PREFS } = await import('./prefs');
    applyAppearance({ ...DEFAULT_PREFS, accent: '#7a5ae0', density: 'compact', listWidth: 360, font: 'inter' });
```


- [ ] **Step 2: Lancer les tests et vérifier qu'ils échouent**

Run: `cd web && npx vitest run src/app/prefs.test.ts src/app/labels.test.ts`
Expected: FAIL — `subscribePrefs` absent ; `removeLabelColor` absent et couleurs non séparées par compte.


- [ ] **Step 3: Implémentation**

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
import { Sidebar } from '../ui/Sidebar';
import { rememberAccount } from './account';
import { isMove, toastFor, viewActions } from './actions';
import { labelsOf, loadLabelColors, saveLabelColor } from './labels';
import { chime, summary, systemNotify } from './notify';
import { applyAppearance, getPrefs, usePrefs } from './prefs';
import { navigate, useRoute, withThread, type Route } from './route';
```

par :

```tsx
import { Sidebar } from '../ui/Sidebar';
import { rememberAccount } from './account';
import { isMove, toastFor, viewActions } from './actions';
import { labelsOf, loadLabelColors, removeLabelColor, saveLabelColor } from './labels';
import { chime, summary, systemNotify } from './notify';
import { applyAppearance, getPrefs, usePrefs } from './prefs';
import { navigate, useRoute, withThread, type Route } from './route';
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
  const renderAccount = session?.accountId;
  const account = session?.accounts.find((a) => a.id === session.accountId);
  const shared = !!session && session.accountId !== session.primaryAccountId;
  // Nom affiché : celui du profil s'il est renseigné, sinon la partie locale de l'adresse (écart n° 7 du plan 4a).
  const email = shared && account ? account.name : username;
  const user = { email, name: (identity && fromOf(identity).name) || email.split('@')[0] };
```

par :

```tsx
  const renderAccount = session?.accountId;
  const account = session?.accounts.find((a) => a.id === session.accountId);
  const shared = !!session && session.accountId !== session.primaryAccountId;
  // Couleurs d'étiquettes propres au compte actif (identifiants de boîtes communs d'un compte à l'autre).
  const colorScope = shared ? session.accountId : undefined;
  useEffect(() => setColors(loadLabelColors(colorScope)), [colorScope]);
  // Nom affiché : celui du profil s'il est renseigné, sinon la partie locale de l'adresse (écart n° 7 du plan 4a).
  const email = shared && account ? account.name : username;
  const user = { email, name: (identity && fromOf(identity).name) || email.split('@')[0] };
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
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
  // Réglages → Étiquettes : couleur sur cet appareil ; nom et suppression sur le serveur.
```

par :

```tsx
  const createLabel = async (name: string, color: string, ids: string[]) => {
    try {
      const id = await store.createLabel(name);
      setColors((c) => saveLabelColor(c, id, color, colorScope));
      if (ids.length) await store.act({ type: 'label', id, on: true }, ids);
      show(t.toast.labelCreated(name));
    } catch (e) {
      show(e instanceof JmapError && e.type === 'alreadyExists' ? t.settings.labelExists(name) : t.toast.failed);
    }
  };
  // Réglages → Étiquettes : couleur sur cet appareil ; nom et suppression sur le serveur.
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
        await store.renameLabel(id, name);
        show(t.settings.saved);
        return true;
      } catch {
        show(t.settings.saveFailed);
        return false;
      }
    },
    onRecolor: (id: string, color: string) => setColors((c) => saveLabelColor(c, id, color)),
    onDelete: (label: Label) => setConfirm({ kind: 'label', label }),
  };
  const deleteLabel = async (label: Label) => {
    setConfirm(null);
    try {
      await store.deleteLabel(label.id);
      show(t.settings.labelDeleted(label.name));
    } catch (e) {
      if (e instanceof JmapError && e.type === 'mailboxHasChild') show(t.settings.labelHasChildren);
```

par :

```tsx
        await store.renameLabel(id, name);
        show(t.settings.saved);
        return true;
      } catch (e) {
        show(e instanceof JmapError && e.type === 'alreadyExists' ? t.settings.labelExists(name) : t.settings.saveFailed);
        return false;
      }
    },
    onRecolor: (id: string, color: string) => setColors((c) => saveLabelColor(c, id, color, colorScope)),
    onDelete: (label: Label) => setConfirm({ kind: 'label', label }),
  };
  const deleteLabel = async (label: Label) => {
    setConfirm(null);
    try {
      await store.deleteLabel(label.id);
      setColors((c) => removeLabelColor(c, label.id, colorScope));
      show(t.settings.labelDeleted(label.name));
    } catch (e) {
      if (e instanceof JmapError && e.type === 'mailboxHasChild') show(t.settings.labelHasChildren);
```

Dans `web/src/app/labels.ts`, remplacer :

```ts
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
```

par :

```ts
import { colorFor, type Label } from '../ui/bits';

const KEY = 'stalmail.labelColors';
// Une table par compte : les identifiants de boîtes se recoupent d'un compte à l'autre. Compte principal : clé historique.
const keyOf = (scope?: string) => (scope ? `${KEY}.${scope}` : KEY);

export function loadLabelColors(scope?: string): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(keyOf(scope)) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

function store(next: Record<string, string>, scope?: string) {
  try {
    localStorage.setItem(keyOf(scope), JSON.stringify(next));
  } catch {
    // stockage indisponible : couleurs gardées pour cette session
  }
  return next;
}

export const saveLabelColor = (colors: Record<string, string>, id: string, color: string, scope?: string) => store({ ...colors, [id]: color }, scope);

// Étiquette supprimée : sa couleur ne doit pas revenir sur une future boîte du même identifiant.
export function removeLabelColor(colors: Record<string, string>, id: string, scope?: string) {
  const { [id]: _, ...rest } = colors;
  return store(rest, scope);
}

export const labelsOf = (mailboxes: Mailbox[], colors: Record<string, string>): Label[] =>
  mailboxes
    .filter((m) => !m.role)
```

Dans `web/src/app/prefs.ts`, remplacer :

```ts

export const DEFAULT_PREFS: Prefs = { accent: ACCENTS[0], density: 'regular', listWidth: 392, font: 'onest', blockImages: true, notify: false, sound: false };
const KEY = 'stalmail.prefs';

// Valeurs relues du stockage : tout ce qui n'est pas reconnu retombe sur le défaut.
export function sanitizePrefs(raw: unknown): Prefs {
```

par :

```ts

export const DEFAULT_PREFS: Prefs = { accent: ACCENTS[0], density: 'regular', listWidth: 392, font: 'onest', blockImages: true, notify: false, sound: false };
const KEY = 'stalmail.prefs';
// Le délai d'annulation d'envoi reste sous sa propre clé (« stalmail.sendDelay », app/useSend.ts) : antérieur à ce
// magasin, lu au moment de l'envoi et posé tel quel par les scénarios de test.

// Valeurs relues du stockage : tout ce qui n'est pas reconnu retombe sur le défaut.
export function sanitizePrefs(raw: unknown): Prefs {
```

Dans `web/src/app/prefs.ts`, remplacer :

```ts
    accent: ACCENTS.includes(r.accent as string) ? (r.accent as string) : DEFAULT_PREFS.accent,
    density: (DENSITIES as readonly unknown[]).includes(r.density) ? (r.density as Density) : DEFAULT_PREFS.density,
    listWidth: Number.isFinite(w) ? Math.min(LIST_WIDTH.max, Math.max(LIST_WIDTH.min, Math.round(w))) : DEFAULT_PREFS.listWidth,
    font: Object.hasOwn(FONTS, r.font as string) ? (r.font as Font) : DEFAULT_PREFS.font,
    blockImages: bool('blockImages'),
    notify: bool('notify'),
    sound: bool('sound'),
```

par :

```ts
    accent: ACCENTS.includes(r.accent as string) ? (r.accent as string) : DEFAULT_PREFS.accent,
    density: (DENSITIES as readonly unknown[]).includes(r.density) ? (r.density as Density) : DEFAULT_PREFS.density,
    listWidth: Number.isFinite(w) ? Math.min(LIST_WIDTH.max, Math.max(LIST_WIDTH.min, Math.round(w))) : DEFAULT_PREFS.listWidth,
    font: typeof r.font === 'string' && Object.hasOwn(FONTS, r.font) ? (r.font as Font) : DEFAULT_PREFS.font,
    blockImages: bool('blockImages'),
    notify: bool('notify'),
    sound: bool('sound'),
```

Dans `web/src/app/prefs.ts`, remplacer :

```ts
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export const usePrefs = () => useSyncExternalStore(subscribe, getPrefs);

const ROW_PAD: Record<Density, string> = { compact: '7px', regular: '9px', comfy: '13px' };

```

par :

```ts
  listeners.forEach((l) => l());
}

// Réglage changé dans un autre onglet : relu ici aussi (évènement « storage »).
function onStorage(e: StorageEvent) {
  if (e.key !== KEY) return;
  current = read();
  listeners.forEach((l) => l());
}

export function subscribePrefs(l: () => void) {
  if (!listeners.size) window.addEventListener('storage', onStorage);
  listeners.add(l);
  return () => {
    listeners.delete(l);
    if (!listeners.size) window.removeEventListener('storage', onStorage);
  };
}

export const usePrefs = () => useSyncExternalStore(subscribePrefs, getPrefs);

const ROW_PAD: Record<Density, string> = { compact: '7px', regular: '9px', comfy: '13px' };

```

Dans `web/src/strings.ts`, remplacer :

```ts
    deleteLabelText: 'Aucun message n’est supprimé : ceux qui n’avaient que cette étiquette vont dans Archivés.',
    deleteLabelConfirm: 'Supprimer',
    labelDeleted: (name: string) => `Étiquette « ${name} » supprimée`,
    send: 'Envoi',
    sendDelay: 'Annulation d’envoi',
    sendDelayDesc: 'Délai pour rappeler un message après l’envoi',
```

par :

```ts
    deleteLabelText: 'Aucun message n’est supprimé : ceux qui n’avaient que cette étiquette vont dans Archivés.',
    deleteLabelConfirm: 'Supprimer',
    labelDeleted: (name: string) => `Étiquette « ${name} » supprimée`,
    labelExists: (name: string) => `Une étiquette « ${name} » existe déjà.`,
    sigTooBig: 'Signature trop lourde (200 Ko au plus) : retirez une image.',
    send: 'Envoi',
    sendDelay: 'Annulation d’envoi',
    sendDelayDesc: 'Délai pour rappeler un message après l’envoi',
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
// Réglages (spec §7.4 ; portage de design/mail-settings.jsx) : catégories à gauche, panneau à droite,
// sur mobile liste puis panneau (« drill »). Compte : stocké sur le serveur ; appareil : localStorage.
import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react';
import { canNotify, unlockAudio } from '../app/notify';
import { ACCENTS, DENSITIES, FONTS, LIST_WIDTH, setPrefs, usePrefs, type Font } from '../app/prefs';
import type { Theme } from '../app/theme';
```

par :

```tsx
// Réglages (spec §7.4 ; portage de design/mail-settings.jsx) : catégories à gauche, panneau à droite,
// sur mobile liste puis panneau (« drill »). Compte : stocké sur le serveur ; appareil : localStorage.
import { useEffect, useRef, useState, type ChangeEvent, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react';
import { canNotify, unlockAudio } from '../app/notify';
import { ACCENTS, DENSITIES, FONTS, LIST_WIDTH, setPrefs, usePrefs, type Font } from '../app/prefs';
import type { Theme } from '../app/theme';
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
type Save = (patch: IdentityPatch) => Promise<boolean>;
const clean = (html: string) => sanitizeEmailHtml(html, { allowRemote: false, cid: () => undefined, editor: true }).html;
const SIG_IMAGE_MAX = 100_000; // la signature est stockée dans l'identité, recopiée dans chaque message

function Profile({ identity, onSave, onToast }: { identity: Identity; onSave: Save; onToast: (msg: string) => void }) {
  const current = { name: fromOf(identity).name ?? '', replyTo: identity.replyTo?.[0]?.email ?? '' };
  const [name, setName] = useState(current.name);
  const [replyTo, setReplyTo] = useState(current.replyTo);
  const [error, setError] = useState<string | null>(null);
  const commitName = () => {
    const n = name.trim();
    if (n !== current.name) void onSave({ name: n || identity.email }); // vide : nom par défaut de Stalwart (l'adresse)
  };
  const commitReplyTo = () => {
    const v = replyTo.trim();
    if (v === current.replyTo) return setError(null);
    const r = parseRecipients(v);
    if (v && (r.valid.length !== 1 || r.invalid.length)) return setError(t.settings.replyToInvalid);
    setError(null);
    void onSave({ replyTo: v ? [{ email: r.valid[0].email }] : null });
  };
  const enter = (e: { key: string; currentTarget: HTMLInputElement }) => e.key === 'Enter' && e.currentTarget.blur();
  return (
```

par :

```tsx
type Save = (patch: IdentityPatch) => Promise<boolean>;
const clean = (html: string) => sanitizeEmailHtml(html, { allowRemote: false, cid: () => undefined, editor: true }).html;
const SIG_IMAGE_MAX = 100_000; // la signature est stockée dans l'identité, recopiée dans chaque message
const SIG_MAX = 200_000; // signature complète (texte et images en data:), au-delà l'identité devient trop lourde

function Profile({ identity, onSave, onToast }: { identity: Identity; onSave: Save; onToast: (msg: string) => void }) {
  const current = { name: fromOf(identity).name ?? '', replyTo: identity.replyTo?.[0]?.email ?? '' };
  const [name, setName] = useState(current.name);
  const [replyTo, setReplyTo] = useState(current.replyTo);
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  // Valeurs courantes lues aussi à la fermeture des réglages (sans blur, la saisie serait perdue).
  const typed = useRef({ name, replyTo });
  typed.current = { name, replyTo };
  const save = useRef(onSave);
  save.current = onSave;
  const namePatch = (n: string) => (n.trim() !== current.name ? { name: n.trim() || identity.email } : null); // vide : nom par défaut de Stalwart
  const replyPatch = (v: string): IdentityPatch | null | 'invalid' => {
    if (v.trim() === current.replyTo) return null;
    const r = parseRecipients(v.trim());
    if (v.trim() && (r.valid.length !== 1 || r.invalid.length)) return 'invalid';
    return { replyTo: v.trim() ? [{ email: r.valid[0].email }] : null };
  };
  useEffect(
    () => () => {
      const n = namePatch(typed.current.name);
      const r = replyPatch(typed.current.replyTo);
      const patch = { ...n, ...(r && r !== 'invalid' ? r : {}) };
      if (Object.keys(patch).length) void save.current(patch);
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const commitName = () => {
    const n = namePatch(name);
    if (n) void onSave(n).then((ok) => setNameError(ok ? null : t.settings.saveFailed));
  };
  const commitReplyTo = () => {
    const r = replyPatch(replyTo);
    if (r === 'invalid') return setError(t.settings.replyToInvalid);
    setError(null);
    if (r) void onSave(r).then((ok) => setError(ok ? null : t.settings.saveFailed));
  };
  const enter = (e: { key: string; currentTarget: HTMLInputElement }) => e.key === 'Enter' && e.currentTarget.blur();
  return (
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
        </div>
      </div>
      <Card title={t.settings.identity} last>
        <Row title={t.settings.name} desc={t.settings.nameDesc}>
          <input className="set-input" aria-label={t.settings.name} value={name} placeholder={t.settings.namePlaceholder} onChange={(e) => setName(e.target.value)} onBlur={commitName} onKeyDown={enter} />
        </Row>
        <Row title={t.settings.address} desc={t.settings.addressDesc}>
          <div className="set-copy">
```

par :

```tsx
        </div>
      </div>
      <Card title={t.settings.identity} last>
        <Row title={t.settings.name} desc={nameError ?? t.settings.nameDesc}>
          <input className="set-input" aria-label={t.settings.name} aria-invalid={!!nameError} value={name} placeholder={t.settings.namePlaceholder} onChange={(e) => setName(e.target.value)} onBlur={commitName} onKeyDown={enter} />
        </Row>
        <Row title={t.settings.address} desc={t.settings.addressDesc}>
          <div className="set-copy">
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
    const raw = el?.innerHTML ?? '';
    const html = (htmlToText(raw).trim() || el?.querySelector('img')) ? clean(raw) : ''; // vide : pas de signature
    if (html === saved.current) return;
    void save.current({ htmlSignature: html, textSignature: htmlToText(html).trim() }).then((ok) => {
      if (ok) saved.current = html; // en cas d'échec, le prochain blur réessaie
    });
```

par :

```tsx
    const raw = el?.innerHTML ?? '';
    const html = (htmlToText(raw).trim() || el?.querySelector('img')) ? clean(raw) : ''; // vide : pas de signature
    if (html === saved.current) return;
    if (html.length > SIG_MAX) return onToast(t.settings.sigTooBig);
    void save.current({ htmlSignature: html, textSignature: htmlToText(html).trim() }).then((ok) => {
      if (ok) saved.current = html; // en cas d'échec, le prochain blur réessaie
    });
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
    document.execCommand(cmd, false, value);
  };
  const keep = (e: { preventDefault: () => void }) => e.preventDefault(); // le clic sur la barre garde la sélection
  const addLink = () => {
    const url = window.prompt(t.compose.linkPrompt, 'https://');
    if (url && /^(https?:|mailto:)/i.test(url.trim()) && url.trim() !== 'https://') exec('createLink', url.trim());
```

par :

```tsx
    document.execCommand(cmd, false, value);
  };
  const keep = (e: { preventDefault: () => void }) => e.preventDefault(); // le clic sur la barre garde la sélection
  // Collage assaini dès l'insertion (pas seulement à l'enregistrement) : ce qui s'affiche est ce qui sera gardé.
  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    const html = e.clipboardData.getData('text/html');
    e.preventDefault();
    if (html) exec('insertHTML', clean(html));
    else exec('insertText', e.clipboardData.getData('text/plain'));
  };
  const addLink = () => {
    const url = window.prompt(t.compose.linkPrompt, 'https://');
    if (url && /^(https?:|mailto:)/i.test(url.trim()) && url.trim() !== 'https://') exec('createLink', url.trim());
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
    e.target.value = '';
    if (!f) return;
    if (f.size > SIG_IMAGE_MAX) return onToast(t.settings.sigImageTooBig);
    exec('insertImage', await readDataUrl(f).catch(() => ''));
    commit();
  };
  return (
```

par :

```tsx
    e.target.value = '';
    if (!f) return;
    if (f.size > SIG_IMAGE_MAX) return onToast(t.settings.sigImageTooBig);
    const url = await readDataUrl(f).catch(() => null);
    if (!url) return onToast(t.compose.imageUnreadable);
    exec('insertImage', url);
    commit();
  };
  return (
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
        <button type="button" className="tb-btn" aria-label={t.compose.image} onMouseDown={keep} onClick={() => fileRef.current?.click()}><Icon name="image" size={16} /></button>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => void addImage(e)} />
      </div>
      <div ref={ref} className="rte sig-rte" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={t.settings.signature} data-placeholder={t.settings.sigPlaceholder} onBlur={commit} />
    </div>
  );
}
```

par :

```tsx
        <button type="button" className="tb-btn" aria-label={t.compose.image} onMouseDown={keep} onClick={() => fileRef.current?.click()}><Icon name="image" size={16} /></button>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => void addImage(e)} />
      </div>
      <div ref={ref} className="rte sig-rte" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={t.settings.signature} data-placeholder={t.settings.sigPlaceholder} onBlur={commit} onPaste={onPaste} />
    </div>
  );
}
```


- [ ] **Step 4: Lancer les tests et vérifier qu'ils passent**

Run: `cd web && npx vitest run src/app/prefs.test.ts src/app/labels.test.ts`
Expected: PASS.


- [ ] **Step 5: Vérifications**

Run: `cd web && npm run build && npm test`
Expected: build OK, Vitest tout vert.

Run: `bash tests/e2e-web.sh`
Expected: tous les scénarios Playwright passent.

Avant le commit, `git status` ne montre aucun fichier généré.


- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "fix(web): réglages synchronisés entre onglets, profil et signature fiabilisés, étiquettes par compte (issue #13)"
```


### Task 3: Notifications et comptes

**Files:**
- Modify: `web/src/jmap/store.ts`, `web/src/app/notify.ts`, `web/src/app/useToast.ts`, `web/src/app/MailApp.tsx`, `web/src/ui/Composer.tsx`, `web/src/strings.ts`
- Test: `web/src/jmap/store.test.ts`, `web/src/app/notify.test.ts`, `web/e2e/push.spec.ts`

**Interfaces:**
- Produces : `sync()` annonce une seule fois les arrivées de toutes ses pages (`created` vidé par `reset`) ; `useToast().offer` remplace une information secondaire précédente (`Toast.offered`) ; `MailApp` cumule les arrivées sur 6 s (`ARRIVAL_WINDOW_MS`) ; `chime()` au plus une fois par 10 s ; `unlockOnFirstGesture()` ; ouverture depuis une notification ignorée après un changement de compte ; relève des boîtes partagées suspendue onglet masqué, synchronisation au retour ; message `t.compose.noIdentity` quand le brouillon n'a pas d'identité.


- [ ] **Step 1: Tests (rouges)**

Dans `web/e2e/push.spec.ts`, remplacer :

```ts
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('stalmail.prefs')!).notify)).toBe(true);
});

test('après un redémarrage de Stalwart, le push reprend et rattrape', async ({ page }) => {
  test.setTimeout(180_000); // restart bloquant (≤ 60 s) + reprise SMTP (≤ 60 s) + push (≤ 60 s)
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
```

par :

```ts
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('stalmail.prefs')!).notify)).toBe(true);
});

test('arrivées rapprochées : le toast donne leur total au lieu de remplacer la première', async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await expect(messages(page).getByRole('option').first()).toBeVisible();
  const stamp = Date.now();
  sendMail(env('E2E_ALICE_EMAIL'), `rafale-a ${stamp}`);
  await expect(page.getByRole('status').getByText(/^Nouveau message — /)).toBeVisible({ timeout: 15_000 });
  sendMail(env('E2E_ALICE_EMAIL'), `rafale-b ${stamp}`);
  await expect(page.getByRole('status').getByText('2 nouveaux messages')).toBeVisible({ timeout: 15_000 });
});

test('après un redémarrage de Stalwart, le push reprend et rattrape', async ({ page }) => {
  test.setTimeout(180_000); // restart bloquant (≤ 60 s) + reprise SMTP (≤ 60 s) + push (≤ 60 s)
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
```

Dans `web/src/app/notify.test.ts`, remplacer :

```ts
import { describe, expect, it } from 'vitest';
import { summary } from './notify';

const mail = (name: string | null, subject: string | null, n = 1) => ({ id: `e${n}`, threadId: `t${n}`, from: name === null ? null : [{ name, email: `${name}@x.fr` }], subject });

```

par :

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chime, summary } from './notify';

const mail = (name: string | null, subject: string | null, n = 1) => ({ id: `e${n}`, threadId: `t${n}`, from: name === null ? null : [{ name, email: `${name}@x.fr` }], subject });

```

Dans `web/src/app/notify.test.ts`, remplacer :

```ts
    expect(summary([mail('Bob', 'a', 1), mail('Chloé', 'b', 2), mail('Dan', 'c', 3), mail('Eve', 'd', 4)])).toEqual({ title: '4 nouveaux messages', body: 'Bob, Chloé, Dan' });
  });
});
```

par :

```ts
    expect(summary([mail('Bob', 'a', 1), mail('Chloé', 'b', 2), mail('Dan', 'c', 3), mail('Eve', 'd', 4)])).toEqual({ title: '4 nouveaux messages', body: 'Bob, Chloé, Dan' });
  });
});

describe('son', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('une rafale d’arrivées ne sonne qu’une fois (10 s entre deux sons)', () => {
    let played = 0;
    const node = { connect: () => node, frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, start: () => played++, stop() {}, type: '' };
    vi.stubGlobal('AudioContext', class { state = 'running'; currentTime = 0; destination = {}; resume = async () => {}; createOscillator = () => node; createGain = () => node; });
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    chime();
    chime();
    vi.setSystemTime(111_000);
    chime();
    vi.useRealTimers();
    expect(played).toBe(2);
  });
});
```

Dans `web/src/jmap/store.test.ts`, remplacer :

```ts
    srv.arrive(item(3, { keywords: { $seen: true } })); // déjà lu ailleurs
    srv.arrive(item(4, { mailboxIds: { jk: true } })); // indésirable
    srv.arrive(item(5, { mailboxIds: { dr: true }, keywords: { $draft: true } })); // brouillon
    await s.sync();
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toEqual([['e2']]);
    expect(srv.calls('Email/get').at(-1)!.args).toMatchObject({ ids: ['e2', 'e3', 'e4', 'e5'] });
    off();
    srv.arrive(item(6));
    await s.sync();
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toHaveLength(1);
  });

```

par :

```ts
    srv.arrive(item(3, { keywords: { $seen: true } })); // déjà lu ailleurs
    srv.arrive(item(4, { mailboxIds: { jk: true } })); // indésirable
    srv.arrive(item(5, { mailboxIds: { dr: true }, keywords: { $draft: true } })); // brouillon
    await s.sync(); // l'annonce fait partie de la synchronisation : rien à attendre de plus
    expect(seen).toEqual([['e2']]);
    expect(srv.calls('Email/get').at(-1)!.args).toMatchObject({ ids: ['e2', 'e3', 'e4', 'e5'] });
    off();
    srv.arrive(item(6));
    await s.sync();
    expect(seen).toHaveLength(1);
  });

```

Dans `web/src/jmap/store.test.ts`, remplacer :

```ts
    const seen: string[][] = [];
    s.onNewMail((list) => seen.push(list.map((e) => e.id)));
    srv.arrive(item(2));
    await s.sync();
    await tick();
    expect(held).toBe(true);
    s.reset();
    open();
    await tick();
    expect(seen).toEqual([]);

    const s2 = await ready(srv);
```

par :

```ts
    const seen: string[][] = [];
    s.onNewMail((list) => seen.push(list.map((e) => e.id)));
    srv.arrive(item(2));
    const syncing = s.sync();
    await tick();
    expect(held).toBe(true);
    s.reset();
    open();
    await syncing;
    expect(seen).toEqual([]);

    const s2 = await ready(srv);
```

Dans `web/src/jmap/store.test.ts`, remplacer :

```ts
    s2.onNewMail((list) => got.push(list.map((e) => e.id)));
    srv.arrive(item(3));
    await s2.sync();
    await tick();
    expect(got).toEqual([['e3']]);
  });
});
```

par :

```ts
    s2.onNewMail((list) => got.push(list.map((e) => e.id)));
    srv.arrive(item(3));
    await s2.sync();
    expect(got).toEqual([['e3']]);
  });
});
```


- [ ] **Step 2: Lancer les tests et vérifier qu'ils échouent**

Run: `cd web && npx vitest run src/jmap/store.test.ts src/app/notify.test.ts`
Expected: FAIL — l'annonce n'est pas attendue par `sync()` (le test « reset pendant la relecture » bloque ou voit l'annonce) ; `chime` sonne deux fois en 10 s.


- [ ] **Step 3: Implémentation**

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
import { rolesOf, type Action, type ListItem, type ListParams, type View } from '../jmap/mail';
import { deleteDraft, fromOf, inliner, loadEmail, loadIdentities, pickIdentity, saveDraft, updateIdentity, type Identity, type IdentityPatch } from '../jmap/send';
import { startPush } from '../jmap/push';
import { useStore, type Store } from '../jmap/store';
import { t } from '../strings';
import { nameOf, type Label } from '../ui/bits';
import { Composer } from '../ui/Composer';
```

par :

```tsx
import { rolesOf, type Action, type ListItem, type ListParams, type View } from '../jmap/mail';
import { deleteDraft, fromOf, inliner, loadEmail, loadIdentities, pickIdentity, saveDraft, updateIdentity, type Identity, type IdentityPatch } from '../jmap/send';
import { startPush } from '../jmap/push';
import { useStore, type NewMail, type Store } from '../jmap/store';
import { t } from '../strings';
import { nameOf, type Label } from '../ui/bits';
import { Composer } from '../ui/Composer';
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
import { rememberAccount } from './account';
import { isMove, toastFor, viewActions } from './actions';
import { labelsOf, loadLabelColors, removeLabelColor, saveLabelColor } from './labels';
import { chime, summary, systemNotify } from './notify';
import { applyAppearance, getPrefs, usePrefs } from './prefs';
import { navigate, useRoute, withThread, type Route } from './route';
import { applyTheme, getTheme, type Theme } from './theme';
```

par :

```tsx
import { rememberAccount } from './account';
import { isMove, toastFor, viewActions } from './actions';
import { labelsOf, loadLabelColors, removeLabelColor, saveLabelColor } from './labels';
import { chime, summary, systemNotify, unlockOnFirstGesture } from './notify';
import { applyAppearance, getPrefs, usePrefs } from './prefs';
import { navigate, useRoute, withThread, type Route } from './route';
import { applyTheme, getTheme, type Theme } from './theme';
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
import { useToast } from './useToast';

const SHARED_POLL_MS = 60_000;

const viewOf = (r: Route): View | null =>
  r.name === 'folder' ? { kind: 'folder', folder: r.folder } : r.name === 'label' ? { kind: 'label', id: r.id } : r.name === 'search' ? { kind: 'search', q: r.q } : null;
```

par :

```tsx
import { useToast } from './useToast';

const SHARED_POLL_MS = 60_000;
const ARRIVAL_WINDOW_MS = 6_000; // durée d'un toast à action

const viewOf = (r: Route): View | null =>
  r.name === 'folder' ? { kind: 'folder', folder: r.folder } : r.name === 'label' ? { kind: 'label', id: r.id } : r.name === 'search' ? { kind: 'search', q: r.q } : null;
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
  useEffect(() => {
    let push: { stop: () => void } | undefined;
    let poll: ReturnType<typeof setInterval> | undefined;
    let cancelled = false;
    void store.load().then(() => {
      if (cancelled || !client.session()) return;
```

par :

```tsx
  useEffect(() => {
    let push: { stop: () => void } | undefined;
    let poll: ReturnType<typeof setInterval> | undefined;
    let onVisible: (() => void) | undefined;
    let cancelled = false;
    void store.load().then(() => {
      if (cancelled || !client.session()) return;
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
      // Boîtes partagées par un autre utilisateur : Stalwart n'envoie pas leurs changements sur le flux (seulement
      // ceux du compte et de ses groupes) ; relève périodique pour tout compte autre que le sien.
      const s = client.session()!;
      if (s.accountId !== s.primaryAccountId) poll = setInterval(() => void store.sync(), SHARED_POLL_MS);
    });
    return () => {
      cancelled = true;
      push?.stop();
      clearInterval(poll);
    };
  }, [store, client, boot]);

  // Arrivées : toast (sans écraser un « Annuler »), notification système en arrière-plan, son si activé.
  useEffect(
    () =>
      store.onNewMail((list) => {
        const open = (threadId?: string) => navigate(threadId ? { name: 'folder', folder: 'inbox', threadId } : { name: 'folder', folder: 'inbox' });
        const one = list.length === 1 ? list[0].threadId : undefined;
        offer(summary(list).title, { label: one ? t.notify.open : t.notify.see, run: () => open(one) });
        const p = getPrefs();
        if (p.notify) systemNotify(list, open);
        if (p.sound) chime();
      }),
    [store, offer],
  );

  const params = useMemo<ListParams | null>(() => (view ? { view, chip: mv.chip, date: mv.date, sort: mv.sort } : null), [viewKey, mv.chip, mv.date, mv.sort]); // eslint-disable-line react-hooks/exhaustive-deps

```

par :

```tsx
      // Boîtes partagées par un autre utilisateur : Stalwart n'envoie pas leurs changements sur le flux (seulement
      // ceux du compte et de ses groupes) ; relève périodique pour tout compte autre que le sien.
      const s = client.session()!;
      // Onglet masqué : pas de relève (elle reprend au retour, avec une synchronisation immédiate).
      if (s.accountId !== s.primaryAccountId) {
        poll = setInterval(() => document.visibilityState === 'visible' && void store.sync(), SHARED_POLL_MS);
        onVisible = () => document.visibilityState === 'visible' && void store.sync();
        document.addEventListener('visibilitychange', onVisible);
      }
    });
    return () => {
      cancelled = true;
      push?.stop();
      clearInterval(poll);
      if (onVisible) document.removeEventListener('visibilitychange', onVisible);
    };
  }, [store, client, boot]);

  // Arrivées : toast (sans écraser un « Annuler »), notification système en arrière-plan, son si activé.
  // Arrivées rapprochées (moins de 6 s) : le toast affiche leur total, pas seulement la dernière.
  const arrivals = useRef<{ at: number; list: NewMail[] }>({ at: 0, list: [] });
  useEffect(
    () =>
      store.onNewMail((list) => {
        const acct = client.session()?.accountId;
        // Ouvrir depuis une notification d'avant un changement de compte : on ne montre que l'application.
        const open = (threadId?: string) => {
          if (client.session()?.accountId !== acct) return;
          navigate(threadId ? { name: 'folder', folder: 'inbox', threadId } : { name: 'folder', folder: 'inbox' });
        };
        const prev = Date.now() - arrivals.current.at < ARRIVAL_WINDOW_MS ? arrivals.current.list : [];
        const all = [...prev, ...list.filter((m) => !prev.some((p) => p.id === m.id))];
        arrivals.current = { at: Date.now(), list: all };
        const one = all.length === 1 ? all[0].threadId : undefined;
        offer(summary(all).title, { label: one ? t.notify.open : t.notify.see, run: () => open(one) });
        const p = getPrefs();
        if (p.notify) systemNotify(list, open);
        if (p.sound) chime();
      }),
    [store, offer, client],
  );
  // Son activé : le contexte audio est débloqué au premier geste après un rechargement (Safari/iOS).
  useEffect(() => {
    if (!getPrefs().sound) return;
    const once = unlockOnFirstGesture();
    return () => {
      window.removeEventListener('pointerdown', once);
      window.removeEventListener('keydown', once);
    };
  }, []);

  const params = useMemo<ListParams | null>(() => (view ? { view, chip: mv.chip, date: mv.date, sort: mv.sort } : null), [viewKey, mv.chip, mv.date, mv.sort]); // eslint-disable-line react-hooks/exhaustive-deps

```

Dans `web/src/app/notify.ts`, remplacer :

```ts
    // audio indisponible
  }
}
export function chime() {
  try {
    audio ??= new AudioContext();
    void audio.resume();
```

par :

```ts
    // audio indisponible
  }
}
// À appeler au premier geste de la page si le son est activé (Safari/iOS : contexte audio bloqué après un rechargement).
export function unlockOnFirstGesture() {
  const once = () => {
    unlockAudio();
    window.removeEventListener('pointerdown', once);
    window.removeEventListener('keydown', once);
  };
  window.addEventListener('pointerdown', once);
  window.addEventListener('keydown', once);
  return once;
}

let lastChime = 0;
const CHIME_GAP_MS = 10_000; // une rafale d'arrivées ne sonne qu'une fois

export function chime() {
  if (Date.now() - lastChime < CHIME_GAP_MS) return;
  lastChime = Date.now();
  try {
    audio ??= new AudioContext();
    void audio.resume();
```

Dans `web/src/app/useToast.ts`, remplacer :

```ts
import { useCallback, useEffect, useRef, useState } from 'react';

export interface ToastAction { label: string; run: () => void }
export interface Toast { msg: string; action?: ToastAction }

export function useToast() {
  const [toast, setToast] = useState<Toast | null>(null);
```

par :

```ts
import { useCallback, useEffect, useRef, useState } from 'react';

export interface ToastAction { label: string; run: () => void }
export interface Toast { msg: string; action?: ToastAction; offered?: boolean }

export function useToast() {
  const [toast, setToast] = useState<Toast | null>(null);
```

Dans `web/src/app/useToast.ts`, remplacer :

```ts
    clearTimeout(timer.current);
    put(null);
  }, [put]);
  const show = useCallback((msg: string, action?: ToastAction, ms?: number) => {
    clearTimeout(timer.current);
    put({ msg, action });
    timer.current = setTimeout(() => put(null), ms ?? (action ? 6000 : 3600));
  }, [put]);
  // Information secondaire (arrivée d'un message) : jamais à la place d'un toast affiché (« Annuler », « Message envoyé »…).
  const offer = useCallback((msg: string, action?: ToastAction) => {
    if (!current.current) show(msg, action);
  }, [show]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { toast, show, offer, dismiss };
```

par :

```ts
    clearTimeout(timer.current);
    put(null);
  }, [put]);
  const show = useCallback((msg: string, action?: ToastAction, ms?: number, offered?: boolean) => {
    clearTimeout(timer.current);
    put({ msg, action, offered });
    timer.current = setTimeout(() => put(null), ms ?? (action ? 6000 : 3600));
  }, [put]);
  // Information secondaire (arrivée d'un message) : jamais à la place d'un toast affiché (« Annuler », « Message envoyé »…),
  // mais elle met à jour l'information secondaire précédente (arrivées rapprochées).
  const offer = useCallback((msg: string, action?: ToastAction) => {
    if (!current.current || current.current.offered) show(msg, action, undefined, true);
  }, [show]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { toast, show, offer, dismiss };
```

Dans `web/src/jmap/store.ts`, remplacer :

```ts
  let archiving: Promise<void> | null = null;
  let syncing: Promise<void> | null = null;
  let again = false;

  const set = (patch: Partial<StoreState>) => {
    state = { ...state, ...patch };
```

par :

```ts
  let archiving: Promise<void> | null = null;
  let syncing: Promise<void> | null = null;
  let again = false;
  const created: string[] = []; // arrivées relevées pendant la synchronisation en cours

  const set = (patch: Partial<StoreState>) => {
    state = { ...state, ...patch };
```

Dans `web/src/jmap/store.ts`, remplacer :

```ts
      // États avancés seulement une fois les rechargements réussis : sinon le prochain sync rejoue la différence.
      states.Mailbox = mailboxState;
      if (ec && ok) states.Email = ec.newState;
      if (ec && ok && ec.created.length) void announce(ec.created);
      if (ok && (mc.hasMoreChanges || ec?.hasMoreChanges)) again = true; // sinon : boucle serrée tant que les rechargements échouent
    } catch (e) {
      if (g !== gen) return;
```

par :

```ts
      // États avancés seulement une fois les rechargements réussis : sinon le prochain sync rejoue la différence.
      states.Mailbox = mailboxState;
      if (ec && ok) states.Email = ec.newState;
      if (ec && ok) created.push(...ec.created); // annoncés une seule fois, à la fin de la synchronisation
      if (ok && (mc.hasMoreChanges || ec?.hasMoreChanges)) again = true; // sinon : boucle serrée tant que les rechargements échouent
    } catch (e) {
      if (g !== gen) return;
```

Dans `web/src/jmap/store.ts`, remplacer :

```ts
        again = false;
        await syncOnce();
      } while (again);
    })().finally(() => {
      syncing = null;
    });
```

par :

```ts
        again = false;
        await syncOnce();
      } while (again);
      // Plusieurs pages de changements (hasMoreChanges) : une seule annonce pour toutes les arrivées.
      if (created.length) await announce(created.splice(0));
    })().finally(() => {
      syncing = null;
    });
```

Dans `web/src/jmap/store.ts`, remplacer :

```ts
    sync,
    reset() {
      gen++;
      pending = 0;
      archiving = null;
      cache.clear();
```

par :

```ts
    sync,
    reset() {
      gen++;
      created.length = 0;
      pending = 0;
      archiving = null;
      cache.clear();
```

Dans `web/src/strings.ts`, remplacer :

```ts
    imagesFailed: 'Impossible de recharger les images intégrées.',
    imageUnreadable: 'Image illisible.',
    sendFailed: 'L’envoi a échoué. Vérifiez le message et réessayez.',
    fwdHeader: '---------- Message transféré ----------',
    fromLabel: 'De :',
    dateLabel: 'Date :',
```

par :

```ts
    imagesFailed: 'Impossible de recharger les images intégrées.',
    imageUnreadable: 'Image illisible.',
    sendFailed: 'L’envoi a échoué. Vérifiez le message et réessayez.',
    noIdentity: 'Aucune adresse d’envoi disponible pour ce compte.',
    fwdHeader: '---------- Message transféré ----------',
    fromLabel: 'De :',
    dateLabel: 'Date :',
```

Dans `web/src/ui/Composer.tsx`, remplacer :

```tsx
      await queue.current;
      const d = await draft();
      if (d) ok = await props.current.onSend(d, draftId.current, (id) => (draftId.current = id));
      else props.current.onError(t.compose.sendFailed);
    } catch {
      props.current.onError(t.compose.sendFailed);
    }
```

par :

```tsx
      await queue.current;
      const d = await draft();
      if (d) ok = await props.current.onSend(d, draftId.current, (id) => (draftId.current = id));
      else props.current.onError(t.compose.noIdentity); // pas d'identité d'envoi (boîte partagée, identité introuvable)
    } catch {
      props.current.onError(t.compose.sendFailed);
    }
```


- [ ] **Step 4: Lancer les tests et vérifier qu'ils passent**

Run: `cd web && npx vitest run src/jmap/store.test.ts src/app/notify.test.ts`
Expected: PASS.


- [ ] **Step 5: Vérifications**

Run: `cd web && npm run build && npm test`
Expected: build OK, Vitest tout vert.

Run: `bash tests/e2e-web.sh`
Expected: tous les scénarios Playwright passent.

Avant le commit, `git status` ne montre aucun fichier généré.


- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "fix(web): arrivées annoncées une fois et cumulées, son limité et débloqué, relève suspendue en arrière-plan (issue #13)"
```


### Task 4: Réponses, éditeur, « Annuler »

**Files:**
- Modify: `web/src/jmap/compose.ts`, `web/src/jmap/mail.ts`, `web/src/ui/Reader.tsx`, `web/src/ui/Composer.tsx`, `web/src/ui/MailList.tsx`, `web/src/strings.ts`
- Test: `web/src/jmap/compose.test.ts`, `web/src/jmap/mail.test.ts`

**Interfaces:**
- Produces : `replyAllAdds(email, me): boolean` ; `replyRecipients` répond aux autres expéditeurs quand on figure parmi eux ; `inversePatch` ignore les chemins sans effet ; `Composer` : sélecteur d'images PNG/JPEG/GIF/WebP, échec de suppression signalé (`t.compose.draftDeleteFailed`), enregistrement reprogrammé après une confirmation de fermeture annulée ; commentaire du calcul d'`aria-setsize`.


- [ ] **Step 1: Tests (rouges)**

Dans `web/src/jmap/compose.test.ts`, remplacer :

```ts
  parseRecipients,
  quoteOf,
  replyDraft,
  replyRecipients,
  replySubject,
  textToHtml,
```

par :

```ts
  parseRecipients,
  quoteOf,
  replyDraft,
  replyAllAdds,
  replyRecipients,
  replySubject,
  textToHtml,
```

Dans `web/src/jmap/compose.test.ts`, remplacer :

```ts
    expect(replyRecipients(email({ from: [{ email: ME }], to: [{ email: 'ALICE@example.test' }, { email: 'bob@x.fr' }] }), 'reply', ME).to).toEqual([{ email: 'bob@x.fr' }]);
    expect(replyRecipients(email({ from: [{ email: ME }], to: [{ email: ME }] }), 'reply', ME).to).toEqual([{ email: ME }]); // note à soi-même
  });
  it('répondre à tous avec Reply-To : l’expéditeur d’origine reste en copie (issue #12)', () => {
    expect(replyRecipients(email({ replyTo: [{ email: 'liste@x.fr' }], cc: null }), 'replyAll', ME)).toEqual({
      to: [{ email: 'liste@x.fr' }],
```

par :

```ts
    expect(replyRecipients(email({ from: [{ email: ME }], to: [{ email: 'ALICE@example.test' }, { email: 'bob@x.fr' }] }), 'reply', ME).to).toEqual([{ email: 'bob@x.fr' }]);
    expect(replyRecipients(email({ from: [{ email: ME }], to: [{ email: ME }] }), 'reply', ME).to).toEqual([{ email: ME }]); // note à soi-même
  });
  it('expéditeurs « moi et un autre » : réponse à l’autre seulement (issue #13)', () => {
    expect(replyRecipients(email({ from: [{ email: ME }, { email: 'chef@x.fr' }] }), 'reply', ME).to).toEqual([{ email: 'chef@x.fr' }]);
  });
  it('« Répondre à tous » proposé seulement s’il ajoute quelqu’un (issue #13)', () => {
    expect(replyAllAdds(email(), ME)).toBe(true); // Carla et Dan en plus de Bob
    expect(replyAllAdds(email({ to: [{ email: ME }], cc: null }), ME)).toBe(false);
    expect(replyAllAdds(email({ from: [{ email: ME }], to: [{ email: 'bob@x.fr' }, { email: 'carla@x.fr' }], cc: null }), ME)).toBe(false); // son propre message : « Répondre » vise déjà tout le monde
  });
  it('répondre à tous avec Reply-To : l’expéditeur d’origine reste en copie (issue #12)', () => {
    expect(replyRecipients(email({ replyTo: [{ email: 'liste@x.fr' }], cc: null }), 'replyAll', ME)).toEqual({
      to: [{ email: 'liste@x.fr' }],
```

Dans `web/src/jmap/mail.test.ts`, remplacer :

```ts
    const e = em({ in: true }, { $seen: true });
    expect(inversePatch({ 'mailboxIds/in': null, 'mailboxIds/ar': true, 'keywords/$seen': null }, e)).toEqual({ 'mailboxIds/in': true, 'mailboxIds/ar': null, 'keywords/$seen': true });
  });
  it('remplacement complet → chemins des seules boîtes qui changent', () => {
    expect(inversePatch({ mailboxIds: { tr: true } }, em({ in: true, lb: true }))).toEqual({ 'mailboxIds/in': true, 'mailboxIds/lb': true, 'mailboxIds/tr': null });
    expect(inversePatch({ mailboxIds: { in: true } }, em({ in: true }))).toEqual({});
```

par :

```ts
    const e = em({ in: true }, { $seen: true });
    expect(inversePatch({ 'mailboxIds/in': null, 'mailboxIds/ar': true, 'keywords/$seen': null }, e)).toEqual({ 'mailboxIds/in': true, 'mailboxIds/ar': null, 'keywords/$seen': true });
  });
  it('chemin qui ne change rien (mot-clé déjà présent) : rien à défaire (issue #13)', () => {
    expect(inversePatch({ 'keywords/$junk': true, 'mailboxIds/jk': true }, em({ jk: true }, { $junk: true }))).toEqual({});
    expect(inversePatch({ 'keywords/$seen': null }, em({ in: true }))).toEqual({});
  });
  it('remplacement complet → chemins des seules boîtes qui changent', () => {
    expect(inversePatch({ mailboxIds: { tr: true } }, em({ in: true, lb: true }))).toEqual({ 'mailboxIds/in': true, 'mailboxIds/lb': true, 'mailboxIds/tr': null });
    expect(inversePatch({ mailboxIds: { in: true } }, em({ in: true }))).toEqual({});
```


- [ ] **Step 2: Lancer les tests et vérifier qu'ils échouent**

Run: `cd web && npx vitest run src/jmap/compose.test.ts src/jmap/mail.test.ts`
Expected: FAIL — `replyAllAdds` absent ; « moi et un autre » répond aux destinataires d'origine ; `inversePatch` renvoie des chemins sans effet.


- [ ] **Step 3: Implémentation**

Dans `web/src/jmap/compose.ts`, remplacer :

```ts
  const viaReplyTo = !!e.replyTo?.length;
  const from = viaReplyTo ? e.replyTo! : (e.from ?? []);
  // Réponse à son propre message : on répond aux destinataires d'origine, sauf à soi (une note à soi-même reste à soi).
  const others = (e.to ?? []).filter((a) => !mine(a));
  const to = from.length && from.every(mine) ? (others.length ? others : (e.to ?? [])) : from;
  if (mode === 'reply') return { to, cc: [] };
  const seen = new Set(to.map((a) => a.email.toLowerCase()));
  // Avec Reply-To, l'expéditeur d'origine reste en copie de « Répondre à tous ».
```

par :

```ts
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
```

Dans `web/src/jmap/compose.ts`, remplacer :

```ts
  return { to, cc };
}

export function threadHeaders(e: FullEmail): { inReplyTo: string[] | null; references: string[] | null } {
  if (!e.messageId?.length) return { inReplyTo: null, references: null };
  return { inReplyTo: e.messageId, references: [...new Set([...(e.references ?? []), ...e.messageId])] };
```

par :

```ts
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
```

Dans `web/src/jmap/mail.ts`, remplacer :

```ts
export function inversePatch(p: Patch, e: EmailState): Patch {
  const inv: Patch = {};
  const put = (field: 'mailboxIds' | 'keywords', id: string) => (inv[`${field}/${id}`] = e[field][id] ? true : null);
  for (const [k, v] of Object.entries(p)) {
    if (k === 'mailboxIds' || k === 'keywords') {
      const after = v as Flags;
      for (const id of new Set([...Object.keys(e[k]), ...Object.keys(after)])) if (!!e[k][id] !== !!after[id]) put(k, id);
    } else {
      const i = k.indexOf('/');
      put(k.slice(0, i) as 'mailboxIds' | 'keywords', k.slice(i + 1));
    }
  }
  return inv;
```

par :

```ts
export function inversePatch(p: Patch, e: EmailState): Patch {
  const inv: Patch = {};
  const put = (field: 'mailboxIds' | 'keywords', id: string) => (inv[`${field}/${id}`] = e[field][id] ? true : null);
  const changes = (field: 'mailboxIds' | 'keywords', id: string, v: unknown) => !!e[field][id] !== (v === true);
  for (const [k, v] of Object.entries(p)) {
    if (k === 'mailboxIds' || k === 'keywords') {
      const after = v as Flags;
      for (const id of new Set([...Object.keys(e[k]), ...Object.keys(after)])) if (!!e[k][id] !== !!after[id]) put(k, id);
    } else {
      const i = k.indexOf('/');
      const field = k.slice(0, i) as 'mailboxIds' | 'keywords';
      if (changes(field, k.slice(i + 1), v)) put(field, k.slice(i + 1)); // chemin sans effet : rien à défaire
    }
  }
  return inv;
```

Dans `web/src/strings.ts`, remplacer :

```ts
    imageUnreadable: 'Image illisible.',
    sendFailed: 'L’envoi a échoué. Vérifiez le message et réessayez.',
    noIdentity: 'Aucune adresse d’envoi disponible pour ce compte.',
    fwdHeader: '---------- Message transféré ----------',
    fromLabel: 'De :',
    dateLabel: 'Date :',
```

par :

```ts
    imageUnreadable: 'Image illisible.',
    sendFailed: 'L’envoi a échoué. Vérifiez le message et réessayez.',
    noIdentity: 'Aucune adresse d’envoi disponible pour ce compte.',
    draftDeleteFailed: 'Le brouillon n’a pas pu être supprimé : il reste dans Brouillons.',
    fwdHeader: '---------- Message transféré ----------',
    fromLabel: 'De :',
    dateLabel: 'Date :',
```

Dans `web/src/ui/Composer.tsx`, remplacer :

```tsx
      if (closed.current || (!dirty.current && !saving.current) || isEmpty()) return;
      clearTimeout(timer.current);
      void save();
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onUnload);
```

par :

```tsx
      if (closed.current || (!dirty.current && !saving.current) || isEmpty()) return;
      clearTimeout(timer.current);
      void save();
      // Confirmation annulée (l'utilisateur reste) : l'enregistrement automatique reste programmé.
      timer.current = setTimeout(() => void save(), 1500);
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onUnload);
```

Dans `web/src/ui/Composer.tsx`, remplacer :

```tsx
    // Brouillon rouvert puis vidé : il n'y a plus rien à garder (issue #12).
    // Sauf pendant le chargement des images d'un brouillon rouvert ou un téléversement : le corps vide n'est pas définitif.
    if (isEmpty() && draftId.current && !loading.current && !uploadingNow.current) {
      await props.current.deleteDraft(draftId.current).catch(() => undefined);
      return props.current.onClose(false);
    }
    props.current.onClose(!!draftId.current);
```

par :

```tsx
    // Brouillon rouvert puis vidé : il n'y a plus rien à garder (issue #12).
    // Sauf pendant le chargement des images d'un brouillon rouvert ou un téléversement : le corps vide n'est pas définitif.
    if (isEmpty() && draftId.current && !loading.current && !uploadingNow.current) {
      await props.current.deleteDraft(draftId.current).catch(() => props.current.onError(t.compose.draftDeleteFailed));
      return props.current.onClose(false);
    }
    props.current.onClose(!!draftId.current);
```

Dans `web/src/ui/Composer.tsx`, remplacer :

```tsx
    clearTimeout(timer.current);
    closed.current = true;
    await queue.current;
    if (draftId.current) await props.current.deleteDraft(draftId.current).catch(() => undefined);
    props.current.onClose(false);
  }

```

par :

```tsx
    clearTimeout(timer.current);
    closed.current = true;
    await queue.current;
    if (draftId.current) await props.current.deleteDraft(draftId.current).catch(() => props.current.onError(t.compose.draftDeleteFailed));
    props.current.onClose(false);
  }

```

Dans `web/src/ui/Composer.tsx`, remplacer :

```tsx
          </div>
        )}
        <input ref={fileRef} type="file" multiple hidden onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
        <input ref={imageRef} type="file" accept="image/*" hidden onChange={(e) => void onPickImage(e)} />
        {showFormat && (
          <div className="composer-toolbar">
            <button type="button" className="tb-btn" aria-label={t.compose.undo} onMouseDown={tb} onClick={() => exec('undo')}><Icon name="undo" size={16} /></button>
```

par :

```tsx
          </div>
        )}
        <input ref={fileRef} type="file" multiple hidden onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
        <input ref={imageRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => void onPickImage(e)} />
        {showFormat && (
          <div className="composer-toolbar">
            <button type="button" className="tb-btn" aria-label={t.compose.undo} onMouseDown={tb} onClick={() => exec('undo')}><Icon name="undo" size={16} /></button>
```

Dans `web/src/ui/MailList.tsx`, remplacer :

```tsx
  const selIndex = items.findIndex((i) => i.threadId === p.selectedId);
  const tabIndex = selIndex >= range.startIndex && selIndex <= range.endIndex ? selIndex : Math.min(range.startIndex, items.length - 1);
  const pinnedCount = items.filter(pinnedOf).length;
  const setSize = Math.max(items.length, pinnedCount + (list?.total ?? 0));
  const emptyText = p.query ? t.list.emptySearch : p.date.id !== 'all' ? t.list.emptyDate : t.list.emptyFolder;

```

par :

```tsx
  const selIndex = items.findIndex((i) => i.threadId === p.selectedId);
  const tabIndex = selIndex >= range.startIndex && selIndex <= range.endIndex ? selIndex : Math.min(range.startIndex, items.length - 1);
  const pinnedCount = items.filter(pinnedOf).length;
  // list.total compte les « autres » seulement (requête sans les épinglés) : les épinglés s'y ajoutent.
  const setSize = Math.max(items.length, pinnedCount + (list?.total ?? 0));
  const emptyText = p.query ? t.list.emptySearch : p.date.id !== 'all' ? t.list.emptyDate : t.list.emptyFolder;

```

Dans `web/src/ui/Reader.tsx`, remplacer :

```tsx
import type { ViewActions } from '../app/actions';
import { fullDate } from '../app/format';
import { useFocusTrap } from '../app/useFocusTrap';
import { forwardInit, replyDraft, replyInit, replyRecipients, type ComposeInit, type Draft } from '../jmap/compose';
import type { Action, Address, FullEmail } from '../jmap/mail';
import { fromOf, type Identity } from '../jmap/send';
import type { ThreadState } from '../jmap/store';
```

par :

```tsx
import type { ViewActions } from '../app/actions';
import { fullDate } from '../app/format';
import { useFocusTrap } from '../app/useFocusTrap';
import { forwardInit, replyAllAdds, replyDraft, replyInit, replyRecipients, type ComposeInit, type Draft } from '../jmap/compose';
import type { Action, Address, FullEmail } from '../jmap/mail';
import { fromOf, type Identity } from '../jmap/send';
import type { ThreadState } from '../jmap/store';
```

Dans `web/src/ui/Reader.tsx`, remplacer :

```tsx
  const spam = acts.spam;
  const quoteDate = last ? fullDate(last.sentAt ?? last.receivedAt) : '';
  // « Répondre à tous » seulement s'il ajoute quelqu'un à « Répondre » (soi et doublons exclus).
  const all = last ? replyRecipients(last, 'replyAll', me) : null;
  const replyAllUseful = !!all && (all.cc.length > 0 || all.to.length > 1);
  const closeReply = () => {
    if (thread) drafts.current.delete(thread.id);
    setReplyMode(null);
```

par :

```tsx
  const spam = acts.spam;
  const quoteDate = last ? fullDate(last.sentAt ?? last.receivedAt) : '';
  // « Répondre à tous » seulement s'il ajoute quelqu'un à « Répondre » (soi et doublons exclus).
  const replyAllUseful = !!last && replyAllAdds(last, me);
  const closeReply = () => {
    if (thread) drafts.current.delete(thread.id);
    setReplyMode(null);
```


- [ ] **Step 4: Lancer les tests et vérifier qu'ils passent**

Run: `cd web && npx vitest run src/jmap/compose.test.ts src/jmap/mail.test.ts`
Expected: PASS.


- [ ] **Step 5: Vérifications**

Run: `cd web && npm run build && npm test`
Expected: build OK, Vitest tout vert.

Run: `bash tests/e2e-web.sh`
Expected: tous les scénarios Playwright passent.

Avant le commit, `git status` ne montre aucun fichier généré.


- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "fix(web): « Répondre à tous » utile seulement, expéditeurs multiples, éditeur et « Annuler » affinés (issue #13)"
```


### Task 5: Tests et CI

**Files:**
- Create: `web/src/app/account.test.ts`
- Modify: `.github/workflows/{web,install,release,claude,claude-code-review}.yml`, `tests/e2e-web.sh`, `tests/stack.sh`, `tests/e2e-install.sh`, `web/e2e/seed.ts`, `web/e2e/compose.spec.ts`, `web/e2e/settings.spec.ts`

**Interfaces:**
- Produces : `actions/checkout` v7.0.1 et `actions/setup-node` v7.0.0 épinglés par SHA dans tous les workflows ; `E2E_API_URL` exporté par `tests/e2e-web.sh` ; `seed` idempotent ; scénario « annuler » vérifié par `undoStatus: canceled` (sans attente de 15 s) ; remise à zéro d'identité vérifiée ; contrôle d'icônes non vide dans `stack.sh` ; `e2e-install.sh` sur versions fictives 90.0.x.


- [ ] **Step 1: Modifications**

Dans `.github/workflows/claude-code-review.yml`, remplacer :

```yaml

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
        with:
          fetch-depth: 1

```

par :

```yaml

    steps:
      - name: Checkout repository
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 1

```

Dans `.github/workflows/claude.yml`, remplacer :

```yaml
      actions: read # Required for Claude to read CI results on PRs
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
        with:
          fetch-depth: 1

```

par :

```yaml
      actions: read # Required for Claude to read CI results on PRs
    steps:
      - name: Checkout repository
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 1

```

Dans `.github/workflows/install.yml`, remplacer :

```yaml
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4
        with:
          fetch-depth: 0
      - name: Dépendances
```

par :

```yaml
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0
      - name: Dépendances
```

Dans `.github/workflows/release.yml`, remplacer :

```yaml
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4
        with:
          fetch-depth: 0
      - name: Tag sur un commit de main
```

par :

```yaml
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0
      - name: Tag sur un commit de main
```

Dans `.github/workflows/web.yml`, remplacer :

```yaml
      run:
        working-directory: web
    steps:
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4
      - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4
        with:
          node-version: 24
          cache: npm
```

par :

```yaml
      run:
        working-directory: web
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - uses: actions/setup-node@820762786026740c76f36085b0efc47a31fe5020 # v7.0.0
        with:
          node-version: 24
          cache: npm
```

Dans `.github/workflows/web.yml`, remplacer :

```yaml
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4
      - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4
        with:
          node-version: 24
          cache: npm
```

par :

```yaml
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - uses: actions/setup-node@820762786026740c76f36085b0efc47a31fe5020 # v7.0.0
        with:
          node-version: 24
          cache: npm
```

Dans `tests/e2e-web.sh`, remplacer :

```bash
export E2E_BASE_URL=https://localhost E2E_INSTALL_DIR=$W E2E_ALICE_EMAIL=alice@example.test E2E_ALICE_PASSWORD
export E2E_TOTP_EMAIL=totp@example.test E2E_TOTP_PASSWORD=totp-e2e-password E2E_TOTP_SECRET=$TOTP_SECRET
export E2E_PERF_EMAIL=perf@example.test E2E_PERF_PASSWORD=perf-e2e-password
cd "$ROOT/web"
npx playwright test
```

par :

```bash
export E2E_BASE_URL=https://localhost E2E_INSTALL_DIR=$W E2E_ALICE_EMAIL=alice@example.test E2E_ALICE_PASSWORD
export E2E_TOTP_EMAIL=totp@example.test E2E_TOTP_PASSWORD=totp-e2e-password E2E_TOTP_SECRET=$TOTP_SECRET
export E2E_PERF_EMAIL=perf@example.test E2E_PERF_PASSWORD=perf-e2e-password
E2E_API_URL="http://127.0.0.1:$(bash -c 'source ./install.sh; env_get STALWART_API_PORT')"
export E2E_API_URL
cd "$ROOT/web"
npx playwright test
```

Dans `tests/stack.sh`, remplacer :

```bash
t "PWA : manifeste servi en JSON de manifeste, sans cache" \
  bash -c 'grep -qi "^content-type: application/manifest+json" <<<"$1" && grep -qi "^cache-control: no-cache" <<<"$1"' _ "$(hdr https://localhost:8444/manifest.webmanifest)"
t "PWA : icônes du manifeste servies" \
  bash -c 'for i in $(curl -sk https://localhost:8444/manifest.webmanifest | jq -r ".icons[].src"); do [[ $(curl -sk -o /dev/null -w "%{http_code}" "https://localhost:8444$i") == 200 ]] || exit 1; done'
t "HTTP → HTTPS avec le port 8444" \
  test "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' http://localhost/boite?x=1)" = "308 https://localhost:8444/boite?x=1"
t "challenge ACME relayé à Stalwart (pas de redirection)" \
```

par :

```bash
t "PWA : manifeste servi en JSON de manifeste, sans cache" \
  bash -c 'grep -qi "^content-type: application/manifest+json" <<<"$1" && grep -qi "^cache-control: no-cache" <<<"$1"' _ "$(hdr https://localhost:8444/manifest.webmanifest)"
t "PWA : icônes du manifeste servies" \
  bash -c 'icons=$(curl -sk https://localhost:8444/manifest.webmanifest | jq -r ".icons[].src"); [[ -n $icons ]] || exit 1; for i in $icons; do [[ $(curl -sk -o /dev/null -w "%{http_code}" "https://localhost:8444$i") == 200 ]] || exit 1; done'
t "HTTP → HTTPS avec le port 8444" \
  test "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' http://localhost/boite?x=1)" = "308 https://localhost:8444/boite?x=1"
t "challenge ACME relayé à Stalwart (pas de redirection)" \
```

Dans `web/e2e/compose.spec.ts`, remplacer :

```ts
import { expect, test, type Page } from '@playwright/test';
import { emailsBySubject, env, expectInbox, roleId, row, signIn } from './helpers';

const alice = () => env('E2E_ALICE_EMAIL');

```

par :

```ts
import { expect, test, type Page } from '@playwright/test';
import { emailsBySubject, env, expectInbox, jmap, roleId, row, signIn } from './helpers';

const alice = () => env('E2E_ALICE_EMAIL');

```

Dans `web/e2e/compose.spec.ts`, remplacer :

```ts
  await expect(page.getByRole('status').getByText('Message programmé — envoi dans 10 s')).toBeVisible();
  await page.getByRole('status').getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByRole('dialog', { name: 'Rédaction' }).getByLabel('Objet')).toHaveValue(subject);
  await page.waitForTimeout(15_000); // au-delà du délai : le serveur n'a rien livré
  const drafts = (await roleId('drafts'))!;
  const inbox = (await roleId('inbox'))!;
  const emails = await emailsBySubject(subject);
```

par :

```ts
  await expect(page.getByRole('status').getByText('Message programmé — envoi dans 10 s')).toBeVisible();
  await page.getByRole('status').getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByRole('dialog', { name: 'Rédaction' }).getByLabel('Objet')).toHaveValue(subject);
  // La soumission est annulée côté serveur (undoStatus « canceled ») : plus besoin d'attendre la fin du délai.
  await expect
    .poll(async () => (await jmap([['EmailSubmission/get', { ids: null }, 'g']]))[0][1].list.map((s: { undoStatus: string }) => s.undoStatus))
    .toContain('canceled');
  const drafts = (await roleId('drafts'))!;
  const inbox = (await roleId('inbox'))!;
  const emails = await emailsBySubject(subject);
```

Dans `web/e2e/seed.ts`, remplacer :

```ts
  };
  const [[, q]] = await call([['Mailbox/query', { accountId, filter: { role: 'inbox' } }, 'q']]);
  const inbox = q.ids[0];
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const email1 = (i: number) => ({
    mailboxIds: { [inbox]: true },
```

par :

```ts
  };
  const [[, q]] = await call([['Mailbox/query', { accountId, filter: { role: 'inbox' } }, 'q']]);
  const inbox = q.ids[0];
  // Idempotent : on ne crée que ce qui manque (relance du scénario sur la même installation).
  const [[, have]] = await call([['Email/query', { accountId, filter: { inMailbox: inbox }, limit: 0, calculateTotal: true }, 'h']]);
  const first = have.total as number;
  if (first >= count) return;
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const email1 = (i: number) => ({
    mailboxIds: { [inbox]: true },
```

Dans `web/e2e/seed.ts`, remplacer :

```ts
    bodyValues: { b: { value: `Bonjour,\n\nmessage de charge n° ${i} pour le protocole de performance.\n` } },
    textBody: [{ partId: 'b', type: 'text/plain' }],
  });
  for (let start = 0; start < count; start += BATCH * CALLS) {
    const calls = [];
    for (let c = 0; c < CALLS && start + c * BATCH < count; c++) {
      const from = start + c * BATCH;
```

par :

```ts
    bodyValues: { b: { value: `Bonjour,\n\nmessage de charge n° ${i} pour le protocole de performance.\n` } },
    textBody: [{ partId: 'b', type: 'text/plain' }],
  });
  for (let start = first; start < count; start += BATCH * CALLS) {
    const calls = [];
    for (let c = 0; c < CALLS && start + c * BATCH < count; c++) {
      const from = start + c * BATCH;
```

Dans `web/e2e/settings.spec.ts`, remplacer :

```ts
async function resetIdentity() {
  const ids = (await jmap([['Identity/get', {}, 'g']]))[0][1].list.filter((i: { email: string }) => i.email === env('E2E_ALICE_EMAIL'));
  const update = Object.fromEntries(ids.map((i: { id: string; email: string }) => [i.id, { name: i.email, replyTo: null, htmlSignature: '', textSignature: '' }]));
  await jmap([['Identity/set', { update }, 's']]);
}

test('profil et signature : enregistrés sur le serveur, repris à l’envoi', async ({ page }) => {
```

par :

```ts
async function resetIdentity() {
  const ids = (await jmap([['Identity/get', {}, 'g']]))[0][1].list.filter((i: { email: string }) => i.email === env('E2E_ALICE_EMAIL'));
  const update = Object.fromEntries(ids.map((i: { id: string; email: string }) => [i.id, { name: i.email, replyTo: null, htmlSignature: '', textSignature: '' }]));
  const r = await jmap([['Identity/set', { update }, 's']]);
  expect(r[0][1].notUpdated ?? null).toBeNull(); // remise à zéro vérifiée : les autres scénarios en dépendent
}

test('profil et signature : enregistrés sur le serveur, repris à l’envoi', async ({ page }) => {
```

Créer `web/src/app/account.test.ts` :

```ts
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { rememberAccount, restoreAccount } from './account';

describe('compte actif de l’onglet', () => {
  it('retenu, repris au rechargement, oublié à la déconnexion', () => {
    const chosen: string[] = [];
    const client = { setAccount: (id: string) => void chosen.push(id) };
    restoreAccount(client);
    expect(chosen).toEqual([]); // rien de retenu : compte principal
    rememberAccount('grp');
    restoreAccount(client);
    expect(chosen).toEqual(['grp']);
    rememberAccount(null);
    restoreAccount(client);
    expect(chosen).toEqual(['grp']);
    expect(sessionStorage.getItem('stalmail.account')).toBeNull();
  });
});
```


- [ ] **Step 2: Vérifications**

Run: `cd web && npm run build && npm test`
Expected: build OK, Vitest tout vert.

Run: `bash tests/e2e-web.sh`
Expected: tous les scénarios Playwright passent.

Run: `bash tests/stack.sh`
Expected: `# 21 ok, 0 échec(s)`.

Run: `bash tests/e2e-install.sh`
Expected: `# 81 ok, 0 échec(s)`.

Run: `docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:latest && shellcheck tests/e2e-web.sh tests/stack.sh tests/e2e-install.sh`
Expected: aucune sortie.

Avant le commit, `git status` ne montre aucun fichier généré.


- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "ci: actions Node 24 ; tests plus fiables (annulation vérifiée, injection idempotente, versions fictives) (issue #13)"
```


### Task 6: Finitions et version 0.1.1

**Files:**
- Modify: `web/index.html`, `web/public/manifest.webmanifest`, `web/src/app/theme.ts`, `web/src/main.tsx`, `README.md`, `CHANGELOG.md`, `VERSION`, `web/package.json` (via npm)
- Test: `web/src/app/theme.test.ts`, `web/e2e/pwa.spec.ts`

**Interfaces:**
- Produces : deux balises `theme-color` (clair/sombre selon le système) alignées par `applyTheme` sur le thème choisi ; `theme_color` du manifeste `#f6f6f4` ; italique Newsreader ; README (visibilité du paquet GHCR) ; version 0.1.1 et section `CHANGELOG` datée.


- [ ] **Step 1: Tests (rouges)**

Dans `tests/e2e-install.sh`, remplacer :

```bash
#!/usr/bin/env bash
# Test de bout en bout d'install.sh en mode localhost, dans une copie du dépôt.
# shellcheck disable=SC2016  # les bash -c de t() sont volontairement en apostrophes
# Construit puis supprime des images locales stalmail-web:0.1.x (portée : toute la machine).
# Détruit le projet compose « stalmail-e2e ». Ports utilisés : 25, 80, 443, 465, 993, 4190, 8443, 18080.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
```

par :

```bash
#!/usr/bin/env bash
# Test de bout en bout d'install.sh en mode localhost, dans une copie du dépôt.
# shellcheck disable=SC2016  # les bash -c de t() sont volontairement en apostrophes
# Construit puis supprime des images locales stalmail-web:90.0.x (versions fictives, distinctes des vraies : portée toute la machine).
# Détruit le projet compose « stalmail-e2e ». Ports utilisés : 25, 80, 443, 465, 993, 4190, 8443, 18080.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
```

Dans `tests/e2e-install.sh`, remplacer :

```bash
W=$(mktemp -d)
export COMPOSE_PROJECT_NAME=stalmail-e2e
export MAIL_HOSTNAME=localhost MAIL_DOMAIN=example.test ADMIN_EMAIL=alice@example.test STALMAIL_ASSUME_YES=1
cleanup() { (cd "$W" && docker compose -p "$COMPOSE_PROJECT_NAME" down -v --remove-orphans >/dev/null 2>&1) || true; docker rmi stalmail-web:0.1.1 stalmail-web:0.1.2 stalmail-web:0.1.3 >/dev/null 2>&1 || true; rm -rf "$W" "$TMPDIR"; }
trap cleanup EXIT

cp -a "$ROOT/." "$W/"
```

par :

```bash
W=$(mktemp -d)
export COMPOSE_PROJECT_NAME=stalmail-e2e
export MAIL_HOSTNAME=localhost MAIL_DOMAIN=example.test ADMIN_EMAIL=alice@example.test STALMAIL_ASSUME_YES=1
cleanup() { (cd "$W" && docker compose -p "$COMPOSE_PROJECT_NAME" down -v --remove-orphans >/dev/null 2>&1) || true; docker rmi stalmail-web:90.0.1 stalmail-web:90.0.2 stalmail-web:90.0.3 >/dev/null 2>&1 || true; rm -rf "$W" "$TMPDIR"; }
trap cleanup EXIT

cp -a "$ROOT/." "$W/"
```

Dans `tests/e2e-install.sh`, remplacer :

```bash
webmail_image() { docker inspect -f '{{.Config.Image}}' "$(docker compose -p "$COMPOSE_PROJECT_NAME" ps -q stalmail-web)"; }

# --- upgrade réel réussi (version différente : l'image du webmail porte la version cible) ---
make_tag 0.1.1
before=$(nb_archives)
if env STALMAIL_VERSION=9.9.9 ./install.sh upgrade 0.1.1 >out-upgrade-ok.txt 2>&1; then rc=0; else rc=$?; cat out-upgrade-ok.txt; fi
t "upgrade réel : réussi" test "$rc" = 0
t "upgrade réel : annoncé" grep -q "Mise à jour vers 0.1.1 terminée" out-upgrade-ok.txt
t "upgrade réel : STALMAIL_VERSION=0.1.1" test "$(envv STALMAIL_VERSION)" = 0.1.1
t "upgrade réel : HEAD sur v0.1.1" test "$(git rev-parse HEAD)" = "$(git rev-parse 'v0.1.1^{commit}')"
t "upgrade réel : webmail en stalmail-web:0.1.1" test "$(webmail_image)" = stalmail-web:0.1.1
t "upgrade réel : sauvegarde créée" test "$(nb_archives)" -gt "$before"
t "upgrade réel : compte alice présent" test "$(echo '[["x:Account/query",{"filter":{"name":"alice"}},"q"]]' | api | jq -r '.methodResponses[0][1].ids | length')" = 1
t "upgrade réel : santé OK" bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; health_check'
t "upgrade réel : image de l'ancienne version supprimée" bash -c '! docker image inspect stalmail-web:$1 >/dev/null 2>&1' _ "$cur"
cur=0.1.1

# --- upgrade vers une image introuvable : échec au pull, avant toute sauvegarde ni modification ---
prev=$(git rev-parse HEAD)
before=$(nb_archives)
make_tag 0.1.2 -e 's#(stalwartlabs/stalwart:v0\.16\.24)@sha256:[0-9a-f]{64}#\1@sha256:0000000000000000000000000000000000000000000000000000000000000000#'
if ./install.sh upgrade 0.1.2 >out-rollback.txt 2>&1; then rc=0; else rc=$?; fi
t "pull en échec : upgrade signalé en échec" test "$rc" != 0
t "pull en échec : annoncé, rien modifié" grep -q "images impossible : mise à jour annulée" out-rollback.txt
t "pull en échec : aucune sauvegarde créée" test "$(nb_archives)" = "$before"
```

par :

```bash
webmail_image() { docker inspect -f '{{.Config.Image}}' "$(docker compose -p "$COMPOSE_PROJECT_NAME" ps -q stalmail-web)"; }

# --- upgrade réel réussi (version différente : l'image du webmail porte la version cible) ---
make_tag 90.0.1
before=$(nb_archives)
if env STALMAIL_VERSION=9.9.9 ./install.sh upgrade 90.0.1 >out-upgrade-ok.txt 2>&1; then rc=0; else rc=$?; cat out-upgrade-ok.txt; fi
t "upgrade réel : réussi" test "$rc" = 0
t "upgrade réel : annoncé" grep -q "Mise à jour vers 90.0.1 terminée" out-upgrade-ok.txt
t "upgrade réel : STALMAIL_VERSION=90.0.1" test "$(envv STALMAIL_VERSION)" = 90.0.1
t "upgrade réel : HEAD sur v90.0.1" test "$(git rev-parse HEAD)" = "$(git rev-parse 'v90.0.1^{commit}')"
t "upgrade réel : webmail en stalmail-web:90.0.1" test "$(webmail_image)" = stalmail-web:90.0.1
t "upgrade réel : sauvegarde créée" test "$(nb_archives)" -gt "$before"
t "upgrade réel : compte alice présent" test "$(echo '[["x:Account/query",{"filter":{"name":"alice"}},"q"]]' | api | jq -r '.methodResponses[0][1].ids | length')" = 1
t "upgrade réel : santé OK" bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; health_check'
t "upgrade réel : image de l'ancienne version supprimée" bash -c '! docker image inspect stalmail-web:$1 >/dev/null 2>&1' _ "$cur"
cur=90.0.1

# --- upgrade vers une image introuvable : échec au pull, avant toute sauvegarde ni modification ---
prev=$(git rev-parse HEAD)
before=$(nb_archives)
make_tag 90.0.2 -e 's#(stalwartlabs/stalwart:v0\.16\.24)@sha256:[0-9a-f]{64}#\1@sha256:0000000000000000000000000000000000000000000000000000000000000000#'
if ./install.sh upgrade 90.0.2 >out-rollback.txt 2>&1; then rc=0; else rc=$?; fi
t "pull en échec : upgrade signalé en échec" test "$rc" != 0
t "pull en échec : annoncé, rien modifié" grep -q "images impossible : mise à jour annulée" out-rollback.txt
t "pull en échec : aucune sauvegarde créée" test "$(nb_archives)" = "$before"
```

Dans `tests/e2e-install.sh`, remplacer :

```bash
t "pull en échec : santé OK" bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; health_check'

# --- échec après la sauvegarde (images valides, Stalwart jamais sain) → restauration complète ---
git checkout -q -B e2e-main # l'upgrade réel laisse HEAD détaché sur v0.1.1 : retour sur une branche nommée
prev=$(git rev-parse HEAD)
branch=$(git symbolic-ref -q --short HEAD || git rev-parse HEAD)
t "rollback : départ sur une branche nommée" test "$branch" = e2e-main
before=$(nb_archives)
make_tag 0.1.3 -e 's#test: \["CMD-SHELL", "wget -qO- http://localhost:8080[^]]*\]#test: ["CMD-SHELL", "exit 1"]#' -e '0,/retries: 30/s//retries: 1/'
if ./install.sh upgrade 0.1.3 >out-rollback2.txt 2>&1; then rc=0; else rc=$?; fi
t "rollback : upgrade signalé en échec" test "$rc" != 0
t "rollback : annonce de restauration" grep -q "version $cur restaurée" out-rollback2.txt
t "rollback : STALMAIL_VERSION restaurée" test "$(envv STALMAIL_VERSION)" = "$cur"
```

par :

```bash
t "pull en échec : santé OK" bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; health_check'

# --- échec après la sauvegarde (images valides, Stalwart jamais sain) → restauration complète ---
git checkout -q -B e2e-main # l'upgrade réel laisse HEAD détaché sur v90.0.1 : retour sur une branche nommée
prev=$(git rev-parse HEAD)
branch=$(git symbolic-ref -q --short HEAD || git rev-parse HEAD)
t "rollback : départ sur une branche nommée" test "$branch" = e2e-main
before=$(nb_archives)
make_tag 90.0.3 -e 's#test: \["CMD-SHELL", "wget -qO- http://localhost:8080[^]]*\]#test: ["CMD-SHELL", "exit 1"]#' -e '0,/retries: 30/s//retries: 1/'
if ./install.sh upgrade 90.0.3 >out-rollback2.txt 2>&1; then rc=0; else rc=$?; fi
t "rollback : upgrade signalé en échec" test "$rc" != 0
t "rollback : annonce de restauration" grep -q "version $cur restaurée" out-rollback2.txt
t "rollback : STALMAIL_VERSION restaurée" test "$(envv STALMAIL_VERSION)" = "$cur"
```

Dans `web/e2e/pwa.spec.ts`, remplacer :

```ts
  await expectInbox(page);
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: /Sombre/ }).click();
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#0e0f12');
});
```

par :

```ts
  await expectInbox(page);
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: /Sombre/ }).click();
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute('content', '#0e0f12');
  await expect(page.locator('meta[name="theme-color"]').last()).toHaveAttribute('content', '#0e0f12');
});
```

Dans `web/src/app/theme.test.ts`, remplacer :

```ts

describe('thème', () => {
  it('suit le thème choisi : attribut du document et couleur de la barre du système', () => {
    document.head.innerHTML = '<meta name="theme-color" content="#f6f6f4">';
    applyTheme('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.querySelector('meta[name="theme-color"]')!.getAttribute('content')).toBe('#0e0f12');
    applyTheme('light');
    expect(document.querySelector('meta[name="theme-color"]')!.getAttribute('content')).toBe('#f6f6f4');
  });
});
```

par :

```ts

describe('thème', () => {
  it('suit le thème choisi : attribut du document et couleur de la barre du système', () => {
    document.head.innerHTML = '<meta name="theme-color" content="#f6f6f4" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#0e0f12" media="(prefers-color-scheme: dark)">';
    const colors = () => [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.getAttribute('content'));
    applyTheme('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(colors()).toEqual(['#0e0f12', '#0e0f12']); // thème choisi, quel que soit celui du système
    applyTheme('light');
    expect(colors()).toEqual(['#f6f6f4', '#f6f6f4']);
  });
});
```


- [ ] **Step 2: Lancer les tests et vérifier qu'ils échouent**

Run: `cd web && npx vitest run src/app/theme.test.ts`
Expected: FAIL — seule la première balise `theme-color` suit le thème.


- [ ] **Step 3: Implémentation**

Version du produit (met à jour `web/package.json` et `web/package-lock.json`) :

```bash
cd web && npm version 0.1.1 --no-git-tag-version && cd .. && echo 0.1.1 > VERSION
```

Puis :

Dans `CHANGELOG.md`, remplacer :

```markdown

## [Unreleased]

## [0.1.0] - 2026-10-06

Première version publiée.
```

par :

```markdown

## [Unreleased]

## [0.1.1] - 2026-10-07

Finitions (issue #13).

### Corrigé
- Accessibilité : sélecteurs des Réglages au clavier (flèches), titre de section focalisé à l'ouverture et au changement de section, focus rendu à la catégorie sur mobile, recherche focalisée à l'ouverture de l'Aide (titre unique) ; Échap ferme d'abord le menu ouvert ; `?` sur l'Aide n'empile plus l'historique ; dans la liste, le focus passe à la liste quand la ligne focalisée défile hors de l'écran (les flèches continuent).
- Réglages : préférences synchronisées entre onglets ; profil enregistré aussi en quittant les réglages, erreur d'enregistrement affichée dans le champ ; signature collée assainie à l'insertion, taille plafonnée, image illisible signalée ; couleurs d'étiquettes propres à chaque compte et oubliées à la suppression ; message précis pour un nom d'étiquette déjà pris.
- Notifications : arrivées d'une même synchronisation annoncées une seule fois, arrivées rapprochées cumulées dans le toast, son limité à un par rafale et débloqué au premier geste après un rechargement ; clic sur une notification d'avant un changement de compte sans effet sur l'autre compte ; relève des boîtes partagées suspendue onglet masqué.
- Réponses et éditeur : « Répondre à tous » proposé seulement s'il ajoute des destinataires ; expéditeurs « soi et un autre » ; sélecteur d'images limité aux formats gardés ; échec de suppression d'un brouillon signalé ; enregistrement automatique reprogrammé si l'on reste après la confirmation de fermeture ; message clair quand le compte n'a pas d'adresse d'envoi ; « Annuler » ne renvoie que les changements effectifs.
- PWA : couleur de la barre selon le système avant le chargement, puis selon le thème choisi ; italique réelle de Newsreader.
- CI : actions `checkout` v7 et `setup-node` v7 (Node 24) ; tests : scénario « annuler » sans attente fixe, injection de performance idempotente, adresse de l'API transmise aux tests.

### Migration
- Aucune : `./install.sh upgrade 0.1.1` reconstruit l'image du webmail.

## [0.1.0] - 2026-10-06

Première version publiée.
```

Dans `README.md`, remplacer :

```markdown

Performance (spec §8.3) : `tests/e2e-web.sh` charge 3 000 conversations dans le compte de test « perf » et vérifie la réactivité ; paliers plus lourds : `PERF_SEED=50000 PERF_ROWS=5000 bash tests/e2e-web.sh`.

Publier une version : mettre la même version dans `VERSION` et `web/package.json`, dater sa section dans `CHANGELOG.md` (avec « Migration »), fusionner, puis `git tag vX.Y.Z && git push origin vX.Y.Z`. Le workflow `release` vérifie la version (tag = `VERSION` = `package.json`, section datée dans `CHANGELOG.md`, commit sur `main`) et publie l'image `ghcr.io/kkzakaria/stalmail-web` (`X.Y.Z`, `X.Y`, `latest`) ; tant que le dépôt est privé, l'image l'est aussi.

Tests : `cd web && npm test` (Vitest) ; `bash tests/e2e-web.sh` (Playwright contre une vraie installation en localhost, plusieurs minutes) ; `bash tests/unit.sh`, `bash tests/stack.sh`, `bash tests/e2e-install.sh` pour `install.sh` et la pile. Playwright demande les dépendances système de Chromium : `cd web && sudo npx playwright install-deps chromium`.

```

par :

```markdown

Performance (spec §8.3) : `tests/e2e-web.sh` charge 3 000 conversations dans le compte de test « perf » et vérifie la réactivité ; paliers plus lourds : `PERF_SEED=50000 PERF_ROWS=5000 bash tests/e2e-web.sh`.

Publier une version : mettre la même version dans `VERSION` et `web/package.json`, dater sa section dans `CHANGELOG.md` (avec « Migration »), fusionner, puis `git tag vX.Y.Z && git push origin vX.Y.Z`. Le workflow `release` vérifie la version (tag = `VERSION` = `package.json`, section datée dans `CHANGELOG.md`, commit sur `main`) et publie l'image `ghcr.io/kkzakaria/stalmail-web` (`X.Y.Z`, `X.Y`, `latest`) ; tant que le dépôt est privé, l'image l'est aussi ; si le dépôt devient public, rendre aussi le paquet public (Packages → stalmail-web → Package settings), sa visibilité ne suit pas.

Tests : `cd web && npm test` (Vitest) ; `bash tests/e2e-web.sh` (Playwright contre une vraie installation en localhost, plusieurs minutes) ; `bash tests/unit.sh`, `bash tests/stack.sh`, `bash tests/e2e-install.sh` pour `install.sh` et la pile. Playwright demande les dépendances système de Chromium : `cd web && sudo npx playwright install-deps chromium`.

```

Dans `VERSION`, remplacer :

```text
0.1.0
```

par :

```text
0.1.1
```

Dans `web/index.html`, remplacer :

```text
    <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
    <meta name="apple-mobile-web-app-title" content="stalmail" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="theme-color" content="#f6f6f4" />
  </head>
  <body>
    <div id="root"></div>
```

par :

```text
    <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
    <meta name="apple-mobile-web-app-title" content="stalmail" />
    <meta name="mobile-web-app-capable" content="yes" />
    <!-- Avant le JS : couleur selon le système ; ensuite applyTheme les aligne sur le thème choisi. -->
    <meta name="theme-color" content="#f6f6f4" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="#0e0f12" media="(prefers-color-scheme: dark)" />
  </head>
  <body>
    <div id="root"></div>
```

Dans `web/public/manifest.webmanifest`, remplacer :

```text
  "scope": "/",
  "display": "standalone",
  "background_color": "#f6f6f4",
  "theme_color": "#2a6fdb",
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" },
```

par :

```text
  "scope": "/",
  "display": "standalone",
  "background_color": "#f6f6f4",
  "theme_color": "#f6f6f4",
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" },
```

Dans `web/src/app/theme.ts`, remplacer :

```ts

export function applyTheme(theme: Theme, persist = false) {
  document.documentElement.setAttribute('data-theme', theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
  if (!persist) return;
  try {
    localStorage.setItem(KEY, theme);
```

par :

```ts

export function applyTheme(theme: Theme, persist = false) {
  document.documentElement.setAttribute('data-theme', theme);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', THEME_COLOR[theme]));
  if (!persist) return;
  try {
    localStorage.setItem(KEY, theme);
```

Dans `web/src/main.tsx`, remplacer :

```tsx
import '@fontsource-variable/onest';
import '@fontsource-variable/inter-tight';
import '@fontsource-variable/newsreader';
import '@fontsource-variable/geist-mono';
import './mail.css';

```

par :

```tsx
import '@fontsource-variable/onest';
import '@fontsource-variable/inter-tight';
import '@fontsource-variable/newsreader';
import '@fontsource-variable/newsreader/wght-italic.css'; // vraie italique (sinon italique synthétique)
import '@fontsource-variable/geist-mono';
import './mail.css';

```


- [ ] **Step 4: Lancer les tests et vérifier qu'ils passent**

Run: `cd web && npx vitest run src/app/theme.test.ts`
Expected: PASS.


- [ ] **Step 5: Vérifications**

Run: `cd web && npm run build && npm test`
Expected: build OK, Vitest tout vert.

Run: `bash tests/e2e-web.sh`
Expected: tous les scénarios Playwright passent.

Run: `bash tests/unit.sh`
Expected: `# 62 ok, 0 échec(s)` (dont « VERSION = version de web/package.json »).

Avant le commit, `git status` ne montre aucun fichier généré.


- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "chore: version 0.1.1 — finitions (issue #13)"
```


---

## Après la fusion (hors plan, avec l'accord de l'utilisateur)

Fermer l'issue #13 avec la liste des points non retenus (section « Écarts et décisions »), puis publier : `git tag v0.1.1 && git push origin v0.1.1` (vérifier d'abord que la date de `[0.1.1]` est celle du jour) et créer la page de release avec les notes du `CHANGELOG`.
