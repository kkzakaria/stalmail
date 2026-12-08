# stalmail 1.3.0 : Stalwart v1.2.4 — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** passer Stalwart de v1.0.3 à v1.2.4 dans stalmail, pour les installations neuves comme pour `./install.sh upgrade latest` depuis la 1.1.2, sans perte et avec retour arrière automatique.

**Architecture :** nouvel épinglage de l'image ; garde-fou des montées aligné sur la politique 1.x de Stalwart ; relais SMTP au nouveau format `auth` ; quand la mise à jour change la version de Stalwart, un démarrage avec `STALWART_UPDATE_ROLE_PERMISSIONS=true` puis recréation sans ; après une mise à jour réussie, demande (meilleur effort) de la nouvelle console d'administration et des règles antispam. Le webmail ne change pas (84/84 e2e sur 1.2.4).

**Tech Stack :** bash (install.sh, tests/unit.sh, tests/e2e-*.sh), docker compose, API JMAP d'administration de Stalwart (objets `x:`).

**Spec :** `.superpowers/stalwart-1/spike3-stalwart-1.2.4.md` (rapport d'essai sur la sauvegarde de production, 2026-12-08 ; ignoré par git : le lire dans le dépôt principal `/home/super/stalmail/.superpowers/stalwart-1/`). Notes de version : `changelog-1.0.3-a-1.2.4.md` dans le même dossier.

## Global Constraints

- **Pas de worktree** : `git switch -c release/1.3.0` dans `/home/super/stalmail` (e2e-install et e2e-migrate photographient l'arbre d'où on les lance et refusent un worktree). Fusion par squash après accord de l'utilisateur.
- Image : `stalwartlabs/stalwart:v1.2.4@sha256:df7bab393cf4cf35c66358cec777d8329049b523ec0a3846f79741f9136b4518`, dans `docker-compose.yml` ET `compose.dev.yml` (`scripts/check-stalwart-pin.sh` → `ok`). stalwart-migrate 1.0.6 inchangé.
- `STALWART_UPDATE_ROLE_PERMISSIONS` n'est jamais écrite dans `.env` et jamais reprise du shell de l'utilisateur : le compose la lit dans la variable interne `STALMAIL_ROLE_PERMS`, posée par `cmd_apply_upgrade` pour un seul `compose up` ; `install.sh` fait `unset STALMAIL_ROLE_PERMS` en tête (modèle de `install.sh:7`), donc une valeur exportée par l'utilisateur est ignorée.
- Pendant une mise à jour : jamais de `die` (un échec doit passer par `rollback_upgrade`) ; « meilleur effort » = message et on continue.
- Messages et commentaires en français, style du fichier. Ne pas modifier les messages existants testés à l'égalité exacte (`upgrade_refusal_msg`, `tests/unit.sh:198`).
- Commits signés, un par tâche, format du dépôt (`fix(...) : ...`, `feat(...) : ...`, `test(...) : ...`, `chore(release) : ...`), terminés par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Docker : seulement les projets des scripts de test ; ne jamais toucher aux projets `stalmail` et `stalmail-local` ni à leurs volumes ; aucun accès au serveur de production. Ne jamais afficher l'environnement d'un conteneur ni un secret (tests : `grep -q`).
- `tests/e2e-migrate.sh` ne se lance pas depuis un worktree (voir son en-tête).

## Review Focus

1. Mise à jour qui échoue après le démarrage de la 1.2.4 : retour en 1.0.3 **par la sauvegarde** et santé jugée par connexion réelle (admin + OAuth), car une 1.0.3 sur données 1.2.4 a un healthcheck vert mais refuse toute connexion (e2e Task 5, section 98.0.0).
2. Réinstallation (`./install.sh`) avec relais authentifié sur 1.2.4 : identifiants enregistrés (`auth.@type == "Basic"`), pas ignorés en silence (Task 3 : unitaire + e2e-install).
3. Relais authentifié configuré en 1.0.3 puis montée en 1.2.4 : identifiants conservés (e2e Task 5).
4. Future mise à jour de stalmail sans changement de Stalwart : ni variable des rôles ni téléchargement de console/règles (unitaire Task 2 et 4). (À chaque changement de version de Stalwart, une permission simplement retirée revient : d'où la note `disabledPermissions` du CHANGELOG.)
5. `STALWART_UPDATE_ROLE_PERMISSIONS=true` ou `STALMAIL_ROLE_PERMS=true` exporté dans le shell de l'utilisateur : sans effet (unitaire Task 2).

---

### Task 1 : garde-fou des montées en Stalwart 1.x

**Files :**
- Modify : `install.sh` `stalwart_upgrade_allowed` (~l.151-155)
- Test : `tests/unit.sh` (bloc « 1.0.0 : migration Stalwart 0.16.27 → 1.0 », ~l.877-888)

**Interfaces :**
- Produces : `stalwart_upgrade_allowed CUR TGT` (rc 0/1) : 0.x au plus une mineure ; majeure ≥ 1 : toute montée dans la même majeure ; jamais de retour arrière ni de changement de majeure. `stalwart_step_allowed` et `upgrade_refusal_msg` inchangés.

- [ ] **Step 1 : tests qui échouent**, dans le bloc existant :
```bash
t "1.x : v1.0.3 → v1.2.4 admise" stalwart_step_allowed v1.0.3 v1.2.4
t "1.x : v1.0.3 → v1.9.0 admise" stalwart_step_allowed v1.0.3 v1.9.0
t "1.x : v1.2.4 → v1.0.3 refusée" eq "$(stalwart_step_allowed v1.2.4 v1.0.3; echo $?)" 1
t "1.x : v1.2.4 → v2.0.0 refusée" eq "$(stalwart_step_allowed v1.2.4 v2.0.0; echo $?)" 1
```
Les tests existants (0.x +2 refusée, v0.16.27 → v1.1.0 refusée, l.89) restent tels quels.
- [ ] **Step 2 :** `bash tests/unit.sh 2>&1 | grep "not ok"` → les deux « admise ».
- [ ] **Step 3 :** implémenter :
```bash
stalwart_upgrade_allowed() {
  local cur tgt
  cur=$(minor_of "$1"); tgt=$(minor_of "$2")
  ! version_lt "$1" "$2" && [[ ${cur%.*} == "${tgt%.*}" ]] \
    && { [[ ${cur%.*} != 0 ]] || ((${tgt#*.} - ${cur#*.} <= 1)); }
}
```
Commentaire : 1.x : « any 1.x release can be installed over an earlier one » (stalw.art/docs/install/upgrade) ; 0.x : une mineure à la fois.
- [ ] **Step 4 :** `bash tests/unit.sh 2>&1 | tail -1` → 0 échec (Docker démarré).
- [ ] **Step 5 :** commit `fix(upgrade) : Stalwart 1.x, toute montée dans la même majeure`.

### Task 2 : image v1.2.4 et permissions des rôles le temps d'un démarrage

**Files :**
- Modify : `docker-compose.yml` (l.22 image ; `environment:` du service `stalwart`), `compose.dev.yml` (l.11), `install.sh` (`cmd_apply_upgrade`, ligne du `compose up` avant `cmd_post_upgrade`, ~l.1920 ; commentaire `migrate_tool_ok` ~l.1406 « Stalwart v1.0.3 (épinglé…) » → « Stalwart v1.0.3, première étape vers la 1.x »)
- Test : `tests/unit.sh` (nouveau bloc « 1.3.0 : Stalwart 1.2 »)

**Interfaces :**
- Produces :
  - `docker-compose.yml`, service `stalwart` : `STALWART_UPDATE_ROLE_PERMISSIONS: ${STALMAIL_ROLE_PERMS:-}` ; commentaire « nouvelles permissions des rôles par défaut : posée par apply-upgrade pour un seul démarrage quand Stalwart change de version, jamais dans .env ».
  - `install.sh`, en tête : `unset STALMAIL_ROLE_PERMS`.
  - `cmd_apply_upgrade` : variable locale `perms`, calculée **avant** le checkout, à côté de `stalwart_guard HEAD "$ref"` (~l.1880) : `true` si `stalwart_of HEAD` ≠ `stalwart_of "$ref"`, vide sinon (réparation `ref=HEAD` → vide). Démarrage :
    `STALMAIL_ROLE_PERMS=$perms STALMAIL_VERSION=$target compose up -d --no-build --force-recreate --wait >/dev/null`
    puis, seulement si `perms` est non vide, `STALMAIL_VERSION=$target compose up -d --no-build --force-recreate --wait stalwart >/dev/null` (recréation sans la variable), puis `cmd_post_upgrade` ; le tout dans la même chaîne `&&` qu'aujourd'hui (échec → `rollback_upgrade`).
  - `compose()` inchangé.

- [ ] **Step 1 : tests qui échouent.** Fausse fonction `compose()` qui note `${STALMAIL_ROLE_PERMS:-}|$*` dans un fichier. **Sécurité : `PROJECT` vaut `stalmail` par défaut ; le test ne doit jamais atteindre le vrai Docker.** Simulations obligatoires (modèle `tests/unit.sh:324`) : `cd "$(mktemp -d)"`, `ENV_FILE=$PWD/.env`, `docker() { :; }`, `v1_served() { echo non; }`, `old_volumes_cleanup() { :; }`, `health_check_on_disk() { :; }`, `do_backup() { echo a.tar.gz; }`, `cmd_post_upgrade() { echo post >>"$log"; }`, `stalwart_guard() { :; }`, `stalwart_migrates() { return 1; }`, et `stalwart_of` simulé selon l'argument (`HEAD` → v1.0.3, `v9.9.9` → v1.2.4 ou v1.0.3) ; git simulé comme dans les tests existants de `cmd_apply_upgrade` (~l.975) :
  - « apply-upgrade : Stalwart change → variable au premier démarrage, puis recréation sans » : les lignes `up` notées sont `true|up -d --no-build --force-recreate --wait` puis `|up -d --no-build --force-recreate --wait stalwart`, dans cet ordre, avant l'appel de `cmd_post_upgrade`.
  - « apply-upgrade : même Stalwart → variable jamais posée, pas de recréation » : une seule ligne `up`, préfixe `|`.
  - « compose : variable du shell ignorée » (`# shellcheck disable=SC2016`) : `grep -qF 'STALWART_UPDATE_ROLE_PERMISSIONS: ${STALMAIL_ROLE_PERMS:-}' docker-compose.yml`, une seule occurrence de `STALWART_UPDATE_ROLE_PERMISSIONS` dans `docker-compose.yml`, aucune dans `install.sh` hors commentaires ; et `STALMAIL_ROLE_PERMS=true bash -c 'source ./install.sh; [[ -z ${STALMAIL_ROLE_PERMS:-} ]]'`.
- [ ] **Step 2 :** `bash tests/unit.sh 2>&1 | grep "not ok"` → ces tests.
- [ ] **Step 3 :** implémenter ; épingler l'image dans les deux compose.
- [ ] **Step 4 :** `bash scripts/check-stalwart-pin.sh` → `ok` ; `bash tests/unit.sh` → 0 échec.
- [ ] **Step 5 :** commit `feat(stalwart) : v1.2.4, permissions des rôles le temps d'un démarrage`.

### Task 3 : relais SMTP au format `auth` de Stalwart 1.2

**Files :**
- Modify : `install.sh` `provision_relay` (~l.648-651, construction de `body`)
- Test : `tests/unit.sh` (test « relais 1.0 : host au lieu de address » ~l.530), `tests/e2e-install.sh` (bloc « Relais SMTP » l.313-333 : **déplacé** après la section « upgrade réel » vers 90.0.1, juste avant `cur=90.0.1` ~l.438)

**Interfaces :**
- Produces : corps `x:MtaRoute/set` : `auth: {"@type":"Basic", username, secret:{"@type":"Value", secret}}` si `RELAY_USER` non vide, sinon `auth: {"@type":"None"}` ; plus jamais `authUsername`/`authSecret`.

- [ ] **Step 1 : tests unitaires qui échouent.** Étendre le `jq -e` du test l.530 :
```
.host == "smtp.a.fr" and (has("address") | not) and (has("authUsername") | not) and (has("authSecret") | not)
  and .auth == {"@type":"Basic", username:"u", secret:{"@type":"Value", secret:"p"}}
```
Nouveau test « relais 1.2 : sans utilisateur → auth None », même montage avec `RELAY_USER= RELAY_PASS=` : `.auth == {"@type":"None"} and (has("authUsername") | not)`.
- [ ] **Step 2 :** `bash tests/unit.sh 2>&1 | grep "not ok - relais"` → les deux.
- [ ] **Step 3 :** remplacer dans `provision_relay` :
```
+ (if env.U == "" then {auth: {"@type": "None"}}
   else {auth: {"@type": "Basic", username: env.U, secret: {"@type": "Value", secret: env.S}}} end)
```
Commentaire : Stalwart ≥ 1.2.2 ignore sans erreur `authUsername`/`authSecret`.
- [ ] **Step 4 : e2e-install.** e2e-install installe d'abord sur Stalwart **v1.0.0** (l.25-27), qui ne connaît pas `auth` : déplacer tout le bloc relais (l.313-333, contrôles et nettoyage « sans relais » compris) après les contrôles « upgrade réel » (Stalwart alors à l'image épinglée v1.2.4). Y ajouter :
```bash
relay_auth() { echo '[["x:MtaRoute/get",{"ids":null,"properties":["name","auth"]},"g"]]' | api | jq -c '[.methodResponses[0][1].list[] | select(.name == "relay")][0].auth | {t: .["@type"], u: .username}'; }
t "relais : authentification enregistrée (Stalwart 1.2)" test "$(relay_auth)" = '{"t":"Basic","u":"u"}'
```
après `out-relay.txt`, et `t "relais : authentification conservée à la mise à jour" ...` (même contrôle) après `out-relay2.txt`. Renommer le second en « relais : authentification conservée au changement de route ». Vérifier que le bloc déplacé ne dépend d'aucune variable définie plus loin et ne casse pas les sections suivantes (état final « sans relais » comme aujourd'hui).
- [ ] **Step 4 bis : `/admin` (l.100).** Une v1.0.0 neuve, sans cache, peut télécharger la WebUI 2.2.0 (exige 1.2.4) et la refuser → `/admin` 404. Lancer tôt `bash tests/e2e-install.sh` (depuis `/home/super/stalmail`) : si ce contrôle échoue, le déplacer après la montée réelle, avec une attente bornée (jusqu'à 60 s, `UpdateApps` est asynchrone).
- [ ] **Step 5 :** `bash tests/unit.sh` → 0 échec ; commit `fix(relais) : identifiants au format auth de Stalwart 1.2`. (e2e-install tourne à la Task 6.)

### Task 4 : console d'administration et règles antispam après la mise à jour

**Files :**
- Modify : `install.sh` (nouvelle fonction près de `stalwart_hardening` ; branche de succès de `cmd_apply_upgrade` ~l.1920)
- Test : `tests/unit.sh` (bloc « 1.3.0 : Stalwart 1.2 », tests de la Task 2)

**Interfaces :**
- Produces :
  - `upgrade_refresh` (toujours rc 0, sans die) : deux appels `stalwart_api` **séparés** : `[["x:Action/set",{create:{a:{"@type":"UpdateApps"}}},"a"]]` puis `[["x:Task/set",{create:{t:{"@type":"SpamFilterMaintenance","maintenanceType":"updateRules"}}},"t"]]`. Le résultat réel n'est pas observable (« créé » même hors ligne, rapport §3-4) : message inconditionnel
    `info "  Console d'administration et règles antispam : mise à jour demandée (téléchargement depuis github.com ; en cas d'échec : docker compose logs stalwart)"` ;
    si un appel échoue ou n'a pas `created` : `warn "console d'administration ou règles antispam : demande refusée par Stalwart"` (le message `info` n'est alors pas affiché).
  - Appel : **seulement quand Stalwart change de version**, dans la branche de succès de `cmd_apply_upgrade`, après `cmd_post_upgrade` réussi : `[[ -z $perms ]] || API_AUTH=$STALWART_ADMIN upgrade_refresh` (`stalwart_api` exige `API_AUTH`, posé ailleurs seulement pour `stalwart_hardening`). Ni à l'installation neuve (la 1.2.4 télécharge elle-même la console), ni à une mise à jour sans changement de Stalwart. `cmd_post_upgrade` et son test (l.341) ne changent pas.
  - Le refus se lit : `x:Action/set` refusé → `stalwart_api` renvoie déjà 1 ; `x:Task/set` → tester soi-même `.methodResponses[0][1].created.t`.
- [ ] **Step 1 : tests qui échouent** (`stalwart_api` simulé, requêtes notées) :
  - « upgrade_refresh : UpdateApps puis updateRules, deux appels » : deux requêtes, la 1re contient `UpdateApps`, la 2e `updateRules` ; `API_AUTH` non vide dans le faux `stalwart_api` ; rc 0 ; sortie contient `github.com`.
  - « upgrade_refresh : refus de l'API → rc 0 et avertissement » : `notCreated` → rc 0, sortie contient `refusée`.
  - Dans les tests de la Task 2 : simuler `upgrade_refresh() { echo "refresh $API_AUTH" >>"$log"; }` ; Stalwart change → `refresh` (avec `API_AUTH` non vide) après `post` ; même Stalwart → aucun `refresh`.
- [ ] **Step 2 :** `bash tests/unit.sh 2>&1 | grep "not ok"` → ces tests.
- [ ] **Step 3 :** implémenter.
- [ ] **Step 4 :** `bash tests/unit.sh` → 0 échec.
- [ ] **Step 5 :** commit `feat(upgrade) : console d'administration et règles antispam après la mise à jour`.

### Task 5 : e2e-migrate, vrai chemin 0.4.2 → 1.0 → 1.3.0

**Files :**
- Modify : `tests/e2e-migrate.sh`, `.github/workflows/install.yml` (libellés l.39 et l.46 : « … → Stalwart 1.0 puis 1.2 »)

**Interfaces :**
- Consumes : Tasks 1-4 (HEAD = Stalwart v1.2.4).
- Produces : les sections existantes (95.x à 97.x : migration 0.16 → 1.0, annulations, reprise, réparation) tournent sur le contenu de l'étiquette réelle **`v1.1.2`** (dernière stalmail en Stalwart v1.0.3), puis une montée finale vers le contenu de HEAD.

- [ ] **Step 1 :** deux instantanés ; `SNAP_V1` construit après le commit de `SNAP` et avant la base 0.4.2 (l.48), donc avant la suppression des étiquettes (l.52) : `git checkout -q -f --detach v1.1.2`, clé jetable dans `release-signers`, `upgrade-stops` vidé, commit. `SNAP_V1` = arbre de `v1.1.2`, avec `release-signers` = clé jetable et `upgrade-stops` vide (comme l'instantané actuel) ; `SNAP` = HEAD (arbre de travail) comme aujourd'hui. `make_tag` lit sa source dans `${TAG_SRC:-$SNAP_V1}` ; `MIGRATE_IMG` lu dans `SNAP_V1`. Les sections 95.x-97.x et leurs contrôles `v1.0.*` ne changent pas.
- [ ] **Step 2 :** après la réparation (97.0.0 saine), mettre un relais authentifié : `env RELAY_HOST=smtp.relay.test RELAY_USER=u 'RELAY_PASS=s3cr$t' ./install.sh` (doit réussir) ; noter le nombre de `x:NetworkListener`.
- [ ] **Step 3 : section « 1.3.0 : Stalwart 1.0.3 → 1.2.4 ».**
  1. `TAG_SRC=$SNAP TAG_INSTALL_SED='s/^relay_ok\(\) \{/relay_ok() { return 1; }\nrelay_ok_e2e() {/' make_tag 98.0.0` ; `./install.sh upgrade latest` échoue ; contrôles : HEAD sur `v97.0.0`, `STALMAIL_VERSION=97.0.0`, Stalwart en `v1.0.*` et en marche, `auth_status` admin = 200, décomptes d'alice identiques à la référence.
  2. `TAG_SRC=$SNAP make_tag 98.0.1` ; `./install.sh upgrade latest` réussit ; contrôles : image `stalwartlabs/stalwart:v1.2.4@*` ; `docker inspect -f '{{json .Config.Env}}' <stalwart> | grep -q 'STALWART_UPDATE_ROLE_PERMISSIONS=true'` **faux** ; `x:Role/get` contient `sysBrandingGet` (`grep -q`) ; relais : `auth` Basic et `username` = `u` ; nombre de `x:NetworkListener` inchangé ; décomptes d'alice identiques ; sortie contient « mise à jour demandée » ; `./install.sh status` sain.
- [ ] **Step 4 :** ajouter `stalmail-web:98.0.0` et `98.0.1` à `cleanup()` (l.29-30) ; mettre à jour l'en-tête (l.2-5) et le commentaire de `make_tag` (l.101) ; petite fonction `api()` (admin JMAP, comme dans e2e-install) pour `x:Role/get`, `x:MtaRoute/get`, `x:NetworkListener/get`.
- [ ] **Step 5 :** lancer depuis `/home/super/stalmail` (branche `release/1.3.0`) : `bash tests/e2e-migrate.sh 2>&1 | tail -15` → 0 `not ok`.
- [ ] **Step 6 :** commit `test(e2e-migrate) : 0.4.2 → 1.0 par la 1.1.2, puis montée vers Stalwart 1.2.4 avec retour arrière`.

### Task 6 : version 1.3.0, documentation, campagne de tests

**Files :**
- Modify : `VERSION` (1.3.0), `web/package.json` et `web/package-lock.json` (`npm version 1.3.0 --no-git-tag-version` dans `web/`), `CHANGELOG.md`, `README.md` (§ Prérequis)

- [ ] **Step 1 : CHANGELOG** `## [1.3.0] - <date du jour>` :
  - Modifié : Stalwart v1.2.4 (depuis v1.0.3) : nombreux correctifs de sécurité (IMAP, JMAP, Sieve, rapports DMARC/TLS) ; nouveautés côté serveur (règles de courrier, accusés de lecture, clés d'accès, Exchange désactivé) pas encore dans le webmail. Mise à jour directe, sans étape intermédiaire.
  - Corrigé : relais SMTP authentifié avec Stalwart ≥ 1.2.2 (identifiants ignorés).
  - Migration :
    - rôles par défaut complétés automatiquement des nouvelles permissions au premier démarrage ; pour refuser durablement une permission, la mettre dans `disabledPermissions` du rôle ;
    - après la montée de Stalwart, nouvelle console d'administration (WebUI 2.2.0) et règles antispam demandées à GitHub ; sans accès Internet, l'ancienne console reste servie (le téléchargement de la console se refait au redémarrage suivant de Stalwart après expiration du cache) ;
    - un relais déjà configuré garde ses identifiants ;
    - retour arrière seulement par la sauvegarde (automatique en cas d'échec) : ne jamais relancer l'ancienne version sur les données de la 1.2 ;
    - à faire sans tarder : avec Stalwart 1.0.3 (stalmail 1.0.0 à 1.1.2), la console d'administration disparaît au premier redémarrage après expiration de son cache (30 jours), la nouvelle console exigeant Stalwart 1.2.4. Le webmail n'est pas touché.
- [ ] **Step 2 : README**, § Prérequis : accès HTTPS sortant vers `github.com` (console d'administration, règles antispam), non bloquant.
- [ ] **Step 3 : campagne** (Docker démarré ; projets de test seulement) ; corriger ce qui casse, puis relancer :
  - `bash tests/unit.sh` → 0 échec ;
  - `bash tests/e2e-install.sh` (depuis `/home/super/stalmail`) → 0 `not ok` (dont la montée réelle 1.0.0 → 1.2.4, le relais `Basic` et `/admin` sur 8443) ;
  - `bash tests/e2e-web.sh` → toute la suite verte ;
  - `bash tests/e2e-migrate.sh` (déjà vert Task 5 ; relancer si `install.sh` a changé depuis).
- [ ] **Step 4 :** commit `chore(release) : 1.3.0`.

## Hors périmètre (décidé)

- Surveiller : Caddy n'est pas recréé avec Stalwart ; un 502 passager juste après ferait échouer `relay_ok` (retour arrière complet). Couvert par la section 98.0.1 ; à corriger seulement si elle se montre instable.
- Pointer la WebUI sur l'URL `v2` au lieu de `latest` : risque hypothétique (future WebUI 3.x) ; changer l'URL hors ligne puis redémarrer pourrait faire perdre la console en cache. À revoir si une 3.x paraît.
- Branding, règles de tri, accusés de lecture, clés d'accès, sauvegardes à chaud de Stalwart : versions ultérieures.
- Webmail : aucun changement (Push, `Email/set` et OAuth vérifiés compatibles).
- Pas d'arrêt dans `upgrade-stops`.
- e2e-migrate : les sections 96.x-97.x testent désormais du code figé de la 1.1.2 ; les alléger (durée du job) est un suivi à part.
