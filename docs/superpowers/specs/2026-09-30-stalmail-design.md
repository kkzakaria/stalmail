# Stalmail — spécification de conception (V1)

Date : 2026-09-30 · Statut : en revue

## 1. Objectif

Une seule commande installe un serveur mail prêt à l'emploi pour un indépendant ou une PME :
**Stalwart** (serveur mail + administration) et **stalmail-web** (client webmail JMAP), derrière Caddy.

stalmail-web est un produit distribué et maintenu. Il se distingue par :

- **Vitesse** : chargement instantané, actions optimistes, raccourcis clavier, push temps réel.
- **Simplicité** : interface pour non-techniciens, installation guidée en CLI.

Hors V1 (V2+) : calendrier, contacts, résumés/réponses IA, « Reporter » (snooze), comptes d'autres
serveurs, assistant d'installation web, chiffrement PGP/S-MIME.

## 2. Existant

Le prototype Claude Design est importé dans `design/` (référence, non buildé) : React 18 UMD + Babel
navigateur, ~7 000 lignes, données simulées.

- **Repris** : `mail.css` (thèmes, accent, densité), icônes, Sidebar, MailList (Row, swipe, filtres
  de date, squelettes), Reader, Composer, Settings, Help, parcours de connexion (`mail-addaccount.jsx`),
  raccourcis clavier.
- **Jeté** : `tweaks-panel.jsx` (outil Claude Design), `mail-data.jsx` (données simulées, sauf les
  générateurs réutilisés par `seed.ts`), le monolithe `App` (découpé).

## 3. Structure du dépôt

```
stalmail/
├── web/                 # SPA Vite + React + TypeScript
├── design/              # prototype de référence
├── scripts/seed.ts      # injection de N mails via Email/import
├── Dockerfile           # build web/ → image caddy:2 + dist/ + Caddyfile
├── Caddyfile
├── docker-compose.yml
├── compose.dev.yml      # Stalwart seul, pour `vite dev`
├── install.sh
└── CHANGELOG.md
```

## 4. Déploiement

### 4.1 Conteneurs

| Service | Image | Ports publics |
|---|---|---|
| `stalwart` | `stalwartlabs/stalwart:<version figée>` | 25, 465, 587, 993, 4190 (standards, non modifiables) |
| `stalmail-web` | `ghcr.io/<org>/stalmail-web:<STALMAIL_VERSION>` | 80, `WEBMAIL_PORT`, `ADMIN_PORT` |

HTTP de Stalwart interne au réseau Docker uniquement (`stalwart:8080`). Pas de base de données
supplémentaire, pas de backend stalmail-web.

### 4.2 Ports configurables (`.env`)

```env
STALMAIL_VERSION=0.1.0
DOMAIN=mail.exemple.fr
WEBMAIL_PORT=443     # webmail
ADMIN_PORT=8443      # interface d'administration Stalwart
```

Le port 80 reste ouvert (challenge ACME HTTP-01 + redirection HTTPS). Les ports mail restent
standards : le 25 est imposé par la livraison MX.

### 4.3 Routage Caddy (hôte `DOMAIN`)

Sur `WEBMAIL_PORT` :

- `/.well-known/jmap`, `/.well-known/oauth-*`, `/jmap/*`, `/auth/*`, `/api/*` → `stalwart:8080`
- tout le reste → `dist/`, fallback `index.html`
- en-têtes : CSP `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
  img-src 'self' data: blob: https:; frame-ancestors 'none'` (l'iframe `srcdoc` hérite de la CSP :
  les styles inline des mails doivent passer, jamais les scripts ; `https:` en `img-src` ne sert
  qu'après clic « Afficher les images »), `Referrer-Policy: no-referrer`,
  `X-Content-Type-Options: nosniff`
- polices (Onest, etc.) auto-hébergées dans `dist/` : pas de Google Fonts (CSP + vie privée)
- cache : `index.html` en `no-cache`, assets hashés en `immutable`

Sur `ADMIN_PORT` : tout → `stalwart:8080` (interface web d'administration).

Mode `DOMAIN=localhost` : `tls internal` (dev local et CI).

### 4.4 Certificats

Caddy obtient le certificat. Stalwart monte le volume de certificats de Caddy **en lecture seule**
et l'utilise pour SMTP/IMAP. **À vérifier à l'implémentation** : rechargement du certificat renouvelé
par Stalwart ; sinon, rechargement périodique déclenché par `install.sh`.

### 4.5 `install.sh`

Commandes : `install.sh` (installation) et `install.sh upgrade [version]`.

Installation (idempotente, relançable) :

1. Vérifie Docker et la disponibilité des ports.
2. Demande le domaine et l'email admin (ou lit les variables d'environnement : mode non interactif).
3. Génère `.env` avec un mot de passe admin aléatoire, affiché une seule fois.
4. `docker compose up -d`, attend que Stalwart réponde.
5. Via l'API Stalwart : crée le domaine, le compte admin et le client OAuth `stalmail-web`
   (`x:OAuthClient/set`, redirect URI sur `DOMAIN:WEBMAIL_PORT`). Chaque création vérifie d'abord
   l'existence.
6. Récupère et affiche les enregistrements DNS générés par Stalwart (MX, SPF, DKIM, DMARC, SRV
   autoconfig) et rappelle le PTR à configurer chez l'hébergeur.

## 5. Authentification

L'UI de connexion est celle du design ; aucune authentification Basic.

1. Email + mot de passe → `POST /api/auth`
   `{type:"authCode", accountName, accountSecret, clientId:"stalmail-web", redirectUri, codeChallenge, codeChallengeMethod:"S256"}`.
2. Réponse `mfaRequired` → champ code TOTP → même requête avec `mfaToken`.
3. Réponse `authenticated` → `clientCode` → `POST /auth/token`
   (`grant_type=authorization_code`, `code_verifier`) → access token + refresh token.
4. Le mot de passe est effacé de la mémoire après l'étape 1 ou 2 ; il n'est jamais stocké.
5. Access token **en mémoire uniquement** ; refresh token en `localStorage` (protégé par la CSP et
   l'iframe sandbox des mails).
6. Appels JMAP : `Authorization: Bearer`. Sur 401 : un seul refresh puis rejeu ; échec → écran de
   connexion.
7. Déconnexion : suppression locale des tokens + révocation côté serveur si l'endpoint est disponible.

`/api/auth` appartient à l'API récente de Stalwart : la version de Stalwart est figée par release.

## 6. Couche JMAP (`web/src/jmap/`)

Aucune dépendance externe.

- **`auth.ts`** : flux §5, PKCE, refresh.
- **`client.ts`** : récupère la session (`/.well-known/jmap`) au démarrage (comptes, capacités,
  `downloadUrl`, `uploadUrl`, `eventSourceUrl`). `request(calls)` envoie un lot d'appels en une
  requête avec back-references (`#ids`) : `query` + `get` en un aller-retour. Gestion du 401 (§5).
- **`store.ts`** : maps par type (`Mailbox`, `Email`, `Thread`, `Identity`) avec leur `state`.
  Listes = résultats `Email/query` (`collapseThreads: true`) mis en cache par (filtre, tri),
  paginées par 50. Abonnement des composants via `useSyncExternalStore`.
- **`push.ts`** : `EventSource` sur `eventSourceUrl`. Sur `StateChange` : `Email/changes`,
  `Mailbox/changes`, fusion, invalidation des listes touchées (rechargement de la page visible).
  Coupure → reconnexion avec backoff exponentiel puis rattrapage `/changes` depuis le dernier `state`.
  `cannotCalculateChanges` → rechargement complet du type concerné.

**Mises à jour optimistes** : archiver, supprimer, spam, lu/non lu, favori, épingler, étiqueter
s'appliquent immédiatement au store, puis `Email/set`. Échec → rollback + toast d'erreur. Le
mécanisme « Annuler » du design réutilise le même snapshot.

**Correspondance design → JMAP**

| Design | JMAP |
|---|---|
| Dossiers système | `Mailbox` avec `role` : inbox, sent, drafts, archive, junk, trash |
| Étiquettes | `Mailbox` sans `role` (un email peut être dans plusieurs : `mailboxIds`) |
| Favoris | requête `hasKeyword: $flagged` (pas une mailbox) |
| Lu / favori / épinglé | keywords `$seen`, `$flagged`, `$pinned` |
| Recherche | `Email/query` filtre `text` (plein texte serveur) |
| Envoi | `Email/set` (brouillon) + `EmailSubmission/set` (`onSuccessUpdateEmail` → Envoyés) |
| Annulation d'envoi | délai client (0/10/30 s) avant `EmailSubmission/set` |
| Signature, nom, réponse-à | `Identity/set` (`htmlSignature`, `name`, `replyTo`) |
| Sélecteur de compte | comptes de la session JMAP (dont boîtes partagées) |

## 7. Front (`web/src/`)

```
web/src/
├── jmap/                 # §6
├── ui/
│   ├── icons.tsx  Sidebar.tsx  MailList.tsx  Reader.tsx
│   ├── Composer.tsx  Settings.tsx  Help.tsx  Login.tsx
│   └── MessageBody.tsx
├── app/
│   ├── App.tsx           # layout + choix de vue
│   ├── useRoute.ts       # routeur maison
│   ├── useMailView.ts    # dossier/étiquette/filtre/tri/sélection
│   ├── useShortcuts.ts   # raccourcis du design
│   └── useToast.ts
├── mail.css              # copié du design
└── main.tsx
```

Dépendances d'exécution : `react`, `react-dom`, `dompurify`. `react-virtuoso` seulement si le
protocole §8.3 l'exige.

### 7.1 Routes (`useRoute`, ~40 lignes sur `history.pushState` / `popstate`)

```
/mail/:mailbox[/:threadId]
/label/:id[/:threadId]
/search?q=…
/settings/:section
/help
```

Retour navigateur/mobile ferme la lecture ; rechargement conserve la vue ; liens ouvrables dans un
nouvel onglet. Passage à react-router si les routes se multiplient (V2).

### 7.2 Affichage des messages (`MessageBody.tsx`)

- HTML → DOMPurify → `<iframe sandbox="allow-popups allow-popups-to-escape-sandbox" srcdoc>`,
  **sans** `allow-scripts` ni `allow-same-origin`.
- Liens ouverts dans un nouvel onglet (`target=_blank`, `rel=noopener noreferrer`).
- Images distantes bloquées par défaut (réécriture des `src`), bouton « Afficher les images ».
- Mails texte : échappés, liens détectés.
- Pièces jointes : `fetch` Bearer sur `downloadUrl` → blob → object URL.

### 7.3 Rédaction

Éditeur `contentEditable` du design. Envoi `multipart/alternative` (HTML + texte). Pièces jointes via
`uploadUrl`. Brouillons sauvegardés par `Email/set` (debounce).

### 7.4 Réglages V1

| Section | Stockage |
|---|---|
| Profil (nom affiché, adresse de réponse) | `Identity` |
| Rédaction (signature, annulation d'envoi) | `Identity` / `localStorage` |
| Étiquettes (créer, renommer, recolorer, supprimer) | `Mailbox` (couleur en `localStorage`, clé = id) |
| Apparence (thème, accent, densité, police, largeur) | `localStorage` |
| Notifications (bureau, son) | `localStorage` + API `Notification` |
| Confidentialité (blocage images) | `localStorage` ; mot de passe/2FA → lien self-service Stalwart |

« Tri et alertes » (expéditeurs bloqués via Sieve) : V1.1.

## 8. Tests

### 8.1 Unitaires (Vitest)

- `auth.ts` : PKCE, branche `mfaRequired`, refresh sur 401 avec une seule relance.
- `store.ts` : fusion `/changes`, rollback optimiste, invalidation des listes.
- `MessageBody` : corpus XSS (`<script>`, `on*=`, `javascript:`, SVG, CSS `url()`, `<meta refresh>`)
  → rien ne passe ; images distantes bloquées.
- `useRoute` : lecture/écriture des 5 routes.

### 8.2 Bout en bout (Playwright, vrai Stalwart via compose + `tls internal` + `seed.ts`)

1. Connexion, dont compte avec 2FA TOTP.
2. Mail envoyé en SMTP → visible sans rechargement.
3. Rédaction, envoi, annulation pendant le délai.
4. Archiver + annuler ; étiqueter ; lu/non lu ; recherche.
5. Viewport 390 px : retour navigateur ferme la lecture.
6. Test de performance §8.3.

### 8.3 Protocole de performance (décide de la virtualisation)

- `seed.ts` : paliers 1 000 / 10 000 / 50 000 mails.
- Playwright scrolle jusqu'à 1 000 / 3 000 / 5 000 lignes chargées et relève : nœuds DOM, long tasks
  (`PerformanceObserver`), INP sur `j`, tas JS.
- **Seuil** (à 3 000 lignes) : INP < 100 ms et aucune long task > 100 ms pendant le scroll.
- Étape 1 : `content-visibility: auto` sur les lignes. Seuil tenu → terminé.
- Étape 2 sinon : `react-virtuoso` dans `MailList`.
- Le test reste en CI comme garde-fou de régression.

### 8.4 `install.sh`

ShellCheck ; exécution non interactive en CI (`DOMAIN=localhost`) → vérifie client OAuth, login,
affichage DNS ; seconde exécution → idempotence.

## 9. CI (GitHub Actions)

1. Chaque push : lint, typecheck, Vitest.
2. PR et `main` : compose + Playwright + `install.sh`.
3. Tag `v*` : build et push `ghcr.io/<org>/stalmail-web` (`X.Y.Z`, `X.Y`, `latest`).

## 10. Versionnage et mises à jour

- **SemVer** unique pour le produit, tag git `vX.Y.Z`.
- Chaque release fige la version de Stalwart testée dans son `docker-compose.yml`.
- `0.x` tant que la V1 n'est pas éprouvée en production ; `1.0.0` ensuite.
- **Majeur** = action manuelle requise (nouvelle variable `.env` obligatoire, migration Stalwart,
  changement de ports).
- `.env` : `STALMAIL_VERSION` explicite, jamais `latest` en production.
- `install.sh upgrade [version]` : sauvegarde horodatée (volume Stalwart + `.env`) dans `backups/`
  → mise à jour de `STALMAIL_VERSION` → `pull` + `up -d` → contrôle de santé (Stalwart répond,
  login OAuth OK) → échec : retour automatique à la version précédente et restauration.
- Version affichée dans Aide (injectée au build depuis `package.json`).
- Pas de bannière « nouvelle version » en V1.
- Git : `main` toujours publiable, branches + PR, CI verte obligatoire, Conventional Commits,
  `CHANGELOG.md` manuel (release-please si le rythme augmente).

## 11. Points à vérifier à l'implémentation

1. Rechargement par Stalwart du certificat renouvelé par Caddy (§4.4).
2. Endpoint de révocation de token Stalwart (§5.7).
3. Chemin et fonctionnement de l'interface d'administration Stalwart derrière `ADMIN_PORT` (§4.3).
4. Endpoint API Stalwart pour récupérer les enregistrements DNS d'un domaine (§4.5).
5. Support du keyword `$pinned` et des couleurs de mailbox (sinon couleurs locales, déjà prévu).
