# Plan 3 — Reliquats du plan 2, couche JMAP, authentification et connexion — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** (A) Solder les points reportés du plan 2 qui ont un effet réel pour l'exploitant ; (B) livrer le socle du webmail : projet Vite + React + TypeScript, couche JMAP (`auth`, `client`, `push`, `store`), écran de connexion (email → mot de passe → code TOTP) et une vue « Boîte de réception » provisoire mise à jour en temps réel, servis par Caddy en production.

**Architecture:** `web/` est une SPA statique construite par Vite et embarquée dans l'image Caddy (Dockerfile multi-étapes). La couche JMAP n'a aucune dépendance : `auth.ts` (OAuth PKCE via `/api/auth` + `/auth/token`, renouvellement proactif), `client.ts` (session, lots d'appels, 401 → un renouvellement puis rejeu), `push.ts` (`fetch` + Bearer sur l'URL d'évènements, parseur SSE maison, reconnexion), `store.ts` (cache des boîtes et de la liste de réception, synchronisé par `/changes`, exposé via `useSyncExternalStore`). Les dépendances sont injectées pour que la logique soit testée par Vitest sans navigateur ; le parcours réel est testé par Playwright contre une vraie installation (`install.sh` en mode localhost).

**Tech Stack:** bash 5, Docker Compose v2, Stalwart `v0.16.24`, Caddy `2.11.4`, Node 24, Vite, React 19, TypeScript, Vitest, Playwright (Chromium), GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-09-30-stalmail-design.md` (rév. 4) — §5, §6, §7 (structure), §8.1, §8.2 (scénarios 1–2), §9, §10. Preuves : `spikes/FINDINGS.md`. Points reportés : description de la PR #5.

## Sources vérifiées pour ce plan (règle : documentation d'abord, puis confirmation)

| Comportement | Documentation | Confirmation |
|---|---|---|
| Renouvellement OAuth : un nouvel access token à chaque fois ; un nouveau refresh token **seulement** quand le restant passe sous `refreshTokenRenewal` (4 j par défaut) ; l'ancien reste valide jusqu'à expiration ; invalide → 400 `invalid_grant` | stalw.art *OAuth › Tokens*, objet `OidcProvider` (`accessTokenExpiry` 1 h, `refreshTokenExpiry` 30 j, `refreshTokenRenewal` 4 j) | valeurs lues sur l'instance de dev ; `crates/http/src/auth/oauth/token.rs:236-266` ; essai réel (200 sans `refresh_token`, ancien token réutilisable, `bogus` → 400 `invalid_grant`) |
| TOTP : champ `otpAuth` (URL `otpauth://`) de la credential `Password` ; sans code → `mfaRequired` (seulement si le mot de passe est bon) ; secret **≥ 128 bits** sinon tout code est refusé | `x:Account` (stalw.art *ref/object/account*) | `crates/common/src/auth/...` `verify_mfa_secret_hash` ; essai réel (secret 80 bits → `failure` ; secret 160 bits → `authenticated`) |
| Mise à jour d'une route de relais en place (`x:MtaRoute/set` `update`), secret masqué à la relecture | `x:MtaRoute` (stalw.art *ref/object/mta-route*) | essai réel (adresse, port, TLS, identifiant, secret modifiés ; id inchangé) |
| URLs de session JMAP absolues sur `https://<serverHostname>` **sans le port du webmail** | RFC 8620 §2 (session) | FINDINGS §4 ; `serverHostname` ne connaît pas `WEBMAIL_PORT` |
| Push : `event: state` / `event: ping` (`interval` en ms, minimum 30 s) | RFC 8620 §7.3 | FINDINGS §5 ; `crates/jmap/src/api/event_source.rs:81` |
| `/changes` : `created`/`updated`/`destroyed`, `hasMoreChanges`, erreur `cannotCalculateChanges` | RFC 8620 §5.2 | — |
| Caddy : une suppression d'en-tête (`-Server`) est automatiquement différée et s'applique aussi aux réponses de `reverse_proxy` | caddyserver.com *directives/header* (« deferral is automatically enabled for delete operations ») | test de la pile (tâche 3) |
| Vitest configuré dans `vite.config.ts` avec `/// <reference types="vitest/config" />` | vitest.dev *config* (v4.1) | — |
| Proxy de dev Vite (`server.proxy`, http-proxy-3) | vite.dev *server-options* (v8) | essai manuel (tâche 4) |
| `npx playwright install --with-deps chromium` installe les dépendances système avec sudo | playwright.dev *ci*, *browsers* | — |

## Écarts à la spec (à valider par l'utilisateur avant exécution ; la tâche 11 met la spec à jour)

1. **URLs de session toujours réécrites vers l'origine courante** (pas seulement en dev) : Stalwart les construit sur `serverHostname` sans le port du webmail ; avec `WEBMAIL_PORT ≠ 443` elles seraient fausses.
2. **« lint » = vérification de types (`tsc --noEmit`)**, pas d'ESLint en V1.
3. **`store.ts` du plan 3 = cache + invalidation par `/changes`.** Mises à jour optimistes et « Annuler » arrivent au plan 4 avec les actions qui les utilisent.
4. **Polices auto-hébergées reportées au plan 4** (repli sur les polices système ; aucune ressource externe chargée).
5. **Vue « Boîte de réception » provisoire** (liste de sujets, compteur, déconnexion), remplacée au plan 4 par le portage du design.
6. **Les tests Playwright tournent contre une vraie installation** (`install.sh` en mode localhost, build de production servi par Caddy), pas contre `vite dev`.
7. **Renouvellement OAuth** : la spec §5.7 est complétée par le comportement documenté (le client conserve le refresh token tant que la réponse n'en fournit pas de nouveau).

## Global Constraints

- Images figées : Stalwart `stalwartlabs/stalwart:v0.16.24@sha256:ec011be228596e37e65f41aab17deed573859614430472f7eeb42178c50d87b7` ; Caddy `caddy:2.11.4@sha256:0c994536bddb66445885237f1a5dcc1916bccea922661c76b4e9fc24061f9b52` ; build web `node:24-alpine@sha256:ebfe2f90462722a7a4de65e91990e97fe0d401c70e0e762c5b53302f905ec1c1` ; alpine `alpine:3.22@sha256:5291449c3df73caf6ed85e649dec1b9e818b39a5d8c871e97afc13e9cd5e8fa8`.
- OAuth : `clientId = "stalmail-web"` ; `redirectUri` = origine courante du webmail (`https://hôte` sans `:443`, sinon avec le port ; en dev `http://localhost:5173`) ; PKCE `S256` ; `/api/auth` renvoie `client_code` (snake_case) ; échec d'identifiants = HTTP 200 `{"type":"failure"}` ; 429 = trop de tentatives.
- Access token **en mémoire uniquement** ; refresh token sous la clé `localStorage` `stalmail.refresh`, remplacé **seulement** si la réponse en contient un ; mot de passe jamais stocké.
- Renouvellement proactif à `expires_in − 60 s` ; relecture de `localStorage` avant chaque renouvellement ; `invalid_grant` → session effacée ; erreur réseau → nouvel essai 30 s plus tard, session conservée.
- Appels JMAP : `Authorization: Bearer` ; sur 401 : un seul renouvellement puis rejeu.
- Push : `types=Email,Mailbox`, `closeafter=no`, `ping=30` ; chien de garde à 2 × l'intervalle annoncé ; reconnexion avec backoff exponentiel plafonné à 30 s.
- Runtime web : `react`, `react-dom` uniquement (DOMPurify arrive au plan 4).
- Chaînes UI en français, dans `web/src/strings.ts`.
- Aucun secret en argument de processus dans les scripts shell ; `shellcheck install.sh tests/*.sh scripts/*.sh` sans avertissement.
- Dépendance système nécessitant sudo : dépendances Chromium de Playwright (`cd web && sudo npx playwright install-deps chromium`) — à demander à l'utilisateur, ne pas contourner.

## Review Focus

- **Rechargement de la page avec une session valide** : l'utilisateur reste connecté (refresh token relu, aucun écran de connexion fugace) — tâche 9 (Playwright).
- **Deux onglets** : un renouvellement dans l'un ne déconnecte pas l'autre ; une déconnexion dans l'un déconnecte l'autre — tâche 5 (unitaire) et tâche 9.
- **Coupure réseau / redémarrage de Stalwart pendant le push** : reconnexion puis rattrapage sans rechargement — tâche 7 (unitaire) et tâche 10 (Playwright).
- **`WEBMAIL_PORT ≠ 443`** : connexion et push fonctionnent (redirectUri et URLs de session portent le port) — tâche 6 (unitaire) et tâche 3 (pile sur 8444).
- **Sauvegarde interrompue par Ctrl-C** : Stalwart redémarre — tâche 1.

---

## Structure des fichiers

| Fichier | Rôle |
|---|---|
| `install.sh`, `tests/*.sh`, `Caddyfile`, `.github/workflows/install.yml` | Partie A : corrections des reliquats. |
| `scripts/dev-stalwart.sh` | Stalwart local prêt pour `vite dev` (alice + compte TOTP + client OAuth `http://localhost:5173`). |
| `.dockerignore` | Exclut `.env`, sauvegardes, `node_modules` du contexte de build. |
| `Dockerfile` | Étape `node` (build Vite) → image Caddy. |
| `web/package.json`, `web/package-lock.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/index.html` | Projet web. |
| `web/src/main.tsx` | Assemblage : `auth`, `client`, `store`, rendu. |
| `web/src/strings.ts` | Chaînes UI. |
| `web/src/mail.css` | Copie de `design/mail.css`. |
| `web/src/jmap/auth.ts` (+ `.test.ts`) | OAuth, PKCE, renouvellement. |
| `web/src/jmap/client.ts` (+ `.test.ts`) | Session, requêtes, 401. |
| `web/src/jmap/push.ts` (+ `.test.ts`) | Parseur SSE, connexion, reconnexion. |
| `web/src/jmap/store.ts` (+ `.test.ts`) | Cache boîtes + réception, `/changes`, hook React. |
| `web/src/ui/icons.tsx` | Icônes du design. |
| `web/src/ui/Login.tsx` | Connexion email → mot de passe → TOTP. |
| `web/src/ui/Inbox.tsx` | Vue provisoire. |
| `web/src/app/App.tsx` | Choix Login / Inbox. |
| `web/playwright.config.ts`, `web/e2e/*.ts` | Tests navigateur. |
| `tests/e2e-web.sh` | Installe en localhost, crée les comptes de test, lance Playwright. |
| `.github/workflows/web.yml` | CI web : types, Vitest, Playwright. |

---

## Partie A — Reliquats du plan 2

Tri des points reportés (PR #5). **Traités** ci-dessous : ceux qui ont un effet pour l'exploitant ou qui ont laissé passer un vrai bug. **Abandonnés, avec raison** :
- domaine par défaut faux pour `mail.exemple.co.uk` — la valeur proposée est modifiable à l'invite ; une liste des suffixes publics serait une dépendance disproportionnée ;
- mot de passe du premier utilisateur non affiché si l'installation est interrompue avant le résumé — il reste dans `.env` (README) ;
- contrôle 401 sauté dans un cas de reprise — la recréation du conteneur désactive l'admin de secours de toute façon ;
- fichier temporaire d'`env_set` non suivi — `0600`, ignoré par git, et un `mv` atomique impose le même répertoire ;
- `disable` ShellCheck trop larges — sans effet ;
- HEAD détaché après une mise à jour **réussie** — c'est le `git checkout v<version>` prévu par la spec.

### Task 1: Sauvegarde et mise à jour plus sûres

**Files:**
- Modify: `install.sh`
- Modify: `tests/unit.sh`
- Modify: `tests/e2e-install.sh`

**Interfaces:**
- Consumes : `do_backup`, `restore_backup`, `cmd_upgrade`, `upgrade_refusal_msg`, `compose`, `next_stalwart_minor`, `minor_of` (plan 2).
- Produces : `backup_path DIR TS` → chemin d'archive libre ; `upgrade_refusal_msg CUR TGT` gère aussi le retour arrière de version mineure.

- [ ] **Step 1: Écrire les tests unitaires (avant la ligne `echo "# $PASS ok…"` de `tests/unit.sh`)**

```bash
# backup_path : deux sauvegardes dans la même seconde ne s'écrasent pas
bd=$(mktemp -d)
p1=$(backup_path "$bd" 20261001T120000Z); : >"$p1"
p2=$(backup_path "$bd" 20261001T120000Z); : >"$p2.part"
p3=$(backup_path "$bd" 20261001T120000Z)
t "backup_path : nom de base" eq "$p1" "$bd/20261001T120000Z.tar.gz"
t "backup_path : suffixe si l'archive existe" eq "$p2" "$bd/20261001T120000Z-2.tar.gz"
t "backup_path : suffixe si un .part existe" eq "$p3" "$bd/20261001T120000Z-3.tar.gz"
rm -rf "$bd"

# Refus d'un retour arrière de version mineure de Stalwart
t "refus : retour à une mineure antérieure" eq "$(upgrade_refusal_msg v0.16.24 v0.15.9)" \
  "retour de Stalwart v0.16.24 à v0.15.9 non pris en charge : restaurez plutôt une sauvegarde (./install.sh backup / README)"

# STALMAIL_VERSION exportée par l'opérateur : ignorée
t "STALMAIL_VERSION de l'environnement ignorée" \
  bash -c 'export STALMAIL_VERSION=9.9.9; source ./install.sh; [[ -z ${STALMAIL_VERSION:-} ]]'

# Ctrl-C pendant la copie des volumes : Stalwart est redémarré
t "INT pendant la sauvegarde : Stalwart redémarré" bash -c '
  source ./install.sh; set +e
  STALMAIL_DIR=$PWD; ENV_FILE=$(mktemp); echo "STALMAIL_VERSION='"'"'0.1.0'"'"'" >"$ENV_FILE"
  calls=$(mktemp)
  compose() { echo "compose $*" >>"$calls"; }
  docker() { kill -INT "$BASHPID"; sleep 1; }
  wait_http() { :; }
  ( cd "$(mktemp -d)" && do_backup ) >/dev/null 2>&1
  grep -q "compose start stalwart" "$calls"'
```

Note : `tests/unit.sh` est lancé depuis la racine du dépôt (`bash tests/unit.sh`) ; les `bash -c 'source ./install.sh …'` s'y réfèrent.

- [ ] **Step 2: Lancer — échec attendu**

Run: `bash tests/unit.sh`
Expected: FAIL — `backup_path: command not found`, message de refus différent, `STALMAIL_VERSION` non vide, `compose start stalwart` absent.

- [ ] **Step 3: Implémenter dans `install.sh`**

a) Juste après `umask 077` : ignorer une version exportée par l'opérateur (seul `.env` fait foi ; les surcharges internes `STALMAIL_VERSION=… compose …` restent possibles) :

```bash
unset STALMAIL_VERSION # seul .env fait foi (une variable exportée fausserait le tag d'image)
```

b) Parmi les fonctions pures :

```bash
# backup_path DIR TS → premier nom d'archive libre (ni l'archive ni son .part n'existent).
backup_path() {
  local dir=$1 ts=$2 n=1 out
  out="$dir/$ts.tar.gz"
  while [[ -e $out || -e $out.part ]]; do
    n=$((n + 1))
    out="$dir/$ts-$n.tar.gz"
  done
  printf '%s\n' "$out"
}
```

c) Dans `upgrade_refusal_msg`, avant le message actuel : si la mineure cible est inférieure à la mineure courante, afficher
`retour de Stalwart <cur> à <tgt> non pris en charge : restaurez plutôt une sauvegarde (./install.sh backup / README)` (même majeure ; comparer `${minor#*.}` numériquement).

d) Dans `do_backup` : remplacer le calcul de `out` par `out=$(backup_path backups "$ts") || die …` ; juste après le `compose stop stalwart` réussi, armer
`trap 'compose start stalwart >/dev/null 2>&1; exit 130' INT TERM` et le retirer (`trap - INT TERM`) juste après le `compose start stalwart` qui suit la copie des volumes (y compris dans la branche d'échec de la copie).

e) Dans `compose()` : ajouter `--env-file "$ENV_FILE"` après `-p "$PROJECT"` (le fichier personnalisé était ignoré par Compose).

f) Dans `cmd_upgrade` :
- mémoriser la branche d'origine juste après `prev=$(git rev-parse HEAD)` : `prev_ref=$(git symbolic-ref -q --short HEAD || printf '%s' "$prev")` ; dans **toutes** les branches de retour (échec de pull/build, échec de sauvegarde, rollback) remplacer `git checkout -q "$prev"` par `git checkout -q "$prev_ref"` ;
- messages git en français : `git checkout -q "$ref" 2>/dev/null || die "impossible de passer à la version $target : le dépôt contient des modifications locales (git status)"` ; notes de migration : `git show "$ref:CHANGELOG.md" 2>/dev/null | changelog_between /dev/stdin "$cur" "$target" || info "(pas de notes de migration)"` ;
- lancer `up` avec la version explicite : `STALMAIL_VERSION=$target compose up -d --no-build --force-recreate --wait` ; dans le rollback : `STALMAIL_VERSION=$cur compose up -d --build --force-recreate --wait` ;
- après une mise à jour réussie vers une autre version, supprimer l'ancienne image : `[[ $target == "$cur" ]] || docker image rm "stalmail-web:$cur" >/dev/null 2>&1 || true`.

- [ ] **Step 4: Compléter le test de bout en bout**

Dans `tests/e2e-install.sh` :
- tout en haut, compléter le commentaire d'en-tête : `# Construit puis supprime des images locales stalmail-web:0.1.x (portée : toute la machine).` ;
- juste après la copie du dépôt (`cp -a "$ROOT/." "$W/"` puis `cd "$W"`), supprimer les tags hérités pour que les tags de test ne collisionnent jamais : `git tag -l | xargs -r git tag -d >/dev/null` ;
- dans le scénario « upgrade réel 0.1.0 → 0.1.1 », lancer l'upgrade avec une variable parasite (`env STALMAIL_VERSION=9.9.9 ./install.sh upgrade 0.1.1`) et ajouter :

```bash
t "upgrade réel : image de l'ancienne version supprimée" bash -c '! docker image inspect stalmail-web:0.1.0 >/dev/null 2>&1'
```

- dans le scénario « échec après sauvegarde → rollback complet », mémoriser `branch=$(git symbolic-ref -q --short HEAD || git rev-parse HEAD)` avant l'upgrade et ajouter :

```bash
t "rollback : position git d'origine restaurée" test "$(git symbolic-ref -q --short HEAD || git rev-parse HEAD)" = "$branch"
```

- remplacer l'assertion « secret admin affiché une fois » par une vérification sur la ligne du mot de passe :

```bash
t "secret admin affiché une fois" test "$(grep -c '^Mot de passe (affiché une seule fois' out-install.txt)" = 2
```

(2 lignes : l'admin Stalwart et le premier utilisateur ; aucune au 2e passage — ajouter `t "2e passage : aucun secret réaffiché" test "$(grep -c 'affiché une seule fois' out-rerun.txt)" = 0`.)

- [ ] **Step 5: Lancer — succès attendu**

Run: `bash tests/unit.sh && shellcheck install.sh tests/*.sh && bash tests/e2e-install.sh`
Expected: `# 51 ok, 0 échec(s)` (46 + 5) ; ShellCheck muet ; e2e `# 74 ok, 0 échec(s)` (70 + 4).

- [ ] **Step 6: Commit**

```bash
git add install.sh tests/unit.sh tests/e2e-install.sh
git commit -m "fix(install): sauvegarde résistante à Ctrl-C, noms uniques, branche restaurée au rollback, version exportée ignorée"
```

---

### Task 2: Installation, relais et `status` plus sûrs

**Files:**
- Modify: `install.sh`
- Modify: `tests/unit.sh`
- Modify: `tests/e2e-install.sh`

**Interfaces:**
- Consumes : `check_ports_disk`, `deliverability`, `cmd_status`, `provision_relay`, `set_outbound`, `stalwart_api`, `make_netrc`, `configure_env`, `bootstrap_stalwart`, `auth_status` (plan 2).
- Produces : `deliverability [interactive|batch]` (défaut `interactive`) ; `provision_relay` met une route existante à jour en place.

- [ ] **Step 1: Écrire les tests unitaires**

```bash
# make_netrc refuse un identifiant contenant un espace (le format netrc le couperait)
t "make_netrc : espace refusé" bash -c 'source ./install.sh; set +e; ( make_netrc "admin@a.fr:mot de passe" ) 2>&1 | grep -q "espace"'

# Erreurs API tronquées (pas de corps entier dans les journaux)
t "stalwart_api : erreur tronquée à 300 caractères" bash -c '
  source ./install.sh; set +e
  long=$(printf "x%.0s" {1..2000})
  curl() { printf "{\"methodResponses\":[[\"error\",{\"description\":\"%s\"},\"c\"]]}\n200" "$long"; }
  API_AUTH=a:b; out=$(echo "[]" | stalwart_api 2>&1 >/dev/null)
  (( ${#out} < 400 ))'

# Relais : la création échoue (notCreated) → la stratégie reste/repasse sur mx
t "relais : notCreated → stratégie mx, échec signalé" bash -c '
  source ./install.sh; set +e
  RELAY_HOST=smtp.a.fr RELAY_PORT=587 RELAY_USER=u RELAY_PASS=p
  log=$(mktemp)
  set_outbound() { echo "outbound $1" >>"$log"; }
  stalwart_api() { local req; req=$(cat)
    case $req in
      *MtaRoute/get*) echo "{\"methodResponses\":[[\"x:MtaRoute/get\",{\"list\":[]},\"g\"]]}" ;;
      *MtaRoute/set*) echo "{\"methodResponses\":[[\"x:MtaRoute/set\",{\"created\":null,\"notCreated\":{\"r\":{\"type\":\"invalidProperties\"}}},\"c\"]]}" ;;
    esac; }
  ( provision_relay ) >/dev/null 2>&1; rc=$?
  [[ $rc != 0 ]] && ! grep -q "outbound .relay." "$log"'
```

Note : adapter les noms internes (`set_outbound`) aux fonctions réelles du plan 2 si elles diffèrent ; l'intention à tester est « jamais `'relay'` sans route créée ».

- [ ] **Step 2: Compléter le test de bout en bout (`tests/e2e-install.sh`)**

Dans le bloc « Relais SMTP », remplacer l'assertion « relais : pas de doublon au 2e passage » par un passage qui **change** le relais et vérifie la mise à jour en place :

```bash
relay_route() { echo '[["x:MtaRoute/get",{"ids":null,"properties":["name","address","port"]},"g"]]' | api | jq -c '[.methodResponses[0][1].list[] | select(.name == "relay")]'; }
id1=$(relay_route | jq -r '.[0].id')
run out-relay2.txt env RELAY_HOST=smtp2.relay.test RELAY_PORT=465 RELAY_USER=u 'RELAY_PASS=s3cr$t #1' ./install.sh
t "relais : une seule route après changement" test "$(relay_route | jq length)" = 1
t "relais : mise à jour en place (même id)" test "$(relay_route | jq -r '.[0].id')" = "$id1"
t "relais : nouvelle adresse et port" test "$(relay_route | jq -r '.[0] | "\(.address):\(.port)"')" = "smtp2.relay.test:465"
```

Après le bloc `status`, ajouter :

```bash
t "status : ne pose aucune question (stdin fermé)" bash -c './install.sh status </dev/null >/dev/null 2>&1'
```

Après le scénario de reprise de bootstrap, ajouter le re-bootstrap après effacement des volumes :

```bash
# Volumes effacés, .env encore rempli : message clair au lieu d'une erreur obscure
docker compose -p "$COMPOSE_PROJECT_NAME" down -v >/dev/null 2>&1
if ./install.sh >out-wiped.txt 2>&1; then rc=0; else rc=$?; fi
t "volumes effacés : échec explicite" test "$rc" != 0
t "volumes effacés : message de récupération" grep -q "les volumes de Stalwart ont-ils été effacés" out-wiped.txt
# Récupération documentée : vider STALWART_ADMIN → nouveau bootstrap
bash -c 'source ./install.sh; env_set STALWART_ADMIN ""; env_set STALWART_RECOVERY_ADMIN ""'
run out-rebootstrap.txt ./install.sh
t "re-bootstrap : admin permanent accepté" bash -c 'source ./install.sh; load_env; [[ $(auth_status "$STALWART_ADMIN") == 200 ]]'
```

- [ ] **Step 3: Lancer — échec attendu**

Run: `bash tests/unit.sh; bash tests/e2e-install.sh`
Expected: les 3 nouveaux tests unitaires échouent ; e2e : « mise à jour en place (même id) » échoue (la route est détruite et recréée), « status : ne pose aucune question » échoue si le port 25 sortant est fermé et qu'un terminal est simulé — sinon il passe déjà (le comportement est alors couvert par le test unitaire de l'étape 4) ; « volumes effacés » échoue (pas de message), « re-bootstrap » échoue (`API_AUTH non défini`).

- [ ] **Step 4: Implémenter dans `install.sh`**

a) `make_netrc` : refuser un identifiant contenant un blanc, avant d'écrire le fichier :
`[[ $1 != *[[:space:]]* ]] || die "identifiant d'API invalide : il contient un espace (format netrc)"`.

b) `stalwart_api` et le message `notCreated` de `provision_relay` : tronquer le texte affiché à 300 caractères (`${resp:0:300}`).

c) `check_ports_disk` : ajouter `"$STALWART_API_PORT"` à la liste des ports vérifiés.

d) `deliverability` prend un argument `mode` (`interactive` par défaut) ; la saisie du relais n'a lieu que si `mode == interactive` ; `cmd_status` appelle `deliverability batch`. Ajouter le test unitaire :

```bash
t "deliverability batch : jamais de saisie" bash -c '
  source ./install.sh; set +e
  probe_port25() { echo closed; }; public_ip() { echo 1.2.3.4; }; resolve_a() { :; }; resolve_ptr() { :; }
  MAIL_HOSTNAME=mail.a.fr RELAY_HOST=
  read() { echo "read appelé" >&2; return 1; }
  ! deliverability batch 2>&1 | grep -q "read appelé"'
```

e) `provision_relay`, route **existante** et `RELAY_HOST` renseigné : `x:MtaRoute/set` `update` en place (`address`, `port`, `implicitTls`, `authUsername`, `authSecret`), sans toucher à la stratégie si elle vaut déjà `'relay'` ; si elle ne vaut pas `'relay'`, la passer à `'relay'` après la mise à jour réussie (`updated` contient l'id, sinon `die` avec le détail tronqué de `notUpdated`). Les autres cas (création, suppression) restent inchangés. Sans identifiant : `authSecret: {"@type":"None"}` et `authUsername: null`.

f) `configure_env` : si `STALWART_ADMIN` et `STALWART_RECOVERY_ADMIN` sont tous deux vides dans `.env`, écrire un nouvel admin de secours (`env_set STALWART_RECOVERY_ADMIN "admin:$(gen_secret)"`) — `set_default` ne le faisait pas car la clé existait.

g) `bootstrap_stalwart`, cas « `STALWART_ADMIN` renseigné » : si `auth_status "$STALWART_ADMIN"` renvoie 401, mourir avec :
`die "Stalwart ne reconnaît pas l'administrateur enregistré dans .env : les volumes de Stalwart ont-ils été effacés ? Pour réinitialiser : videz STALWART_ADMIN dans .env et relancez ./install.sh (README, « Récupération »)."`

h) README, section « Récupération » : ajouter le cas « volumes effacés » (vider `STALWART_ADMIN`, relancer `./install.sh`).

- [ ] **Step 5: Lancer — succès attendu**

Run: `bash tests/unit.sh && shellcheck install.sh tests/*.sh && bash tests/e2e-install.sh`
Expected: `# 55 ok, 0 échec(s)` (51 + 4) ; ShellCheck muet ; e2e `# 80 ok, 0 échec(s)` (74 − 1 remplacée + 3 relais + 1 status + 3 volumes effacés).

- [ ] **Step 6: Commit**

```bash
git add install.sh tests/unit.sh tests/e2e-install.sh README.md
git commit -m "fix(install): relais mis à jour en place, status non interactif, re-bootstrap guidé, erreurs API tronquées"
```

---

### Task 3: Frontal et CI

**Files:**
- Modify: `Caddyfile`
- Modify: `tests/stack.sh`
- Modify: `.github/workflows/install.yml`

**Interfaces:**
- Consumes : pile de la tâche 2 du plan 2.

- [ ] **Step 1: Écrire les tests (avant la ligne `echo "# $PASS ok…"` de `tests/stack.sh`)**

```bash
t "oauth-* relayé à Stalwart (métadonnées JSON)" \
  bash -c 'curl -sk https://localhost:8444/.well-known/oauth-authorization-server | jq -e ".token_endpoint" >/dev/null'
t "pas de CSP sur une réponse relayée" \
  bash -c '! grep -qi "^content-security-policy:" <<<"$1"' _ "$(hdr https://localhost:8444/.well-known/oauth-authorization-server)"
t "pas d'en-tête Server sur une réponse relayée" \
  bash -c '! grep -qi "^server:" <<<"$1"' _ "$(hdr https://localhost:8444/.well-known/oauth-authorization-server)"
t "pas d'en-tête Server sur la SPA" \
  bash -c '! grep -qi "^server:" <<<"$1"' _ "$(hdr https://localhost:8444/)"
```

- [ ] **Step 2: Lancer — échec attendu**

Run: `bash tests/stack.sh`
Expected: « pas d'en-tête Server sur une réponse relayée » échoue (Stalwart ou Caddy en renvoie un) ; les autres passent ou échouent selon l'état actuel — noter lesquels dans le rapport.

- [ ] **Step 3: Implémenter**

`Caddyfile`, dans le bloc `https://{$MAIL_HOSTNAME}:{$WEBMAIL_PORT}`, en première ligne après `import tls-{$TLS_MODE}` :

```caddyfile
	header -Server # suppression différée par Caddy : s'applique aussi aux réponses relayées
```

et retirer `-Server` du snippet `(security-headers)`.

`.github/workflows/install.yml` : épingler l'action par SHA et annuler les exécutions dépassées :

```yaml
concurrency:
  group: install-${{ github.ref }}
  cancel-in-progress: true
```

(au niveau racine, après `permissions:`) et `uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4`.

- [ ] **Step 4: Lancer — succès attendu**

Run: `bash tests/stack.sh`
Expected: `# 16 ok, 0 échec(s)`.

- [ ] **Step 5: Commit**

```bash
git add Caddyfile tests/stack.sh .github/workflows/install.yml
git commit -m "fix(caddy): en-tête Server retiré partout ; tests oauth-* et CSP ; CI épinglée par SHA"
```

---

## Partie B — Socle du webmail

### Task 4: Projet web, build de production, environnement de dev

**Files:**
- Create: `web/package.json` (via npm), `web/package-lock.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/index.html`, `web/src/main.tsx`, `web/src/strings.ts`, `web/src/mail.css`, `web/.gitignore`
- Create: `.dockerignore`, `scripts/dev-stalwart.sh`
- Modify: `Dockerfile`, `tests/stack.sh`, `.gitignore`
- Delete: `site/`

**Interfaces:**
- Produces : `npm run dev | build | typecheck | test | e2e` dans `web/` ; build dans `web/dist/` ; proxy de dev vers `STALWART_DEV_URL` (défaut `http://127.0.0.1:8080`) pour `/jmap`, `/api`, `/auth`, `/.well-known`.

- [ ] **Step 1: Adapter le test de la pile au vrai build**

Dans `tests/stack.sh`, remplacer l'assertion « assets en immutable » (elle visait `site/assets/app.css`, qui disparaît) par :

```bash
asset=$(curl -sk https://localhost:8444/ | grep -oE '/assets/[^"]+\.js' | head -n 1)
t "assets Vite en immutable" bash -c 'grep -qi "^cache-control: public, max-age=31536000, immutable" <<<"$1"' _ "$(hdr "https://localhost:8444$asset")"
t "SPA : bundle JavaScript référencé" test -n "$asset"
```

Run: `bash tests/stack.sh`
Expected: FAIL — « SPA : bundle JavaScript référencé » (la page provisoire n'a pas de bundle).

- [ ] **Step 2: Créer le projet**

```bash
mkdir -p web && cd web
npm init -y >/dev/null
npm install react@19 react-dom@19
npm install -D typescript vite @vitejs/plugin-react vitest @types/react @types/react-dom @types/node @playwright/test
```

Puis remplacer le bloc `"scripts"` de `web/package.json` par :

```json
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "e2e": "playwright test"
  },
```

et ajouter `"private": true` et `"type": "module"`.

`web/tsconfig.json` :

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noFallthroughCasesInSwitch": true,
    "isolatedModules": true,
    "skipLibCheck": true,
    "types": ["vite/client", "node"]
  },
  "include": ["src", "e2e", "vite.config.ts", "playwright.config.ts"]
}
```

`web/vite.config.ts` :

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

`web/index.html` :

```html
<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>stalmail</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

`web/src/strings.ts` (complété par les tâches suivantes) :

```ts
// Toutes les chaînes de l'interface (spec §7 : français seul en V1, centralisé).
export const t = {
  appName: 'stalmail',
} as const;
```

`web/src/main.tsx` (provisoire, remplacé à la tâche 9) :

```tsx
import { createRoot } from 'react-dom/client';
import './mail.css';
import { t } from './strings';

createRoot(document.getElementById('root')!).render(<p>{t.appName}</p>);
```

`web/src/mail.css` : `cp design/mail.css web/src/mail.css` (copie conforme).

`web/.gitignore` : `node_modules/`, `dist/`, `test-results/`, `playwright-report/`.

- [ ] **Step 3: Build de production dans l'image**

`.dockerignore` (racine) :

```
.git
.env
.env.*
.bootstrap-response.json
backups
web/node_modules
web/dist
design
spikes
```

`Dockerfile` :

```dockerfile
# Étape 1 : build du webmail (Vite).
FROM node:24-alpine@sha256:ebfe2f90462722a7a4de65e91990e97fe0d401c70e0e762c5b53302f905ec1c1 AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# Étape 2 : frontal Caddy servant le build.
FROM caddy:2.11.4@sha256:0c994536bddb66445885237f1a5dcc1916bccea922661c76b4e9fc24061f9b52
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=web /src/web/dist/ /srv/
```

Supprimer `site/` (`git rm -r site`).

- [ ] **Step 4: Environnement de dev**

`scripts/dev-stalwart.sh` :

```bash
#!/usr/bin/env bash
# Stalwart local pour « npm run dev » : alice (mot de passe), totp (mot de passe + TOTP),
# client OAuth stalmail-web autorisé pour http://localhost:5173. Idempotent.
# Usage : ./scripts/dev-stalwart.sh   (puis : cd web && npm run dev)
set -euo pipefail
cd "$(dirname "$0")/.."
URL=http://127.0.0.1:8080
ADMIN=admin:devpassword # admin de secours de compose.dev.yml (DEV UNIQUEMENT)
TOTP_SECRET=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ # 160 bits : Stalwart refuse les secrets < 128 bits

netrc=$(mktemp); trap 'rm -f "$netrc"' EXIT
printf 'machine 127.0.0.1 login %s password %s\n' "${ADMIN%%:*}" "${ADMIN#*:}" >"$netrc"
api() { jq -c '{using: ["urn:ietf:params:jmap:core", "urn:stalwart:jmap"], methodCalls: .}' \
  | curl -fsS --netrc-file "$netrc" -H 'Content-Type: application/json' --data @- "$URL/jmap/"; }

docker compose -f compose.dev.yml up -d --wait >/dev/null
if api <<<'[["x:Domain/query",{},"q"]]' | jq -e '.methodResponses[0][0] == "error"' >/dev/null; then
  api <<<'[["x:Bootstrap/set",{"update":{"singleton":{"serverHostname":"mail.example.test","defaultDomain":"example.test","requestTlsCertificate":false}}},"b"]]' >/dev/null
  docker compose -f compose.dev.yml up -d --force-recreate --wait >/dev/null
fi
did=$(api <<<'[["x:Domain/query",{"filter":{"name":"example.test"}},"q"]]' | jq -r '.methodResponses[0][1].ids[0]')

ensure_user() { # nom mot_de_passe [otpauth]
  if [[ $(jq -cn --arg n "$1" '[["x:Account/query",{filter:{name:$n}},"q"]]' | api | jq '.methodResponses[0][1].ids | length') == 0 ]]; then
    N=$1 P=$2 O=${3:-} D=$did jq -cn '[["x:Account/set",{create:{a:{"@type":"User",name:env.N,domainId:env.D,
      credentials:{"0":({"@type":"Password",secret:env.P} + (if env.O == "" then {} else {otpAuth:env.O} end))}}}},"c"]]' | api >/dev/null
  fi
}
ensure_user alice alice-dev-password
ensure_user totp totp-dev-password "otpauth://totp/stalmail:totp@example.test?secret=$TOTP_SECRET&issuer=stalmail&algorithm=SHA1&digits=6&period=30"

cid=$(api <<<'[["x:OAuthClient/query",{"filter":{"clientId":"stalmail-web"}},"q"]]' | jq -r '.methodResponses[0][1].ids[0] // empty')
uris='{"http://localhost:5173":true,"https://mail.example.test":true}'
if [[ -z $cid ]]; then
  jq -cn --argjson u "$uris" '[["x:OAuthClient/set",{create:{c:{clientId:"stalmail-web",redirectUris:$u,contacts:{}}}},"c"]]' | api >/dev/null
else
  jq -cn --arg i "$cid" --argjson u "$uris" '[["x:OAuthClient/set",{update:{($i):{redirectUris:$u}}},"u"]]' | api >/dev/null
fi
echo "Stalwart de dev prêt : alice@example.test / alice-dev-password ; totp@example.test / totp-dev-password (secret TOTP $TOTP_SECRET)"
```

`chmod +x scripts/dev-stalwart.sh`. Ajouter `scripts/*.sh` à la commande ShellCheck de `.github/workflows/install.yml` (`shellcheck install.sh tests/*.sh scripts/*.sh`).

- [ ] **Step 5: Vérifier**

Run:
```bash
shellcheck scripts/dev-stalwart.sh && ./scripts/dev-stalwart.sh && ./scripts/dev-stalwart.sh
(cd web && npm run typecheck && npm run build) && bash tests/stack.sh
```
Expected: ShellCheck muet ; le script affiche deux fois « Stalwart de dev prêt … » (idempotent) ; `typecheck` et `build` sans erreur ; pile `# 17 ok, 0 échec(s)` (16 − 1 remplacée + 2).

Vérification manuelle du proxy : `(cd web && npm run dev &) ; sleep 3; curl -s -o /dev/null -w '%{http_code}\n' http://localhost:5173/.well-known/jmap` → `401` (relayé à Stalwart, pas d'authentification) ; arrêter le serveur.

- [ ] **Step 6: Commit**

```bash
git add web .dockerignore Dockerfile scripts/dev-stalwart.sh tests/stack.sh .github/workflows/install.yml
git rm -r -q site
git commit -m "feat(web): projet Vite + React + TS, build multi-étapes dans l'image Caddy, Stalwart de dev"
```

---

### Task 5: `jmap/auth.ts` — connexion, TOTP, renouvellement

**Files:**
- Create: `web/src/jmap/auth.ts`
- Create: `web/src/jmap/auth.test.ts`

**Interfaces:**
- Produces :
  - `CLIENT_ID = 'stalmail-web'`, `REFRESH_KEY = 'stalmail.refresh'`
  - `type LoginResult = { kind: 'ok' } | { kind: 'mfa'; submit(code: string): Promise<LoginResult> } | { kind: 'invalid' } | { kind: 'rate-limited' } | { kind: 'error'; message: string }`
  - `pkcePair(): Promise<{ verifier: string; challenge: string }>`
  - `createAuth(deps: AuthDeps): Auth` avec `Auth = { login(email, password): Promise<LoginResult>; getAccessToken(): Promise<string | null>; handleUnauthorized(): Promise<boolean>; logout(): void; isAuthenticated(): boolean; hasStoredSession(): boolean; subscribe(listener): () => void; onStorage(key: string | null, newValue: string | null): void }`
  - `AuthDeps = { origin: string; fetch?; storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>; now?(): number; setTimer?(fn, ms): unknown; clearTimer?(handle): void }`

- [ ] **Step 1: Écrire les tests (`web/src/jmap/auth.test.ts`)**

```ts
import { describe, expect, it } from 'vitest';
import { createAuth, pkcePair, REFRESH_KEY } from './auth';

type Reply = { status?: number; json: unknown };
function fakeServer(routes: Record<string, (body: Record<string, string>) => Reply>) {
  const calls: { path: string; body: Record<string, string> }[] = [];
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    const raw = init?.body;
    const body = raw instanceof URLSearchParams ? Object.fromEntries(raw) : JSON.parse(String(raw));
    calls.push({ path, body });
    const r = routes[path](body);
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200 });
  };
  return { fetch: fetch as typeof globalThis.fetch, calls };
}
function memoryStorage(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), map: m };
}
function timers() {
  const pending: { fn: () => void; ms: number }[] = [];
  return { pending, setTimer: (fn: () => void, ms: number) => (pending.push({ fn, ms }), pending.length - 1), clearTimer: () => {} };
}
const ORIGIN = 'https://mail.a.fr:8444';
const token = (extra: Record<string, unknown> = {}) => ({ json: { access_token: 'AT1', token_type: 'Bearer', expires_in: 3600, ...extra } });

describe('pkcePair', () => {
  it('produit un challenge S256 du verifier, en base64url', async () => {
    const { verifier, challenge } = await pkcePair();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    expect(challenge).toBe(Buffer.from(digest).toString('base64url'));
  });
});

describe('login', () => {
  it('échange le code avec le même PKCE et stocke le refresh token', async () => {
    const s = fakeServer({
      '/api/auth': () => ({ json: { type: 'authenticated', client_code: 'C1' } }),
      '/auth/token': () => token({ refresh_token: 'RT1' }),
    });
    const storage = memoryStorage();
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage, ...timers() });
    expect(await auth.login('alice@a.fr', 'pw')).toEqual({ kind: 'ok' });
    const [a, tk] = s.calls;
    expect(a.body).toMatchObject({ type: 'authCode', accountName: 'alice@a.fr', clientId: 'stalmail-web', redirectUri: ORIGIN, codeChallengeMethod: 'S256' });
    expect(tk.body).toMatchObject({ grant_type: 'authorization_code', code: 'C1', client_id: 'stalmail-web', redirect_uri: ORIGIN });
    const expected = Buffer.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(tk.body.code_verifier)))).toString('base64url');
    expect(a.body.codeChallenge).toBe(expected);
    expect(storage.map.get(REFRESH_KEY)).toBe('RT1');
    expect(await auth.getAccessToken()).toBe('AT1');
    expect([...storage.map.values()].join()).not.toContain('pw');
  });

  it('demande le code TOTP puis le transmet comme mfaToken', async () => {
    let step = 0;
    const s = fakeServer({
      '/api/auth': (b) => (step++ === 0 ? { json: { type: 'mfaRequired' } } : b.mfaToken === '123456' ? { json: { type: 'authenticated', client_code: 'C2' } } : { json: { type: 'failure' } }),
      '/auth/token': () => token({ refresh_token: 'RT2' }),
    });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage: memoryStorage(), ...timers() });
    const r = await auth.login('totp@a.fr', 'pw');
    expect(r.kind).toBe('mfa');
    if (r.kind !== 'mfa') return;
    expect(await r.submit('123456')).toEqual({ kind: 'ok' });
    expect(s.calls[1].body).toMatchObject({ mfaToken: '123456', accountSecret: 'pw' });
  });

  it('distingue identifiants invalides et trop de tentatives', async () => {
    const invalid = fakeServer({ '/api/auth': () => ({ json: { type: 'failure' } }) });
    const limited = fakeServer({ '/api/auth': () => ({ status: 429, json: {} }) });
    expect(await createAuth({ origin: ORIGIN, fetch: invalid.fetch, storage: memoryStorage(), ...timers() }).login('a', 'b')).toEqual({ kind: 'invalid' });
    expect(await createAuth({ origin: ORIGIN, fetch: limited.fetch, storage: memoryStorage(), ...timers() }).login('a', 'b')).toEqual({ kind: 'rate-limited' });
  });
});

describe('renouvellement', () => {
  it('programme le renouvellement à expires_in − 60 s et conserve le refresh token absent de la réponse', async () => {
    const tm = timers();
    const s = fakeServer({
      '/api/auth': () => ({ json: { type: 'authenticated', client_code: 'C' } }),
      '/auth/token': (b) => (b.grant_type === 'authorization_code' ? token({ refresh_token: 'RT1' }) : { json: { access_token: 'AT2', expires_in: 3600 } }),
    });
    const storage = memoryStorage();
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage, ...tm });
    await auth.login('a', 'b');
    expect(tm.pending.at(-1)!.ms).toBe(3540_000);
    tm.pending.at(-1)!.fn();
    await new Promise((r) => setTimeout(r, 0));
    expect(s.calls.at(-1)!.body).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'RT1', client_id: 'stalmail-web' });
    expect(await auth.getAccessToken()).toBe('AT2');
    expect(storage.map.get(REFRESH_KEY)).toBe('RT1');
  });

  it('remplace le refresh token quand Stalwart en émet un nouveau (rotation des 4 derniers jours)', async () => {
    const s = fakeServer({ '/auth/token': () => token({ refresh_token: 'RT-NEW' }) });
    const storage = memoryStorage({ [REFRESH_KEY]: 'RT-OLD' });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage, ...timers() });
    expect(await auth.getAccessToken()).toBe('AT1');
    expect(storage.map.get(REFRESH_KEY)).toBe('RT-NEW');
  });

  it('relit le refresh token stocké avant chaque renouvellement (un autre onglet a pu le changer)', async () => {
    const s = fakeServer({ '/auth/token': () => token() });
    const storage = memoryStorage({ [REFRESH_KEY]: 'RT-A' });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage, ...timers() });
    storage.setItem(REFRESH_KEY, 'RT-B');
    await auth.getAccessToken();
    expect(s.calls[0].body.refresh_token).toBe('RT-B');
  });

  it('invalid_grant efface la session et prévient les abonnés', async () => {
    const s = fakeServer({ '/auth/token': () => ({ status: 400, json: { error: 'invalid_grant' } }) });
    const storage = memoryStorage({ [REFRESH_KEY]: 'RT' });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage, ...timers() });
    let notified = 0;
    auth.subscribe(() => notified++);
    expect(await auth.getAccessToken()).toBeNull();
    expect(storage.map.has(REFRESH_KEY)).toBe(false);
    expect(notified).toBeGreaterThan(0);
  });

  it('une erreur réseau garde la session et réessaie 30 s plus tard', async () => {
    const tm = timers();
    const storage = memoryStorage({ [REFRESH_KEY]: 'RT' });
    const failing = (async () => { throw new TypeError('network'); }) as unknown as typeof fetch;
    const auth = createAuth({ origin: ORIGIN, fetch: failing, storage, ...tm });
    expect(await auth.getAccessToken()).toBeNull();
    expect(storage.map.get(REFRESH_KEY)).toBe('RT');
    expect(tm.pending.at(-1)!.ms).toBe(30_000);
  });

  it('des renouvellements simultanés ne font qu’une requête', async () => {
    const s = fakeServer({ '/auth/token': () => token() });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage: memoryStorage({ [REFRESH_KEY]: 'RT' }), ...timers() });
    await Promise.all([auth.getAccessToken(), auth.getAccessToken(), auth.handleUnauthorized()]);
    expect(s.calls).toHaveLength(1);
  });
});

describe('session et onglets', () => {
  it('une déconnexion dans un autre onglet déconnecte celui-ci', async () => {
    const s = fakeServer({ '/auth/token': () => token() });
    const auth = createAuth({ origin: ORIGIN, fetch: s.fetch, storage: memoryStorage({ [REFRESH_KEY]: 'RT' }), ...timers() });
    await auth.getAccessToken();
    expect(auth.isAuthenticated()).toBe(true);
    auth.onStorage(REFRESH_KEY, null);
    expect(auth.isAuthenticated()).toBe(false);
  });

  it('logout efface le refresh token', async () => {
    const storage = memoryStorage({ [REFRESH_KEY]: 'RT' });
    const auth = createAuth({ origin: ORIGIN, fetch: fakeServer({}).fetch, storage, ...timers() });
    expect(auth.hasStoredSession()).toBe(true);
    auth.logout();
    expect(auth.hasStoredSession()).toBe(false);
  });
});
```

- [ ] **Step 2: Lancer — échec attendu**

Run: `cd web && npx vitest run src/jmap/auth.test.ts`
Expected: FAIL — `Failed to resolve import "./auth"`.

- [ ] **Step 3: Implémenter `web/src/jmap/auth.ts`**

```ts
// Authentification OAuth (spec §5) : /api/auth + PKCE, échange du code, renouvellement proactif.
// Stalwart n'émet un nouveau refresh token que dans les 4 derniers jours de validité de l'ancien
// (OidcProvider.refreshTokenRenewal) : on garde l'ancien tant qu'aucun nouveau n'est fourni.
export const CLIENT_ID = 'stalmail-web';
export const REFRESH_KEY = 'stalmail.refresh';
const RETRY_MS = 30_000;

export type LoginResult =
  | { kind: 'ok' }
  | { kind: 'mfa'; submit: (code: string) => Promise<LoginResult> }
  | { kind: 'invalid' }
  | { kind: 'rate-limited' }
  | { kind: 'error'; message: string };

export interface AuthDeps {
  origin: string;
  fetch?: typeof fetch;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export type Auth = ReturnType<typeof createAuth>;

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function pkcePair() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: b64url(new Uint8Array(digest)) };
}

export function createAuth(deps: AuthDeps) {
  const http = deps.fetch ?? fetch.bind(globalThis);
  const storage = deps.storage ?? localStorage;
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const redirectUri = deps.origin;
  let access: { token: string; expiresAt: number } | null = null;
  let timer: unknown = null;
  let refreshing: Promise<boolean> | null = null;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());

  function schedule(ms: number) {
    if (timer !== null) clearTimer(timer);
    timer = setTimer(() => void refresh(), Math.max(0, ms));
  }

  function clearSession() {
    if (timer !== null) clearTimer(timer);
    timer = null;
    access = null;
    storage.removeItem(REFRESH_KEY);
    emit();
  }

  async function tokenRequest(params: Record<string, string>): Promise<'ok' | 'denied' | 'error'> {
    let res: Response;
    try {
      res = await http(`${deps.origin}/auth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: CLIENT_ID, ...params }),
      });
    } catch {
      return 'error';
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok || typeof body.access_token !== 'string') return res.status >= 400 && res.status < 500 ? 'denied' : 'error';
    access = { token: body.access_token, expiresAt: now() + body.expires_in * 1000 };
    if (typeof body.refresh_token === 'string') storage.setItem(REFRESH_KEY, body.refresh_token);
    schedule((body.expires_in - 60) * 1000);
    emit();
    return 'ok';
  }

  function refresh(): Promise<boolean> {
    refreshing ??= (async () => {
      const stored = storage.getItem(REFRESH_KEY); // relu à chaque fois : un autre onglet a pu le changer
      if (!stored) {
        if (access) clearSession();
        return false;
      }
      const r = await tokenRequest({ grant_type: 'refresh_token', refresh_token: stored });
      if (r === 'denied') clearSession();
      if (r === 'error') schedule(RETRY_MS);
      return r === 'ok';
    })().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  async function login(email: string, password: string): Promise<LoginResult> {
    const { verifier, challenge } = await pkcePair();
    const attempt = async (mfaToken?: string): Promise<LoginResult> => {
      let res: Response;
      try {
        res = await http(`${deps.origin}/api/auth`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'authCode', accountName: email, accountSecret: password, mfaToken,
            clientId: CLIENT_ID, redirectUri, codeChallenge: challenge, codeChallengeMethod: 'S256',
          }),
        });
      } catch {
        return { kind: 'error', message: 'network' };
      }
      if (res.status === 429) return { kind: 'rate-limited' };
      const body = await res.json().catch(() => ({}));
      switch (body.type) {
        case 'mfaRequired':
          return { kind: 'mfa', submit: (code) => attempt(code) };
        case 'failure':
          return { kind: 'invalid' };
        case 'authenticated': {
          const r = await tokenRequest({ grant_type: 'authorization_code', code: body.client_code, code_verifier: verifier, redirect_uri: redirectUri });
          return r === 'ok' ? { kind: 'ok' } : { kind: 'error', message: r };
        }
        default:
          return { kind: 'error', message: `HTTP ${res.status}` };
      }
    };
    return attempt();
  }

  return {
    login,
    async getAccessToken(): Promise<string | null> {
      if (access && access.expiresAt - now() > 30_000) return access.token;
      return (await refresh()) ? access!.token : null;
    },
    handleUnauthorized(): Promise<boolean> {
      access = null;
      return refresh();
    },
    logout: clearSession,
    isAuthenticated: () => access !== null,
    hasStoredSession: () => storage.getItem(REFRESH_KEY) !== null,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    onStorage(key: string | null, newValue: string | null) {
      if ((key === REFRESH_KEY || key === null) && newValue === null && access) clearSession();
    },
  };
}
```

- [ ] **Step 4: Lancer — succès attendu**

Run: `cd web && npx vitest run src/jmap/auth.test.ts && npm run typecheck`
Expected: 12 tests passent ; typecheck sans erreur.

- [ ] **Step 5: Commit**

```bash
git add web/src/jmap/auth.ts web/src/jmap/auth.test.ts
git commit -m "feat(web): authentification OAuth PKCE, TOTP et renouvellement proactif"
```

---

### Task 6: `jmap/client.ts` — session et requêtes

**Files:**
- Create: `web/src/jmap/client.ts`
- Create: `web/src/jmap/client.test.ts`

**Interfaces:**
- Consumes : `Auth.getAccessToken`, `Auth.handleUnauthorized` (tâche 5).
- Produces :
  - `type Invocation = [string, Record<string, unknown>, string]`
  - `interface JmapSession { apiUrl; eventSourceUrl; downloadUrl; uploadUrl; accountId; username }`
  - `class JmapError extends Error { type: string }`
  - `localize(url: string, origin: string): string`
  - `result<T>(responses: Invocation[], id: string): T` (lève `JmapError` sur `["error", …]`)
  - `createClient({ origin, auth, fetch? })` → `{ loadSession(): Promise<JmapSession>; request(calls: Invocation[]): Promise<Invocation[]>; authed(url, init?): Promise<Response>; session(): JmapSession | null }`

- [ ] **Step 1: Écrire les tests (`web/src/jmap/client.test.ts`)**

```ts
import { describe, expect, it } from 'vitest';
import { createClient, JmapError, localize, result, type Invocation } from './client';

const ORIGIN = 'https://mail.a.fr:8444';
const SESSION = {
  apiUrl: 'https://mail.a.fr/jmap/',
  eventSourceUrl: 'https://mail.a.fr/jmap/eventsource/?types={types}&closeafter={closeafter}&ping={ping}',
  downloadUrl: 'https://mail.a.fr/jmap/download/{accountId}/{blobId}/{name}?accept={type}',
  uploadUrl: 'https://mail.a.fr/jmap/upload/{accountId}/',
  primaryAccounts: { 'urn:ietf:params:jmap:mail': 'acc1' },
  username: 'alice@a.fr',
};
function authStub(tokens: (string | null)[], refreshOk = true) {
  let refreshes = 0;
  return {
    getAccessToken: async () => tokens.shift() ?? null,
    handleUnauthorized: async () => (refreshes++, refreshOk),
    refreshes: () => refreshes,
  };
}
function server(handler: (url: string, init: RequestInit) => Response) {
  const seen: { url: string; auth: string | null; body?: unknown }[] = [];
  const fetch = (async (url: string, init: RequestInit = {}) => {
    seen.push({ url, auth: new Headers(init.headers).get('Authorization'), body: init.body ? JSON.parse(String(init.body)) : undefined });
    return handler(url, init);
  }) as unknown as typeof globalThis.fetch;
  return { fetch, seen };
}
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });

describe('localize', () => {
  it('garde chemin, gabarits et requête, et vise l’origine du webmail (avec son port)', () => {
    expect(localize(SESSION.downloadUrl, ORIGIN)).toBe('https://mail.a.fr:8444/jmap/download/{accountId}/{blobId}/{name}?accept={type}');
    expect(localize(SESSION.eventSourceUrl, ORIGIN)).toBe('https://mail.a.fr:8444/jmap/eventsource/?types={types}&closeafter={closeafter}&ping={ping}');
  });
});

describe('request', () => {
  it('charge la session une fois, ajoute accountId et le Bearer', async () => {
    const s = server((url) => (url.endsWith('/.well-known/jmap') ? json(SESSION) : json({ methodResponses: [['Mailbox/get', { list: [] }, 'm']] })));
    const c = createClient({ origin: ORIGIN, auth: authStub(['T', 'T', 'T']), fetch: s.fetch });
    await c.request([['Mailbox/get', { ids: null }, 'm']]);
    await c.request([['Mailbox/get', { ids: null }, 'm']]);
    expect(s.seen.filter((x) => x.url.endsWith('/.well-known/jmap'))).toHaveLength(1);
    const call = s.seen.find((x) => x.url === `${ORIGIN}/jmap/`)!;
    expect(call.auth).toBe('Bearer T');
    expect((call.body as { methodCalls: Invocation[] }).methodCalls[0][1]).toEqual({ accountId: 'acc1', ids: null });
    expect(c.session()!.username).toBe('alice@a.fr');
  });

  it('sur 401 : un renouvellement puis rejeu avec le nouveau token', async () => {
    let first = true;
    const s = server((url) => {
      if (url.endsWith('/.well-known/jmap')) return json(SESSION);
      if (first) { first = false; return json({}, 401); }
      return json({ methodResponses: [] });
    });
    const auth = authStub(['T1', 'T1', 'T2']);
    const c = createClient({ origin: ORIGIN, auth, fetch: s.fetch });
    await c.request([]);
    expect(auth.refreshes()).toBe(1);
    expect(s.seen.at(-1)!.auth).toBe('Bearer T2');
  });

  it('401 persistant : une seule tentative de renouvellement puis JmapError unauthenticated', async () => {
    const s = server(() => json({}, 401));
    const auth = authStub(['T', 'T', 'T', 'T']);
    const c = createClient({ origin: ORIGIN, auth, fetch: s.fetch });
    await expect(c.loadSession()).rejects.toMatchObject({ type: 'unauthenticated' });
    expect(auth.refreshes()).toBe(1);
  });

  it('pas de token : JmapError unauthenticated sans appel réseau', async () => {
    const s = server(() => json({}));
    const c = createClient({ origin: ORIGIN, auth: authStub([null]), fetch: s.fetch });
    await expect(c.loadSession()).rejects.toBeInstanceOf(JmapError);
    expect(s.seen).toHaveLength(0);
  });
});

describe('result', () => {
  it('renvoie les arguments de la réponse ou lève l’erreur JMAP', () => {
    const r: Invocation[] = [['Email/get', { list: [1] }, 'g'], ['error', { type: 'cannotCalculateChanges' }, 'c']];
    expect(result<{ list: number[] }>(r, 'g').list).toEqual([1]);
    expect(() => result(r, 'c')).toThrow(expect.objectContaining({ type: 'cannotCalculateChanges' }));
  });
});
```

- [ ] **Step 2: Lancer — échec attendu**

Run: `cd web && npx vitest run src/jmap/client.test.ts`
Expected: FAIL — `Failed to resolve import "./client"`.

- [ ] **Step 3: Implémenter `web/src/jmap/client.ts`**

```ts
// Client JMAP (spec §6) : session, lots d'appels, 401 → un renouvellement puis rejeu.
import type { Auth } from './auth';

export type Invocation = [string, Record<string, unknown>, string];

export interface JmapSession {
  apiUrl: string;
  eventSourceUrl: string;
  downloadUrl: string;
  uploadUrl: string;
  accountId: string;
  username: string;
}

export class JmapError extends Error {
  constructor(public type: string, message = type) {
    super(message);
  }
}

// Stalwart construit les URL de session sur son nom d'hôte, sans le port du webmail :
// on garde chemin, gabarits {…} et requête, et on vise l'origine courante.
export const localize = (url: string, origin: string) => url.replace(/^https?:\/\/[^/]+/, origin);

export function result<T>(responses: Invocation[], id: string): T {
  const found = responses.find((r) => r[2] === id);
  if (!found) throw new JmapError('missingResponse', `réponse ${id} absente`);
  if (found[0] === 'error') throw new JmapError(String(found[1].type), String(found[1].description ?? found[1].type));
  return found[1] as T;
}

export type Client = ReturnType<typeof createClient>;

export function createClient(deps: { origin: string; auth: Pick<Auth, 'getAccessToken' | 'handleUnauthorized'>; fetch?: typeof fetch }) {
  const http = deps.fetch ?? fetch.bind(globalThis);
  let session: JmapSession | null = null;

  async function authed(url: string, init: RequestInit = {}): Promise<Response> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await deps.auth.getAccessToken();
      if (!token) break;
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${token}`);
      const res = await http(url, { ...init, headers });
      if (res.status !== 401) return res;
      if (attempt === 0 && !(await deps.auth.handleUnauthorized())) break;
    }
    throw new JmapError('unauthenticated');
  }

  async function loadSession(): Promise<JmapSession> {
    const res = await authed(`${deps.origin}/.well-known/jmap`);
    if (!res.ok) throw new JmapError('session', `session HTTP ${res.status}`);
    const s = await res.json();
    session = {
      apiUrl: localize(s.apiUrl, deps.origin),
      eventSourceUrl: localize(s.eventSourceUrl, deps.origin),
      downloadUrl: localize(s.downloadUrl, deps.origin),
      uploadUrl: localize(s.uploadUrl, deps.origin),
      accountId: s.primaryAccounts['urn:ietf:params:jmap:mail'],
      username: s.username,
    };
    return session;
  }

  async function request(calls: Invocation[]): Promise<Invocation[]> {
    const s = session ?? (await loadSession());
    const res = await authed(s.apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail'],
        methodCalls: calls.map(([m, args, id]) => [m, { accountId: s.accountId, ...args }, id]),
      }),
    });
    if (!res.ok) throw new JmapError('http', `HTTP ${res.status}`);
    return (await res.json()).methodResponses;
  }

  return { loadSession, request, authed, session: () => session };
}
```

- [ ] **Step 4: Lancer — succès attendu**

Run: `cd web && npx vitest run src/jmap && npm run typecheck`
Expected: 18 tests passent (12 + 6) ; typecheck sans erreur.

- [ ] **Step 5: Commit**

```bash
git add web/src/jmap/client.ts web/src/jmap/client.test.ts
git commit -m "feat(web): client JMAP (session, lots, 401 avec un seul renouvellement)"
```

---

### Task 7: `jmap/push.ts` — évènements temps réel

**Files:**
- Create: `web/src/jmap/push.ts`
- Create: `web/src/jmap/push.test.ts`

**Interfaces:**
- Consumes : `Client.authed`, `JmapSession.eventSourceUrl` (tâche 6).
- Produces :
  - `createSseParser(onEvent: (e: { event: string; data: string }) => void): (chunk: string) => void`
  - `startPush(deps: PushDeps): { stop(): void }` avec `PushDeps = { url(): string; authed(url, init?): Promise<Response>; onChange(): void; sleep?(ms): Promise<void>; setTimer?; clearTimer?; random?(): number }` — `onChange` est appelé sur chaque évènement `state` **et** après chaque reconnexion (rattrapage).

- [ ] **Step 1: Écrire les tests (`web/src/jmap/push.test.ts`)**

```ts
import { describe, expect, it } from 'vitest';
import { createSseParser, startPush } from './push';

describe('createSseParser', () => {
  it('recolle un évènement coupé entre deux morceaux', () => {
    const got: unknown[] = [];
    const feed = createSseParser((e) => got.push(e));
    feed('event: state\ndata: {"a"');
    feed(':1}\n\nevent: ping\ndata: {}\n');
    feed('\n');
    expect(got).toEqual([{ event: 'state', data: '{"a":1}' }, { event: 'ping', data: '{}' }]);
  });

  it('gère un \\r\\n coupé entre deux morceaux sans créer de ligne vide', () => {
    const got: unknown[] = [];
    const feed = createSseParser((e) => got.push(e));
    feed('event: state\r');
    feed('\ndata: x\r\n\r\n');
    expect(got).toEqual([{ event: 'state', data: 'x' }]);
  });

  it('ignore les commentaires et concatène les data multiples', () => {
    const got: unknown[] = [];
    createSseParser((e) => got.push(e))(': keepalive\ndata: a\ndata: b\n\n');
    expect(got).toEqual([{ event: 'message', data: 'a\nb' }]);
  });
});

// Flux contrôlé par le test : push(chunk) puis end().
function controlledStream() {
  let ctl!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => void (ctl = c) });
  const enc = new TextEncoder();
  return { body, push: (s: string) => ctl.enqueue(enc.encode(s)), end: () => ctl.close(), error: () => ctl.error(new Error('reset')) };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('startPush', () => {
  it('appelle onChange sur un évènement state et remplit le gabarit d’URL', async () => {
    const stream = controlledStream();
    const urls: string[] = [];
    let changes = 0;
    const push = startPush({
      url: () => 'https://m/jmap/eventsource/?types={types}&closeafter={closeafter}&ping={ping}',
      authed: async (u) => (urls.push(u), new Response(stream.body)),
      onChange: () => changes++,
      sleep: () => new Promise(() => {}),
    });
    await tick();
    stream.push('event: state\ndata: {"@type":"StateChange","changed":{"a":{"Email":"s1"}}}\n\n');
    await tick();
    expect(urls[0]).toBe('https://m/jmap/eventsource/?types=Email,Mailbox&closeafter=no&ping=30');
    expect(changes).toBe(1);
    push.stop();
  });

  it('se reconnecte après une coupure, avec backoff, puis rattrape (onChange)', async () => {
    const s1 = controlledStream();
    const s2 = controlledStream();
    const queue = [s1, s2];
    const delays: number[] = [];
    let changes = 0;
    const push = startPush({
      url: () => 'u',
      authed: async () => new Response(queue.shift()!.body),
      onChange: () => changes++,
      sleep: async (ms) => void delays.push(ms),
      random: () => 1,
    });
    await tick();
    s1.end(); // fin du flux (redémarrage du serveur)
    for (let i = 0; i < 5; i++) await tick();
    expect(delays).toEqual([1000]);
    expect(changes).toBe(1); // rattrapage après reconnexion
    push.stop();
  });

  it('le chien de garde coupe un flux muet après 2 × l’intervalle annoncé', async () => {
    const stream = controlledStream();
    const armed: number[] = [];
    let fire: (() => void) | null = null;
    const push = startPush({
      url: () => 'u',
      authed: async (_u, init) => {
        init?.signal?.addEventListener('abort', () => stream.error());
        return new Response(stream.body);
      },
      onChange: () => {},
      sleep: () => new Promise(() => {}),
      setTimer: (fn, ms) => (armed.push(ms), (fire = fn), 0),
      clearTimer: () => {},
    });
    await tick();
    stream.push('event: ping\ndata: {"interval":30000}\n\n');
    await tick();
    expect(armed.at(-1)).toBe(60000);
    fire!();
    await tick();
    push.stop();
  });

  it('stop() interrompt et ne relance plus', async () => {
    let calls = 0;
    const push = startPush({ url: () => 'u', authed: async () => (calls++, new Response(controlledStream().body)), onChange: () => {}, sleep: async () => {} });
    await tick();
    push.stop();
    await tick(); await tick();
    expect(calls).toBe(1);
  });
});
```

- [ ] **Step 2: Lancer — échec attendu**

Run: `cd web && npx vitest run src/jmap/push.test.ts`
Expected: FAIL — `Failed to resolve import "./push"`.

- [ ] **Step 3: Implémenter `web/src/jmap/push.ts`**

```ts
// Push JMAP (spec §6) : fetch + Bearer sur l'URL d'évènements (EventSource ne peut pas envoyer
// d'en-tête Authorization), flux text/event-stream parsé à la main, reconnexion avec backoff.
export interface SseEvent {
  event: string;
  data: string;
}

export function createSseParser(onEvent: (e: SseEvent) => void) {
  let buf = '';
  return (chunk: string) => {
    buf += chunk;
    // Un \r final peut être la première moitié d'un \r\n : on le garde pour le morceau suivant.
    const keep = buf.endsWith('\r') ? '\r' : '';
    let text = (keep ? buf.slice(0, -1) : buf).replace(/\r\n?/g, '\n');
    let i: number;
    while ((i = text.indexOf('\n\n')) !== -1) {
      const block = text.slice(0, i);
      text = text.slice(i + 2);
      const ev: SseEvent = { event: 'message', data: '' };
      for (const line of block.split('\n')) {
        if (line === '' || line.startsWith(':')) continue;
        const colon = line.indexOf(':');
        const field = colon === -1 ? line : line.slice(0, colon);
        const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
        if (field === 'event') ev.event = value;
        else if (field === 'data') ev.data += (ev.data ? '\n' : '') + value;
      }
      onEvent(ev);
    }
    buf = text + keep;
  };
}

export interface PushDeps {
  url: () => string;
  authed: (url: string, init?: RequestInit) => Promise<Response>;
  onChange: () => void;
  sleep?: (ms: number) => Promise<void>;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  random?: () => number;
}

const DEFAULT_PING_MS = 30_000;
const MAX_BACKOFF_MS = 30_000;

export function startPush(deps: PushDeps) {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const random = deps.random ?? Math.random;
  let stopped = false;
  let controller: AbortController | null = null;
  let watchdog: unknown = null;

  const arm = (ms: number) => {
    if (watchdog !== null) clearTimer(watchdog);
    watchdog = setTimer(() => controller?.abort(), ms);
  };

  async function run() {
    let failures = 0;
    let connectedBefore = false;
    while (!stopped) {
      controller = new AbortController();
      let window = 2 * DEFAULT_PING_MS;
      try {
        const url = deps.url().replace('{types}', 'Email,Mailbox').replace('{closeafter}', 'no').replace('{ping}', '30');
        const res = await deps.authed(url, { headers: { Accept: 'text/event-stream' }, signal: controller.signal });
        if (!res.ok || !res.body) throw new Error(`push HTTP ${res.status}`);
        arm(window);
        if (connectedBefore) deps.onChange(); // rattrapage des changements manqués pendant la coupure
        connectedBefore = true;
        failures = 0;
        const feed = createSseParser((e) => {
          if (e.event === 'ping') {
            const interval = Number(JSON.parse(e.data || '{}').interval) || DEFAULT_PING_MS;
            window = 2 * interval;
            arm(window);
          } else if (e.event === 'state') {
            arm(window);
            deps.onChange();
          }
        });
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          feed(value);
        }
      } catch {
        // coupure réseau, redémarrage du serveur, chien de garde ou arrêt : on reconnecte
      }
      if (watchdog !== null) clearTimer(watchdog);
      watchdog = null;
      if (stopped) break;
      const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** failures) * (0.5 + random() / 2);
      failures++;
      await sleep(delay);
    }
  }

  void run();
  return {
    stop() {
      stopped = true;
      controller?.abort();
    },
  };
}
```

- [ ] **Step 4: Lancer — succès attendu**

Run: `cd web && npx vitest run src/jmap && npm run typecheck`
Expected: 25 tests passent (18 + 7) ; typecheck sans erreur.

- [ ] **Step 5: Commit**

```bash
git add web/src/jmap/push.ts web/src/jmap/push.test.ts
git commit -m "feat(web): push JMAP par fetch + Bearer, parseur SSE et reconnexion"
```

---

### Task 8: `jmap/store.ts` — cache et synchronisation

**Files:**
- Create: `web/src/jmap/store.ts`
- Create: `web/src/jmap/store.test.ts`

**Interfaces:**
- Consumes : `Client.request`, `result`, `JmapError` (tâche 6).
- Produces :
  - `interface Mailbox { id; name; role: string | null; unreadEmails; totalEmails }`
  - `interface EmailSummary { id; threadId; subject; from: { name?: string; email: string }[] | null; receivedAt; preview; keywords: Record<string, boolean> }`
  - `interface StoreState { status: 'idle' | 'loading' | 'ready' | 'error'; mailboxes: Mailbox[]; inbox: EmailSummary[]; error?: string }`
  - `createStore(client: Pick<Client, 'request'>)` → `{ getState(): StoreState; subscribe(l): () => void; load(): Promise<void>; sync(): Promise<void> }`
  - `useStore(store): StoreState` (React, `useSyncExternalStore`)

- [ ] **Step 1: Écrire les tests (`web/src/jmap/store.test.ts`)**

```ts
import { describe, expect, it } from 'vitest';
import type { Invocation } from './client';
import { createStore } from './store';

// Faux serveur JMAP piloté par méthode : chaque test fournit les réponses.
function fakeClient(handlers: Record<string, (args: Record<string, unknown>) => Record<string, unknown> | ['error', Record<string, unknown>]>) {
  const log: string[] = [];
  return {
    log,
    request: async (calls: Invocation[]) =>
      calls.map(([m, args, id]): Invocation => {
        log.push(m);
        const r = handlers[m](args);
        return Array.isArray(r) ? [r[0], r[1], id] : [m, r, id];
      }),
  };
}
const MAILBOXES = [{ id: 'mb-in', name: 'Inbox', role: 'inbox', unreadEmails: 1, totalEmails: 1 }];
const email = (id: string) => ({ id, threadId: 't' + id, subject: 'S' + id, from: [{ email: 'b@x' }], receivedAt: '2026-10-01T00:00:00Z', preview: '', keywords: {} });

describe('store', () => {
  it('load : boîtes puis 50 derniers fils de la réception, états mémorisés', async () => {
    const c = fakeClient({
      'Mailbox/get': () => ({ list: MAILBOXES, state: 'M1' }),
      'Email/query': (a) => (expect(a).toMatchObject({ filter: { inMailbox: 'mb-in' }, collapseThreads: true, limit: 50 }), { ids: ['e1'] }),
      'Email/get': () => ({ list: [email('e1')], state: 'E1' }),
    });
    const s = createStore(c);
    await s.load();
    expect(s.getState()).toMatchObject({ status: 'ready', mailboxes: MAILBOXES, inbox: [email('e1')] });
  });

  it('sync sans changement : aucun rechargement', async () => {
    const c = fakeClient({
      'Mailbox/get': () => ({ list: MAILBOXES, state: 'M1' }),
      'Email/query': () => ({ ids: [] }),
      'Email/get': () => ({ list: [], state: 'E1' }),
      'Mailbox/changes': () => ({ newState: 'M1', created: [], updated: [], destroyed: [], hasMoreChanges: false }),
      'Email/changes': () => ({ newState: 'E1', created: [], updated: [], destroyed: [], hasMoreChanges: false }),
    });
    const s = createStore(c);
    await s.load();
    c.log.length = 0;
    await s.sync();
    expect(c.log).toEqual(['Mailbox/changes', 'Email/changes']);
  });

  it('sync avec nouveaux emails : la liste de réception est rechargée', async () => {
    let ids = ['e1'];
    const c = fakeClient({
      'Mailbox/get': () => ({ list: MAILBOXES, state: 'M1' }),
      'Email/query': () => ({ ids }),
      'Email/get': () => ({ list: ids.map(email), state: 'E2' }),
      'Mailbox/changes': () => ({ newState: 'M2', created: [], updated: ['mb-in'], destroyed: [], hasMoreChanges: false }),
      'Email/changes': () => ({ newState: 'E2', created: ['e2'], updated: [], destroyed: [], hasMoreChanges: false }),
    });
    const s = createStore(c);
    await s.load();
    ids = ['e2', 'e1'];
    await s.sync();
    expect(s.getState().inbox.map((e) => e.id)).toEqual(['e2', 'e1']);
  });

  it('cannotCalculateChanges : rechargement complet', async () => {
    const c = fakeClient({
      'Mailbox/get': () => ({ list: MAILBOXES, state: 'M1' }),
      'Email/query': () => ({ ids: [] }),
      'Email/get': () => ({ list: [], state: 'E1' }),
      'Mailbox/changes': () => ['error', { type: 'cannotCalculateChanges' }],
      'Email/changes': () => ({ newState: 'E1', created: [], updated: [], destroyed: [], hasMoreChanges: false }),
    });
    const s = createStore(c);
    await s.load();
    c.log.length = 0;
    await s.sync();
    expect(c.log).toContain('Mailbox/get');
    expect(c.log).toContain('Email/query');
  });

  it('des sync simultanées sont regroupées', async () => {
    const c = fakeClient({
      'Mailbox/get': () => ({ list: MAILBOXES, state: 'M1' }),
      'Email/query': () => ({ ids: [] }),
      'Email/get': () => ({ list: [], state: 'E1' }),
      'Mailbox/changes': () => ({ newState: 'M1', created: [], updated: [], destroyed: [], hasMoreChanges: false }),
      'Email/changes': () => ({ newState: 'E1', created: [], updated: [], destroyed: [], hasMoreChanges: false }),
    });
    const s = createStore(c);
    await s.load();
    c.log.length = 0;
    await Promise.all([s.sync(), s.sync(), s.sync()]);
    expect(c.log.filter((m) => m === 'Email/changes').length).toBeLessThanOrEqual(2);
  });

  it('erreur de chargement : statut error et message', async () => {
    const c = { request: async () => { throw new Error('boom'); } };
    const s = createStore(c);
    await s.load();
    expect(s.getState()).toMatchObject({ status: 'error', error: 'boom' });
  });
});
```

- [ ] **Step 2: Lancer — échec attendu**

Run: `cd web && npx vitest run src/jmap/store.test.ts`
Expected: FAIL — `Failed to resolve import "./store"`.

- [ ] **Step 3: Implémenter `web/src/jmap/store.ts`**

```ts
// Cache JMAP (spec §6) : boîtes + liste de la réception, synchronisés par /changes.
// ponytail: liste invalidée et rechargée en entier à chaque changement d'Email ; fusion fine au plan 4 si besoin.
import { useSyncExternalStore } from 'react';
import { JmapError, result, type Client } from './client';

export interface Mailbox { id: string; name: string; role: string | null; unreadEmails: number; totalEmails: number }
export interface EmailSummary {
  id: string;
  threadId: string;
  subject: string;
  from: { name?: string; email: string }[] | null;
  receivedAt: string;
  preview: string;
  keywords: Record<string, boolean>;
}
export interface StoreState { status: 'idle' | 'loading' | 'ready' | 'error'; mailboxes: Mailbox[]; inbox: EmailSummary[]; error?: string }

const MAILBOX_PROPS = ['id', 'name', 'role', 'unreadEmails', 'totalEmails'];
const EMAIL_PROPS = ['id', 'threadId', 'subject', 'from', 'receivedAt', 'preview', 'keywords'];
interface Changes { newState: string; created: string[]; updated: string[]; destroyed: string[]; hasMoreChanges: boolean }

export type Store = ReturnType<typeof createStore>;

export function createStore(client: Pick<Client, 'request'>) {
  let state: StoreState = { status: 'idle', mailboxes: [], inbox: [] };
  const states: { Mailbox?: string; Email?: string } = {};
  const listeners = new Set<() => void>();
  let syncing: Promise<void> | null = null;
  let again = false;
  const set = (patch: Partial<StoreState>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  };

  async function loadMailboxes() {
    const r = await client.request([['Mailbox/get', { ids: null, properties: MAILBOX_PROPS }, 'm']]);
    const { list, state: s } = result<{ list: Mailbox[]; state: string }>(r, 'm');
    states.Mailbox = s;
    return list;
  }

  async function loadInbox(mailboxes: Mailbox[]) {
    const inbox = mailboxes.find((m) => m.role === 'inbox');
    if (!inbox) return [];
    const r = await client.request([
      ['Email/query', { filter: { inMailbox: inbox.id }, sort: [{ property: 'receivedAt', isAscending: false }], collapseThreads: true, limit: 50 }, 'q'],
      ['Email/get', { '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: EMAIL_PROPS }, 'g'],
    ]);
    const { list, state: s } = result<{ list: EmailSummary[]; state: string }>(r, 'g');
    states.Email = s;
    return list;
  }

  async function load() {
    set({ status: 'loading', error: undefined });
    try {
      const mailboxes = await loadMailboxes();
      set({ status: 'ready', mailboxes, inbox: await loadInbox(mailboxes) });
    } catch (e) {
      set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
    }
  }

  async function syncOnce() {
    if (!states.Mailbox || !states.Email) return load();
    try {
      const r = await client.request([
        ['Mailbox/changes', { sinceState: states.Mailbox, maxChanges: 500 }, 'mc'],
        ['Email/changes', { sinceState: states.Email, maxChanges: 500 }, 'ec'],
      ]);
      const mc = result<Changes>(r, 'mc');
      const ec = result<Changes>(r, 'ec');
      const mailboxChanged = mc.created.length + mc.updated.length + mc.destroyed.length > 0;
      const emailChanged = ec.created.length + ec.updated.length + ec.destroyed.length > 0;
      states.Mailbox = mc.newState;
      states.Email = ec.newState;
      const mailboxes = mailboxChanged ? await loadMailboxes() : state.mailboxes;
      const inbox = emailChanged || mailboxChanged ? await loadInbox(mailboxes) : state.inbox;
      if (mailboxChanged || emailChanged) set({ mailboxes, inbox });
      if (mc.hasMoreChanges || ec.hasMoreChanges) again = true;
    } catch (e) {
      if (e instanceof JmapError && e.type === 'cannotCalculateChanges') return load();
      throw e;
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
    sync,
  };
}

export const useStore = (store: Store) => useSyncExternalStore(store.subscribe, store.getState);
```

- [ ] **Step 4: Lancer — succès attendu**

Run: `cd web && npm test && npm run typecheck`
Expected: 31 tests passent (25 + 6) ; typecheck sans erreur.

- [ ] **Step 5: Commit**

```bash
git add web/src/jmap/store.ts web/src/jmap/store.test.ts
git commit -m "feat(web): cache JMAP synchronisé par /changes"
```

---

### Task 9: Écran de connexion et vue provisoire

**Files:**
- Create: `web/src/ui/icons.tsx`, `web/src/ui/Login.tsx`, `web/src/ui/Inbox.tsx`, `web/src/app/App.tsx`
- Modify: `web/src/main.tsx`, `web/src/strings.ts`

**Interfaces:**
- Consumes : `createAuth`, `createClient`, `createStore`, `useStore`, `startPush`, `REFRESH_KEY` (tâches 5–8).
- Produces : `<Login auth />`, `<Inbox store client onLogout />`, `<App auth client store />` ; rôles et libellés utilisés par Playwright (tâche 10) : champ « Adresse e-mail », bouton « Suivant », champ « Mot de passe », bouton « Se connecter », champ « Code de vérification », bouton « Vérifier », alerte `role="alert"`, titre « Boîte de réception », liste `aria-label="Messages"`, bouton « Se déconnecter de cet appareil ».

- [ ] **Step 1: Chaînes**

Remplacer `web/src/strings.ts` par :

```ts
// Toutes les chaînes de l'interface (spec §7 : français seul en V1, centralisé).
export const t = {
  appName: 'stalmail',
  login: {
    title: 'Connexion',
    subtitle: 'Saisissez l’adresse e-mail de votre compte.',
    email: 'Adresse e-mail',
    password: 'Mot de passe',
    passwordTitle: 'Entrez le mot de passe',
    totpTitle: 'Vérification en deux étapes',
    totpHelp: 'Saisissez le code à 6 chiffres affiché par votre application d’authentification.',
    totp: 'Code de vérification',
    next: 'Suivant',
    back: 'Retour',
    signIn: 'Se connecter',
    verify: 'Vérifier',
    signingIn: 'Connexion…',
    show: 'Afficher',
    hide: 'Masquer',
    errEmailEmpty: 'Saisissez une adresse e-mail',
    errEmailInvalid: 'Cette adresse n’est pas valide',
    errPasswordEmpty: 'Saisissez votre mot de passe',
    errTotpFormat: 'Le code comporte 6 chiffres',
    errInvalid: 'Adresse ou mot de passe incorrect.',
    errTotp: 'Code de vérification incorrect.',
    errRateLimited: 'Trop de tentatives. Patientez quelques minutes avant de réessayer.',
    errNetwork: 'Connexion au serveur impossible. Vérifiez votre réseau et réessayez.',
  },
  inbox: {
    title: 'Boîte de réception',
    unread: (n: number) => (n === 0 ? 'Aucun message non lu' : n === 1 ? '1 message non lu' : `${n} messages non lus`),
    empty: 'Aucun message.',
    loading: 'Chargement…',
    error: 'Impossible de charger les messages.',
    retry: 'Réessayer',
    list: 'Messages',
    logout: 'Se déconnecter de cet appareil',
    noSubject: '(sans objet)',
  },
} as const;
```

- [ ] **Step 2: Icônes**

`web/src/ui/icons.tsx` : reprendre l'objet `ICON_PATHS` de `design/mail-icons.jsx` **à l'identique** (copie de l'objet littéral) et exposer le composant :

```tsx
// Icônes du design (trait 1,7) — chemins repris de design/mail-icons.jsx.
const ICON_PATHS: Record<string, string> = {
  /* … copie conforme de l'objet ICON_PATHS de design/mail-icons.jsx … */
};

export function Icon({ name, size = 18, className = '' }: { name: string; size?: number; className?: string }) {
  return (
    <svg
      className={'ico ' + className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: ICON_PATHS[name] ?? '' }}
    />
  );
}
```

(Le commentaire `/* … copie conforme … */` désigne une copie mécanique d'un fichier du dépôt, pas un contenu à inventer : coller les ~80 entrées de `design/mail-icons.jsx` lignes `const ICON_PATHS = {` à `};`.)

- [ ] **Step 3: Écran de connexion (`web/src/ui/Login.tsx`)**

Reprend la structure et les classes de `design/mail-addaccount.jsx` (`aa`, `aa-card`, `aa-steps`, `aa-pane`, `aa-line`, `aa-alert`, `aa-chip`, `aa-pwd`, `aa-eye`, `btn-primary aa-submit`, `aa-spin`) sans les éléments retirés par la spec §2 (méthodes alternatives, comptes trouvés, bouton Fermer).

```tsx
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Auth, LoginResult } from '../jmap/auth';
import { t } from '../strings';
import { Icon } from './icons';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
type Step = 'email' | 'password' | 'totp';

export function Login({ auth }: { auth: Pick<Auth, 'login'> }) {
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [show, setShow] = useState(false);
  const [fieldErr, setFieldErr] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mfa = useRef<((code: string) => Promise<LoginResult>) | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), [step]);

  function handle(r: LoginResult, wrongMessage: string) {
    switch (r.kind) {
      case 'ok':
        setPassword('');
        return;
      case 'mfa':
        mfa.current = r.submit;
        setPassword(''); // le mot de passe ne vit plus que dans la fermeture du second essai
        setStep('totp');
        return;
      case 'invalid':
        setError(wrongMessage);
        if (step === 'totp') setCode('');
        else setPassword('');
        return;
      case 'rate-limited':
        setError(t.login.errRateLimited);
        return;
      default:
        setError(t.login.errNetwork);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErr(null);
    const em = email.trim().toLowerCase();
    if (step === 'email') {
      if (!em) return setFieldErr(t.login.errEmailEmpty);
      if (!EMAIL_RE.test(em)) return setFieldErr(t.login.errEmailInvalid);
      setEmail(em);
      return setStep('password');
    }
    if (step === 'password' && !password) return setFieldErr(t.login.errPasswordEmpty);
    if (step === 'totp' && !/^\d{6}$/.test(code)) return setFieldErr(t.login.errTotpFormat);
    setBusy(true);
    try {
      if (step === 'password') handle(await auth.login(em, password), t.login.errInvalid);
      else handle(await mfa.current!(code), t.login.errTotp);
    } finally {
      setBusy(false);
    }
  }

  const back = () => {
    if (busy) return;
    setStep('email');
    setPassword('');
    setCode('');
    setError(null);
    setFieldErr(null);
    mfa.current = null;
  };

  const alert = error && (
    <div className="aa-alert auth" role="alert">
      <Icon name="alert" size={17} />
      <div className="aa-alert-tx"><span>{error}</span></div>
    </div>
  );
  const fieldError = fieldErr && <span className="aa-err" id="aa-ferr">{fieldErr}</span>;

  return (
    <section className="aa" aria-labelledby="aa-t">
      <div className="aa-body scroll">
        <div className="aa-stack">
          <form className={'aa-card' + (busy ? ' busy' : '')} onSubmit={submit} noValidate>
            <div className="aa-bar" aria-hidden="true" />
            <div className="aa-steps" aria-hidden="true">
              <span className="on" />
              <span className={step !== 'email' ? 'on' : ''} />
            </div>
            {step === 'email' && (
              <div className="aa-pane" key="email">
                <h1 className="aa-t" id="aa-t">{t.login.title}</h1>
                <p className="aa-d">{t.login.subtitle}</p>
                {alert}
                <div className="aa-field">
                  <input ref={input} className={'aa-line' + (fieldErr ? ' err' : '')} type="email" autoComplete="username"
                    inputMode="email" aria-label={t.login.email} placeholder={t.login.email} value={email}
                    aria-invalid={!!fieldErr} aria-describedby="aa-ferr" onChange={(e) => setEmail(e.target.value)} />
                  {fieldError}
                </div>
                <div className="aa-actions">
                  <button type="submit" className="btn-primary aa-submit">{t.login.next}</button>
                </div>
              </div>
            )}
            {step !== 'email' && (
              <div className="aa-pane" key={step}>
                <button type="button" className="aa-chip" onClick={back} disabled={busy} aria-label={t.login.back}>
                  <Icon name="chevLeft" size={15} />
                  <span>{email}</span>
                </button>
                <h1 className="aa-t" id="aa-t">{step === 'password' ? t.login.passwordTitle : t.login.totpTitle}</h1>
                {step === 'totp' && <p className="aa-d">{t.login.totpHelp}</p>}
                {alert}
                <div className="aa-field">
                  {step === 'password' ? (
                    <span className="aa-pwd">
                      <input ref={input} className={'aa-line' + (fieldErr || error ? ' err' : '')} type={show ? 'text' : 'password'}
                        autoComplete="current-password" aria-label={t.login.password} placeholder={t.login.password}
                        value={password} disabled={busy} aria-invalid={!!fieldErr} aria-describedby="aa-ferr"
                        onChange={(e) => setPassword(e.target.value)} />
                      <button type="button" className="aa-eye" onClick={() => setShow((s) => !s)} disabled={busy}
                        aria-label={show ? t.login.hide : t.login.show}>
                        <Icon name={show ? 'eyeOff' : 'eye'} size={16} />
                      </button>
                    </span>
                  ) : (
                    <input ref={input} className={'aa-line' + (fieldErr || error ? ' err' : '')} inputMode="numeric"
                      autoComplete="one-time-code" maxLength={6} aria-label={t.login.totp} placeholder="123456" value={code}
                      disabled={busy} aria-invalid={!!fieldErr} aria-describedby="aa-ferr"
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
                  )}
                  {fieldError}
                </div>
                <div className="aa-actions">
                  <button type="button" className="aa-cancel" onClick={back} disabled={busy}>{t.login.back}</button>
                  <button type="submit" className="btn-primary aa-submit" disabled={busy}>
                    {busy ? <><span className="aa-spin" /> {t.login.signingIn}</> : step === 'password' ? t.login.signIn : t.login.verify}
                  </button>
                </div>
              </div>
            )}
          </form>
        </div>
      </div>
    </section>
  );
}
```

- [ ] **Step 4: Vue provisoire et assemblage**

`web/src/ui/Inbox.tsx` :

```tsx
// Vue provisoire (écart validé n° 5) : remplacée au plan 4 par le portage du design.
import { useEffect } from 'react';
import type { Client } from '../jmap/client';
import { startPush } from '../jmap/push';
import { useStore, type Store } from '../jmap/store';
import { t } from '../strings';

export function Inbox({ store, client, onLogout }: { store: Store; client: Client; onLogout: () => void }) {
  const s = useStore(store);
  useEffect(() => {
    void store.load();
    const push = startPush({ url: () => client.session()?.eventSourceUrl ?? '', authed: client.authed, onChange: () => void store.sync() });
    return () => push.stop();
  }, [store, client]);
  const unread = s.mailboxes.find((m) => m.role === 'inbox')?.unreadEmails ?? 0;
  return (
    <main style={{ padding: 24, maxWidth: 760, margin: '0 auto' }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <h1 style={{ flex: 1 }}>{t.inbox.title}</h1>
        <button type="button" className="btn-soft" onClick={onLogout}>{t.inbox.logout}</button>
      </header>
      <p aria-live="polite">{s.status === 'ready' ? t.inbox.unread(unread) : s.status === 'error' ? t.inbox.error : t.inbox.loading}</p>
      {s.status === 'error' && <button type="button" className="btn-soft" onClick={() => void store.load()}>{t.inbox.retry}</button>}
      {s.status === 'ready' && s.inbox.length === 0 && <p>{t.inbox.empty}</p>}
      <ul aria-label={t.inbox.list}>
        {s.inbox.map((e) => (
          <li key={e.id} style={{ fontWeight: e.keywords.$seen ? 400 : 600 }}>
            {e.subject || t.inbox.noSubject} — {e.from?.[0]?.name ?? e.from?.[0]?.email ?? ''}
          </li>
        ))}
      </ul>
    </main>
  );
}
```

`web/src/app/App.tsx` :

```tsx
import { useSyncExternalStore } from 'react';
import type { Auth } from '../jmap/auth';
import type { Client } from '../jmap/client';
import type { Store } from '../jmap/store';
import { Inbox } from '../ui/Inbox';
import { Login } from '../ui/Login';

export function App({ auth, client, store }: { auth: Auth; client: Client; store: Store }) {
  const authenticated = useSyncExternalStore(auth.subscribe, auth.isAuthenticated);
  return authenticated ? <Inbox store={store} client={client} onLogout={auth.logout} /> : <Login auth={auth} />;
}
```

`web/src/main.tsx` :

```tsx
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { createAuth } from './jmap/auth';
import { createClient } from './jmap/client';
import { createStore } from './jmap/store';
import './mail.css';

const origin = window.location.origin;
const auth = createAuth({ origin });
const client = createClient({ origin, auth });
const store = createStore(client);
window.addEventListener('storage', (e) => auth.onStorage(e.key, e.newValue));

// Session existante : on renouvelle avant le premier rendu (pas d'écran de connexion fugace).
if (auth.hasStoredSession()) await auth.getAccessToken();
createRoot(document.getElementById('root')!).render(<App auth={auth} client={client} store={store} />);
```

- [ ] **Step 5: Vérifier**

Run: `cd web && npm run typecheck && npm test && npm run build`
Expected: typecheck sans erreur ; 31 tests ; build OK.

Vérification manuelle contre le Stalwart de dev : `./scripts/dev-stalwart.sh && (cd web && npm run dev)` puis, dans un navigateur sur `http://localhost:5173` : connexion `alice@example.test` / `alice-dev-password` → « Boîte de réception » ; `python3 spikes/send-mail.py alice@example.test "test push"` → le sujet apparaît sans recharger ; rechargement → toujours connecté ; « Se déconnecter de cet appareil » → écran de connexion. Noter le résultat dans le rapport.

- [ ] **Step 6: Commit**

```bash
git add web/src
git commit -m "feat(web): écran de connexion (email, mot de passe, TOTP) et boîte de réception provisoire temps réel"
```

---

### Task 10: Tests Playwright contre une vraie installation

**Files:**
- Create: `web/playwright.config.ts`, `web/e2e/helpers.ts`, `web/e2e/login.spec.ts`, `web/e2e/push.spec.ts`
- Create: `tests/e2e-web.sh`
- Create: `.github/workflows/web.yml`

**Interfaces:**
- Consumes : `install.sh` (mode localhost), libellés de la tâche 9.
- Produces : `bash tests/e2e-web.sh` ; variables passées à Playwright : `E2E_BASE_URL`, `E2E_ALICE_EMAIL`, `E2E_ALICE_PASSWORD`, `E2E_TOTP_EMAIL`, `E2E_TOTP_PASSWORD`, `E2E_TOTP_SECRET`.

- [ ] **Step 1: Dépendances navigateur**

Demander à l'utilisateur, si Chromium n'est pas encore installé : `cd web && npx playwright install chromium` puis `sudo npx playwright install-deps chromium` (ne pas contourner sudo).

- [ ] **Step 2: Écrire les tests**

`web/playwright.config.ts` :

```ts
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  retries: 0,
  use: { baseURL: process.env.E2E_BASE_URL ?? 'https://localhost', ignoreHTTPSErrors: true, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
```

`web/e2e/helpers.ts` :

```ts
import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { expect, type Page } from '@playwright/test';

export const env = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`variable ${name} manquante (lancer via tests/e2e-web.sh)`);
  return v;
};

// TOTP RFC 6238 (SHA-1, 6 chiffres, 30 s) pour le compte de test.
export function totp(secretBase32: string, t = Date.now()) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...secretBase32].map((c) => alphabet.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(t / 30_000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

export async function signIn(page: Page, email: string, password: string) {
  await page.goto('/');
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByRole('button', { name: 'Suivant' }).click();
  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
}

export async function expectInbox(page: Page) {
  await expect(page.getByRole('heading', { name: 'Boîte de réception' })).toBeVisible();
}

export function sendMail(to: string, subject: string) {
  execFileSync('python3', ['-c', [
    'import smtplib, sys',
    'from email.message import EmailMessage',
    'm = EmailMessage(); m["From"] = "bob@remote.test"; m["To"] = sys.argv[1]; m["Subject"] = sys.argv[2]; m.set_content("e2e")',
    's = smtplib.SMTP("127.0.0.1", 25, timeout=10); s.send_message(m); s.quit()',
  ].join('\n'), to, subject]);
}
```

`web/e2e/login.spec.ts` :

```ts
import { expect, test } from '@playwright/test';
import { env, expectInbox, signIn, totp } from './helpers';

test('connexion par mot de passe puis déconnexion', async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await page.getByRole('button', { name: 'Se déconnecter de cet appareil' }).click();
  await expect(page.getByLabel('Adresse e-mail')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('stalmail.refresh'))).toBeNull();
});

test('mot de passe incorrect : message, sans connexion', async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), 'mauvais-mot-de-passe');
  await expect(page.getByRole('alert')).toContainText('Adresse ou mot de passe incorrect.');
});

test('compte avec 2FA : code faux refusé, code TOTP accepté', async ({ page }) => {
  await signIn(page, env('E2E_TOTP_EMAIL'), env('E2E_TOTP_PASSWORD'));
  await page.getByLabel('Code de vérification').fill('000000');
  await page.getByRole('button', { name: 'Vérifier' }).click();
  await expect(page.getByRole('alert')).toContainText('Code de vérification incorrect.');
  await page.getByLabel('Code de vérification').fill(totp(env('E2E_TOTP_SECRET')));
  await page.getByRole('button', { name: 'Vérifier' }).click();
  await expectInbox(page);
});

test('rechargement : la session est conservée sans repasser par la connexion', async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await page.reload();
  await expectInbox(page);
  await expect(page.getByLabel('Adresse e-mail')).toHaveCount(0);
});

test('deux onglets : une déconnexion dans l’un déconnecte l’autre', async ({ context }) => {
  const a = await context.newPage();
  await signIn(a, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(a);
  const b = await context.newPage();
  await b.goto('/');
  await expectInbox(b);
  await a.getByRole('button', { name: 'Se déconnecter de cet appareil' }).click();
  await expect(b.getByLabel('Adresse e-mail')).toBeVisible();
});
```

`web/e2e/push.spec.ts` :

```ts
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { env, expectInbox, sendMail, signIn } from './helpers';

test('un mail reçu apparaît sans rechargement', async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  const subject = `push ${Date.now()}`;
  sendMail(env('E2E_ALICE_EMAIL'), subject);
  await expect(page.getByRole('list', { name: 'Messages' }).getByText(subject)).toBeVisible({ timeout: 15_000 });
});

test('après un redémarrage de Stalwart, le push reprend et rattrape', async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  execFileSync('docker', ['compose', '-p', env('COMPOSE_PROJECT_NAME'), 'restart', 'stalwart'], { cwd: env('E2E_INSTALL_DIR') });
  const subject = `après redémarrage ${Date.now()}`;
  await expect.poll(() => { try { sendMail(env('E2E_ALICE_EMAIL'), subject); return true; } catch { return false; } }, { timeout: 60_000 }).toBe(true);
  await expect(page.getByRole('list', { name: 'Messages' }).getByText(subject)).toBeVisible({ timeout: 60_000 });
});
```

(Le `restart` est volontaire ici : il simule une coupure du flux, l'environnement du conteneur ne change pas.)

`tests/e2e-web.sh` :

```bash
#!/usr/bin/env bash
# Tests navigateur (Playwright) contre une vraie installation en mode localhost, dans une copie du dépôt.
# Détruit le projet compose « stalmail-webe2e ». Ports utilisés : 25, 80, 443, 465, 993, 4190, 8443, 18080.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
W=$(mktemp -d)
export COMPOSE_PROJECT_NAME=stalmail-webe2e
export MAIL_HOSTNAME=localhost MAIL_DOMAIN=example.test ADMIN_EMAIL=alice@example.test STALMAIL_ASSUME_YES=1
TOTP_SECRET=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ # 160 bits : Stalwart refuse les secrets < 128 bits
cleanup() { (cd "$W" && docker compose -p "$COMPOSE_PROJECT_NAME" down -v --remove-orphans >/dev/null 2>&1) || true; rm -rf "$W"; }
trap cleanup EXIT

cp -a "$ROOT/." "$W/"
cd "$W"
rm -rf .env .bootstrap-response.json backups
docker compose -p "$COMPOSE_PROJECT_NAME" down -v >/dev/null 2>&1 || true
./install.sh >"$W/install.log" 2>&1 || { cat "$W/install.log"; exit 1; }

# Compte « totp » avec 2FA, créé par l'API d'administration (secrets via l'environnement de jq).
bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; API_AUTH=$STALWART_ADMIN
  did=$(jq -cn --arg n "$MAIL_DOMAIN" "[[\"x:Domain/query\",{filter:{name:\$n}},\"q\"]]" | stalwart_api | jq -r ".methodResponses[0][1].ids[0]")
  D=$did O="otpauth://totp/stalmail:totp@example.test?secret='"$TOTP_SECRET"'&issuer=stalmail&algorithm=SHA1&digits=6&period=30" \
    jq -cn "[[\"x:Account/set\",{create:{t:{\"@type\":\"User\",name:\"totp\",domainId:env.D,
      credentials:{\"0\":{\"@type\":\"Password\",secret:\"totp-e2e-password\",otpAuth:env.O}}}}},\"c\"]]" | stalwart_api >/dev/null'

E2E_ALICE_PASSWORD=$(bash -c 'source ./install.sh; env_get ADMIN_EMAIL_PASSWORD')
export E2E_BASE_URL=https://localhost E2E_INSTALL_DIR=$W E2E_ALICE_EMAIL=alice@example.test E2E_ALICE_PASSWORD
export E2E_TOTP_EMAIL=totp@example.test E2E_TOTP_PASSWORD=totp-e2e-password E2E_TOTP_SECRET=$TOTP_SECRET
cd "$ROOT/web"
npx playwright test
```

`chmod +x tests/e2e-web.sh`.

- [ ] **Step 3: Lancer — succès attendu**

Run: `shellcheck tests/e2e-web.sh && bash tests/e2e-web.sh`
Expected: ShellCheck muet ; Playwright `7 passed`. Si un test échoue, le corriger côté code (pas d'assertion affaiblie) ; un test qui passe dès la première exécution doit être confronté à une mutation (par exemple désactiver `auth.onStorage` dans `main.tsx` doit faire échouer « deux onglets ») — consigner la mutation et son résultat dans le rapport.

- [ ] **Step 4: CI**

`.github/workflows/web.yml` :

```yaml
name: web

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read

concurrency:
  group: web-${{ github.ref }}
  cancel-in-progress: true

jobs:
  unit:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    defaults:
      run:
        working-directory: web
    steps:
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: npm
          cache-dependency-path: web/package-lock.json
      - run: npm ci
      - run: npm run typecheck
      - run: npm test

  e2e:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: npm
          cache-dependency-path: web/package-lock.json
      - run: sudo apt-get update -q && sudo apt-get install -yq jq
      - run: npm ci && npx playwright install --with-deps chromium
        working-directory: web
      - run: bash tests/e2e-web.sh
```

Note : épingler `actions/setup-node` par SHA comme `checkout` (`gh api repos/actions/setup-node/git/ref/tags/v4 --jq .object.sha`) avant de committer.

- [ ] **Step 5: Commit**

```bash
git add web/playwright.config.ts web/e2e tests/e2e-web.sh .github/workflows/web.yml
git commit -m "test(web): Playwright contre une vraie installation (connexion, 2FA, session, onglets, push) ; CI web"
```

---

### Task 11: Spec, README, CHANGELOG

**Files:**
- Modify: `docs/superpowers/specs/2026-09-30-stalmail-design.md`
- Modify: `README.md`, `CHANGELOG.md`

- [ ] **Step 1: Spec (rév. 5)**

- §5.7 : compléter avec le comportement documenté du renouvellement (nouvel access token à chaque fois ; nouveau refresh token seulement sous `refreshTokenRenewal`, 4 j par défaut ; l'ancien reste valide ; on ne remplace le stocké que si la réponse en fournit un ; `invalid_grant` → session effacée ; erreur réseau → nouvel essai à 30 s). Citer stalw.art *OAuth › Tokens* et `OidcProvider`.
- §5 : TOTP = `otpAuth` (URL `otpauth://`) sur la credential `Password`, secret ≥ 128 bits.
- §6 `client.ts` : URLs de session **toujours** réécrites vers l'origine courante (écart 1).
- §6 `store.ts` : périmètre du plan 3 (cache + invalidation) ; optimiste et « Annuler » au plan 4 (écart 3).
- §7 : vue provisoire (écart 5) ; polices au plan 4 (écart 4).
- §8.2 : Playwright contre `install.sh` en localhost (écart 6) ; scénarios 1–2 livrés.
- §9 : job `web` (types, Vitest, Playwright) ; « lint » = `tsc --noEmit` (écart 2).
- §3 : `scripts/dev-stalwart.sh`, `web/`, plus de `site/`.
- En-tête : rév. 5.

- [ ] **Step 2: README et CHANGELOG**

README, nouvelle section « Développement » : `./scripts/dev-stalwart.sh`, puis `cd web && npm install && npm run dev` ; comptes de dev ; tests (`npm test`, `bash tests/e2e-web.sh`) ; dépendances Chromium (`sudo npx playwright install-deps chromium`).

CHANGELOG, section `[Unreleased]` : « Ajouté » (webmail : connexion avec 2FA, session conservée, boîte de réception en temps réel ; environnement de dev) ; « Corrigé » (les points de la partie A) ; « Migration » : aucune (`./install.sh upgrade` reconstruit l'image du webmail).

- [ ] **Step 3: Suite complète**

Run:
```bash
shellcheck install.sh tests/*.sh scripts/*.sh && bash tests/unit.sh && bash tests/stack.sh && bash tests/e2e-install.sh
(cd web && npm run typecheck && npm test) && bash tests/e2e-web.sh
```
Expected: ShellCheck muet ; `# 55 ok`, `# 17 ok`, `# 80 ok` ; typecheck OK, 31 tests Vitest ; Playwright `7 passed`.

- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/specs/2026-09-30-stalmail-design.md README.md CHANGELOG.md
git commit -m "docs: spec rév. 5 (renouvellement OAuth documenté, socle web) ; README développement ; CHANGELOG"
```
