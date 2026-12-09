#!/usr/bin/env bash
# Test de bout en bout de l'assistant d'installation web (./install.sh setup-web) en mode localhost, dans une copie du
# dépôt : tout le parcours par l'API (curl -k, cookie), la bascule de l'IP vers le nom, la reprise après arrêt, la fin.
# Détruit le projet compose « stalmail-e2e-setup ». Ports utilisés : 25, 80, 443, 465, 993, 4190, 8443, 18080.
# Conteneur stalmail-setup-caddy et volume stalmail-setup-caddy-data : noms fixes, le test refuse de partir s'ils
# existent déjà (assistant réel en cours sur la machine). Construit puis supprime les images locales stalmail-e2e-setup:test
# et stalmail-web:89.0.0.
# shellcheck disable=SC2016  # les bash -c de t() sont volontairement en apostrophes
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
TMPDIR=$(mktemp -d); export TMPDIR
W=$(mktemp -d)
L=$(mktemp -d) # sorties et cookies, hors de la copie : le contrôle des fuites porte sur .setup/
IMG=stalmail-e2e-setup:test
# Version fictive dans la copie : `wizard build` étiquette stalmail-web:<VERSION>, étiquette commune à toute la machine.
FAKE_VERSION=89.0.0
export COMPOSE_PROJECT_NAME=stalmail-e2e-setup
# Fausse commande crontab : les tests ne doivent jamais toucher la crontab réelle de l'utilisateur.
CRON_DIR=$(mktemp -d)
# shellcheck disable=SC2016 # script écrit tel quel
printf '#!/usr/bin/env bash\nf=%s/crontab.txt\nif [[ ${1:-} == -l ]]; then cat "$f" 2>/dev/null || { echo "no crontab for test" >&2; exit 1; }; else cat >"$f"; fi\n' "$CRON_DIR" >"$CRON_DIR/crontab"
chmod +x "$CRON_DIR/crontab"
export STALMAIL_CRONTAB=$CRON_DIR/crontab

if docker inspect stalmail-setup-caddy >/dev/null 2>&1 || docker volume inspect stalmail-setup-caddy-data >/dev/null 2>&1; then
  echo "stalmail-setup-caddy ou son volume existe déjà sur cette machine : test non lancé" >&2
  exit 1
fi
cleanup() {
  # SIGKILL : un arrêt normal de l'assistant relancerait stalmail-web pendant le « down » ci-dessous.
  pkill -KILL -f "$W/" 2>/dev/null || true
  docker rm -f stalmail-setup-caddy >/dev/null 2>&1 || true
  (cd "$W" && docker compose -p "$COMPOSE_PROJECT_NAME" down -v --remove-orphans >/dev/null 2>&1) || true
  docker volume rm -f stalmail-setup-caddy-data >/dev/null 2>&1 || true
  docker rmi "$IMG" "stalmail-web:$FAKE_VERSION" >/dev/null 2>&1 || true
  rm -rf "$W" "$L" "$TMPDIR" "$CRON_DIR"
}
trap cleanup EXIT

cp -a "$ROOT/." "$W/"
cd "$W"
rm -rf .env .bootstrap-response.json backups .setup
echo "$FAKE_VERSION" >VERSION
docker compose -p "$COMPOSE_PROJECT_NAME" down -v >/dev/null 2>&1 || true

PASS=0 FAIL=0
t() { local name=$1; shift; if "$@"; then echo "ok - $name"; PASS=$((PASS + 1)); else echo "not ok - $name"; FAIL=$((FAIL + 1)); fi; }
run() { local log=$1; shift; if ! "$@" >"$log" 2>&1; then echo "--- $log"; cat "$log"; return 1; fi; }
envv() { bash -c 'source ./install.sh; env_get "$1"' _ "$1"; }
# req MÉTHODE HÔTE CHEMIN [CORPS] : code HTTP sur stdout (000 si injoignable), corps dans $L/body. Le corps passe par
# stdin : ni le code ni un mot de passe dans les arguments de curl.
req() {
  local m=$1 h=$2 p=$3 b='{}'
  (($# < 4)) || b=$4
  local -a a=(-sk --max-time 60 -o "$L/body" -w '%{http_code}' -b "$L/jar-$h" -c "$L/jar-$h")
  : >"$L/body"
  if [[ $m == POST ]]; then
    printf '%s' "$b" | curl "${a[@]}" -X POST -H 'Content-Type: application/json' -H "Origin: https://$h" --data-binary @- "https://$h/setup/api$p" || true
  else
    curl "${a[@]}" "https://$h/setup/api$p" || true
  fi
}
jb() { jq -r "$1" "$L/body" 2>/dev/null; }
login() { req POST "$1" /login "$(C=$2 jq -cn '{code: env.C}')"; }
launch() { # sortie de setup-web dans $1 ; adresse et code dans URL et CODE
  run "$1" env PUBLIC_IP=127.0.0.1 "${@:2}" ./install.sh setup-web
  URL=$(sed -n "s/^ *Assistant d'installation : //p" "$1")
  CODE=$(sed -n "s/^ *Code d'accès *: //p" "$1")
}
server_gone() { # attend la fin de setup/server.py (jusqu'à 3 min : wizard detach relance stalmail-web)
  local i
  for ((i = 0; i < 180; i++)); do pgrep -f "$W/setup/server.py" >/dev/null || return 0; sleep 1; done
  return 1
}
state_file() { jq -r "$1" .setup/state.json 2>/dev/null; }
export L
export -f req jb

run "$L/build.txt" docker build -t "$IMG" .

# --- Lancement : phase « ip » (Caddy temporaire, CA interne) ---
launch "$L/out-setup.txt" STALMAIL_SETUP_IMAGE="$IMG" SETUP_TLS=internal
t "setup-web : adresse sur l'IP" test "$URL" = https://127.0.0.1/setup/
t "setup-web : code affiché" bash -c '[[ $1 =~ ^[A-Z0-9]{5}-[A-Z0-9]{5}$ ]]' _ "$CODE"
t "Caddy temporaire en service" test -n "$(docker ps -q -f name='^stalmail-setup-caddy$')"
t "page de l'assistant servie" test "$(curl -sk -o /dev/null -w '%{http_code}' https://127.0.0.1/setup/)" = 200
t "/state sans cookie → 401" test "$(req GET 127.0.0.1 /state)" = 401

# --- Verrou : 5 mauvais codes, puis 30 s ---
codes=""
for i in 1 2 3 4 5; do codes+="$(login 127.0.0.1 "AAAAA-BBBB$i") "; done
t "4 mauvais codes → 401, le 5e → 429" test "$codes" = "401 401 401 401 429 "
t "bon code pendant le blocage → 429" test "$(login 127.0.0.1 "$CODE")" = 429
sleep 31
t "bon code après 30 s → 204" test "$(login 127.0.0.1 "$CODE")" = 204
t "cookie __Host- posé" grep -q '__Host-stalmail-setup' "$L/jar-127.0.0.1"

# --- Écrans 2 à 5 ---
t "/state : étape domain" bash -c '[[ $(req GET 127.0.0.1 /state) == 200 && $(jb .step) == domain ]]'
t "domaine et nom" test "$(req POST 127.0.0.1 /domain '{"domain":"example.test","hostname":"localhost"}')" = 204
ADMIN_PW=e2e-Admin-$(openssl rand -hex 12)
t "compte sans mot de passe → 400" test "$(req POST 127.0.0.1 /account '{"name":"Alice Martin","email":"alice@example.test"}')" = 400
t "compte (mot de passe choisi)" test "$(req POST 127.0.0.1 /account "$(P=$ADMIN_PW jq -cn '{name: "Alice Martin", email: "alice@example.test", password: env.P}')")" = 204
t "vérifications" bash -c '[[ $(req POST 127.0.0.1 /checks) == 200 && $(jb .diskOk) == true ]]'
RELAY_PASS=e2e-relay-$(openssl rand -hex 12)
t "relais SMTP" test "$(req POST 127.0.0.1 /relay "$(P=$RELAY_PASS jq -cn '{host: "relay.example.test", port: "587", user: "e2e", pass: env.P}')")" = 204
t "installation lancée → 202" test "$(req POST 127.0.0.1 /install)" = 202

# Bascule : la page interroge /state sur l'IP jusqu'à .setup/active, puis le même code sur https://localhost/setup/.
end=$((SECONDS + 600)) step="" switched=0
while ((SECONDS < end)); do
  if [[ ! -e .setup/active ]]; then
    req GET 127.0.0.1 /state >/dev/null
  elif ((!switched)); then
    [[ $(login localhost "$CODE") == 204 ]] && switched=1
  elif [[ $(req GET localhost /state) == 200 ]]; then
    step=$(jb .step)
    [[ $step == dns ]] && break
  fi
  if [[ $(state_file .running) == false && $(state_file .error) != null ]]; then
    echo "--- échec de l'installation : $(state_file .error)"; tail -n 30 .setup/server.log; state_file '.log[-30:][]'; break
  fi
  sleep 3
done
t "après la bascule : connexion sur https://localhost/setup/ avec le même code" test "$switched" = 1
t "installation terminée : étape dns (10 min max)" test "$step" = dns
t "Caddy temporaire retiré à la bascule" test -z "$(docker ps -aq -f name='^stalmail-setup-caddy$')"
t "/dns : enregistrements" bash -c '[[ $(req GET localhost /dns) == 200 && $(jb ".records | length") -gt 0 ]]'

# --- Reprise après arrêt (écran 6) ---
kill "$(cat .setup/server.pid)"
t "SIGTERM : assistant arrêté" server_gone
t "SIGTERM : état gardé" test -e .setup/state.json -a ! -e .setup/done
t "SIGTERM : certificat de l'IP gardé" docker volume inspect stalmail-setup-caddy-data
OLD=$CODE
launch "$L/out-relaunch.txt"
t "relance : adresse https://localhost/setup/" test "$URL" = https://localhost/setup/
t "relance : nouveau code" bash -c '[[ -n $1 && $1 != "$2" ]]' _ "$CODE" "$OLD"
t "relance : ancien code refusé" test "$(login localhost "$OLD")" = 401
t "relance : connexion avec le nouveau code" test "$(login localhost "$CODE")" = 204
t "relance : étape dns conservée" bash -c '[[ $(req GET localhost /state) == 200 && $(jb .step) == dns ]]'

# --- Fin ---
t "écran 6 terminé → 204" test "$(req POST localhost /done)" = 204
# Secrets comparés dans ce shell, jamais passés en argument.
pw_ok() { [[ $(envv ADMIN_EMAIL_PASSWORD) == "$ADMIN_PW" ]]; }
t "mot de passe choisi gardé dans .env" pw_ok
summary_ok() { [[ $(req GET localhost /summary) == 200 && $(jb 'has("password")') == false && $(jb .email) == alice@example.test ]]; }
t "/summary : adresse, sans mot de passe" summary_ok
t "connexion OAuth du compte avec le mot de passe choisi" bash -c 'source ./install.sh; load_env; oauth_login_ok'
relay_ok() { [[ $(envv RELAY_PASS) == "$RELAY_PASS" ]]; }
t "relais : RELAY_PASS dans .env" relay_ok
ADM=$(envv STALWART_ADMIN)
mapfile -t TOKENS < <(awk '$6 == "__Host-stalmail-setup" { print $7 }' "$L"/jar-*)
# Motifs par un fichier : aucun secret dans les arguments de grep.
printf '%s\n' "$ADMIN_PW" "$ADM" "${ADM#*:}" "$RELAY_PASS" "$OLD" "$CODE" "${TOKENS[@]}" >"$L/secrets"
t "aucune ligne de secret vide" bash -c '! grep -qx "" "$1" && (($(wc -l <"$1") >= 8))' _ "$L/secrets"
# Avant /finish : state.json (journal d'install.sh) existe encore. Code 1 exigé : 0 = secret trouvé, 2 = grep en
# erreur (ne doit pas passer pour « rien trouvé »).
t "avant /finish : state.json présent" test -s .setup/state.json
t "avant /finish : aucun secret dans .setup/" bash -c 'grep -rqF -f "$1" .setup; (($? == 1))' _ "$L/secrets"
t "/finish → 204" test "$(req POST localhost /finish)" = 204
t "/finish : assistant arrêté" server_gone
t "/finish : aucun processus server.py" bash -c '! pgrep -f "$1/setup/server.py" >/dev/null' _ "$W"
t "/finish : Caddy temporaire absent" test -z "$(docker ps -aq -f name='^stalmail-setup-caddy$')"
t "/finish : volume du certificat retiré" bash -c '! docker volume inspect stalmail-setup-caddy-data >/dev/null 2>&1'
t "/finish : state.json absent, done présent" test ! -e .setup/state.json -a -e .setup/done
t "/finish : surcharge retirée (.setup/active)" test ! -e .setup/active
t "/setup/ → 404" test "$(curl -sk -o /dev/null -w '%{http_code}' https://localhost/setup/)" = 404
t "/setup/api/state → 404" test "$(curl -sk -o /dev/null -w '%{http_code}' https://localhost/setup/api/state)" = 404
t "webmail toujours servi" test "$(curl -sk -o /dev/null -w '%{http_code}' https://localhost/)" = 200
t "après /finish : aucun secret dans .setup/" bash -c 'grep -rqF -f "$1" .setup; (($? == 1))' _ "$L/secrets"
run "$L/out-again.txt" ./install.sh setup-web
t "setup-web après la fin : « déjà installé »" grep -q "déjà installé" "$L/out-again.txt"
t "status sans erreur" run "$L/out-status.txt" ./install.sh status

echo "# $PASS ok, $FAIL échec(s)"
((FAIL == 0))
