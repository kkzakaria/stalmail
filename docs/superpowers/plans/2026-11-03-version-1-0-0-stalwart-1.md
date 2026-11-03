# stalmail 1.0.0 : migration vers Stalwart 1.0 — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** `./install.sh upgrade latest` amène une installation stalmail 0.4.2 (Stalwart 0.16.27) en stalmail 1.0.0 (Stalwart 1.0) en quelques minutes de coupure, sans perte de courrier, avec retour automatique sur la 0.16 tant que la 1.0 n'a pas été ouverte au monde ; une installation neuve démarre directement sur Stalwart 1.0.

**Architecture :** la migration est une étape `apply-upgrade` du install.sh de la 1.0.0, lancée par l'orchestrateur de la 0.4.2 (contrat inter-versions inchangé). Les données 1.0 vivent dans des volumes neufs (`stalwart-v1-etc`, `stalwart-v1-data`), remplis par l'outil officiel `stalwart-migrate` (service compose à profil `migrate`). La 1.0 démarre d'abord avec tous ses ports liés à 127.0.0.1 (`STALMAIL_BIND`), passe le contrôle de santé complet, puis est recréée avec les ports publics : c'est la bascule. Les volumes 0.16 restent jusqu'à la mise à jour suivante.

**Tech Stack :** bash (`install.sh`), docker compose v2 (≥ 2.17 pour `--wait-timeout`), Stalwart 1.0.x, stalwart-migrate ≥ 1.0.5, React/TypeScript (`web/src/jmap/auth.ts`, vitest), tests shell (`tests/unit.sh`, `tests/stack.sh`, `tests/e2e-install.sh`, `tests/e2e-web.sh`).

**Spec :** `docs/superpowers/specs/2026-11-01-upgrade-migration-stalwart-1-design.md` (§4.4, §4.5 en particulier).
Faits vérifiés : `.superpowers/stalwart-1/stalwart-1-docs.md` (documentation, sources) et `.superpowers/stalwart-1/spike-stalwart-1.md` (essai sur la vraie sauvegarde, 2026-11-01). Relecture Fable : `.superpowers/stalwart-1/relecture-plan-1.0.0.md` (2026-11-03), intégrée ci-dessous. Ces fichiers sont hors dépôt (`.superpowers/` est ignoré) ; les valeurs utiles sont recopiées ici.

## Global Constraints

- Images : `stalwartlabs/stalwart:v1.0.1@sha256:b9da4df8b4efc06bc926dd6e990bdeb0ad7b9261a7c3893d74b0461a00bb389b` et `stalwartlabs/stalwart-migrate:1.0.5@sha256:37c2aaea4c4500d9cc9f39d67dbdbd5ccab42c4ea89a26f064f4f53941f58dd6` (image standard, jamais `-oss` ni `-fdb`). Tag + digest, comme aujourd'hui.
- **Publication** de v1.0.0 seulement sur un serveur Stalwart ≥ 1.0.2 dont le CHANGELOG confirme le correctif de l'indexeur, et un `stalwart-migrate` ≥ 1.0.5 (tâche 9).
- Migration admise depuis **exactement** Stalwart `v0.16.27`, vers toute `v1.0.x`, dans des volumes cibles **vides**.
- Contrat inter-versions inchangé : `post-upgrade`, `apply-upgrade CUR STEP`, `health-check`, `check-upgrade FROM_REF TO_REF`, `STALMAIL_HEALTH_CHECKED=1` ; noms jamais modifiés (commentaire au-dessus de `cmd_apply_upgrade`).
- `upgrade-stops` de la 1.0.0 : `0.4.2` puis `1.0.0` (une version future ne porte jamais la migration).
- Aucun courrier perdu : finale toujours avec `--include queue,tasks` ; jamais `--allow-mass-removal` ni `--force-after-final` ; `--allow-errors` seulement dans le cas du ruling de la tâche 5.
- Tout `compose up` de la migration et de son annulation : `-d --no-build --force-recreate --wait --wait-timeout 300`.
- `rollback_upgrade` (restauration d'archive) n'est **jamais** armé sur l'étape qui migre : il écrirait une archive 0.16 dans les volumes 1.0.
- Messages à l'utilisateur en français, sans lui faire choisir de volumes ni de version de Stalwart ; Stalwart n'apparaît que dans la note de version.
- Fichiers écrits dans les volumes Stalwart : propriétaire `2000:2000`, mode `0600`.
- Commits signés, un commit par tâche au moins ; messages en français comme l'historique (`feat(…) : …`).

## Review Focus

1. **Docker range ses volumes ailleurs que le dépôt** (autre partition, ou chemin interne à une VM sous Docker Desktop) : l'espace se mesure sur `DockerRootDir` avec repli sur `.` si `df` échoue — tests unitaires tâche 5.
2. **Ctrl-C, `kill` ou coupure SSH (SIGHUP) pendant la copie finale** : la 0.16 redémarre sur ses volumes ; un second signal pendant l'annulation donne une consigne, jamais un état muet — tests unitaires tâche 5.
3. **Deuxième tentative après une migration annulée** (volumes v1, state, conteneur de l'outil restés) : tout est vidé et la tentative réussit — e2e tâche 7.
4. **Mot de passe choisi par l'utilisateur refusé par Stalwart 1.0** (règle de robustesse ≥ 3) à l'installation neuve : le message dit pourquoi et quoi faire — test unitaire tâche 2.
5. **Onglet du webmail resté ouvert pendant la migration** (jetons non migrés) : le renouvellement est refusé, l'onglet revient à l'écran de connexion sans boucle de requêtes — test vitest tâche 3.
6. **Échec du contrôle après la bascule** : l'orchestrateur 0.4.2 affichera ensuite « arrêtée en 0.4.2 : ne répond pas » ; le message de la 1.0.0, imprimé avant, dit que tout est migré, qu'il ne faut restaurer aucune sauvegarde et comment réparer — test unitaire tâche 5, e2e tâche 7.

---

### Tâche 1 : compose, bootstrap et noms d'API de Stalwart 1.0

Une installation neuve de HEAD démarre sur Stalwart 1.0.1. Rien sur la migration ici.

**Files :**
- Modify : `docker-compose.yml`, `compose.dev.yml`, `install.sh`, `scripts/dev-stalwart.sh`, `scripts/check-stalwart-pin.sh`, `tests/unit.sh`, `tests/e2e-install.sh`

- [ ] **Étape 1 : tests unitaires d'abord** (style `t`/`eq` de `tests/unit.sh`, `stalwart_api` simulé) :
  - `bootstrap_request` envoie `defaultHostname` (jamais `serverHostname`) et `tracer` = `{"@type":"Log",path:"/var/log/stalwart/",prefix:"stalwart",ansi:false,rotate:"daily",level:"info"}` ;
  - `proxy_listener_ensure` crée avec `implicitTls:false` (jamais `tlsImplicit`) ;
  - `provision_relay` envoie `host` (jamais `address`).
- [ ] **Étape 2 : `bash tests/unit.sh`** — échecs attendus.
- [ ] **Étape 3 : implémenter.**
  - `docker-compose.yml` et `compose.dev.yml` : image 1.0.1 ; `init: true` sur `stalwart` ; healthcheck `["CMD","curl","-fsS","-o","/dev/null","http://127.0.0.1:8080/healthz/ready"]` (l'image 1.0 n'a pas `wget`) ; `stalwart-logs-init` gardé (`/var/log/stalwart` absent de l'image 1.0).
  - `bootstrap_request` (la réponse garde la forme `updated.singleton.{username,secret}` : `bootstrap_finalize` inchangé), `proxy_listener_ensure`, `provision_relay` comme les tests.
  - `scripts/dev-stalwart.sh` : `defaultHostname`, `otpUrl`. `scripts/check-stalwart-pin.sh` : vérifie aussi l'empreinte de `stalwartlabs/stalwart-migrate` quand le compose l'épingle (il le fera à la tâche 5).
  - `tests/e2e-install.sh` : installation initiale sur `stalwartlabs/stalwart:v1.0.0@<digest>` (lire avec `docker buildx imagetools inspect stalwartlabs/stalwart:v1.0.0`) au lieu de v0.16.26 ; repli si la 1.0.0 échoue au contrôle de santé initial (la 1.0.1 a changé le consentement OAuth) : base sur v1.0.1 et HEAD épinglé sur la dernière 1.0.x ; les `sed` de healthcheck des tests de rollback visent le nouveau healthcheck ; les écritures d'API du test utilisent les noms 1.0.
- [ ] **Étape 4 :** `bash tests/unit.sh && bash tests/stack.sh` passent, `shellcheck install.sh tests/*.sh scripts/*.sh` propre, `bash scripts/check-stalwart-pin.sh` passe. (`tests/e2e-install.sh` attend la tâche 2 : la connexion OAuth du contrôle de santé y change.)
- [ ] **Étape 5 : commit** `feat(stalwart-1) : Stalwart 1.0.1, bootstrap et noms d'API 1.0`.

### Tâche 2 : contrôle de santé, erreurs d'API et DNS sur Stalwart 1.0

**Files :**
- Modify : `install.sh`, `tests/unit.sh`, `tests/e2e-install.sh`

**Interfaces :**
- Produces : `oauth_scopes_ensure` (0 rien à faire, 2 corrigé, 1 échec ; appelée par `stalwart_hardening`) ; `stalwart_api` qui échoue aussi sur `notCreated`/`notUpdated` d'un `x:Action/set` ; `OAUTH_SCOPES` = `urn:ietf:params:oauth:scope:mail urn:ietf:params:oauth:scope:contacts`.

- [ ] **Étape 1 : tests unitaires d'abord** :
  - `provision` crée l'OAuthClient avec `scopes:{mail:true,contacts:true}` ;
  - `oauth_scopes_ensure` : client sans `mail` ou `contacts` → `x:OAuthClient/set update {scopes:{mail:true,contacts:true}}`, rc 2 ; complet → aucun `set`, rc 0 ;
  - `oauth_login_ok` : corps `{type:"authCode",accountName,accountSecret,query,consent:true}` ; `query` contient `client_id=stalmail-web`, `response_type=code`, `state=`, `code_challenge_method=S256` et `OAUTH_SCOPES` encodé ; code lu dans `.location` ; `state` de `location` différent de celui envoyé → échec ;
  - `stalwart_api` : `[["x:Action/set",{"notCreated":{"r":{"type":"validationFailed"}}},"r"]]` → rc 1 et `warn` avec l'extrait ;
  - Review Focus 4 : `ensure Account` qui reçoit `notCreated.n.description` → `die` « mot de passe refusé par le serveur (<description>) : choisissez-en un plus long ou moins prévisible, puis relancez ./install.sh » quand l'erreur porte sur `credentials`, sinon la description brute ;
  - `dns_wait` : tâche nouvelle en `Retry` avec `attemptNumber ≥ 2` → affiche `failureReason`, rc 1 ; `Retry` avec `attemptNumber` 1 → on attend encore ; `Stalled` → rc 1 ; tâche ancienne (dans `before`) en échec → ignorée.
- [ ] **Étape 2 : `bash tests/unit.sh`** — échecs attendus.
- [ ] **Étape 3 : implémenter.**
  - `oauth_login_ok` : requête exacte dans le rapport d'essai (§ « Nouveau contrat ») ; `state` = `openssl rand -hex 16` ; `/auth/token` inchangé.
  - `oauth_scopes_ensure` dans `stalwart_hardening` (rc 2 ne demande ni redémarrage ni rechargement).
  - `stalwart_api` : après le contrôle des erreurs de méthode, `notCreated`/`notUpdated` non vides d'un `x:Action/set` → `warn` + rc 1 ; les `warnings` de `created` sont affichés en `warn`.
  - `dns_wait` comme les tests ; `dns_status` interroge les tâches sans filtre de statut et retient `Failed`, `Retry`, `Stalled` dans jq (en 1.0 une erreur transitoire donne `Retry`, jamais `Failed`).
- [ ] **Étape 4 :** `bash tests/unit.sh && bash tests/e2e-install.sh` passent.
- [ ] **Étape 5 : commit** `feat(stalwart-1) : connexion OAuth, scopes et erreurs de Stalwart 1.0 dans install.sh`.

### Tâche 3 : le webmail se connecte à Stalwart 1.0

**Files :**
- Modify : `web/src/jmap/auth.ts`, `web/src/jmap/auth.test.ts`, `tests/e2e-web.sh`

- [ ] **Étape 1 : tests vitest d'abord** (`auth.test.ts`, fetch simulé) :
  - corps envoyé à `/api/auth` : `{type:'authCode',accountName,accountSecret,mfaToken?,query,consent:true}` ; `new URLSearchParams(query)` donne `client_id=stalmail-web`, `redirect_uri=<origin>`, `response_type=code`, `state` non vide, `code_challenge`, `code_challenge_method=S256`, `scope=urn:ietf:params:oauth:scope:mail urn:ietf:params:oauth:scope:contacts` ;
  - `authenticated` avec `location` `<origin>?code=C&state=<state envoyé>` → `/auth/token` reçoit `code=C`, résultat `ok` ;
  - `location` avec un autre `state`, ou hors de `redirectUri` → `{kind:'error'}` sans appel à `/auth/token` ;
  - `{type:'redirect',location:'…?error=invalid_scope…'}` → `{kind:'error',message:'invalid_scope'}` ; `consentRequired` → erreur ; `expired` → `{kind:'error',message:'expired'}` ; HTTP 400 → `{kind:'error',message:'HTTP 400'}` ;
  - `mfaRequired`, `failure`, 429 : inchangés ;
  - Review Focus 5 : refresh token stocké, `/auth/token` répond 400 `invalid_grant` → session effacée, un seul appel réseau, `hasStoredSession()` faux.
- [ ] **Étape 2 : `cd web && npm test -- auth`** — échecs attendus.
- [ ] **Étape 3 : implémenter dans `login()`** : `state` = `b64url` de 16 octets aléatoires ; `query` par `URLSearchParams` ; code lu dans `location` avec `new URL()`. Réécrire le commentaire d'en-tête : le refresh token change à chaque renouvellement ; un token de deux générations en retard révoque toute la session, d'où la relecture de `storage` avant chaque refresh (déjà faite, à garder).
- [ ] **Étape 4 : `tests/e2e-web.sh`** : `otpAuth` → `otpUrl` et tout autre nom renommé en 1.0 que la suite rencontre ; puis `cd web && npm run typecheck && npm test` et `bash tests/e2e-web.sh` passent (la connexion TOTP couvre `mfaRequired`).
- [ ] **Étape 5 : commit** `feat(web) : connexion OAuth au format de Stalwart 1.0`.

### Tâche 4 : fin du rechargement périodique des bannissements

Le bug des bans expirés est corrigé en Stalwart 1.0.1 (vérifié à l'essai).

**Files :**
- Modify : `install.sh`, `tests/unit.sh`, `tests/e2e-install.sh`, `README.md`

**Interfaces :**
- Produces : `cron_cleanup` (retire la ligne `# stalmail-bans $STALMAIL_DIR`, garde les autres ; ne fait rien si elle est absente ou si `crontab -l` échoue autrement que par « no crontab » ; supprime `.bans-state` et `.bans.lock`) ; appelée par `cmd_install` et `cmd_post_upgrade` à la place de `cron_ensure`.

- [ ] **Étape 1 : tests unitaires** (fausse commande `STALMAIL_CRONTAB`) : ligne stalmail-bans + ligne étrangère → seule l'étrangère reste ; sans la ligne → `crontab -` jamais appelé ; `crontab -l` en erreur → rien écrit.
- [ ] **Étape 2 : implémenter** : supprimer `cron_ensure`, `cmd_bans`, `BANS_STATE` et la partie « rechargés il y a » de `bans_status` (décompte des bannis et récidivistes gardés) ; retirer `bans` de l'usage et de `main`. README : retirer la crontab et `./install.sh bans`.
- [ ] **Étape 3 : `tests/e2e-install.sh`** : la section « 0.3.4 » devient « aucune ligne stalmail-bans après l'installation » ; le test de récidive vérifie le second ban **sans** rechargement. `bash tests/unit.sh && bash tests/e2e-install.sh`.
- [ ] **Étape 4 : commit** `feat(bans) : rechargement périodique retiré (corrigé dans Stalwart 1.0.1)`.

### Tâche 5 : migration 0.16.27 → 1.0 dans `apply-upgrade`

**Files :**
- Modify : `docker-compose.yml`, `install.sh`, `tests/unit.sh`, `tests/stack.sh`

**Interfaces :**
- Consumes : `oauth_scopes_ensure` (tâche 2), `cron_cleanup` (tâche 4), `do_backup`, `health_check`, `cmd_post_upgrade`.
- Produces :
  - compose : volumes `stalwart-v1-etc`, `stalwart-v1-data`, `stalwart-migrate` ; `stalwart` monte `stalwart-v1-etc:/etc/stalwart` et `stalwart-v1-data:/var/lib/stalwart` ; `stalwart-etc` et `stalwart-data` toujours déclarés (source de la migration) ; service `stalwart-migrate` (`profiles: [migrate]`, image Global Constraints, sans ports) monté `stalwart-etc:/etc/stalwart:ro`, `stalwart-data:/var/lib/stalwart`, `stalwart-v1-etc:/etc/stalwart-v1`, `stalwart-v1-data:/var/lib/stalwart-v1`, `stalwart-migrate:/var/lib/stalwart-migrate` ; tous les ports publics écrits `"${STALMAIL_BIND:-0.0.0.0}:<port>:<port>"` (stalwart 25, 465, 993, 4190, admin ; stalmail-web 80, webmail) ; le port d'API reste `127.0.0.1`.
  - `install.sh` : `do_backup` et `restore_backup` sur `stalwart-v1-etc stalwart-v1-data` par défaut, avec paramètres optionnels `ETC DATA` (sauvegarde des volumes 0.16) ; `stalwart_step_allowed FROM TO` (pure) ; `migration_prereqs FROM_REF` ; `migrate_stalwart` ; `migration_abort` ; `migration_post_switch_msg TARGET`.

- [ ] **Étape 1 : tests unitaires d'abord** :
  - `stalwart_step_allowed` : `v0.16.27 → v1.0.1`, `→ v1.0.2`, `→ v1.0.9` vrais ; `v0.16.26 → v1.0.1`, `v0.16.27 → v1.1.0`, `v1.0.1 → v0.16.27`, `v1.0.1 → v2.0.0` faux ; `v1.0.1 → v1.0.2` vrai ; règles 0.x existantes inchangées.
  - `upgrade_refusal_msg v0.16.26 v1.0.1` → demande d'installer d'abord stalmail 0.4.2 (`./install.sh upgrade 0.4.2`).
  - `migration_prereqs` (Review Focus 1, `docker`/`df` simulés) : taille de `stalwart-data` lue par `$ALPINE du -sk` sur le volume en lecture seule ; refus si l'espace libre sur `DockerRootDir` < 2 × taille + 1 Gio, ou sur `.` < taille (archive de sauvegarde), message avec la place nécessaire ; `df` en échec sur `DockerRootDir` → `warn` et mesure sur `.` ; outil `stalwart-migrate --version` < 1.0.5 → refus.
  - `cmd_apply_upgrade` d'une étape qui migre : appelle `migrate_stalwart`, jamais le `compose up` ordinaire ni `trap rollback_upgrade` ; santé de départ par le `health-check` du install.sh de HEAD (l'ancien script), sauf `STALMAIL_HEALTH_CHECKED=1` ; `cmd_apply_upgrade 1.0.0 1.0.0` (même version) suit la voie ordinaire, sans migration.
  - Review Focus 2 : pendant `migrate_stalwart`, le trap INT/TERM/HUP appelle `migration_abort` jusqu'à la bascule, puis est retiré ; dans `migration_abort`, un second signal → `die` « annulation interrompue : la 0.16 et ses données sont intactes ; git checkout <commit> puis docker compose up -d ».
  - `migration_abort` : ordre `compose --profile migrate rm -sf stalwart-migrate`, `git checkout -q` du commit de départ, `STALMAIL_VERSION` remis, `compose up` (options Global Constraints, compose de départ revenu sur le disque, sans `down`), santé par `./install.sh health-check` ; deux `die` selon le résultat : « migration annulée à l'étape <x> : version <cur> restaurée, rien n'est perdu (<consigne>) » ou « migration annulée, mais l'ancienne version ne répond pas : <consigne> ».
  - Review Focus 6 : `migration_post_switch_msg 1.0.0` dit : Stalwart 1.0 en service, données migrées ; relancer `./install.sh upgrade 1.0.0` (pas `latest`) ; ne restaurer **aucune** sauvegarde (elles datent d'avant la migration) ; ignorer les lignes « arrêtée en 0.4.2 » qui suivent.
- [ ] **Étape 2 : `bash tests/unit.sh`** — échecs attendus.
- [ ] **Étape 3 : compose** (Interfaces). `tests/stack.sh` : « `STALMAIL_BIND=127.0.0.1` → aucun port sur 0.0.0.0 » et « service stalwart-migrate absent sans profil ».
- [ ] **Étape 4 : `install.sh`.**
  - `stalwart_guard` utilise `stalwart_step_allowed` ; `cmd_check_upgrade` appelle aussi `migration_prereqs` quand l'étape migre.
  - `migrate_stalwart`, lancé après `git checkout`, `compose pull` (dont `--profile migrate pull stalwart-migrate`), construction du webmail et `do_backup stalwart-etc stalwart-data`. Chaque commande de l'outil : `compose --profile migrate run --rm -T stalwart-migrate …` (commandes exactes : rapport d'essai, étape 2) ; tout code non nul aux points 1 à 7 → `migration_abort` avec le nom du point.
    1. `compose --profile migrate rm -sf stalwart-migrate`, puis supprimer `${PROJECT}_stalwart-v1-etc`, `${PROJECT}_stalwart-v1-data`, `${PROJECT}_stalwart-migrate` s'ils existent (la 1.0 n'a jamais servi : `STALMAIL_VERSION` est encore en 0.x) ;
    2. créer les volumes par `compose --profile migrate run --rm -T stalwart-migrate --version` (jamais `create`, qui laisserait un conteneur bloquant la suppression des volumes à la tentative suivante) ; puis avec `$ALPINE` : `chown 2000:2000` des trois répertoires, `config.json` cible `{"@type":"RocksDb","path":"/var/lib/stalwart/"}` dans `stalwart-v1-etc`, `answers.toml` dans `stalwart-migrate`, fichiers en 0600 / 2000:2000 ;
    3. `prepare --source /etc/stalwart/config.json --state /var/lib/stalwart-migrate --non-interactive` : rc 0 obligatoire ;
    4. `run` à chaud (0.16 en marche) avec `--target /etc/stalwart-v1/config.json --target-path-map /var/lib/stalwart=/var/lib/stalwart-v1` ;
    5. `compose stop stalwart` — début de la coupure ;
    6. `run --final --yes --include queue,tasks` (mêmes options) ; en échec, appliquer le ruling `--allow-errors` ci-dessous ; puis `verify --full` ; puis `report --severity error --format json` vérifié par `jq -e 'length == 0'` (ou ne contenant que les entrées admises par le ruling) ;
    7. `env_set STALMAIL_VERSION` cible ; `STALMAIL_BIND=127.0.0.1 compose up …` ; `API_AUTH=$STALWART_ADMIN oauth_scopes_ensure` ; `cmd_post_upgrade` (santé complète à travers Caddy, réglages, `cron_cleanup`) ;
    8. **bascule** : retirer le trap ; `compose up …` (ports publics) ; `health_check` jusqu'à 3 fois à 10 s d'intervalle ; échec persistant → afficher `migration_post_switch_msg` et rc 1 (on reste sur la 1.0, spec §4.4).
  - `answers.toml`, validé tel quel par l'outil 1.0.5 :
    ```toml
    version = 1
    [global.categories]
    include = ["settings","principals","mail","calendars","contacts","files","sieve","identities","push_subscriptions","spam_samples","reports","archive","spam_model","queue","tasks","telemetry"]
    [instance.oauth_registration."x:OidcProvider"]
    action = "accept"
    [global.new_permissions]
    action = "grant"
    [global.changed_defaults]
    policy = "recommended"
    overrides = {}
    ```
  - Ruling (pas de mode recovery) : le mode recovery n'ouvre que l'API (essai, étape 3), donc ni Caddy ni IMAP n'y seraient contrôlés ; la phase « ports sur 127.0.0.1 » contrôle tout sans accepter de courrier. Coût : une annulation après le point 7 peut faire partir deux fois un message de la file sortante migrée et rejouer des tâches (doublon, jamais perte). Le dire dans un commentaire du code.
  - Ruling `--allow-errors` : une finale en échec dont **toutes** les erreurs de `report --severity error --category failed --format json` portent sur des échantillons d'apprentissage antispam (`SpamTrainingSample`, blob disparu : comportement documenté, forum /t/2147) est relancée une fois avec `--allow-errors`, et la sortie le dit ; tout autre erreur → `migration_abort`, dont le message reprend le rapport d'erreurs et demande de signaler le problème. Coût si c'est faux : des échantillons antispam perdus, jamais un courrier. Le nom exact du type dans le rapport se vérifie à la tâche 9.
  - Commentaire du contrat au-dessus de `cmd_apply_upgrade` : l'étape qui migre juge la santé de départ et d'annulation avec le `health-check` de la version de départ ; après la bascule, le bilan de l'orchestrateur 0.4.2 parle à la 1.0 avec l'ancien contrat OAuth et conclut à tort « ne répond pas », d'où `migration_post_switch_msg`.
- [ ] **Étape 5 :** `bash tests/unit.sh && bash tests/stack.sh && bash tests/e2e-install.sh` passent (`do_backup`/`restore_backup` changent de volumes), `shellcheck` propre.
- [ ] **Étape 6 : commit** `feat(migration) : passage à Stalwart 1.0 dans upgrade (copie à chaud, finale, contrôle ports fermés, bascule)`.

### Tâche 6 : nettoyage des données 0.16 à la mise à jour suivante

**Files :**
- Modify : `install.sh`, `tests/unit.sh`

**Interfaces :**
- Produces : `old_volumes_cleanup` (`compose --profile migrate rm -sf stalwart-migrate`, puis supprime `${PROJECT}_stalwart-etc`, `${PROJECT}_stalwart-data`, `${PROJECT}_stalwart-migrate` s'ils existent) ; `old_volumes_size` (taille lisible ; vide s'il n'y en a pas ou si leur contenu est vide).

- [ ] **Étape 1 : tests unitaires** : `cmd_apply_upgrade` avec `cur=1.0.0`, cible `1.0.1`, santé de départ réussie → `old_volumes_cleanup` appelé avant la sauvegarde ; santé en échec, `cur == cible`, ou étape qui migre (`cur=0.4.2`) → jamais appelé. `cmd_status` avec d'anciens volumes non vides → « Anciennes données (avant Stalwart 1.0) : <taille>, supprimées à la prochaine mise à jour » ; volumes absents ou vides → aucune ligne.
- [ ] **Étape 2 : implémenter** (taille par `$ALPINE du -sh` en lecture seule).
- [ ] **Étape 3 : `bash tests/unit.sh`**, commit `feat(migration) : anciennes données supprimées à la mise à jour suivante`.

### Tâche 7 : test de bout en bout de la migration

**Files :**
- Create : `tests/e2e-migrate.sh`
- Modify : `.github/workflows/install.yml` (job **séparé** `migrate`, runner propre, `timeout-minutes` adapté)

**Interfaces :**
- Consumes : tout ce qui précède ; le schéma de `tests/e2e-install.sh` (copie du dépôt, fausse crontab, clé de signature jetable, `make_tag`, `TAG_INSTALL_SED`, `TAG_STOPS`).

- [ ] **Étape 1 : préparer.** Projet compose `stalmail-mig` ; base = contenu de l'étiquette réelle `v0.4.2` (`git -C "$ROOT" archive v0.4.2`), `release-signers` = clé jetable, commitée sur `e2e-main` ; installation (`localhost`) ; un message déposé dans la boîte d'alice (JMAP `Email/import` ou `Email/set` en Basic, comme l'essai) et un contact ; décomptes de référence. Les étiquettes de test du contenu de HEAD vident `upgrade-stops` (`TAG_STOPS` vide, comme l'instantané de `tests/e2e-install.sh`).
- [ ] **Étape 2 : réussite** — `make_tag 95.0.0` ; `./install.sh upgrade latest` lancé par le script 0.4.2 : rc 0, `STALMAIL_VERSION=95.0.0`, image Stalwart 1.0.x ; mêmes décomptes ; IMAPS 993 accepte le mot de passe d'alice ; `oauth_login_ok` réussit ; webmail 200 ; client `stalmail-web` avec `scopes` `mail` et `contacts` ; ports publiés sur `0.0.0.0` ; volumes 0.16 présents et `status` les signale ; aucun conteneur `stalmail-mig-stalwart-migrate*`.
- [ ] **Étape 3 : annulations** (chacune sur une base 0.4.2 fraîche) :
  - avant le démarrage de la 1.0 : `make_tag 96.0.0` avec un `TAG_INSTALL_SED` qui fait échouer `verify` → rc ≠ 0, « migration annulée », HEAD sur la base, `STALMAIL_VERSION=0.4.2`, 0.16.27 sain, décomptes intacts, aucun conteneur de l'outil ; Review Focus 3 : `make_tag 96.0.1` sain → réussit ;
  - après le démarrage de la 1.0 sur 127.0.0.1 : `make_tag 96.0.2` dont `cmd_post_upgrade` échoue (`relay_ok(){ return 1; }`) → mêmes vérifications, plus ports de la 0.16 sur `0.0.0.0` et aucun conteneur sur l'image 1.0 ; puis relance saine.
- [ ] **Étape 4 : échec après la bascule** (Review Focus 6) — `make_tag 97.0.0` dont le `health_check` échoue seulement après la bascule (variable positionnée au point 8) : rc ≠ 0, `STALMAIL_VERSION=97.0.0`, image 1.0 en service, message de `migration_post_switch_msg` présent ; puis `./install.sh upgrade 97.0.0` sur une étiquette saine du même contenu → répare.
- [ ] **Étape 5 : mise à jour suivante** — depuis l'état de l'étape 2, `make_tag 95.0.1` ; `./install.sh upgrade 95.0.1` → santé OK ; **après** son `compose up`, `docker volume ls` sans `stalmail-mig_stalwart-etc|data|migrate` et `status` sans « Anciennes données ». Si compose les recrée vides, `old_volumes_size` les ignore déjà (tâche 6) : l'assertion porte alors sur `status`.
- [ ] **Étape 6 :** `bash tests/e2e-migrate.sh` passe en local, job CI ajouté ; commit `test(migration) : bout en bout 0.4.2 → Stalwart 1.0, annulations, bascule, nettoyage`.

### Tâche 8 : version 1.0.0, notes de version, documentation

**Files :**
- Modify : `VERSION`, `web/package.json`, `web/package-lock.json`, `upgrade-stops`, `CHANGELOG.md`, `README.md`, `tests/unit.sh`

- [ ] **Étape 1 :** `VERSION` et `web/package.json` à `1.0.0` (`npm version 1.0.0 --no-git-tag-version` dans `web/`) ; `upgrade-stops` : ajouter `1.0.0` ; test unitaire `upgrade_path 0.4.2 1.1.0 <upgrade-stops` → `1.0.0` puis `1.1.0`.
- [ ] **Étape 2 : CHANGELOG `## [1.0.0]`.** Modifié : Stalwart 1.0. Retiré : `./install.sh bans`. Migration :
  - depuis 0.4.1 ou avant : d'abord `./install.sh upgrade 0.4.2`, puis `./install.sh upgrade latest` ;
  - coupure de quelques minutes, le soir de préférence ; espace disque nécessaire ;
  - reconnexion au webmail ; recherche incomplète un moment ; agendas et contacts se resynchronisent dans les applis ; l'appli Mail du téléphone continue avec le même mot de passe ; la console d'administration se télécharge au premier démarrage et peut mettre une minute à apparaître ;
  - les anciennes données restent jusqu'à la mise à jour suivante, qui les supprime ;
  - ne jamais restaurer une sauvegarde d'avant la 1.0.0 sur une installation migrée (elle ne se restaure qu'avec la 0.4.2, et ce qui a été reçu depuis serait perdu).
- [ ] **Étape 3 : README** : en tête de la section mise à jour, la commande `./install.sh upgrade 0.4.2` pour une installation en 0.4.1 ou avant (c'est là qu'un utilisateur refusé par l'ancien script la cherchera) ; « Récupération » : une sauvegarde d'avant la 1.0.0 se restaure avec la 0.4.2 (`git checkout v0.4.2`), jamais sur une installation déjà migrée.
- [ ] **Étape 4 : `bash tests/unit.sh`**, commit `chore(release) : 1.0.0`.

### Tâche 9 : avant publication (au moment de taguer, pas pendant l'exécution du plan)

- [ ] Relire le CHANGELOG de Stalwart 1.0.2 (ou suivante) et confirmer le correctif de l'indexeur ; épingler cette version et la dernière `stalwart-migrate` (≥ 1.0.5) avec leurs digests ; relancer toute la CI.
- [ ] Refaire l'essai (rapport d'essai, étape 2) sur la dernière sauvegarde de getstalmail.com avec ces versions (pile isolée, réseau `--internal`) : `report --severity error` vide, nom exact du type des échantillons antispam pour le ruling `--allow-errors`.
- [ ] Déploiement sur getstalmail.com un soir, avec l'accord de l'utilisateur ; ensuite : zone Cloudflare (TXT `_validation-persist`, que la 1.0 ne génère plus), connexion de l'appli Mail du téléphone, `docker stats` le lendemain (nouveaux défauts de cache de la 1.0 ; `mem_limit` prêt si le VPS a 2 Gio ou moins).

---

Hors périmètre, notés : POP3 995 annoncé par l'autoconfig mais non publié (déjà le cas en 0.16) ; accumulation d'une `x:OAuthGrant` par contrôle de santé (quelques-unes par mise à jour, à purger si cela grossit) ; test réel d'un Ctrl-C pendant la finale (couvert par les tests unitaires du trap ; à ajouter en e2e si le temps de CI le permet).
