# Plan 4d — Livraison : PWA, polices, performance, release v0.1.0 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rendre la V1 livrable : application installable (PWA), polices auto-hébergées avec choix dans Apparence, liste qui reste fluide avec des milliers de conversations (protocole §8.3, garde-fou en CI), workflow de release qui publie l'image sur GHCR, version 0.1.0 documentée.

**Architecture:** Les polices viennent des paquets `@fontsource-variable/*` importés dans `main.tsx` : Vite copie les fichiers woff2 dans `dist/assets` (aucune ressource externe). La PWA se limite à un manifeste, des icônes (générées une fois depuis un SVG avec Chromium) et une `theme-color` qui suit le thème. La liste passe par `react-virtuoso` dans le conteneur de défilement existant (`customScrollParent`), avec des lignes mémorisées ; le protocole de performance tourne en Playwright sur un compte dédié rempli par `seed.ts`. La release est un workflow GitHub sur tag `v*` ; l'installation continue de construire l'image sur le serveur.

**Tech Stack:** React 19, TypeScript 7, Vite 8, Vitest 5, Playwright (Chromium), `react-virtuoso` 4.18.16, `@fontsource-variable/*` 5.3, GitHub Actions (`docker/*-action`), Caddy 2.11, Stalwart `v0.16.24`.

**Spec:** `docs/superpowers/specs/2026-09-30-stalmail-design.md` (rév. 8) — §4.1 (image du webmail), §4.3 (cache du manifeste, polices dans `dist/`), §7 (PWA légère, vie privée, dépendances), §7.4 (Apparence : police), §8.2 (scénario 7), §8.3 (protocole de performance), §9.3 (release GHCR), §10 (versionnage).

**Découpage** : 4c Produit (livré) · **4d Livraison** (ce plan). Choix de l'utilisateur (2026-10-06) : l'image GHCR est publiée mais l'installation la construit toujours sur le serveur ; première version publiée = **0.1.0**.

**Méthode** : le code a été assemblé et validé hors du dépôt (worktree de brouillon, 2026-10-06) : Vitest 200/200, build, `tests/stack.sh` 21/21, `tests/unit.sh` 62/62, Playwright 36/36, `actionlint` sans remarque ; le protocole de performance a été mesuré pas à pas (tableau de la tâche 3).

## Sources vérifiées pour ce plan (règle : documentation d'abord, puis confirmation)

| Comportement | Documentation | Confirmation |
|---|---|---|
| `@fontsource-variable/<famille>` : `import` du paquet → `@font-face` « `<Famille> Variable` », un fichier woff2 par sous-ensemble (`unicode-range`) ; licence OFL-1.1 | README des paquets (npm) | familles lues dans `index.css` ; `dist/assets/*.woff2` au build ; `document.fonts.check` en Playwright |
| Manifeste : `name`, `start_url`, `display: standalone`, icônes 192/512 et `purpose: maskable` ; `theme-color` modifiable à l'exécution ; `apple-touch-icon` pour iOS | MDN *Web app manifests*, *theme-color* | Caddy sert `.webmanifest` en `application/manifest+json`, `no-cache` (`tests/stack.sh`) |
| `react-virtuoso` : `customScrollParent` (conteneur de défilement existant), `computeItemKey`, `components.List` (reçoit `context`), `VirtuosoHandle.scrollIntoView({index, done})`, `increaseViewportBy` | `react-virtuoso` 4.18 `index.d.ts` | 752 nœuds DOM à 3 000 et 5 000 lignes |
| JMAP de Stalwart : `maxObjectsInSet` 500, `maxCallsInRequest` 16, `maxSizeRequest` 10 Mo | RFC 8620 §2 | session du Stalwart de dev |
| Publication GHCR : `permissions: packages: write`, `docker/login-action` avec `GITHUB_TOKEN`, `docker/metadata-action` `type=semver` (`{{version}}`, `{{major}}.{{minor}}`, `latest` automatique), `docker/build-push-action` | docs GitHub *Publishing Docker images* ; README `docker/metadata-action` v6 | `actionlint` sans remarque |
| Image GHCR d'un dépôt privé : privée par défaut | docs GitHub *Container registry* | dépôt `kkzakaria/stalmail` privé |

## Écarts à la spec (validés par l'utilisateur ou à valider ; la tâche 4 met la spec à jour)

1. **Image GHCR publiée, non utilisée par l'installation** (choix de l'utilisateur) : `install.sh` et `upgrade` construisent toujours l'image sur le serveur ; le tag `v*` publie la même image sur `ghcr.io/kkzakaria/stalmail-web` (`X.Y.Z`, `X.Y`, `latest`). Fonctionne avec un dépôt privé ; §4.1 réécrit.
2. **Version 0.1.0** (choix de l'utilisateur) : `[Unreleased]` fusionné dans `[0.1.0]`, datée du jour de la release (2026-10-06 dans le plan : à corriger si le tag est posé un autre jour). La pose du tag et la publication ne font pas partie du plan : étape manuelle après fusion, avec l'accord de l'utilisateur.
3. **Performance** : l'étape 1 de la spec (`content-visibility`) a été mesurée et ne suffit pas ; l'étape 2 (`react-virtuoso`) est retenue, avec des lignes mémorisées (`React.memo`, rappels stables). Le CSS de l'étape 1 n'est pas gardé. Résultats dans la tâche 3.
4. **Test de performance** sur un compte dédié « perf » (3 100 messages injectés), palier de la CI = 3 000 lignes ; paliers 10 000 / 50 000 par variables d'environnement (`PERF_SEED`, `PERF_ROWS`).
5. **Polices** : paquets `@fontsource-variable` en dépendances de développement (fichiers copiés au build) ; quatre familles du design ; sous-ensembles chargés à la demande par le navigateur.
6. **`theme-color`** suit le thème choisi dans l'application (pas seulement la préférence du système).
7. **Issue #13** : `sanitizePrefs` n'accepte plus `null`, `''` ou `true` comme largeur de liste (défaut au lieu de 320).

## Global Constraints

- Dépendances d'exécution : `react`, `react-dom`, `dompurify@3.4.16`, `react-virtuoso@4.18.16` (exact). Polices en dépendances de développement : `@fontsource-variable/onest@5.3.1`, `inter-tight@5.3.0`, `newsreader@5.3.0`, `geist-mono@5.3.0`.
- Aucune ressource externe (CSP `default-src 'self'`, vie privée) : polices, icônes et manifeste servis par le frontal.
- Préférence de police dans `stalmail.prefs` (`font` ∈ `onest`, `inter`, `newsreader`, `geist`), validée par `sanitizePrefs`.
- Version du produit : `VERSION` = `web/package.json` (`0.1.0`) = tag `v0.1.0` ; vérifié par `tests/unit.sh` et par le workflow `release`.
- Actions GitHub épinglées par SHA (comme les workflows existants).
- Toutes les chaînes UI en français dans `web/src/strings.ts`.
- Vérification de type : `npx tsc --noEmit` ou `npm run build`, **jamais `tsc -b`**.
- Chaque tâche se termine par `cd web && npm run build && npm test` vert ; tâches 1 à 3 aussi par `bash tests/e2e-web.sh` ; tâche 2 aussi par `bash tests/stack.sh` ; tâche 4 aussi par `bash tests/unit.sh`.

## Review Focus

- **Navigation au clavier vers une ligne hors écran** (flèches, `j`/`k` dans une longue liste) : la ligne défile dans la vue et reçoit le focus — tâche 3 (`focusRow` ; Playwright `keyboard.spec` et `j` répété du test de performance).
- **Lecteurs d'écran avec une liste virtualisée** : chaque option annonce sa position (`aria-posinset`/`aria-setsize`) — tâche 3 (le test de performance lit `aria-setsize`).
- **Tag qui ne correspond pas à `VERSION`** : la release refuse de publier — tâche 4 (étape du workflow ; `tests/unit.sh` garde `VERSION` = `package.json`).
- **Requête vers un domaine extérieur** (polices, icônes) : aucune — tâche 1 (Playwright relève toutes les requêtes).
- **Préférence de police trafiquée** : défaut, rien d'injecté dans le CSS — tâche 1 (unitaire `sanitizePrefs`).

---

## Structure des fichiers

| Fichier | Rôle |
|---|---|
| `web/src/app/prefs.ts` (+ test), `web/src/ui/Settings.tsx`, `web/src/strings.ts`, `web/src/main.tsx`, `web/src/mail.css` | Polices et choix de police. |
| `web/public/manifest.webmanifest`, `web/public/icons/*`, `web/scripts/icons.ts`, `web/index.html`, `web/src/app/theme.ts` (+ test) | PWA. |
| `web/src/ui/MailList.tsx`, `web/src/app/MailApp.tsx` | Liste virtualisée, lignes mémorisées. |
| `web/e2e/seed.ts`, `web/e2e/perf.spec.ts`, `tests/e2e-web.sh` | Protocole de performance (compte « perf »). |
| `web/e2e/settings.spec.ts`, `web/e2e/pwa.spec.ts`, `tests/stack.sh` | Scénarios polices et PWA. |
| `.github/workflows/release.yml`, `tests/unit.sh` | Release GHCR, cohérence de version. |
| `CHANGELOG.md`, `README.md`, `docs/superpowers/specs/…` | Version 0.1.0, documentation. |

---


### Task 1: Polices auto-hébergées et choix de la police

**Files:**
- Modify: `web/src/app/prefs.ts`, `web/src/ui/Settings.tsx`, `web/src/strings.ts`, `web/src/main.tsx`, `web/src/mail.css`, `web/package.json` (via npm)
- Test: `web/src/app/prefs.test.ts`, `web/e2e/settings.spec.ts`

**Interfaces:**
- Consumes : `Prefs`, `sanitizePrefs`, `applyAppearance`, `setPrefs`, `usePrefs` (`app/prefs.ts`) ; `Row`, `Card` (`ui/Settings.tsx`).
- Produces : `FONTS` (`onest`, `inter`, `newsreader`, `geist` → pile CSS), `Font`, `Prefs.font` (défaut `onest`), `--ui-font` appliqué par `applyAppearance` ; sélecteur « Police de l’interface » dans Apparence ; `--ui-font`, `--mono-font`, `--serif-font` de `mail.css` sur les familles « … Variable ».


- [ ] **Step 1: Tests (rouges)**

Dans `web/e2e/settings.spec.ts`, remplacer :

```ts
  await expect(page.getByRole('button', { name: 'Afficher les images' })).toHaveCount(0);
});

// Identité d'alice remise par défaut (nom = adresse) : les autres scénarios ne dépendent pas de ce test.
async function resetIdentity() {
  const ids = (await jmap([['Identity/get', {}, 'g']]))[0][1].list.filter((i: { email: string }) => i.email === env('E2E_ALICE_EMAIL'));
```

par :

```ts
  await expect(page.getByRole('button', { name: 'Afficher les images' })).toHaveCount(0);
});

test('polices auto-hébergées : Onest chargée depuis le webmail, police changée dans Apparence, aucune requête externe', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['data:', 'blob:'].includes(u.protocol) && u.origin !== new URL(page.url() || env('E2E_BASE_URL')).origin) external.push(r.url());
  });
  await page.reload();
  await expectInbox(page);
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('14px "Onest Variable"'))).toBe(true);
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('navigation', { name: 'Réglages' }).getByRole('button', { name: /Apparence/ }).click();
  await page.getByLabel('Police de l’interface').selectOption('inter');
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^"Inter Tight Variable"/);
  await expect.poll(() => page.evaluate(() => document.fonts.check('14px "Inter Tight Variable"'))).toBe(true);
  expect(external).toEqual([]);
});

// Identité d'alice remise par défaut (nom = adresse) : les autres scénarios ne dépendent pas de ce test.
async function resetIdentity() {
  const ids = (await jmap([['Identity/get', {}, 'g']]))[0][1].list.filter((i: { email: string }) => i.email === env('E2E_ALICE_EMAIL'));
```

Dans `web/src/app/prefs.test.ts`, remplacer :

```ts
    vi.resetModules();
    expect((await import('./prefs')).getPrefs()).toMatchObject({ accent: '#1f8a5b', density: 'comfy', blockImages: false, notify: false });
  });
  it('valeurs inconnues ou illisibles : défauts (pas de couleur arbitraire injectée dans le CSS)', async () => {
    const { sanitizePrefs, DEFAULT_PREFS } = await import('./prefs');
    expect(sanitizePrefs({ accent: 'red;background:url(x)', density: 'huge', listWidth: 9999, notify: 'yes' })).toEqual({ ...DEFAULT_PREFS, listWidth: 460 });
    localStorage.setItem('stalmail.prefs', '{pas du json');
    expect((await import('./prefs')).getPrefs()).toEqual(DEFAULT_PREFS);
  });
  it('apparence appliquée au document', async () => {
    const { applyAppearance, DEFAULT_PREFS } = await import('./prefs');
    applyAppearance({ ...DEFAULT_PREFS, accent: '#7a5ae0', density: 'compact', listWidth: 360 });
    const s = document.documentElement.style;
    expect([s.getPropertyValue('--accent'), s.getPropertyValue('--row-pad-y'), s.getPropertyValue('--list-w')]).toEqual(['#7a5ae0', '7px', '360px']);
  });
});
```

par :

```ts
    vi.resetModules();
    expect((await import('./prefs')).getPrefs()).toMatchObject({ accent: '#1f8a5b', density: 'comfy', blockImages: false, notify: false });
  });
  it('valeurs inconnues ou illisibles : défauts (pas de couleur ni de police arbitraire injectée dans le CSS)', async () => {
    const { sanitizePrefs, DEFAULT_PREFS } = await import('./prefs');
    expect(sanitizePrefs({ accent: 'red;background:url(x)', density: 'huge', listWidth: 9999, notify: 'yes', font: "x'; }" })).toEqual({ ...DEFAULT_PREFS, listWidth: 460 });
    for (const listWidth of [null, '', true]) expect(sanitizePrefs({ listWidth }).listWidth).toBe(DEFAULT_PREFS.listWidth);
    localStorage.setItem('stalmail.prefs', '{pas du json');
    expect((await import('./prefs')).getPrefs()).toEqual(DEFAULT_PREFS);
  });
  it('apparence appliquée au document', async () => {
    const { applyAppearance, DEFAULT_PREFS } = await import('./prefs');
    applyAppearance({ ...DEFAULT_PREFS, accent: '#7a5ae0', density: 'compact', listWidth: 360, font: 'inter' });
    const s = document.documentElement.style;
    expect([s.getPropertyValue('--accent'), s.getPropertyValue('--row-pad-y'), s.getPropertyValue('--list-w')]).toEqual(['#7a5ae0', '7px', '360px']);
    expect(s.getPropertyValue('--ui-font')).toMatch(/^'Inter Tight Variable', /);
  });
});
```


- [ ] **Step 2: Lancer les tests et vérifier qu'ils échouent**

Run: `cd web && npx vitest run src/app/prefs.test.ts`
Expected: FAIL — `font` absent des préférences ; `listWidth: null` donne 320 au lieu de 392 ; `--ui-font` non appliqué.


- [ ] **Step 3: Implémentation**

Installer les polices (dépendances de développement, versions exactes) :

```bash
cd web && npm install -D @fontsource-variable/onest@5.3.1 @fontsource-variable/inter-tight@5.3.0 @fontsource-variable/newsreader@5.3.0 @fontsource-variable/geist-mono@5.3.0
```

Puis :

Dans `web/src/app/prefs.ts`, remplacer :

```ts
export const DENSITIES = ['compact', 'regular', 'comfy'] as const;
export type Density = (typeof DENSITIES)[number];
export const LIST_WIDTH = { min: 320, max: 460, step: 4 };

export interface Prefs {
  accent: string;
  density: Density;
  listWidth: number;
  blockImages: boolean; // images distantes bloquées à l'ouverture (spec §7.2)
  notify: boolean; // notification système à l'arrivée d'un message
  sound: boolean;
}

export const DEFAULT_PREFS: Prefs = { accent: ACCENTS[0], density: 'regular', listWidth: 392, blockImages: true, notify: false, sound: false };
const KEY = 'stalmail.prefs';

// Valeurs relues du stockage : tout ce qui n'est pas reconnu retombe sur le défaut.
export function sanitizePrefs(raw: unknown): Prefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const bool = (k: keyof Prefs) => (typeof r[k] === 'boolean' ? (r[k] as boolean) : (DEFAULT_PREFS[k] as boolean));
  const w = Number(r.listWidth);
  return {
    accent: ACCENTS.includes(r.accent as string) ? (r.accent as string) : DEFAULT_PREFS.accent,
    density: (DENSITIES as readonly unknown[]).includes(r.density) ? (r.density as Density) : DEFAULT_PREFS.density,
    listWidth: Number.isFinite(w) ? Math.min(LIST_WIDTH.max, Math.max(LIST_WIDTH.min, Math.round(w))) : DEFAULT_PREFS.listWidth,
    blockImages: bool('blockImages'),
    notify: bool('notify'),
    sound: bool('sound'),
```

par :

```ts
export const DENSITIES = ['compact', 'regular', 'comfy'] as const;
export type Density = (typeof DENSITIES)[number];
export const LIST_WIDTH = { min: 320, max: 460, step: 4 };
// Polices auto-hébergées (main.tsx : @fontsource-variable) ; familles de repli si un fichier manque.
export const FONTS = {
  onest: `'Onest Variable', 'Onest', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`,
  inter: `'Inter Tight Variable', 'Inter Tight', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`,
  newsreader: `'Newsreader Variable', 'Newsreader', Georgia, serif`,
  geist: `'Geist Mono Variable', 'Geist Mono', ui-monospace, monospace`,
} as const;
export type Font = keyof typeof FONTS;

export interface Prefs {
  accent: string;
  density: Density;
  listWidth: number;
  font: Font;
  blockImages: boolean; // images distantes bloquées à l'ouverture (spec §7.2)
  notify: boolean; // notification système à l'arrivée d'un message
  sound: boolean;
}

export const DEFAULT_PREFS: Prefs = { accent: ACCENTS[0], density: 'regular', listWidth: 392, font: 'onest', blockImages: true, notify: false, sound: false };
const KEY = 'stalmail.prefs';

// Valeurs relues du stockage : tout ce qui n'est pas reconnu retombe sur le défaut.
export function sanitizePrefs(raw: unknown): Prefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const bool = (k: keyof Prefs) => (typeof r[k] === 'boolean' ? (r[k] as boolean) : (DEFAULT_PREFS[k] as boolean));
  const w = typeof r.listWidth === 'number' ? r.listWidth : NaN;
  return {
    accent: ACCENTS.includes(r.accent as string) ? (r.accent as string) : DEFAULT_PREFS.accent,
    density: (DENSITIES as readonly unknown[]).includes(r.density) ? (r.density as Density) : DEFAULT_PREFS.density,
    listWidth: Number.isFinite(w) ? Math.min(LIST_WIDTH.max, Math.max(LIST_WIDTH.min, Math.round(w))) : DEFAULT_PREFS.listWidth,
    font: Object.hasOwn(FONTS, r.font as string) ? (r.font as Font) : DEFAULT_PREFS.font,
    blockImages: bool('blockImages'),
    notify: bool('notify'),
    sound: bool('sound'),
```

Dans `web/src/app/prefs.ts`, remplacer :

```ts
  s.setProperty('--accent', p.accent);
  s.setProperty('--row-pad-y', ROW_PAD[p.density]);
  s.setProperty('--list-w', `${p.listWidth}px`);
}
```

par :

```ts
  s.setProperty('--accent', p.accent);
  s.setProperty('--row-pad-y', ROW_PAD[p.density]);
  s.setProperty('--list-w', `${p.listWidth}px`);
  s.setProperty('--ui-font', FONTS[p.font]);
}
```

Dans `web/src/mail.css`, remplacer :

```text
  --r-lg: 16px;
  --r-xl: 22px;

  --ui-font: 'Onest', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  --mono-font: 'Geist Mono', 'JetBrains Mono', ui-monospace, monospace;
  --serif-font: 'Newsreader', Georgia, serif;
}

/* ---------- THEME : clair épuré ---------- */
```

par :

```text
  --r-lg: 16px;
  --r-xl: 22px;

  --ui-font: 'Onest Variable', 'Onest', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  --mono-font: 'Geist Mono Variable', 'Geist Mono', 'JetBrains Mono', ui-monospace, monospace;
  --serif-font: 'Newsreader Variable', 'Newsreader', Georgia, serif;
}

/* ---------- THEME : clair épuré ---------- */
```

Dans `web/src/main.tsx`, remplacer :

```tsx
import { createStore } from './jmap/store';
import { applyAppearance, getPrefs } from './app/prefs';
import { applyTheme, getTheme } from './app/theme';
import './mail.css';

const origin = window.location.origin;
```

par :

```tsx
import { createStore } from './jmap/store';
import { applyAppearance, getPrefs } from './app/prefs';
import { applyTheme, getTheme } from './app/theme';
// Polices auto-hébergées (spec §7 Vie privée) : fichiers woff2 copiés dans dist/, sous-ensembles chargés à la demande.
import '@fontsource-variable/onest';
import '@fontsource-variable/inter-tight';
import '@fontsource-variable/newsreader';
import '@fontsource-variable/geist-mono';
import './mail.css';

const origin = window.location.origin;
```

Dans `web/src/strings.ts`, remplacer :

```ts
    densityDesc: 'Espacement des conversations dans la liste',
    densities: { compact: 'Compacte', regular: 'Normale', comfy: 'Confort' },
    listWidth: 'Largeur de la liste',
    px: (n: number) => `${n} px`,
    identity: 'Identité',
    name: 'Nom affiché',
```

par :

```ts
    densityDesc: 'Espacement des conversations dans la liste',
    densities: { compact: 'Compacte', regular: 'Normale', comfy: 'Confort' },
    listWidth: 'Largeur de la liste',
    font: 'Police de l’interface',
    fonts: { onest: 'Onest', inter: 'Inter Tight', newsreader: 'Newsreader (serif)', geist: 'Geist Mono' },
    px: (n: number) => `${n} px`,
    identity: 'Identité',
    name: 'Nom affiché',
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
// sur mobile liste puis panneau (« drill »). Compte : stocké sur le serveur ; appareil : localStorage.
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { canNotify, unlockAudio } from '../app/notify';
import { ACCENTS, DENSITIES, LIST_WIDTH, setPrefs, usePrefs } from '../app/prefs';
import type { Theme } from '../app/theme';
import { sendDelay, setSendDelay } from '../app/useSend';
import { htmlToText, parseRecipients } from '../jmap/compose';
```

par :

```tsx
// sur mobile liste puis panneau (« drill »). Compte : stocké sur le serveur ; appareil : localStorage.
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { canNotify, unlockAudio } from '../app/notify';
import { ACCENTS, DENSITIES, FONTS, LIST_WIDTH, setPrefs, usePrefs, type Font } from '../app/prefs';
import type { Theme } from '../app/theme';
import { sendDelay, setSendDelay } from '../app/useSend';
import { htmlToText, parseRecipients } from '../jmap/compose';
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
        <Row title={t.settings.density} desc={t.settings.densityDesc}>
          <Seg label={t.settings.density} value={p.density} options={DENSITIES.map((d) => ({ value: d, label: t.settings.densities[d] }))} onChange={(density) => setPrefs({ density })} />
        </Row>
        <Row title={t.settings.listWidth} desc={t.settings.px(p.listWidth)}>
          <input type="range" className="set-range" aria-label={t.settings.listWidth} min={LIST_WIDTH.min} max={LIST_WIDTH.max} step={LIST_WIDTH.step} value={p.listWidth} onChange={(e) => setPrefs({ listWidth: Number(e.target.value) })} />
        </Row>
```

par :

```tsx
        <Row title={t.settings.density} desc={t.settings.densityDesc}>
          <Seg label={t.settings.density} value={p.density} options={DENSITIES.map((d) => ({ value: d, label: t.settings.densities[d] }))} onChange={(density) => setPrefs({ density })} />
        </Row>
        <Row title={t.settings.font}>
          <select className="set-select" aria-label={t.settings.font} value={p.font} onChange={(e) => setPrefs({ font: e.target.value as Font })}>
            {(Object.keys(FONTS) as Font[]).map((f) => (
              <option key={f} value={f}>
                {t.settings.fonts[f]}
              </option>
            ))}
          </select>
        </Row>
        <Row title={t.settings.listWidth} desc={t.settings.px(p.listWidth)}>
          <input type="range" className="set-range" aria-label={t.settings.listWidth} min={LIST_WIDTH.min} max={LIST_WIDTH.max} step={LIST_WIDTH.step} value={p.listWidth} onChange={(e) => setPrefs({ listWidth: Number(e.target.value) })} />
        </Row>
```


- [ ] **Step 4: Lancer les tests et vérifier qu'ils passent**

Run: `cd web && npx vitest run src/app/prefs.test.ts`
Expected: PASS.


- [ ] **Step 5: Vérifications**

Run: `cd web && npm run build && npm test`
Expected: build OK, Vitest tout vert.

Run: `bash tests/e2e-web.sh`
Expected: tous les scénarios Playwright passent.

Avant le commit, `git status` ne montre aucun fichier généré (pas de `.js` à côté des sources).


- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(web): polices auto-hébergées et choix de la police (Apparence)"
```


### Task 2: PWA : manifeste, icônes, couleur de barre

**Files:**
- Create: `web/public/manifest.webmanifest`, `web/public/icons/icon.svg`, `web/scripts/icons.ts`, `web/public/icons/{icon-192,icon-512,icon-maskable-512,apple-touch-icon}.png` (générées), `web/src/app/theme.test.ts`, `web/e2e/pwa.spec.ts`
- Modify: `web/index.html`, `web/src/app/theme.ts`, `web/src/mail.css`, `tests/stack.sh`

**Interfaces:**
- Consumes : `applyTheme(theme, persist)` (`app/theme.ts`).
- Produces : `/manifest.webmanifest` (`name` et `short_name` « stalmail », `start_url` `/`, `display` `standalone`, icônes 192/512/masquable/SVG), `/icons/apple-touch-icon.png`, `<meta name="theme-color">` mis à jour par `applyTheme` (`#f6f6f4` clair, `#0e0f12` sombre), `body { height: 100dvh }`.


- [ ] **Step 1: Tests (rouges)**

Dans `tests/stack.sh`, remplacer :

```bash
  bash -c 'c=$(curl -sk -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" -d "{}" https://localhost:8444/api/auth); [[ $c != 200 ]]'
t "/config.json : adresse de l'espace compte (port d'administration)" \
  test "$(curl -sk https://localhost:8444/config.json | jq -r .accountUrl)" = "https://localhost:8445/account/"
t "HTTP → HTTPS avec le port 8444" \
  test "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' http://localhost/boite?x=1)" = "308 https://localhost:8444/boite?x=1"
t "challenge ACME relayé à Stalwart (pas de redirection)" \
```

par :

```bash
  bash -c 'c=$(curl -sk -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" -d "{}" https://localhost:8444/api/auth); [[ $c != 200 ]]'
t "/config.json : adresse de l'espace compte (port d'administration)" \
  test "$(curl -sk https://localhost:8444/config.json | jq -r .accountUrl)" = "https://localhost:8445/account/"
t "PWA : manifeste servi en JSON de manifeste, sans cache" \
  bash -c 'grep -qi "^content-type: application/manifest+json" <<<"$1" && grep -qi "^cache-control: no-cache" <<<"$1"' _ "$(hdr https://localhost:8444/manifest.webmanifest)"
t "PWA : icônes du manifeste servies" \
  bash -c 'for i in $(curl -sk https://localhost:8444/manifest.webmanifest | jq -r ".icons[].src"); do [[ $(curl -sk -o /dev/null -w "%{http_code}" "https://localhost:8444$i") == 200 ]] || exit 1; done'
t "HTTP → HTTPS avec le port 8444" \
  test "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' http://localhost/boite?x=1)" = "308 https://localhost:8444/boite?x=1"
t "challenge ACME relayé à Stalwart (pas de redirection)" \
```

Créer `web/e2e/pwa.spec.ts` :

```ts
import { expect, test } from '@playwright/test';
import { env, expectInbox, signIn } from './helpers';

test('PWA : manifeste installable (nom, affichage autonome, icônes servies) ; couleur de barre selon le thème', async ({ page }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const res = await page.request.get(href!);
  expect(res.headers()['content-type']).toContain('application/manifest+json');
  const m = await res.json();
  expect(m).toMatchObject({ name: 'stalmail', start_url: '/', display: 'standalone' });
  expect(m.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
  for (const i of m.icons) expect((await page.request.get(i.src)).status()).toBe(200);
  expect((await page.request.get((await page.locator('link[rel="apple-touch-icon"]').getAttribute('href'))!)).status()).toBe(200);

  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: /Sombre/ }).click();
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#0e0f12');
});
```

Créer `web/src/app/theme.test.ts` :

```ts
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { applyTheme } from './theme';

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


- [ ] **Step 2: Lancer les tests et vérifier qu'ils échouent**

Run: `cd web && npx vitest run src/app/theme.test.ts`
Expected: FAIL — la `theme-color` reste `#f6f6f4` après `applyTheme('dark')`.


- [ ] **Step 3: Implémentation**

Dans `web/index.html`, remplacer :

```text
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>stalmail</title>
  </head>
  <body>
    <div id="root"></div>
```

par :

```text
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>stalmail</title>
    <!-- PWA légère (spec §7) : installable, sans service worker. -->
    <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="icon" href="/icons/icon.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
    <meta name="apple-mobile-web-app-title" content="stalmail" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="theme-color" content="#f6f6f4" />
  </head>
  <body>
    <div id="root"></div>
```

Créer `web/public/icons/icon.svg` :

```text
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="112" fill="#2a6fdb"/>
  <rect x="112" y="156" width="288" height="200" rx="28" fill="none" stroke="#fff" stroke-width="28"/>
  <path d="M124 172l132 104 132-104" fill="none" stroke="#fff" stroke-width="28" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
```

Créer `web/public/manifest.webmanifest` :

```text
{
  "name": "stalmail",
  "short_name": "stalmail",
  "description": "Messagerie",
  "lang": "fr",
  "dir": "ltr",
  "start_url": "/",
  "scope": "/",
  "display": "standalone",
  "background_color": "#f6f6f4",
  "theme_color": "#2a6fdb",
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "/icons/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" },
    { "src": "/icons/icon.svg", "sizes": "any", "type": "image/svg+xml" }
  ]
}
```

Créer `web/scripts/icons.ts` :

```ts
// Icônes PNG de la PWA (manifest, écran d'accueil iOS) produites depuis public/icons/icon.svg avec Chromium.
// Usage : cd web && node scripts/icons.ts   (résultat versionné : ce script n'est lancé qu'en cas de changement d'icône)
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const dir = new URL('../public/icons/', import.meta.url);
const svg = readFileSync(new URL('icon.svg', dir), 'utf8');
// maskable : l'icône dans la zone sûre (80 %) sur fond plein ; apple-touch : fond plein, iOS arrondit lui-même.
const OUT = [
  { file: 'icon-192.png', size: 192, pad: 0, bg: 'transparent' },
  { file: 'icon-512.png', size: 512, pad: 0, bg: 'transparent' },
  { file: 'icon-maskable-512.png', size: 512, pad: 0.1, bg: '#2a6fdb' },
  { file: 'apple-touch-icon.png', size: 180, pad: 0.06, bg: '#2a6fdb' },
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const o of OUT) {
  const inner = Math.round(o.size * (1 - 2 * o.pad));
  await page.setViewportSize({ width: o.size, height: o.size });
  await page.setContent(
    `<html><body style="margin:0;background:${o.bg};display:grid;place-items:center;width:${o.size}px;height:${o.size}px">` +
      svg.replace('<svg ', `<svg width="${inner}" height="${inner}" `) +
      '</body></html>',
  );
  await page.screenshot({ path: new URL(o.file, dir).pathname, omitBackground: o.bg === 'transparent' });
}
await browser.close();
```

Dans `web/src/app/theme.ts`, remplacer :

```ts
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(theme: Theme, persist = false) {
  document.documentElement.setAttribute('data-theme', theme);
  if (!persist) return;
  try {
    localStorage.setItem(KEY, theme);
```

par :

```ts
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

// Couleur de la barre du système (PWA installée, navigateur mobile) : fond de l'application dans le thème choisi.
const THEME_COLOR: Record<Theme, string> = { light: '#f6f6f4', dark: '#0e0f12' };

export function applyTheme(theme: Theme, persist = false) {
  document.documentElement.setAttribute('data-theme', theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
  if (!persist) return;
  try {
    localStorage.setItem(KEY, theme);
```

Dans `web/src/mail.css`, remplacer :

```text
  height: 100%;
  margin: 0;
}

body {
  font-family: var(--ui-font);
```

par :

```text
  height: 100%;
  margin: 0;
}
/* iOS : hauteur de la zone visible, barres du navigateur déduites (spec §7, PWA). */
body { height: 100dvh; }

body {
  font-family: var(--ui-font);
```


- [ ] **Step 4: Icônes**

Générer les icônes PNG (Chromium de Playwright, résultat versionné) :

```bash
cd web && node scripts/icons.ts && ls public/icons
```

Expected: `apple-touch-icon.png  icon-192.png  icon-512.png  icon-maskable-512.png  icon.svg` (enveloppe blanche sur fond `#2a6fdb`).


- [ ] **Step 5: Lancer les tests et vérifier qu'ils passent**

Run: `cd web && npx vitest run src/app/theme.test.ts`
Expected: PASS.


- [ ] **Step 6: Vérifications**

Run: `cd web && npm run build && npm test`
Expected: build OK, Vitest tout vert.

Run: `bash tests/e2e-web.sh`
Expected: tous les scénarios Playwright passent.

Run: `bash tests/stack.sh`
Expected: `# N ok, 0 échec(s)` (dont les deux contrôles « PWA »).

Avant le commit, `git status` ne montre aucun fichier généré (pas de `.js` à côté des sources).


- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat(web): PWA légère — manifeste, icônes, couleur de barre selon le thème"
```


### Task 3: Performance de la liste : protocole §8.3 et virtualisation

**Files:**
- Create: `web/e2e/seed.ts`, `web/e2e/perf.spec.ts`
- Modify: `web/src/ui/MailList.tsx`, `web/src/app/MailApp.tsx`, `tests/e2e-web.sh`, `web/package.json` (via npm)

**Interfaces:**
- Consumes : `MailList` (props inchangées), `viewActions(route)`, `messages(page)`, `signIn`, `expectInbox`, `env` (`e2e/helpers.ts`).
- Produces : `seed(email, password, count)` (`e2e/seed.ts`) ; compte de test `perf@example.test` / `perf-e2e-password` (`E2E_PERF_EMAIL`, `E2E_PERF_PASSWORD`) ; liste virtualisée (`react-virtuoso`, `customScrollParent` = `.list-rows`), lignes mémorisées (`Row = memo(…)`, rappels stables), `aria-posinset` / `aria-setsize` sur chaque option, focus amené par `scrollIntoView` ; `acts` mémorisé par dossier dans `MailApp`.

Mesures qui fondent la tâche (Chromium, installation localhost, 3 000 lignes chargées) :

| Mesure | Sans optimisation | Étape 1 (`content-visibility`) | Lignes mémorisées | `react-virtuoso` + mémorisées |
|---|---|---|---|---|
| Nœuds DOM | 99 172 | 99 172 | 99 172 | 752 |
| Tâche longue max. (défilement) | 163 ms | 134 ms | 109–188 ms | aucune |
| INP sur `j` | 408 ms | 336 ms | 144–264 ms | 24 ms |

Palier lourd (`PERF_SEED=50000 PERF_ROWS=5000`) : 752 nœuds, aucune tâche longue, INP 40 ms, tas 14 Mo.


- [ ] **Step 1: Compte « perf », injection et scénario de performance**

Dans `tests/e2e-web.sh`, remplacer :

```bash
    jq -cn "[[\"x:Account/set\",{create:{t:{\"@type\":\"User\",name:\"totp\",domainId:env.D,
      credentials:{\"0\":{\"@type\":\"Password\",secret:\"totp-e2e-password\",otpAuth:env.O}}}}},\"c\"]]" | stalwart_api >/dev/null'

# Compte de groupe « equipe » dont alice est membre : boîte partagée du sélecteur de comptes (plan 4c).
bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; API_AUTH=$STALWART_ADMIN
  did=$(jq -cn --arg n "$MAIL_DOMAIN" "[[\"x:Domain/query\",{filter:{name:\$n}},\"q\"]]" | stalwart_api | jq -r ".methodResponses[0][1].ids[0]")
```

par :

```bash
    jq -cn "[[\"x:Account/set\",{create:{t:{\"@type\":\"User\",name:\"totp\",domainId:env.D,
      credentials:{\"0\":{\"@type\":\"Password\",secret:\"totp-e2e-password\",otpAuth:env.O}}}}},\"c\"]]" | stalwart_api >/dev/null'

# Compte « perf » du protocole de performance (spec §8.3) : courrier de masse, isolé des autres scénarios.
bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; API_AUTH=$STALWART_ADMIN
  did=$(jq -cn --arg n "$MAIL_DOMAIN" "[[\"x:Domain/query\",{filter:{name:\$n}},\"q\"]]" | stalwart_api | jq -r ".methodResponses[0][1].ids[0]")
  D=$did jq -cn "[[\"x:Account/set\",{create:{p:{\"@type\":\"User\",name:\"perf\",domainId:env.D,
      credentials:{\"0\":{\"@type\":\"Password\",secret:\"perf-e2e-password\"}}}}},\"c\"]]" | stalwart_api | jq -e ".methodResponses[0][1].created.p.id" >/dev/null'

# Compte de groupe « equipe » dont alice est membre : boîte partagée du sélecteur de comptes (plan 4c).
bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; API_AUTH=$STALWART_ADMIN
  did=$(jq -cn --arg n "$MAIL_DOMAIN" "[[\"x:Domain/query\",{filter:{name:\$n}},\"q\"]]" | stalwart_api | jq -r ".methodResponses[0][1].ids[0]")
```

Dans `tests/e2e-web.sh`, remplacer :

```bash
E2E_ALICE_PASSWORD=$(bash -c 'source ./install.sh; env_get ADMIN_EMAIL_PASSWORD')
export E2E_BASE_URL=https://localhost E2E_INSTALL_DIR=$W E2E_ALICE_EMAIL=alice@example.test E2E_ALICE_PASSWORD
export E2E_TOTP_EMAIL=totp@example.test E2E_TOTP_PASSWORD=totp-e2e-password E2E_TOTP_SECRET=$TOTP_SECRET
cd "$ROOT/web"
npx playwright test
```

par :

```bash
E2E_ALICE_PASSWORD=$(bash -c 'source ./install.sh; env_get ADMIN_EMAIL_PASSWORD')
export E2E_BASE_URL=https://localhost E2E_INSTALL_DIR=$W E2E_ALICE_EMAIL=alice@example.test E2E_ALICE_PASSWORD
export E2E_TOTP_EMAIL=totp@example.test E2E_TOTP_PASSWORD=totp-e2e-password E2E_TOTP_SECRET=$TOTP_SECRET
export E2E_PERF_EMAIL=perf@example.test E2E_PERF_PASSWORD=perf-e2e-password
cd "$ROOT/web"
npx playwright test
```

Créer `web/e2e/perf.spec.ts` :

```ts
import { expect, test } from '@playwright/test';
import { env, expectInbox, messages, signIn } from './helpers';
import { seed } from './seed';

// Protocole de performance (spec §8.3) sur le compte « perf » (aucun autre scénario ne l'utilise).
// Palier de la CI : 3 000 lignes chargées. Mesure manuelle des autres paliers :
// PERF_SEED=10000 PERF_ROWS=5000 (et PERF_SEED=50000) via tests/e2e-web.sh.
const ROWS = Number(process.env.PERF_ROWS ?? 3000);
const SEED = Number(process.env.PERF_SEED ?? ROWS + 100);

declare global {
  interface Window { __long: number[]; __events: { name: string; duration: number }[] }
}

test(`performance de la liste (spec §8.3) : ${ROWS} lignes, INP sur j < 100 ms, aucune tâche longue > 100 ms au défilement`, async ({ page }, info) => {
  test.setTimeout(900_000);
  await seed(env('E2E_PERF_EMAIL'), env('E2E_PERF_PASSWORD'), SEED);
  await signIn(page, env('E2E_PERF_EMAIL'), env('E2E_PERF_PASSWORD'));
  await expectInbox(page);
  const rows = messages(page).getByRole('option');
  await expect(rows.first()).toBeVisible({ timeout: 30_000 });

  // Défilement jusqu'au palier, tâches longues relevées pendant tout le défilement (chargement des pages compris).
  await page.evaluate(() => {
    window.__long = [];
    new PerformanceObserver((l) => window.__long.push(...l.getEntries().map((e) => e.duration))).observe({ type: 'longtask' });
  });
  // Liste virtualisée : seules les lignes visibles sont dans le DOM ; aria-setsize donne le nombre de lignes chargées.
  const scroller = page.locator('.list-rows');
  const loadedRows = async () => Number(await rows.first().getAttribute('aria-setsize'));
  for (let n = await loadedRows(), stall = 0; n < ROWS && stall < 50; ) {
    await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await page.waitForTimeout(150);
    const m = await loadedRows();
    stall = m === n ? stall + 1 : 0;
    n = m;
  }
  const loaded = await loadedRows();
  const longTasks = await page.evaluate(() => window.__long);

  // INP sur j : durée des évènements clavier (Event Timing), du keydown à l'image suivante.
  await page.evaluate(() => {
    window.__events = [];
    new PerformanceObserver((l) => window.__events.push(...l.getEntries().map((e) => ({ name: e.name, duration: e.duration })))).observe({ type: 'event', durationThreshold: 16, buffered: false } as PerformanceObserverInit);
  });
  await page.locator('body').click({ position: { x: 1, y: 1 } }); // focus hors champ : les raccourcis sont actifs
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('j');
    await page.waitForTimeout(300);
  }
  const keys = await page.evaluate(() => window.__events.filter((e) => e.name.startsWith('key')).map((e) => e.duration));
  const metrics = {
    rows: loaded,
    domNodes: await page.evaluate(() => document.getElementsByTagName('*').length),
    longTaskMax: Math.max(0, ...longTasks),
    longTaskCount: longTasks.length,
    inpJ: Math.max(0, ...keys),
    heapMB: await page.evaluate(() => Math.round(((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1e6)),
  };
  console.log('perf', JSON.stringify(metrics));
  await info.attach('perf.json', { body: JSON.stringify(metrics, null, 2), contentType: 'application/json' });
  expect(loaded).toBeGreaterThanOrEqual(ROWS);
  expect(metrics.inpJ).toBeLessThan(100);
  expect(metrics.longTaskMax).toBeLessThanOrEqual(100);
});
```

Créer `web/e2e/seed.ts` :

```ts
// Courrier de masse pour le protocole de performance (spec §8.3) : N messages créés en réception d'un compte,
// par lots Email/set (500 objets au plus par appel, limite JMAP de Stalwart), en JMAP Basic sur l'API locale.
const BATCH = 500;
const CALLS = 4; // appels par requête (maxCallsInRequest 16, maxSizeRequest 10 Mo)

export async function seed(email: string, password: string, count: number) {
  const api = process.env.E2E_API_URL ?? 'http://127.0.0.1:18080';
  const auth = 'Basic ' + Buffer.from(`${email}:${password}`).toString('base64');
  const session = await (await fetch(`${api}/jmap/session`, { headers: { Authorization: auth } })).json();
  const accountId = session.primaryAccounts['urn:ietf:params:jmap:mail'];
  const call = async (calls: unknown[]) => {
    const r = await fetch(`${api}/jmap/`, {
      method: 'POST',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail'], methodCalls: calls }),
    });
    if (!r.ok) throw new Error(`seed : HTTP ${r.status}`);
    return (await r.json()).methodResponses as [string, Record<string, any>, string][];
  };
  const [[, q]] = await call([['Mailbox/query', { accountId, filter: { role: 'inbox' } }, 'q']]);
  const inbox = q.ids[0];
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const email1 = (i: number) => ({
    mailboxIds: { [inbox]: true },
    keywords: i % 3 ? {} : { $seen: true },
    from: [{ name: `Expéditeur ${i % 97}`, email: `expediteur${i % 97}@exemple.test` }],
    to: [{ email }],
    subject: `Message de charge n° ${i}`,
    receivedAt: new Date(t0 + i * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    bodyValues: { b: { value: `Bonjour,\n\nmessage de charge n° ${i} pour le protocole de performance.\n` } },
    textBody: [{ partId: 'b', type: 'text/plain' }],
  });
  for (let start = 0; start < count; start += BATCH * CALLS) {
    const calls = [];
    for (let c = 0; c < CALLS && start + c * BATCH < count; c++) {
      const from = start + c * BATCH;
      const create = Object.fromEntries(Array.from({ length: Math.min(BATCH, count - from) }, (_, k) => [`m${from + k}`, email1(from + k)]));
      calls.push(['Email/set', { accountId, create }, `s${c}`]);
    }
    for (const [name, res] of await call(calls)) {
      if (name === 'error' || Object.keys(res.notCreated ?? {}).length) throw new Error(`seed : ${JSON.stringify(res).slice(0, 300)}`);
    }
  }
}
```


- [ ] **Step 2: Mesurer avant d'optimiser (rouge attendu)**

Run: `bash tests/e2e-web.sh`
Expected: seul `perf.spec.ts` échoue — la liste n'est pas encore virtualisée : pas d'`aria-setsize` sur les lignes, et 3 000 lignes donnent environ 99 000 nœuds DOM, des tâches longues de 130 à 190 ms et 250 à 400 ms sur `j` (mesures du tableau ci-dessus) ; tous les autres scénarios passent.


- [ ] **Step 3: Implémentation (virtualisation et lignes mémorisées)**

Installer la virtualisation (dépendance d'exécution, version exacte) :

```bash
cd web && npm install -E react-virtuoso@4.18.16
```

Puis :

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
  const threadId = threadOf(route);
  const mv = useMailView(viewKey);
  const labels = useMemo(() => labelsOf(s.mailboxes, colors), [s.mailboxes, colors]);
  const acts = viewActions(route);
  const session = client.session();
  const username = session?.username ?? '';
  const renderAccount = session?.accountId;
```

par :

```tsx
  const threadId = threadOf(route);
  const mv = useMailView(viewKey);
  const labels = useMemo(() => labelsOf(s.mailboxes, colors), [s.mailboxes, colors]);
  // Stable tant que le dossier ne change pas (ouvrir un fil change la route) : les lignes de la liste sont mémorisées.
  const actsKey = route.name === 'folder' ? route.folder : route.name;
  const acts = useMemo(() => viewActions(route), [actsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const session = client.session();
  const username = session?.username ?? '';
  const renderAccount = session?.accountId;
```

Dans `web/src/ui/MailList.tsx`, remplacer :

```tsx
// Liste des conversations (portage de design/mail-views.jsx : MailList, Row, squelettes).
// Accessibilité (spec §7.5) : listbox, options focusables (tabindex itinérant), Entrée ouvre, flèches déplacent le focus.
import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type UIEvent } from 'react';
import type { ViewActions } from '../app/actions';
import { listDate } from '../app/format';
import { PAGE, type Action, type Chip, type DateFilter as DateValue, type ListItem } from '../jmap/mail';
```

par :

```tsx
// Liste des conversations (portage de design/mail-views.jsx : MailList, Row, squelettes).
// Accessibilité (spec §7.5) : listbox, options focusables (tabindex itinérant), Entrée ouvre, flèches déplacent le focus.
import { memo, useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type UIEvent } from 'react';
import { Virtuoso, type ListProps, type VirtuosoHandle } from 'react-virtuoso';
import type { ViewActions } from '../app/actions';
import { listDate } from '../app/format';
import { PAGE, type Action, type Chip, type DateFilter as DateValue, type ListItem } from '../jmap/mail';
```

Dans `web/src/ui/MailList.tsx`, remplacer :

```tsx
  selected: boolean;
  checked: boolean;
  focusable: boolean;
  selecting: boolean;
  touch: boolean;
  acts: ViewActions;
  rowRef: (el: HTMLDivElement | null) => void;
  onOpen: (threadId: string) => void;
  onCheck: (threadId: string, range: boolean) => void;
  onAct: (a: Action, threadIds: string[]) => void;
  onMenu: (threadId: string, at: Point) => void;
}

function Row({ item, labels, lead, selected, checked, focusable, selecting, touch, acts, rowRef, onOpen, onCheck, onAct, onMenu }: RowProps) {
  const unread = !item.keywords.$seen;
  const flagged = !!item.keywords.$flagged;
  const pinned = !!item.keywords.$pinned;
```

par :

```tsx
  selected: boolean;
  checked: boolean;
  focusable: boolean;
  pos: number; // position dans la liste complète (1…n) : seules les lignes visibles sont dans le DOM
  size: number;
  selecting: boolean;
  touch: boolean;
  acts: ViewActions;
  rowRef: (threadId: string, el: HTMLDivElement | null) => void;
  onOpen: (threadId: string) => void;
  onCheck: (threadId: string, range: boolean) => void;
  onAct: (a: Action, threadIds: string[]) => void;
  onMenu: (threadId: string, at: Point) => void;
}

// Ligne mémorisée (spec §8.3) : avec des props stables, ouvrir un fil ou charger une page ne réaffiche que les lignes
// qui changent, pas les milliers déjà chargées.
const Row = memo(function Row({ item, labels, lead, selected, checked, focusable, pos, size, selecting, touch, acts, rowRef, onOpen, onCheck, onAct, onMenu }: RowProps) {
  const unread = !item.keywords.$seen;
  const flagged = !!item.keywords.$flagged;
  const pinned = !!item.keywords.$pinned;
```

Dans `web/src/ui/MailList.tsx`, remplacer :

```tsx
  };
  return (
    <div
      ref={rowRef}
      role="option"
      aria-selected={selected}
      tabIndex={focusable ? 0 : -1}
      data-thread={item.threadId}
      className={'row' + (unread ? ' unread' : '') + (selected ? ' sel' : '') + (checked ? ' checked' : '')}
```

par :

```tsx
  };
  return (
    <div
      ref={(el) => rowRef(item.threadId, el)}
      role="option"
      aria-selected={selected}
      aria-posinset={pos}
      aria-setsize={size}
      tabIndex={focusable ? 0 : -1}
      data-thread={item.threadId}
      className={'row' + (unread ? ' unread' : '') + (selected ? ' sel' : '') + (checked ? ' checked' : '')}
```

Dans `web/src/ui/MailList.tsx`, remplacer :

```tsx
      </div>
    </div>
  );
}

export interface MailListProps {
  title: string;
```

par :

```tsx
      </div>
    </div>
  );
});

export interface MailListProps {
  title: string;
```

Dans `web/src/ui/MailList.tsx`, remplacer :

```tsx
  onOpenNav: () => void;
}

export function MailList(p: MailListProps) {
  const { list } = p;
  const items = list?.items ?? [];
```

par :

```tsx
  onOpenNav: () => void;
}

// Conteneur des lignes (react-virtuoso) : la liste d'options au sens ARIA, flèches haut/bas.
function RowsList({ context, ...props }: ListProps & { context: { onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void } }) {
  return <div {...props} className="rows-in" role="listbox" aria-label={t.list.label} aria-multiselectable="true" onKeyDown={context.onKeyDown} />;
}

export function MailList(p: MailListProps) {
  const { list } = p;
  const items = list?.items ?? [];
```

Dans `web/src/ui/MailList.tsx`, remplacer :

```tsx
  const scroller = useRef<HTMLDivElement>(null);
  const filters = useRef<HTMLDivElement>(null);
  const rows = useRef(new Map<string, HTMLDivElement>());
  const [q, setQ] = useState(p.query);
  const [bulkAt, setBulkAt] = useState<Point | null>(null);
  const [hint, setHint] = useState(false);
```

par :

```tsx
  const scroller = useRef<HTMLDivElement>(null);
  const filters = useRef<HTMLDivElement>(null);
  const rows = useRef(new Map<string, HTMLDivElement>());
  // Liste virtualisée (spec §8.3, étape 2) : react-virtuoso dans le conteneur de défilement existant.
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const virtuoso = useRef<VirtuosoHandle>(null);
  const attachScroller = useCallback((el: HTMLDivElement | null) => {
    scroller.current = el;
    setScrollEl(el);
  }, []);
  // Ligne pas forcément montée : on la fait défiler dans la vue, puis on lui donne le focus.
  const focusRow = useCallback((id: string) => {
    const index = latest.current.list?.items.findIndex((i) => i.threadId === id) ?? -1;
    if (index < 0) return;
    const el = rows.current.get(id);
    if (el) return el.focus();
    virtuoso.current?.scrollIntoView({ index, done: () => requestAnimationFrame(() => rows.current.get(id)?.focus()) });
  }, []);
  // Rappels stables pour les lignes mémorisées : ils appellent toujours les props courantes.
  const latest = useRef(p);
  latest.current = p;
  const setRow = useCallback((threadId: string, el: HTMLDivElement | null) => {
    if (el) rows.current.set(threadId, el);
    else rows.current.delete(threadId);
  }, []);
  const onOpen = useCallback((id: string) => latest.current.onOpen(id), []);
  const onCheck = useCallback((id: string, range: boolean) => latest.current.onCheck(id, range), []);
  const onAct = useCallback((a: Action, ids: string[]) => latest.current.onAct(a, ids), []);
  const onMenu = useCallback((id: string, at: Point) => latest.current.onMenu(id, at), []);
  const [q, setQ] = useState(p.query);
  const [bulkAt, setBulkAt] = useState<Point | null>(null);
  const [hint, setHint] = useState(false);
```

Dans `web/src/ui/MailList.tsx`, remplacer :

```tsx

  // Le focus suit la conversation ouverte (j/k, clic) tant qu'il est dans la liste ou nulle part.
  useEffect(() => {
    const el = p.selectedId ? rows.current.get(p.selectedId) : undefined;
    const active = document.activeElement;
    if (el && (active === document.body || scroller.current?.contains(active))) el.focus();
  }, [p.selectedId]);

  // Molette verticale → défilement horizontal des filtres.
  useEffect(() => {
```

par :

```tsx

  // Le focus suit la conversation ouverte (j/k, clic) tant qu'il est dans la liste ou nulle part.
  useEffect(() => {
    const active = document.activeElement;
    if (p.selectedId && (active === document.body || scroller.current?.contains(active))) focusRow(p.selectedId);
  }, [p.selectedId, focusRow]);

  // Molette verticale → défilement horizontal des filtres.
  useEffect(() => {
```

Dans `web/src/ui/MailList.tsx`, remplacer :

```tsx
    const next = ids[Math.max(0, Math.min(ids.length - 1, cur + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (next) {
      e.preventDefault();
      rows.current.get(next)?.focus();
    }
  };

```

par :

```tsx
    const next = ids[Math.max(0, Math.min(ids.length - 1, cur + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (next) {
      e.preventDefault();
      focusRow(next);
    }
  };

```

Dans `web/src/ui/MailList.tsx`, remplacer :

```tsx
          </button>
        </div>
      )}
      <div className={'list-rows scroll' + (selecting ? ' selecting' : '')} ref={scroller} onScroll={onScroll}>
        {p.error ? (
          <div className="empty fade-in">
            <div>
```

par :

```tsx
          </button>
        </div>
      )}
      <div className={'list-rows scroll' + (selecting ? ' selecting' : '')} ref={attachScroller} onScroll={onScroll}>
        {p.error ? (
          <div className="empty fade-in">
            <div>
```

Dans `web/src/ui/MailList.tsx`, remplacer :

```tsx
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
                  touch={p.touch}
                  acts={p.acts}
                  rowRef={(el) => {
                    if (el) rows.current.set(it.threadId, el);
                    else rows.current.delete(it.threadId);
                  }}
                  onOpen={p.onOpen}
                  onCheck={p.onCheck}
                  onAct={p.onAct}
                  onMenu={p.onMenu}
                />
              </Fragment>
            ))}
          </div>
        )}
        {list && items.length > 0 && list.next < list.total && (
          <div className="list-loader" role="status" aria-label={t.list.loadingMore}>
```

par :

```tsx
            </div>
          </div>
        ) : (
          scrollEl && (
            <Virtuoso
              ref={virtuoso}
              customScrollParent={scrollEl}
              data={items}
              computeItemKey={(_, it) => it.threadId}
              increaseViewportBy={600}
              context={{ onKeyDown: moveFocus }}
              components={{ List: RowsList }}
              itemContent={(i, it) => (
                <>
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
                    pos={i + 1}
                    size={items.length}
                    selecting={selecting}
                    touch={p.touch}
                    acts={p.acts}
                    rowRef={setRow}
                    onOpen={onOpen}
                    onCheck={onCheck}
                    onAct={onAct}
                    onMenu={onMenu}
                  />
                </>
              )}
            />
          )
        )}
        {list && items.length > 0 && list.next < list.total && (
          <div className="list-loader" role="status" aria-label={t.list.loadingMore}>
```


- [ ] **Step 4: Vérifications**

Run: `cd web && npm run build && npm test`
Expected: build OK, Vitest tout vert.

Run: `bash tests/e2e-web.sh`
Expected: tous les scénarios Playwright passent ; la sortie contient une ligne `perf {"rows":3000,"domNodes":…}` avec `longTaskMax` ≤ 100 et `inpJ` < 100.

Avant le commit, `git status` ne montre aucun fichier généré (pas de `.js` à côté des sources).


- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "perf(web): liste virtualisée (react-virtuoso) et lignes mémorisées ; protocole de performance en CI"
```


### Task 4: Release GHCR, version 0.1.0, documentation

**Files:**
- Create: `.github/workflows/release.yml`
- Modify: `tests/unit.sh`, `CHANGELOG.md`, `README.md`, `docs/superpowers/specs/2026-09-30-stalmail-design.md`

**Interfaces:**
- Consumes : `VERSION`, `web/package.json` (`0.1.0`), `Dockerfile`.
- Produces : workflow `release` (tag `v*` → vérification tag = `VERSION` = `package.json`, image `ghcr.io/<propriétaire>/stalmail-web` `X.Y.Z`, `X.Y`, `latest`) ; test « VERSION = version de web/package.json » ; `CHANGELOG` `[0.1.0] - 2026-10-06` ; spec rév. 9.


- [ ] **Step 1: Modifications**

Créer `.github/workflows/release.yml` :

```yaml
name: release

# Tag vX.Y.Z (spec §9.3) : image du webmail publiée sur ghcr.io/<propriétaire>/stalmail-web (X.Y.Z, X.Y, latest).
# L'installation continue de construire l'image sur le serveur (spec §4.1) : la publication sert à qui veut l'image prête.
on:
  push:
    tags: ['v*']

permissions:
  contents: read
  packages: write

concurrency:
  group: release-${{ github.ref }}
  cancel-in-progress: false

jobs:
  image:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4
      - name: Version du tag = VERSION = web/package.json
        run: |
          v=${GITHUB_REF_NAME#v}
          [[ $v == "$(cat VERSION)" ]] || { echo "::error::tag $GITHUB_REF_NAME ≠ VERSION $(cat VERSION)"; exit 1; }
          [[ $v == "$(jq -r .version web/package.json)" ]] || { echo "::error::tag $GITHUB_REF_NAME ≠ web/package.json"; exit 1; }
      - uses: docker/setup-buildx-action@f87e5991a6d7451dcb8d9637bfbc97413f497069 # v4.4.1
      - uses: docker/login-action@dbcb813823bdd20940b903addbd779551569679f # v4.6.0
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - id: meta
        uses: docker/metadata-action@dc802804100637a589fabce1cb79ff13a1411302 # v6.2.0
        with:
          images: ghcr.io/${{ github.repository_owner }}/stalmail-web
          tags: |
            type=semver,pattern={{version}}
            type=semver,pattern={{major}}.{{minor}}
      - uses: docker/build-push-action@c3c9e263c25d99ce0380d002d59b67737d91b0dc # v7.4.0
        with:
          context: .
          push: true
          tags: ${{ steps.meta.outputs.tags }}
          labels: ${{ steps.meta.outputs.labels }}
```

Dans `CHANGELOG.md`, remplacer :

```markdown

## [Unreleased]

### Ajouté
- Webmail : connexion par e-mail et mot de passe avec code TOTP (2FA), session conservée au rechargement et entre onglets, boîte de réception mise à jour en temps réel (vue provisoire).
- Webmail : lecture du courrier — dossiers (compteurs de non-lus, Indésirables visibles), étiquettes, recherche plein texte, filtres (non lus, favoris, période), tri, pagination ; lecteur de conversations (HTML assaini, images distantes bloquées, pièces jointes, source du message) ; archiver, supprimer, spam, restaurer, lu/non lu, favori, épingle avec « Annuler » ; sélection multiple, menu contextuel, gestes tactiles ; raccourcis clavier ; thème clair/sombre.
- Webmail : rédaction — éditeur (mise en forme, pièces jointes, images intégrées, signature), brouillons enregistrés automatiquement, envoi avec « Annuler » pendant 10 s (différé côté serveur : le message part même si l'onglet est fermé), réponse rapide, répondre à tous, transfert avec les pièces jointes, raccourcis `c` et Ctrl+Entrée.
- Webmail : Réglages — profil (nom affiché, adresse de réponse), signature (enregistrée en quittant les réglages, nouvel essai après un échec), délai d'annulation d'envoi, étiquettes (renommer, recolorer, supprimer sans perdre de message), images distantes, thème, couleur d'accent, densité, largeur de la liste, notifications ; lien vers l'espace compte Stalwart (mot de passe, 2FA).
- Webmail : Aide et raccourcis (touche `?`, version affichée), notification à l'arrivée d'un message (toast, notification système, son), sélecteur de comptes (comptes de groupe, boîtes partagées) ; au changement de compte, la sélection est vidée et brouillons et identité de l'ancien compte sont ignorés.
- Environnement de développement : `scripts/dev-stalwart.sh`, `npm run dev`, tests Vitest et Playwright, job CI `web`.

### Corrigé
- Webmail : « Annuler » ne défait que l'action annulée (une modification faite ailleurs entre-temps est conservée) ; réponses (soi-même, Reply-To, brouillons du fil, références) ; brouillon rouvert puis vidé supprimé ; confirmation avant de fermer l'onglet pendant une saisie.
- `install.sh backup` : sûr face à Ctrl-C (Stalwart redémarre), noms d'archive uniques.
- `install.sh upgrade` : le retour arrière rétablit la branche d'origine ; une `STALMAIL_VERSION` exportée est ignorée ; l'image précédente est supprimée après une mise à jour réussie.
- Administration Stalwart : la connexion ne renvoie plus vers la page de connexion du webmail (`STALWART_PUBLIC_URL` sur le port de l'admin).
- Relais SMTP mis à jour en place ; `install.sh status` ne demande plus rien ; consigne de re-bootstrap si les volumes ont été effacés ; `docker compose` reçoit `--env-file`.

### Migration
- Aucune : `./install.sh upgrade` reconstruit l'image du webmail (nouvelle variable transmise au frontal : `ADMIN_PORT`, déjà présente dans `.env`).

## [0.1.0] - 2026-10-01

### Ajouté
- `install.sh` : installation en une commande (Stalwart v0.16.24 + frontal Caddy), bootstrap par l'API avec reprise, compte utilisateur, alias `postmaster@`/`abuse@`, client OAuth, certificats Let's Encrypt, relais SMTP optionnel, DNS à créer, diagnostic de délivrabilité.
- `install.sh status`, `install.sh backup`, `install.sh upgrade <version>` avec retour arrière automatique.

### Migration
- Aucune (première version).
```

par :

```markdown

## [Unreleased]

## [0.1.0] - 2026-10-06

Première version publiée.

### Ajouté
- `install.sh` : installation en une commande (Stalwart v0.16.24 + frontal Caddy), bootstrap par l'API avec reprise, compte utilisateur, alias `postmaster@`/`abuse@`, client OAuth, certificats Let's Encrypt, relais SMTP optionnel, DNS à créer, diagnostic de délivrabilité.
- `install.sh status`, `install.sh backup` (sûr face à Ctrl-C), `install.sh upgrade <version>` avec retour arrière automatique.
- Webmail : connexion par e-mail et mot de passe avec code TOTP (2FA), session conservée au rechargement et entre onglets, boîte de réception mise à jour en temps réel (vue provisoire).
- Webmail : lecture du courrier — dossiers (compteurs de non-lus, Indésirables visibles), étiquettes, recherche plein texte, filtres (non lus, favoris, période), tri, pagination ; lecteur de conversations (HTML assaini, images distantes bloquées, pièces jointes, source du message) ; archiver, supprimer, spam, restaurer, lu/non lu, favori, épingle avec « Annuler » ; sélection multiple, menu contextuel, gestes tactiles ; raccourcis clavier ; thème clair/sombre.
- Webmail : rédaction — éditeur (mise en forme, pièces jointes, images intégrées, signature), brouillons enregistrés automatiquement, envoi avec « Annuler » pendant 10 s (différé côté serveur : le message part même si l'onglet est fermé), réponse rapide, répondre à tous, transfert avec les pièces jointes, raccourcis `c` et Ctrl+Entrée.
- Webmail : Réglages — profil (nom affiché, adresse de réponse), signature (enregistrée en quittant les réglages, nouvel essai après un échec), délai d'annulation d'envoi, étiquettes (renommer, recolorer, supprimer sans perdre de message), images distantes, thème, couleur d'accent, densité, largeur de la liste, notifications ; lien vers l'espace compte Stalwart (mot de passe, 2FA).
- Webmail : Aide et raccourcis (touche `?`, version affichée), notification à l'arrivée d'un message (toast, notification système, son), sélecteur de comptes (comptes de groupe, boîtes partagées) ; au changement de compte, la sélection est vidée et brouillons et identité de l'ancien compte sont ignorés.
- Webmail : application installable (PWA : manifeste, icônes, couleur de barre selon le thème, sans service worker), polices auto-hébergées (Onest, Inter Tight, Newsreader, Geist Mono ; choix dans Apparence), liste virtualisée (milliers de conversations sans ralentissement).
- Image du webmail publiée sur `ghcr.io/kkzakaria/stalmail-web` à chaque version (l'installation la construit toujours sur le serveur).
- Environnement de développement : `scripts/dev-stalwart.sh`, `npm run dev`, tests Vitest et Playwright (dont le protocole de performance), CI `web`, `install` et `release`.

### Migration
- Aucune (première version).
```

Dans `README.md`, remplacer :

```markdown

Raccourcis du webmail : `/` rechercher, `j`/`k` conversation suivante/précédente, `Entrée` ouvrir, `u` fermer, `e` archiver, `#` supprimer, `s` favori, `x` sélectionner, `g` puis `i`/`f`/`e`/`b`/`a`/`j`/`c` pour changer de dossier, `c` nouveau message, Ctrl+Entrée envoyer.

Tests : `cd web && npm test` (Vitest) ; `bash tests/e2e-web.sh` (Playwright contre une vraie installation en localhost, plusieurs minutes) ; `bash tests/unit.sh`, `bash tests/stack.sh`, `bash tests/e2e-install.sh` pour `install.sh` et la pile. Playwright demande les dépendances système de Chromium : `cd web && sudo npx playwright install-deps chromium`.

## Récupération
```

par :

```markdown

Raccourcis du webmail : `/` rechercher, `j`/`k` conversation suivante/précédente, `Entrée` ouvrir, `u` fermer, `e` archiver, `#` supprimer, `s` favori, `x` sélectionner, `g` puis `i`/`f`/`e`/`b`/`a`/`j`/`c` pour changer de dossier, `c` nouveau message, Ctrl+Entrée envoyer.

Performance (spec §8.3) : `tests/e2e-web.sh` charge 3 000 conversations dans le compte de test « perf » et vérifie la réactivité ; paliers plus lourds : `PERF_SEED=50000 PERF_ROWS=5000 bash tests/e2e-web.sh`.

Publier une version : mettre la même version dans `VERSION` et `web/package.json`, dater sa section dans `CHANGELOG.md` (avec « Migration »), fusionner, puis `git tag vX.Y.Z && git push origin vX.Y.Z`. Le workflow `release` vérifie la version et publie l'image `ghcr.io/kkzakaria/stalmail-web` (`X.Y.Z`, `X.Y`, `latest`) ; tant que le dépôt est privé, l'image l'est aussi.

Tests : `cd web && npm test` (Vitest) ; `bash tests/e2e-web.sh` (Playwright contre une vraie installation en localhost, plusieurs minutes) ; `bash tests/unit.sh`, `bash tests/stack.sh`, `bash tests/e2e-install.sh` pour `install.sh` et la pile. Playwright demande les dépendances système de Chromium : `cd web && sudo npx playwright install-deps chromium`.

## Récupération
```

Dans `README.md`, remplacer :

```markdown

## Données personnelles (RGPD)

Vous êtes responsable du traitement des données de votre serveur. stalmail-web ne charge aucune ressource externe et n'envoie aucune télémétrie.
```

par :

```markdown

## Données personnelles (RGPD)

Vous êtes responsable du traitement des données de votre serveur. stalmail-web ne charge aucune ressource externe et n'envoie aucune télémétrie ; ses polices sont servies par le serveur lui-même (licence SIL OFL 1.1).
```

Dans `docs/superpowers/specs/2026-09-30-stalmail-design.md`, remplacer :

```markdown
# Stalmail — spécification de conception (V1)

Date : 2026-09-30 · Statut : en revue (rév. 8, après plan 4c ; rév. 7 : après plan 4b ; rév. 6 : après plan 4a ; rév. 5 : après plan 3 ; rév. 4 : après plan 2 ; rév. 3 : après spikes — voir `spikes/FINDINGS.md`)

## 1. Objectif

```

par :

```markdown
# Stalmail — spécification de conception (V1)

Date : 2026-09-30 · Statut : en revue (rév. 9, après plan 4d ; rév. 8 : après plan 4c ; rév. 7 : après plan 4b ; rév. 6 : après plan 4a ; rév. 5 : après plan 3 ; rév. 4 : après plan 2 ; rév. 3 : après spikes — voir `spikes/FINDINGS.md`)

## 1. Objectif

```

Dans `docs/superpowers/specs/2026-09-30-stalmail-design.md`, remplacer :

```markdown
| Service | Image | Ports publics |
|---|---|---|
| `stalwart` | `stalwartlabs/stalwart:v0.16.24@sha256:ec011be2…` (tag **et** digest, FINDINGS §1) | 25, 465, 993, 4190 ; `ADMIN_PORT` → listener HTTPS natif de Stalwart. Pas de 587 : la soumission passe par 465 (TLS implicite) |
| `stalmail-web` | `ghcr.io/<org>/stalmail-web:<STALMAIL_VERSION>` ; construit localement (`build: .`) jusqu'à la publication GHCR (plan 4) | 80, `WEBMAIL_PORT` |

- Le listener HTTP interne de Stalwart (`stalwart:8080`) n'est jamais publié : il ne sert qu'à Caddy.
  L'API d'administration est publiée sur `127.0.0.1:${STALWART_API_PORT:-18080}` (loopback) pour `install.sh`.
```

par :

```markdown
| Service | Image | Ports publics |
|---|---|---|
| `stalwart` | `stalwartlabs/stalwart:v0.16.24@sha256:ec011be2…` (tag **et** digest, FINDINGS §1) | 25, 465, 993, 4190 ; `ADMIN_PORT` → listener HTTPS natif de Stalwart. Pas de 587 : la soumission passe par 465 (TLS implicite) |
| `stalmail-web` | `stalmail-web:<STALMAIL_VERSION>`, construit sur le serveur (`build: .`) par `install.sh` ; la même image est publiée à chaque version sur `ghcr.io/<org>/stalmail-web` (§9), sans être utilisée par l'installation (fonctionne avec un dépôt privé, sans jeton) | 80, `WEBMAIL_PORT` |

- Le listener HTTP interne de Stalwart (`stalwart:8080`) n'est jamais publié : il ne sert qu'à Caddy.
  L'API d'administration est publiée sur `127.0.0.1:${STALWART_API_PORT:-18080}` (loopback) pour `install.sh`.
```

Dans `docs/superpowers/specs/2026-09-30-stalmail-design.md`, remplacer :

````markdown
> **Plan 4b (livré)** : éditeur, envoi annulable côté serveur, brouillons automatiques, pièces jointes et images intégrées, réponse rapide, répondre à tous, transfert, raccourcis `c` et Ctrl+Entrée.
>
> **Plan 4c (livré)** : Réglages (§7.4), Aide et raccourci `?` (version affichée), notifications d'arrivée (toast « Nouveau message », notification système, son), sélecteur de comptes, « Annuler » par correctif inverse (issue #10), corrections de l'issue #12. PWA, polices, performance et release : plan 4d.

```
web/src/
````

par :

````markdown
> **Plan 4b (livré)** : éditeur, envoi annulable côté serveur, brouillons automatiques, pièces jointes et images intégrées, réponse rapide, répondre à tous, transfert, raccourcis `c` et Ctrl+Entrée.
>
> **Plan 4c (livré)** : Réglages (§7.4), Aide et raccourci `?` (version affichée), notifications d'arrivée (toast « Nouveau message », notification système, son), sélecteur de comptes, « Annuler » par correctif inverse (issue #10), corrections de l'issue #12. PWA, polices, performance et release : plan 4d.
>
> **Plan 4d (livré)** : PWA, polices auto-hébergées (choix dans Apparence), liste virtualisée (protocole §8.3), workflow de release GHCR, version 0.1.0.

```
web/src/
````

Dans `docs/superpowers/specs/2026-09-30-stalmail-design.md`, remplacer :

````markdown
└── main.tsx
```

Dépendances d'exécution : `react`, `react-dom`, `dompurify`. `react-virtuoso` seulement si le
protocole §8.3 l'exige.

**Langue** : français seul en V1. Chaînes centralisées dans `strings.ts` ; dates et durées via
`Intl.DateTimeFormat` / `Intl.RelativeTimeFormat` (locale `fr`). L'ajout d'une langue ne touche pas
````

par :

````markdown
└── main.tsx
```

Dépendances d'exécution : `react`, `react-dom`, `dompurify`, `react-virtuoso` (retenu par le protocole §8.3).
Polices : `@fontsource-variable/*` (fichiers copiés au build).

**Langue** : français seul en V1. Chaînes centralisées dans `strings.ts` ; dates et durées via
`Intl.DateTimeFormat` / `Intl.RelativeTimeFormat` (locale `fr`). L'ajout d'une langue ne touche pas
````

Dans `docs/superpowers/specs/2026-09-30-stalmail-design.md`, remplacer :

```markdown
service worker** en V1. Hauteurs en `100dvh` (iOS). Sur iOS, les notifications exigent l'app
installée : l'indiquer dans Réglages → Notifications.

**Vie privée** : aucune ressource externe, aucune télémétrie. Les polices auto-hébergées arrivent au
plan 4c (d'ici là, repli sur les polices système).

### 7.1 Routes (`useRoute`, ~40 lignes sur `history.pushState` / `popstate`)

```

par :

```markdown
service worker** en V1. Hauteurs en `100dvh` (iOS). Sur iOS, les notifications exigent l'app
installée : l'indiquer dans Réglages → Notifications.

**Vie privée** : aucune ressource externe, aucune télémétrie. Polices auto-hébergées (`@fontsource-variable` :
Onest, Inter Tight, Newsreader, Geist Mono, licence OFL 1.1), copiées dans `dist/` au build ; police de
l'interface au choix dans Réglages → Apparence.

**PWA (plan 4d)** : `manifest.webmanifest` (`display: standalone`, icônes 192/512, masquable, SVG), icône
`apple-touch-icon`, `theme-color` mis à jour selon le thème choisi ; icônes produites par
`web/scripts/icons.ts` depuis `public/icons/icon.svg`.

### 7.1 Routes (`useRoute`, ~40 lignes sur `history.pushState` / `popstate`)

```

Dans `docs/superpowers/specs/2026-09-30-stalmail-design.md`, remplacer :

```markdown

« Tri et alertes » (expéditeurs bloqués via Sieve) : V1.1.

Écarts au prototype (plan 4c) : « Intelligence » retirée (pas d'IA) ; police de l'interface au plan 4d (polices
auto-hébergées) ; « Couleur du compte », « Fuseau horaire », « Envoyer puis archiver », « Accusés de lecture »,
« Insérer automatiquement la signature » non repris (la signature s'insère par le bouton de l'éditeur ; elle est enregistrée en quittant les réglages, nouvel essai après un échec) ; supprimer
une étiquette ne supprime aucun message : ils sont d'abord sortis de l'étiquette par lots vérifiés (ceux qui n'étaient que sous elle passent dans Archivés), puis la boîte est détruite sans `onDestroyRemoveEmails` (un message arrivé entre-temps fait échouer la suppression au lieu d'être perdu) ; notifications
```

par :

```markdown

« Tri et alertes » (expéditeurs bloqués via Sieve) : V1.1.

Écarts au prototype (plan 4c) : « Intelligence » retirée (pas d'IA) ; police de l'interface livrée au plan 4d (polices
auto-hébergées) ; « Couleur du compte », « Fuseau horaire », « Envoyer puis archiver », « Accusés de lecture »,
« Insérer automatiquement la signature » non repris (la signature s'insère par le bouton de l'éditeur ; elle est enregistrée en quittant les réglages, nouvel essai après un échec) ; supprimer
une étiquette ne supprime aucun message : ils sont d'abord sortis de l'étiquette par lots vérifiés (ceux qui n'étaient que sous elle passent dans Archivés), puis la boîte est détruite sans `onDestroyRemoveEmails` (un message arrivé entre-temps fait échouer la suppression au lieu d'être perdu) ; notifications
```

Dans `docs/superpowers/specs/2026-09-30-stalmail-design.md`, remplacer :

```markdown

### 8.2 Bout en bout (Playwright contre une vraie installation : `install.sh` en localhost, build de production servi par Caddy ; `tests/e2e-web.sh`)

Scénarios 1–2 livrés au plan 3 ; 4 (archiver + annuler, étiqueter un fil de deux messages, lu/non lu, recherche), 5 (390 px) au plan 4a ; 3 et 6 (rédaction comprise) au plan 4b ; réglages, aide, arrivées et compte de groupe au plan 4c ; le 7 au plan 4d.

1. Connexion, dont compte avec 2FA TOTP.
2. Mail envoyé en SMTP → visible sans rechargement (push).
```

par :

```markdown

### 8.2 Bout en bout (Playwright contre une vraie installation : `install.sh` en localhost, build de production servi par Caddy ; `tests/e2e-web.sh`)

Scénarios 1–2 livrés au plan 3 ; 4 (archiver + annuler, étiqueter un fil de deux messages, lu/non lu, recherche), 5 (390 px) au plan 4a ; 3 et 6 (rédaction comprise) au plan 4b ; réglages, aide, arrivées et compte de groupe au plan 4c ; le 7 (performance) et la PWA au plan 4d.

1. Connexion, dont compte avec 2FA TOTP.
2. Mail envoyé en SMTP → visible sans rechargement (push).
```

Dans `docs/superpowers/specs/2026-09-30-stalmail-design.md`, remplacer :

```markdown
- Étape 2 sinon : `react-virtuoso` dans `MailList`.
- Le test reste en CI comme garde-fou de régression.

### 8.4 `install.sh`

ShellCheck ; exécution non interactive en CI (`MAIL_HOSTNAME=localhost`) → vérifie domaine, premier
```

par :

```markdown
- Étape 2 sinon : `react-virtuoso` dans `MailList`.
- Le test reste en CI comme garde-fou de régression.

Résultats (plan 4d, Chromium, installation localhost) :

| Mesure à 3 000 lignes | Sans optimisation | Étape 1 (`content-visibility`) | Lignes mémorisées | Étape 2 (`react-virtuoso`) |
|---|---|---|---|---|
| Nœuds DOM | 99 172 | 99 172 | 99 172 | 752 |
| Tâche longue max. (défilement) | 163 ms | 134 ms | 109–188 ms | aucune |
| INP sur `j` | 408 ms | 336 ms | 144–264 ms | 24 ms |

Étape 1 insuffisante : la virtualisation est retenue (avec les lignes mémorisées, `React.memo`). À 50 000 messages
et 5 000 lignes chargées : 752 nœuds, aucune tâche longue, INP 40 ms, tas 14 Mo. Le test de CI tourne sur un
compte dédié (« perf », 3 100 messages injectés par `web/e2e/seed.ts`) ; `PERF_SEED` / `PERF_ROWS` règlent les paliers.
Lignes absentes du DOM : `aria-setsize` / `aria-posinset` sur chaque option, focus amené par `scrollIntoView`.

### 8.4 `install.sh`

ShellCheck ; exécution non interactive en CI (`MAIL_HOSTNAME=localhost`) → vérifie domaine, premier
```

Dans `docs/superpowers/specs/2026-09-30-stalmail-design.md`, remplacer :

```markdown
1. Chaque push (job `web`, `.github/workflows/web.yml`) : typecheck, Vitest. « lint » = `tsc --noEmit` (pas d'ESLint en V1).
2. PR et `main` : Playwright (`tests/e2e-web.sh`, job `web`) ; job `install` (`.github/workflows/install.yml`) : ShellCheck,
   `tests/unit.sh`, `tests/stack.sh`, `tests/e2e-install.sh`.
3. Tag `v*` : build et push `ghcr.io/<org>/stalmail-web` (`X.Y.Z`, `X.Y`, `latest`).

## 10. Versionnage, sauvegardes et mises à jour

```

par :

```markdown
1. Chaque push (job `web`, `.github/workflows/web.yml`) : typecheck, Vitest. « lint » = `tsc --noEmit` (pas d'ESLint en V1).
2. PR et `main` : Playwright (`tests/e2e-web.sh`, job `web`) ; job `install` (`.github/workflows/install.yml`) : ShellCheck,
   `tests/unit.sh`, `tests/stack.sh`, `tests/e2e-install.sh`.
3. Tag `v*` (`.github/workflows/release.yml`) : vérifie tag = `VERSION` = `web/package.json`, puis build et push
   `ghcr.io/<org>/stalmail-web` (`X.Y.Z`, `X.Y`, `latest`). `tests/unit.sh` vérifie aussi `VERSION` = `web/package.json`.

## 10. Versionnage, sauvegardes et mises à jour

```

Dans `tests/unit.sh`, remplacer :

```bash
  ( provision_relay ) >/dev/null 2>&1; rc=$?
  [[ $rc != 0 ]] && ! grep -q "outbound .relay." "$log"'

echo "# $PASS ok, $FAIL échec(s)"
((FAIL == 0))
```

par :

```bash
  ( provision_relay ) >/dev/null 2>&1; rc=$?
  [[ $rc != 0 ]] && ! grep -q "outbound .relay." "$log"'

# Version du produit (spec §10) : VERSION et web/package.json identiques (la release les vérifie contre le tag).
t "VERSION = version de web/package.json" eq "$(jq -r .version "$ROOT/web/package.json")" "$(cat "$ROOT/VERSION")"

echo "# $PASS ok, $FAIL échec(s)"
((FAIL == 0))
```


- [ ] **Step 2: Vérifications**

Run: `cd web && npm run build && npm test`
Expected: build OK, Vitest tout vert.

Run: `bash tests/unit.sh`
Expected: `# N ok, 0 échec(s)` (dont « VERSION = version de web/package.json »).

Run: `docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:latest`
Expected: aucune sortie (code 0).

Avant le commit, `git status` ne montre aucun fichier généré (pas de `.js` à côté des sources).


- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "ci: release GHCR sur tag ; docs: version 0.1.0, spec rév. 9"
```


---

## Après la fusion (hors plan, avec l'accord de l'utilisateur)

Publication de la version : vérifier la date de `[0.1.0]` dans `CHANGELOG.md` (corriger si le tag est posé un autre jour), puis `git tag v0.1.0 && git push origin v0.1.0`. Le workflow `release` publie `ghcr.io/kkzakaria/stalmail-web:0.1.0`, `0.1` et `latest` (privés tant que le dépôt l'est).
