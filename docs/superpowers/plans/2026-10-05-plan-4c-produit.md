# Plan 4c — Produit : réglages, aide, notifications, comptes partagés — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Terminer le produit côté utilisateur : Réglages (profil, signature, délai d'annulation, étiquettes, confidentialité, apparence, notifications), Aide et raccourci `?`, notification à l'arrivée d'un message, sélecteur de comptes (comptes de groupe, boîtes partagées), « Annuler » par correctif inverse (issue #10) et les corrections de l'issue #12.

**Architecture:** Réglages et Aide sont deux vues plein cadre qui remplacent la liste et le lecteur sur les routes `/settings/:section` et `/help` (déjà parsées depuis 4a). Les préférences de l'appareil vivent dans un petit magasin partagé (`app/prefs.ts`, `localStorage`, valeurs relues et validées) ; celles du compte sur le serveur (`Identity/set`, `Mailbox/set`). Les arrivées sont détectées par le store pendant la synchronisation (`Email/changes` → `created`) et annoncées à `MailApp`. Le compte actif est l'`accountId` que le client ajoute à tous les appels : changer de compte = `client.setAccount` + rechargement du store.

**Tech Stack:** React 19, TypeScript 7, Vite 8, Vitest 5 (+ jsdom), Playwright (Chromium), Caddy 2.11, Stalwart `v0.16.24`.

**Spec:** `docs/superpowers/specs/2026-09-30-stalmail-design.md` (rév. 7) — §6 (Signature/nom/réponse-à, Sélecteur de compte), §7 (Langue, PWA : note iOS des notifications, Vie privée), §7.1 (routes `/settings/:section`, `/help`), §7.4 (Réglages V1), §7.5 (focus, `aria-live`), §8.2, §10 (version affichée dans l'Aide).

**Découpage** : le plan 4c initial est scindé (choix de l'utilisateur, 2026-10-05) : **4c Produit** (ce plan) · 4d Livraison (PWA, polices auto-hébergées, protocole de performance et `seed.ts`, release GHCR et v0.1.0).

**Méthode** : le code de ce plan a été assemblé et validé hors du dépôt avant rédaction (worktree de brouillon, 2026-10-05) : chaque tâche compile (`tsc --noEmit`) et passe Vitest (179 → 194 tests) ; la suite Playwright complète passe à la fin (32/32). Deux défauts trouvés ainsi sont déjà corrigés dans le code du plan : la course « arrivée pendant le chargement initial » (scénario de test) et le chargement d'identité de l'ancien compte terminé après un changement de compte (produit, tâche 6).

## Sources vérifiées pour ce plan (règle : documentation d'abord, puis confirmation)

Documentation : stalw.art (*Principals › Group*, *Collaboration › Sharing*, *Reference › Account*, *Account Manager*), RFC 8621 (§2 Mailbox, §6 Identity), RFC 9670 (JMAP Sharing), RFC 9425 (Quotas). Confirmations sur le Stalwart de dev (`compose.dev.yml`), le 2026-10-05 :

| Comportement | Documentation | Confirmation |
|---|---|---|
| `Identity/set` `update` de `name`, `replyTo` (tableau ou `null`), `htmlSignature`, `textSignature` : accepté et relu par `Identity/get` ; `email` non modifiable (`invalidProperties`) | RFC 8621 §6 | identité d'alice modifiée puis remise |
| Une identité par adresse du compte (adresse principale et alias), `name` = adresse par défaut ; identités supprimables (`mayDelete: true`) | RFC 8621 §6 | 3 identités pour alice |
| `Mailbox/set` : `create` (boîte non abonnée par défaut, `isSubscribed: false`), `update {name}` (aussi sur les boîtes à rôle : à empêcher côté client), `destroy` d'une boîte non vide refusé (`mailboxHasEmail`) sauf `onDestroyRemoveEmails: true`, qui **supprime** les emails présents seulement dans cette boîte | RFC 8621 §2.5 | essais sur des boîtes de test |
| Pas de propriété de couleur sur `Mailbox` (`color` refusé) : les couleurs d'étiquettes restent sur l'appareil | RFC 8621 §2.1 | `invalidProperties` |
| Compte de groupe : un membre voit le compte du groupe dans `session.accounts` (`isPersonal: false`), droits complets, `Identity/get` autorisé (adresse du groupe), et le flux d'évènements signale ses changements | stalw.art *Principals › Group* | groupe `equipe@`, alice membre |
| Boîte partagée par `shareWith` : compte de l'autre utilisateur dans `session.accounts`, `Mailbox/get` ne montre que la boîte partagée (`myRights` fidèles), `Identity/get` → `forbidden`, **aucun évènement push** pour ce compte (Stalwart 0.16.24 ne s'abonne qu'au compte et à ses groupes) ; `isReadOnly` reste `false` même en lecture seule | RFC 9670 ; source `crates/common/src/storage/state.rs` | bob partage « Projet » à alice |
| Espace compte (mot de passe, 2FA) : application `/account/` sur le port d'administration | stalw.art *Account Manager* | `/account` → 302 → `/account/` 200 |
| `Quota/get` disponible (liste vide sans quota) | RFC 9425 | non utilisé dans ce plan |
| `Email/changes` : `created` contient les emails livrés depuis l'état connu (base des notifications d'arrivée) | RFC 8620 §5.2 | scénario Playwright « arrivée » |

## Écarts à la spec (à valider par l'utilisateur avant exécution ; la tâche 9 met la spec à jour)

1. **Mot de passe et 2FA** : lien vers l'espace compte de Stalwart (`https://MAIL_HOSTNAME:ADMIN_PORT/account/`), adresse servie par Caddy sur `/config.json` (le webmail ne connaît pas le port d'administration au build). Pas de changement de mot de passe dans le webmail. README : si le port d'administration est réservé à l'IP de l'administrateur, c'est lui qui change les mots de passe.
2. **Sections des Réglages** : Profil, Rédaction, Étiquettes, Confidentialité (compte) ; Apparence, Notifications (cet appareil). Retirés du prototype : Intelligence (pas d'IA), Tri et alertes (V1.1, spec), couleur du compte, fuseau horaire, « Envoyer puis archiver », accusés de lecture, insertion automatique de la signature (la signature s'insère par le bouton de l'éditeur), compte d'envoi par défaut ; « Police de l'interface » arrive avec les polices auto-hébergées (4d).
3. **Supprimer une étiquette ne supprime aucun message** : ceux qui n'étaient que sous elle passent dans Archivés avant la destruction de la boîte (sinon Stalwart les supprimerait).
4. **Couleurs d'étiquettes** : toujours sur l'appareil (pas de propriété serveur) ; une seule table pour tous les comptes (des identifiants de boîtes identiques entre comptes partagent leur couleur : cosmétique).
5. **Notifications** : pour le compte actif seulement ; le toast « Nouveau message » ne remplace jamais un toast affiché (« Annuler », « Message envoyé »…) ; notification système seulement quand l'onglet n'est pas au premier plan ; son synthétisé (aucun fichier, aucune ressource externe) ; au plus 50 arrivées relues après une longue coupure.
6. **Comptes partagés** : bascule d'un compte à l'autre (un à la fois, comme le design), compte actif gardé par onglet (`sessionStorage`). Comptes de groupe : push. Boîtes partagées par `shareWith` : relève toutes les 60 s pour tout compte autre que le sien. Envoi avec l'identité du compte actif ; sans identité (boîte partagée par `shareWith`), l'éditeur ne s'ouvre pas et un message l'explique. Compte sans boîte de réception : première boîte ouverte.
7. **Aide** : raccourcis réellement câblés (dont `G J` Indésirables et Ctrl+Entrée), gestes tactiles, version lue dans `package.json` (passée à `0.1.0`, la version du produit) ; liens « Centre d'aide », « Support », « Nouveautés » retirés (aucun service derrière).
8. **Profil** : identité de l'adresse de connexion (comme l'envoi) ; les identités des alias ne sont pas modifiables (V1.1). L'adresse de réponse du profil est ajoutée aux messages envoyés (`replyTo` de l'`Email` : JMAP ne l'applique pas tout seul).
9. **Issue #12, reportés** : un toast d'action remplace encore le précédent (dernier « Annuler » gagnant) ; attente fixe de 15 s du scénario « annuler » ; adresses sans point dans le domaine (`user@localhost`) toujours refusées (documenté dans le code).

## Global Constraints

- Runtime web inchangé : `react`, `react-dom`, `dompurify@3.4.16`. Aucune nouvelle dépendance.
- Préférences de l'appareil : clé `localStorage` `stalmail.prefs` (JSON validé par `sanitizePrefs` : accent dans `ACCENTS`, densité dans `DENSITIES`, largeur 320–460) ; délai d'envoi toujours sous `stalmail.sendDelay` (`0`, `10`, `30`) ; thème sous `stalmail.theme` ; compte actif sous `sessionStorage` `stalmail.account`.
- JMAP : `Identity/set` pour profil et signature ; `Mailbox/set` pour les étiquettes (création avec `isSubscribed: true`) ; jamais de renommage ni de suppression d'une boîte à rôle (seules les boîtes sans rôle sont listées).
- Tout HTML inséré dans une zone d'édition (signature comprise) passe par `sanitizeEmailHtml(html, { allowRemote: false, cid: () => undefined, editor: true })`.
- Aucune ressource externe (CSP, vie privée) : lien de l'espace compte servi par le frontal (`/config.json`), son synthétisé par Web Audio.
- Toutes les chaînes UI en français dans `web/src/strings.ts` ; boutons à icône seule avec `aria-label`.
- Vérification de type : `npx tsc --noEmit` ou `npm run build`, **jamais `tsc -b`** (il écrit des `.js` à côté des sources).
- Toute tâche se termine par `cd web && npm run build && npm test` vert ; les tâches 2 à 8 aussi par `bash tests/e2e-web.sh` vert (installation localhost ; ports 25/80/443/465/993/4190/8443/18080 libres ; le Stalwart de dev n'utilise que 8080 et 2525) ; la tâche 2 aussi par `bash tests/stack.sh`.

## Review Focus

- **Changer de compte pendant un chargement** (identité, liste) : rien de l'ancien compte ne reste utilisé (envoi avec la bonne identité) — tâche 6 (garde sur le chargement d'identité ; Playwright « compte de groupe » : envoi juste après la bascule, expéditeur vérifié côté serveur).
- **Supprimer une étiquette qui est la seule boîte de certains messages** : aucun message perdu, ils passent dans Archivés — tâche 4 (unitaire `deleteLabel`, Playwright vérifié côté serveur).
- **Préférences trafiquées ou illisibles dans `localStorage`** (couleur arbitraire, JSON cassé) : défauts, rien d'injecté dans le CSS — tâche 2 (unitaire `sanitizePrefs`).
- **Arrivée d'un message pendant un « Annuler » ou juste après « Message envoyé »** : le toast affiché reste — tâche 5 (`offer` ; Playwright `compose.spec` « Message envoyé » toujours visible alors que le message arrive aussitôt).
- **Beaucoup d'arrivées d'un coup** (reconnexion après une coupure) : un seul toast résumé, au plus 50 emails relus — tâche 5 (unitaires `summary` et filtre des arrivées).

---

## Structure des fichiers

| Fichier | Rôle |
|---|---|
| `web/src/jmap/mail.ts`, `web/src/jmap/store.ts` (+ tests) | `inversePatch` (#10) ; `renameLabel`, `deleteLabel` ; arrivées (`onNewMail`). |
| `web/src/jmap/client.ts` (+ test) | Comptes de courrier de la session, `setAccount`. |
| `web/src/jmap/send.ts`, `web/src/jmap/compose.ts` (+ tests) | `updateIdentity` ; `replyTo` des brouillons ; corrections de réponse (#12). |
| `web/src/app/prefs.ts` (+ test) | Préférences de l'appareil (magasin partagé, validation, apparence). |
| `web/src/app/notify.ts` (+ test) | Résumé des arrivées, notification système, son. |
| `web/src/app/account.ts` | Compte actif de l'onglet. |
| `web/src/ui/Settings.tsx`, `web/src/ui/Help.tsx` (+ test) | Vues Réglages et Aide (portages du design). |
| `web/src/app/MailApp.tsx`, `App.tsx`, `useToast.ts`, `useSend.ts`, `useShortcuts.ts`, `main.tsx` | Câblage. |
| `web/src/ui/Sidebar.tsx`, `Reader.tsx`, `Composer.tsx` | Menu du compte, réponses, éditeur. |
| `web/src/strings.ts`, `web/src/env.d.ts`, `web/vite.config.ts`, `web/package.json` | Chaînes, version injectée. |
| `Caddyfile`, `docker-compose.yml`, `tests/stack.sh` | `/config.json`. |
| `tests/e2e-web.sh`, `web/e2e/*.spec.ts`, `web/e2e/helpers.ts` | Groupe « equipe » de test ; scénarios. |
| `docs/superpowers/specs/…`, `README.md`, `CHANGELOG.md` | Tâche 9. |

---


### Task 1: « Annuler » par correctif inverse (issue #10)

**Files:**
- Modify: `web/src/jmap/mail.ts`, `web/src/jmap/store.ts`
- Test: `web/src/jmap/mail.test.ts`, `web/src/jmap/store.test.ts`

**Interfaces:**
- Consumes : `Patch`, `EmailState`, `Flags` (`jmap/mail.ts`).
- Produces : `inversePatch(p: Patch, e: EmailState): Patch` — chemins `mailboxIds/<id>` et `keywords/<k>` que `p` change, remis à leur valeur d'avant (`true` ou `null`) ; un remplacement complet (`mailboxIds: {…}`) devient les seuls chemins qui changent. `store.act` renvoie un « Annuler » qui envoie ce correctif inverse.


- [ ] **Step 1: Tests (rouges)**

Dans `web/src/jmap/mail.test.ts`, remplacer :

```ts
import { describe, expect, it } from 'vitest';
import type { Invocation } from './client';
import { applyPatch, dateBounds, inView, listCalls, listConditions, parseList, patchFor, rolesOf, type Action, type EmailState, type ListParams, type Mailbox } from './mail';

const mb = (id: string, role: string | null): Mailbox => ({ id, name: id, role, parentId: null, sortOrder: 0, totalEmails: 0, unreadEmails: 0, totalThreads: 0, unreadThreads: 0 });
const ROLES = rolesOf([mb('in', 'inbox'), mb('ar', 'archive'), mb('jk', 'junk'), mb('tr', 'trash'), mb('se', 'sent'), mb('lb', null)]);
```

par :

```ts
import { describe, expect, it } from 'vitest';
import type { Invocation } from './client';
import { applyPatch, dateBounds, inView, inversePatch, listCalls, listConditions, parseList, patchFor, rolesOf, type Action, type EmailState, type ListParams, type Mailbox } from './mail';

const mb = (id: string, role: string | null): Mailbox => ({ id, name: id, role, parentId: null, sortOrder: 0, totalEmails: 0, unreadEmails: 0, totalThreads: 0, unreadThreads: 0 });
const ROLES = rolesOf([mb('in', 'inbox'), mb('ar', 'archive'), mb('jk', 'junk'), mb('tr', 'trash'), mb('se', 'sent'), mb('lb', null)]);
```

Dans `web/src/jmap/mail.test.ts`, remplacer :

```ts
  });
});

describe('applyPatch / inView', () => {
  it('applique chemins et remplacements', () => {
    const e = applyPatch(em({ in: true }, { $seen: true }), { 'mailboxIds/in': null, 'mailboxIds/ar': true, 'keywords/$flagged': true });
```

par :

```ts
  });
});

describe('inversePatch (issue #10) : seuls les chemins modifiés, avec leur valeur d’avant', () => {
  it('chemins', () => {
    const e = em({ in: true }, { $seen: true });
    expect(inversePatch({ 'mailboxIds/in': null, 'mailboxIds/ar': true, 'keywords/$seen': null }, e)).toEqual({ 'mailboxIds/in': true, 'mailboxIds/ar': null, 'keywords/$seen': true });
  });
  it('remplacement complet → chemins des seules boîtes qui changent', () => {
    expect(inversePatch({ mailboxIds: { tr: true } }, em({ in: true, lb: true }))).toEqual({ 'mailboxIds/in': true, 'mailboxIds/lb': true, 'mailboxIds/tr': null });
    expect(inversePatch({ mailboxIds: { in: true } }, em({ in: true }))).toEqual({});
  });
});

describe('applyPatch / inView', () => {
  it('applique chemins et remplacements', () => {
    const e = applyPatch(em({ in: true }, { $seen: true }), { 'mailboxIds/in': null, 'mailboxIds/ar': true, 'keywords/$flagged': true });
```

Dans `web/src/jmap/store.test.ts`, remplacer :

```ts
    expect(srv.calls('Email/set')[0].args).toEqual({ update: { e2: { 'mailboxIds/in': null, 'mailboxIds/archive': true } } });
    expect(srv.db.get('e2')!.mailboxIds).toEqual({ lb: true, archive: true });
    await undo!();
    expect(srv.calls('Email/set')[1].args).toEqual({ update: { e2: { mailboxIds: { in: true, lb: true }, keywords: {} } } });
    expect(srv.db.get('e2')!.mailboxIds).toEqual({ in: true, lb: true });
    expect(threads(s)).toEqual(['t1', 't2']);
  });

  it('action B pendant le rechargement qui suit l’action A : la ligne de B ne réapparaît pas', async () => {
    const srv = fakeServer([item(1), item(2)]);
    const s = await ready(srv);
```

par :

```ts
    expect(srv.calls('Email/set')[0].args).toEqual({ update: { e2: { 'mailboxIds/in': null, 'mailboxIds/archive': true } } });
    expect(srv.db.get('e2')!.mailboxIds).toEqual({ lb: true, archive: true });
    await undo!();
    expect(srv.calls('Email/set')[1].args).toEqual({ update: { e2: { 'mailboxIds/in': true, 'mailboxIds/archive': null } } });
    expect(srv.db.get('e2')!.mailboxIds).toEqual({ in: true, lb: true });
    expect(threads(s)).toEqual(['t1', 't2']);
  });

  it('Annuler ne défait que l’action : une modification faite ailleurs entre-temps est conservée (issue #10)', async () => {
    const srv = fakeServer([item(1), item(2)]);
    const s = await ready(srv);
    const undo = await s.act({ type: 'archive' }, ['t2']);
    srv.db.get('e2')!.keywords.$flagged = true; // mis en favori depuis un autre appareil
    srv.db.get('e2')!.mailboxIds.lb = true; // étiqueté ailleurs
    await undo!();
    expect(srv.db.get('e2')).toMatchObject({ mailboxIds: { in: true, lb: true }, keywords: { $flagged: true } });
  });

  it('action B pendant le rechargement qui suit l’action A : la ligne de B ne réapparaît pas', async () => {
    const srv = fakeServer([item(1), item(2)]);
    const s = await ready(srv);
```


- [ ] **Step 2: Lancer les tests et vérifier qu'ils échouent**

Run: `cd web && npx vitest run src/jmap`
Expected: FAIL — `inversePatch` absent (`is not a function`) ; le test d'archivage attend désormais un correctif par chemins ; le test « modification faite ailleurs » voit son favori et son étiquette écrasés.


- [ ] **Step 3: Implémentation**

Dans `web/src/jmap/mail.ts`, remplacer :

```ts
  }
}

export function applyPatch<T extends EmailState>(e: T, p: Patch): T {
  const next = { ...e, mailboxIds: { ...e.mailboxIds }, keywords: { ...e.keywords } };
  for (const [k, v] of Object.entries(p)) {
```

par :

```ts
  }
}

// Correctif inverse (issue #10) : seuls les chemins que le correctif change, remis à leur valeur d'avant.
// « Annuler » ne touche ainsi pas une modification faite ailleurs entre-temps.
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
}

export function applyPatch<T extends EmailState>(e: T, p: Patch): T {
  const next = { ...e, mailboxIds: { ...e.mailboxIds }, keywords: { ...e.keywords } };
  for (const [k, v] of Object.entries(p)) {
```

Dans `web/src/jmap/store.ts`, remplacer :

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
```

par :

```ts
// Cache JMAP du courrier (spec §6) : boîtes, liste courante (cache par paramètres), fil ouvert.
// Synchronisation par /changes ; actions optimistes ; « Annuler » renvoie le correctif inverse, calculé sur l'état relu avant l'action.
import { useSyncExternalStore } from 'react';
import { JmapError, result, type Client, type Invocation } from './client';
import {
  applyPatch,
  inView,
  inversePatch,
  listCalls,
  listConditions,
  listKey,
```

Dans `web/src/jmap/store.ts`, remplacer :

```ts
        const p = patchFor(a, e, rl, leads.has(e.id));
        if (!p) continue;
        update[e.id] = p;
        snapshot[e.id] = { mailboxIds: e.mailboxIds, keywords: e.keywords };
      }
      if (!Object.keys(update).length) return null;
      setResult(await client.request([['Email/set', { update }, 's']]), 's');
```

par :

```ts
        const p = patchFor(a, e, rl, leads.has(e.id));
        if (!p) continue;
        update[e.id] = p;
        const inv = inversePatch(p, e);
        if (Object.keys(inv).length) snapshot[e.id] = inv;
      }
      if (!Object.keys(update).length) return null;
      setResult(await client.request([['Email/set', { update }, 's']]), 's');
```


- [ ] **Step 4: Lancer les tests et vérifier qu'ils passent**

Run: `cd web && npx vitest run src/jmap`
Expected: PASS.


- [ ] **Step 5: Vérifications**

Run: `cd web && npm run build && npm test`
Expected: build OK, Vitest tout vert.

Avant le commit, `git status` ne montre aucun fichier généré (pas de `.js` à côté des sources).


- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "fix(web): « Annuler » ne défait que l'action (correctif inverse, issue #10)"
```


### Task 2: Réglages (charpente, Apparence, Envoi, Confidentialité) et Aide

**Files:**
- Create: `web/src/app/prefs.ts`, `web/src/ui/Settings.tsx`, `web/src/ui/Help.tsx`, `web/src/env.d.ts`, `web/e2e/settings.spec.ts`
- Modify: `web/src/app/MailApp.tsx`, `web/src/ui/Sidebar.tsx`, `web/src/ui/Reader.tsx`, `web/src/main.tsx`, `web/src/app/useSend.ts`, `web/src/app/useShortcuts.ts`, `web/src/strings.ts`, `web/vite.config.ts`, `web/package.json`, `Caddyfile`, `docker-compose.yml`, `tests/stack.sh`
- Test: `web/src/app/prefs.test.ts`, `web/src/ui/Help.test.ts`

**Interfaces:**
- Consumes : `Route` `settings`/`help` (`app/route.ts`, déjà parsées) ; `Theme`, `applyTheme` (`app/theme.ts`) ; `sendDelay()` (`app/useSend.ts`) ; classes CSS `.settings`, `.set-*`, `.help*`, `.kbd-*` déjà présentes dans `mail.css`.
- Produces (tâches 3 à 6) :
  - `app/prefs.ts` : `ACCENTS`, `DENSITIES`, `Density`, `LIST_WIDTH`, `Prefs {accent, density, listWidth, blockImages, notify, sound}`, `DEFAULT_PREFS`, `sanitizePrefs(raw)`, `getPrefs()`, `setPrefs(patch)`, `usePrefs()`, `applyAppearance(p)`.
  - `ui/Settings.tsx` : `SECTIONS` (tableau `{id, icon, group}`, complété par les tâches suivantes), `Section`, `sectionOf(s)`, contrôles `Switch`, `Seg`, `Card`, `Row`, `Settings(props: SettingsProps)` avec `SettingsProps {section, email, theme, onTheme, onSection, onClose, onOpenNav}`.
  - `ui/Help.tsx` : `Help({onClose, onOpenNav})`, `filterHelp(q)`.
  - `setSendDelay(v)` (`app/useSend.ts`) ; `Shortcuts.help()` (touche `?`) ; dans `MailApp` : `mode` (`'settings' | 'help' | null`), `leave()` (retour à la réception), classes `settings-mode` / `help-mode` ; menu du compte : « Réglages », « Aide et raccourcis » ; `__APP_VERSION__`.
  - Frontal : `GET /config.json` → `{"accountUrl": "https://MAIL_HOSTNAME:ADMIN_PORT/account/"}`.


- [ ] **Step 1: Tests (rouges)**

Dans `tests/stack.sh`, remplacer :

```bash
  bash -c 'grep -qi "^location: /jmap/session" <<<"$1"' _ "$(hdr https://localhost:8444/.well-known/jmap)"
t "/api/auth relayé à Stalwart (pas le fallback SPA)" \
  bash -c 'c=$(curl -sk -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" -d "{}" https://localhost:8444/api/auth); [[ $c != 200 ]]'
t "HTTP → HTTPS avec le port 8444" \
  test "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' http://localhost/boite?x=1)" = "308 https://localhost:8444/boite?x=1"
t "challenge ACME relayé à Stalwart (pas de redirection)" \
```

par :

```bash
  bash -c 'grep -qi "^location: /jmap/session" <<<"$1"' _ "$(hdr https://localhost:8444/.well-known/jmap)"
t "/api/auth relayé à Stalwart (pas le fallback SPA)" \
  bash -c 'c=$(curl -sk -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" -d "{}" https://localhost:8444/api/auth); [[ $c != 200 ]]'
t "/config.json : adresse de l'espace compte (port d'administration)" \
  test "$(curl -sk https://localhost:8444/config.json | jq -r .accountUrl)" = "https://localhost:8445/account/"
t "HTTP → HTTPS avec le port 8444" \
  test "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' http://localhost/boite?x=1)" = "308 https://localhost:8444/boite?x=1"
t "challenge ACME relayé à Stalwart (pas de redirection)" \
```

Créer `web/e2e/settings.spec.ts` :

```ts
import { expect, test } from '@playwright/test';
import { env, expectInbox, row, sendMail, signIn } from './helpers';

test.beforeEach(async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
});

test('réglages de l’appareil : accent, densité et délai d’envoi gardés après rechargement ; images distantes affichées d’emblée si le blocage est retiré', async ({ page }) => {
  const subject = `images-auto ${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), subject, { html: '<p>Bonjour</p><img alt="distante" src="https://example.com/x.png">' });
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: 'Réglages' }).click();
  await expect(page.getByRole('heading', { name: 'Réglages' })).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Réglages' });

  await nav.getByRole('button', { name: /Apparence/ }).click();
  await expect(page).toHaveURL(/\/settings\/appearance$/);
  await page.getByRole('button', { name: 'Accent #1f8a5b' }).click();
  await page.getByRole('radio', { name: 'Confort' }).click();
  await nav.getByRole('button', { name: /Rédaction/ }).click();
  await page.getByRole('radio', { name: '30 s' }).click();
  await nav.getByRole('button', { name: /Confidentialité/ }).click();
  await expect(page.getByRole('link', { name: /Mot de passe et validation en deux étapes/ })).toHaveAttribute('href', 'https://localhost:8443/account/');
  await page.getByRole('switch', { name: 'Bloquer les images distantes' }).click();
  await expect(page.getByRole('switch', { name: 'Bloquer les images distantes' })).toHaveAttribute('aria-checked', 'false');

  await page.reload();
  await expect(page.getByRole('switch', { name: 'Bloquer les images distantes' })).toHaveAttribute('aria-checked', 'false');
  const kept = await page.evaluate(() => [getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(), getComputedStyle(document.documentElement).getPropertyValue('--row-pad-y').trim(), localStorage.getItem('stalmail.sendDelay')]);
  expect(kept).toEqual(['#1f8a5b', '13px', '30']);

  await page.getByRole('button', { name: 'Fermer les réglages' }).click();
  await expectInbox(page);
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  await row(page, subject).click();
  const frame = page.frameLocator('iframe[title="Contenu du message"]');
  await expect(frame.locator('img[alt="distante"]')).toHaveAttribute('src', 'https://example.com/x.png');
  await expect(page.getByRole('button', { name: 'Afficher les images' })).toHaveCount(0);
});

test('aide : ? ouvre, recherche sans accents, version affichée, Échap revient à la réception', async ({ page }) => {
  await page.keyboard.press('?');
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.getByRole('heading', { name: 'Aide et raccourcis', level: 2 })).toBeVisible();
  await expect(page.getByText(/^stalmail · version \d+\.\d+\.\d+$/)).toBeVisible();
  await page.getByLabel('Rechercher un raccourci ou une action…').fill('corbeille');
  await expect(page.locator('.kbd-row')).toHaveCount(1);
  await expect(page.locator('.kbd-row')).toContainText('Corbeille');
  await page.getByLabel('Rechercher un raccourci ou une action…').fill('zzz');
  await expect(page.getByText('Aucun résultat pour « zzz »')).toBeVisible();
  await page.getByLabel('Rechercher un raccourci ou une action…').blur();
  await page.keyboard.press('Escape');
  await expectInbox(page);
});
```

Créer `web/src/app/prefs.test.ts` :

```ts
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

beforeEach(() => {
  localStorage.clear();
  vi.resetModules(); // valeur courante relue du stockage à chaque test
});

describe('préférences de l’appareil', () => {
  it('défauts, puis valeurs enregistrées relues', async () => {
    const p = await import('./prefs');
    expect(p.getPrefs()).toEqual(p.DEFAULT_PREFS);
    p.setPrefs({ accent: '#1f8a5b', density: 'comfy', blockImages: false });
    expect(JSON.parse(localStorage.getItem('stalmail.prefs')!)).toMatchObject({ accent: '#1f8a5b', density: 'comfy', blockImages: false });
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

Créer `web/src/ui/Help.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { filterHelp } from './Help';

describe('filtre de l’aide', () => {
  it('sans requête : tout ; avec requête : descriptions, touches et gestes, sans accents ni casse', () => {
    expect(filterHelp('').groups).toHaveLength(4);
    expect(filterHelp('').gestures).toHaveLength(3);
    const r = filterHelp('CORBEILLE');
    expect(r.groups.flatMap((g) => g.items.map((i) => i.desc))).toEqual(['Corbeille']);
    expect(r.gestures.map((g) => g.title)).toEqual(['Glisser vers la gauche']);
    expect(filterHelp('ecrire').groups).toHaveLength(0); // « Rédiger » : pas de synonymes
    expect(filterHelp('redig').groups[0].items[0].keys).toEqual(['C']);
    expect(filterHelp('#').groups[0].items[0].desc).toBe('Supprimer');
  });
});
```


- [ ] **Step 2: Lancer les tests et vérifier qu'ils échouent**

Run: `cd web && npx vitest run src/app/prefs.test.ts src/ui/Help.test.ts`
Expected: FAIL — modules `./prefs` et `./Help` introuvables.


- [ ] **Step 3: Implémentation**

Dans `Caddyfile`, remplacer :

```caddyfile
		reverse_proxy stalwart:8080
	}

	handle /assets/* {
		root * /srv
		import security-headers
```

par :

```caddyfile
		reverse_proxy stalwart:8080
	}

	# Configuration lue par le webmail : adresse de l'espace compte Stalwart (mot de passe, 2FA ; spec §7.4).
	handle /config.json {
		import security-headers
		header Content-Type application/json
		header Cache-Control "no-cache"
		respond `{"accountUrl":"https://{$MAIL_HOSTNAME}:{$ADMIN_PORT}/account/"}` 200
	}

	handle /assets/* {
		root * /srv
		import security-headers
```

Dans `docker-compose.yml`, remplacer :

```yaml
    environment:
      MAIL_HOSTNAME: ${MAIL_HOSTNAME:?MAIL_HOSTNAME manquant dans .env}
      WEBMAIL_PORT: ${WEBMAIL_PORT:-443}
      TLS_MODE: ${TLS_MODE:-auto}
      ACME_EMAIL: ${ADMIN_EMAIL:?ADMIN_EMAIL manquant dans .env}
      ACME_DIRECTORY: ${ACME_DIRECTORY:-https://acme-v02.api.letsencrypt.org/directory}
```

par :

```yaml
    environment:
      MAIL_HOSTNAME: ${MAIL_HOSTNAME:?MAIL_HOSTNAME manquant dans .env}
      WEBMAIL_PORT: ${WEBMAIL_PORT:-443}
      ADMIN_PORT: ${ADMIN_PORT:-8443}
      TLS_MODE: ${TLS_MODE:-auto}
      ACME_EMAIL: ${ADMIN_EMAIL:?ADMIN_EMAIL manquant dans .env}
      ACME_DIRECTORY: ${ACME_DIRECTORY:-https://acme-v02.api.letsencrypt.org/directory}
```

Dans `web/package.json`, remplacer :

```json
{
  "name": "web",
  "version": "1.0.0",
  "description": "",
  "scripts": {
    "dev": "vite",
```

par :

```json
{
  "name": "web",
  "version": "0.1.0",
  "description": "",
  "scripts": {
    "dev": "vite",
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
import { t } from '../strings';
import { nameOf } from '../ui/bits';
import { Composer } from '../ui/Composer';
import { Icon } from '../ui/icons';
import { MailList } from '../ui/MailList';
import { ConfirmModal } from '../ui/Modal';
import type { Point } from '../ui/Popover';
import { Reader } from '../ui/Reader';
import { RowMenu } from '../ui/RowMenu';
import { Sidebar } from '../ui/Sidebar';
import { isMove, toastFor, viewActions } from './actions';
import { labelsOf, loadLabelColors, saveLabelColor } from './labels';
import { navigate, useRoute, withThread, type Route } from './route';
import { applyTheme, getTheme, type Theme } from './theme';
import { useMailView } from './useMailView';
```

par :

```tsx
import { t } from '../strings';
import { nameOf } from '../ui/bits';
import { Composer } from '../ui/Composer';
import { Help } from '../ui/Help';
import { Icon } from '../ui/icons';
import { MailList } from '../ui/MailList';
import { ConfirmModal } from '../ui/Modal';
import type { Point } from '../ui/Popover';
import { Reader } from '../ui/Reader';
import { RowMenu } from '../ui/RowMenu';
import { Settings } from '../ui/Settings';
import { Sidebar } from '../ui/Sidebar';
import { isMove, toastFor, viewActions } from './actions';
import { labelsOf, loadLabelColors, saveLabelColor } from './labels';
import { applyAppearance, usePrefs } from './prefs';
import { navigate, useRoute, withThread, type Route } from './route';
import { applyTheme, getTheme, type Theme } from './theme';
import { useMailView } from './useMailView';
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
  const username = client.session()?.username ?? '';
  const user = { email: username, name: username.split('@')[0] }; // écart n° 7

  // Réglages et Aide arrivent au plan 4c : d'ici là, retour à la réception.
  useEffect(() => {
    if (!viewKey) navigate({ name: 'folder', folder: 'inbox' }, { replace: true });
  }, [viewKey]);

  // Boîtes, puis push une fois la session connue (sans elle, l'URL d'évènements est vide).
  useEffect(() => {
```

par :

```tsx
  const username = client.session()?.username ?? '';
  const user = { email: username, name: username.split('@')[0] }; // écart n° 7

  // Réglages et Aide occupent la place de la liste et du lecteur (spec §7.1 : /settings/:section, /help).
  const mode = route.name === 'settings' || route.name === 'help' ? route.name : null;
  const leave = useCallback(() => navigate({ name: 'folder', folder: 'inbox' }), []);
  const prefs = usePrefs();
  useEffect(() => applyAppearance(prefs), [prefs]);

  // Boîtes, puis push une fois la session connue (sans elle, l'URL d'évènements est vide).
  useEffect(() => {
```

Dans `web/src/app/MailApp.tsx`, remplacer :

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
    compose: () => {
      if (!compose) newMessage();
    },
  });

  return (
    <div className="app-frame" data-screen="auto">
      <div className={'app' + (threadId ? ' reading' : '') + (touch ? ' touch' : '') + (navOpen ? ' nav-open' : '')}>
        <Sidebar
          user={user}
          mailboxes={s.mailboxes}
```

par :

```tsx
  const items = s.list?.items ?? [];
  // Conversation visée : celle qui est ouverte, sinon la ligne qui a le focus.
  const current = () => threadId ?? (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-thread]')?.dataset.thread;
  // Hors de la messagerie (réglages, aide), les raccourcis de liste et de conversation n'agissent pas.
  const inMail = (f: () => void) => () => {
    if (!mode) f();
  };
  useShortcuts({
    search: inMail(() => document.querySelector<HTMLInputElement>('.search input')?.focus()),
    escape: () => {
      mv.clearChecks();
      setNavOpen(false);
      setRowMenu(null);
      if (route.name === 'help') leave();
    },
    go: (folder) => navigate({ name: 'folder', folder }),
    step: (dir) => {
      if (mode || !order.length) return;
      const i = order.indexOf(current() ?? '');
      const next = order[i === -1 ? 0 : Math.max(0, Math.min(order.length - 1, i + dir))];
      if (next !== threadId) openThread(next);
    },
    close: inMail(() => {
      if (threadId) closeThread();
    }),
    archive: () => {
      const id = !mode && current();
      if (id) onAct(acts.primary.a, [id]);
    },
    trash: () => {
      const id = !mode && current();
      if (id) onAct(acts.del.a, [id]);
    },
    star: () => {
      const id = !mode && current();
      if (!id) return;
      const row = items.find((i) => i.threadId === id);
      const flagged = row ? !!row.keywords.$flagged : !!s.thread?.emails.some((e) => e.keywords.$flagged);
      onAct({ type: 'flag', on: !flagged }, [id]);
    },
    select: () => {
      const id = !mode && current();
      if (id) mv.toggleCheck(id, order, false);
    },
    compose: () => {
      if (!compose) newMessage();
    },
    help: () => navigate({ name: 'help' }),
  });

  return (
    <div className="app-frame" data-screen="auto">
      <div className={'app' + (threadId ? ' reading' : '') + (touch ? ' touch' : '') + (navOpen ? ' nav-open' : '') + (mode ? ` ${mode}-mode` : '')}>
        <Sidebar
          user={user}
          mailboxes={s.mailboxes}
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
            newMessage();
          }}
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
          onOpen={(id) => (inDrafts ? void openDraft(id) : openThread(id))}
          onMore={() => void store.loadMore()}
          onCheck={(id, range) => mv.toggleCheck(id, order, range)}
          onCheckAll={() => mv.toggleAll(order)}
          onClearChecks={mv.clearChecks}
          onAct={onAct}
          onMenu={(threadId, at) => setRowMenu({ threadId, at })}
          onCreateLabel={(n, c, ids) => void createLabel(n, c, ids)}
          onOpenNav={() => setNavOpen(true)}
        />
        <Reader thread={s.thread} labels={labels} touch={touch} acts={acts} download={client.download} onAct={onAct} onCreateLabel={(n, c, ids) => void createLabel(n, c, ids)} onBack={closeThread} me={username} identity={identity} onQuickSend={(d) => (identity ? send(identity.id, d) : Promise.resolve(false))} onCompose={openCompose} />
        {compose ? (
          <Composer
            key={compose.key}
```

par :

```tsx
            newMessage();
          }}
        />
        {route.name === 'settings' ? (
          <Settings
            section={route.section}
            email={username}
            theme={theme}
            onTheme={(v) => {
              applyTheme(v, true);
              setTheme(v);
            }}
            onSection={(section) => navigate({ name: 'settings', section }, { replace: true })}
            onClose={leave}
            onOpenNav={() => setNavOpen(true)}
          />
        ) : route.name === 'help' ? (
          <Help onClose={leave} onOpenNav={() => setNavOpen(true)} />
        ) : (
          <>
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
              onOpen={(id) => (inDrafts ? void openDraft(id) : openThread(id))}
              onMore={() => void store.loadMore()}
              onCheck={(id, range) => mv.toggleCheck(id, order, range)}
              onCheckAll={() => mv.toggleAll(order)}
              onClearChecks={mv.clearChecks}
              onAct={onAct}
              onMenu={(threadId, at) => setRowMenu({ threadId, at })}
              onCreateLabel={(n, c, ids) => void createLabel(n, c, ids)}
              onOpenNav={() => setNavOpen(true)}
            />
            <Reader thread={s.thread} labels={labels} touch={touch} acts={acts} download={client.download} onAct={onAct} onCreateLabel={(n, c, ids) => void createLabel(n, c, ids)} onBack={closeThread} me={username} identity={identity} onQuickSend={(d) => (identity ? send(identity.id, d) : Promise.resolve(false))} onCompose={openCompose} />
          </>
        )}
        {compose ? (
          <Composer
            key={compose.key}
```

Créer `web/src/app/prefs.ts` :

```ts
// Préférences de cet appareil (spec §7.4 : apparence, notifications, confidentialité ; localStorage).
// Une seule source partagée : Réglages, lecteur et notifications lisent les mêmes valeurs.
import { useSyncExternalStore } from 'react';

export const ACCENTS = ['#2a6fdb', '#1f8a5b', '#d97757', '#7a5ae0', '#c2417a'];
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
  };
}

function read(): Prefs {
  try {
    return sanitizePrefs(JSON.parse(localStorage.getItem(KEY) ?? '{}'));
  } catch {
    return DEFAULT_PREFS; // stockage indisponible ou valeur illisible
  }
}

let current: Prefs | null = null;
const listeners = new Set<() => void>();

export const getPrefs = (): Prefs => (current ??= read());

export function setPrefs(patch: Partial<Prefs>) {
  current = sanitizePrefs({ ...getPrefs(), ...patch });
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // stockage indisponible : réglage gardé pour cette session
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export const usePrefs = () => useSyncExternalStore(subscribe, getPrefs);

const ROW_PAD: Record<Density, string> = { compact: '7px', regular: '9px', comfy: '13px' };

export function applyAppearance(p: Prefs) {
  const s = document.documentElement.style;
  s.setProperty('--accent', p.accent);
  s.setProperty('--row-pad-y', ROW_PAD[p.density]);
  s.setProperty('--list-w', `${p.listWidth}px`);
}
```

Dans `web/src/app/useSend.ts`, remplacer :

```ts
  return 10;
}

export function useSend(client: Client, store: Store, show: (msg: string, action?: ToastAction, ms?: number) => void, reopen: (init: ComposeInit) => void) {
  return useCallback(
    async (identityId: string, d: Draft, draftId?: string, keep?: (draftId: string) => void): Promise<boolean> => {
```

par :

```ts
  return 10;
}

export function setSendDelay(v: number) {
  try {
    localStorage.setItem('stalmail.sendDelay', String(v));
  } catch {
    // stockage indisponible : délai par défaut à la prochaine session
  }
}

export function useSend(client: Client, store: Store, show: (msg: string, action?: ToastAction, ms?: number) => void, reopen: (init: ComposeInit) => void) {
  return useCallback(
    async (identityId: string, d: Draft, draftId?: string, keep?: (draftId: string) => void): Promise<boolean> => {
```

Dans `web/src/app/useShortcuts.ts`, remplacer :

```ts
  star(): void;
  select(): void;
  compose(): void;
}

const GO: Record<string, Folder> = { i: 'inbox', f: 'starred', e: 'sent', b: 'drafts', a: 'archive', j: 'junk', c: 'trash' };
```

par :

```ts
  star(): void;
  select(): void;
  compose(): void;
  help(): void;
}

const GO: Record<string, Folder> = { i: 'inbox', f: 'starred', e: 'sent', b: 'drafts', a: 'archive', j: 'junk', c: 'trash' };
```

Dans `web/src/app/useShortcuts.ts`, remplacer :

```ts
        case 'x':
        case 'X':
          return run(k.select);
      }
    };
    window.addEventListener('keydown', onKey);
```

par :

```ts
        case 'x':
        case 'X':
          return run(k.select);
        case '?':
          return run(k.help);
      }
    };
    window.addEventListener('keydown', onKey);
```

Créer `web/src/env.d.ts` :

```ts
// Injectée par Vite (vite.config.ts) depuis package.json.
declare const __APP_VERSION__: string;
```

Dans `web/src/main.tsx`, remplacer :

```tsx
import { createAuth } from './jmap/auth';
import { createClient } from './jmap/client';
import { createStore } from './jmap/store';
import { applyTheme, getTheme } from './app/theme';
import './mail.css';

```

par :

```tsx
import { createAuth } from './jmap/auth';
import { createClient } from './jmap/client';
import { createStore } from './jmap/store';
import { applyAppearance, getPrefs } from './app/prefs';
import { applyTheme, getTheme } from './app/theme';
import './mail.css';

```

Dans `web/src/main.tsx`, remplacer :

```tsx
window.addEventListener('storage', (e) => auth.onStorage(e.key, e.newValue));

applyTheme(getTheme()); // avant l'attente : pas de thème erroné pendant le renouvellement

// Session existante : on renouvelle avant le premier rendu (pas d'écran de connexion fugace).
// Borné à 3 s : si le serveur ne répond pas, on rend quand même (auth.subscribe re-rendra à la fin du renouvellement).
```

par :

```tsx
window.addEventListener('storage', (e) => auth.onStorage(e.key, e.newValue));

applyTheme(getTheme()); // avant l'attente : pas de thème erroné pendant le renouvellement
applyAppearance(getPrefs());

// Session existante : on renouvelle avant le premier rendu (pas d'écran de connexion fugace).
// Borné à 3 s : si le serveur ne répond pas, on rend quand même (auth.subscribe re-rendra à la fin du renouvellement).
```

Dans `web/src/strings.ts`, remplacer :

```ts
    light: 'Clair',
    dark: 'Sombre',
    logout: 'Se déconnecter de cet appareil',
  },
  logout: {
    title: 'Se déconnecter de cet appareil ?',
```

par :

```ts
    light: 'Clair',
    dark: 'Sombre',
    logout: 'Se déconnecter de cet appareil',
    settings: 'Réglages',
    help: 'Aide et raccourcis',
  },
  help: {
    title: 'Aide et raccourcis',
    close: 'Fermer l’aide',
    intro: 'Travaillez plus vite au clavier : voici les raccourcis de votre messagerie.',
    search: 'Rechercher un raccourci ou une action…',
    clear: 'Effacer la recherche',
    none: (q: string) => `Aucun résultat pour « ${q} »`,
    noneHint: 'Essayez un autre mot, comme « archiver » ou « rechercher ».',
    then: 'puis',
    gestures: 'Gestes tactiles',
    version: (v: string) => `stalmail · version ${v}`,
    // Raccourcis réellement câblés (useShortcuts, MailList, Composer).
    groups: [
      {
        title: 'Général',
        items: [
          { keys: ['?'], desc: 'Ouvrir l’aide et les raccourcis' },
          { keys: ['/'], desc: 'Rechercher dans les messages' },
          { keys: ['C'], desc: 'Rédiger un nouveau message' },
          { keys: ['Ctrl', 'Entrée'], desc: 'Envoyer le message en cours de rédaction' },
          { keys: ['Échap'], desc: 'Fermer la fenêtre ou annuler' },
        ],
      },
      {
        title: 'Navigation',
        items: [
          { keys: ['J'], desc: 'Conversation suivante' },
          { keys: ['K'], desc: 'Conversation précédente' },
          { keys: ['Entrée'], desc: 'Ouvrir la conversation' },
          { keys: ['U'], desc: 'Revenir à la liste' },
        ],
      },
      {
        title: 'Aller à',
        combo: true,
        items: [
          { keys: ['G', 'I'], desc: 'Boîte de réception' },
          { keys: ['G', 'F'], desc: 'Favoris' },
          { keys: ['G', 'E'], desc: 'Messages envoyés' },
          { keys: ['G', 'B'], desc: 'Brouillons' },
          { keys: ['G', 'A'], desc: 'Archivés' },
          { keys: ['G', 'J'], desc: 'Indésirables' },
          { keys: ['G', 'C'], desc: 'Corbeille' },
        ],
      },
      {
        title: 'Sur la conversation',
        items: [
          { keys: ['E'], desc: 'Archiver' },
          { keys: ['#'], desc: 'Supprimer' },
          { keys: ['S'], desc: 'Ajouter ou retirer des favoris' },
          { keys: ['X'], desc: 'Sélectionner la conversation' },
        ],
      },
    ] as { title: string; combo?: boolean; items: { keys: string[]; desc: string }[] }[],
    gestureList: [
      { icon: 'archive', bg: '#2f9e64', title: 'Glisser vers la droite', desc: 'Archive la conversation.' },
      { icon: 'trash2', bg: '#d6493b', title: 'Glisser vers la gauche', desc: 'Déplace la conversation vers la corbeille.' },
      { icon: 'more', bg: '#6b7280', title: 'Appui long', desc: 'Ouvre le menu d’actions de la conversation.' },
    ],
  },
  settings: {
    title: 'Réglages',
    close: 'Fermer les réglages',
    back: 'Retour aux catégories',
    groupAccount: 'Compte',
    groupDevice: 'Cet appareil',
    scopeAccount: (email: string) => `Pour ${email}`,
    scopeDevice: 'S’applique à cet appareil',
    sections: {
      profile: { name: 'Profil', desc: 'Nom affiché et adresse de réponse' },
      compose: { name: 'Rédaction', desc: 'Signature et envoi' },
      labels: { name: 'Étiquettes', desc: 'Organiser vos messages' },
      privacy: { name: 'Confidentialité', desc: 'Images distantes et sécurité' },
      appearance: { name: 'Apparence', desc: 'Thème, couleur, densité' },
      notifications: { name: 'Notifications', desc: 'Alertes sur cet appareil' },
    },
    theme: 'Thème',
    light: 'Clair',
    dark: 'Sombre',
    accent: 'Couleur d’accent',
    accentName: (c: string) => `Accent ${c}`,
    list: 'Affichage de la liste',
    density: 'Densité',
    densityDesc: 'Espacement des conversations dans la liste',
    densities: { compact: 'Compacte', regular: 'Normale', comfy: 'Confort' },
    listWidth: 'Largeur de la liste',
    px: (n: number) => `${n} px`,
    send: 'Envoi',
    sendDelay: 'Annulation d’envoi',
    sendDelayDesc: 'Délai pour rappeler un message après l’envoi',
    delays: { 0: 'Désactivée', 10: '10 s', 30: '30 s' } as Record<number, string>,
    privacy: 'Confidentialité',
    blockImages: 'Bloquer les images distantes',
    blockImagesDesc: 'Empêche le pistage à l’ouverture des messages ; « Afficher les images » reste possible message par message',
    security: 'Sécurité',
    account: 'Mot de passe et validation en deux étapes',
    accountDesc: 'Gérés dans l’espace compte du serveur',
  },
  logout: {
    title: 'Se déconnecter de cet appareil ?',
```

Créer `web/src/ui/Help.tsx` :

```tsx
// Aide et raccourcis (portage de design/mail-help.jsx) : raccourcis réellement câblés, gestes tactiles, version.
// Retirés : liens « Centre d'aide », « Support », « Nouveautés » (pas de service derrière ; aucune ressource externe).
import { Fragment, useState } from 'react';
import { t } from '../strings';
import { Icon } from './icons';

function Keys({ keys, combo }: { keys: string[]; combo?: boolean }) {
  return (
    <span className="kr-keys">
      {keys.map((k, i) => (
        <Fragment key={i}>
          {i > 0 && (combo ? <span className="kr-then">{t.help.then}</span> : <span className="kr-plus">+</span>)}
          <kbd className="kc">{k}</kbd>
        </Fragment>
      ))}
    </span>
  );
}

// Filtre sur la description, les touches et, pour les gestes, le titre (sans tenir compte des accents ni de la casse).
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export function filterHelp(q: string) {
  const query = fold(q.trim());
  const match = (...parts: string[]) => !query || parts.some((p) => fold(p).includes(query));
  return {
    groups: t.help.groups.map((g) => ({ ...g, items: g.items.filter((it) => match(it.desc, it.keys.join(' '))) })).filter((g) => g.items.length > 0),
    gestures: t.help.gestureList.filter((g) => match(g.title, g.desc, t.help.gestures)),
  };
}

export function Help({ onClose, onOpenNav }: { onClose: () => void; onOpenNav: () => void }) {
  const [q, setQ] = useState('');
  const { groups, gestures } = filterHelp(q);
  return (
    <section className="help" aria-label={t.help.title}>
      <div className="set-top">
        <button type="button" className="icon-btn nav-toggle" aria-label={t.nav.menu} onClick={onOpenNav}>
          <Icon name="menu" size={20} />
        </button>
        <h2>{t.help.title}</h2>
        <span className="set-top-sp" />
        <button type="button" className="icon-btn sm" aria-label={t.help.close} onClick={onClose}>
          <Icon name="x" size={18} />
        </button>
      </div>
      <div className="help-body scroll">
        <div className="help-inner fade-in">
          <div className="help-hero">
            <span className="hh-badge">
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
              </button>
            )}
          </div>
          {!groups.length && !gestures.length && (
            <div className="set-card" role="status">
              <div className="set-card-body">
                <div className="set-row">
                  <div className="set-row-k">
                    <div className="set-row-title">{t.help.none(q.trim())}</div>
                    <div className="set-row-desc">{t.help.noneHint}</div>
                  </div>
                </div>
              </div>
            </div>
          )}
          {groups.map((g) => (
            <div className="set-card" key={g.title}>
              <div className="set-card-h">{g.title}</div>
              <div className="kbd-list">
                {g.items.map((it) => (
                  <div className="kbd-row" key={it.desc}>
                    <span className="kr-desc">{it.desc}</span>
                    <Keys keys={it.keys} combo={g.combo} />
                  </div>
                ))}
              </div>
            </div>
          ))}
          {gestures.length > 0 && (
            <div className="set-card">
              <div className="set-card-h">{t.help.gestures}</div>
              <div className="set-card-body">
                {gestures.map((g) => (
                  <div className="help-gesture" key={g.title}>
                    <span className="hg-ic" style={{ background: g.bg }}>
                      <Icon name={g.icon} size={19} />
                    </span>
                    <div className="hg-tx">
                      <b>{g.title}</b>
                      <span>{g.desc}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {!q.trim() && <div className="help-foot">{t.help.version(__APP_VERSION__)}</div>}
        </div>
      </div>
    </section>
  );
}
```

Dans `web/src/ui/Reader.tsx`, remplacer :

```tsx
import type { Action, Address, FullEmail } from '../jmap/mail';
import { fromOf, type Identity } from '../jmap/send';
import type { ThreadState } from '../jmap/store';
import { t } from '../strings';
import { Avatar, Tag, colorFor, nameOf, type Label } from './bits';
import { Icon } from './icons';
```

par :

```tsx
import type { Action, Address, FullEmail } from '../jmap/mail';
import { fromOf, type Identity } from '../jmap/send';
import type { ThreadState } from '../jmap/store';
import { getPrefs } from '../app/prefs';
import { t } from '../strings';
import { Avatar, Tag, colorFor, nameOf, type Label } from './bits';
import { Icon } from './icons';
```

Dans `web/src/ui/Reader.tsx`, remplacer :

```tsx
  const [labelAt, setLabelAt] = useState<Point | null>(null);
  const [orig, setOrig] = useState(false);
  const [failed, setFailed] = useState(false);
  const [remote, setRemote] = useState(false); // « Afficher les images » vaut pour le fil ouvert
  const [replyMode, setReplyMode] = useState<'reply' | 'replyAll' | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replying, setReplying] = useState(false);
```

par :

```tsx
  const [labelAt, setLabelAt] = useState<Point | null>(null);
  const [orig, setOrig] = useState(false);
  const [failed, setFailed] = useState(false);
  // « Afficher les images » vaut pour le fil ouvert ; d'emblée si le blocage est désactivé dans les réglages.
  const [remote, setRemote] = useState(() => !getPrefs().blockImages);
  const [replyMode, setReplyMode] = useState<'reply' | 'replyAll' | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replying, setReplying] = useState(false);
```

Dans `web/src/ui/Reader.tsx`, remplacer :

```tsx
    setMenu(null);
    setLabelAt(null);
    setOrig(false);
    setRemote(false);
    setFailed(false);
    const prev = threadId.current;
    if (prev && prev !== thread?.id && cur.current.mode) drafts.current.set(prev, { mode: cur.current.mode, text: cur.current.text });
```

par :

```tsx
    setMenu(null);
    setLabelAt(null);
    setOrig(false);
    setRemote(!getPrefs().blockImages);
    setFailed(false);
    const prev = threadId.current;
    if (prev && prev !== thread?.id && cur.current.mode) drafts.current.set(prev, { mode: cur.current.mode, text: cur.current.text });
```

Créer `web/src/ui/Settings.tsx` :

```tsx
// Réglages (spec §7.4 ; portage de design/mail-settings.jsx) : catégories à gauche, panneau à droite,
// sur mobile liste puis panneau (« drill »). Compte : stocké sur le serveur ; appareil : localStorage.
import { useEffect, useState, type ReactNode } from 'react';
import { ACCENTS, DENSITIES, LIST_WIDTH, setPrefs, usePrefs } from '../app/prefs';
import type { Theme } from '../app/theme';
import { sendDelay, setSendDelay } from '../app/useSend';
import { t } from '../strings';
import { Icon } from './icons';

export const SECTIONS = [
  { id: 'compose', icon: 'signature', group: 'account' },
  { id: 'privacy', icon: 'lock', group: 'account' },
  { id: 'appearance', icon: 'sun', group: 'device' },
] as const;
export type Section = (typeof SECTIONS)[number]['id'];
export const sectionOf = (s: string): Section => SECTIONS.find((x) => x.id === s)?.id ?? SECTIONS[0].id;

export function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <button type="button" className={'switch' + (on ? ' on' : '')} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}>
      <span className="switch-knob" />
    </button>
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
    </div>
  );
}

export function Card({ title, last, children }: { title?: string; last?: boolean; children: ReactNode }) {
  return (
    <div className={'set-card' + (last ? ' last' : '')}>
      {title && <div className="set-card-h">{title}</div>}
      <div className="set-card-body">{children}</div>
    </div>
  );
}

export function Row({ title, desc, stacked, children }: { title: string; desc?: string; stacked?: boolean; children?: ReactNode }) {
  return (
    <div className={'set-row' + (stacked ? ' stacked' : '')}>
      <div className="set-row-k">
        <div className="set-row-title">{title}</div>
        {desc && <div className="set-row-desc">{desc}</div>}
      </div>
      {children != null && <div className="set-row-ctrl">{children}</div>}
    </div>
  );
}

function Appearance({ theme, onTheme }: { theme: Theme; onTheme: (v: Theme) => void }) {
  const p = usePrefs();
  return (
    <>
      <Card title={t.settings.theme}>
        <div className="set-theme-grid">
          {(['light', 'dark'] as const).map((o) => (
            <button key={o} type="button" className={'set-theme-card' + (theme === o ? ' on' : '')} aria-pressed={theme === o} onClick={() => onTheme(o)}>
              <span className="stc-prev" data-theme={o}>
                <span className="stc-side" />
                <span className="stc-main">
                  <span className="stc-bar" />
                  <span className="stc-line" />
                  <span className="stc-line sh" />
                </span>
              </span>
              <span className="stc-name">
                <Icon name={o === 'light' ? 'sun' : 'moon'} size={15} /> {t.settings[o]}
                {theme === o && <Icon name="check" size={16} className="stc-check" />}
              </span>
            </button>
          ))}
        </div>
      </Card>
      <Card title={t.settings.accent}>
        <div className="set-accent-row">
          {ACCENTS.map((c) => (
            <button key={c} type="button" className={'set-accent' + (p.accent === c ? ' on' : '')} style={{ background: c }} aria-label={t.settings.accentName(c)} aria-pressed={p.accent === c} onClick={() => setPrefs({ accent: c })}>
              {p.accent === c && <Icon name="check" size={16} />}
            </button>
          ))}
        </div>
      </Card>
      <Card title={t.settings.list} last>
        <Row title={t.settings.density} desc={t.settings.densityDesc}>
          <Seg label={t.settings.density} value={p.density} options={DENSITIES.map((d) => ({ value: d, label: t.settings.densities[d] }))} onChange={(density) => setPrefs({ density })} />
        </Row>
        <Row title={t.settings.listWidth} desc={t.settings.px(p.listWidth)}>
          <input type="range" className="set-range" aria-label={t.settings.listWidth} min={LIST_WIDTH.min} max={LIST_WIDTH.max} step={LIST_WIDTH.step} value={p.listWidth} onChange={(e) => setPrefs({ listWidth: Number(e.target.value) })} />
        </Row>
      </Card>
    </>
  );
}

function Compose() {
  const [delay, setDelay] = useState(sendDelay);
  return (
    <Card title={t.settings.send} last>
      <Row title={t.settings.sendDelay} desc={t.settings.sendDelayDesc}>
        <Seg
          label={t.settings.sendDelay}
          value={delay}
          options={[0, 10, 30].map((v) => ({ value: v, label: t.settings.delays[v] }))}
          onChange={(v) => {
            setSendDelay(v);
            setDelay(v);
          }}
        />
      </Row>
    </Card>
  );
}

// Espace compte de Stalwart (mot de passe, validation en deux étapes) : adresse fournie par le frontal (/config.json).
function useAccountUrl() {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let off = false;
    fetch('/config.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((c: { accountUrl?: unknown } | null) => {
        if (!off && typeof c?.accountUrl === 'string' && /^https:\/\//.test(c.accountUrl)) setUrl(c.accountUrl);
      })
      .catch(() => undefined); // pas de configuration (développement) : pas de lien
    return () => {
      off = true;
    };
  }, []);
  return url;
}

function Privacy() {
  const p = usePrefs();
  const accountUrl = useAccountUrl();
  return (
    <>
      <Card title={t.settings.privacy} last={!accountUrl}>
        <Row title={t.settings.blockImages} desc={t.settings.blockImagesDesc}>
          <Switch label={t.settings.blockImages} on={p.blockImages} onChange={(blockImages) => setPrefs({ blockImages })} />
        </Row>
      </Card>
      {accountUrl && (
        <Card title={t.settings.security} last>
          <a className="set-account-row" href={accountUrl} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'none' }}>
            <span className="set-account-ic">
              <Icon name="lock" size={17} />
            </span>
            <span className="set-account-meta">
              <b>{t.settings.account}</b>
              <span>{t.settings.accountDesc}</span>
            </span>
            <Icon name="chevRight" size={17} className="set-account-caret" />
          </a>
        </Card>
      )}
    </>
  );
}

export interface SettingsProps {
  section: string;
  email: string;
  theme: Theme;
  onTheme: (v: Theme) => void;
  onSection: (s: Section) => void;
  onClose: () => void;
  onOpenNav: () => void;
}

export function Settings(p: SettingsProps) {
  const cat = sectionOf(p.section);
  const [drill, setDrill] = useState(false); // mobile : panneau ouvert
  const meta = t.settings.sections[cat];
  const group = SECTIONS.find((s) => s.id === cat)!.group;
  const panel = () => {
    switch (cat) {
      case 'compose':
        return <Compose />;
      case 'privacy':
        return <Privacy />;
      case 'appearance':
        return <Appearance theme={p.theme} onTheme={p.onTheme} />;
    }
  };
  return (
    <section className="settings" aria-label={t.settings.title}>
      <div className="set-top">
        <button type="button" className="icon-btn nav-toggle" aria-label={t.nav.menu} onClick={p.onOpenNav}>
          <Icon name="menu" size={20} />
        </button>
        {drill && (
          <button type="button" className="icon-btn sm set-back" aria-label={t.settings.back} onClick={() => setDrill(false)}>
            <Icon name="chevLeft" size={18} />
          </button>
        )}
        <h2>{t.settings.title}</h2>
        <span className="set-top-sp" />
        <button type="button" className="icon-btn sm" aria-label={t.settings.close} onClick={p.onClose}>
          <Icon name="x" size={18} />
        </button>
      </div>
      <div className="set-body" data-drill={drill ? 'true' : 'false'}>
        <nav className="set-nav scroll" aria-label={t.settings.title}>
          {SECTIONS.map((s, i) => (
            <div key={s.id} style={{ display: 'contents' }}>
              {(i === 0 || SECTIONS[i - 1].group !== s.group) && (
                <div className={'set-nav-group' + (i === 0 ? ' first' : '')}>{s.group === 'account' ? t.settings.groupAccount : t.settings.groupDevice}</div>
              )}
              <button
                type="button"
                className={'set-nav-item' + (cat === s.id ? ' on' : '')}
                aria-current={cat === s.id ? 'page' : undefined}
                onClick={() => {
                  p.onSection(s.id);
                  setDrill(true);
                }}
              >
                <span className="set-nav-ic">
                  <Icon name={s.icon} size={18} />
                </span>
                <span className="set-nav-tx">
                  <b>{t.settings.sections[s.id].name}</b>
                  <span>{t.settings.sections[s.id].desc}</span>
                </span>
                <Icon name="chevRight" size={17} className="set-nav-caret" />
              </button>
            </div>
          ))}
        </nav>
        <div className="set-pane scroll">
          <div className="set-pane-inner fade-in" key={cat}>
            <div className="set-pane-head">
              <div className="set-pane-title" role="heading" aria-level={3}>{meta.name}</div>
              <div className="set-pane-desc">{meta.desc}</div>
              <div className={'set-scope' + (group === 'device' ? ' is-app' : '')}>
                <Icon name={group === 'device' ? 'settings' : 'user'} size={14} />
                <span>{group === 'device' ? t.settings.scopeDevice : t.settings.scopeAccount(p.email)}</span>
              </div>
            </div>
            {panel()}
          </div>
        </div>
      </div>
    </section>
  );
}
```

Dans `web/src/ui/Sidebar.tsx`, remplacer :

```tsx
  return f === 'inbox' || f === 'junk' ? m.unreadThreads : 0;
}

function UserMenu({ user, theme, onTheme, onClose, onLogout }: { user: User; theme: Theme; onTheme: (v: Theme) => void; onClose: () => void; onLogout: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose);
  return (
```

par :

```tsx
  return f === 'inbox' || f === 'junk' ? m.unreadThreads : 0;
}

function UserMenu({ user, theme, onTheme, onClose, onSettings, onHelp, onLogout }: { user: User; theme: Theme; onTheme: (v: Theme) => void; onClose: () => void; onSettings: () => void; onHelp: () => void; onLogout: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose);
  return (
```

Dans `web/src/ui/Sidebar.tsx`, remplacer :

```tsx
          </div>
        </div>
        <div className="um-sep" />
        <button type="button" className="pop-item danger" onClick={onLogout}>
          <Icon name="logout" size={16} className="ico" /> {t.nav.logout}
        </button>
```

par :

```tsx
          </div>
        </div>
        <div className="um-sep" />
        <button type="button" className="pop-item" onClick={onSettings}>
          <Icon name="settings" size={16} className="ico" /> {t.nav.settings}
        </button>
        <button type="button" className="pop-item" onClick={onHelp}>
          <Icon name="help" size={16} className="ico" /> {t.nav.help}
        </button>
        <div className="um-sep" />
        <button type="button" className="pop-item danger" onClick={onLogout}>
          <Icon name="logout" size={16} className="ico" /> {t.nav.logout}
        </button>
```

Dans `web/src/ui/Sidebar.tsx`, remplacer :

```tsx
              theme={theme}
              onTheme={onTheme}
              onClose={() => setMenu(false)}
              onLogout={() => {
                setMenu(false);
                onClose();
```

par :

```tsx
              theme={theme}
              onTheme={onTheme}
              onClose={() => setMenu(false)}
              onSettings={() => {
                setMenu(false);
                onNavigate({ name: 'settings', section: 'profile' });
              }}
              onHelp={() => {
                setMenu(false);
                onNavigate({ name: 'help' });
              }}
              onLogout={() => {
                setMenu(false);
                onClose();
```

Dans `web/vite.config.ts`, remplacer :

```ts
/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// En dev, les appels JMAP/OAuth passent par le proxy de Vite : même origine qu'en production (spec §8).
const target = process.env.STALWART_DEV_URL ?? 'http://127.0.0.1:8080';
const proxy = Object.fromEntries(['/jmap', '/api', '/auth', '/.well-known'].map((p) => [p, { target }]));

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
```

par :

```ts
/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

// En dev, les appels JMAP/OAuth passent par le proxy de Vite : même origine qu'en production (spec §8).
const target = process.env.STALWART_DEV_URL ?? 'http://127.0.0.1:8080';
const proxy = Object.fromEntries(['/jmap', '/api', '/auth', '/.well-known'].map((p) => [p, { target }]));

// Version affichée dans l'Aide (spec §10), lue dans package.json au build.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  server: { port: 5173, strictPort: true, proxy },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
```


- [ ] **Step 4: Lancer les tests et vérifier qu'ils passent**

Run: `cd web && npx vitest run src/app/prefs.test.ts src/ui/Help.test.ts`
Expected: PASS.


- [ ] **Step 5: Vérifications**

Run: `cd web && npm run build && npm test`
Expected: build OK, Vitest tout vert.

Run: `bash tests/e2e-web.sh`
Expected: tous les scénarios Playwright passent.

Run: `bash tests/stack.sh`
Expected: `# N ok, 0 échec(s)` (dont « /config.json : adresse de l'espace compte »).

Avant le commit, `git status` ne montre aucun fichier généré (pas de `.js` à côté des sources).


- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(web): réglages (apparence, envoi, confidentialité) et aide"
```


### Task 3: Profil et signature

**Files:**
- Modify: `web/src/jmap/send.ts`, `web/src/jmap/compose.ts`, `web/src/ui/Composer.tsx`, `web/src/ui/Reader.tsx`, `web/src/ui/Settings.tsx`, `web/src/app/MailApp.tsx`, `web/src/strings.ts`
- Test: `web/src/jmap/send.test.ts`, `web/src/jmap/compose.test.ts`, `web/e2e/helpers.ts`, `web/e2e/settings.spec.ts`

**Interfaces:**
- Consumes : `Settings`, `Card`, `Row`, `SECTIONS` (tâche 2) ; `Identity`, `fromOf`, `setResult` ; `parseRecipients`, `htmlToText` ; `sanitizeEmailHtml` (`editor: true`).
- Produces : `IdentityPatch`, `updateIdentity(c, id, patch)` (`jmap/send.ts`) ; `Draft.replyTo?: Address[] | null` repris par `buildEmail` ; sections `profile` et `compose` (signature + délai) ; `SettingsProps` gagne `identity: Identity | null`, `onSaveIdentity: (patch) => Promise<boolean>`, `onToast: (msg) => void` ; dans `MailApp` : `saveIdentity(patch)`, nom affiché de la barre latérale = nom du profil sinon partie locale de l'adresse ; `jmap()` des tests e2e avec la capacité `submission`.


- [ ] **Step 1: Tests (rouges)**

Dans `web/e2e/helpers.ts`, remplacer :

```ts
  const r = await fetch(`${api}/jmap/`, {
    method: 'POST',
    headers: { Authorization: auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail'], methodCalls: calls.map(([m, a, id]) => [m, { accountId, ...a }, id]) }),
  });
  return (await r.json()).methodResponses;
}
```

par :

```ts
  const r = await fetch(`${api}/jmap/`, {
    method: 'POST',
    headers: { Authorization: auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail', 'urn:ietf:params:jmap:submission'], methodCalls: calls.map(([m, a, id]) => [m, { accountId, ...a }, id]) }),
  });
  return (await r.json()).methodResponses;
}
```

Dans `web/e2e/settings.spec.ts`, remplacer :

```ts
import { expect, test } from '@playwright/test';
import { env, expectInbox, row, sendMail, signIn } from './helpers';

test.beforeEach(async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
```

par :

```ts
import { expect, test } from '@playwright/test';
import { env, expectInbox, jmap, row, sendMail, signIn } from './helpers';

test.beforeEach(async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
```

Dans `web/e2e/settings.spec.ts`, remplacer :

```ts
  await expect(page.getByRole('button', { name: 'Afficher les images' })).toHaveCount(0);
});

test('aide : ? ouvre, recherche sans accents, version affichée, Échap revient à la réception', async ({ page }) => {
  await page.keyboard.press('?');
  await expect(page).toHaveURL(/\/help$/);
```

par :

```ts
  await expect(page.getByRole('button', { name: 'Afficher les images' })).toHaveCount(0);
});

// Identité d'alice remise par défaut (nom = adresse) : les autres scénarios ne dépendent pas de ce test.
async function resetIdentity() {
  const ids = (await jmap([['Identity/get', {}, 'g']]))[0][1].list.filter((i: { email: string }) => i.email === env('E2E_ALICE_EMAIL'));
  const update = Object.fromEntries(ids.map((i: { id: string; email: string }) => [i.id, { name: i.email, replyTo: null, htmlSignature: '', textSignature: '' }]));
  await jmap([['Identity/set', { update }, 's']]);
}

test('profil et signature : enregistrés sur le serveur, repris à l’envoi', async ({ page }) => {
  test.setTimeout(60_000);
  const subject = `profil ${Date.now()}`;
  try {
    await page.evaluate(() => localStorage.setItem('stalmail.sendDelay', '0'));
    await page.getByRole('button', { name: 'Menu du compte' }).click();
    await page.getByRole('button', { name: 'Réglages' }).click();
    await expect(page).toHaveURL(/\/settings\/profile$/);
    const name = page.getByLabel('Nom affiché');
    await name.fill('Alice Martin');
    await name.press('Enter');
    await expect(page.getByRole('status').getByText('Réglage enregistré')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Menu du compte' })).toContainText('Alice Martin');
    const reply = page.getByLabel('Adresse de réponse');
    await reply.fill('pas-une-adresse');
    await reply.press('Enter');
    await expect(page.getByText('Cette adresse n’est pas valide.')).toBeVisible();
    await reply.fill('reponses@example.test');
    await reply.press('Enter');
    await expect(page.getByText('Cette adresse n’est pas valide.')).toHaveCount(0);

    await page.getByRole('navigation', { name: 'Réglages' }).getByRole('button', { name: /Rédaction/ }).click();
    const sig = page.getByRole('textbox', { name: 'Signature' });
    await sig.fill('Alice — Studio Martin');
    await sig.blur();
    await expect(page.getByRole('status').getByText('Réglage enregistré')).toBeVisible();

    await page.getByRole('button', { name: 'Fermer les réglages' }).click();
    await page.getByRole('button', { name: 'Nouveau message' }).first().click();
    const c = page.getByRole('dialog', { name: 'Rédaction' });
    await c.getByLabel('À', { exact: true }).fill(env('E2E_ALICE_EMAIL'));
    await c.getByLabel('Objet').fill(subject);
    await c.getByRole('textbox', { name: 'Corps du message' }).fill('Bonjour');
    await c.getByRole('button', { name: 'Signature' }).click();
    await expect(c.getByText('Alice — Studio Martin')).toBeVisible();
    await c.getByRole('button', { name: 'Envoyer' }).click();
    await expect(page.getByRole('status').getByText('Message envoyé')).toBeVisible();

    await expect
      .poll(async () => {
        const r = await jmap([
          ['Email/query', { filter: { subject } }, 'q'],
          ['Email/get', { '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: ['from', 'replyTo', 'preview'] }, 'g'],
        ]);
        const e = r[1][1].list[0];
        return e && [e.from[0].name, e.replyTo?.[0]?.email, e.preview.includes('Alice — Studio Martin')];
      })
      .toEqual(['Alice Martin', 'reponses@example.test', true]);
  } finally {
    await resetIdentity();
  }
});

test('aide : ? ouvre, recherche sans accents, version affichée, Échap revient à la réception', async ({ page }) => {
  await page.keyboard.press('?');
  await expect(page).toHaveURL(/\/help$/);
```

Dans `web/src/jmap/compose.test.ts`, remplacer :

```ts
    });
    expect(e).toMatchObject({ inReplyTo: ['m1'], references: ['m0', 'm1'] });
  });
  it('Cci : gardé dans le brouillon, jamais dans le message envoyé', () => {
    const d = draft({ bcc: [{ email: 'secret@x.fr' }] });
    expect(buildEmail(d, 'dr', true).bcc).toEqual([{ email: 'secret@x.fr' }]);
```

par :

```ts
    });
    expect(e).toMatchObject({ inReplyTo: ['m1'], references: ['m0', 'm1'] });
  });
  it('adresse de réponse du profil reprise ; absente si le profil n’en a pas', () => {
    expect(buildEmail(draft({ replyTo: [{ email: 'reponses@x.fr' }] }), 'dr', false).replyTo).toEqual([{ email: 'reponses@x.fr' }]);
    expect(buildEmail(draft({ replyTo: null }), 'dr', false)).not.toHaveProperty('replyTo');
  });
  it('Cci : gardé dans le brouillon, jamais dans le message envoyé', () => {
    const d = draft({ bcc: [{ email: 'secret@x.fr' }] });
    expect(buildEmail(d, 'dr', true).bcc).toEqual([{ email: 'secret@x.fr' }]);
```

Dans `web/src/jmap/send.test.ts`, remplacer :

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Invocation } from './client';
import type { Draft } from './compose';
import { deleteDraft, SendRefused, undoSend, fromOf, inliner, loadIdentities, pickIdentity, saveDraft, sendDraft } from './send';

type Args = Record<string, any>;
type Res = Record<string, unknown> | ['error', Record<string, unknown>];
```

par :

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Invocation } from './client';
import type { Draft } from './compose';
import { deleteDraft, updateIdentity, SendRefused, undoSend, fromOf, inliner, loadIdentities, pickIdentity, saveDraft, sendDraft } from './send';

type Args = Record<string, any>;
type Res = Record<string, unknown> | ['error', Record<string, unknown>];
```

Dans `web/src/jmap/send.test.ts`, remplacer :

```ts
  });
});

describe('brouillons', () => {
  it('enregistrement : nouveau brouillon dans Brouillons, ancien détruit seulement ensuite', async () => {
    const c = fake({ 'Email/set': (a) => (a.create ? { created: { d: { id: 'n2' } } } : { destroyed: ['n1'] }) });
```

par :

```ts
  });
});

describe('profil', () => {
  it('Identity/set : correctif sur l’identité ; un refus remonte', async () => {
    const c = fake({ 'Identity/set': () => ({ updated: { a: null } }) });
    await updateIdentity(c, 'a', { name: 'Alice Martin', replyTo: null });
    expect(c.calls('Identity/set')[0].args).toEqual({ update: { a: { name: 'Alice Martin', replyTo: null } } });
    const r = fake({ 'Identity/set': () => ({ notUpdated: { a: { type: 'invalidProperties' } } }) });
    await expect(updateIdentity(r, 'a', { name: 'x' })).rejects.toMatchObject({ type: 'invalidProperties' });
  });
});

describe('brouillons', () => {
  it('enregistrement : nouveau brouillon dans Brouillons, ancien détruit seulement ensuite', async () => {
    const c = fake({ 'Email/set': (a) => (a.create ? { created: { d: { id: 'n2' } } } : { destroyed: ['n1'] }) });
```


- [ ] **Step 2: Lancer les tests et vérifier qu'ils échouent**

Run: `cd web && npx vitest run src/jmap/send.test.ts src/jmap/compose.test.ts`
Expected: FAIL — `updateIdentity` absent ; `replyTo` absent de l'objet construit par `buildEmail`.


- [ ] **Step 3: Implémentation**

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
import type { Client } from '../jmap/client';
import { emailInit, type ComposeInit } from '../jmap/compose';
import { rolesOf, type Action, type ListItem, type ListParams, type View } from '../jmap/mail';
import { deleteDraft, inliner, loadEmail, loadIdentities, pickIdentity, saveDraft, type Identity } from '../jmap/send';
import { startPush } from '../jmap/push';
import { useStore, type Store } from '../jmap/store';
import { t } from '../strings';
```

par :

```tsx
import type { Client } from '../jmap/client';
import { emailInit, type ComposeInit } from '../jmap/compose';
import { rolesOf, type Action, type ListItem, type ListParams, type View } from '../jmap/mail';
import { deleteDraft, fromOf, inliner, loadEmail, loadIdentities, pickIdentity, saveDraft, updateIdentity, type Identity, type IdentityPatch } from '../jmap/send';
import { startPush } from '../jmap/push';
import { useStore, type Store } from '../jmap/store';
import { t } from '../strings';
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
  const labels = useMemo(() => labelsOf(s.mailboxes, colors), [s.mailboxes, colors]);
  const acts = viewActions(route);
  const username = client.session()?.username ?? '';
  const user = { email: username, name: username.split('@')[0] }; // écart n° 7

  // Réglages et Aide occupent la place de la liste et du lecteur (spec §7.1 : /settings/:section, /help).
  const mode = route.name === 'settings' || route.name === 'help' ? route.name : null;
```

par :

```tsx
  const labels = useMemo(() => labelsOf(s.mailboxes, colors), [s.mailboxes, colors]);
  const acts = viewActions(route);
  const username = client.session()?.username ?? '';
  // Nom affiché : celui du profil s'il est renseigné, sinon la partie locale de l'adresse (écart n° 7 du plan 4a).
  const user = { email: username, name: (identity && fromOf(identity).name) || username.split('@')[0] };

  // Réglages et Aide occupent la place de la liste et du lecteur (spec §7.1 : /settings/:section, /help).
  const mode = route.name === 'settings' || route.name === 'help' ? route.name : null;
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
    if (s.status === 'ready') void ensureIdentity();
  }, [s.status, ensureIdentity]);

  // Ouvrir pousse une entrée d'historique (le retour ferme la lecture) ; passer d'un fil à l'autre la remplace.
  const openThread = useCallback((id: string) => navigate(withThread(route, id), { replace: !!threadId, state: { opened: true } }), [route, threadId]);
  const closeThread = useCallback(() => {
```

par :

```tsx
    if (s.status === 'ready') void ensureIdentity();
  }, [s.status, ensureIdentity]);

  // Profil et signature : enregistrés sur le serveur, l'identité locale suit (expéditeur, signature de l'éditeur).
  const saveIdentity = async (patch: IdentityPatch) => {
    const i = identity ?? (await ensureIdentity());
    if (!i) return false;
    try {
      await updateIdentity(client, i.id, patch);
      setIdentity((cur) => (cur && cur.id === i.id ? { ...cur, ...patch } : cur));
      show(t.settings.saved);
      return true;
    } catch {
      show(t.settings.saveFailed);
      return false;
    }
  };

  // Ouvrir pousse une entrée d'historique (le retour ferme la lecture) ; passer d'un fil à l'autre la remplace.
  const openThread = useCallback((id: string) => navigate(withThread(route, id), { replace: !!threadId, state: { opened: true } }), [route, threadId]);
  const closeThread = useCallback(() => {
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
          <Settings
            section={route.section}
            email={username}
            theme={theme}
            onTheme={(v) => {
              applyTheme(v, true);
```

par :

```tsx
          <Settings
            section={route.section}
            email={username}
            identity={identity}
            onSaveIdentity={saveIdentity}
            onToast={(msg) => show(msg)}
            theme={theme}
            onTheme={(v) => {
              applyTheme(v, true);
```

Dans `web/src/jmap/compose.ts`, remplacer :

```ts
export interface Inline { blobId: string; type: string; cid: string }
export interface Draft {
  from: Address;
  to: Address[];
  cc: Address[];
  bcc: Address[];
```

par :

```ts
export interface Inline { blobId: string; type: string; cid: string }
export interface Draft {
  from: Address;
  replyTo?: Address[] | null; // adresse de réponse du profil (Identity.replyTo)
  to: Address[];
  cc: Address[];
  bcc: Address[];
```

Dans `web/src/jmap/compose.ts`, remplacer :

```ts
    mailboxIds: { [mailboxId]: true },
    keywords: { $draft: true, $seen: true },
    from: [d.from],
    ...(d.to.length && { to: d.to }),
    ...(d.cc.length && { cc: d.cc }),
    ...(forDraft && d.bcc.length && { bcc: d.bcc }), // écart n° 2 : Cci seulement dans l'enveloppe à l'envoi
```

par :

```ts
    mailboxIds: { [mailboxId]: true },
    keywords: { $draft: true, $seen: true },
    from: [d.from],
    ...(d.replyTo?.length && { replyTo: d.replyTo }),
    ...(d.to.length && { to: d.to }),
    ...(d.cc.length && { cc: d.cc }),
    ...(forDraft && d.bcc.length && { bcc: d.bcc }), // écart n° 2 : Cci seulement dans l'enveloppe à l'envoi
```

Dans `web/src/jmap/send.ts`, remplacer :

```ts
  return result<{ list: Identity[] }>(await c.request([['Identity/get', { ids: null }, 'i']]), 'i').list;
}

export const pickIdentity = (list: Identity[], username: string): Identity | null =>
  list.find((i) => i.email.toLowerCase() === username.toLowerCase()) ?? list[0] ?? null;

```

par :

```ts
  return result<{ list: Identity[] }>(await c.request([['Identity/get', { ids: null }, 'i']]), 'i').list;
}

// Profil et signature (spec §7.4) : Identity/set ; l'adresse d'une identité n'est pas modifiable.
export type IdentityPatch = Partial<Pick<Identity, 'name' | 'replyTo' | 'htmlSignature' | 'textSignature'>>;
export async function updateIdentity(c: Api, id: string, patch: IdentityPatch): Promise<void> {
  setResult(await c.request([['Identity/set', { update: { [id]: patch } }, 'u']]), 'u');
}

export const pickIdentity = (list: Identity[], username: string): Identity | null =>
  list.find((i) => i.email.toLowerCase() === username.toLowerCase()) ?? list[0] ?? null;

```

Dans `web/src/strings.ts`, remplacer :

```ts
    densities: { compact: 'Compacte', regular: 'Normale', comfy: 'Confort' },
    listWidth: 'Largeur de la liste',
    px: (n: number) => `${n} px`,
    send: 'Envoi',
    sendDelay: 'Annulation d’envoi',
    sendDelayDesc: 'Délai pour rappeler un message après l’envoi',
```

par :

```ts
    densities: { compact: 'Compacte', regular: 'Normale', comfy: 'Confort' },
    listWidth: 'Largeur de la liste',
    px: (n: number) => `${n} px`,
    identity: 'Identité',
    name: 'Nom affiché',
    nameDesc: 'Le nom que voient vos destinataires',
    namePlaceholder: 'Votre nom',
    address: 'Adresse e-mail',
    addressDesc: 'Identifiant du compte, non modifiable',
    copy: 'Copier l’adresse',
    copied: 'Adresse copiée',
    replyTo: 'Adresse de réponse',
    replyToDesc: 'Facultatif · les réponses arriveront à cette adresse',
    replyToInvalid: 'Cette adresse n’est pas valide.',
    signature: 'Signature',
    signatureDesc: 'Insérée par le bouton « Signature » de l’éditeur',
    sigPlaceholder: 'Votre signature…',
    sigImageTooBig: 'Image trop lourde pour une signature (100 Ko au plus).',
    loading: 'Chargement du profil…',
    saved: 'Réglage enregistré',
    saveFailed: 'Enregistrement impossible. Réessayez.',
    send: 'Envoi',
    sendDelay: 'Annulation d’envoi',
    sendDelayDesc: 'Délai pour rappeler un message après l’envoi',
```

Dans `web/src/ui/Composer.tsx`, remplacer :

```tsx
    const inline = keepInline(html, up.inline, props.current.init.inline);
    return {
      from: fromOf(identity),
      to: r.to.valid,
      cc: r.cc.valid,
      bcc: r.bcc.valid,
```

par :

```tsx
    const inline = keepInline(html, up.inline, props.current.init.inline);
    return {
      from: fromOf(identity),
      replyTo: identity.replyTo,
      to: r.to.valid,
      cc: r.cc.valid,
      bcc: r.bcc.valid,
```

Dans `web/src/ui/Reader.tsx`, remplacer :

```tsx
    inFlight.current = true;
    setReplying(true);
    const id = thread.id;
    const ok = await onQuickSend(replyDraft(last, replyMode, replyText.trim(), fromOf(identity), me, quoteDate));
    inFlight.current = false;
    setReplying(false);
    if (!ok) return;
```

par :

```tsx
    inFlight.current = true;
    setReplying(true);
    const id = thread.id;
    const ok = await onQuickSend({ ...replyDraft(last, replyMode, replyText.trim(), fromOf(identity), me, quoteDate), replyTo: identity.replyTo });
    inFlight.current = false;
    setReplying(false);
    if (!ok) return;
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
// Réglages (spec §7.4 ; portage de design/mail-settings.jsx) : catégories à gauche, panneau à droite,
// sur mobile liste puis panneau (« drill »). Compte : stocké sur le serveur ; appareil : localStorage.
import { useEffect, useState, type ReactNode } from 'react';
import { ACCENTS, DENSITIES, LIST_WIDTH, setPrefs, usePrefs } from '../app/prefs';
import type { Theme } from '../app/theme';
import { sendDelay, setSendDelay } from '../app/useSend';
import { t } from '../strings';
import { Icon } from './icons';

export const SECTIONS = [
  { id: 'compose', icon: 'signature', group: 'account' },
  { id: 'privacy', icon: 'lock', group: 'account' },
  { id: 'appearance', icon: 'sun', group: 'device' },
```

par :

```tsx
// Réglages (spec §7.4 ; portage de design/mail-settings.jsx) : catégories à gauche, panneau à droite,
// sur mobile liste puis panneau (« drill »). Compte : stocké sur le serveur ; appareil : localStorage.
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { ACCENTS, DENSITIES, LIST_WIDTH, setPrefs, usePrefs } from '../app/prefs';
import type { Theme } from '../app/theme';
import { sendDelay, setSendDelay } from '../app/useSend';
import { htmlToText, parseRecipients } from '../jmap/compose';
import { fromOf, type Identity, type IdentityPatch } from '../jmap/send';
import { t } from '../strings';
import { Avatar, colorFor } from './bits';
import { Icon } from './icons';
import { sanitizeEmailHtml } from './sanitize';

export const SECTIONS = [
  { id: 'profile', icon: 'user', group: 'account' },
  { id: 'compose', icon: 'signature', group: 'account' },
  { id: 'privacy', icon: 'lock', group: 'account' },
  { id: 'appearance', icon: 'sun', group: 'device' },
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
  );
}

function Compose() {
  const [delay, setDelay] = useState(sendDelay);
  return (
    <Card title={t.settings.send} last>
      <Row title={t.settings.sendDelay} desc={t.settings.sendDelayDesc}>
        <Seg
          label={t.settings.sendDelay}
          value={delay}
          options={[0, 10, 30].map((v) => ({ value: v, label: t.settings.delays[v] }))}
          onChange={(v) => {
            setSendDelay(v);
            setDelay(v);
          }}
        />
      </Row>
    </Card>
  );
}

```

par :

```tsx
  );
}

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
    <>
      <div className="set-id">
        <Avatar name={current.name || identity.email} color={colorFor(identity.email)} size="lg" />
        <div className="set-id-meta">
          <div className="set-id-name">
            <span>{current.name || identity.email.split('@')[0]}</span>
          </div>
          <div className="set-id-mail">{identity.email}</div>
        </div>
      </div>
      <Card title={t.settings.identity} last>
        <Row title={t.settings.name} desc={t.settings.nameDesc}>
          <input className="set-input" aria-label={t.settings.name} value={name} placeholder={t.settings.namePlaceholder} onChange={(e) => setName(e.target.value)} onBlur={commitName} onKeyDown={enter} />
        </Row>
        <Row title={t.settings.address} desc={t.settings.addressDesc}>
          <div className="set-copy">
            <span>{identity.email}</span>
            <button type="button" className="icon-btn sm" aria-label={t.settings.copy} onClick={() => void navigator.clipboard?.writeText(identity.email).then(() => onToast(t.settings.copied), () => undefined)}>
              <Icon name="copy" size={15} />
            </button>
          </div>
        </Row>
        <Row title={t.settings.replyTo} desc={error ?? t.settings.replyToDesc}>
          <input className="set-input" type="email" aria-label={t.settings.replyTo} aria-invalid={!!error} value={replyTo} placeholder={identity.email} onChange={(e) => setReplyTo(e.target.value)} onBlur={commitReplyTo} onKeyDown={enter} />
        </Row>
      </Card>
    </>
  );
}

const readDataUrl = (f: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(f);
  });

// Signature riche (portage de SigEditor) : enregistrée dans l'identité en quittant l'éditeur, HTML assaini.
function SigEditor({ identity, onSave, onToast }: { identity: Identity; onSave: Save; onToast: (msg: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const saved = useRef(identity.htmlSignature);
  useEffect(() => {
    if (ref.current) ref.current.innerHTML = clean(identity.htmlSignature);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const commit = () => {
    const raw = ref.current?.innerHTML ?? '';
    const html = htmlToText(raw).trim() || ref.current?.querySelector('img') ? clean(raw) : ''; // vide : pas de signature
    if (html === saved.current) return;
    saved.current = html;
    void onSave({ htmlSignature: html, textSignature: htmlToText(html).trim() });
  };
  const exec = (cmd: string, value?: string) => {
    ref.current?.focus();
    document.execCommand(cmd, false, value);
  };
  const keep = (e: { preventDefault: () => void }) => e.preventDefault(); // le clic sur la barre garde la sélection
  const addLink = () => {
    const url = window.prompt(t.compose.linkPrompt, 'https://');
    if (url && /^(https?:|mailto:)/i.test(url.trim()) && url.trim() !== 'https://') exec('createLink', url.trim());
  };
  const addImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > SIG_IMAGE_MAX) return onToast(t.settings.sigImageTooBig);
    exec('insertImage', await readDataUrl(f).catch(() => ''));
    commit();
  };
  return (
    <div className="sig-editor">
      <div className="sig-toolbar">
        <button type="button" className="tb-btn" aria-label={t.compose.bold} onMouseDown={keep} onClick={() => exec('bold')}><Icon name="bold" size={16} /></button>
        <button type="button" className="tb-btn" aria-label={t.compose.italic} onMouseDown={keep} onClick={() => exec('italic')}><Icon name="italic" size={16} /></button>
        <button type="button" className="tb-btn" aria-label={t.compose.underline} onMouseDown={keep} onClick={() => exec('underline')}><Icon name="underline" size={16} /></button>
        <span className="tb-sep" />
        <button type="button" className="tb-btn" aria-label={t.compose.link} onMouseDown={keep} onClick={addLink}><Icon name="link" size={16} /></button>
        <button type="button" className="tb-btn" aria-label={t.compose.image} onMouseDown={keep} onClick={() => fileRef.current?.click()}><Icon name="image" size={16} /></button>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => void addImage(e)} />
      </div>
      <div ref={ref} className="rte sig-rte" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={t.settings.signature} data-placeholder={t.settings.sigPlaceholder} onBlur={commit} />
    </div>
  );
}

function Compose({ identity, onSave, onToast }: { identity: Identity; onSave: Save; onToast: (msg: string) => void }) {
  const [delay, setDelay] = useState(sendDelay);
  return (
    <>
      <Card title={t.settings.signature}>
        <Row stacked title={t.settings.signature} desc={t.settings.signatureDesc}>
          <SigEditor identity={identity} onSave={onSave} onToast={onToast} />
        </Row>
      </Card>
      <Card title={t.settings.send} last>
        <Row title={t.settings.sendDelay} desc={t.settings.sendDelayDesc}>
          <Seg
            label={t.settings.sendDelay}
            value={delay}
            options={[0, 10, 30].map((v) => ({ value: v, label: t.settings.delays[v] }))}
            onChange={(v) => {
              setSendDelay(v);
              setDelay(v);
            }}
          />
        </Row>
      </Card>
    </>
  );
}

```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
  );
}

export interface SettingsProps {
  section: string;
  email: string;
  theme: Theme;
  onTheme: (v: Theme) => void;
  onSection: (s: Section) => void;
```

par :

```tsx
  );
}

const Loading = () => (
  <Card last>
    <Row title={t.settings.loading} />
  </Card>
);

export interface SettingsProps {
  section: string;
  email: string;
  identity: Identity | null;
  onSaveIdentity: Save;
  onToast: (msg: string) => void;
  theme: Theme;
  onTheme: (v: Theme) => void;
  onSection: (s: Section) => void;
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
  const meta = t.settings.sections[cat];
  const group = SECTIONS.find((s) => s.id === cat)!.group;
  const panel = () => {
    switch (cat) {
      case 'compose':
        return <Compose />;
      case 'privacy':
        return <Privacy />;
      case 'appearance':
```

par :

```tsx
  const meta = t.settings.sections[cat];
  const group = SECTIONS.find((s) => s.id === cat)!.group;
  const panel = () => {
    const id = p.identity;
    switch (cat) {
      case 'profile':
        return id ? <Profile key={id.id} identity={id} onSave={p.onSaveIdentity} onToast={p.onToast} /> : <Loading />;
      case 'compose':
        return id ? <Compose key={id.id} identity={id} onSave={p.onSaveIdentity} onToast={p.onToast} /> : <Loading />;
      case 'privacy':
        return <Privacy />;
      case 'appearance':
```


- [ ] **Step 4: Lancer les tests et vérifier qu'ils passent**

Run: `cd web && npx vitest run src/jmap/send.test.ts src/jmap/compose.test.ts`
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
git commit -m "feat(web): profil (nom affiché, adresse de réponse) et signature"
```


### Task 4: Étiquettes dans les Réglages

**Files:**
- Modify: `web/src/jmap/store.ts`, `web/src/ui/Settings.tsx`, `web/src/app/MailApp.tsx`, `web/src/strings.ts`
- Test: `web/src/jmap/store.test.ts`, `web/e2e/labels.spec.ts`

**Interfaces:**
- Consumes : `Settings`, `Card` (tâche 2) ; `PALETTE`, `Label` (`ui/bits.tsx`) ; `ConfirmModal` ; `saveLabelColor` (`app/labels.ts`) ; `store.createLabel`.
- Produces : `store.renameLabel(id, name)`, `store.deleteLabel(id)` (messages seulement étiquetés → Archivés, puis `destroy` avec `onDestroyRemoveEmails: true`) ; `createLabel` crée une boîte abonnée ; `LabelOps {onCreate, onRename, onRecolor, onDelete}` ; `SettingsProps` gagne `labels: Label[]`, `labelOps: LabelOps` ; confirmation `{kind: 'label', label}` dans `MailApp`.


- [ ] **Step 1: Tests (rouges)**

Dans `web/e2e/labels.spec.ts`, remplacer :

```ts
  await expect(row(page, subject)).toHaveCount(0);
  await expect.poll(async () => (await emailsBySubject(subject)).length).toBe(0);
});
```

par :

```ts
  await expect(row(page, subject)).toHaveCount(0);
  await expect.poll(async () => (await emailsBySubject(subject)).length).toBe(0);
});

test('réglages → étiquettes : renommer, puis supprimer sans perdre le message (il passe dans Archivés)', async ({ page }) => {
  const id = `reg-${Date.now()}`;
  const subject = `étiquette réglages ${id}`;
  const name = `Devis ${id}`;
  sendMail(alice(), subject);
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  const [{ id: emailId }] = await emailsBySubject(subject);
  // Étiquette créée sur le serveur, message déplacé dedans (il n'est plus que sous l'étiquette).
  const created = await jmap([['Mailbox/set', { create: { l: { name, isSubscribed: true } } }, 's']]);
  const labelId = created[0][1].created.l.id;
  await jmap([['Email/set', { update: { [emailId]: { mailboxIds: { [labelId]: true } } } }, 'u']]);

  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('navigation', { name: 'Réglages' }).getByRole('button', { name: /Étiquettes/ }).click();
  const field = page.getByLabel(`Renommer « ${name} »`);
  await field.fill(`${name} validés`);
  await field.press('Enter');
  await expect(page.getByRole('navigation', { name: 'Étiquettes' }).getByRole('button', { name: `${name} validés` })).toBeVisible();

  await page.getByRole('button', { name: `Supprimer « ${name} validés »` }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(page.getByRole('status').getByText(`Étiquette « ${name} validés » supprimée`)).toBeVisible();
  const archive = (await roleId('archive'))!;
  await expect.poll(async () => (await emailsBySubject(subject)).map((e) => e.mailboxIds)).toEqual([{ [archive]: true }]);
  expect((await jmap([['Mailbox/get', { ids: [labelId] }, 'g']]))[0][1].notFound).toEqual([labelId]);
});
```

Dans `web/src/jmap/store.test.ts`, remplacer :

```ts
  const h: Record<string, (a: Args, id: string) => Res> = {
    'Mailbox/get': () => ({ list: boxes, state: 'M1' }),
    'Mailbox/set': (a) => {
      const [k, v] = Object.entries(a.create as Record<string, { name: string; role?: string }>)[0];
      const id = v.role ?? 'new';
      boxes = [...boxes, mb(id, v.role ?? null, v.name)];
```

par :

```ts
  const h: Record<string, (a: Args, id: string) => Res> = {
    'Mailbox/get': () => ({ list: boxes, state: 'M1' }),
    'Mailbox/set': (a) => {
      if (a.update) {
        const [bid, v] = Object.entries(a.update as Record<string, { name: string }>)[0];
        if (boxes.some((b) => b.name === v.name)) return { notUpdated: { [bid]: { type: 'invalidProperties' } } };
        boxes = boxes.map((b) => (b.id === bid ? { ...b, name: v.name } : b));
        return { updated: { [bid]: null } };
      }
      if (a.destroy) {
        const bid = (a.destroy as string[])[0];
        const inside = inBox(bid);
        if (inside.length && !a.onDestroyRemoveEmails) return { notDestroyed: { [bid]: { type: 'mailboxHasEmail' } } };
        for (const eid of inside) {
          const { [bid]: _, ...rest } = db.get(eid)!.mailboxIds;
          if (Object.keys(rest).length) db.set(eid, { ...db.get(eid)!, mailboxIds: rest });
          else db.delete(eid);
        }
        boxes = boxes.filter((b) => b.id !== bid);
        return { destroyed: [bid] };
      }
      const [k, v] = Object.entries(a.create as Record<string, { name: string; role?: string }>)[0];
      const id = v.role ?? 'new';
      boxes = [...boxes, mb(id, v.role ?? null, v.name)];
```

Dans `web/src/jmap/store.test.ts`, remplacer :

```ts
    },
    'Email/query': (a, id) => {
      if (id === 'p') return { ids: [] };
      const box = (a.filter.conditions as Args[]).find((c) => c.inMailbox)?.inMailbox ?? 'in';
      const all = inBox(box);
      const pos = a.position ?? 0;
```

par :

```ts
    },
    'Email/query': (a, id) => {
      if (id === 'p') return { ids: [] };
      if (id === 'lq') return { ids: (page = inBox(a.filter.inMailbox).slice(a.position, a.position + a.limit)) };
      const box = (a.filter.conditions as Args[]).find((c) => c.inMailbox)?.inMailbox ?? 'in';
      const all = inBox(box);
      const pos = a.position ?? 0;
```

Dans `web/src/jmap/store.test.ts`, remplacer :

```ts
    },
    'Email/get': (a, id) => {
      if (id === 'pg') return { list: [], state: `E${version}` };
      const ids: string[] = id === 'og' ? page : id === 'e' ? threadOf(thread) : a.ids;
      return { list: ids.flatMap((x) => db.get(x) ?? []), state: `E${version}` };
    },
    'Thread/get': (a, id) => {
```

par :

```ts
    },
    'Email/get': (a, id) => {
      if (id === 'pg') return { list: [], state: `E${version}` };
      const ids: string[] = id === 'og' || id === 'lg' ? page : id === 'e' ? threadOf(thread) : a.ids;
      return { list: ids.flatMap((x) => db.get(x) ?? []), state: `E${version}` };
    },
    'Thread/get': (a, id) => {
```

Dans `web/src/jmap/store.test.ts`, remplacer :

```ts
}
const threads = (s: ReturnType<typeof createStore>) => s.getState().list!.items.map((i) => i.threadId);

describe('store', () => {
  it('liste : fils de la vue avec les emails de chaque fil', async () => {
    const s = await ready(fakeServer([item(1), item(2)]));
```

par :

```ts
}
const threads = (s: ReturnType<typeof createStore>) => s.getState().list!.items.map((i) => i.threadId);

describe('étiquettes (réglages)', () => {
  it('renommer : Mailbox/set puis boîtes relues ; nom déjà pris → erreur', async () => {
    const srv = fakeServer([item(1)]);
    const s = await ready(srv);
    await s.renameLabel('lb', 'Clients');
    expect(srv.calls('Mailbox/set')[0].args).toEqual({ update: { lb: { name: 'Clients' } } });
    expect(s.getState().mailboxes.find((m) => m.id === 'lb')!.name).toBe('Clients');
    await expect(s.renameLabel('lb', 'Clients')).rejects.toMatchObject({ type: 'invalidProperties' });
  });
  it('supprimer : les messages seulement étiquetés vont dans Archivés, les autres gardent leurs dossiers', async () => {
    const srv = fakeServer([item(1, { mailboxIds: { lb: true } }), item(2, { mailboxIds: { in: true, lb: true } })]);
    const s = await ready(srv);
    await s.deleteLabel('lb');
    expect(srv.db.get('e1')!.mailboxIds).toEqual({ archive: true });
    expect(srv.db.get('e2')!.mailboxIds).toEqual({ in: true });
    expect(s.getState().mailboxes.map((m) => m.id)).not.toContain('lb');
    expect(srv.calls('Mailbox/set').at(-1)!.args).toEqual({ destroy: ['lb'], onDestroyRemoveEmails: true });
  });
  it('création : abonnée (visible des autres clients IMAP)', async () => {
    const srv = fakeServer([]);
    const s = await ready(srv);
    await s.createLabel('Devis');
    expect(srv.calls('Mailbox/set')[0].args).toEqual({ create: { l: { name: 'Devis', isSubscribed: true } } });
  });
});

describe('store', () => {
  it('liste : fils de la vue avec les emails de chaque fil', async () => {
    const s = await ready(fakeServer([item(1), item(2)]));
```


- [ ] **Step 2: Lancer les tests et vérifier qu'ils échouent**

Run: `cd web && npx vitest run src/jmap/store.test.ts`
Expected: FAIL — `renameLabel` / `deleteLabel` absents ; `createLabel` sans `isSubscribed`.


- [ ] **Step 3: Implémentation**

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
import { startPush } from '../jmap/push';
import { useStore, type Store } from '../jmap/store';
import { t } from '../strings';
import { nameOf } from '../ui/bits';
import { Composer } from '../ui/Composer';
import { Help } from '../ui/Help';
import { Icon } from '../ui/icons';
```

par :

```tsx
import { startPush } from '../jmap/push';
import { useStore, type Store } from '../jmap/store';
import { t } from '../strings';
import { nameOf, type Label } from '../ui/bits';
import { Composer } from '../ui/Composer';
import { Help } from '../ui/Help';
import { Icon } from '../ui/icons';
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
  const touch = useMedia('(hover: none) and (pointer: coarse)');
  const [theme, setTheme] = useState<Theme>(getTheme);
  const [navOpen, setNavOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ kind: 'logout' } | { kind: 'destroy'; ids: string[] } | null>(null);
  const [colors, setColors] = useState(loadLabelColors);
  const [rowMenu, setRowMenu] = useState<{ threadId: string; at: Point } | null>(null);
  const [boot, setBoot] = useState(0);
```

par :

```tsx
  const touch = useMedia('(hover: none) and (pointer: coarse)');
  const [theme, setTheme] = useState<Theme>(getTheme);
  const [navOpen, setNavOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ kind: 'logout' } | { kind: 'destroy'; ids: string[] } | { kind: 'label'; label: Label } | null>(null);
  const [colors, setColors] = useState(loadLabelColors);
  const [rowMenu, setRowMenu] = useState<{ threadId: string; at: Point } | null>(null);
  const [boot, setBoot] = useState(0);
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
      show(t.toast.failed);
    }
  };
  // Dossier Brouillons : ouvrir une ligne rouvre le brouillon dans l'éditeur (écart n° 6).
  const inDrafts = route.name === 'folder' && route.folder === 'drafts';
  const openDraft = async (threadId: string) => {
```

par :

```tsx
      show(t.toast.failed);
    }
  };
  // Réglages → Étiquettes : couleur sur cet appareil ; nom et suppression sur le serveur.
  const labelOps = {
    onCreate: (name: string, color: string) => void createLabel(name, color, []),
    onRename: async (id: string, name: string) => {
      try {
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
    } catch {
      show(t.toast.failed);
    }
  };

  // Dossier Brouillons : ouvrir une ligne rouvre le brouillon dans l'éditeur (écart n° 6).
  const inDrafts = route.name === 'folder' && route.folder === 'drafts';
  const openDraft = async (threadId: string) => {
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
            email={username}
            identity={identity}
            onSaveIdentity={saveIdentity}
            onToast={(msg) => show(msg)}
            theme={theme}
            onTheme={(v) => {
```

par :

```tsx
            email={username}
            identity={identity}
            onSaveIdentity={saveIdentity}
            labels={labels}
            labelOps={labelOps}
            onToast={(msg) => show(msg)}
            theme={theme}
            onTheme={(v) => {
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
      {confirm?.kind === 'logout' && (
        <ConfirmModal icon="logout" title={t.logout.title} text={t.logout.text} cancel={t.logout.cancel} confirm={t.logout.confirm} onCancel={() => setConfirm(null)} onConfirm={() => { setConfirm(null); onLogout(); }} />
      )}
      {confirm?.kind === 'destroy' && (
        <ConfirmModal icon="trash2" title={t.destroy.title(confirm.ids.length)} text={t.destroy.text} cancel={t.destroy.cancel} confirm={t.destroy.confirm} onCancel={() => setConfirm(null)} onConfirm={() => void destroy(confirm.ids)} />
      )}
```

par :

```tsx
      {confirm?.kind === 'logout' && (
        <ConfirmModal icon="logout" title={t.logout.title} text={t.logout.text} cancel={t.logout.cancel} confirm={t.logout.confirm} onCancel={() => setConfirm(null)} onConfirm={() => { setConfirm(null); onLogout(); }} />
      )}
      {confirm?.kind === 'label' && (
        <ConfirmModal icon="tag" title={t.settings.deleteLabelTitle(confirm.label.name)} text={t.settings.deleteLabelText} cancel={t.settings.labelCancel} confirm={t.settings.deleteLabelConfirm} onCancel={() => setConfirm(null)} onConfirm={() => void deleteLabel(confirm.label)} />
      )}
      {confirm?.kind === 'destroy' && (
        <ConfirmModal icon="trash2" title={t.destroy.title(confirm.ids.length)} text={t.destroy.text} cancel={t.destroy.cancel} confirm={t.destroy.confirm} onCancel={() => setConfirm(null)} onConfirm={() => void destroy(confirm.ids)} />
      )}
```

Dans `web/src/jmap/store.ts`, remplacer :

```ts
interface Changes { newState: string; created: string[]; updated: string[]; destroyed: string[]; hasMoreChanges: boolean }

export type Store = ReturnType<typeof createStore>;

export function createStore(client: Pick<Client, 'request'>) {
  let state: StoreState = { status: 'idle', mailboxes: [], list: null, thread: null };
```

par :

```ts
interface Changes { newState: string; created: string[]; updated: string[]; destroyed: string[]; hasMoreChanges: boolean }

export type Store = ReturnType<typeof createStore>;
const LABEL_PAGE = 500;

export function createStore(client: Pick<Client, 'request'>) {
  let state: StoreState = { status: 'idle', mailboxes: [], list: null, thread: null };
```

Dans `web/src/jmap/store.ts`, remplacer :

```ts
    }
  }

  async function createLabel(name: string): Promise<string> {
    const r = await client.request([
      ['Mailbox/set', { create: { l: { name } } }, 's'],
      ['Mailbox/get', { ids: null, properties: MAILBOX_PROPS }, 'm'],
    ]);
    const id = setResult(r, 's').created?.l?.id;
```

par :

```ts
    }
  }

  // Abonnée : sinon les clients IMAP la masquent (Stalwart crée les boîtes non abonnées).
  async function createLabel(name: string): Promise<string> {
    const r = await client.request([
      ['Mailbox/set', { create: { l: { name, isSubscribed: true } } }, 's'],
      ['Mailbox/get', { ids: null, properties: MAILBOX_PROPS }, 'm'],
    ]);
    const id = setResult(r, 's').created?.l?.id;
```

Dans `web/src/jmap/store.ts`, remplacer :

```ts
    return id;
  }

  async function syncOnce() {
    if (!states.Mailbox) return load();
    if (pending > 0) return; // reprise à la fin de l'action (finally → sync)
```

par :

```ts
    return id;
  }

  // Réglages → Étiquettes. Les boîtes sont relues dans la même requête (compteurs, ordre, noms).
  async function setMailboxes(calls: Invocation[]) {
    const r = await client.request([...calls, ['Mailbox/get', { ids: null, properties: MAILBOX_PROPS }, 'm']]);
    for (const [, , id] of calls) setResult(r, id);
    const mb = result<{ list: Mailbox[]; state: string }>(r, 'm');
    states.Mailbox = mb.state;
    set({ mailboxes: mb.list });
  }

  const renameLabel = (id: string, name: string) => setMailboxes([['Mailbox/set', { update: { [id]: { name } } }, 's']]);

  // Supprimer une étiquette ne supprime aucun message : ceux qui n'étaient que sous elle passent dans Archivés,
  // puis la boîte est détruite (onDestroyRemoveEmails ne retire alors plus que l'étiquette).
  async function deleteLabel(id: string) {
    await ensureArchive();
    const archive = roles().archive!;
    const only: string[] = [];
    for (let position = 0; ; position += LABEL_PAGE) {
      const r = await client.request([
        ['Email/query', { filter: { inMailbox: id }, position, limit: LABEL_PAGE }, 'lq'],
        ['Email/get', { '#ids': { resultOf: 'lq', name: 'Email/query', path: '/ids' }, properties: ['mailboxIds'] }, 'lg'],
      ]);
      const list = result<{ list: EmailState[] }>(r, 'lg').list;
      only.push(...list.filter((e) => Object.keys(e.mailboxIds).filter((k) => e.mailboxIds[k]).length === 1).map((e) => e.id));
      if (list.length < LABEL_PAGE) break;
    }
    const calls: Invocation[] = [];
    if (only.length) calls.push(['Email/set', { update: Object.fromEntries(only.map((e) => [e, { [`mailboxIds/${archive}`]: true }])) }, 'a']);
    calls.push(['Mailbox/set', { destroy: [id], onDestroyRemoveEmails: true }, 's']);
    await setMailboxes(calls);
    void sync();
  }

  async function syncOnce() {
    if (!states.Mailbox) return load();
    if (pending > 0) return; // reprise à la fin de l'action (finally → sync)
```

Dans `web/src/jmap/store.ts`, remplacer :

```ts
    closeThread,
    act,
    createLabel,
    sync,
    reset() {
      gen++;
```

par :

```ts
    closeThread,
    act,
    createLabel,
    renameLabel,
    deleteLabel,
    sync,
    reset() {
      gen++;
```

Dans `web/src/strings.ts`, remplacer :

```ts
    loading: 'Chargement du profil…',
    saved: 'Réglage enregistré',
    saveFailed: 'Enregistrement impossible. Réessayez.',
    send: 'Envoi',
    sendDelay: 'Annulation d’envoi',
    sendDelayDesc: 'Délai pour rappeler un message après l’envoi',
```

par :

```ts
    loading: 'Chargement du profil…',
    saved: 'Réglage enregistré',
    saveFailed: 'Enregistrement impossible. Réessayez.',
    labelsCount: (n: number) => `Étiquettes · ${n}`,
    labelsEmpty: 'Aucune étiquette pour le moment.',
    labelNew: 'Nouvelle étiquette',
    labelName: 'Nom de l’étiquette',
    labelCreate: 'Créer',
    labelCancel: 'Annuler',
    labelColor: (name: string) => `Couleur de « ${name} »`,
    labelRename: (name: string) => `Renommer « ${name} »`,
    labelDelete: (name: string) => `Supprimer « ${name} »`,
    deleteLabelTitle: (name: string) => `Supprimer l’étiquette « ${name} » ?`,
    deleteLabelText: 'Aucun message n’est supprimé : ceux qui n’avaient que cette étiquette vont dans Archivés.',
    deleteLabelConfirm: 'Supprimer',
    labelDeleted: (name: string) => `Étiquette « ${name} » supprimée`,
    send: 'Envoi',
    sendDelay: 'Annulation d’envoi',
    sendDelayDesc: 'Délai pour rappeler un message après l’envoi',
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
import { htmlToText, parseRecipients } from '../jmap/compose';
import { fromOf, type Identity, type IdentityPatch } from '../jmap/send';
import { t } from '../strings';
import { Avatar, colorFor } from './bits';
import { Icon } from './icons';
import { sanitizeEmailHtml } from './sanitize';

export const SECTIONS = [
  { id: 'profile', icon: 'user', group: 'account' },
  { id: 'compose', icon: 'signature', group: 'account' },
  { id: 'privacy', icon: 'lock', group: 'account' },
  { id: 'appearance', icon: 'sun', group: 'device' },
] as const;
```

par :

```tsx
import { htmlToText, parseRecipients } from '../jmap/compose';
import { fromOf, type Identity, type IdentityPatch } from '../jmap/send';
import { t } from '../strings';
import { Avatar, colorFor, PALETTE, type Label } from './bits';
import { Icon } from './icons';
import { sanitizeEmailHtml } from './sanitize';

export const SECTIONS = [
  { id: 'profile', icon: 'user', group: 'account' },
  { id: 'compose', icon: 'signature', group: 'account' },
  { id: 'labels', icon: 'tag', group: 'account' },
  { id: 'privacy', icon: 'lock', group: 'account' },
  { id: 'appearance', icon: 'sun', group: 'device' },
] as const;
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
  );
}

// Espace compte de Stalwart (mot de passe, validation en deux étapes) : adresse fournie par le frontal (/config.json).
function useAccountUrl() {
  const [url, setUrl] = useState<string | null>(null);
```

par :

```tsx
  );
}

export interface LabelOps {
  onCreate: (name: string, color: string) => void;
  onRename: (id: string, name: string) => Promise<boolean>;
  onRecolor: (id: string, color: string) => void;
  onDelete: (label: Label) => void;
}

function Swatches({ value, label, onPick }: { value: string; label: (c: string) => string; onPick: (c: string) => void }) {
  return (
    <div className="swatches">
      {PALETTE.map((c) => (
        <button key={c} type="button" className={'sw' + (value === c ? ' on' : '')} style={{ background: c }} aria-label={label(c)} aria-pressed={value === c} onClick={() => onPick(c)} />
      ))}
    </div>
  );
}

// Ligne d'étiquette (portage de SetLabelRow) : couleur, nom renommé en quittant le champ, suppression confirmée.
function LabelRow({ label, ops }: { label: Label; ops: LabelOps }) {
  const [name, setName] = useState(label.name);
  const [colors, setColors] = useState(false);
  useEffect(() => setName(label.name), [label.name]);
  const commit = async () => {
    const n = name.trim();
    if (!n || n === label.name || !(await ops.onRename(label.id, n))) setName(label.name);
  };
  return (
    <div className="set-label-row">
      <div className="set-label-color">
        <button type="button" className="set-label-dot" style={{ background: label.color }} aria-label={t.settings.labelColor(label.name)} aria-expanded={colors} onClick={() => setColors((o) => !o)} />
        {colors && (
          <>
            <div className="menu-scrim" onClick={() => setColors(false)} />
            <div className="popover" style={{ top: '100%', left: 0, marginTop: 6, minWidth: 0, zIndex: 60, padding: 6 }}>
              <Swatches
                value={label.color}
                label={t.labels.color}
                onPick={(c) => {
                  ops.onRecolor(label.id, c);
                  setColors(false);
                }}
              />
            </div>
          </>
        )}
      </div>
      <input
        className="set-label-name"
        aria-label={t.settings.labelRename(label.name)}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            e.stopPropagation();
            setName(label.name);
            e.currentTarget.blur();
          }
        }}
      />
      <button type="button" className="icon-btn sm set-label-del" aria-label={t.settings.labelDelete(label.name)} onClick={() => ops.onDelete(label)}>
        <Icon name="trash2" size={16} />
      </button>
    </div>
  );
}

function Labels({ labels, ops }: { labels: Label[]; ops: LabelOps }) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState(PALETTE[0]);
  const close = () => {
    setCreating(false);
    setName('');
  };
  const submit = () => {
    if (!name.trim()) return;
    ops.onCreate(name.trim(), color);
    close();
  };
  return (
    <Card title={t.settings.labelsCount(labels.length)} last>
      <div className="set-labels">
        {!labels.length && <div className="set-empty">{t.settings.labelsEmpty}</div>}
        {labels.map((l) => (
          <LabelRow key={l.id} label={l} ops={ops} />
        ))}
      </div>
      {creating ? (
        <div className="set-label-create">
          <span className="set-label-dot" style={{ background: color }} />
          <input
            autoFocus
            className="set-label-name"
            aria-label={t.settings.labelName}
            placeholder={t.settings.labelName}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit();
              if (e.key === 'Escape') {
                e.stopPropagation();
                close();
              }
            }}
          />
          <div className="set-label-palette">
            <Swatches value={color} label={t.labels.color} onPick={setColor} />
          </div>
          <button type="button" className="btn-primary" style={{ height: 32, fontSize: 12.5 }} disabled={!name.trim()} onClick={submit}>
            {t.settings.labelCreate}
          </button>
          <button type="button" className="icon-btn sm" aria-label={t.settings.labelCancel} onClick={close}>
            <Icon name="x" size={16} />
          </button>
        </div>
      ) : (
        <button type="button" className="set-add" onClick={() => setCreating(true)}>
          <Icon name="plus" size={16} /> {t.settings.labelNew}
        </button>
      )}
    </Card>
  );
}

// Espace compte de Stalwart (mot de passe, validation en deux étapes) : adresse fournie par le frontal (/config.json).
function useAccountUrl() {
  const [url, setUrl] = useState<string | null>(null);
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
  email: string;
  identity: Identity | null;
  onSaveIdentity: Save;
  onToast: (msg: string) => void;
  theme: Theme;
  onTheme: (v: Theme) => void;
```

par :

```tsx
  email: string;
  identity: Identity | null;
  onSaveIdentity: Save;
  labels: Label[];
  labelOps: LabelOps;
  onToast: (msg: string) => void;
  theme: Theme;
  onTheme: (v: Theme) => void;
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
        return id ? <Profile key={id.id} identity={id} onSave={p.onSaveIdentity} onToast={p.onToast} /> : <Loading />;
      case 'compose':
        return id ? <Compose key={id.id} identity={id} onSave={p.onSaveIdentity} onToast={p.onToast} /> : <Loading />;
      case 'privacy':
        return <Privacy />;
      case 'appearance':
```

par :

```tsx
        return id ? <Profile key={id.id} identity={id} onSave={p.onSaveIdentity} onToast={p.onToast} /> : <Loading />;
      case 'compose':
        return id ? <Compose key={id.id} identity={id} onSave={p.onSaveIdentity} onToast={p.onToast} /> : <Loading />;
      case 'labels':
        return <Labels labels={p.labels} ops={p.labelOps} />;
      case 'privacy':
        return <Privacy />;
      case 'appearance':
```


- [ ] **Step 4: Lancer les tests et vérifier qu'ils passent**

Run: `cd web && npx vitest run src/jmap/store.test.ts`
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
git commit -m "feat(web): réglages des étiquettes (renommer, recolorer, supprimer sans perte, créer)"
```


### Task 5: Notifications à l'arrivée d'un message

**Files:**
- Create: `web/src/app/notify.ts`
- Modify: `web/src/jmap/store.ts`, `web/src/app/useToast.ts`, `web/src/app/MailApp.tsx`, `web/src/ui/Settings.tsx`, `web/src/strings.ts`
- Test: `web/src/jmap/store.test.ts`, `web/src/app/notify.test.ts`, `web/e2e/push.spec.ts`

**Interfaces:**
- Consumes : `getPrefs`, `setPrefs`, `usePrefs` (tâche 2) ; `Settings`, `Card`, `Row`, `Switch` ; `nameOf`.
- Produces : `NewMail {id, threadId, from, subject}` et `store.onNewMail(listener) → unsubscribe` (emails créés depuis le dernier état, non lus, en réception, hors brouillons ; au plus 50 relus) ; `summary(list)`, `canNotify()`, `systemNotify(list, onOpen)`, `chime()` (`app/notify.ts`) ; `useToast().offer(msg, action?)` (affiche seulement si aucun toast n'est visible) ; section `notifications`.


- [ ] **Step 1: Tests (rouges)**

Dans `web/e2e/push.spec.ts`, remplacer :

```ts
  await expect(messages(page).getByText(subject)).toBeVisible({ timeout: 15_000 });
});

test('après un redémarrage de Stalwart, le push reprend et rattrape', async ({ page }) => {
  test.setTimeout(180_000); // restart bloquant (≤ 60 s) + reprise SMTP (≤ 60 s) + push (≤ 60 s)
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
```

par :

```ts
  await expect(messages(page).getByText(subject)).toBeVisible({ timeout: 15_000 });
});

test('arrivée : toast « Nouveau message » qui ouvre la conversation ; notifications système activables', async ({ page }) => {
  // Chromium sans interface refuse les notifications : API simulée, autorisation accordée à la demande.
  await page.addInitScript(() => {
    class FakeNotification {
      static permission: NotificationPermission = 'default';
      static requestPermission = async () => (FakeNotification.permission = 'granted');
    }
    Object.defineProperty(window, 'Notification', { value: FakeNotification });
  });
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  // Liste chargée avant l'envoi : un message déjà présent au chargement n'est pas une « arrivée ».
  await expect(messages(page).getByRole('option').first()).toBeVisible();
  const subject = `arrivée ${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), subject);
  const toast = page.getByRole('status');
  await expect(toast.getByText(`Nouveau message — ${env('E2E_ALICE_EMAIL')}`)).toBeVisible({ timeout: 15_000 });
  await toast.getByRole('button', { name: 'Ouvrir' }).click();
  await expect(page.getByRole('heading', { name: subject })).toBeVisible();

  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('navigation', { name: 'Réglages' }).getByRole('button', { name: /Notifications/ }).click();
  const sw = page.getByRole('switch', { name: 'Notifications système' });
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('stalmail.prefs')!).notify)).toBe(true);
});

test('après un redémarrage de Stalwart, le push reprend et rattrape', async ({ page }) => {
  test.setTimeout(180_000); // restart bloquant (≤ 60 s) + reprise SMTP (≤ 60 s) + push (≤ 60 s)
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
```

Créer `web/src/app/notify.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { summary } from './notify';

const mail = (name: string | null, subject: string | null, n = 1) => ({ id: `e${n}`, threadId: `t${n}`, from: name === null ? null : [{ name, email: `${name}@x.fr` }], subject });

describe('résumé des arrivées', () => {
  it('un message : expéditeur et objet ; plusieurs : nombre et premiers expéditeurs', () => {
    expect(summary([mail('Bob', 'Devis')])).toEqual({ title: 'Nouveau message — Bob', body: 'Devis' });
    expect(summary([mail(null, null)])).toEqual({ title: 'Nouveau message — expéditeur inconnu', body: '(sans objet)' });
    expect(summary([mail('Bob', 'a', 1), mail('Chloé', 'b', 2), mail('Dan', 'c', 3), mail('Eve', 'd', 4)])).toEqual({ title: '4 nouveaux messages', body: 'Bob, Chloé, Dan' });
  });
});
```

Dans `web/src/jmap/store.test.ts`, remplacer :

```ts
  let version = 1;
  let fail = false;
  let gate: Promise<void> | null = null;
  const inBox = (box: string) => [...db.values()].filter((e) => e.mailboxIds[box]).map((e) => e.id);
  const threadOf = (tid: string) => [...db.values()].filter((e) => e.threadId === tid).map((e) => e.id);
  const h: Record<string, (a: Args, id: string) => Res> = {
```

par :

```ts
  let version = 1;
  let fail = false;
  let gate: Promise<void> | null = null;
  let created: string[] = [];
  const inBox = (box: string) => [...db.values()].filter((e) => e.mailboxIds[box]).map((e) => e.id);
  const threadOf = (tid: string) => [...db.values()].filter((e) => e.threadId === tid).map((e) => e.id);
  const h: Record<string, (a: Args, id: string) => Res> = {
```

Dans `web/src/jmap/store.test.ts`, remplacer :

```ts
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
```

par :

```ts
      return { updated: Object.fromEntries(Object.keys(update).map((k) => [k, null])), destroyed: a.destroy ?? [] };
    },
    'Mailbox/changes': () => noChange('M1'),
    'Email/changes': (a) => (a.sinceState === `E${version}` ? noChange(a.sinceState) : { ...noChange(`E${version}`), updated: ['x'], created: created.splice(0) }),
  };
  return {
    db,
    h,
    calls: (m: string) => log.filter((l) => l.method === m),
    bump: () => void version++,
    // Message livré par le serveur (signalé comme créé au prochain Email/changes).
    arrive(e: Item) {
      db.set(e.id, e);
      created.push(e.id);
      version++;
    },
    setFail: (on: boolean) => void (fail = on),
    hold() {
      let open!: () => void;
```

Dans `web/src/jmap/store.test.ts`, remplacer :

```ts
}
const threads = (s: ReturnType<typeof createStore>) => s.getState().list!.items.map((i) => i.threadId);

describe('étiquettes (réglages)', () => {
  it('renommer : Mailbox/set puis boîtes relues ; nom déjà pris → erreur', async () => {
    const srv = fakeServer([item(1)]);
```

par :

```ts
}
const threads = (s: ReturnType<typeof createStore>) => s.getState().list!.items.map((i) => i.threadId);

describe('nouveaux messages (notifications)', () => {
  it('signalés après synchronisation : seulement ceux arrivés non lus en réception', async () => {
    const srv = fakeServer([item(1)]);
    const s = await ready(srv);
    const seen: string[][] = [];
    const off = s.onNewMail((list) => seen.push(list.map((e) => e.id)));
    srv.arrive(item(2, { subject: 'Bonjour' }));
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
});

describe('étiquettes (réglages)', () => {
  it('renommer : Mailbox/set puis boîtes relues ; nom déjà pris → erreur', async () => {
    const srv = fakeServer([item(1)]);
```


- [ ] **Step 2: Lancer les tests et vérifier qu'ils échouent**

Run: `cd web && npx vitest run src/jmap/store.test.ts src/app/notify.test.ts`
Expected: FAIL — `onNewMail` absent ; module `./notify` introuvable.


- [ ] **Step 3: Implémentation**

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
import { Sidebar } from '../ui/Sidebar';
import { isMove, toastFor, viewActions } from './actions';
import { labelsOf, loadLabelColors, saveLabelColor } from './labels';
import { applyAppearance, usePrefs } from './prefs';
import { navigate, useRoute, withThread, type Route } from './route';
import { applyTheme, getTheme, type Theme } from './theme';
import { useMailView } from './useMailView';
```

par :

```tsx
import { Sidebar } from '../ui/Sidebar';
import { isMove, toastFor, viewActions } from './actions';
import { labelsOf, loadLabelColors, saveLabelColor } from './labels';
import { chime, summary, systemNotify } from './notify';
import { applyAppearance, getPrefs, usePrefs } from './prefs';
import { navigate, useRoute, withThread, type Route } from './route';
import { applyTheme, getTheme, type Theme } from './theme';
import { useMailView } from './useMailView';
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
  const [rowMenu, setRowMenu] = useState<{ threadId: string; at: Point } | null>(null);
  const [boot, setBoot] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const { toast, show, dismiss } = useToast();
  const [compose, setCompose] = useState<{ key: number; init: ComposeInit } | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const identityLoad = useRef<Promise<Identity | null> | null>(null);
```

par :

```tsx
  const [rowMenu, setRowMenu] = useState<{ threadId: string; at: Point } | null>(null);
  const [boot, setBoot] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const { toast, show, offer, dismiss } = useToast();
  const [compose, setCompose] = useState<{ key: number; init: ComposeInit } | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const identityLoad = useRef<Promise<Identity | null> | null>(null);
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
    };
  }, [store, client, boot]);

  const params = useMemo<ListParams | null>(() => (view ? { view, chip: mv.chip, date: mv.date, sort: mv.sort } : null), [viewKey, mv.chip, mv.date, mv.sort]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
```

par :

```tsx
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

  useEffect(() => {
```

Créer `web/src/app/notify.ts` :

```ts
// Arrivée de messages (spec §7.4 Notifications) : toast « Nouveau message », notification système quand
// l'onglet est en arrière-plan, son discret. Rien ne part vers l'extérieur (son synthétisé, pas de fichier).
import type { NewMail } from '../jmap/store';
import { t } from '../strings';
import { nameOf } from '../ui/bits';

export function summary(list: NewMail[]): { title: string; body: string } {
  if (list.length === 1) return { title: t.notify.one(nameOf(list[0].from?.[0]) || t.notify.unknown), body: list[0].subject || t.list.noSubject };
  return { title: t.notify.many(list.length), body: list.map((e) => nameOf(e.from?.[0])).filter(Boolean).slice(0, 3).join(', ') };
}

export const canNotify = () => typeof Notification !== 'undefined';

// Notification système : seulement si autorisée et si l'onglet n'est pas au premier plan (sinon le toast suffit).
export function systemNotify(list: NewMail[], onOpen: (threadId?: string) => void) {
  if (!canNotify() || Notification.permission !== 'granted' || document.visibilityState === 'visible') return;
  const { title, body } = summary(list);
  const n = new Notification(title, { body, tag: list.length === 1 ? list[0].threadId : 'stalmail-new' });
  n.onclick = () => {
    window.focus();
    onOpen(list.length === 1 ? list[0].threadId : undefined);
    n.close();
  };
}

let audio: AudioContext | null = null;
export function chime() {
  try {
    audio ??= new AudioContext();
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(880, audio.currentTime);
    o.frequency.exponentialRampToValueAtTime(660, audio.currentTime + 0.18);
    g.gain.setValueAtTime(0.0001, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.12, audio.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.3);
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + 0.32);
  } catch {
    // audio indisponible (politique d'autoplay, navigateur) : silence
  }
}
```

Dans `web/src/app/useToast.ts`, remplacer :

```ts

export function useToast() {
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dismiss = useCallback(() => {
    clearTimeout(timer.current);
    setToast(null);
  }, []);
  const show = useCallback((msg: string, action?: ToastAction, ms?: number) => {
    clearTimeout(timer.current);
    setToast({ msg, action });
    timer.current = setTimeout(() => setToast(null), ms ?? (action ? 6000 : 3600));
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { toast, show, dismiss };
}
```

par :

```ts

export function useToast() {
  const [toast, setToast] = useState<Toast | null>(null);
  const current = useRef<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const put = useCallback((next: Toast | null) => {
    current.current = next;
    setToast(next);
  }, []);
  const dismiss = useCallback(() => {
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
}
```

Dans `web/src/jmap/store.ts`, remplacer :

```ts
  setResult,
  threadCalls,
  type Action,
  type EmailState,
  type FullEmail,
  type ListItem,
```

par :

```ts
  setResult,
  threadCalls,
  type Action,
  type Address,
  type EmailState,
  type FullEmail,
  type ListItem,
```

Dans `web/src/jmap/store.ts`, remplacer :

```ts
export interface ThreadState { id: string; emails: FullEmail[]; status: 'loading' | 'ready' | 'error' }
export interface StoreState { status: 'idle' | 'loading' | 'ready' | 'error'; error?: string; mailboxes: Mailbox[]; list: ListState | null; thread: ThreadState | null }
export type Undo = () => Promise<void>;
interface Changes { newState: string; created: string[]; updated: string[]; destroyed: string[]; hasMoreChanges: boolean }

export type Store = ReturnType<typeof createStore>;
```

par :

```ts
export interface ThreadState { id: string; emails: FullEmail[]; status: 'loading' | 'ready' | 'error' }
export interface StoreState { status: 'idle' | 'loading' | 'ready' | 'error'; error?: string; mailboxes: Mailbox[]; list: ListState | null; thread: ThreadState | null }
export type Undo = () => Promise<void>;
export interface NewMail { id: string; threadId: string; from: Address[] | null; subject: string | null }
const ANNOUNCE_MAX = 50; // après une longue coupure, on n'énumère pas des centaines d'arrivées
interface Changes { newState: string; created: string[]; updated: string[]; destroyed: string[]; hasMoreChanges: boolean }

export type Store = ReturnType<typeof createStore>;
```

Dans `web/src/jmap/store.ts`, remplacer :

```ts
export function createStore(client: Pick<Client, 'request'>) {
  let state: StoreState = { status: 'idle', mailboxes: [], list: null, thread: null };
  const listeners = new Set<() => void>();
  const cache = new Map<string, ListState>();
  const states: { Mailbox?: string; Email?: string } = {};
  let gen = 0; // incrémenté par reset() : les réponses d'une session précédente sont ignorées
```

par :

```ts
export function createStore(client: Pick<Client, 'request'>) {
  let state: StoreState = { status: 'idle', mailboxes: [], list: null, thread: null };
  const listeners = new Set<() => void>();
  const newMail = new Set<(list: NewMail[]) => void>();
  const cache = new Map<string, ListState>();
  const states: { Mailbox?: string; Email?: string } = {};
  let gen = 0; // incrémenté par reset() : les réponses d'une session précédente sont ignorées
```

Dans `web/src/jmap/store.ts`, remplacer :

```ts
    void sync();
  }

  async function syncOnce() {
    if (!states.Mailbox) return load();
    if (pending > 0) return; // reprise à la fin de l'action (finally → sync)
```

par :

```ts
    void sync();
  }

  // Arrivées (spec §7.4 Notifications) : emails créés depuis le dernier état, non lus, en réception.
  async function announce(ids: string[]) {
    const inbox = roles().inbox;
    if (!inbox || !newMail.size) return;
    try {
      const r = await client.request([['Email/get', { ids: ids.slice(-ANNOUNCE_MAX), properties: ['id', 'threadId', 'from', 'subject', 'mailboxIds', 'keywords'] }, 'n']]);
      const list = result<{ list: (NewMail & EmailState)[] }>(r, 'n').list.filter((e) => e.mailboxIds[inbox] && !e.keywords.$seen && !e.keywords.$draft);
      if (list.length) newMail.forEach((l) => l(list.map(({ id, threadId, from, subject }) => ({ id, threadId, from, subject }))));
    } catch {
      // annonce perdue : la liste, elle, est à jour
    }
  }

  async function syncOnce() {
    if (!states.Mailbox) return load();
    if (pending > 0) return; // reprise à la fin de l'action (finally → sync)
```

Dans `web/src/jmap/store.ts`, remplacer :

```ts
      // États avancés seulement une fois les rechargements réussis : sinon le prochain sync rejoue la différence.
      states.Mailbox = mailboxState;
      if (ec && ok) states.Email = ec.newState;
      if (ok && (mc.hasMoreChanges || ec?.hasMoreChanges)) again = true; // sinon : boucle serrée tant que les rechargements échouent
    } catch (e) {
      if (g !== gen) return;
```

par :

```ts
      // États avancés seulement une fois les rechargements réussis : sinon le prochain sync rejoue la différence.
      states.Mailbox = mailboxState;
      if (ec && ok) states.Email = ec.newState;
      if (ec && ok && ec.created.length) void announce(ec.created);
      if (ok && (mc.hasMoreChanges || ec?.hasMoreChanges)) again = true; // sinon : boucle serrée tant que les rechargements échouent
    } catch (e) {
      if (g !== gen) return;
```

Dans `web/src/jmap/store.ts`, remplacer :

```ts
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    load,
    showList,
    retryList,
```

par :

```ts
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    onNewMail(listener: (list: NewMail[]) => void) {
      newMail.add(listener);
      return () => void newMail.delete(listener);
    },
    load,
    showList,
    retryList,
```

Dans `web/src/strings.ts`, remplacer :

```ts
    settings: 'Réglages',
    help: 'Aide et raccourcis',
  },
  help: {
    title: 'Aide et raccourcis',
    close: 'Fermer l’aide',
```

par :

```ts
    settings: 'Réglages',
    help: 'Aide et raccourcis',
  },
  notify: {
    one: (who: string) => `Nouveau message — ${who}`,
    many: (n: number) => `${n} nouveaux messages`,
    unknown: 'expéditeur inconnu',
    open: 'Ouvrir',
    see: 'Voir',
  },
  help: {
    title: 'Aide et raccourcis',
    close: 'Fermer l’aide',
```

Dans `web/src/strings.ts`, remplacer :

```ts
    sendDelay: 'Annulation d’envoi',
    sendDelayDesc: 'Délai pour rappeler un message après l’envoi',
    delays: { 0: 'Désactivée', 10: '10 s', 30: '30 s' } as Record<number, string>,
    privacy: 'Confidentialité',
    blockImages: 'Bloquer les images distantes',
    blockImagesDesc: 'Empêche le pistage à l’ouverture des messages ; « Afficher les images » reste possible message par message',
```

par :

```ts
    sendDelay: 'Annulation d’envoi',
    sendDelayDesc: 'Délai pour rappeler un message après l’envoi',
    delays: { 0: 'Désactivée', 10: '10 s', 30: '30 s' } as Record<number, string>,
    device: 'Sur cet appareil',
    notifySystem: 'Notifications système',
    notifySystemDesc: 'Une alerte quand un message arrive et que stalmail n’est pas au premier plan',
    notifyDenied: 'Notifications refusées par le navigateur : autorisez-les dans les réglages du site.',
    notifyUnsupported: 'Ce navigateur ne propose pas de notifications.',
    sound: 'Son à l’arrivée d’un message',
    iosNote: 'Sur iPhone et iPad, les notifications demandent d’ajouter stalmail à l’écran d’accueil (Partager → Sur l’écran d’accueil).',
    privacy: 'Confidentialité',
    blockImages: 'Bloquer les images distantes',
    blockImagesDesc: 'Empêche le pistage à l’ouverture des messages ; « Afficher les images » reste possible message par message',
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
// Réglages (spec §7.4 ; portage de design/mail-settings.jsx) : catégories à gauche, panneau à droite,
// sur mobile liste puis panneau (« drill »). Compte : stocké sur le serveur ; appareil : localStorage.
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { ACCENTS, DENSITIES, LIST_WIDTH, setPrefs, usePrefs } from '../app/prefs';
import type { Theme } from '../app/theme';
import { sendDelay, setSendDelay } from '../app/useSend';
```

par :

```tsx
// Réglages (spec §7.4 ; portage de design/mail-settings.jsx) : catégories à gauche, panneau à droite,
// sur mobile liste puis panneau (« drill »). Compte : stocké sur le serveur ; appareil : localStorage.
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { canNotify } from '../app/notify';
import { ACCENTS, DENSITIES, LIST_WIDTH, setPrefs, usePrefs } from '../app/prefs';
import type { Theme } from '../app/theme';
import { sendDelay, setSendDelay } from '../app/useSend';
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
  { id: 'labels', icon: 'tag', group: 'account' },
  { id: 'privacy', icon: 'lock', group: 'account' },
  { id: 'appearance', icon: 'sun', group: 'device' },
] as const;
export type Section = (typeof SECTIONS)[number]['id'];
export const sectionOf = (s: string): Section => SECTIONS.find((x) => x.id === s)?.id ?? SECTIONS[0].id;
```

par :

```tsx
  { id: 'labels', icon: 'tag', group: 'account' },
  { id: 'privacy', icon: 'lock', group: 'account' },
  { id: 'appearance', icon: 'sun', group: 'device' },
  { id: 'notifications', icon: 'bell', group: 'device' },
] as const;
export type Section = (typeof SECTIONS)[number]['id'];
export const sectionOf = (s: string): Section => SECTIONS.find((x) => x.id === s)?.id ?? SECTIONS[0].id;
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
  );
}

// Espace compte de Stalwart (mot de passe, validation en deux étapes) : adresse fournie par le frontal (/config.json).
function useAccountUrl() {
  const [url, setUrl] = useState<string | null>(null);
```

par :

```tsx
  );
}

// L'autorisation du navigateur est demandée au moment d'activer (geste de l'utilisateur, exigé par Safari).
function Notifications({ onToast }: { onToast: (msg: string) => void }) {
  const p = usePrefs();
  const supported = canNotify();
  const toggle = async (on: boolean) => {
    if (!on) return setPrefs({ notify: false });
    const perm = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
    if (perm === 'granted') setPrefs({ notify: true });
    else onToast(t.settings.notifyDenied);
  };
  return (
    <>
      <Card title={t.settings.device} last>
        <Row title={t.settings.notifySystem} desc={supported ? t.settings.notifySystemDesc : t.settings.notifyUnsupported}>
          {supported && <Switch label={t.settings.notifySystem} on={p.notify && Notification.permission === 'granted'} onChange={(v) => void toggle(v)} />}
        </Row>
        <Row title={t.settings.sound}>
          <Switch label={t.settings.sound} on={p.sound} onChange={(sound) => setPrefs({ sound })} />
        </Row>
      </Card>
      <div className="set-note">
        <Icon name="bell" size={16} />
        <span>{t.settings.iosNote}</span>
      </div>
    </>
  );
}

// Espace compte de Stalwart (mot de passe, validation en deux étapes) : adresse fournie par le frontal (/config.json).
function useAccountUrl() {
  const [url, setUrl] = useState<string | null>(null);
```

Dans `web/src/ui/Settings.tsx`, remplacer :

```tsx
        return <Privacy />;
      case 'appearance':
        return <Appearance theme={p.theme} onTheme={p.onTheme} />;
    }
  };
  return (
```

par :

```tsx
        return <Privacy />;
      case 'appearance':
        return <Appearance theme={p.theme} onTheme={p.onTheme} />;
      case 'notifications':
        return <Notifications onToast={p.onToast} />;
    }
  };
  return (
```


- [ ] **Step 4: Lancer les tests et vérifier qu'ils passent**

Run: `cd web && npx vitest run src/jmap/store.test.ts src/app/notify.test.ts`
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
git commit -m "feat(web): notifications à l'arrivée d'un message (toast, système, son)"
```


### Task 6: Sélecteur de comptes (comptes de groupe, boîtes partagées)

**Files:**
- Create: `web/src/app/account.ts`, `web/e2e/shared.spec.ts`
- Modify: `web/src/jmap/client.ts`, `web/src/app/MailApp.tsx`, `web/src/app/App.tsx`, `web/src/main.tsx`, `web/src/ui/Sidebar.tsx`, `web/src/strings.ts`, `tests/e2e-web.sh`
- Test: `web/src/jmap/client.test.ts`

**Interfaces:**
- Consumes : `store.reset`, `store.load`, `startPush` ; `loadIdentities`, `pickIdentity` ; `JmapError`.
- Produces : `JmapAccount {id, name, isPersonal}` ; `JmapSession` gagne `primaryAccountId`, `accounts` (comptes ayant la capacité mail, principal d'abord) ; `client.setAccount(id)` (compte choisi absent de la session → principal) ; `restoreAccount(client)`, `rememberAccount(id | null)` (`app/account.ts`) ; `Sidebar` gagne `accounts`, `accountId`, `onSwitchAccount` ; dans `MailApp` : `switchAccount(a)`, `canSend`, relève de 60 s hors compte personnel, ouverture de la première boîte sans réception, chargement d'identité ignoré s'il a été lancé avant un changement de compte ; groupe de test `equipe@example.test` (alice membre).


- [ ] **Step 1: Tests (rouges)**

Dans `tests/e2e-web.sh`, remplacer :

```bash
    jq -cn "[[\"x:Account/set\",{create:{t:{\"@type\":\"User\",name:\"totp\",domainId:env.D,
      credentials:{\"0\":{\"@type\":\"Password\",secret:\"totp-e2e-password\",otpAuth:env.O}}}}},\"c\"]]" | stalwart_api >/dev/null'

# La suite dépasse 25 messages par heure d'example.test vers alice : limite par défaut de Stalwart désactivée pour
# l'installation de test seulement (prise en compte au redémarrage). Le produit garde la valeur par défaut.
bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; API_AUTH=$STALWART_ADMIN
```

par :

```bash
    jq -cn "[[\"x:Account/set\",{create:{t:{\"@type\":\"User\",name:\"totp\",domainId:env.D,
      credentials:{\"0\":{\"@type\":\"Password\",secret:\"totp-e2e-password\",otpAuth:env.O}}}}},\"c\"]]" | stalwart_api >/dev/null'

# Compte de groupe « equipe » dont alice est membre : boîte partagée du sélecteur de comptes (plan 4c).
bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; API_AUTH=$STALWART_ADMIN
  did=$(jq -cn --arg n "$MAIL_DOMAIN" "[[\"x:Domain/query\",{filter:{name:\$n}},\"q\"]]" | stalwart_api | jq -r ".methodResponses[0][1].ids[0]")
  gid=$(D=$did jq -cn "[[\"x:Account/set\",{create:{g:{\"@type\":\"Group\",name:\"equipe\",domainId:env.D,roles:{\"@type\":\"Default\"},permissions:{\"@type\":\"Inherit\"},quotas:{},aliases:{}}}},\"c\"]]" \
    | stalwart_api | jq -r ".methodResponses[0][1].created.g.id")
  aid=$(jq -cn "[[\"x:Account/query\",{filter:{name:\"alice\"}},\"q\"]]" | stalwart_api | jq -r ".methodResponses[0][1].ids[0]")
  A=$aid G=$gid jq -cn "[[\"x:Account/set\",{update:{(env.A):{memberGroupIds:{(env.G):true}}}},\"u\"]]" | stalwart_api | jq -e ".methodResponses[0][1].updated" >/dev/null'

# La suite dépasse 25 messages par heure d'example.test vers alice : limite par défaut de Stalwart désactivée pour
# l'installation de test seulement (prise en compte au redémarrage). Le produit garde la valeur par défaut.
bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; API_AUTH=$STALWART_ADMIN
```

Créer `web/e2e/shared.spec.ts` :

```ts
import { expect, test } from '@playwright/test';
import { env, expectInbox, jmap, row, sendMail, signIn } from './helpers';

const GROUP = 'equipe@example.test';

test('compte de groupe : bascule, arrivée en direct, envoi au nom du groupe, gardé au rechargement, retour au compte personnel', async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await page.evaluate(() => localStorage.setItem('stalmail.sendDelay', '0'));
  const account = page.getByRole('button', { name: 'Menu du compte' });

  await account.click();
  await page.getByRole('button', { name: `Passer au compte ${GROUP}` }).click();
  await expect(page.getByRole('status').getByText(`Compte actif : ${GROUP}`)).toBeVisible();
  await expect(account).toContainText(GROUP);
  await expectInbox(page);

  const inbound = `groupe ${Date.now()}`;
  sendMail(GROUP, inbound);
  await expect(row(page, inbound)).toBeVisible({ timeout: 20_000 }); // push : les groupes sont sur le flux

  const outbound = `depuis le groupe ${Date.now()}`;
  await page.getByRole('button', { name: 'Nouveau message' }).first().click();
  const c = page.getByRole('dialog', { name: 'Rédaction' });
  await c.getByLabel('À', { exact: true }).fill(env('E2E_ALICE_EMAIL'));
  await c.getByLabel('Objet').fill(outbound);
  await c.getByRole('textbox', { name: 'Corps du message' }).fill('Bonjour de l’équipe');
  await c.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByRole('status').getByText('Message envoyé')).toBeVisible();
  // Reçu dans le compte personnel d'alice, expédié par l'adresse du groupe.
  await expect
    .poll(async () => {
      const r = await jmap([
        ['Email/query', { filter: { subject: outbound } }, 'q'],
        ['Email/get', { '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: ['from'] }, 'g'],
      ]);
      return r[1][1].list.map((e: { from: { email: string }[] }) => e.from[0].email);
    }, { timeout: 20_000 })
    .toContain(GROUP);

  await page.reload();
  await expect(account).toContainText(GROUP);
  await expect(row(page, inbound)).toBeVisible();

  await account.click();
  await page.getByRole('button', { name: `Passer au compte ${env('E2E_ALICE_EMAIL')}` }).click();
  await expect(account).toContainText(env('E2E_ALICE_EMAIL'));
  await expect(row(page, inbound)).toHaveCount(0);
});
```

Dans `web/src/jmap/client.test.ts`, remplacer :

```ts
  });
});

describe('request', () => {
  it('session sans compte mail : erreur explicite, rien en cache', async () => {
    const s = server(() => json({ ...SESSION, primaryAccounts: {} }));
```

par :

```ts
  });
});

describe('comptes partagés', () => {
  const MAIL = { 'urn:ietf:params:jmap:mail': {} };
  const SHARED = {
    ...SESSION,
    accounts: {
      acc1: { name: 'alice@a.fr', isPersonal: true, isReadOnly: false, accountCapabilities: MAIL },
      grp: { name: 'equipe@a.fr', isPersonal: false, isReadOnly: false, accountCapabilities: MAIL },
      cal: { name: 'agenda', isPersonal: false, isReadOnly: true, accountCapabilities: { 'urn:ietf:params:jmap:calendars': {} } },
    },
  };
  it('liste des comptes de courrier (compte principal d’abord) ; changer de compte change accountId des appels', async () => {
    const s = server((url) => (url.endsWith('/.well-known/jmap') ? json(SHARED) : json({ methodResponses: [] })));
    const c = createClient({ origin: ORIGIN, auth: authStub(['T', 'T', 'T', 'T']), fetch: s.fetch });
    await c.loadSession();
    expect(c.session()!.accounts).toEqual([
      { id: 'acc1', name: 'alice@a.fr', isPersonal: true },
      { id: 'grp', name: 'equipe@a.fr', isPersonal: false },
    ]);
    c.setAccount('grp');
    await c.request([['Mailbox/get', { ids: null }, 'm']]);
    const body = s.seen.at(-1)!.body as { methodCalls: Invocation[] };
    expect(body.methodCalls[0][1]).toMatchObject({ accountId: 'grp' });
    expect(c.session()!.primaryAccountId).toBe('acc1');
  });
  it('compte choisi absent de la session (accès retiré) : retour au compte principal', async () => {
    const s = server(() => json(SHARED));
    const c = createClient({ origin: ORIGIN, auth: authStub(['T']), fetch: s.fetch });
    c.setAccount('disparu');
    expect((await c.loadSession()).accountId).toBe('acc1');
  });
});

describe('request', () => {
  it('session sans compte mail : erreur explicite, rien en cache', async () => {
    const s = server(() => json({ ...SESSION, primaryAccounts: {} }));
```


- [ ] **Step 2: Lancer les tests et vérifier qu'ils échouent**

Run: `cd web && npx vitest run src/jmap/client.test.ts`
Expected: FAIL — `accounts` et `primaryAccountId` absents de la session ; `setAccount` absent.


- [ ] **Step 3: Implémentation**

Dans `web/src/app/App.tsx`, remplacer :

```tsx
import type { Auth } from '../jmap/auth';
import type { Client } from '../jmap/client';
import type { Store } from '../jmap/store';
import { Login } from '../ui/Login';
import { MailApp } from './MailApp';

```

par :

```tsx
import type { Auth } from '../jmap/auth';
import type { Client } from '../jmap/client';
import type { Store } from '../jmap/store';
import { rememberAccount } from './account';
import { Login } from '../ui/Login';
import { MailApp } from './MailApp';

```

Dans `web/src/app/App.tsx`, remplacer :

```tsx
    if (!authenticated) {
      client.reset();
      store.reset();
    }
  }, [authenticated, client, store]);
  return authenticated ? <MailApp client={client} store={store} onLogout={auth.logout} /> : <Login auth={auth} />;
```

par :

```tsx
    if (!authenticated) {
      client.reset();
      store.reset();
      rememberAccount(null);
    }
  }, [authenticated, client, store]);
  return authenticated ? <MailApp client={client} store={store} onLogout={auth.logout} /> : <Login auth={auth} />;
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
// Application de messagerie (spec §7) : route ↔ store, push, actions optimistes avec annulation, modales, toasts.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Client } from '../jmap/client';
import { emailInit, type ComposeInit } from '../jmap/compose';
import { rolesOf, type Action, type ListItem, type ListParams, type View } from '../jmap/mail';
import { deleteDraft, fromOf, inliner, loadEmail, loadIdentities, pickIdentity, saveDraft, updateIdentity, type Identity, type IdentityPatch } from '../jmap/send';
```

par :

```tsx
// Application de messagerie (spec §7) : route ↔ store, push, actions optimistes avec annulation, modales, toasts.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { JmapError, type Client, type JmapAccount } from '../jmap/client';
import { emailInit, type ComposeInit } from '../jmap/compose';
import { rolesOf, type Action, type ListItem, type ListParams, type View } from '../jmap/mail';
import { deleteDraft, fromOf, inliner, loadEmail, loadIdentities, pickIdentity, saveDraft, updateIdentity, type Identity, type IdentityPatch } from '../jmap/send';
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
import { RowMenu } from '../ui/RowMenu';
import { Settings } from '../ui/Settings';
import { Sidebar } from '../ui/Sidebar';
import { isMove, toastFor, viewActions } from './actions';
import { labelsOf, loadLabelColors, saveLabelColor } from './labels';
import { chime, summary, systemNotify } from './notify';
```

par :

```tsx
import { RowMenu } from '../ui/RowMenu';
import { Settings } from '../ui/Settings';
import { Sidebar } from '../ui/Sidebar';
import { rememberAccount } from './account';
import { isMove, toastFor, viewActions } from './actions';
import { labelsOf, loadLabelColors, saveLabelColor } from './labels';
import { chime, summary, systemNotify } from './notify';
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
import { useShortcuts } from './useShortcuts';
import { useToast } from './useToast';

const viewOf = (r: Route): View | null =>
  r.name === 'folder' ? { kind: 'folder', folder: r.folder } : r.name === 'label' ? { kind: 'label', id: r.id } : r.name === 'search' ? { kind: 'search', q: r.q } : null;
const threadOf = (r: Route) => (r.name === 'folder' || r.name === 'label' || r.name === 'search' ? r.threadId : undefined);
```

par :

```tsx
import { useShortcuts } from './useShortcuts';
import { useToast } from './useToast';

const SHARED_POLL_MS = 60_000;

const viewOf = (r: Route): View | null =>
  r.name === 'folder' ? { kind: 'folder', folder: r.folder } : r.name === 'label' ? { kind: 'label', id: r.id } : r.name === 'search' ? { kind: 'search', q: r.q } : null;
const threadOf = (r: Route) => (r.name === 'folder' || r.name === 'label' || r.name === 'search' ? r.threadId : undefined);
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
  const { toast, show, offer, dismiss } = useToast();
  const [compose, setCompose] = useState<{ key: number; init: ComposeInit } | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const identityLoad = useRef<Promise<Identity | null> | null>(null);
  const composeOpen = useRef(false);
  composeOpen.current = !!compose;
  // Un seul éditeur à la fois ; false si refusé (l'appelant garde alors sa saisie).
  const openCompose = useCallback((init: ComposeInit) => {
    if (composeOpen.current) return show(t.compose.alreadyOpen), false;
    composeOpen.current = true;
    setCompose({ key: Date.now(), init });
    return true;
```

par :

```tsx
  const { toast, show, offer, dismiss } = useToast();
  const [compose, setCompose] = useState<{ key: number; init: ComposeInit } | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [canSend, setCanSend] = useState(true); // faux sur une boîte partagée sans identité d'envoi
  const canSendRef = useRef(true);
  canSendRef.current = canSend;
  const identityLoad = useRef<Promise<Identity | null> | null>(null);
  const composeOpen = useRef(false);
  composeOpen.current = !!compose;
  // Un seul éditeur à la fois ; false si refusé (l'appelant garde alors sa saisie).
  const openCompose = useCallback((init: ComposeInit) => {
    if (composeOpen.current) return show(t.compose.alreadyOpen), false;
    if (!canSendRef.current) return show(t.accounts.noSend), false;
    composeOpen.current = true;
    setCompose({ key: Date.now(), init });
    return true;
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
  const mv = useMailView(viewKey);
  const labels = useMemo(() => labelsOf(s.mailboxes, colors), [s.mailboxes, colors]);
  const acts = viewActions(route);
  const username = client.session()?.username ?? '';
  // Nom affiché : celui du profil s'il est renseigné, sinon la partie locale de l'adresse (écart n° 7 du plan 4a).
  const user = { email: username, name: (identity && fromOf(identity).name) || username.split('@')[0] };

  // Réglages et Aide occupent la place de la liste et du lecteur (spec §7.1 : /settings/:section, /help).
  const mode = route.name === 'settings' || route.name === 'help' ? route.name : null;
```

par :

```tsx
  const mv = useMailView(viewKey);
  const labels = useMemo(() => labelsOf(s.mailboxes, colors), [s.mailboxes, colors]);
  const acts = viewActions(route);
  const session = client.session();
  const username = session?.username ?? '';
  const account = session?.accounts.find((a) => a.id === session.accountId);
  const shared = !!session && session.accountId !== session.primaryAccountId;
  // Nom affiché : celui du profil s'il est renseigné, sinon la partie locale de l'adresse (écart n° 7 du plan 4a).
  const email = shared && account ? account.name : username;
  const user = { email, name: (identity && fromOf(identity).name) || email.split('@')[0] };

  // Réglages et Aide occupent la place de la liste et du lecteur (spec §7.1 : /settings/:section, /help).
  const mode = route.name === 'settings' || route.name === 'help' ? route.name : null;
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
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

```

par :

```tsx
  // Boîtes, puis push une fois la session connue (sans elle, l'URL d'évènements est vide).
  useEffect(() => {
    let push: { stop: () => void } | undefined;
    let poll: ReturnType<typeof setInterval> | undefined;
    let cancelled = false;
    void store.load().then(() => {
      if (cancelled || !client.session()) return;
      push = startPush({ url: () => client.session()?.eventSourceUrl ?? '', authed: client.authed, onChange: () => void store.sync() });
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

```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
  }, [s.status, threadId, store]);

  // Identité d'envoi : celle de l'adresse de connexion (écart n° 7) ; chargée une fois, attendue par l'éditeur si besoin.
  const ensureIdentity = useCallback(
    () =>
      (identityLoad.current ??= loadIdentities(client).then(
        (list) => {
          const i = pickIdentity(list, client.session()?.username ?? '');
          setIdentity(i);
          return i;
        },
        () => {
          identityLoad.current = null;
          return null;
        },
      )),
    [client],
  );
  useEffect(() => {
    if (s.status === 'ready') void ensureIdentity();
  }, [s.status, ensureIdentity]);

  // Profil et signature : enregistrés sur le serveur, l'identité locale suit (expéditeur, signature de l'éditeur).
  const saveIdentity = async (patch: IdentityPatch) => {
    const i = identity ?? (await ensureIdentity());
```

par :

```tsx
  }, [s.status, threadId, store]);

  // Identité d'envoi : celle de l'adresse de connexion (écart n° 7) ; chargée une fois, attendue par l'éditeur si besoin.
  // Un chargement lancé avant un changement de compte est ignoré à son retour (identité de l'ancien compte).
  const ensureIdentity = useCallback(() => {
    if (identityLoad.current) return identityLoad.current;
    const load: Promise<Identity | null> = loadIdentities(client).then(
      (list) => {
        if (identityLoad.current !== load) return null;
        const i = pickIdentity(list, client.session()?.username ?? '');
        setIdentity(i);
        setCanSend(!!i);
        return i;
      },
      (e) => {
        if (identityLoad.current !== load) return null;
        identityLoad.current = null;
        if (e instanceof JmapError && e.type === 'forbidden') setCanSend(false); // boîte partagée en lecture
        return null;
      },
    );
    identityLoad.current = load;
    return load;
  }, [client]);
  useEffect(() => {
    if (s.status === 'ready') void ensureIdentity();
  }, [s.status, ensureIdentity]);

  // Changer de compte (comptes de groupe, boîtes partagées) : tout est rechargé pour ce compte.
  const switchAccount = (a: JmapAccount) => {
    if (composeOpen.current) return show(t.compose.alreadyOpen);
    client.setAccount(a.id);
    rememberAccount(a.id);
    store.reset();
    identityLoad.current = null;
    setIdentity(null);
    setCanSend(true);
    navigate({ name: 'folder', folder: 'inbox' });
    setBoot((b) => b + 1);
    show(t.accounts.active(a.name));
  };

  // Boîte partagée sans réception (partage d'une seule boîte) : on ouvre la première boîte disponible.
  const noInbox = s.status === 'ready' && !rolesOf(s.mailboxes).inbox;
  useEffect(() => {
    if (noInbox && route.name === 'folder' && route.folder === 'inbox' && labels[0]) navigate({ name: 'label', id: labels[0].id }, { replace: true });
  }, [noInbox, route, labels]);

  // Profil et signature : enregistrés sur le serveur, l'identité locale suit (expéditeur, signature de l'éditeur).
  const saveIdentity = async (patch: IdentityPatch) => {
    const i = identity ?? (await ensureIdentity());
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
      <div className={'app' + (threadId ? ' reading' : '') + (touch ? ' touch' : '') + (navOpen ? ' nav-open' : '') + (mode ? ` ${mode}-mode` : '')}>
        <Sidebar
          user={user}
          mailboxes={s.mailboxes}
          labels={labels}
          route={route}
```

par :

```tsx
      <div className={'app' + (threadId ? ' reading' : '') + (touch ? ' touch' : '') + (navOpen ? ' nav-open' : '') + (mode ? ` ${mode}-mode` : '')}>
        <Sidebar
          user={user}
          accounts={session?.accounts ?? []}
          accountId={session?.accountId ?? ''}
          onSwitchAccount={(a) => {
            setNavOpen(false);
            switchAccount(a);
          }}
          mailboxes={s.mailboxes}
          labels={labels}
          route={route}
```

Dans `web/src/app/MailApp.tsx`, remplacer :

```tsx
        {route.name === 'settings' ? (
          <Settings
            section={route.section}
            email={username}
            identity={identity}
            onSaveIdentity={saveIdentity}
            labels={labels}
```

par :

```tsx
        {route.name === 'settings' ? (
          <Settings
            section={route.section}
            email={email}
            identity={identity}
            onSaveIdentity={saveIdentity}
            labels={labels}
```

Créer `web/src/app/account.ts` :

```ts
// Compte actif de cet onglet (sessionStorage) : repris au rechargement, oublié à la déconnexion.
import type { Client } from '../jmap/client';

const KEY = 'stalmail.account';

export function restoreAccount(client: Pick<Client, 'setAccount'>) {
  try {
    const id = sessionStorage.getItem(KEY);
    if (id) client.setAccount(id);
  } catch {
    // stockage indisponible : compte principal
  }
}

export function rememberAccount(id: string | null) {
  try {
    if (id) sessionStorage.setItem(KEY, id);
    else sessionStorage.removeItem(KEY);
  } catch {
    // stockage indisponible : compte gardé jusqu'au rechargement
  }
}
```

Dans `web/src/jmap/client.ts`, remplacer :

```ts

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
```

par :

```ts

export type Invocation = [string, Record<string, unknown>, string];

// Comptes de courrier accessibles (spec §6 : sélecteur de compte) : le sien, ceux des groupes, les boîtes partagées.
// isReadOnly n'est pas repris : Stalwart le laisse à false même en lecture seule (droits par boîte : myRights).
export interface JmapAccount { id: string; name: string; isPersonal: boolean }

export interface JmapSession {
  apiUrl: string;
  eventSourceUrl: string;
  downloadUrl: string;
  uploadUrl: string;
  maxSizeUpload: number;
  accountId: string; // compte actif : celui de tous les appels
  primaryAccountId: string;
  accounts: JmapAccount[];
  username: string;
}

const MAIL = 'urn:ietf:params:jmap:mail';
type RawAccount = { name?: string; isPersonal?: boolean; accountCapabilities?: Record<string, unknown> };

export class JmapError extends Error {
  constructor(public type: string, message = type) {
    super(message);
```

Dans `web/src/jmap/client.ts`, remplacer :

```ts
export function createClient(deps: { origin: string; auth: Pick<Auth, 'getAccessToken' | 'handleUnauthorized'>; fetch?: typeof fetch }) {
  const http = deps.fetch ?? fetch.bind(globalThis);
  let session: JmapSession | null = null;
  let gen = 0; // reset() invalide un chargement de session en cours

  async function authed(url: string, init: RequestInit = {}): Promise<Response> {
```

par :

```ts
export function createClient(deps: { origin: string; auth: Pick<Auth, 'getAccessToken' | 'handleUnauthorized'>; fetch?: typeof fetch }) {
  const http = deps.fetch ?? fetch.bind(globalThis);
  let session: JmapSession | null = null;
  let chosen: string | null = null; // compte choisi par l'utilisateur (sinon le principal)
  let gen = 0; // reset() invalide un chargement de session en cours

  async function authed(url: string, init: RequestInit = {}): Promise<Response> {
```

Dans `web/src/jmap/client.ts`, remplacer :

```ts
    const res = await authed(`${deps.origin}/.well-known/jmap`);
    if (!res.ok) throw new JmapError('session', `session HTTP ${res.status}`);
    const s = await res.json();
    const accountId = s.primaryAccounts?.['urn:ietf:params:jmap:mail'];
    if (typeof accountId !== 'string') throw new JmapError('session', 'session sans compte mail');
    const loaded: JmapSession = {
      apiUrl: localize(s.apiUrl, deps.origin),
      eventSourceUrl: localize(s.eventSourceUrl, deps.origin),
```

par :

```ts
    const res = await authed(`${deps.origin}/.well-known/jmap`);
    if (!res.ok) throw new JmapError('session', `session HTTP ${res.status}`);
    const s = await res.json();
    const primary = s.primaryAccounts?.[MAIL];
    if (typeof primary !== 'string') throw new JmapError('session', 'session sans compte mail');
    const accounts = Object.entries((s.accounts ?? {}) as Record<string, RawAccount>)
      .filter(([, a]) => a.accountCapabilities?.[MAIL])
      .map(([id, a]) => ({ id, name: a.name ?? id, isPersonal: !!a.isPersonal }))
      .sort((a, b) => Number(b.id === primary) - Number(a.id === primary));
    const accountId = chosen && accounts.some((a) => a.id === chosen) ? chosen : primary;
    const loaded: JmapSession = {
      apiUrl: localize(s.apiUrl, deps.origin),
      eventSourceUrl: localize(s.eventSourceUrl, deps.origin),
```

Dans `web/src/jmap/client.ts`, remplacer :

```ts
      uploadUrl: localize(s.uploadUrl, deps.origin),
      maxSizeUpload: Number(s.capabilities?.['urn:ietf:params:jmap:core']?.maxSizeUpload) || 50_000_000,
      accountId,
      username: s.username,
    };
    if (g === gen) session = loaded;
```

par :

```ts
      uploadUrl: localize(s.uploadUrl, deps.origin),
      maxSizeUpload: Number(s.capabilities?.['urn:ietf:params:jmap:core']?.maxSizeUpload) || 50_000_000,
      accountId,
      primaryAccountId: primary,
      accounts,
      username: s.username,
    };
    if (g === gen) session = loaded;
```

Dans `web/src/jmap/client.ts`, remplacer :

```ts
  }

  return { loadSession, request, authed, download, upload, session: () => session,
    reset() {
      gen++;
      session = null;
    },
  };
}
```

par :

```ts
  }

  return { loadSession, request, authed, download, upload, session: () => session,
    // Changer de compte : les appels suivants (requêtes, téléchargements, envois de fichiers) visent ce compte.
    setAccount(id: string) {
      chosen = id;
      if (session && session.accounts.some((a) => a.id === id)) session = { ...session, accountId: id };
    },
    reset() {
      gen++;
      session = null;
      chosen = null;
    },
  };
}
```

Dans `web/src/main.tsx`, remplacer :

```tsx
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { createAuth } from './jmap/auth';
import { createClient } from './jmap/client';
```

par :

```tsx
import { createRoot } from 'react-dom/client';
import { restoreAccount } from './app/account';
import { App } from './app/App';
import { createAuth } from './jmap/auth';
import { createClient } from './jmap/client';
```

Dans `web/src/main.tsx`, remplacer :

```tsx
const auth = createAuth({ origin });
const client = createClient({ origin, auth });
const store = createStore(client);
window.addEventListener('storage', (e) => auth.onStorage(e.key, e.newValue));

applyTheme(getTheme()); // avant l'attente : pas de thème erroné pendant le renouvellement
```

par :

```tsx
const auth = createAuth({ origin });
const client = createClient({ origin, auth });
const store = createStore(client);
restoreAccount(client);
window.addEventListener('storage', (e) => auth.onStorage(e.key, e.newValue));

applyTheme(getTheme()); // avant l'attente : pas de thème erroné pendant le renouvellement
```

Dans `web/src/strings.ts`, remplacer :

```ts
    settings: 'Réglages',
    help: 'Aide et raccourcis',
  },
  notify: {
    one: (who: string) => `Nouveau message — ${who}`,
    many: (n: number) => `${n} nouveaux messages`,
```

par :

```ts
    settings: 'Réglages',
    help: 'Aide et raccourcis',
  },
  accounts: {
    active: (name: string) => `Compte actif : ${name}`,
    switchTo: (name: string) => `Passer au compte ${name}`,
    shared: 'Partagé',
    noSend: 'Ce compte partagé ne permet pas d’envoyer de message.',
  },
  notify: {
    one: (who: string) => `Nouveau message — ${who}`,
    many: (n: number) => `${n} nouveaux messages`,
```

Dans `web/src/ui/Sidebar.tsx`, remplacer :

```tsx
import { FOLDERS, type Folder, type Route } from '../app/route';
import type { Theme } from '../app/theme';
import { useFocusTrap } from '../app/useFocusTrap';
import type { Mailbox } from '../jmap/mail';
import { t } from '../strings';
import { Avatar, colorFor, type Label } from './bits';
```

par :

```tsx
import { FOLDERS, type Folder, type Route } from '../app/route';
import type { Theme } from '../app/theme';
import { useFocusTrap } from '../app/useFocusTrap';
import type { JmapAccount } from '../jmap/client';
import type { Mailbox } from '../jmap/mail';
import { t } from '../strings';
import { Avatar, colorFor, type Label } from './bits';
```

Dans `web/src/ui/Sidebar.tsx`, remplacer :

```tsx
  return f === 'inbox' || f === 'junk' ? m.unreadThreads : 0;
}

function UserMenu({ user, theme, onTheme, onClose, onSettings, onHelp, onLogout }: { user: User; theme: Theme; onTheme: (v: Theme) => void; onClose: () => void; onSettings: () => void; onHelp: () => void; onLogout: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose);
  return (
```

par :

```tsx
  return f === 'inbox' || f === 'junk' ? m.unreadThreads : 0;
}

function UserMenu({ user, others, theme, onTheme, onClose, onSwitch, onSettings, onHelp, onLogout }: {
  user: User;
  others: JmapAccount[];
  theme: Theme;
  onTheme: (v: Theme) => void;
  onClose: () => void;
  onSwitch: (a: JmapAccount) => void;
  onSettings: () => void;
  onHelp: () => void;
  onLogout: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose);
  return (
```

Dans `web/src/ui/Sidebar.tsx`, remplacer :

```tsx
            <span>{user.email}</span>
          </div>
        </div>
        <div className="um-sep" />
        <div className="theme-pick">
          <div className="tp-label">{t.nav.theme}</div>
```

par :

```tsx
            <span>{user.email}</span>
          </div>
        </div>
        {others.map((a) => (
          <button key={a.id} type="button" className="um-secondary" aria-label={t.accounts.switchTo(a.name)} onClick={() => onSwitch(a)}>
            <Avatar name={a.name.split('@')[0]} color={colorFor(a.name)} size="sm" />
            <div className="meta">
              <b>{a.name.split('@')[0]}</b>
              <span>{a.isPersonal ? a.name : `${a.name} · ${t.accounts.shared}`}</span>
            </div>
          </button>
        ))}
        <div className="um-sep" />
        <div className="theme-pick">
          <div className="tp-label">{t.nav.theme}</div>
```

Dans `web/src/ui/Sidebar.tsx`, remplacer :

```tsx
  );
}

export function Sidebar({ user, mailboxes, labels, route, open, loading, theme, onTheme, onNavigate, onClose, onLogout, onCompose }: {
  user: User;
  mailboxes: Mailbox[];
  labels: Label[];
  route: Route;
```

par :

```tsx
  );
}

export function Sidebar({ user, accounts, accountId, onSwitchAccount, mailboxes, labels, route, open, loading, theme, onTheme, onNavigate, onClose, onLogout, onCompose }: {
  user: User;
  accounts: JmapAccount[];
  accountId: string;
  onSwitchAccount: (a: JmapAccount) => void;
  mailboxes: Mailbox[];
  labels: Label[];
  route: Route;
```

Dans `web/src/ui/Sidebar.tsx`, remplacer :

```tsx
          {menu && (
            <UserMenu
              user={user}
              theme={theme}
              onTheme={onTheme}
              onClose={() => setMenu(false)}
```

par :

```tsx
          {menu && (
            <UserMenu
              user={user}
              others={accounts.filter((a) => a.id !== accountId)}
              onSwitch={(a) => {
                setMenu(false);
                onSwitchAccount(a);
              }}
              theme={theme}
              onTheme={onTheme}
              onClose={() => setMenu(false)}
```


- [ ] **Step 4: Lancer les tests et vérifier qu'ils passent**

Run: `cd web && npx vitest run src/jmap/client.test.ts`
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
git commit -m "feat(web): sélecteur de comptes (comptes de groupe, boîtes partagées)"
```


### Task 7: Réponses (issue #12)

**Files:**
- Modify: `web/src/jmap/compose.ts`, `web/src/jmap/send.ts`, `web/src/ui/Reader.tsx`
- Test: `web/src/jmap/compose.test.ts`, `web/src/jmap/send.test.ts`

**Interfaces:**
- Consumes : `replyRecipients`, `threadHeaders`, `formatAddress`, `inliner` (plan 4b).
- Produces : réponse à son propre message sans soi-même ; « Répondre à tous » avec Reply-To garde l'expéditeur d'origine en copie ; `references` sans doublon ; nom contenant `<` ou `>` mis entre guillemets ; images intégrées limitées à PNG, JPEG, GIF, WebP ; le lecteur répond au dernier message qui n'est pas un brouillon et n'affiche « Répondre à tous » que s'il ajoute quelqu'un.


- [ ] **Step 1: Tests (rouges)**

Dans `web/src/jmap/compose.test.ts`, remplacer :

```ts
    expect(parseRecipients('foo, a@b, <x@y.fr, ok@z.fr,  ,')).toEqual({ valid: [{ email: 'ok@z.fr' }], invalid: ['foo', 'a@b', '<x@y.fr'] });
    expect(parseRecipients('   ')).toEqual({ valid: [], invalid: [] });
  });
  it('aller-retour avec formatRecipients', () => {
    const list = [{ name: 'Dupont, Jean', email: 'j@z.fr' }, { email: 'b@y.fr' }];
    expect(parseRecipients(formatRecipients(list)).valid).toEqual(list);
```

par :

```ts
    expect(parseRecipients('foo, a@b, <x@y.fr, ok@z.fr,  ,')).toEqual({ valid: [{ email: 'ok@z.fr' }], invalid: ['foo', 'a@b', '<x@y.fr'] });
    expect(parseRecipients('   ')).toEqual({ valid: [], invalid: [] });
  });
  it('nom contenant < ou > : mis entre guillemets, relu à l’identique (issue #12)', () => {
    const list = [{ name: 'Service <ventes>', email: 'v@x.fr' }];
    expect(formatRecipients(list)).toBe('"Service <ventes>" <v@x.fr>');
    expect(parseRecipients(formatRecipients(list)).valid).toEqual(list);
  });
  it('aller-retour avec formatRecipients', () => {
    const list = [{ name: 'Dupont, Jean', email: 'j@z.fr' }, { email: 'b@y.fr' }];
    expect(parseRecipients(formatRecipients(list)).valid).toEqual(list);
```

Dans `web/src/jmap/compose.test.ts`, remplacer :

```ts
      cc: [{ name: 'Carla', email: 'carla@x.fr' }, { email: 'dan@x.fr' }],
    });
  });
  it('réponse à son propre message : destinataires d’origine', () => {
    const own = email({ from: [{ email: ME }], to: [{ email: 'bob@x.fr' }] });
    expect(replyRecipients(own, 'reply', ME).to).toEqual([{ email: 'bob@x.fr' }]);
  });
  it('en-têtes de fil : références cumulées', () => {
    expect(threadHeaders(email())).toEqual({ inReplyTo: ['m1@x.fr'], references: ['m0@x.fr', 'm1@x.fr'] });
    expect(threadHeaders(email({ messageId: null }))).toEqual({ inReplyTo: null, references: null });
  });
});
```

par :

```ts
      cc: [{ name: 'Carla', email: 'carla@x.fr' }, { email: 'dan@x.fr' }],
    });
  });
  it('réponse à son propre message : destinataires d’origine, sans soi (issue #12)', () => {
    const own = email({ from: [{ email: ME }], to: [{ email: 'bob@x.fr' }] });
    expect(replyRecipients(own, 'reply', ME).to).toEqual([{ email: 'bob@x.fr' }]);
    expect(replyRecipients(email({ from: [{ email: ME }], to: [{ email: 'ALICE@example.test' }, { email: 'bob@x.fr' }] }), 'reply', ME).to).toEqual([{ email: 'bob@x.fr' }]);
    expect(replyRecipients(email({ from: [{ email: ME }], to: [{ email: ME }] }), 'reply', ME).to).toEqual([{ email: ME }]); // note à soi-même
  });
  it('répondre à tous avec Reply-To : l’expéditeur d’origine reste en copie (issue #12)', () => {
    expect(replyRecipients(email({ replyTo: [{ email: 'liste@x.fr' }], cc: null }), 'replyAll', ME)).toEqual({
      to: [{ email: 'liste@x.fr' }],
      cc: [{ name: 'Bob', email: 'bob@x.fr' }, { name: 'Carla', email: 'carla@x.fr' }],
    });
  });
  it('en-têtes de fil : références cumulées, sans doublon (issue #12)', () => {
    expect(threadHeaders(email())).toEqual({ inReplyTo: ['m1@x.fr'], references: ['m0@x.fr', 'm1@x.fr'] });
    expect(threadHeaders(email({ references: ['m0@x.fr', 'm1@x.fr'] })).references).toEqual(['m0@x.fr', 'm1@x.fr']);
    expect(threadHeaders(email({ messageId: null }))).toEqual({ inReplyTo: null, references: null });
  });
});
```

Dans `web/src/jmap/send.test.ts`, remplacer :

```ts
  it('data: non image ou mal formée : retirée sans téléversement ni erreur', async () => {
    const ups: Blob[] = [];
    const inline = inliner(async (b) => (ups.push(b), { blobId: 'B', type: b.type }));
    const r = await inline('<img src="data:text/html,<b>x</b>"><img src="data:image/png;base64,%%%">');
    expect(ups).toHaveLength(0);
    expect(r.inline).toHaveLength(0);
    expect(r.html).not.toContain('data:');
```

par :

```ts
  it('data: non image ou mal formée : retirée sans téléversement ni erreur', async () => {
    const ups: Blob[] = [];
    const inline = inliner(async (b) => (ups.push(b), { blobId: 'B', type: b.type }));
    const r = await inline('<img src="data:text/html,<b>x</b>"><img src="data:image/png;base64,%%%"><img src="data:image/svg+xml,<svg/>">');
    expect(ups).toHaveLength(0);
    expect(r.inline).toHaveLength(0);
    expect(r.html).not.toContain('data:');
```


- [ ] **Step 2: Lancer les tests et vérifier qu'ils échouent**

Run: `cd web && npx vitest run src/jmap/compose.test.ts src/jmap/send.test.ts`
Expected: FAIL — 4 tests de `compose.test.ts` (soi-même, Reply-To, références, guillemets) et le test d'images (SVG téléversé).


- [ ] **Step 3: Implémentation**

Dans `web/src/jmap/compose.ts`, remplacer :

```ts
  unsaved?: boolean; // le brouillon sur le serveur ne reflète pas ce contenu (Cci perdues) : à réenregistrer
}

const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:".]{2,}$/;

// « Nom <adresse> » ou « adresse », séparés par virgule ou point-virgule (hors guillemets).
```

par :

```ts
  unsaved?: boolean; // le brouillon sur le serveur ne reflète pas ce contenu (Cci perdues) : à réenregistrer
}

// Adresse Internet : domaine avec au moins un point (« user@localhost » refusé, voulu : pas de livraison locale).
const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:".]{2,}$/;

// « Nom <adresse> » ou « adresse », séparés par virgule ou point-virgule (hors guillemets).
```

Dans `web/src/jmap/compose.ts`, remplacer :

```ts
  return out;
}

export const formatAddress = (a: Address) => (a.name ? `${/[,;"]/.test(a.name) ? `"${a.name.replace(/"/g, '')}"` : a.name} <${a.email}>` : a.email);
export const formatRecipients = (list: Address[]) => list.map(formatAddress).join(', ');

// « Re: » et « Fwd: » (reconnus par le regroupement des fils), préfixes existants fusionnés.
```

par :

```ts
  return out;
}

export const formatAddress = (a: Address) => (a.name ? `${/[,;"<>]/.test(a.name) ? `"${a.name.replace(/"/g, '')}"` : a.name} <${a.email}>` : a.email);
export const formatRecipients = (list: Address[]) => list.map(formatAddress).join(', ');

// « Re: » et « Fwd: » (reconnus par le regroupement des fils), préfixes existants fusionnés.
```

Dans `web/src/jmap/compose.ts`, remplacer :

```ts
export function replyRecipients(e: FullEmail, mode: ReplyMode, me: string): { to: Address[]; cc: Address[] } {
  if (mode === 'forward') return { to: [], cc: [] };
  const mine = (a: Address) => a.email.toLowerCase() === me.toLowerCase();
  const from = e.replyTo?.length ? e.replyTo : (e.from ?? []);
  // Réponse à son propre message : on répond aux destinataires d'origine.
  const to = from.length && from.every(mine) ? (e.to ?? []) : from;
  if (mode === 'reply') return { to, cc: [] };
  const seen = new Set(to.map((a) => a.email.toLowerCase()));
  const cc = [...(e.to ?? []), ...(e.cc ?? [])].filter((a) => {
    const k = a.email.toLowerCase();
    if (mine(a) || seen.has(k)) return false;
    seen.add(k);
```

par :

```ts
export function replyRecipients(e: FullEmail, mode: ReplyMode, me: string): { to: Address[]; cc: Address[] } {
  if (mode === 'forward') return { to: [], cc: [] };
  const mine = (a: Address) => a.email.toLowerCase() === me.toLowerCase();
  const viaReplyTo = !!e.replyTo?.length;
  const from = viaReplyTo ? e.replyTo! : (e.from ?? []);
  // Réponse à son propre message : on répond aux destinataires d'origine, sauf à soi (une note à soi-même reste à soi).
  const others = (e.to ?? []).filter((a) => !mine(a));
  const to = from.length && from.every(mine) ? (others.length ? others : (e.to ?? [])) : from;
  if (mode === 'reply') return { to, cc: [] };
  const seen = new Set(to.map((a) => a.email.toLowerCase()));
  // Avec Reply-To, l'expéditeur d'origine reste en copie de « Répondre à tous ».
  const cc = [...(viaReplyTo ? (e.from ?? []) : []), ...(e.to ?? []), ...(e.cc ?? [])].filter((a) => {
    const k = a.email.toLowerCase();
    if (mine(a) || seen.has(k)) return false;
    seen.add(k);
```

Dans `web/src/jmap/compose.ts`, remplacer :

```ts

export function threadHeaders(e: FullEmail): { inReplyTo: string[] | null; references: string[] | null } {
  if (!e.messageId?.length) return { inReplyTo: null, references: null };
  return { inReplyTo: e.messageId, references: [...(e.references ?? []), ...e.messageId] };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
```

par :

```ts

export function threadHeaders(e: FullEmail): { inReplyTo: string[] | null; references: string[] | null } {
  if (!e.messageId?.length) return { inReplyTo: null, references: null };
  return { inReplyTo: e.messageId, references: [...new Set([...(e.references ?? []), ...e.messageId])] };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
```

Dans `web/src/jmap/send.ts`, remplacer :

```ts
  }
  return new Blob([decodeURIComponent(data)], { type });
}
const imageBlob = (src: string): Blob | null => {
  try {
    const b = dataUrlToBlob(src);
    return /^image\//i.test(b.type) ? b : null;
  } catch {
    return null; // data: mal formée
  }
```

par :

```ts
  }
  return new Blob([decodeURIComponent(data)], { type });
}
// Formats affichés par tous les clients ; SVG exclu (inoffensif dans <img>, mais mal pris en charge et détournable).
const INLINE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const imageBlob = (src: string): Blob | null => {
  try {
    const b = dataUrlToBlob(src);
    return INLINE_TYPES.includes(b.type.toLowerCase()) ? b : null;
  } catch {
    return null; // data: mal formée
  }
```

Dans `web/src/ui/Reader.tsx`, remplacer :

```tsx
  }

  const emails = thread.emails;
  const last: FullEmail | undefined = emails[emails.length - 1];
  const ids = [thread.id];
  const flagged = emails.some((e) => e.keywords.$flagged);
  const pinned = emails.some((e) => e.keywords.$pinned);
  const tags = labels.filter((l) => emails.some((e) => e.mailboxIds[l.id]));
  const spam = acts.spam;
  const quoteDate = last ? fullDate(last.sentAt ?? last.receivedAt) : '';
  const recipientsCount = (last?.to?.length ?? 0) + (last?.cc?.length ?? 0);
  const closeReply = () => {
    if (thread) drafts.current.delete(thread.id);
    setReplyMode(null);
```

par :

```tsx
  }

  const emails = thread.emails;
  // Réponse et transfert visent le dernier message reçu ou envoyé, jamais un brouillon du fil (issue #12).
  const last: FullEmail | undefined = emails.filter((e) => !e.keywords.$draft).at(-1) ?? emails[emails.length - 1];
  const ids = [thread.id];
  const flagged = emails.some((e) => e.keywords.$flagged);
  const pinned = emails.some((e) => e.keywords.$pinned);
  const tags = labels.filter((l) => emails.some((e) => e.mailboxIds[l.id]));
  const spam = acts.spam;
  const quoteDate = last ? fullDate(last.sentAt ?? last.receivedAt) : '';
  // « Répondre à tous » seulement s'il ajoute quelqu'un à « Répondre » (soi et doublons exclus).
  const all = last ? replyRecipients(last, 'replyAll', me) : null;
  const replyAllUseful = !!all && (all.cc.length > 0 || all.to.length > 1);
  const closeReply = () => {
    if (thread) drafts.current.delete(thread.id);
    setReplyMode(null);
```

Dans `web/src/ui/Reader.tsx`, remplacer :

```tsx
                    <Icon name="reply" size={16} />
                    <span className="rb-text">{t.compose.reply(nameOf(replyRecipients(last, 'reply', me).to[0]))}</span>
                  </button>
                  {recipientsCount > 1 && (
                    <button type="button" className="reply-bar-alt" onClick={() => setReplyMode('replyAll')}>
                      <Icon name="replyAll" size={17} />
                      <span>{t.compose.replyAll}</span>
```

par :

```tsx
                    <Icon name="reply" size={16} />
                    <span className="rb-text">{t.compose.reply(nameOf(replyRecipients(last, 'reply', me).to[0]))}</span>
                  </button>
                  {replyAllUseful && (
                    <button type="button" className="reply-bar-alt" onClick={() => setReplyMode('replyAll')}>
                      <Icon name="replyAll" size={17} />
                      <span>{t.compose.replyAll}</span>
```


- [ ] **Step 4: Lancer les tests et vérifier qu'ils passent**

Run: `cd web && npx vitest run src/jmap/compose.test.ts src/jmap/send.test.ts`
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
git commit -m "fix(web): réponses — soi-même, Reply-To, brouillons du fil, références, formats d'images (issue #12)"
```


### Task 8: Éditeur (issue #12)

**Files:**
- Modify: `web/src/ui/Composer.tsx`, `web/src/strings.ts`
- Test: `web/e2e/compose.spec.ts`

**Interfaces:**
- Consumes : `close`, `save`, `isEmpty`, `exec`, `readDataUrl` de `Composer` (plan 4b).
- Produces : brouillon rouvert puis vidé → supprimé à la fermeture ; fermeture de l'onglet pendant une saisie non enregistrée → enregistrement lancé et confirmation du navigateur ; image illisible → message `t.compose.imageUnreadable` ; focus rendu à l'élément d'origine à la fermeture de l'éditeur.


- [ ] **Step 1: Implémentation**

Dans `web/src/strings.ts`, remplacer :

```ts
    alreadyOpen: 'Un message est déjà en cours de rédaction',
    draftFailed: 'Brouillon non enregistré.',
    imagesFailed: 'Impossible de recharger les images intégrées.',
    sendFailed: 'L’envoi a échoué. Vérifiez le message et réessayez.',
    fwdHeader: '---------- Message transféré ----------',
    fromLabel: 'De :',
```

par :

```ts
    alreadyOpen: 'Un message est déjà en cours de rédaction',
    draftFailed: 'Brouillon non enregistré.',
    imagesFailed: 'Impossible de recharger les images intégrées.',
    imageUnreadable: 'Image illisible.',
    sendFailed: 'L’envoi a échoué. Vérifiez le message et réessayez.',
    fwdHeader: '---------- Message transféré ----------',
    fromLabel: 'De :',
```

Dans `web/src/ui/Composer.tsx`, remplacer :

```tsx
        setLoadingImages(false);
      });
    }
    return () => {
      off = true;
      clearTimeout(timer.current);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

```

par :

```tsx
        setLoadingImages(false);
      });
    }
    // Focus rendu à la fermeture (bouton « Nouveau message », ligne de la liste…) ; spec §7.5.
    const back = document.activeElement as HTMLElement | null;
    // Onglet fermé avec une saisie pas encore enregistrée : enregistrement lancé et confirmation du navigateur (issue #12).
    const onUnload = (e: BeforeUnloadEvent) => {
      if (closed.current || !dirty.current || isEmpty()) return;
      clearTimeout(timer.current);
      void save();
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      off = true;
      clearTimeout(timer.current);
      window.removeEventListener('beforeunload', onUnload);
      if (back?.isConnected) back.focus();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

```

Dans `web/src/ui/Composer.tsx`, remplacer :

```tsx
    // Fermer avec une modification non enregistrée : l'éditeur reste ouvert, l'erreur est signalée.
    if (dirty.current && !isEmpty()) return;
    closed.current = true;
    props.current.onClose(!!draftId.current);
  }

```

par :

```tsx
    // Fermer avec une modification non enregistrée : l'éditeur reste ouvert, l'erreur est signalée.
    if (dirty.current && !isEmpty()) return;
    closed.current = true;
    // Brouillon rouvert puis vidé : il n'y a plus rien à garder (issue #12).
    if (isEmpty() && draftId.current) {
      await props.current.deleteDraft(draftId.current).catch(() => undefined);
      return props.current.onClose(false);
    }
    props.current.onClose(!!draftId.current);
  }

```

Dans `web/src/ui/Composer.tsx`, remplacer :

```tsx
    if (url && /^(https?:|mailto:)/i.test(url)) exec('createLink', url);
  }

  async function onPickImage(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) exec('insertImage', await readDataUrl(f));
  }

  function toggleSignature() {
```

par :

```tsx
    if (url && /^(https?:|mailto:)/i.test(url)) exec('createLink', url);
  }

  // Fichier illisible (supprimé, droits) : message plutôt qu'une promesse rejetée sans suite (issue #12).
  async function insertImage(f: Blob) {
    try {
      exec('insertImage', await readDataUrl(f));
    } catch {
      p.onError(t.compose.imageUnreadable);
    }
  }

  async function onPickImage(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) await insertImage(f);
  }

  function toggleSignature() {
```

Dans `web/src/ui/Composer.tsx`, remplacer :

```tsx
    const html = e.clipboardData.getData('text/html');
    if (!image && !html) return; // texte brut : comportement natif
    e.preventDefault();
    if (image) exec('insertImage', await readDataUrl(image));
    else exec('insertHTML', clean(html));
  }

```

par :

```tsx
    const html = e.clipboardData.getData('text/html');
    if (!image && !html) return; // texte brut : comportement natif
    e.preventDefault();
    if (image) await insertImage(image);
    else exec('insertHTML', clean(html));
  }

```


- [ ] **Step 2: Scénarios Playwright**

Dans `web/e2e/compose.spec.ts`, remplacer :

```ts
  await row(page, subject).click();
  await expect(page.getByRole('dialog', { name: 'Rédaction' }).getByLabel('Objet')).toHaveValue(subject);
});
```

par :

```ts
  await row(page, subject).click();
  await expect(page.getByRole('dialog', { name: 'Rédaction' }).getByLabel('Objet')).toHaveValue(subject);
});

test('brouillon rouvert puis vidé : supprimé à la fermeture (issue #12)', async ({ page }) => {
  await start(page, '0');
  const subject = `à vider ${Date.now()}`;
  const c = await write(page, subject);
  const drafts = (await roleId('drafts'))!;
  await expect.poll(async () => (await emailsBySubject(subject)).some((e) => e.mailboxIds[drafts]), { timeout: 15_000 }).toBe(true);
  await c.getByRole('button', { name: 'Fermer' }).click();
  await page.getByRole('navigation', { name: 'Dossiers' }).getByRole('button', { name: 'Brouillons' }).click();
  await row(page, subject).click();
  const d = page.getByRole('dialog', { name: 'Rédaction' });
  await d.getByLabel('À', { exact: true }).fill('');
  await d.getByLabel('Objet').fill('');
  await d.getByRole('textbox', { name: 'Corps du message' }).fill('');
  await d.getByRole('button', { name: 'Fermer' }).click();
  await expect(d).toHaveCount(0);
  await expect.poll(async () => (await emailsBySubject(subject)).length, { timeout: 15_000 }).toBe(0);
});

test('destinataire non valide, puis un seul éditeur à la fois', async ({ page }) => {
  await start(page, '0');
  await page.getByRole('button', { name: 'Nouveau message' }).first().click();
  const c = page.getByRole('dialog', { name: 'Rédaction' });
  await c.getByLabel('À', { exact: true }).fill('pas une adresse');
  await c.getByRole('button', { name: 'Envoyer' }).click();
  await expect(c.getByText('Adresse non valide : pas une adresse')).toBeVisible();
  await page.getByRole('complementary', { name: 'Navigation' }).getByRole('button', { name: 'Nouveau message' }).click();
  await expect(page.getByRole('status').getByText('Un message est déjà en cours de rédaction')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Rédaction' })).toHaveCount(1);
});
```


- [ ] **Step 3: Vérifications**

Run: `cd web && npm run build && npm test`
Expected: build OK, Vitest tout vert.

Run: `bash tests/e2e-web.sh`
Expected: tous les scénarios Playwright passent.

Avant le commit, `git status` ne montre aucun fichier généré (pas de `.js` à côté des sources).


- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "fix(web): éditeur — brouillon vidé supprimé, fermeture d'onglet, image illisible, focus rendu (issue #12)"
```


### Task 9: Documentation : spec rév. 8, README, CHANGELOG

**Files:**
- Modify: `docs/superpowers/specs/2026-09-30-stalmail-design.md`, `README.md`, `CHANGELOG.md`

**Interfaces:**
Aucune.


- [ ] **Step 1: Modifications**

Dans `CHANGELOG.md`, remplacer :

```markdown
- Webmail : connexion par e-mail et mot de passe avec code TOTP (2FA), session conservée au rechargement et entre onglets, boîte de réception mise à jour en temps réel (vue provisoire).
- Webmail : lecture du courrier — dossiers (compteurs de non-lus, Indésirables visibles), étiquettes, recherche plein texte, filtres (non lus, favoris, période), tri, pagination ; lecteur de conversations (HTML assaini, images distantes bloquées, pièces jointes, source du message) ; archiver, supprimer, spam, restaurer, lu/non lu, favori, épingle avec « Annuler » ; sélection multiple, menu contextuel, gestes tactiles ; raccourcis clavier ; thème clair/sombre.
- Webmail : rédaction — éditeur (mise en forme, pièces jointes, images intégrées, signature), brouillons enregistrés automatiquement, envoi avec « Annuler » pendant 10 s (différé côté serveur : le message part même si l'onglet est fermé), réponse rapide, répondre à tous, transfert avec les pièces jointes, raccourcis `c` et Ctrl+Entrée.
- Environnement de développement : `scripts/dev-stalwart.sh`, `npm run dev`, tests Vitest et Playwright, job CI `web`.

### Corrigé
- `install.sh backup` : sûr face à Ctrl-C (Stalwart redémarre), noms d'archive uniques.
- `install.sh upgrade` : le retour arrière rétablit la branche d'origine ; une `STALMAIL_VERSION` exportée est ignorée ; l'image précédente est supprimée après une mise à jour réussie.
- Administration Stalwart : la connexion ne renvoie plus vers la page de connexion du webmail (`STALWART_PUBLIC_URL` sur le port de l'admin).
- Relais SMTP mis à jour en place ; `install.sh status` ne demande plus rien ; consigne de re-bootstrap si les volumes ont été effacés ; `docker compose` reçoit `--env-file`.

### Migration
- Aucune : `./install.sh upgrade` reconstruit l'image du webmail.

## [0.1.0] - 2026-10-01

```

par :

```markdown
- Webmail : connexion par e-mail et mot de passe avec code TOTP (2FA), session conservée au rechargement et entre onglets, boîte de réception mise à jour en temps réel (vue provisoire).
- Webmail : lecture du courrier — dossiers (compteurs de non-lus, Indésirables visibles), étiquettes, recherche plein texte, filtres (non lus, favoris, période), tri, pagination ; lecteur de conversations (HTML assaini, images distantes bloquées, pièces jointes, source du message) ; archiver, supprimer, spam, restaurer, lu/non lu, favori, épingle avec « Annuler » ; sélection multiple, menu contextuel, gestes tactiles ; raccourcis clavier ; thème clair/sombre.
- Webmail : rédaction — éditeur (mise en forme, pièces jointes, images intégrées, signature), brouillons enregistrés automatiquement, envoi avec « Annuler » pendant 10 s (différé côté serveur : le message part même si l'onglet est fermé), réponse rapide, répondre à tous, transfert avec les pièces jointes, raccourcis `c` et Ctrl+Entrée.
- Webmail : Réglages — profil (nom affiché, adresse de réponse), signature, délai d'annulation d'envoi, étiquettes (renommer, recolorer, supprimer sans perdre de message), images distantes, thème, couleur d'accent, densité, largeur de la liste, notifications ; lien vers l'espace compte Stalwart (mot de passe, 2FA).
- Webmail : Aide et raccourcis (touche `?`, version affichée), notification à l'arrivée d'un message (toast, notification système, son), sélecteur de comptes (comptes de groupe, boîtes partagées).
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

```

Dans `README.md`, remplacer :

```markdown

`backups/` reste sur le serveur : copiez les archives ailleurs, par exemple avec [restic](https://restic.net) ou [rclone](https://rclone.org). Elles contiennent `.env` (secrets) : chiffrez la destination.

### Corbeille et Indésirables

Stalwart vide automatiquement ces dossiers après 30 jours (`DataRetention.expungeTrashAfter`, réglable dans l'administration).
```

par :

```markdown

`backups/` reste sur le serveur : copiez les archives ailleurs, par exemple avec [restic](https://restic.net) ou [rclone](https://rclone.org). Elles contiennent `.env` (secrets) : chiffrez la destination.

### Espace compte des utilisateurs

Mot de passe et validation en deux étapes se gèrent dans l'espace compte de Stalwart, sur le port d'administration (`https://<nom d'hôte>:8443/account/`) ; le webmail y renvoie depuis Réglages → Confidentialité. Si ce port est réservé à votre IP, c'est vous qui changez les mots de passe depuis l'administration.

### Corbeille et Indésirables

Stalwart vide automatiquement ces dossiers après 30 jours (`DataRetention.expungeTrashAfter`, réglable dans l'administration).
```

Dans `docs/superpowers/specs/2026-09-30-stalmail-design.md`, remplacer :

```markdown
# Stalmail — spécification de conception (V1)

Date : 2026-09-30 · Statut : en revue (rév. 7, après plan 4b ; rév. 6 : après plan 4a ; rév. 5 : après plan 3 ; rév. 4 : après plan 2 ; rév. 3 : après spikes — voir `spikes/FINDINGS.md`)

## 1. Objectif

```

par :

```markdown
# Stalmail — spécification de conception (V1)

Date : 2026-09-30 · Statut : en revue (rév. 8, après plan 4c ; rév. 7 : après plan 4b ; rév. 6 : après plan 4a ; rév. 5 : après plan 3 ; rév. 4 : après plan 2 ; rév. 3 : après spikes — voir `spikes/FINDINGS.md`)

## 1. Objectif

```

Dans `docs/superpowers/specs/2026-09-30-stalmail-design.md`, remplacer :

```markdown
Sur `WEBMAIL_PORT` :

- `/.well-known/jmap`, `/.well-known/oauth-*`, `/jmap/*`, `/auth/*`, `/api/*` → `stalwart:8080`
- tout le reste → `dist/`, fallback `index.html`
- en-têtes :
  - CSP `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
```

par :

```markdown
Sur `WEBMAIL_PORT` :

- `/.well-known/jmap`, `/.well-known/oauth-*`, `/jmap/*`, `/auth/*`, `/api/*` → `stalwart:8080`
- `/config.json` → réponse de Caddy `{"accountUrl":"https://MAIL_HOSTNAME:ADMIN_PORT/account/"}` (lien de l'espace compte, §7.4)
- tout le reste → `dist/`, fallback `index.html`
- en-têtes :
  - CSP `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
```

Dans `docs/superpowers/specs/2026-09-30-stalmail-design.md`, remplacer :

```markdown
| Envoi | `Email/set` (brouillon) + `EmailSubmission/set` (`onSuccessUpdateEmail` → Envoyés) ; enveloppe explicite (À + Cc + Cci) ; Cci absent des en-têtes |
| Annulation d'envoi | soumission immédiate avec `HOLDFOR` (extension `FUTURERELEASE`) ; « Annuler » = `EmailSubmission/set` `undoStatus: canceled` + retour en Brouillons ; délai 0 / 10 / 30 s (défaut 10, `localStorage` `stalmail.sendDelay`) |
| Signature, nom, réponse-à | `Identity/set` (`htmlSignature`, `name`, `replyTo`) |
| Sélecteur de compte | comptes de la session JMAP (dont boîtes partagées) |

## 7. Front (`web/src/`)

```

par :

```markdown
| Envoi | `Email/set` (brouillon) + `EmailSubmission/set` (`onSuccessUpdateEmail` → Envoyés) ; enveloppe explicite (À + Cc + Cci) ; Cci absent des en-têtes |
| Annulation d'envoi | soumission immédiate avec `HOLDFOR` (extension `FUTURERELEASE`) ; « Annuler » = `EmailSubmission/set` `undoStatus: canceled` + retour en Brouillons ; délai 0 / 10 / 30 s (défaut 10, `localStorage` `stalmail.sendDelay`) |
| Signature, nom, réponse-à | `Identity/set` (`htmlSignature`, `name`, `replyTo`) |
| Sélecteur de compte | comptes de courrier de la session JMAP (le sien, ses groupes, boîtes partagées par `shareWith`) ; compte actif = `accountId` de tous les appels, gardé par onglet (`sessionStorage`) ; boîtes partagées hors flux push dans Stalwart 0.16 → relève toutes les 60 s hors compte personnel ; envoi avec l'identité du compte actif (aucune sur une boîte partagée par `shareWith` : envoi refusé) |

## 7. Front (`web/src/`)

```

Dans `docs/superpowers/specs/2026-09-30-stalmail-design.md`, remplacer :

````markdown
> performance, release : plan 4c. Nom affiché = partie locale de l'adresse jusqu'au profil (4c).
>
> **Plan 4b (livré)** : éditeur, envoi annulable côté serveur, brouillons automatiques, pièces jointes et images intégrées, réponse rapide, répondre à tous, transfert, raccourcis `c` et Ctrl+Entrée.

```
web/src/
````

par :

````markdown
> performance, release : plan 4c. Nom affiché = partie locale de l'adresse jusqu'au profil (4c).
>
> **Plan 4b (livré)** : éditeur, envoi annulable côté serveur, brouillons automatiques, pièces jointes et images intégrées, réponse rapide, répondre à tous, transfert, raccourcis `c` et Ctrl+Entrée.
>
> **Plan 4c (livré)** : Réglages (§7.4), Aide et raccourci `?` (version affichée), notifications d'arrivée (toast « Nouveau message », notification système, son), sélecteur de comptes, « Annuler » par correctif inverse (issue #10), corrections de l'issue #12. PWA, polices, performance et release : plan 4d.

```
web/src/
````

Dans `docs/superpowers/specs/2026-09-30-stalmail-design.md`, remplacer :

```markdown
| Étiquettes (créer, renommer, recolorer, supprimer) | `Mailbox` (couleur : §6) |
| Apparence (thème, accent, densité, police, largeur) | `localStorage` |
| Notifications (bureau, son) | `localStorage` + API `Notification` |
| Confidentialité (blocage images) | `localStorage` ; mot de passe/2FA → lien vers l'admin/self-service Stalwart |

« Tri et alertes » (expéditeurs bloqués via Sieve) : V1.1.

### 7.5 Accessibilité (V1, produit « clavier d'abord »)

- Règle `:focus-visible` globale (absente du prototype).
```

par :

```markdown
| Étiquettes (créer, renommer, recolorer, supprimer) | `Mailbox` (couleur : §6) |
| Apparence (thème, accent, densité, police, largeur) | `localStorage` |
| Notifications (bureau, son) | `localStorage` + API `Notification` |
| Confidentialité (blocage images) | `localStorage` ; mot de passe/2FA → lien vers l'espace compte Stalwart (`https://MAIL_HOSTNAME:ADMIN_PORT/account/`, lu dans `/config.json` servi par Caddy) |

« Tri et alertes » (expéditeurs bloqués via Sieve) : V1.1.

Écarts au prototype (plan 4c) : « Intelligence » retirée (pas d'IA) ; police de l'interface au plan 4d (polices
auto-hébergées) ; « Couleur du compte », « Fuseau horaire », « Envoyer puis archiver », « Accusés de lecture »,
« Insérer automatiquement la signature » non repris (la signature s'insère par le bouton de l'éditeur) ; supprimer
une étiquette ne supprime aucun message (ceux qui n'étaient que sous elle passent dans Archivés) ; notifications
seulement pour le compte actif ; une arrivée ne remplace jamais un toast affiché.

### 7.5 Accessibilité (V1, produit « clavier d'abord »)

- Règle `:focus-visible` globale (absente du prototype).
```

Dans `docs/superpowers/specs/2026-09-30-stalmail-design.md`, remplacer :

```markdown

### 8.2 Bout en bout (Playwright contre une vraie installation : `install.sh` en localhost, build de production servi par Caddy ; `tests/e2e-web.sh`)

Scénarios 1–2 livrés au plan 3 ; 4 (archiver + annuler, étiqueter un fil de deux messages, lu/non lu, recherche), 5 (390 px) au plan 4a ; 3 et 6 (rédaction comprise) au plan 4b ; le 7 suit.

1. Connexion, dont compte avec 2FA TOTP.
2. Mail envoyé en SMTP → visible sans rechargement (push).
```

par :

```markdown

### 8.2 Bout en bout (Playwright contre une vraie installation : `install.sh` en localhost, build de production servi par Caddy ; `tests/e2e-web.sh`)

Scénarios 1–2 livrés au plan 3 ; 4 (archiver + annuler, étiqueter un fil de deux messages, lu/non lu, recherche), 5 (390 px) au plan 4a ; 3 et 6 (rédaction comprise) au plan 4b ; réglages, aide, arrivées et compte de groupe au plan 4c ; le 7 au plan 4d.

1. Connexion, dont compte avec 2FA TOTP.
2. Mail envoyé en SMTP → visible sans rechargement (push).
```


- [ ] **Step 2: Vérifications**

Run: `cd web && npm run build && npm test`
Expected: build OK, Vitest tout vert (aucun code modifié).

Avant le commit, `git status` ne montre aucun fichier généré (pas de `.js` à côté des sources).


- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "docs: spec rév. 8 (plan 4c), README, CHANGELOG"
```
