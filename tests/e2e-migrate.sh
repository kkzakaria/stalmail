#!/usr/bin/env bash
# Test de bout en bout de la migration vers Stalwart 1.0 puis 1.2 : départ de la vraie stalmail 0.4.2 (Stalwart 0.16.27),
# mise à jour lancée par l'orchestrateur de la 0.4.2 vers des étiquettes du contenu de la vraie v1.1.2 (Stalwart 1.0.3),
# puis montée de la 1.1.2 vers des étiquettes du contenu de HEAD (Stalwart 1.2.4), retour arrière compris ; dans une copie du dépôt.
# shellcheck disable=SC2016  # les bash -c de t() sont volontairement en apostrophes
# Détruit le projet compose « stalmail-mig » ; construit puis supprime les images stalmail-web:0.4.2 et 95.0.0 à 98.0.1.
# Ports utilisés : 25, 80, 443, 465, 993, 4190, 8443, 18080 (ceux de tests/e2e-install.sh : ne jamais lancer les deux à la fois).
# Ne pas lancer depuis un worktree git : `cp -a` copie le fichier .git, les tags/branches créés ici atterriraient dans le dépôt partagé.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
TMPDIR=$(mktemp -d); export TMPDIR
W=$(mktemp -d)
export COMPOSE_PROJECT_NAME=stalmail-mig
P=$COMPOSE_PROJECT_NAME
export MAIL_HOSTNAME=localhost MAIL_DOMAIN=example.test ADMIN_EMAIL=alice@example.test ADMIN_NAME="Alice Martin" STALMAIL_ASSUME_YES=1
# Fausse commande crontab : les tests ne doivent jamais toucher la crontab réelle de l'utilisateur.
CRON_DIR=$(mktemp -d)
printf '#!/usr/bin/env bash\nf=%s/crontab.txt\nif [[ ${1:-} == -l ]]; then cat "$f" 2>/dev/null || { echo "no crontab for test" >&2; exit 1; }; else cat >"$f"; fi\n' "$CRON_DIR" >"$CRON_DIR/crontab"
chmod +x "$CRON_DIR/crontab"
export STALMAIL_CRONTAB=$CRON_DIR/crontab
# Tout ce que le projet a créé : conteneurs (compose run de l'outil compris), volumes (même hors compose), réseau.
wipe() {
  docker ps -aq --filter "label=com.docker.compose.project=$P" | xargs -r docker rm -f >/dev/null 2>&1 || true
  docker ps -aq --filter "name=^$P-" | xargs -r docker rm -f >/dev/null 2>&1 || true
  docker volume ls -q | grep "^${P}_" | xargs -r docker volume rm >/dev/null 2>&1 || true
  docker network rm "${P}_default" >/dev/null 2>&1 || true
}
cleanup() {
  wipe
  docker rmi stalmail-web:0.4.2 stalmail-web:95.0.0 stalmail-web:95.0.1 stalmail-web:96.0.0 stalmail-web:96.0.1 \
    stalmail-web:96.0.2 stalmail-web:96.0.3 stalmail-web:97.0.0 stalmail-web:98.0.0 stalmail-web:98.0.1 >/dev/null 2>&1 || true
  rm -rf "$W" "$TMPDIR" "$CRON_DIR"
}
trap cleanup EXIT

cp -a "$ROOT/." "$W/"
cd "$W"
git remote | xargs -r -n 1 git remote remove # pas de git fetch vers le vrai dépôt : seules les étiquettes de test existent
# Versions de test signées par une clé jetable, seule clé de confiance de la base et de l'instantané.
ssh-keygen -q -t ed25519 -N "" -f "$TMPDIR/e2e-signing-key" -C e2e
signer="e2e@example.test $(cut -d' ' -f1,2 "$TMPDIR/e2e-signing-key.pub")"
# Instantané du contenu de HEAD (arbre de travail compris), sans arrêt obligatoire : source des étiquettes de test.
echo "$signer" >release-signers
: >upgrade-stops
git add -A
git -c user.name=e2e -c user.email=e2e@example.test commit -qm "e2e : instantané" --allow-empty
SNAP=$(git rev-parse HEAD)
# Instantané de la vraie v1.1.2 (dernière en Stalwart 1.0.3), même traitement : source des étiquettes 95.x à 97.x.
git checkout -q -f --detach v1.1.2
echo "$signer" >release-signers
: >upgrade-stops
git add -A
git -c user.name=e2e -c user.email=e2e@example.test commit -qm "e2e : instantané v1.1.2" --allow-empty
SNAP_V1=$(git rev-parse HEAD)
# Base : la vraie 0.4.2, avec la clé jetable.
git checkout -q -f -B e2e-main v0.4.2
echo "$signer" >release-signers
git -c user.name=e2e -c user.email=e2e@example.test commit -qam "e2e : base 0.4.2"
BASE=$(git rev-parse HEAD)
git tag -l | xargs -r git tag -d >/dev/null
MIGRATE_IMG=$(git show "$SNAP_V1:docker-compose.yml" | grep -oE 'stalwartlabs/stalwart-migrate:[^[:space:]"]+' | head -n 1)
wipe

PASS=0 FAIL=0
t() { local name=$1; shift; if "$@"; then echo "ok - $name"; PASS=$((PASS + 1)); else echo "not ok - $name"; FAIL=$((FAIL + 1)); fi; }
run() { local log=$1; shift; if ! "$@" >"$log" 2>&1; then echo "--- $log"; cat "$log"; return 1; fi; }
# run_rc LOG CMD… : code de sortie dans $rc, sortie dans LOG
run_rc() { local log=$1; shift; if "$@" >"$log" 2>&1; then rc=0; else rc=$?; fi; }
api() { bash -c 'source ./install.sh; load_env; API_AUTH=$STALWART_ADMIN stalwart_api'; }
listeners() { echo '[["x:NetworkListener/get",{"ids":null,"properties":["name"]},"g"]]' | api | jq '.methodResponses[0][1].list | length'; }
relay_auth() { echo '[["x:MtaRoute/get",{"ids":null,"properties":["name","auth"]},"g"]]' | api | jq -c '[.methodResponses[0][1].list[] | select(.name == "relay")][0].auth | {t: .["@type"], u: .username}'; }
envv() { bash -c 'source ./install.sh; env_get "$1"' _ "$1"; }
healthy() { bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; health_check'; }
cid() { docker compose -p "$P" ps -q "$1"; }
stalwart_image() { docker inspect -f '{{.Config.Image}}' "$(cid stalwart)"; }
tool_containers() { docker ps -aq --filter "name=^$P-stalwart-migrate"; }
v1_containers() { docker ps -a --filter "label=com.docker.compose.project=$P" --format '{{.Image}}' | grep -c 'stalwart:v1\.' || true; }
vol() { docker volume inspect "${P}_$1" >/dev/null 2>&1; }
ports_public() { # $1 service, $2 port du conteneur : publié sur 0.0.0.0 seulement
  [[ $(docker port "$(cid "$1")" "$2/tcp" | grep -v '^\[') == 0.0.0.0:* ]]
}

# JMAP du compte d'alice, en Basic (0.16 comme 1.0).
alice() { printf 'alice@example.test:%s' "$(envv ADMIN_EMAIL_PASSWORD)"; }
jm() {
  jq -c '{using: ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail", "urn:ietf:params:jmap:contacts"], methodCalls: .}' \
    | curl -sS -u "$(alice)" -H 'Content-Type: application/json' --data @- http://127.0.0.1:18080/jmap/
}
acct() { curl -sS -u "$(alice)" http://127.0.0.1:18080/jmap/session | jq -r '.primaryAccounts["urn:ietf:params:jmap:mail"]'; }
# Un message dans la boîte de réception et un contact dans le carnet par défaut.
seed() {
  local a inbox book
  a=$(acct)
  inbox=$(A=$a jq -n '[["Mailbox/query",{accountId:env.A,filter:{role:"inbox"}},"q"]]' | jm | jq -r '.methodResponses[0][1].ids[0]')
  book=$(A=$a jq -n '[["AddressBook/get",{accountId:env.A},"b"]]' | jm | jq -r '.methodResponses[0][1].list[] | select(.isDefault) | .id')
  A=$a I=$inbox B=$book jq -n '[["Email/set",{accountId:env.A,create:{m:{mailboxIds:{(env.I):true},keywords:{"$seen":true},
      subject:"Avant la migration",from:[{email:"bob@example.org"}],to:[{email:"alice@example.test"}],
      bodyValues:{b:{value:"Bonjour Alice"}},textBody:[{partId:"b",type:"text/plain"}]}}},"e"],
    ["ContactCard/set",{accountId:env.A,create:{k:{"@type":"Card",version:"1.0",addressBookIds:{(env.B):true},
      name:{full:"Bob Exemple"},emails:{e:{address:"bob@example.org"}}}}},"c"]]' \
    | jm | jq -e '(.methodResponses[0][1].created.m.id != null) and (.methodResponses[1][1].created.k.id != null)' >/dev/null
}
# Décomptes de référence : courriels (sujets) et contacts (noms) d'alice.
counts() {
  A=$(acct) jq -n '[["Email/query",{accountId:env.A},"eq"],
    ["Email/get",{accountId:env.A,"#ids":{resultOf:"eq",name:"Email/query",path:"/ids"},properties:["subject"]},"eg"],
    ["ContactCard/query",{accountId:env.A},"cq"],
    ["ContactCard/get",{accountId:env.A,"#ids":{resultOf:"cq",name:"ContactCard/query",path:"/ids"},properties:["name"]},"cg"]]' \
    | jm | jq -r '"courriels \(.methodResponses[1][1].list | map(.subject) | sort) ; contacts \(.methodResponses[3][1].list | map(.name.full) | sort)"'
}

# make_tag VERSION : commit + tag v<VERSION> du contenu d'un instantané (TAG_SRC, par défaut celui de la v1.1.2) au-dessus
# de HEAD, puis retour à HEAD. TAG_SRC=$SNAP : contenu de HEAD du dépôt.
# TAG_INSTALL_SED : expression sed sur install.sh (doit modifier le fichier).
make_tag() {
  local v=$1 head
  head=$(git symbolic-ref -q --short HEAD || git rev-parse HEAD)
  git checkout -q --detach
  git read-tree -u --reset "${TAG_SRC:-$SNAP_V1}"
  echo "$v" >VERSION
  sed -i "s/## \[Unreleased\]/## [Unreleased]\n\n## [$v] - 2026-11-03\n### Migration\n- Test e2e./" CHANGELOG.md
  if [[ -n ${TAG_INSTALL_SED:-} ]]; then
    sed -i -E "$TAG_INSTALL_SED" install.sh
    ! git diff --quiet -- install.sh || { echo "make_tag $v : TAG_INSTALL_SED sans effet" >&2; exit 1; }
  fi
  git -c user.name=e2e -c user.email=e2e@example.test commit -qam "e2e : $v"
  git -c user.name=e2e -c user.email=e2e@example.test -c gpg.format=ssh -c user.signingkey="$TMPDIR/e2e-signing-key" tag -s -m "v$v" "v$v"
  git checkout -q "$head"
}

# Base 0.4.2 neuve : installation, un courriel et un contact chez alice, décomptes de référence dans REF.
fresh_base() {
  wipe
  git checkout -q -f -B e2e-main "$BASE"
  rm -rf .env .bootstrap-response.json backups "$CRON_DIR/crontab.txt"
  run "out-install-$1.txt" ./install.sh
  seed
  REF=$(counts)
}

# Après une annulation : retour complet et sain sur la 0.4.2.
check_aborted() { # $1 préfixe, $2 log, $3 étape annoncée
  t "$1 : échec signalé" test "$rc" != 0
  t "$1 : migration annulée à l'étape $3" grep -q "migration annulée à l'étape $3 : version 0.4.2 restaurée" "$2"
  t "$1 : HEAD sur la base" test "$(git rev-parse HEAD)" = "$BASE"
  t "$1 : branche e2e-main" test "$(git symbolic-ref -q --short HEAD)" = e2e-main
  t "$1 : STALMAIL_VERSION=0.4.2" test "$(envv STALMAIL_VERSION)" = 0.4.2
  t "$1 : Stalwart 0.16.27" bash -c '[[ $1 == stalwartlabs/stalwart:v0.16.27@* ]]' _ "$(stalwart_image)"
  t "$1 : 0.4.2 saine (son contrôle)" ./install.sh health-check
  t "$1 : décomptes intacts" test "$(counts)" = "$REF"
  t "$1 : aucun conteneur de l'outil" test -z "$(tool_containers)"
  t "$1 : marqueur de migration retiré" test ! -e backups/.migration-in-progress
  t "$1 : ligne stalmail-bans de la 0.4.2 en crontab" grep -q stalmail-bans "$CRON_DIR/crontab.txt"
  t "$1 : orchestrateur 0.4.2 : arrêt sain" grep -q "mise à jour arrêtée en 0.4.2 (installation saine)" "$2"
}

# Après une migration réussie vers la version $2.
check_migrated() { # $1 préfixe, $2 version, $3 log
  t "$1 : réussie" test "$rc" = 0
  t "$1 : annoncée" grep -q "Mise à jour vers $2 terminée (sauvegarde d'avant la migration" "$3"
  t "$1 : STALMAIL_VERSION=$2" test "$(envv STALMAIL_VERSION)" = "$2"
  t "$1 : HEAD sur v$2" test "$(git rev-parse HEAD)" = "$(git rev-parse "v$2^{commit}")"
  t "$1 : Stalwart 1.0.x" bash -c '[[ $1 == stalwartlabs/stalwart:v1.0.*@* ]]' _ "$(stalwart_image)"
  t "$1 : mêmes décomptes" test "$(counts)" = "$REF"
  t "$1 : santé OK" healthy
  t "$1 : aucun conteneur de l'outil" test -z "$(tool_containers)"
}

declare -a TIMES=()
SECT='' T0=$SECONDS
section() { [[ -z $SECT ]] || TIMES+=("$SECT : $((SECONDS - T0)) s"); SECT=$1 T0=$SECONDS; echo "# --- $1"; }

# --- Étape 1 : base 0.4.2 ---
section "base 0.4.2"
fresh_base 1
t "base : Stalwart 0.16.27" bash -c '[[ $1 == stalwartlabs/stalwart:v0.16.27@* ]]' _ "$(stalwart_image)"
t "base : un courriel et un contact chez alice" test "$REF" = 'courriels ["Avant la migration"] ; contacts ["Bob Exemple"]'
t "base : ligne stalmail-bans de la 0.4.2 en crontab" grep -q stalmail-bans "$CRON_DIR/crontab.txt"

# --- Étape 2 : migration réussie, lancée par l'orchestrateur de la 0.4.2 ---
section "migration réussie (95.0.0)"
make_tag 95.0.0
run_rc out-mig-ok.txt ./install.sh upgrade latest
[[ $rc == 0 ]] || cat out-mig-ok.txt
check_migrated "migration" 95.0.0 out-mig-ok.txt
t "migration : IMAPS 993 accepte le mot de passe d'alice" curl -sk --max-time 20 -o /dev/null -u "$(alice)" imaps://localhost:993/
t "migration : connexion OAuth d'alice" bash -c 'source ./install.sh; load_env; oauth_login_ok'
t "migration : webmail 200" test "$(curl -sk -o /dev/null -w '%{http_code}' https://localhost/)" = 200
t "migration : client stalmail-web, scopes mail, contacts et calendars" test "$(
  echo '[["x:OAuthClient/query",{"filter":{"clientId":"stalmail-web"}},"q"],["x:OAuthClient/get",{"#ids":{"resultOf":"q","name":"x:OAuthClient/query","path":"/ids"}},"g"]]' \
    | bash -c 'source ./install.sh; load_env; API_AUTH=$STALWART_ADMIN stalwart_api' | jq -c '.methodResponses[1][1].list[0].scopes')" = '{"mail":true,"contacts":true,"calendars":true}'
for p in 25 465 993 4190 443; do t "migration : Stalwart publié sur 0.0.0.0 ($p)" ports_public stalwart "$p"; done
for p in 80 443; do t "migration : webmail publié sur 0.0.0.0 ($p)" ports_public stalmail-web "$p"; done
t "migration : volumes 0.16 gardés" bash -c 'docker volume inspect "$1_stalwart-etc" "$1_stalwart-data" >/dev/null' _ "$P"
run out-status-mig.txt ./install.sh status
t "migration : status signale les anciennes données" grep -q "Anciennes données (avant Stalwart 1.0) : .*, supprimées à la prochaine mise à jour" out-status-mig.txt
t "migration : ligne stalmail-bans retirée de la crontab" bash -c '! grep -q stalmail-bans "$1"' _ "$CRON_DIR/crontab.txt"

# --- Étape 5 : mise à jour suivante (depuis l'état de l'étape 2) : anciennes données supprimées ---
section "mise à jour suivante (95.0.1)"
make_tag 95.0.1
run_rc out-next.txt ./install.sh upgrade 95.0.1
[[ $rc == 0 ]] || cat out-next.txt
t "suivante : réussie" test "$rc" = 0
t "suivante : STALMAIL_VERSION=95.0.1" test "$(envv STALMAIL_VERSION)" = 95.0.1
t "suivante : santé OK" healthy
t "suivante : mêmes décomptes" test "$(counts)" = "$REF"
t "suivante : volumes 0.16 et de l'outil supprimés" bash -c '! docker volume ls -q | grep -qxE "$1_stalwart-(etc|data|migrate)"' _ "$P"
run out-status-next.txt ./install.sh status
t "suivante : status sans anciennes données" bash -c '! grep -q "Anciennes données" out-status-next.txt'

# --- Étape 3a : annulation avant le démarrage de la 1.0 (verify en échec), puis seconde tentative (Review Focus 3) ---
section "annulation avant démarrage (96.0.0) + seconde tentative (96.0.1)"
fresh_base 2
TAG_INSTALL_SED='s/^  mig verify --full/  false \&\& mig verify --full/' make_tag 96.0.0
run_rc out-abort-verify.txt ./install.sh upgrade latest
check_aborted "annulation (vérification)" out-abort-verify.txt vérification
t "annulation (vérification) : restes de la tentative (volumes v1, état)" bash -c 'for v in stalwart-v1-etc stalwart-v1-data stalwart-migrate; do docker volume inspect "$1_$v" >/dev/null || exit 1; done' _ "$P"
# Conteneur de l'outil resté (compose run tué) : il tient un volume v1, la tentative suivante doit l'enlever.
docker create --name "$P-stalwart-migrate-run-e2e" --label "com.docker.compose.project=$P" \
  --label com.docker.compose.service=stalwart-migrate -v "${P}_stalwart-v1-data:/x" "$MIGRATE_IMG" >/dev/null
make_tag 96.0.1
run_rc out-retry.txt ./install.sh upgrade latest
[[ $rc == 0 ]] || cat out-retry.txt
check_migrated "seconde tentative" 96.0.1 out-retry.txt

# --- Étape 3b : annulation après le démarrage de la 1.0 sur 127.0.0.1 (post-upgrade en échec), puis relance saine ---
section "annulation après démarrage (96.0.2) + relance (96.0.3)"
fresh_base 3
TAG_INSTALL_SED='s/^relay_ok\(\) \{/relay_ok() { return 1; }\nrelay_ok_e2e() {/' make_tag 96.0.2
run_rc out-abort-post.txt ./install.sh upgrade latest
check_aborted "annulation (post-upgrade)" out-abort-post.txt "contrôle de la nouvelle version"
for p in 25 465 993 4190 443; do t "annulation (post-upgrade) : 0.16 publiée sur 0.0.0.0 ($p)" ports_public stalwart "$p"; done
for p in 80 443; do t "annulation (post-upgrade) : webmail publié sur 0.0.0.0 ($p)" ports_public stalmail-web "$p"; done
t "annulation (post-upgrade) : aucun conteneur sur l'image 1.0" test "$(v1_containers)" = 0
make_tag 96.0.3
run_rc out-relaunch.txt ./install.sh upgrade latest
[[ $rc == 0 ]] || cat out-relaunch.txt
check_migrated "relance" 96.0.3 out-relaunch.txt

# --- Étape 4 : échec du contrôle après la bascule (Review Focus 6), puis réparation par la même version ---
section "échec après la bascule (97.0.0) + réparation"
fresh_base 4
# health_check en échec dès que la bascule est faite (variable posée au point 8), dans le seul processus qui migre.
TAG_INSTALL_SED='s/^health_check\(\) \{/&\n  [[ -z ${E2E_SWITCHED:-} ]] || return 1/;s/^(  migrate_mark_served \|\| migration_abort "bascule")$/\1\n  E2E_SWITCHED=1/' \
  make_tag 97.0.0
run_rc out-post-switch.txt ./install.sh upgrade latest
msg="Stalwart 1.0 est en service et toutes vos données sont migrées (stalmail 97.0.0), mais le contrôle final a échoué"
t "après bascule : échec signalé" test "$rc" != 0
t "après bascule : STALMAIL_VERSION=97.0.0" test "$(envv STALMAIL_VERSION)" = 97.0.0
t "après bascule : Stalwart 1.0 en service" bash -c '[[ $1 == stalwartlabs/stalwart:v1.0.*@* ]] && [[ $(docker inspect -f "{{.State.Running}}" "$2") == true ]]' _ "$(stalwart_image)" "$(cid stalwart)"
t "après bascule : message de la 1.0.0" grep -qF "$msg" out-post-switch.txt
t "après bascule : consigne de réparation" grep -qF "relancez ./install.sh upgrade 97.0.0 (pas « latest ») pour terminer" out-post-switch.txt
t "après bascule : aucune sauvegarde à restaurer" grep -qF "Ne restaurez aucune sauvegarde" out-post-switch.txt
t "après bascule : message aussi dans backups/migration.log" grep -qF "$msg" backups/migration.log
t "après bascule : message imprimé avant le bilan de la 0.4.2" bash -c 'm=$(grep -nF "$2" "$1" | head -n 1 | cut -d: -f1); o=$(grep -n "mise à jour arrêtée en 0.4.2" "$1" | head -n 1 | cut -d: -f1); [[ -n $m && -n $o ]] && ((m < o))' _ out-post-switch.txt "$msg"
t "après bascule : données migrées" test "$(counts)" = "$REF"
t "après bascule : volumes 1.0 marqués en service" bash -c 'source ./install.sh; [[ $(v1_served) == oui ]]'
# L'étiquette v97.0.0 est saine hors du processus qui migre (crochet actif seulement après le point 8 de la migration).
run_rc out-repair.txt ./install.sh upgrade 97.0.0
[[ $rc == 0 ]] || cat out-repair.txt
t "réparation : réussie" test "$rc" = 0
t "réparation : annoncée" grep -q "Mise à jour vers 97.0.0 terminée" out-repair.txt
t "réparation : STALMAIL_VERSION=97.0.0" test "$(envv STALMAIL_VERSION)" = 97.0.0
t "réparation : santé OK" healthy
t "réparation : décomptes intacts" test "$(counts)" = "$REF"
t "réparation : anciennes données gardées (même version)" bash -c 'docker volume inspect "$1_stalwart-etc" "$1_stalwart-data" >/dev/null' _ "$P"
# Relais authentifié au format de Stalwart 1.0 (authUsername/authSecret) : la 1.2 doit le convertir au premier démarrage.
run out-relay.txt env RELAY_HOST=smtp.relay.test RELAY_USER=u 'RELAY_PASS=s3cr$t' ./install.sh
t "relais (1.1.2) : configuré" grep -q "Relais SMTP : smtp.relay.test:587" out-relay.txt
NL=$(listeners)

# --- Étape 6 : 1.3.0, Stalwart 1.0.3 → 1.2.4 : retour arrière (98.0.0), puis montée (98.0.1) ---
section "1.3.0 : Stalwart 1.0.3 → 1.2.4"
# relay_ok en échec avec une trace : prouve que l'échec vient du contrôle final, Stalwart 1.2 démarrée.
TAG_SRC=$SNAP TAG_INSTALL_SED='s/^relay_ok\(\) \{/relay_ok() { echo "e2e : relay_ok en échec" >\&2; return 1; }\nrelay_ok_e2e() {/' make_tag 98.0.0
run_rc out-up-abort.txt ./install.sh upgrade latest
t "1.2 annulée : échec signalé" test "$rc" != 0
t "1.2 annulée : échec au contrôle final (relay_ok injecté)" grep -q "e2e : relay_ok en échec" out-up-abort.txt
t "1.2 annulée : restauration par la sauvegarde" grep -q "échec de la mise à jour : restauration de" out-up-abort.txt
t "1.2 annulée : version 97.0.0 restaurée" grep -q "mise à jour annulée, version 97.0.0 restaurée" out-up-abort.txt
t "1.2 annulée : HEAD sur v97.0.0" test "$(git rev-parse HEAD)" = "$(git rev-parse "v97.0.0^{commit}")"
t "1.2 annulée : STALMAIL_VERSION=97.0.0" test "$(envv STALMAIL_VERSION)" = 97.0.0
t "1.2 annulée : Stalwart 1.0 en marche" bash -c '[[ $1 == stalwartlabs/stalwart:v1.0.*@* ]] && [[ $(docker inspect -f "{{.State.Running}}" "$2") == true ]]' _ "$(stalwart_image)" "$(cid stalwart)"
t "1.2 annulée : admin accepté" bash -c 'source ./install.sh; load_env; [[ $(auth_status "$STALWART_ADMIN") == 200 ]]'
t "1.2 annulée : décomptes intacts" test "$(counts)" = "$REF"
TAG_SRC=$SNAP make_tag 98.0.1
run_rc out-up.txt ./install.sh upgrade latest
[[ $rc == 0 ]] || cat out-up.txt
t "1.2 : réussie" test "$rc" = 0
t "1.2 : STALMAIL_VERSION=98.0.1" test "$(envv STALMAIL_VERSION)" = 98.0.1
t "1.2 : Stalwart 1.2.4" bash -c '[[ $1 == stalwartlabs/stalwart:v1.2.4@* ]]' _ "$(stalwart_image)"
t "1.2 : conteneur sans STALWART_UPDATE_ROLE_PERMISSIONS=true" bash -c 'e=$(docker inspect -f "{{json .Config.Env}}" "$1") && ! grep -q STALWART_UPDATE_ROLE_PERMISSIONS=true <<<"$e"' _ "$(cid stalwart)"
t "1.2 : permissions des rôles mises à jour (sysBrandingGet)" grep -q sysBrandingGet <<<"$(echo '[["x:Role/get",{"ids":null},"g"]]' | api)"
t "1.2 : relais converti (auth Basic, username u)" test "$(relay_auth)" = '{"t":"Basic","u":"u"}'
t "1.2 : listeners inchangés ($NL)" test "$(listeners)" = "$NL"
t "1.2 : décomptes intacts" test "$(counts)" = "$REF"
t "1.2 : console et antispam : mise à jour demandée" grep -q "mise à jour demandée" out-up.txt
t "1.2 : santé OK" healthy
t "1.2 : status" run out-status-up.txt ./install.sh status
section fin

printf '# durée : %s\n' "${TIMES[@]}"
echo "# $PASS ok, $FAIL échec(s)"
((FAIL == 0))
