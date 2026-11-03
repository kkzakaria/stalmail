#!/usr/bin/env bash
# Tests des fonctions pures d'install.sh. Usage : bash tests/unit.sh
# shellcheck disable=SC2329  # fausses commandes (curl, docker…) appelées indirectement par la fonction testée
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
# shellcheck disable=SC1091  # source=../install.sh : source suivi sans -x
source "$ROOT/install.sh"
set +e

PASS=0 FAIL=0
t() {
  local name=$1; shift
  if "$@"; then echo "ok - $name"; PASS=$((PASS + 1)); else echo "not ok - $name"; FAIL=$((FAIL + 1)); fi
}
eq() { [[ $1 == "$2" ]] || { printf '    obtenu : %q\n    attendu : %q\n' "$1" "$2"; return 1; }; }

# derive_domain
t "derive_domain retire le premier label" eq "$(derive_domain mail.exemple.fr)" "exemple.fr"
t "derive_domain garde un domaine à 2 labels" eq "$(derive_domain exemple.fr)" "exemple.fr"
t "derive_domain garde localhost" eq "$(derive_domain localhost)" "localhost"

# validate_admin_email
t "email valide sur le domaine" validate_admin_email alice@exemple.fr exemple.fr
t "email refusé hors domaine" eq "$(validate_admin_email alice@autre.fr exemple.fr; echo "rc=$?")" \
  "ADMIN_EMAIL doit être sur le domaine exemple.fr (reçu : alice@autre.fr)
rc=1"
t "partie locale admin refusée" eq "$(validate_admin_email Admin@exemple.fr exemple.fr >/dev/null; echo $?)" "1"
t "email mal formé refusé" eq "$(validate_admin_email pas-un-email exemple.fr >/dev/null; echo $?)" "1"

# webmail_origin
t "origine sans :443" eq "$(webmail_origin mail.a.fr 443)" "https://mail.a.fr"
t "origine avec port non standard" eq "$(webmail_origin mail.a.fr 8444)" "https://mail.a.fr:8444"

# account_json (Review Focus : nom avec apostrophe, guillemets, accents)
t "account_json : description si nom" eq "$(PASS=s account_json zoe b "Zoé O'Brien \"Z\"" | jq -r .description)" "Zoé O'Brien \"Z\""
t "account_json : pas de description sans nom" eq "$(PASS=s account_json zoe b "" | jq -c 'has("description")')" "false"
# shellcheck disable=SC2016 # le $ littéral est voulu
t "account_json : secret lu dans PASS" eq "$(PASS='p$1' account_json zoe b "" | jq -r '.credentials["0"].secret')" 'p$1'
t "account_json : alias postmaster et abuse" eq "$(PASS=s account_json zoe b "" | jq -c '[.aliases[].name]')" '["postmaster","abuse"]'

# env_set / env_get (Review Focus : caractères spéciaux)
tmpd=$(mktemp -d); f="$tmpd/.env"
# shellcheck disable=SC2016
env_set RELAY_PASS 'p$a ss#1 "q"' "$f"
env_set B x "$f"
# shellcheck disable=SC2016
env_set RELAY_PASS 'nouveau $HOME' "$f"
# shellcheck disable=SC2016
t "env_get restitue la valeur littérale" eq "$(env_get RELAY_PASS "$f")" 'nouveau $HOME'
t "env_set remplace sans dupliquer" eq "$(grep -c '^RELAY_PASS=' "$f")" "1"
t "env_set conserve les autres clés" eq "$(env_get B "$f")" "x"
t "env_get d'une clé absente est vide" eq "$(env_get ABSENTE "$f")" ""
t ".env en 0600" eq "$(stat -c %a "$f")" "600"
t "apostrophe refusée" eq "$( (env_set X "l'eau" "$f") 2>&1; echo "rc=$?")" \
  "Erreur : valeur de X invalide : l'apostrophe n'est pas autorisée
rc=1"
# shellcheck disable=SC2016
t "Compose lit la valeur littéralement" eq \
  "$(printf 'services:\n  t:\n    image: alpine:3.22@sha256:5291449c3df73caf6ed85e649dec1b9e818b39a5d8c871e97afc13e9cd5e8fa8\n    environment:\n      P: ${RELAY_PASS}\n' >"$tmpd/c.yml"
     docker compose -f "$tmpd/c.yml" --env-file "$f" run --rm -T t printenv P 2>/dev/null
     docker compose -f "$tmpd/c.yml" --env-file "$f" down >/dev/null 2>&1
  )" \
  'nouveau $HOME'
rm -rf "$tmpd"

# filter_dns_zone (fixture réelle du spike)
zone=$(filter_dns_zone <"$ROOT/spikes/evidence/zone.txt")
t "DNS : 11 enregistrements retenus" eq "$(wc -l <<<"$zone")" "11"
t "DNS : MX" eq "$(awk '$2 == "MX" {print $3, $4}' <<<"$zone")" "10 mail.example.test."
t "DNS : 2 SPF" eq "$(grep -c '"v=spf1' <<<"$zone")" "2"
t "DNS : 2 DKIM" eq "$(grep -c '"v=DKIM1' <<<"$zone")" "2"
t "DNS : DMARC" eq "$(grep -c '"v=DMARC1' <<<"$zone")" "1"
# shellcheck disable=SC2016
t "DNS : DKIM RSA recollé sur une ligne sans espace parasite" \
  bash -c 'grep "k=rsa" <<<"$1" | grep -qE "p=[A-Za-z0-9+/=]{300,}\"$"' _ "$zone"
t "DNS : ni SRV, ni PACC" eq "$(grep -cE ' SRV |UAAC1|ua-auto-config' <<<"$zone")" "0"

# versions
t "version Stalwart lue dans un compose" eq \
  "$(printf '    image: stalwartlabs/stalwart:v0.16.24@sha256:abc\n' | stalwart_version_in)" "v0.16.24"
t "minor_of" eq "$(minor_of v0.16.24)" "0.16"
t "upgrade Stalwart même mineure autorisé" stalwart_upgrade_allowed v0.16.24 v0.16.30
t "upgrade Stalwart +1 mineure autorisé" stalwart_upgrade_allowed v0.16.24 v0.17.0
t "upgrade Stalwart +2 mineures refusé" eq "$(stalwart_upgrade_allowed v0.16.24 v0.18.0; echo $?)" "1"
t "retour arrière de mineure refusé" eq "$(stalwart_upgrade_allowed v0.16.24 v0.15.9; echo $?)" "1"
t "retour arrière de correctif refusé" eq "$(stalwart_upgrade_allowed v0.16.27 v0.16.24; echo $?)" "1"
t "même version autorisée" stalwart_upgrade_allowed v0.16.27 v0.16.27
t "correctif 0.16.9 → 0.16.10 autorisé (ordre numérique)" stalwart_upgrade_allowed v0.16.9 v0.16.10
t "changement de majeure refusé" eq "$(stalwart_upgrade_allowed v0.16.27 v1.0.1; echo $?)" "1"
t "latest : plus haute étiquette" eq "$(printf 'v0.3.6\nv0.4.10\nv0.4.2\nv0.4.2-rc1\nfoo\n' | latest_version)" "0.4.10"
t "latest : aucune étiquette" eq "$(printf 'foo\n' | latest_version; echo $?)" "1"
t "chemin : arrêt intermédiaire" eq "$(printf '0.4.2\n' | upgrade_path 0.4.0 1.0.0 | paste -sd' ')" "0.4.2 1.0.0"
t "chemin : arrêts triés, hors bornes exclus" eq "$(printf '# c\n1.2.0\n\n0.4.2\n0.3.0\n' | upgrade_path 0.4.0 1.5.0 | paste -sd' ')" "0.4.2 1.2.0 1.5.0"
t "chemin : fichier livré, 0.4.1 → 1.0.0 par 0.4.2" eq "$(upgrade_path 0.4.1 1.0.0 <upgrade-stops | paste -sd' ')" "0.4.2 1.0.0"
t "chemin : CR ignoré" eq "$(printf '0.4.2\r\n' | upgrade_path 0.4.1 1.0.0 | paste -sd' ')" "0.4.2 1.0.0"
t "chemin : espaces ignorés" eq "$(printf '  0.4.2 \n' | upgrade_path 0.4.1 1.0.0 | paste -sd' ')" "0.4.2 1.0.0"
t "chemin : cible = arrêt" eq "$(printf '0.4.2\n' | upgrade_path 0.4.1 0.4.2 | paste -sd' ')" "0.4.2"
t "chemin : déjà au-delà de l'arrêt" eq "$(printf '0.4.2\n' | upgrade_path 0.4.2 1.0.0 | paste -sd' ')" "1.0.0"
t "chemin : même version" eq "$(printf '0.4.2\n' | upgrade_path 0.4.2 0.4.2 | paste -sd' ')" "0.4.2"
t "chemin : retour arrière direct" eq "$(printf '0.4.2\n' | upgrade_path 1.0.0 0.4.1 | paste -sd' ')" "0.4.1"

cl=$(mktemp)
cat >"$cl" <<'MD'
# Changelog
## [Unreleased]
- en cours
## [0.3.0] - 2026-12-01
### Migration
- trois
## [0.2.0] - 2026-11-01
### Migration
- deux
## [0.1.0] - 2026-10-01
- un
MD
t "changelog_between exclut FROM, inclut TO" eq "$(changelog_between "$cl" 0.1.0 0.3.0 | grep -c '^## ')" "2"
t "changelog_between ignore Unreleased" eq "$(changelog_between "$cl" 0.1.0 0.3.0 | grep -c Unreleased)" "0"
t "changelog_between même version : vide" eq "$(changelog_between "$cl" 0.2.0 0.2.0)" ""
rm -f "$cl"

# deliverability_report
out=$(deliverability_report ok 1.2.3.4 1.2.3.4 mail.a.fr. mail.a.fr 2>&1)
t "délivrabilité OK : 3 coches" eq "$(grep -c '✓' <<<"$out")" "3"
out=$(deliverability_report closed 1.2.3.4 5.6.7.8 "" mail.a.fr 2>&1)
# shellcheck disable=SC2016
t "port 25 fermé signalé avec le relais" bash -c 'grep -q "Port 25 sortant bloqué" <<<"$1" && grep -q RELAY_HOST <<<"$1"' _ "$out"
# shellcheck disable=SC2016
t "A incohérent signalé" bash -c 'grep -q "5.6.7.8" <<<"$1"' _ "$out"
# shellcheck disable=SC2016
t "PTR absent signalé" bash -c 'grep -q "reverse DNS" <<<"$1"' _ "$out"
out=$(deliverability_report closed "" "" "" mail.a.fr 2>&1)
# shellcheck disable=SC2016
t "message PTR avec l'IP publique fallback" bash -c 'grep -F "PTR) de l" <<<"$1" | grep -F "IP publique est" >/dev/null && ! grep -E "l\\\\" <<<"$1"' _ "$out"

# probe_port25 : un échec passager n'est pas un blocage
n=0; timeout() { n=$((n + 1)); ((n >= 2)); }; sleep() { :; }
t "probe_port25 : réussit au 2e essai" eq "$(probe_port25)" "ok"
n=0; timeout() { n=$((n + 1)); return 1; }
t "probe_port25 : 3 échecs → closed" eq "$(probe_port25)" "closed"
unset -f timeout sleep

# dkim_dns_report (TXT découpé, DNS injoignable)
real_resolve_txt=$(declare -f resolve_txt)
resolve_txt() { case $1 in a._domainkey.ex.fr) echo 'v=DKIM1; k=rsa; p=AAA' ;; b._domainkey.ex.fr) echo 'v=DKIM1; k=ed25519; p=OLD' ;; d._domainkey.ex.fr) echo 'v=DKIM1; p=DDDX' ;; esac; }
out=$(printf 'a\tAAA\nb\tNEW\nc\tCCC\nd\tDDD\n' | dkim_dns_report ex.fr 2>&1)
t "dkim : clé publiée" grep -q '^✓ DKIM a publiée' <<<"$out"
t "dkim : clé différente signalée" grep -q 'DKIM b : .*ne correspond pas' <<<"$out"
t "dkim : clé absente signalée" grep -q 'DKIM c : .*absent' <<<"$out"
t "dkim : clé publiée plus longue → différente" grep -q 'DKIM d : .*ne correspond pas' <<<"$out"
eval "$real_resolve_txt" # restaure la vraie fonction
# shellcheck disable=SC2317
t "resolve_txt recolle un TXT découpé" eq "$(curl() { echo '{"Answer":[{"type":16,"data":"\"v=DKIM1; p=AB\" \"CD\""}]}'; }; resolve_txt x)" 'v=DKIM1; p=ABCD'
# shellcheck disable=SC2317
t "resolve_txt : résolveur injoignable → rc 1" bash -c 'source ./install.sh; curl() { return 7; }; ! resolve_txt x'
# shellcheck disable=SC2317
t "resolve_txt : réponse sans TXT → vide, rc 0" eq "$(curl() { echo '{"Status":0}'; }; resolve_txt x; echo "rc=$?")" 'rc=0'
resolve_txt() { return 1; }
out=$(printf 'a\tAAA\nb\tBBB\n' | dkim_dns_report ex.fr 2>&1)
t "dkim : résolveur injoignable → un seul avertissement" eq "$(grep -c . <<<"$out")$(grep -c 'vérification DNS impossible' <<<"$out")" "11"
eval "$real_resolve_txt"
# deliverability : liste de clés illisible signalée, sans échec
# shellcheck disable=SC2016
t "deliverability : clés Stalwart illisibles → avertissement, rc 0" bash -c '
  source ./install.sh; set +e
  probe_port25() { echo ok; }; public_ip() { :; }; resolve_a() { :; }; resolve_ptr() { :; }
  deliverability_report() { :; }; stalwart_api() { cat >/dev/null; return 1; }
  MAIL_HOSTNAME=mail.a.fr MAIL_DOMAIN=a.fr RELAY_HOST=
  out=$(deliverability batch 2>&1); rc=$?
  (( rc == 0 )) && grep -q "clés de Stalwart illisibles" <<<"$out"'

# deliverability : liste valide mais sans clé active (génération asynchrone) → info, pas d'alarme
# shellcheck disable=SC2016
t "deliverability : aucune clé active encore → info, pas « illisibles », rc 0" bash -c '
  source ./install.sh; set +e
  probe_port25() { echo ok; }; public_ip() { :; }; resolve_a() { :; }; resolve_ptr() { :; }
  deliverability_report() { :; }; stalwart_api() { cat >/dev/null; echo "{\"methodResponses\":[[\"x:DkimSignature/get\",{\"list\":[]},\"g\"]]}"; }
  MAIL_HOSTNAME=mail.a.fr MAIL_DOMAIN=a.fr RELAY_HOST=
  out=$(deliverability batch 2>&1); rc=$?
  (( rc == 0 )) && grep -q "en cours de génération" <<<"$out" && ! grep -q illisibles <<<"$out"'

# configure_env : l'apostrophe du nom affiché devient typographique (Compose ne l'échappe pas)
# shellcheck disable=SC2016
t "configure_env : nom avec apostrophe → N’Guessan, rc 0" bash -c '
  source ./install.sh; set +e
  d=$(mktemp -d); cd "$d"; echo 0.1.3 >VERSION; ENV_FILE=$d/.env
  MAIL_HOSTNAME=mail.a.fr MAIL_DOMAIN=a.fr ADMIN_EMAIL=k@a.fr ADMIN_NAME="Koffi N'"'"'Guessan"
  configure_env </dev/null; rc=$?
  (( rc == 0 )) && [[ $(env_get ADMIN_NAME) == "Koffi N"$'"'"'\u2019'"'"'"Guessan" ]]'

# résolveurs et cert_expiry tolérants sous set -euo pipefail
# shellcheck disable=SC2016
t "resolve_ptr sans PTR : rc=0, vide" eq "$(ROOT=$ROOT bash -c 'set -euo pipefail; source "$ROOT/install.sh"; x=$(resolve_ptr 203.0.113.77); echo "rc=0 [$x]"' 2>&1)" "rc=0 []"
# shellcheck disable=SC2016
t "resolve_a inconnu : rc=0, vide" eq "$(ROOT=$ROOT bash -c 'set -euo pipefail; source "$ROOT/install.sh"; x=$(resolve_a nonexistent.invalid); echo "rc=0 [$x]"' 2>&1)" "rc=0 []"
t "next_stalwart_minor : v0.16.24 → 0.17" eq "$(next_stalwart_minor v0.16.24)" "0.17"
t "refus de saut : nomme la version intermédiaire" eq "$(upgrade_refusal_msg v0.16.24 v0.18.0)" "Stalwart v0.16.24 → v0.18.0 saute plus d'une version mineure : installez d'abord une version de stalmail livrée avec Stalwart 0.17"
# restore_backup appelé dans un contexte « || » (errexit désactivé) doit tout de même signaler l'échec de docker
restore_fails_visibly() {
  local d out
  d=$(mktemp -d -p "$WORKDIR")
  echo vol >"$d/volumes.txt"; tar czf "$d/volumes.tar.gz" -C "$d" volumes.txt; echo "X='1'" >"$d/env"
  tar czf "$d/good.tar.gz" -C "$d" volumes.tar.gz env
  out=$(
    docker() { return 1; }
    compose() { return 0; }
    ENV_FILE=$d/target.env
    restore_backup "$d/good.tar.gz" 2>&1 || echo CAUGHT
    [[ ! -e $ENV_FILE ]] || echo ENV_OVERWRITTEN
  )
  [[ $out == *CAUGHT* && $out != *ENV_OVERWRITTEN* ]] || { printf '    sortie : %s\n' "$out"; return 1; }
}
t "restore_backup : échec de docker propagé sous « || » (env intact)" restore_fails_visibly
# restore_backup : Stalwart impossible à arrêter → volumes jamais effacés
restore_refuses_running_stalwart() {
  local d out
  d=$(mktemp -d -p "$WORKDIR")
  echo vol >"$d/volumes.txt"; tar czf "$d/volumes.tar.gz" -C "$d" volumes.txt; echo "X='1'" >"$d/env"
  tar czf "$d/good.tar.gz" -C "$d" volumes.tar.gz env
  out=$(
    docker() { echo DOCKER_CALLED; }
    compose() { [[ $1 != stop ]]; }
    ENV_FILE=$d/target.env
    restore_backup "$d/good.tar.gz" 2>&1 || echo CAUGHT
  )
  [[ $out == *CAUGHT* && $out != *DOCKER_CALLED* ]] || { printf '    sortie : %s\n' "$out"; return 1; }
}
t "restore_backup : arrêt de Stalwart en échec → non nul, volumes non effacés" restore_refuses_running_stalwart
# ensure : requête en échec → arrêt, jamais de création
ensure_query_failure() {
  local calls out
  calls=$(mktemp -p "$WORKDIR")
  out=$( (stalwart_api() { cat >>"$calls"; echo >>"$calls"; return 1; }; ensure Domain '{"name":"a"}' <<<'{"name":"a"}') 2>&1; echo "rc=$?")
  [[ $out == *"interrogation impossible : Domain"* && $out == *rc=1 && $(grep -c '/set' "$calls") == 0 ]] \
    || { printf '    sortie : %s\n    appels : %s\n' "$out" "$(cat "$calls")"; return 1; }
}
t "ensure : requête en échec → « interrogation impossible », aucune création" ensure_query_failure
# Relais interactif : une valeur invalide n'écrit aucune clé (pas de relais à moitié configuré)
relay_prompt_atomic() {
  local d out
  d=$(mktemp -d -p "$WORKDIR")
  # shellcheck disable=SC2016
  out=$(printf "smtp.relay.test\n587\nu\np'x\n" | ROOT=$ROOT ENV_FILE=$d/.env script -qec 'bash -c '\''source "$ROOT/install.sh"
    probe_port25() { echo closed; }; public_ip() { echo 1.2.3.4; }; resolve_a() { :; }; resolve_ptr() { :; }
    deliverability_report() { :; }; provision_relay() { echo PROVISIONED; }
    RELAY_HOST= MAIL_HOSTNAME=mail.a.fr deliverability'\''' /dev/null 2>&1)
  [[ $out == *apostrophe* && $out != *PROVISIONED* && ! -s $d/.env ]] \
    || { printf '    sortie : %s\n    .env : %s\n' "$out" "$(cat "$d/.env" 2>/dev/null)"; return 1; }
}
t "relais interactif : apostrophe refusée avant toute écriture" relay_prompt_atomic
# shellcheck disable=SC2016
t "cert_expiry port fermé : indisponible, rc=0" eq "$(ROOT=$ROOT bash -c 'set -euo pipefail; source "$ROOT/install.sh"; MAIL_HOSTNAME=localhost cert_expiry test 1; echo rc=$?' 2>&1)" "$(printf 'Certificat test : indisponible\nrc=0')"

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
t "refus : retour à un correctif antérieur" eq "$(upgrade_refusal_msg v0.16.27 v0.16.24)" \
  "retour de Stalwart v0.16.27 à v0.16.24 non pris en charge : restaurez plutôt une sauvegarde (./install.sh backup / README)"
t "refus : changement de majeure" eq "$(upgrade_refusal_msg v0.16.27 v1.0.1)" \
  "Stalwart v0.16.27 → v1.0.1 change de version majeure : ./install.sh upgrade ne s'en charge pas, suivez la migration décrite dans le CHANGELOG de la version cible"

# shellcheck disable=SC2016
# STALMAIL_VERSION exportée par l'opérateur : ignorée
t "STALMAIL_VERSION de l'environnement ignorée" \
  bash -c 'export STALMAIL_VERSION=9.9.9; source ./install.sh; [[ -z ${STALMAIL_VERSION:-} ]]'

# shellcheck disable=SC2016
# Ctrl-C pendant la copie des volumes : Stalwart est redémarré (docker factice : SIGINT au sous-shell puis retour tardif)
t "INT pendant la sauvegarde : Stalwart redémarré" bash -c '
  source ./install.sh; set +e
  STALMAIL_DIR=$PWD; ENV_FILE=$(mktemp); API_URL=http://x
  calls=$(mktemp)
  compose() { echo "compose $*" >>"$calls"; }
  docker() { kill -INT "$BASHPID"; sleep 1; }
  wait_http() { :; }
  ( cd "$(mktemp -d)" && do_backup ) >/dev/null 2>&1
  grep -q "compose start stalwart" "$calls"'

# shellcheck disable=SC2016
# Ctrl-C pendant le redémarrage lui-même : le trap reste armé, un 2e démarrage est lancé
t "INT pendant compose start : Stalwart redémarré de nouveau" bash -c '
  source ./install.sh; set +e
  STALMAIL_DIR=$PWD; ENV_FILE=$(mktemp); API_URL=http://x
  calls=$(mktemp); flag=$(mktemp -u)
  compose() { echo "compose $*" >>"$calls"; if [[ $1 == start && ! -e $flag ]]; then : >"$flag"; kill -INT "$BASHPID"; sleep 1; fi; }
  docker() { :; }
  wait_http() { :; }
  ( cd "$(mktemp -d)" && do_backup ) >/dev/null 2>&1
  [[ $(grep -c "compose start stalwart" "$calls") == 2 ]]'

# shellcheck disable=SC2016
# Ctrl-C pendant l'arrêt gracieux de Stalwart : le trap est déjà armé, Stalwart est redémarré
t "INT pendant compose stop : Stalwart redémarré" bash -c '
  source ./install.sh; set +e
  STALMAIL_DIR=$PWD; ENV_FILE=$(mktemp); API_URL=http://x
  calls=$(mktemp)
  compose() { echo "compose $*" >>"$calls"; if [[ $1 == stop ]]; then kill -INT "$BASHPID"; fi; }
  docker() { :; }
  wait_http() { :; }
  ( cd "$(mktemp -d)" && do_backup ) >/dev/null 2>&1
  grep -q "compose start stalwart" "$calls"'

# shellcheck disable=SC2016
# Ctrl-C (tout le groupe de processus) pendant la sauvegarde d'une mise à jour : retour au commit précédent
t "INT pendant la sauvegarde de upgrade : retour au commit précédent" bash -c '
  source ./install.sh; set +e
  cd "$(mktemp -d)" && : >docker-compose.yml
  STALMAIL_DIR=$PWD STALMAIL_SELF_COPY=$(mktemp); ENV_FILE=$(mktemp); API_URL=http://x
  calls=$(mktemp)
  load_env() { STALMAIL_VERSION=1.0.0; }
  git() { echo "git $*" >>"$calls"; case $1 in rev-parse) echo abc ;; symbolic-ref) echo main ;; esac; }
  stalwart_upgrade_allowed() { :; }; changelog_between() { :; }
  health_check() { :; }; confirm() { :; }; wait_http() { :; }
  compose() { echo "compose $*" >>"$calls"; }
  ( me=$BASHPID; docker() { kill -INT "$me" "$BASHPID"; sleep 1; }; cmd_apply_upgrade 1.0.0 2.0.0 ) >/dev/null 2>&1
  tail -n 1 "$calls" | grep -q "^git checkout -q main$"'

# Second Ctrl-C pendant le retour arrière : consigne d'intervention manuelle avec l'archive
# shellcheck disable=SC2016
t "INT pendant le retour arrière : consigne d'intervention manuelle" bash -c '
  source ./install.sh; set +e
  archive=backups/x.tar.gz prev_ref=main cur=1.0.0
  compose() { :; }; git() { :; }
  restore_backup() { kill -INT "$BASHPID"; sleep 1; }
  out=$( ( rollback_upgrade ) 2>&1 )
  [[ $out == *"intervention manuelle"* && $out == *backups/x.tar.gz* ]]'

t "contrat 0.4.1 : cmd_post_upgrade présent" grep -q '^cmd_post_upgrade()' install.sh
t "contrat 0.4.1 : sous-commande post-upgrade" grep -q '^    post-upgrade) cmd_post_upgrade' install.sh
t "contrat de bilan : cmd_health_check présent" grep -q '^cmd_health_check()' install.sh
t "contrat de bilan : sous-commande health-check" grep -q '^    health-check) cmd_health_check' install.sh
t "contrat de passage de main : cmd_apply_upgrade présent" grep -q '^cmd_apply_upgrade()' install.sh
# shellcheck disable=SC2016
t "apply-upgrade refusé hors copie" bash -c 'out=$(env -u STALMAIL_SELF_COPY bash ./install.sh apply-upgrade 1.0.0 2.0.0 2>&1); [[ $? != 0 && $out == *"usage interne"* ]]'
# Arrêt obligatoire sans étiquette : refus avant toute sauvegarde ni application
# shellcheck disable=SC2016
t "arrêt obligatoire introuvable : refusé sans rien appliquer" bash -c '
  source ./install.sh; set +e
  cd "$(mktemp -d)"; STALMAIL_DIR=$PWD STALMAIL_SELF_COPY=$(mktemp); flag=$(mktemp -u)
  load_env() { STALMAIL_VERSION=1.0.0; }; confirm() { :; }; changelog_between() { :; }; health_check() { :; }
  git() { case $1 in rev-parse) [[ $* != *v1.5.0* ]] && echo abc ;; show) [[ $2 == *upgrade-stops ]] && echo 1.5.0 ;; esac; }
  bash() { : >"$flag"; }; cmd_apply_upgrade() { : >"$flag"; }; do_backup() { : >"$flag"; }
  out=$( ( cmd_upgrade 2.0.0 ) 2>&1 ); [[ $out == *"version obligatoire 1.5.0 introuvable"* && ! -e $flag ]]'
# Échec d'une étape : l'orchestrateur refait le contrôle de santé et dit si l'installation répond
# shellcheck disable=SC2016
t "échec d'étape : santé refaite, installation non saine signalée" bash -c '
  source ./install.sh; set +e
  cd "$(mktemp -d)"; STALMAIL_DIR=$PWD STALMAIL_SELF_COPY=$(mktemp)
  n=0; load_env() { STALMAIL_VERSION=1.0.0; }; confirm() { :; }; changelog_between() { :; }
  health_check() { n=$((n + 1)); ((n == 1)); }; verify_release_tag() { :; }; stalwart_guard() { :; }
  git() { case $1 in rev-parse) echo abc ;; tag) echo v2.0.0 ;; show) [[ $2 == *install.sh ]] && echo "cmd_apply_upgrade() { :; }" ;; esac; }
  bash() { return 1; }
  out=$( ( cmd_upgrade 2.0.0 ) 2>&1 ); [[ $out == *"arrêtée en 1.0.0 : l'"'"'installation ne répond pas"* ]]'

t "contrat de contrôle : cmd_check_upgrade présent" grep -q '^cmd_check_upgrade()' install.sh
t "contrat de contrôle : sous-commande check-upgrade" grep -q '^    check-upgrade) shift; cmd_check_upgrade' install.sh
# shellcheck disable=SC2016
t "upgrade : version invalide refusée (rc)" bash -c '
  source ./install.sh; set +e
  out=$( ( cmd_upgrade 1.0.0-rc1 ) 2>&1 ); [[ $out == *"version invalide : 1.0.0-rc1"* ]]'
# Étape refusée par le check-upgrade de sa propre version : arrêt avant la confirmation
# shellcheck disable=SC2016
t "check-upgrade de la cible : refus avant confirmation" bash -c '
  source ./install.sh; set +e
  cd "$(mktemp -d)"; STALMAIL_DIR=$PWD STALMAIL_SELF_COPY=$(mktemp); flag=$(mktemp -u)
  load_env() { STALMAIL_VERSION=1.0.0; }; changelog_between() { :; }; health_check() { :; }; verify_release_tag() { :; }
  confirm() { : >"$flag"; }; stalwart_guard() { : >"$flag"; }
  git() { case $1 in rev-parse) echo abc ;; show) [[ $2 == *install.sh ]] && echo "cmd_check_upgrade() { :; }" ;; esac; }
  bash() { [[ $2 == check-upgrade && $3 == HEAD && $4 == v2.0.0 ]] && echo "refus de la cible"; return 1; }
  out=$( ( cmd_upgrade 2.0.0 ) 2>&1 ); [[ $out == *"refus de la cible"* && ! -e $flag ]]'
# Étiquette non signée par une clé de confiance : refus avant toute extraction
# shellcheck disable=SC2016
t "étiquette non signée : refusée" bash -c '
  source ./install.sh; set +e
  cd "$(mktemp -d)"; STALMAIL_DIR=$PWD STALMAIL_SELF_COPY=$(mktemp); flag=$(mktemp -u)
  load_env() { STALMAIL_VERSION=1.0.0; }; confirm() { : >"$flag"; }; verify_release_tag() { return 1; }
  git() { case $1 in rev-parse) echo abc ;; show) [[ $2 == *install.sh ]] && : >"$flag" ;; esac; }
  out=$( ( cmd_upgrade 2.0.0 ) 2>&1 ); [[ $out == *"2.0.0 n'"'"'est pas signée par une clé de confiance"* && ! -e $flag ]]'
# Vraie vérification ssh : clé de confiance de la version précédente, autre clé, absence de signature
# shellcheck disable=SC2016
t "verify_release_tag : clé de confiance seulement" bash -c '
  source ./install.sh; set +e
  cd "$(mktemp -d)"; git init -q; g() { git -c user.name=t -c user.email=t@t -c gpg.format=ssh "$@"; }
  ssh-keygen -q -t ed25519 -N "" -f k1; ssh-keygen -q -t ed25519 -N "" -f k2
  echo "t@t $(cut -d" " -f1,2 k1.pub)" >release-signers; g add release-signers; g commit -qm a
  g -c user.signingkey="$PWD/k1" tag -s -m ok v1; g -c user.signingkey="$PWD/k2" tag -s -m autre v2; g -c tag.gpgSign=false tag v3
  git update-ref refs/tags/v9 "$(git rev-parse v1)" # étiquette v1 signée, republiée sous un autre nom
  verify_release_tag HEAD v1 && ! verify_release_tag HEAD v2 && ! verify_release_tag HEAD v3 && ! verify_release_tag HEAD v9'
# shellcheck disable=SC2016
t "verify_release_tag : release-signers absent signalé" bash -c '
  source ./install.sh; set +e; cd "$(mktemp -d)"; git init -q
  git -c user.name=t -c user.email=t@t commit -q --allow-empty -m a
  out=$( ( verify_release_tag HEAD v1 ) 2>&1 ); [[ $out == *"aucune clé de confiance (release-signers)"* ]]'
# Outils de vérification absents ou trop anciens : message explicite, pas « non signée »
# shellcheck disable=SC2016
t "signatures : git trop ancien signalé" bash -c '
  source ./install.sh; set +e; git() { echo "git version 2.30.2"; }
  out=$( ( signature_tools_ok ) 2>&1 ); [[ $out == *"git 2.30.2 trop ancien"* ]]'
# shellcheck disable=SC2016
t "signatures : ssh-keygen absent signalé" bash -c '
  source ./install.sh; set +e; empty=$(mktemp -d)
  out=$( ( PATH=$empty; signature_tools_ok ) 2>&1 ); [[ $out == *"ssh-keygen introuvable"* ]]'
t "signatures : outils présents acceptés" bash -c 'source ./install.sh; signature_tools_ok'
# Contrôle de santé de départ fait par l'orchestrateur : la première étape ne le refait pas
# shellcheck disable=SC2016
t "apply-upgrade : santé de départ non refaite si déjà contrôlée" bash -c '
  source ./install.sh; set +e
  load_env() { STALMAIL_VERSION=1.0.0; }; stalwart_guard() { :; }; health_check() { echo santé; }
  git() { [[ $1 == checkout ]] && return 1; echo main; }
  a=$( ( STALMAIL_HEALTH_CHECKED=1; cmd_apply_upgrade 1.0.0 2.0.0 ) 2>&1 ); b=$( ( cmd_apply_upgrade 1.0.0 2.0.0 ) 2>&1 )
  [[ $a != *santé* && $a == *"impossible de passer"* && $b == *santé* ]]'
# Ctrl-C pendant une étape (signal au groupe, comme un terminal) : l'étape annule et sort normalement,
# l'orchestrateur va jusqu'au bilan
# shellcheck disable=SC2016
t "Ctrl-C pendant une étape : bilan affiché" bash -c '
  d=$(mktemp -d); root=$PWD
  printf "%s\n" "cmd_apply_upgrade() { :; }" "[[ \$1 == apply-upgrade ]] || exit 0" \
    "trap \"echo étape annulée; exit 1\" INT" ": >\"$d/ready\"" "sleep 10 & wait" >"$d/step.sh"
  printf "%s\n" "source \"$root/install.sh\"; set +e" "cd \"$d\"; STALMAIL_DIR=\"$d\"; STALMAIL_SELF_COPY=\$(mktemp)" \
    "load_env() { STALMAIL_VERSION=1.0.0; }; confirm() { :; }; changelog_between() { :; }; health_check() { :; }" \
    "verify_release_tag() { :; }; stalwart_guard() { :; }" \
    "git() { case \$1 in rev-parse) echo abc ;; show) [[ \$2 == *install.sh ]] && cat \"$d/step.sh\" ;; esac; }" \
    "cmd_upgrade 2.0.0" >"$d/driver.sh"
  set -m; bash "$d/driver.sh" >"$d/out" 2>&1 & pid=$!
  for _ in $(seq 50); do [[ -e $d/ready ]] && break; sleep 0.1; done
  kill -INT -- -"$pid"; wait "$pid"
  grep -q "étape annulée" "$d/out" && grep -q "arrêtée en 1.0.0 (installation saine)" "$d/out"'

# make_netrc refuse un identifiant contenant un espace (le format netrc le couperait)
# shellcheck disable=SC2016
t "make_netrc : espace refusé" bash -c 'source ./install.sh; set +e; out=$( make_netrc "admin@a.fr:mot de passe" 2>&1 ); [[ $out == *espace* ]]'

# Erreurs API tronquées (pas de corps entier dans les journaux)
# shellcheck disable=SC2016
t "stalwart_api : erreur tronquée à 300 caractères" bash -c '
  source ./install.sh; set +e
  long=$(printf "x%.0s" {1..2000})
  API_URL=http://x
  curl() { cat >/dev/null; printf "{\"methodResponses\":[[\"error\",{\"description\":\"%s\"},\"c\"]]}\n200" "$long"; }
  API_AUTH=a:b; out=$(echo "[]" | stalwart_api 2>&1 >/dev/null)
  (( ${#out} < 400 ))'

# Relais : la création échoue (notCreated) → jamais la stratégie 'relay'
# shellcheck disable=SC2016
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

# shellcheck disable=SC2016
t "deliverability : batch ne lit rien, interactive lit" bash -c '
  source ./install.sh; set +e
  probe_port25() { echo closed; }; public_ip() { echo 1.2.3.4; }; resolve_a() { :; }; resolve_ptr() { :; }
  deliverability_report() { :; }; is_tty() { return 0; }
  MAIL_HOSTNAME=mail.a.fr RELAY_HOST=
  n=0; read() { n=$((n+1)); return 1; }
  deliverability batch >/dev/null 2>&1; b=$n
  deliverability >/dev/null 2>&1; (( b == 0 && n >= 1 ))'

# shellcheck disable=SC2016
t "relais : notUpdated → die, jamais relay" bash -c '
  source ./install.sh; set +e
  RELAY_HOST=smtp.a.fr RELAY_PORT=587 RELAY_USER=u RELAY_PASS=p
  log=$(mktemp)
  set_outbound() { echo "outbound $1" >>"$log"; }
  stalwart_api() { local req; req=$(cat)
    case $req in
      *MtaRoute/get*) echo "{\"methodResponses\":[[\"x:MtaRoute/get\",{\"list\":[{\"id\":\"r1\",\"name\":\"relay\"}]},\"g\"]]}" ;;
      *MtaRoute/set*) echo "{\"methodResponses\":[[\"x:MtaRoute/set\",{\"updated\":null,\"notUpdated\":{\"r1\":{\"type\":\"invalidProperties\"}}},\"u\"]]}" ;;
    esac; }
  ( provision_relay ) >/dev/null 2>&1; rc=$?
  [[ $rc != 0 ]] && ! grep -q "outbound .relay." "$log"'

# Noms d'API de Stalwart 1.0 (serverHostname → invalidProperties ; tlsImplicit et address → invalidPatch)
# shellcheck disable=SC2016
t "bootstrap 1.0 : defaultHostname et journaux sans couleurs" bash -c '
  source ./install.sh; set +e
  BOOTSTRAP_RESPONSE=$(mktemp) MAIL_HOSTNAME=mail.a.fr MAIL_DOMAIN=a.fr STALWART_RECOVERY_ADMIN=admin:x
  req=$(mktemp); stalwart_api() { cat >"$req"; }
  bootstrap_request
  jq -e ".[0][1].update.singleton | .defaultHostname == \"mail.a.fr\" and (has(\"serverHostname\") | not)
    and .tracer == {\"@type\":\"Log\",path:\"/var/log/stalwart/\",prefix:\"stalwart\",ansi:false,rotate:\"daily\",level:\"info\"}" "$req" >/dev/null'
# shellcheck disable=SC2016
t "listener http-proxy 1.0 : implicitTls" bash -c '
  source ./install.sh; set +e
  req=$(mktemp)
  stalwart_api() { local r; r=$(cat)
    case $r in
      *NetworkListener/query*) echo "{\"methodResponses\":[[\"q\",{\"ids\":[]},\"q\"]]}" ;;
      *) printf "%s" "$r" >"$req"; echo "{\"methodResponses\":[[\"s\",{\"created\":{\"l\":{\"id\":\"x\"}}},\"s\"]]}" ;;
    esac; }
  proxy_listener_ensure 2>/dev/null; [[ $? == 2 ]] || exit 1
  jq -e ".[0][1].create.l | .implicitTls == false and (has(\"tlsImplicit\") | not)" "$req" >/dev/null'
# shellcheck disable=SC2016
t "relais 1.0 : host au lieu de address" bash -c '
  source ./install.sh; set +e
  RELAY_HOST=smtp.a.fr RELAY_PORT=587 RELAY_USER=u RELAY_PASS=p
  req=$(mktemp); set_outbound() { :; }
  stalwart_api() { local r; r=$(cat)
    case $r in
      *MtaRoute/get*) echo "{\"methodResponses\":[[\"x:MtaRoute/get\",{\"list\":[]},\"g\"]]}" ;;
      *MtaRoute/set*) printf "%s" "$r" >"$req"; echo "{\"methodResponses\":[[\"x:MtaRoute/set\",{\"created\":{\"r\":{\"id\":\"r1\"}}},\"c\"]]}" ;;
    esac; }
  provision_relay 2>/dev/null || exit 1
  jq -e ".[0][1].create.r | .host == \"smtp.a.fr\" and (has(\"address\") | not)" "$req" >/dev/null'

# OAuth sur Stalwart 1.0 : scopes du client stalmail-web, nouveau contrat /api/auth
# shellcheck disable=SC2016
t "provision : OAuthClient créé avec les scopes mail et contacts" bash -c '
  source ./install.sh; set +e
  req=$(mktemp) MAIL_HOSTNAME=mail.a.fr WEBMAIL_PORT=443 MAIL_DOMAIN=a.fr ADMIN_EMAIL=zoe@a.fr ADMIN_EMAIL_PASSWORD=p TLS_MODE=internal STALWART_ADMIN=a:b
  ensure() { if [[ $1 == OAuthClient ]]; then cat >"$req"; else cat >/dev/null; fi; echo id1; }
  stalwart_api() { cat >/dev/null; echo "{\"methodResponses\":[[\"q\",{\"ids\":[]},\"q\"]]}"; }
  provision_tracer() { return 1; }; stalwart_hardening() { :; }; provision_relay() { :; }
  provision >/dev/null 2>&1
  jq -e ".scopes == {mail: true, contacts: true} and .clientId == \"stalmail-web\"" "$req" >/dev/null'
# shellcheck disable=SC2016
t "oauth_scopes_ensure : scope contacts manquant → mis à jour, rc 2" bash -c '
  source ./install.sh; set +e
  req=$(mktemp)
  stalwart_api() { local r; r=$(cat)
    case $r in
      *OAuthClient/get*) echo "{\"methodResponses\":[[\"g\",{\"list\":[{\"id\":\"c1\",\"clientId\":\"stalmail-web\",\"scopes\":{\"mail\":true}}]},\"g\"]]}" ;;
      *) printf "%s" "$r" >"$req"; echo "{\"methodResponses\":[[\"s\",{\"updated\":{\"c1\":null}},\"s\"]]}" ;;
    esac; }
  oauth_scopes_ensure 2>/dev/null; [[ $? == 2 ]] || exit 1
  jq -e ".[0][0] == \"x:OAuthClient/set\" and .[0][1].update.c1.scopes == {mail: true, contacts: true}" "$req" >/dev/null'
# shellcheck disable=SC2016
t "oauth_scopes_ensure : scopes complets → aucune écriture, rc 0" bash -c '
  source ./install.sh; set +e
  req=$(mktemp)
  stalwart_api() { local r; r=$(cat)
    case $r in
      *OAuthClient/get*) echo "{\"methodResponses\":[[\"g\",{\"list\":[{\"id\":\"c1\",\"clientId\":\"stalmail-web\",\"scopes\":{\"mail\":true,\"contacts\":true}}]},\"g\"]]}" ;;
      *) printf "%s" "$r" >"$req"; echo "{\"methodResponses\":[]}" ;;
    esac; }
  oauth_scopes_ensure 2>/dev/null; [[ $? == 0 && ! -s $req ]]'
# Faux /api/auth : renvoie location avec le state reçu (ou un autre si BAD_STATE), journalise les corps.
# shellcheck disable=SC2016
oauth_mock='
  source ./install.sh; set +e
  MAIL_HOSTNAME=mail.a.fr WEBMAIL_PORT=443 ADMIN_EMAIL=zoe@a.fr ADMIN_EMAIL_PASSWORD=p API_URL=http://x
  auth=$(mktemp) tok=$(mktemp)
  curl() { local url=${*: -1}
    case $url in
      */api/auth) cat >"$auth"; local s; s=$(jq -r .query "$auth" | tr "&" "\n" | sed -n "s/^state=//p")
        [[ -z ${BAD_STATE:-} ]] || s=autre
        printf "{\"type\":\"authenticated\",\"location\":\"https://mail.a.fr?code=K0d3&state=%s&iss=https%%3A%%2F%%2Fmail.a.fr%%3A8443\"}" "$s" ;;
      */auth/token) cat >"$tok"; printf 200 ;;
    esac; }'
# shellcheck disable=SC2016
t "oauth_login_ok : corps authCode 1.0, code lu dans location" bash -c "$oauth_mock"'
  oauth_login_ok || exit 1
  jq -e ".type == \"authCode\" and .accountName == \"zoe@a.fr\" and .accountSecret == \"p\" and .consent == true" "$auth" >/dev/null || exit 1
  q=$(jq -r .query "$auth")
  for p in client_id=stalmail-web response_type=code state= code_challenge_method=S256 \
      "scope=urn%3Aietf%3Aparams%3Aoauth%3Ascope%3Amail%20urn%3Aietf%3Aparams%3Aoauth%3Ascope%3Acontacts"; do
    [[ "&$q" == *"&$p"* ]] || { echo "    absent : $p"; exit 1; }
  done
  grep -q "code=K0d3&" "$tok"'
# shellcheck disable=SC2016
t "oauth_login_ok : state différent dans location → échec" bash -c "$oauth_mock"'
  BAD_STATE=1 oauth_login_ok && exit 1; [[ ! -s $tok ]]'
# shellcheck disable=SC2016
t "stalwart_api : notCreated d'un x:Action/set → rc 1 et extrait" bash -c '
  source ./install.sh; set +e
  API_URL=http://x API_AUTH=a:b
  curl() { cat >/dev/null; printf "%s\n200" "{\"methodResponses\":[[\"x:Action/set\",{\"notCreated\":{\"r\":{\"type\":\"validationFailed\"}}},\"r\"]]}"; }
  out=$(echo "[]" | stalwart_api 2>&1 >/dev/null); rc=$?
  [[ $rc == 1 && $out == *validationFailed* ]] || { echo "    rc=$rc sortie : $out"; exit 1; }'
# shellcheck disable=SC2016
t "stalwart_api : warnings d'un x:Action/set affichés, rc 0" bash -c '
  source ./install.sh; set +e
  API_URL=http://x API_AUTH=a:b
  fake_w="{\"DnsResolver: The configured DNS resolver cannot validate DNSSEC. DANE has been disabled.\":true,\"Pyzor: sans réseau\":true,\"Autre\":true}"
  curl() { cat >/dev/null; printf "%s\n200" "{\"methodResponses\":[[\"x:Action/set\",{\"created\":{\"r\":{\"id\":\"i\",\"warnings\":$fake_w}}},\"r\"]]}"; }
  out=$(echo "[]" | stalwart_api 2>&1 >/dev/null); rc=$?
  [[ $rc == 0 && $out == "Attention : Stalwart : Autre
Attention : Stalwart : DANE désactivé : le résolveur DNS ne valide pas DNSSEC
Attention : Stalwart : Pyzor: sans réseau" ]] || { printf "    rc=%s sortie :\n%s\n" "$rc" "$out"; exit 1; }'
# Review Focus 4 : mot de passe refusé par la règle de robustesse de Stalwart 1.0 (réponse réelle de la 1.0.1)
refused_env=$(mktemp -p "$WORKDIR")
ensure_refused() { # PROPRIÉTÉS DESCRIPTION → sortie de ensure Account (.env de test : refused_env)
  local fake_props=$1 fake_desc=$2
  printf "%s\n" "MAIL_DOMAIN='a.fr'" "ADMIN_EMAIL_PASSWORD='faible'" >"$refused_env"
  (ENV_FILE=$refused_env
   stalwart_api() { local r; r=$(cat)
     case $r in
       *Account/query*) echo '{"methodResponses":[["q",{"ids":[]},"q"]]}' ;;
       *) jq -cn --argjson p "$fake_props" --arg d "$fake_desc" \
            '{methodResponses: [["x:Account/set", {created: null, notCreated: {n: {type: "invalidProperties", description: $d, properties: $p}}}, "s"]]}' ;;
     esac; }
   ensure Account '{"name":"zoe"}' <<<'{"name":"zoe"}') 2>&1
}
t "ensure Account : mot de passe trop faible → consigne claire" eq "$(ensure_refused '["secret"]' 'Password is too weak.')" \
  "Erreur : mot de passe refusé par le serveur (Password is too weak.). Relancez ./install.sh : un mot de passe robuste sera généré (ou choisissez-en un plus long ou moins prévisible avec ADMIN_EMAIL_PASSWORD=… ./install.sh)"
# Une relance simple ne doit pas reprendre le mot de passe refusé : la clé quitte .env, les autres restent.
t "ensure Account : mot de passe refusé retiré de .env" eq "$(cat "$refused_env")" "MAIL_DOMAIN='a.fr'"
t "ensure Account : autre refus → .env intact" eq "$(ensure_refused '["email"]' 'Duplicate' >/dev/null; grep -c ADMIN_EMAIL_PASSWORD "$refused_env")" "1"
t "ensure Account : autre refus → description brute" eq "$(ensure_refused '["email"]' 'Duplicate')" \
  "Erreur : création impossible : Account (Duplicate)"
# dns_wait sur Stalwart 1.0 : Retry (transitoire, réessayé sans fin), Stalled, Failed
dns_wait_with() { # TÂCHES_JSON BEFORE → sortie puis rc
  local fake_tasks=$1
  (dns_tasks() { printf '%s\n' "$fake_tasks"; }; sleep() { :; }; dns_wait d "$2"; echo "rc=$?") 2>&1
}
task() { jq -cn --arg i "$1" --argjson s "$2" '{id: $i, domainId: "d", status: $s}'; }
t "dns_wait : nouvelle tâche en Retry (2e essai) → raison, rc 1" eq \
  "$(dns_wait_with "[$(task t1 '{"@type":"Retry","attemptNumber":2,"failureReason":"Cloudflare 403"}')]" '[]')" $'Cloudflare 403\nrc=1'
t "dns_wait : Retry au 1er essai → on attend encore (rc 3)" eq \
  "$(dns_wait_with "[$(task t1 '{"@type":"Retry","attemptNumber":1,"failureReason":"5xx"}')]" '[]')" "rc=3"
t "dns_wait : Stalled → rc 1" eq \
  "$(dns_wait_with "[$(task t1 '{"@type":"Stalled","failureReason":"bloquée"}')]" '[]' | tail -1)" "rc=1"
t "dns_wait : Stalled sans raison → « tâche bloquée par Stalwart »" eq \
  "$(dns_wait_with "[$(task t1 '{"@type":"Stalled"}')]" '[]')" $'tâche bloquée par Stalwart\nrc=1'
t "dns_wait : ancienne tâche en échec ignorée → succès" eq \
  "$(dns_wait_with "[$(task t0 '{"@type":"Retry","attemptNumber":9,"failureReason":"vieux"}')]" '["t0"]')" "rc=0"

# Version du produit (spec §10) : VERSION et web/package.json identiques (la release les vérifie contre le tag).
t "VERSION = version de web/package.json" eq "$(jq -r .version "$ROOT/web/package.json")" "$(cat "$ROOT/VERSION")"

# DNS automatique : analyse busybox nslookup (spec 2026-10-13 §6)
ns_txt=$'Server:\t\t172.31.253.53\nAddress:\t172.31.253.53:53\n\nexample.test\ttext = "v=spf1 include:_spf.google.com ~all"\nexample.test\ttext = "google-site-verification=abc"\n'
t "nslookup_values : TXT sans guillemets" eq "$(nslookup_values <<<"$ns_txt")" $'v=spf1 include:_spf.google.com ~all\ngoogle-site-verification=abc'
t "nslookup_values : MX" eq "$(nslookup_values <<<$'Server:\t\t1.2.3.4\nAddress:\t1.2.3.4:53\n\nexample.test\tmail exchanger = 10 mail.example.test\n')" "10 mail.example.test"
t "nslookup_values : NXDOMAIN → rien" eq "$(nslookup_values <<<$'Server:\t\t1.2.3.4\nAddress:\t1.2.3.4:53\n\n** server can\'t find nope.example.test: NXDOMAIN\n')" ""
t "nslookup_values : A (en-tête ignoré)" eq "$(nslookup_values <<<$'Server:\t\t172.21.0.2\nAddress:\t172.21.0.2:53\n\nName:\tmail.example.test\nAddress: 10.0.0.1\n')" "10.0.0.1"
t "in_domain : sous-domaine" in_domain mail.ex.fr ex.fr
t "in_domain : le domaine lui-même" in_domain ex.fr ex.fr
t "in_domain : hors domaine" eq "$(in_domain localhost ex.fr; echo $?)" 1
t "in_domain : suffixe sans point refusé" eq "$(in_domain mail.notex.fr ex.fr; echo $?)" 1
# Docker ou image indisponible : arrêt explicite, pas « serveur DNS injoignable »
# shellcheck disable=SC2317 # faux docker appelé via alpine_ready
t "dns_docker_ready : Docker absent → message dédié" grep -q "Docker" <<<"$( (docker() { return 1; }; dns_docker_ready) 2>&1)"
# shellcheck disable=SC2317 # faux docker appelé via alpine_ready
t "dns_docker_ready : image présente → ok" eq "$( (docker() { return 0; }; dns_docker_ready; echo rc=$?) 2>&1)" "rc=0"
t "txt_of_family : SPF parmi d'autres TXT" eq "$(printf '%s\n' google-site-verification=abc 'v=spf1 mx -all' | txt_of_family spf1)" "v=spf1 mx -all"
t "txt_of_family : DMARC, casse ignorée" eq "$(echo 'V=dmarc1; p=none' | txt_of_family DMARC1)" "V=dmarc1; p=none"
t "txt_of_family : spf10 n'est pas spf1" eq "$(echo 'v=spf10 x' | txt_of_family spf1)" ""
t "record_state : absent" eq "$(record_state "" "v=spf1 mx -all")" absent
t "record_state : identique (espaces)" eq "$(record_state "v=spf1  mx -all" "v=spf1 mx -all")" same
t "record_state : différent" eq "$(record_state "v=spf1 include:x ~all" "v=spf1 mx -all")" different
t "record_state : deux SPF = différent" eq "$(record_state $'v=spf1 mx -all\nv=spf1 a -all' "v=spf1 mx -all")" different
# Review Focus 2 : MX multiples, point final
t "mx_includes : le nôtre parmi plusieurs" eq "$(printf '%s\n' "10 mx.ailleurs.fr." "20 mail.ex.fr." | mx_includes mail.ex.fr; echo $?)" 0
t "mx_includes : ailleurs → refus" eq "$(echo "10 mx.ailleurs.fr" | mx_includes mail.ex.fr; echo $?)" 1
t "mx_includes : absent → refus" eq "$(printf '' | mx_includes mail.ex.fr; echo $?)" 1
t "mx_includes : casse ignorée" eq "$(echo "10 Mail.Ex.FR." | mx_includes mail.ex.fr; echo $?)" 0
t "dns_decide : absent → publish" eq "$(dns_decide SPF "" "v=spf1 mx -all" </dev/null)" publish
t "dns_decide : identique → publish" eq "$(dns_decide SPF "v=spf1 mx -all" "v=spf1 mx -all" </dev/null)" publish
t "dns_decide : différent sans terminal → keep" eq "$(dns_decide SPF "v=spf1 include:x ~all" "v=spf1 mx -all" </dev/null 2>/dev/null)" keep
t "dns_decide : STALMAIL_ASSUME_YES ne remplace pas" eq "$(STALMAIL_ASSUME_YES=1 dns_decide SPF "v=spf1 include:x ~all" "v=spf1 mx -all" </dev/null 2>/dev/null)" keep
# Review Focus 3 : apex identique, nom d'hôte différent
t "dns_decide : 2e paire différente → keep" eq "$(dns_decide SPF "v=spf1 mx -all" "v=spf1 mx -all" "v=spf1 ~all" "v=spf1 a -all" </dev/null 2>/dev/null)" keep
t "dns_decide : paire sans attendu ignorée" eq "$(dns_decide SPF "" "v=spf1 mx -all" "v=spf1 x" "" </dev/null)" publish
t "dns_decide : montre l'actuel et le futur" grep -qF "v=spf1 include:x ~all" <<<"$(dns_decide SPF "v=spf1 include:x ~all" "v=spf1 mx -all" </dev/null 2>&1 >/dev/null)"
t "dns_publish_list : tout" eq "$(dns_publish_list publish publish)" '{"dkim":true,"srv":true,"spf":true,"dmarc":true}'
t "dns_publish_list : SPF gardé → ni SPF ni DMARC" eq "$(dns_publish_list keep publish)" '{"dkim":true,"srv":true}'
t "dns_publish_list : DMARC gardé" eq "$(dns_publish_list publish keep)" '{"dkim":true,"srv":true,"spf":true}'

# dns_status_report (spec §5)
st() { dns_status_report <<<"$1" 2>&1; }
has() { grep -qF -- "$2" <<<"$1" || { printf '    absent : %s\n    dans : %s\n' "$2" "$1"; return 1; }; }
t "status DNS : manuel sans échéance" eq "$(st '{"mode":"Manual","server":null,"failed":[],"keys":[{"selector":"a","stage":"active","nextTransitionAt":null}]}')" \
  $'DNS : manuel\nRotation DKIM : aucune rotation prévue'
t "status DNS : automatique, prochaine rotation = la plus proche" eq "$(st '{"mode":"Automatic","server":"Cloudflare","failed":[],"keys":[{"selector":"a","stage":"active","nextTransitionAt":"2027-01-12T10:00:00Z"},{"selector":"b","stage":"active","nextTransitionAt":"2027-01-10T10:00:00Z"}]}')" \
  $'DNS : automatique (Cloudflare)\nRotation DKIM : prochaine le 2027-01-10'
t "status DNS : tâche en échec signalée" has "$(st '{"mode":"Automatic","server":"CF","failed":[{"type":"DnsManagement","reason":"jeton refusé"}],"keys":[]}')" \
  "Attention : tâche DnsManagement en échec : jeton refusé — relancez ./install.sh dns"
t "status DNS : manuel + échéance → alerte" has "$(st '{"mode":"Manual","server":null,"failed":[],"keys":[{"selector":"a","stage":"active","nextTransitionAt":"2027-01-12T10:00:00Z"}]}')" \
  "Attention : DNS manuel mais rotation DKIM programmée"
t "status DNS : échecs ignorés en manuel" eq "$(st '{"mode":"Manual","server":null,"failed":[{"type":"DnsManagement","reason":"x"}],"keys":[]}' | grep -c 'en échec')" 0
t "status DNS : clé pending signalée" has "$(st '{"mode":"Automatic","server":"CF","failed":[],"keys":[{"selector":"c","stage":"pending","nextTransitionAt":null}]}')" \
  "Attention : clé DKIM c : publication en attente"
t "status DNS : clé retiring listée" has "$(st '{"mode":"Automatic","server":"CF","failed":[],"keys":[{"selector":"d","stage":"retiring","nextTransitionAt":"2026-10-21T10:00:00Z"}]}')" \
  "Clé DKIM d : en retrait (fin le 2026-10-21)"

# 0.3 : MTA-STS et autoconfiguration (spec 2026-10-16)
t "nslookup_values : CNAME → cible" eq "$(nslookup_values <<<$'Server:\t\t1.2.3.4\nAddress:\t1.2.3.4:53\n\nmta-sts.ex.fr\tcanonical name = mail.ex.fr\nName:\tmail.ex.fr\nAddress: 10.0.0.1\n')" $'mail.ex.fr\n10.0.0.1'
t "points_here : IP" eq "$(echo 10.0.0.1 | points_here 10.0.0.1 mail.ex.fr; echo $?)" 0
t "points_here : CNAME vers l'hôte (casse, point)" eq "$(echo Mail.Ex.fr. | points_here 10.0.0.1 mail.ex.fr; echo $?)" 0
t "points_here : ailleurs" eq "$(printf '%s\n' ailleurs.net 192.0.2.1 | points_here 10.0.0.1 mail.ex.fr; echo $?)" 1
t "points_here : vide" eq "$(printf '' | points_here 10.0.0.1 mail.ex.fr; echo $?)" 1
t "points_here : IP inconnue, CNAME ok" eq "$(echo mail.ex.fr | points_here "" mail.ex.fr; echo $?)" 0
t "service_switch : tous les noms ici" eq "$(service_switch 443 10.0.0.1 mail.ex.fr mail.ex.fr 10.0.0.1)" on
t "service_switch : un nom ailleurs" eq "$(service_switch 443 10.0.0.1 mail.ex.fr mail.ex.fr 192.0.2.1)" off
t "service_switch : nom absent" eq "$(service_switch 443 10.0.0.1 mail.ex.fr "")" off
t "service_switch : port ≠ 443" eq "$(service_switch 8443 10.0.0.1 mail.ex.fr mail.ex.fr)" off
t "dns_service_list : tout" eq "$(dns_service_list publish 443 ok ok ok)" '{"tlsRpt":true,"mtaSts":true,"autoConfigLegacy":true,"autoDiscover":true}'
t "dns_service_list : port ≠ 443 → TLS-RPT seul" eq "$(dns_service_list publish 8443 ok ok ok)" '{"tlsRpt":true}'
t "dns_service_list : TLS-RPT gardé, autodiscover occupé" eq "$(dns_service_list keep 443 ok ok busy)" '{"mtaSts":true,"autoConfigLegacy":true}'
t "mta_sts_id" eq "$(echo 'v=STSv1; id=8430040749345519133' | mta_sts_id)" 8430040749345519133
zone03=$'mta-sts.ex.fr. IN CNAME mail.ex.fr.\n_mta-sts.ex.fr. IN TXT "v=STSv1; id=42"\n_smtp._tls.ex.fr. IN TXT "v=TLSRPTv1; rua=mailto:postmaster@ex.fr"\nua-auto-config.ex.fr. IN CNAME mail.ex.fr.\n_ua-auto-config.ex.fr. IN TXT "v=UAAC1; a=sha256; d=x"\nautoconfig.ex.fr. IN CNAME mail.ex.fr.\nautodiscover.ex.fr. IN CNAME mail.ex.fr.\n_imaps._tcp.ex.fr. IN SRV 0 1 993 mail.ex.fr.'
t "filter_dns_zone : MTA-STS, TLS-RPT, CNAME autoconfig ; ni PACC ni SRV" eq "$(filter_dns_zone <<<"$zone03" | awk '{ print $1, $2 }')" \
  $'mta-sts.ex.fr. CNAME\n_mta-sts.ex.fr. TXT\n_smtp._tls.ex.fr. TXT\nautoconfig.ex.fr. CNAME\nautodiscover.ex.fr. CNAME'

MAIL_DOMAIN=ex.fr # unit.sh tourne en set -u
sr() { services_report "$@" 2>&1; }
t "status services : port ≠ 443" eq "$(sr 8443 testing off 0 off 0 0 "" "")" "MTA-STS et autoconfiguration : indisponibles (webmail sur le port 8443, 443 requis)"
t "status services : tout actif et conforme" eq "$(sr 443 testing on 1 on 1 1 42 42)" $'MTA-STS : actif, mode testing\nAutoconfiguration : active'
t "status services : nom prêt mais non activé" has "$(sr 443 testing off 1 off 0 0 42 "")" "Attention : mta-sts.ex.fr désigne ce serveur mais n'est pas activé : relancez ./install.sh"
t "status services : inactif, nom absent" has "$(sr 443 testing off 0 off 0 0 42 "")" "MTA-STS : inactif (mta-sts.ex.fr ne désigne pas ce serveur)"
t "status services : politique non servie" has "$(sr 443 testing on 1 off 0 0 42 42)" "Attention : politique MTA-STS non servie en HTTPS"
t "status services : id publié différent" has "$(sr 443 enforce on 1 off 0 1 7 42)" "Attention : TXT _mta-sts (id 42) différent de celui de Stalwart (id 7)"

# Relecture finale : un A vers le serveur est gardé (un CNAME au même nom serait refusé par le fournisseur)
t "service_name_state : absent → publish" eq "$(service_name_state 10.0.0.1 mail.ex.fr "")" publish
t "service_name_state : CNAME vers l'hôte → publish" eq "$(service_name_state 10.0.0.1 mail.ex.fr $'mail.ex.fr\n10.0.0.1')" publish
t "service_name_state : A vers le serveur → keep" eq "$(service_name_state 10.0.0.1 mail.ex.fr 10.0.0.1)" keep
t "service_name_state : ailleurs → busy" eq "$(service_name_state 10.0.0.1 mail.ex.fr 192.0.2.1)" busy
# 0.3.2 : image alpine introuvable → services_sync avertit sans arrêter l'installation
out=$( (docker() { return 1; }; WEBMAIL_PORT=443 MAIL_DOMAIN=ex.fr services_sync; echo "rc=$?") 2>&1)
t "services_sync : Docker/image indisponible → pas d'arrêt" grep -q "rc=0" <<<"$out"
t "services_sync : Docker/image indisponible → avertissement" grep -q "Attention : MTA-STS et autoconfiguration" <<<"$out"
# 0.3.2 : service actif mais nom qui ne désigne plus le serveur
t "status services : MTA-STS actif, nom parti" has "$(sr 443 testing on 0 off 0 1 42 42)" "Attention : mta-sts.ex.fr ne désigne plus ce serveur"
t "status services : autoconfiguration active, noms partis" has "$(sr 443 testing off 0 on 0 0 42 "")" "Attention : autoconfig.ex.fr ou autodiscover.ex.fr ne désigne plus ce serveur"
# 0.3.3 : stalmail n'écoute qu'en IPv4 ; un AAAA restant sur le nom d'hôte est signalé
# shellcheck disable=SC2317 # faux curl appelé via resolve_aaaa
t "resolve_aaaa : lit les AAAA" eq "$( (curl() { echo '{"Answer":[{"type":5,"data":"x."},{"type":28,"data":"2a01::1"}]}'; }; resolve_aaaa mail.ex.fr) )" "2a01::1"
# shellcheck disable=SC2317
t "resolve_aaaa : aucun" eq "$( (curl() { echo '{"Status":0}'; }; resolve_aaaa mail.ex.fr) )" ""
# 0.3.4 : rechargement périodique des bannissements (contourne un bug de Stalwart), crontab idempotente
ct=$(mktemp); rm -f "$ct"
fake_crontab() { if [[ $1 == -l ]]; then cat "$ct" 2>/dev/null || { echo "no crontab for test" >&2; return 1; }; else cat >"$ct"; fi; }
cron_lines() { grep -c "stalmail-bans" "$ct"; }
(STALMAIL_DIR='/srv/mail x' STALMAIL_CRONTAB=fake_crontab cron_ensure >/dev/null 2>&1)
t "cron_ensure : ligne ajoutée" eq "$(cron_lines)" 1
(STALMAIL_DIR='/srv/mail x' STALMAIL_CRONTAB=fake_crontab cron_ensure >/dev/null 2>&1)
t "cron_ensure : pas de doublon" eq "$(cron_lines)" 1
t "cron_ensure : chemin avec espace protégé, toutes les 5 min" grep -qF "*/5 * * * * cd '/srv/mail x' && PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin ./install.sh bans" "$ct"
printf '0 3 * * * echo autre\n' >"$ct"
(STALMAIL_DIR=/srv/y STALMAIL_CRONTAB=fake_crontab cron_ensure >/dev/null 2>&1)
t "cron_ensure : lignes existantes conservées" grep -q "echo autre" "$ct"
t "cron_ensure : ligne du dossier ajoutée" grep -q "/srv/y" "$ct"
out=$( (STALMAIL_DIR=/srv/z STALMAIL_CRONTAB=/nonexistent/crontab cron_ensure; echo "rc=$?") 2>&1)
t "cron_ensure : crontab absente → pas d'arrêt" grep -q "rc=0" <<<"$out"
t "cron_ensure : crontab absente → avertissement" grep -q "Attention : .*crontab" <<<"$out"
# Relecture PR 29 : un échec de « crontab -l » autre que « pas de crontab » ne doit jamais écraser la crontab.
printf 'ligne précieuse\n' >"$ct"
broken_crontab() { if [[ $1 == -l ]]; then echo "crontab: permission denied" >&2; return 1; else cat >"$ct"; fi; }
out=$( (STALMAIL_DIR=/srv/w STALMAIL_CRONTAB=broken_crontab cron_ensure; echo "rc=$?") 2>&1)
t "cron_ensure : lecture en échec → crontab intacte" grep -qx "ligne précieuse" "$ct"
t "cron_ensure : lecture en échec → avertissement" grep -q "Attention : .*crontab" <<<"$out"
none_crontab() { if [[ $1 == -l ]]; then echo "no crontab for super" >&2; return 1; else cat >"$ct"; fi; }
(STALMAIL_DIR=/srv/n STALMAIL_CRONTAB=none_crontab cron_ensure >/dev/null 2>&1)
t "cron_ensure : « no crontab » → crontab créée" grep -q "stalmail-bans /srv/n" "$ct"
rm -f "$ct"
(STALMAIL_DIR='/srv/50%' STALMAIL_CRONTAB=fake_crontab cron_ensure >/dev/null 2>&1)
t "cron_ensure : % échappé (spécial pour cron)" grep -qF "cd '/srv/50\%'" "$ct"
rm -f "$ct"
sd=$(mktemp -d); printf 'pas une date\n' >"$sd/.bans-state"
out=$( (STALMAIL_DIR=$sd; stalwart_api() { return 1; }; bans_status; echo "rc=$?") 2>&1)
t "bans_status : état corrompu → avertissement, pas d'arrêt" grep -q "rc=0" <<<"$out"
t "bans_status : état corrompu signalé" grep -q "Attention : bannissements" <<<"$out"
rm -rf "$sd"
many=$(jq -cn '[range(0; 40) | {address: "10.0.0.\(. % 20)", expiresAt: null}]')
out=$( (STALMAIL_DIR=$(mktemp -d); stalwart_api() { jq -cn --argjson l "$many" '{methodResponses: [["x:BlockedIp/get", {list: $l}, "b"]]}'; }; set -eo pipefail; bans_status; echo "rc=$?") 2>&1)
t "bans_status : nombreux récidivistes → pas d'arrêt (SIGPIPE)" grep -q "rc=0" <<<"$out"
t "bans_status : cinq récidivistes au plus" test "$(grep -c "bannie plusieurs fois" <<<"$out")" = 5
t "recidivists : adresses bannies au moins deux fois" eq "$(recidivists <<<'[{"address":"1.2.3.4"},{"address":"5.6.7.8"},{"address":"1.2.3.4"},{"address":"9.9.9.9"},{"address":"9.9.9.9"},{"address":"9.9.9.9"}]')" $'9.9.9.9 (3)\n1.2.3.4 (2)'
echo "# $PASS ok, $FAIL échec(s)"
((FAIL == 0))
