# Stalmail — spécification de conception (V1)

Date : 2026-09-30 · Statut : en revue (rév. 9, après plan 4d ; rév. 8 : après plan 4c ; rév. 7 : après plan 4b ; rév. 6 : après plan 4a ; rév. 5 : après plan 3 ; rév. 4 : après plan 2 ; rév. 3 : après spikes — voir `spikes/FINDINGS.md`)

## 1. Objectif

Une seule commande installe un serveur mail prêt à l'emploi pour un indépendant ou une PME :
**Stalwart** (serveur mail + administration) et **stalmail-web** (client webmail JMAP), derrière Caddy.

stalmail-web est un produit distribué et maintenu. Il se distingue par :

- **Vitesse** : chargement instantané, actions optimistes, raccourcis clavier, push temps réel.
- **Simplicité** : interface pour non-techniciens, installation guidée en CLI.

Hors V1 (V2+) : calendrier, contacts, résumés/réponses IA, « Reporter » (snooze), comptes d'autres
serveurs, assistant d'installation web, chiffrement PGP/S-MIME, synchronisation des réglages entre
appareils, langues autres que le français.

Conséquence assumée de l'absence de backend : les réglages d'apparence et de notification sont
propres à chaque appareil.

## 2. Existant

Le prototype Claude Design est importé dans `design/` (référence, non buildé) : React 18 UMD + Babel
navigateur, ~7 000 lignes, données simulées.

**Repris** : `mail.css` (thèmes, accent, densité), icônes, Sidebar, MailList (Row, swipe, filtres de
date, squelettes), Reader, Composer, Settings, Help, étapes email → mot de passe de
`mail-addaccount.jsx`, raccourcis clavier.

**Retiré** (ne pas porter, pas de code mort) :

- `tweaks-panel.jsx` (outil Claude Design) et `mail-data.jsx` (sauf ses générateurs, réutilisés par
  `seed.ts`).
- Reporter / snooze : barre du lecteur, menu de ligne, `SNOOZE_OPTIONS`, dossier « En attente ».
- IA : résumé, réponses suggérées, « Générer un brouillon », « Améliorer », section Intelligence des
  réglages.
- Calendrier et Contacts (entrées « Espaces » de la sidebar, `mail-contacts.jsx`, `CalendarView`).
- Multi-compte multi-serveur : `AddAccountView` réduit à email → mot de passe → TOTP ; retirer les
  7 méthodes alternatives (SSO, clé d'accès, SMS, QR…) et « comptes trouvés sur cet appareil ».
- Actions « Ignorer », « Filtrer », « Bloquer », « Hameçonnage », menu « Options d'envoi ».
- Simulations : latence, arrivée de mails, dates codées en dur (`2026-06-08`, `FR_MONTHS`).
- Le monolithe `App` (découpé, §7).

## 3. Structure du dépôt

```
stalmail/
├── web/                 # SPA Vite + React + TypeScript (src/jmap, src/app, src/ui ; e2e/ Playwright, e2e/seed.ts)
├── design/              # prototype de référence
├── setup/               # assistant d'installation web (server.py, wizard.py, Caddyfile) — spec 2026-12-09
├── setup.sh             # installation en une ligne (curl … | sudo bash) : prérequis, clone, assistant web
├── scripts/dev-stalwart.sh       # Stalwart local prêt pour `vite dev` (alice, compte TOTP, client OAuth)
├── scripts/check-stalwart-pin.sh # CI : empreinte de l'image Stalwart épinglée
├── scripts/ci-wait-ports.sh      # CI : ports libres avant les tests de bout en bout
├── tests/               # unit.sh, stack.sh, e2e-install.sh (§8.4), e2e-web.sh, e2e-migrate.sh, e2e-setup.sh,
│                        # setup-unit.sh, test_setup.py, fixtures/
├── spikes/              # spikes de validation (FINDINGS.md)
├── docs/superpowers/    # specs/ et plans/ (conception et plans de chaque version)
├── Dockerfile           # build web/ → image caddy:2 + dist/ + Caddyfile
├── Caddyfile
├── docker-compose.yml
├── compose.dev.yml      # Stalwart seul, pour `vite dev`
├── compose.setup.yml    # surcharge pendant l'assistant web : ouvre /setup/ dans stalmail-web
├── install.sh
├── upgrade-stops        # versions de passage obligatoires pour `upgrade` (spec 2026-11-01)
├── release-signers      # clés SSH autorisées à signer les étiquettes de version
├── VERSION              # version du produit (source de STALMAIL_VERSION)
├── README.md
└── CHANGELOG.md
```

## 4. Déploiement

### 4.1 Conteneurs

| Service | Image | Ports publics |
|---|---|---|
| `stalwart` | `stalwartlabs/stalwart:v0.16.24@sha256:ec011be2…` (tag **et** digest, FINDINGS §1) | 25, 465, 993, 4190 ; `ADMIN_PORT` → listener HTTPS natif de Stalwart. Pas de 587 : la soumission passe par 465 (TLS implicite) |
| `stalmail-web` | `stalmail-web:<STALMAIL_VERSION>`, construit sur le serveur (`build: .`) par `install.sh` ; la même image est publiée à chaque version sur `ghcr.io/<org>/stalmail-web` (§9), sans être utilisée par l'installation (fonctionne avec un dépôt privé, sans jeton) | 80, `WEBMAIL_PORT` |

- Le listener HTTP interne de Stalwart (`stalwart:8080`) n'est jamais publié : il ne sert qu'à Caddy.
  L'API d'administration est publiée sur `127.0.0.1:${STALWART_API_PORT:-18080}` (loopback) pour `install.sh`.
- L'administration est servie **directement par Stalwart** sur son listener HTTPS natif (`/admin`),
  publié sur `ADMIN_PORT`, avec le certificat de Stalwart (§4.4). Caddy ne la proxifie pas : elle
  peut être fermée au pare-feu ou réservée à un VPN indépendamment du webmail.
- Les deux services : `restart: unless-stopped`, `logging` json-file avec `max-size: 10m`,
  `max-file: 3`, `healthcheck` (Stalwart : HTTP sur `:8080` ; Caddy : `/` sur le port interne).
- Pas de base de données supplémentaire, pas de backend stalmail-web.

### 4.2 Variables (`.env`)

```env
STALMAIL_VERSION=0.1.0
MAIL_HOSTNAME=mail.exemple.fr   # hôte du serveur : A, PTR, certificats, URL du webmail
MAIL_DOMAIN=exemple.fr          # domaine des adresses : MX, SPF, DKIM, DMARC
ADMIN_EMAIL=moi@exemple.fr      # premier utilisateur
ADMIN_EMAIL_PASSWORD=           # généré par install.sh (affiché une seule fois)
WEBMAIL_PORT=443
ADMIN_PORT=8443
STALWART_API_PORT=18080         # API d'administration, sur 127.0.0.1 uniquement
TLS_MODE=auto                   # `internal` si MAIL_HOSTNAME=localhost (dev, CI)
ACME_DIRECTORY=https://acme-v02.api.letsencrypt.org/directory
# Relais SMTP sortant (optionnel, proposé si le port 25 sortant est fermé)
RELAY_HOST=
RELAY_PORT=587
RELAY_USER=
RELAY_PASS=
STALWART_ADMIN=admin@<MAIL_DOMAIN>:<généré par Stalwart au bootstrap>
STALWART_RECOVERY_ADMIN=        # temporaire : rempli par install.sh pour le bootstrap, puis vidé (§4.5.5)
```

- Valeurs écrites entre apostrophes (littérales pour Compose) ; l'apostrophe est refusée dans une valeur.
  `.env` est en `0600`.
- Défaut de `MAIL_DOMAIN` à l'installation : `MAIL_HOSTNAME` sans son premier label.
- Le port 80 reste ouvert (challenges ACME HTTP-01 de Caddy et de Stalwart, redirection HTTPS).
- Le 25 est imposé par la livraison MX ; le 587 n'est pas publié (465 suffit pour la soumission).

### 4.3 Routage Caddy (hôte `MAIL_HOSTNAME`)

Port 80 :

- `/.well-known/acme-challenge/*` : challenges de Caddy résolus par Caddy ; les autres tokens
  proxifiés vers `stalwart:8080` (challenge ACME de Stalwart, §4.4).
- tout le reste → redirection HTTPS.

Sur `WEBMAIL_PORT` :

- `/.well-known/jmap`, `/.well-known/oauth-*`, `/jmap/*`, `/auth/*`, `/api/*` → `stalwart:8080`
- `/config.json` → réponse de Caddy `{"accountUrl":"https://MAIL_HOSTNAME:ADMIN_PORT/account/"}` (lien de l'espace compte, §7.4)
- tout le reste → `dist/`, fallback `index.html`
- en-têtes :
  - CSP `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
    img-src 'self' data: blob: https:; font-src 'self'; object-src 'none'; base-uri 'none';
    form-action 'self'; frame-ancestors 'none'` (l'iframe `srcdoc` hérite de la CSP : les styles
    inline des mails doivent passer, jamais les scripts ; `https:` en `img-src` ne sert qu'après clic
    « Afficher les images »)
  - `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`,
    `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`
- cache : `index.html` et `manifest.webmanifest` en `no-cache`, assets hashés en `immutable`
- polices (Onest, etc.) auto-hébergées dans `dist/` : aucune ressource externe (CSP + vie privée)

Mode `MAIL_HOSTNAME=localhost` : `tls internal` (dev local et CI), certificats auto-signés des deux
côtés.

### 4.4 Certificats

- Caddy obtient son certificat pour `MAIL_HOSTNAME` (webmail).
- **Stalwart obtient son propre certificat** pour `MAIL_HOSTNAME` via son ACME natif (HTTP-01), le
  challenge transitant par Caddy sur le port 80 (§4.3). Il sert SMTP, IMAP, Sieve et `ADMIN_PORT`,
  et le renouvellement/rechargement est natif. Deux certificats indépendants, aucun partage.
- **Validé par spike** (FINDINGS §6) : Caddy intercepte ses propres tokens, tout autre
  `/.well-known/acme-challenge/*` est relayé à `stalwart:8080`. Configuration Stalwart :
  `x:AcmeProvider {directory, challengeType:"Http01", contact}` puis, sur le `x:Domain`,
  `certificateManagement: {"@type":"Automatic", acmeProviderId, subjectAlternativeNames:{MAIL_HOSTNAME:true}}`.
  **Ne pas** laisser `x:Bootstrap.requestTlsCertificate` à `true` (défaut `TlsAlpn01`, 443 pris par Caddy).
- Renouvellement : natif (`renewBefore`), non observé en spike → à vérifier en staging Let's Encrypt.

### 4.5 `install.sh`

Commandes : `install.sh` (installation), `install.sh status`, `install.sh backup`,
`install.sh upgrade <version>` (§10).

Installation (idempotente, relançable ; mode non interactif via variables d'environnement) :

1. Vérifie Docker, la disponibilité des ports et l'espace disque.
2. Demande `MAIL_HOSTNAME`, `MAIL_DOMAIN` (défaut dérivé), `ADMIN_EMAIL`, et **valide** avant toute
   action : `ADMIN_EMAIL` doit être sur `MAIL_DOMAIN` (sinon refus explicite) et sa partie locale ne doit
   pas être `admin` (réservée à l'admin permanent créé par le bootstrap : collision, compte utilisateur
   jamais créé).
3. Génère `.env` (fichier `0600`) avec le mot de passe du premier utilisateur (aléatoire) et un
   `STALWART_RECOVERY_ADMIN` **temporaire** (aléatoire), utilisé uniquement pour le bootstrap.
   Le `docker-compose.yml` de prod ne donne **aucune** valeur par défaut à cette variable
   (`${STALWART_RECOVERY_ADMIN:-}` : absente = désactivée) ; seul `compose.dev.yml` en a une.
4. `docker compose up -d`, attend le healthcheck de Stalwart.
5. API d'administration = `POST /jmap/` (JMAP, `using: [core, urn:stalwart:jmap]`, **pas** `/api`).
   - **Bootstrap** (instance neuve, seul `x:Bootstrap` accessible) : `x:Bootstrap/set` update `singleton`
     `{serverHostname: MAIL_HOSTNAME, defaultDomain: MAIL_DOMAIN, requestTlsCertificate: false}` →
     Stalwart renvoie un admin permanent `admin@MAIL_DOMAIN` + mot de passe. Ordre **imposé** (sinon
     une interruption fait perdre le secret et bloque l'instance) :
     1. écrire `STALWART_ADMIN` dans `.env` (écriture atomique : fichier temporaire + `mv`) ;
     2. seulement ensuite vider `STALWART_RECOVERY_ADMIN` dans `.env` ;
     3. **recréer** le conteneur (`docker compose up -d --force-recreate stalwart` ; `restart` ne relit
        pas l'environnement) : sortie du mode bootstrap et désactivation de l'admin de secours ;
     4. vérifier : admin permanent → 200, ancien admin de secours → 401 ;
     5. afficher le mot de passe de l'admin permanent **une seule fois**, avec l'emplacement où il est
        conservé (`.env`).
     **Reprise après interruption** : la réponse brute de `x:Bootstrap/set` est écrite dans
     `.bootstrap-response.json` (`0600`, créé avec `umask 077` **avant** l'appel, ignoré par git) avant
     tout traitement. Une relance qui trouve ce fichier reprend à l'étape 1 à partir de son contenu, puis
     le supprime une fois l'étape 4 validée. Seul un arrêt pendant l'appel HTTP lui-même impose la
     récupération manuelle documentée dans le README (redémarrer avec `STALWART_RECOVERY_ADMIN`,
     réinitialiser le mot de passe admin).
   - **Secrets hors ligne de commande** : aucun identifiant en argument de processus (visible dans
     `ps`). Les appels `curl` lisent l'auth via `--netrc-file` (fichier temporaire `0600`, supprimé par
     `trap`) et les corps JSON contenant des secrets via `--data @-` (stdin).
     Le domaine `MAIL_DOMAIN` est créé par le bootstrap (DKIM Ed25519 + RSA automatique).
     Auth Basic de l'admin permanent et refus de l'admin de secours après recréation : vérifiés
     (FINDINGS §1).
   - Puis, chaque création précédée d'un `x:…/query` (filtres `name` / `clientId`) :
     - `x:Account` `{"@type":"User", name: <partie locale d'ADMIN_EMAIL>, domainId,
       credentials:{"0":{"@type":"Password",secret}}, aliases:{"0":{name:"postmaster",domainId},
       "1":{name:"abuse",domainId}}}` ;
     - `x:OAuthClient` `{clientId:"stalmail-web", redirectUris:{<origine normalisée>:true}, contacts:{}}`
       — origine `https://MAIL_HOSTNAME` sans `:443`, sinon `https://MAIL_HOSTNAME:WEBMAIL_PORT` ;
     - ACME (§4.4) : `x:AcmeProvider` Let's Encrypt en `Http01` + `certificateManagement` du domaine ;
     - relais : `x:MtaRoute` `{"@type":"Relay", name:"relay", address, port, authUsername,
       authSecret:{"@type":"Value",…}}` (sans identifiant : `authSecret:{"@type":"None"}`), rattaché par
       `x:MtaOutboundStrategy.route.else = "'relay'"`. Séquence : stratégie remise à `'mx'` d'abord, route
       existante détruite puis recréée, stratégie basculée sur `'relay'` **seulement après** une création
       réussie (jamais de mail sortant orphelin). Sans `RELAY_HOST` : `'mx'`. `RELAY_PORT` doit être numérique.
   - Purge Corbeille/Indésirables : rien à faire, `x:DataRetention.expungeTrashAfter` vaut 30 jours par
     défaut (mentionné dans le README).
6. Affiche les enregistrements DNS extraits de `dnsZoneFile` (`x:Domain/get`). Format **zone BIND**
   (noms absolus, DKIM RSA sur plusieurs lignes entre parenthèses : parser les parenthèses, pas de
   grep ligne à ligne). **Filtrés à MX, SPF (domaine et hôte), DKIM (×2), DMARC**, plus l'enregistrement
   A de `MAIL_HOSTNAME`. SRV, MTA-STS, TLS-RPT, `ua-auto-config`, autoconfig et autodiscover ne sont
   pas affichés en V1.
7. **Diagnostic de délivrabilité** :
   - port 25 sortant (connexion TCP vers un MX public, timeout 5 s) ;
   - A(`MAIL_HOSTNAME`) = IP publique du serveur ;
   - PTR(IP publique) = `MAIL_HOSTNAME`.
   Si le port 25 sortant est fermé : explique la situation (hébergeurs et FAI qui bloquent) et
   propose de saisir `RELAY_*` puis réapplique l'étape 5. Si le PTR ne correspond pas : indique
   comment le configurer chez l'hébergeur. Les écarts DNS sont des avertissements, pas des erreurs
   (propagation).

`install.sh status` : état des conteneurs, espace disque, dates d'expiration des certificats, relance
du diagnostic de l'étape 7. Ne demande jamais de saisie. Si les volumes ont été effacés, indique comment
relancer le bootstrap. Les commandes `docker compose` reçoivent `--env-file`. Une valeur
`STALMAIL_VERSION` exportée dans l'environnement est ignorée (seule celle de `.env` fait foi). Le relais
sortant déjà présent est mis à jour en place (`x:MtaRoute/set` update, secret masqué à la relecture).

## 5. Authentification

L'UI de connexion est celle du design ; aucune authentification Basic.

1. Email + mot de passe → `POST /api/auth`
   `{type:"authCode", accountName, accountSecret, clientId:"stalmail-web", redirectUri, codeChallenge, codeChallengeMethod:"S256"}`.
2. Réponse `mfaRequired` → **écran TOTP** (un champ 6 chiffres, à concevoir : absent du prototype) →
   même requête avec `mfaToken`.
3. Réponse `authenticated` → champ **`client_code`** (snake_case ; la doc Stalwart écrit à tort
   `clientCode`) → `POST /auth/token`
   (`grant_type=authorization_code`, `code`, `code_verifier`, `redirect_uri`, `client_id`) → access
   token + refresh token. Le secret TOTP est le champ `otpAuth` (URL `otpauth://`) de la credential
   `Password` de `x:Account` ; il doit faire **au moins 128 bits**, sinon tout code est refusé.
4. Identifiants invalides = HTTP 200 `{"type":"failure"}` (pas de 401) ; 429 = trop de tentatives.
   Erreurs de `/auth/token` : `access_denied` (code inconnu/expiré), `invalid_client`, `invalid_grant`.
   Messages distincts (identifiants invalides, trop de tentatives —
   Stalwart limite les essais, pas de fail2ban côté stalmail).
5. Le mot de passe est effacé de la mémoire après l'étape 1 ou 2 (au plus tard après le succès) ; il
   n'est jamais stocké.
6. Access token **en mémoire uniquement** ; refresh token en `localStorage` (protégé par la CSP et
   l'iframe sandbox des mails).
7. **Renouvellement** (stalw.art *OAuth › Tokens*, objet `OidcProvider`, `crates/http/src/auth/oauth/token.rs`) :
   chaque `grant_type=refresh_token` renvoie un **nouvel access token** ; un **nouveau refresh token
   seulement** quand le restant passe sous `refreshTokenRenewal` (4 j par défaut) ; l'ancien reste valide
   jusqu'à son expiration ; un refresh token invalide donne 400 `invalid_grant`. Le client :
   - ne remplace le refresh token stocké **que si la réponse en fournit un** ;
   - programme le renouvellement à `max(expires_in − 60, expires_in / 2)` s (`expires_in` non fini ou
     ≤ 0 → 3600), délai plafonné à 2^31−1 ms ;
   - relit le refresh token dans `localStorage` avant chaque renouvellement (un autre onglet a pu le
     faire tourner) et écoute l'évènement `storage` pour partager la session entre onglets ;
   - n'efface la session (`denied`) que sur HTTP 400/401 (`invalid_grant`) ; 429, 408, autres 4xx, 5xx et
     erreurs réseau conservent la session et déclenchent un nouvel essai 30 s plus tard ;
   - un compteur de génération écarte tout renouvellement qui se termine après une déconnexion.
8. Appels JMAP : `Authorization: Bearer`. Sur 401 malgré tout : un seul refresh puis rejeu ; échec →
   écran de connexion.
9. **Déconnexion locale uniquement** (Stalwart n'a pas d'endpoint de révocation) : suppression des
   tokens ; libellé UI « Se déconnecter de cet appareil ».

Au démarrage, `main` attend au plus 3 s le renouvellement initial (pas d'écran de connexion fugace au
rechargement) ; `App` réinitialise `client` et `store` quand l'authentification passe à faux.

En dev (`vite dev`), `redirectUri` en `http://localhost:5173` est accepté par Stalwart parce que PKCE
est présent (FINDINGS §3) ; il doit figurer dans les `redirectUris` du client de dev.

Durées par défaut Stalwart : access 1 h (`expires_in: 3600`, vérifié), refresh 30 j. `/api/auth` appartient à l'API récente de
Stalwart : la version de Stalwart est figée par release.

## 6. Couche JMAP (`web/src/jmap/`)

Aucune dépendance externe.

- **`auth.ts`** : flux §5, PKCE, refresh.
- **`client.ts`** : récupère la session (`/.well-known/jmap`) au démarrage (comptes, capacités,
  `downloadUrl`, `uploadUrl`, `eventSourceUrl`). `request(calls)` envoie un lot d'appels en une
  requête avec back-references (`#ids`). Gestion du 401 (§5.8). Les URL de la session sont
  absolues sur `https://serverHostname/…` **sans le port du webmail** : elles sont **toujours**
  réécrites vers l'origine courante (prod comme dev ; on garde `pathname + search`). `reset()` à la
  déconnexion.
- **`store.ts`** : maps par type (`Mailbox`, `Email`, `Thread`, `Identity`) avec leur `state`.
  Abonnement des composants via `useSyncExternalStore`. **Périmètre du plan 3 : cache + invalidation
  par `/changes`** (boîtes et liste de réception) ; les mises à jour optimistes et « Annuler » arrivent
  au plan 4 avec les actions qui les utilisent. `reset()` à la déconnexion ; une erreur de synchro
  transitoire est ignorée (le prochain évènement push réessaie).
- **`push.ts`** : **`fetch` avec Bearer** sur `eventSourceUrl` (`types=Email,Mailbox`,
  `closeafter=no`, `ping=30` — minimum imposé par Stalwart), flux `text/event-stream` lu via `ReadableStream` et parsé à la main.
  `EventSource` natif exclu : il ne peut pas envoyer d'en-tête `Authorization` et Stalwart n'offre
  pas de ticket pour ce point d'accès. Validé par spike (FINDINGS §5) : évènement
  `event: state` / `data: {"@type":"StateChange","changed":{<accountId>:{"Email":…,"Mailbox":…,"Thread":…,"EmailDelivery":…}}}`
  environ 2 s après livraison ; `event: ping` / `data: {"interval":<ms>}` ; fin de flux immédiatement
  détectée au redémarrage du serveur. Sur `StateChange` : `Email/changes`, `Mailbox/changes`,
  fusion, invalidation des listes touchées. Absence de ping pendant 2 × l'intervalle ou coupure →
  reconnexion avec backoff exponentiel (plafonné à 30 s) puis rattrapage `/changes` depuis le dernier
  `state`. Le chien de garde est armé **avant** la connexion ; une URL vide compte comme une tentative
  échouée ; un `onChange` de rattrapage est émis à chaque connexion, la première comprise (un changement survenu pendant l'ouverture du flux n'est pas notifié).
  `cannotCalculateChanges` → rechargement complet du type concerné.

**Chargement de la liste** (un seul aller-retour) :
`Email/query` (`collapseThreads: true`, par pages de 50) → `Email/get` avec `properties` réduites
(`id threadId mailboxIds keywords from to subject receivedAt preview hasAttachment`) → `Thread/get`
(nombre de messages du fil). Listes mises en cache par (compte, filtre, tri).

**Épinglés** : deux `Email/query` dans le même lot (`hasKeyword: $pinned` puis le reste, avec
`notKeyword: $pinned`), concaténés. `$pinned` est posé sur l'email représentatif du fil dans la vue.
La requête des autres fils (`notKeyword: $pinned`) peut renvoyer un autre email d'un fil épinglé : le client
écarte tout fil déjà présent, y compris d'une page à l'autre.

**Lecture d'un fil** : `Email/get` des `emailIds` du thread avec `fetchHTMLBodyValues`,
`fetchTextBodyValues`, `maxBodyValueBytes` (256 Ko ; au-delà, lien « Afficher tout le message »).

**Actions par conversation** : archiver, supprimer, spam, étiqueter, « lu » s'appliquent à **tous** les
`emailIds` du `Thread` (un seul `Email/set`). Favori, épingle et « non lu » : posés sur l'email
représentatif du fil dans la vue (celui que renvoie `collapseThreads`), retirés de tous les emails du fil.

Sémantique des déplacements (par email du fil, calculée sur l'état serveur relu juste avant l'`Email/set`) :
archiver = retirer de la réception et ajouter Archive (étiquettes conservées) ; supprimer et spam =
remplacer toutes les boîtes par Corbeille / Indésirables (spam pose aussi `$junk`, retire `$notjunk`) ;
restaurer (« Déplacer vers la réception », « Ce n'est pas un spam », depuis Archivés / Indésirables /
Corbeille) = retirer Archive, Indésirables et Corbeille, ajouter la réception (`$notjunk` si l'email venait
des Indésirables) ; dans la Corbeille, « Supprimer définitivement » (`Email/set` destroy) après
confirmation, sans annulation ; retirer la dernière étiquette d'un email qui n'est dans aucune autre boîte
le range dans Archive. La boîte Archive est créée à la demande (`Mailbox/set`, rôle `archive`) : Stalwart
n'en crée pas pour un nouveau compte.

**Mises à jour optimistes** : l'action s'applique immédiatement au store, puis `Email/set`. Échec →
rollback local + toast d'erreur. **« Annuler »** envoie au serveur le patch inverse (seulement les chemins
que l'action a changés, remis à leur valeur précédente) : ce n'est pas un simple rollback local.
La synchronisation (`/changes`) attend la fin des actions en cours. Les emails visés sont relus juste avant
l'`Email/set` ; une modification faite ailleurs entre-temps est conservée (issue #10). Après un changement
de compte, « Annuler » est refusé (ids de l'ancien compte) et l'action en cours est abandonnée.

**Correspondance design → JMAP**

| Design | JMAP |
|---|---|
| Dossiers système | `Mailbox` avec `role` : inbox, sent, drafts, archive, junk, trash |
| Étiquettes | `Mailbox` sans `role` (un email peut être dans plusieurs : `mailboxIds`) |
| Couleur d'étiquette | pas de `color` sur `Mailbox` : défaut = hash(nom) → palette du design (identique sur tous les appareils), surcharge en `localStorage` |
| Favoris | requête `hasKeyword: $flagged` (pas une mailbox) |
| Lu / favori / épinglé | keywords `$seen`, `$flagged`, `$pinned` |
| Recherche | `Email/query` filtre `text` (plein texte serveur) |
| Envoi | `Email/set` (brouillon) + `EmailSubmission/set` (`onSuccessUpdateEmail` → Envoyés) ; enveloppe explicite (À + Cc + Cci) ; Cci absent des en-têtes |
| Annulation d'envoi | soumission immédiate avec `HOLDFOR` (extension `FUTURERELEASE`) ; « Annuler » = `EmailSubmission/set` `undoStatus: canceled` + retour en Brouillons ; délai 0 / 10 / 30 s (défaut 10, `localStorage` `stalmail.sendDelay`) |
| Signature, nom, réponse-à | `Identity/set` (`htmlSignature`, `name`, `replyTo`) |
| Sélecteur de compte | comptes de courrier de la session JMAP (le sien, ses groupes, boîtes partagées par `shareWith`) ; compte actif = `accountId` de tous les appels, gardé par onglet (`sessionStorage`) ; au changement, sélection vidée, brouillons et identité de l'ancien compte ignorés ; boîtes partagées hors flux push dans Stalwart 0.16 → relève toutes les 60 s hors compte personnel ; envoi avec l'identité du compte actif (aucune sur une boîte partagée par `shareWith` : envoi refusé) |

## 7. Front (`web/src/`)

> **Plan 3 (livré)** : `jmap/`, `ui/{Login,Inbox,icons}.tsx`, `app/App.tsx`, `strings.ts`, `mail.css`,
> `main.tsx`. `Inbox.tsx` était une **vue provisoire** (liste de sujets, compteur, déconnexion), remplacée
> au plan 4a par le portage du design (liste, lecteur, barre latérale). Le reste de l'arborescence ci-dessous est la cible.
>
> **Plan 4a (livré)** : routes, barre latérale (compteurs : non lus en Réception et Indésirables,
> brouillons), liste (recherche, filtres, période, tri, pagination, sélection), lecteur, actions
> optimistes avec annulation, étiquettes, clavier. Rédaction : plan 4b ; Réglages, Aide, PWA, polices,
> performance, release : plan 4c. Nom affiché = partie locale de l'adresse jusqu'au profil (4c).
>
> **Plan 4b (livré)** : éditeur, envoi annulable côté serveur, brouillons automatiques, pièces jointes et images intégrées, réponse rapide, répondre à tous, transfert, raccourcis `c` et Ctrl+Entrée.
>
> **Plan 4c (livré)** : Réglages (§7.4), Aide et raccourci `?` (version affichée), notifications d'arrivée (toast « Nouveau message », notification système, son), sélecteur de comptes, « Annuler » par correctif inverse (issue #10), corrections de l'issue #12. PWA, polices, performance et release : plan 4d.
>
> **Plan 4d (livré)** : PWA, polices auto-hébergées (choix dans Apparence), liste virtualisée (protocole §8.3), workflow de release GHCR, version 0.1.0.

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
├── strings.ts            # toutes les chaînes UI (FR)
├── mail.css              # copié du design (+ §7.5)
└── main.tsx
```

Dépendances d'exécution : `react`, `react-dom`, `dompurify`, `react-virtuoso` (retenu par le protocole §8.3).
Polices : `@fontsource-variable/*` (fichiers copiés au build).

**Langue** : français seul en V1. Chaînes centralisées dans `strings.ts` ; dates et durées via
`Intl.DateTimeFormat` / `Intl.RelativeTimeFormat` (locale `fr`). L'ajout d'une langue ne touche pas
les composants.

**PWA légère** : `manifest.webmanifest` + icônes + `theme-color` (installable Android/iOS), **pas de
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
/mail/:mailbox[/:threadId]     # :mailbox = rôle (inbox, sent, drafts, archive, junk, trash, starred)
/label/:id[/:threadId]         # :id = id JMAP de la mailbox
/search?q=…[&thread=<id>]       # lecture depuis une recherche
/settings/:section
/help
```

Retour navigateur/mobile ferme la lecture ; rechargement conserve la vue ; liens ouvrables dans un
nouvel onglet. Passage à react-router si les routes se multiplient (V2).

### 7.2 Affichage des messages (`MessageBody.tsx`)

- HTML → DOMPurify → `<iframe srcdoc>` avec
  `sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"`, **jamais** `allow-scripts`
  (même origine nécessaire pour ajuster la hauteur de l'iframe ; aucun script ne s'exécute).
- Le document du mail porte sa propre `<meta>` Content-Security-Policy : `default-src 'none'; style-src
  'unsafe-inline'; img-src data: blob:` (plus `https:` après un clic sur « Afficher les images »), filet de
  sécurité indépendant de l'analyse du CSS.
- Le CSS qui ne peut pas être analysé de façon fiable (tout échappement par barre oblique inverse,
  `image-set(`, `@import`) est supprimé et compté comme contenu bloqué.
- Liens ouverts dans un nouvel onglet (`target=_blank`, `rel=noopener noreferrer`).
- Images distantes bloquées par défaut (réécriture des `src`), bouton « Afficher les images ».
- Images `cid:` résolues vers les pièces jointes (blob).
- Mails texte : échappés, liens détectés.
- Pièces jointes : `fetch` Bearer sur `downloadUrl` → blob → object URL.

### 7.3 Rédaction

- Éditeur `contentEditable` du design ; `document.execCommand` assumé (déprécié mais fonctionnel
  dans tous les navigateurs cibles).
- Champs À / Cc / Cci : saisie libre découpée sur virgule/point-virgule, format `Nom <adresse>` ou
  `adresse` → `EmailAddress[]` ; adresses invalides signalées, envoi bloqué tant qu'il en reste.
- Envoi `multipart/alternative` (HTML + texte).
- Images collées ou insérées (`data:`) converties à l'envoi en pièces jointes inline `cid:` via
  `uploadUrl`.
- Pièces jointes via `uploadUrl`.
- Brouillon = `create` du nouveau + `destroy` de l'ancien (un Email est immuable), 1500 ms après la dernière modification, un enregistrement à la fois ; les erreurs d'enregistrement et d'envoi sont affichées et l'éditeur ne se ferme jamais tant qu'un brouillon n'est pas enregistré.
- Champs d'adresses vides omis (Stalwart refuse `null`).
- Tout HTML inséré dans l'éditeur (citation, signature, brouillon rouvert, collage) est assaini.
- Réponse rapide (texte, conservé par fil pendant la session) pour Répondre / Répondre à tous, avec passage à l'éditeur ; Transférer ouvre l'éditeur et reprend les pièces jointes.
- Un seul éditeur à la fois (« Un message est déjà en cours de rédaction »).
- Citation construite depuis le texte de l'original.
- Ouvrir un brouillon depuis Brouillons ouvre l'éditeur ; ses images intégrées sont conservées (corps verrouillé pendant leur chargement).
- Expéditeur : identité de l'adresse de connexion, nom seulement s'il diffère de l'adresse.

### 7.4 Réglages V1

| Section | Stockage |
|---|---|
| Profil (nom affiché, adresse de réponse) | `Identity` |
| Rédaction (signature, annulation d'envoi) | `Identity` / `localStorage` |
| Étiquettes (créer, renommer, recolorer, supprimer) | `Mailbox` (couleur : §6) |
| Apparence (thème, accent, densité, police, largeur) | `localStorage` |
| Notifications (bureau, son) | `localStorage` + API `Notification` |
| Confidentialité (blocage images) | `localStorage` ; mot de passe/2FA → lien vers l'espace compte Stalwart (`https://MAIL_HOSTNAME:ADMIN_PORT/account/`, lu dans `/config.json` servi par Caddy) |

« Tri et alertes » (règles, expéditeurs bloqués, réponse automatique) : voir `2026-12-15-tri-et-alertes-design.md`.

Écarts au prototype (plan 4c) : « Intelligence » retirée (pas d'IA) ; police de l'interface livrée au plan 4d (polices
auto-hébergées) ; « Couleur du compte », « Fuseau horaire », « Envoyer puis archiver », « Accusés de lecture »,
« Insérer automatiquement la signature » non repris (la signature s'insère par le bouton de l'éditeur ; elle est enregistrée en quittant les réglages, nouvel essai après un échec) ; supprimer
une étiquette ne supprime aucun message : ils sont d'abord sortis de l'étiquette par lots vérifiés (ceux qui n'étaient que sous elle passent dans Archivés), puis la boîte est détruite sans `onDestroyRemoveEmails` (un message arrivé entre-temps fait échouer la suppression au lieu d'être perdu) ; notifications
seulement pour le compte actif ; une arrivée ne remplace jamais un toast affiché.

### 7.5 Accessibilité (V1, produit « clavier d'abord »)

- Règle `:focus-visible` globale (absente du prototype).
- Liste : conteneur `role="listbox"`, lignes `role="option"` focusables (`tabIndex`, roving focus
  synchronisé avec j/k), `aria-selected`.
- `Entrée` ouvre la conversation (listé dans l'aide, non câblé dans le prototype).
- Popovers et modales : focus déplacé à l'ouverture, piégé, restitué à la fermeture ; `Échap` ferme.
- Toasts dans une région `aria-live="polite"` (dont « Annuler »).
- Boutons icônes : `aria-label` (les `title` du prototype ne suffisent pas).

## 8. Tests

### 8.1 Unitaires (Vitest)

- `auth.ts` : PKCE, branche `mfaRequired`, refresh proactif, refresh sur 401 avec une seule relance,
  relecture multi-onglets.
- `push.ts` : parseur `text/event-stream` (évènements fragmentés entre chunks, `ping`, reconnexion).
- `store.ts` : fusion `/changes`, rollback optimiste, « Annuler » = opération inverse, invalidation.
- `MessageBody` : corpus XSS (`<script>`, `on*=`, `javascript:`, SVG, CSS `url()`,
  `<meta refresh>`, `<base>`, `<form>`) → rien ne passe ; images distantes bloquées.
- Composer : parsing des destinataires.
- `useRoute` : lecture/écriture des 5 routes.

### 8.2 Bout en bout (Playwright contre une vraie installation : `install.sh` en localhost, build de production servi par Caddy ; `tests/e2e-web.sh`)

Scénarios 1–2 livrés au plan 3 ; 4 (archiver + annuler, étiqueter un fil de deux messages, lu/non lu, recherche), 5 (390 px) au plan 4a ; 3 et 6 (rédaction comprise) au plan 4b ; réglages, aide, arrivées et compte de groupe au plan 4c ; le 7 (performance) et la PWA au plan 4d.

1. Connexion, dont compte avec 2FA TOTP.
2. Mail envoyé en SMTP → visible sans rechargement (push).
3. Rédaction, envoi, annulation pendant le délai.
4. Archiver + annuler (vérifié côté serveur) ; étiqueter un fil de plusieurs messages ; lu/non lu ;
   recherche.
5. Viewport 390 px : retour navigateur ferme la lecture.
6. Parcours complet au clavier seul (ouvrir, naviguer, archiver, rédiger, envoyer).
7. Test de performance §8.3.

### 8.3 Protocole de performance (décide de la virtualisation)

- `seed.ts` : paliers 1 000 / 10 000 / 50 000 mails.
- Playwright scrolle jusqu'à 1 000 / 3 000 / 5 000 lignes chargées et relève : nœuds DOM, long tasks
  (`PerformanceObserver`), INP sur `j`, tas JS.
- **Seuil** (à 3 000 lignes) : INP < 100 ms et aucune long task > 100 ms pendant le scroll.
- Étape 1 : `content-visibility: auto` + `contain-intrinsic-size` sur les lignes. Seuil tenu →
  terminé.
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
utilisateur, alias, client OAuth, login, affichage DNS ; seconde exécution → idempotence ;
`backup` puis `upgrade` vers la même version → contrôle de santé OK.

## 9. CI (GitHub Actions)

1. Chaque push (job `web`, `.github/workflows/web.yml`) : typecheck, Vitest. « lint » = `tsc --noEmit` (pas d'ESLint en V1).
2. PR et `main` : Playwright (`tests/e2e-web.sh`, job `web`) ; job `install` (`.github/workflows/install.yml`) : ShellCheck,
   `tests/unit.sh`, `tests/stack.sh`, `tests/e2e-install.sh`.
3. Tag `v*` (`.github/workflows/release.yml`) : vérifie tag = `VERSION` = `web/package.json`, puis build et push
   `ghcr.io/<org>/stalmail-web` (`X.Y.Z`, `X.Y`, `latest`). `tests/unit.sh` vérifie aussi `VERSION` = `web/package.json`.

## 10. Versionnage, sauvegardes et mises à jour

**Versionnage**

- Installation par `git clone` (README) ; `VERSION` porte la version du produit.
- **SemVer** unique pour le produit, tag git `vX.Y.Z`.
- Chaque release fige la version de Stalwart testée dans son `docker-compose.yml`.
- `0.x` tant que la V1 n'est pas éprouvée en production ; `1.0.0` ensuite.
- **Majeur** = action manuelle requise (nouvelle variable `.env` obligatoire, migration Stalwart,
  changement de ports).
- `.env` : `STALMAIL_VERSION` explicite, jamais `latest` en production.
- Version affichée dans Aide (injectée au build depuis `package.json`).
- Bandeau « nouvelle version » depuis la 1.1.2 : le webmail compare le script haché de `index.html` au sien (retour au premier plan, toutes les 30 min) et propose de recharger, sans jamais forcer.

**Sauvegardes : `install.sh backup`**

- Arrêt de Stalwart (`docker compose stop stalwart`, coupure de quelques secondes) → archive des
  volumes de données **et de configuration** + `.env` dans `backups/<horodatage>.tar.gz` (`0600`) →
  redémarrage. Écriture atomique (`.part` puis renommage) : jamais d'archive partielle. Une copie à chaud de
  RocksDB n'est pas garantie cohérente. Sûre face à Ctrl-C (Stalwart est redémarré) ; noms
  d'archive uniques.
- L'externalisation (restic, rclone…) est documentée dans le README, hors périmètre du script.

**Mise à jour : `install.sh upgrade [version]`**

0. `install.sh` s'exécute depuis une copie temporaire (le `git checkout` réécrit le script). Se fait sur une
   installation par `git clone`.
1. Contrôle de santé de l'installation actuelle (celui de l'étape 5) : en cas d'échec, refus avant toute
   modification (sinon un défaut préexistant déclencherait un rollback destructeur). Affiche les notes de migration du `CHANGELOG.md` entre la version installée et la cible ; demande
   confirmation.
2. **Refuse** si la cible fait sauter plus d'une version mineure de Stalwart (les montées de Stalwart
   peuvent comporter des étapes manuelles et des migrations de données) : le message nomme la
   prochaine mineure autorisée (version de stalmail à installer d'abord).
3. `git checkout v<version>` → `docker compose pull` + `build` (le webmail est construit localement, §4.1, et étiqueté avec la version cible : l'image de la version installée reste intacte).
   Échec → retour au commit précédent, volumes et `.env` non touchés (aucune sauvegarde prise).
4. `install.sh backup` (après pull/build : le courrier reçu pendant la mise à jour et perdu en cas de
   rollback se limite au redémarrage) → met à jour `STALMAIL_VERSION` → `up -d`.
5. Contrôle de santé : healthchecks OK + login OAuth réussi.
6. Échec → arrêt, retour au commit précédent, **restauration de la sauvegarde de l'étape 4** et
   contrôle de santé (le rollback d'image seul ne suffit pas après une migration de données). L'archive
   est **validée avant toute restauration** : si elle est illisible, les volumes ne sont pas touchés et
   l'intervention manuelle est signalée. Le rollback rétablit la branche d'origine ; après une mise à
   jour réussie, l'image précédente du webmail est supprimée.
7. Interruption (Ctrl-C, SIGTERM) : avant la fin de la sauvegarde, retour au commit précédent (rien
   n'a été modifié, Stalwart est redémarré s'il était arrêté pour la sauvegarde) ; après, même
   restauration qu'un échec (étape 6).

**Git et changelog** : `main` toujours publiable, branches + PR, CI verte obligatoire, Conventional
Commits, `CHANGELOG.md` manuel avec une section « Migration » par release (release-please si le
rythme augmente).

**RGPD** (README) : l'exploitant du serveur est responsable de traitement ; stalmail-web ne charge
aucune ressource externe et n'envoie aucune télémétrie ; purge Corbeille/Indésirables activée par défaut
(30 jours, `x:DataRetention.expungeTrashAfter`, réglable ; README).

## 11. Points tranchés

Par la relecture d'architecture puis par les spikes du 2026-09-30 (détails et preuves :
`spikes/FINDINGS.md`) :

| Point | Résultat |
|---|---|
| Rechargement des certificats | ACME natif Stalwart en `Http01`, relayé par Caddy : validé (§4.4) |
| Révocation de token | Aucun endpoint → déconnexion locale (§5.9) |
| Admin permanent | Auth Basic sur `/jmap/` : validée ; admin de secours refusé (401) après recréation sans la variable : validé (§4.5.5) |
| Admin Stalwart | Servie sous `/admin` par Stalwart → publiée en natif sur `ADMIN_PORT` (§4.1) |
| API d'administration | `POST /jmap/`, bootstrap par `x:Bootstrap` + redémarrage : validé (§4.5) |
| Enregistrements DNS | `x:Domain/get` → `dnsZoneFile` (zone BIND), filtré (§4.5.6) |
| Couleurs d'étiquettes | Pas de `color` sur `Mailbox` → hash(nom) + surcharge locale (§6) |
| Push | `fetch` + Bearer + `ReadableStream` : validé, ping ≥ 30 s (§6) |
| Épinglés / favoris | `hasKeyword` / `notKeyword` + `collapseThreads` en un lot : validé (§6) |
| Boîtes par défaut | Pas d'Archive pour un nouveau compte → créée à la demande : docs (`defaultFolders`) + essai réel |
| Épinglés + `collapseThreads` | `notKeyword: $pinned` renvoie un autre email d'un fil épinglé → dédoublonnage client : essai réel |
| Ressources distantes dans le CSS des mails | Formes CSS hors d'atteinte des expressions régulières (image-set, échappements, continuation de chaîne) prouvées dans Chromium → CSP propre au document du mail + rejet du CSS non analysable : revue de la tâche 4 du plan 4a |
| Envoi différé | `FUTURERELEASE` (`HOLDFOR`) + `undoStatus: canceled` : rien n'est livré, essai réel |
| Message-ID | attribué par le serveur à un `Email/set create` : essai réel |
| Champs d'adresses | `null` refusé (`invalidProperties`) → propriété omise : essai réel |
| Relais sortant | `x:MtaRoute` Relay + `x:MtaOutboundStrategy.route.else` (§4.5.5) : validé par e2e |
| Réponse `/api/auth` | Champ `client_code` (et non `clientCode`) (§5.3) |
| Renouvellement OAuth | Nouvel access token à chaque fois, refresh token renouvelé sous 4 j, invalide → 400 `invalid_grant` : docs + code + essai réel (§5.7) |
| TOTP | `otpAuth` sur la credential `Password`, secret ≥ 128 bits : essai réel (§5.3) |
| Mise à jour de relais | `x:MtaRoute/set` update en place : essai réel (§4.5) |
| URL publique | `STALWART_PUBLIC_URL` fixe schéma, hôte et port des découvertes OAuth/JMAP ; réglée sur l'admin (`https://MAIL_HOSTNAME:ADMIN_PORT`), sinon la connexion de l'admin vise le port 443 du webmail : docs (Reverse proxy, Environment variables) + essai réel |

Restent à vérifier : renouvellement ACME en staging Let's Encrypt.

Suivi UI (quand des panneaux `.aa-panel` reviennent sous la carte de connexion) : la pile carte + panneaux
est centrée verticalement (`.aa-stack{margin:auto}`), donc déplier un panneau remonte la carte de la moitié
de la hauteur ajoutée, et passer de l'étape e-mail (avec panneaux) à l'étape mot de passe (sans) la
recentre. Vérifier le rendu à ce moment-là (animer, réserver la place ou garder les panneaux repliés).
