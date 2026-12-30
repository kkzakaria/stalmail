#!/usr/bin/env bash
# Tests des fonctions pures d'install.sh. Usage : bash tests/unit.sh
# shellcheck disable=SC2329,SC2016  # fausses commandes (curl, docker…) appelées indirectement par la fonction testée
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
  "$(printf 'services:\n  t:\n    image: alpine:3.25@sha256:69447917796609cfd4bc55d0e4989e311549510ca3c5ee4eb768e25dce5f78bc\n    environment:\n      P: ${RELAY_PASS}\n' >"$tmpd/c.yml"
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
t "chemin : 1.0.0 → 1.1.0 direct" eq "$(upgrade_path 1.0.0 1.1.0 <upgrade-stops | paste -sd' ')" "1.1.0"
t "chemin : 0.4.2 → 1.1.0 passe par 1.0.0" eq "$(upgrade_path 0.4.2 1.1.0 <upgrade-stops | paste -sd' ')" "1.0.0 1.1.0"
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
t "refus : changement de majeure" eq "$(upgrade_refusal_msg v1.0.1 v2.0.0)" \
  "Stalwart v1.0.1 → v2.0.0 change de version majeure : ./install.sh upgrade ne s'en charge pas, suivez la migration décrite dans le CHANGELOG de la version cible"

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
  compose() { [[ $1 == ps ]] && { echo id; return; }; echo "compose $*" >>"$calls"; }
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
  compose() { [[ $1 == ps ]] && { echo id; return; }; echo "compose $*" >>"$calls"; if [[ $1 == start && ! -e $flag ]]; then : >"$flag"; kill -INT "$BASHPID"; sleep 1; fi; }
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
  compose() { [[ $1 == ps ]] && { echo id; return; }; echo "compose $*" >>"$calls"; if [[ $1 == stop ]]; then kill -INT "$BASHPID"; fi; }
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
  old_volumes_cleanup() { :; }; v1_served() { echo non; }; health_check_on_disk() { :; }; confirm() { :; }; wait_http() { :; }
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

# 1.0.0 → 1.1.0 : le client OAuth n'a pas encore le scope calendars que demande le contrôle de santé de la version cible.
# shellcheck disable=SC2016
t "cmd_post_upgrade : réglages de Stalwart avant le contrôle de santé" bash -c '
  source ./install.sh; set +e
  calls=$(mktemp)
  API_URL=http://x STALWART_ADMIN=a:b
  load_env() { :; }; wait_http() { :; }; relay_ok() { :; }; cron_cleanup() { :; }
  stalwart_hardening() { echo hardening >>"$calls"; }; health_check() { echo health >>"$calls"; }
  cmd_post_upgrade || exit 1
  [[ $(paste -sd" " "$calls") == "hardening health" ]]'
# shellcheck disable=SC2016
t "retour arrière : santé jugée par le install.sh restauré" bash -c '
  source ./install.sh; set +e
  archive=backups/x.tar.gz prev_ref=main cur=1.0.0
  compose() { :; }; git() { :; }; restore_backup() { :; }
  health_check() { return 1; }; health_check_on_disk() { :; }
  out=$( ( rollback_upgrade ) 2>&1 )
  [[ $out == *"version 1.0.0 restaurée"* ]]'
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
  old_volumes_cleanup() { :; }; v1_served() { echo non; }; load_env() { STALMAIL_VERSION=1.0.0; }; stalwart_guard() { :; }; health_check_on_disk() { echo santé; }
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

# AcmeProvider (Stalwart 1.2.4) : contact = adresse nue, description présente ; raison du refus affichée
# shellcheck disable=SC2016
t "provision_acme : contact sans mailto:, description présente" bash -c '
  source ./install.sh; set +e
  ADMIN_EMAIL=moi@a.fr ACME_DIRECTORY=https://acme.test/dir MAIL_HOSTNAME=mail.a.fr
  req=$(mktemp)
  stalwart_api() { local r; r=$(cat)
    case $r in
      *AcmeProvider/get*) echo "{\"methodResponses\":[[\"g\",{\"list\":[]},\"g\"]]}" ;;
      *AcmeProvider/set*) printf "%s" "$r" >"$req"; echo "{\"methodResponses\":[[\"s\",{\"created\":{\"a\":{\"id\":\"p1\"}}},\"s\"]]}" ;;
      *Domain/get*) echo "{\"methodResponses\":[[\"g\",{\"list\":[{\"certificateManagement\":{\"@type\":\"Automatic\"}}]},\"g\"]]}" ;;
    esac; }
  provision_acme d1 2>/dev/null
  jq -e ".[0][1].create.a | .contact == {\"moi@a.fr\": true} and .description == \"Let'"'"'s Encrypt\"" "$req" >/dev/null'
# shellcheck disable=SC2016
t "provision_acme : notCreated → raison de Stalwart dans le message" bash -c '
  source ./install.sh; set +e
  ADMIN_EMAIL=moi@a.fr ACME_DIRECTORY=https://acme.test/dir
  stalwart_api() { local r; r=$(cat)
    case $r in
      *AcmeProvider/get*) echo "{\"methodResponses\":[[\"g\",{\"list\":[]},\"g\"]]}" ;;
      *AcmeProvider/set*) echo "{\"methodResponses\":[[\"s\",{\"notCreated\":{\"a\":{\"type\":\"invalidPatch\",\"description\":\"Invalid email address\"}}},\"s\"]]}" ;;
    esac; }
  out=$( (provision_acme d1) 2>&1 ); rc=$?
  [[ $rc != 0 && $out == *"création impossible : AcmeProvider (Invalid email address)"* ]]'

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
  jq -e ".[0][1].create.r | .host == \"smtp.a.fr\" and (has(\"address\") | not) and (has(\"authUsername\") | not) and (has(\"authSecret\") | not)
    and .auth == {\"@type\":\"Basic\", username:\"u\", secret:{\"@type\":\"Value\", secret:\"p\"}}" "$req" >/dev/null'
# shellcheck disable=SC2016
t "relais 1.2 : sans utilisateur → auth None" bash -c '
  source ./install.sh; set +e
  RELAY_HOST=smtp.a.fr RELAY_PORT=587 RELAY_USER= RELAY_PASS=
  req=$(mktemp); set_outbound() { :; }
  stalwart_api() { local r; r=$(cat)
    case $r in
      *MtaRoute/get*) echo "{\"methodResponses\":[[\"x:MtaRoute/get\",{\"list\":[]},\"g\"]]}" ;;
      *MtaRoute/set*) printf "%s" "$r" >"$req"; echo "{\"methodResponses\":[[\"x:MtaRoute/set\",{\"created\":{\"r\":{\"id\":\"r1\"}}},\"c\"]]}" ;;
    esac; }
  provision_relay 2>/dev/null || exit 1
  jq -e ".[0][1].create.r | .auth == {\"@type\":\"None\"} and (has(\"authUsername\") | not)" "$req" >/dev/null'

# OAuth sur Stalwart 1.0 : scopes du client stalmail-web, nouveau contrat /api/auth
# shellcheck disable=SC2016
t "provision : OAuthClient créé avec les scopes mail, contacts et calendars" bash -c '
  source ./install.sh; set +e
  req=$(mktemp) MAIL_HOSTNAME=mail.a.fr WEBMAIL_PORT=443 MAIL_DOMAIN=a.fr ADMIN_EMAIL=zoe@a.fr ADMIN_EMAIL_PASSWORD=p TLS_MODE=internal STALWART_ADMIN=a:b
  ensure() { if [[ $1 == OAuthClient ]]; then cat >"$req"; else cat >/dev/null; fi; echo id1; }
  stalwart_api() { cat >/dev/null; echo "{\"methodResponses\":[[\"q\",{\"ids\":[]},\"q\"]]}"; }
  provision_tracer() { return 1; }; stalwart_hardening() { :; }; provision_relay() { :; }
  provision >/dev/null 2>&1
  jq -e ".scopes == {mail: true, contacts: true, calendars: true} and .clientId == \"stalmail-web\"" "$req" >/dev/null'
# shellcheck disable=SC2016
t "oauth_scopes_ensure : scope calendars manquant → mis à jour, rc 2" bash -c '
  source ./install.sh; set +e
  req=$(mktemp)
  stalwart_api() { local r; r=$(cat)
    case $r in
      *OAuthClient/get*) echo "{\"methodResponses\":[[\"g\",{\"list\":[{\"id\":\"c1\",\"clientId\":\"stalmail-web\",\"scopes\":{\"mail\":true,\"contacts\":true}}]},\"g\"]]}" ;;
      *) printf "%s" "$r" >"$req"; echo "{\"methodResponses\":[[\"s\",{\"updated\":{\"c1\":null}},\"s\"]]}" ;;
    esac; }
  oauth_scopes_ensure 2>/dev/null; [[ $? == 2 ]] || exit 1
  jq -e ".[0][0] == \"x:OAuthClient/set\" and .[0][1].update.c1.scopes == {mail: true, contacts: true, calendars: true}" "$req" >/dev/null'
# shellcheck disable=SC2016
t "oauth_scopes_ensure : scopes complets → aucune écriture, rc 0" bash -c '
  source ./install.sh; set +e
  req=$(mktemp)
  stalwart_api() { local r; r=$(cat)
    case $r in
      *OAuthClient/get*) echo "{\"methodResponses\":[[\"g\",{\"list\":[{\"id\":\"c1\",\"clientId\":\"stalmail-web\",\"scopes\":{\"mail\":true,\"contacts\":true,\"calendars\":true}}]},\"g\"]]}" ;;
      *) printf "%s" "$r" >"$req"; echo "{\"methodResponses\":[]}" ;;
    esac; }
  oauth_scopes_ensure 2>/dev/null; [[ $? == 0 && ! -s $req ]]'
# account_locale_ensure : comptes User en en-US (défaut de Stalwart) ou sans langue → fr-FR ; autres langues et groupes gardés.
# Faux stalwart_api : x:Account/get renvoie $ACCTS ; x:Account/set journalisé, updated = $UPDATED (défaut : toutes les clés).
# shellcheck disable=SC2016
locale_mock='
  source ./install.sh; set +e
  req=$(mktemp)
  stalwart_api() { local r; r=$(cat)
    case $r in
      *Account/set*) printf "%s\n" "$r" >>"$req"
        jq -c --argjson u "${UPDATED:-null}" "{methodResponses: [[\"s\", {updated: (\$u // (.[0][1].update | map_values(null)))}, \"s\"]]}" <<<"$r" ;;
      *) jq -cn --argjson l "$ACCTS" "{methodResponses: [[\"q\", {ids: [\$l[].id]}, \"q\"], [\"g\", {list: \$l}, \"g\"]]}" ;;
    esac; }'
# shellcheck disable=SC2016
t "account_locale_ensure : en-US et sans langue → fr-FR, rc 2" bash -c "$locale_mock"'
  ACCTS="[{\"id\":\"u1\",\"@type\":\"User\",\"locale\":\"en-US\"},{\"id\":\"u2\",\"@type\":\"User\"},
    {\"id\":\"u3\",\"@type\":\"User\",\"locale\":\"de-DE\"},{\"id\":\"g1\",\"@type\":\"Group\"}]"
  account_locale_ensure 2>/dev/null; [[ $? == 2 ]] || exit 1
  [[ $(wc -l <"$req") == 1 ]] || exit 1
  jq -e ".[0][0] == \"x:Account/set\" and .[0][1].update == {u1: {locale: \"fr-FR\"}, u2: {locale: \"fr-FR\"}}" "$req" >/dev/null'
# shellcheck disable=SC2016
t "account_locale_ensure : tous en fr-FR → aucune écriture, rc 0" bash -c "$locale_mock"'
  ACCTS="[{\"id\":\"u1\",\"@type\":\"User\",\"locale\":\"fr-FR\"}]"
  account_locale_ensure 2>/dev/null; [[ $? == 0 && ! -s $req ]]'
# shellcheck disable=SC2016
t "account_locale_ensure : écriture partielle → rc 1" bash -c "$locale_mock"'
  ACCTS="[{\"id\":\"u1\",\"@type\":\"User\",\"locale\":\"en-US\"},{\"id\":\"u2\",\"@type\":\"User\",\"locale\":null}]"
  UPDATED="{\"u2\":null}" account_locale_ensure 2>/dev/null; [[ $? == 1 ]]'
# shellcheck disable=SC2016
t "stalwart_hardening : langue des comptes impossible → warn, rc 1" bash -c '
  source ./install.sh; set +e
  proxy_listener_ensure() { :; }; ban_periods_ensure() { :; }; log_tracer_ensure() { :; }; oauth_scopes_ensure() { :; }
  account_locale_ensure() { return 1; }; sieve_limits_ensure() { :; }
  out=$(stalwart_hardening 2>&1); rc=$?
  [[ $rc == 1 && $out == *"réglage impossible : langue des comptes"* ]]'
# calendar_pages_ensure : pages publiques de rendez-vous et de sondage désactivées (champ absent = vrai, défaut de Stalwart 1.3).
# Faux stalwart_api : x:CalendarScheduling/get renvoie $CUR (objet JSON) ; /set journalisé dans $req.
# shellcheck disable=SC2016
pages_mock='
  source ./install.sh; set +e
  req=$(mktemp)
  stalwart_api() { local r; r=$(cat)
    case $r in
      *CalendarScheduling/get*) [[ -z ${GET_FAIL:-} ]] || return 1
        jq -cn --argjson c "${CUR:-{\}}" "{methodResponses: [[\"g\", {list: [{id: \"singleton\"} + \$c]}, \"g\"]]}" ;;
      *) printf "%s" "$r" >"$req"; echo "{\"methodResponses\":[[\"s\",{\"updated\":${UPDATED-{\"singleton\":null\}}},\"s\"]]}" ;;
    esac; }'
# shellcheck disable=SC2016
t "calendar_pages_ensure : aucun des deux champs (Stalwart < 1.3) → rc 0, aucune écriture" bash -c "$pages_mock"'
  calendar_pages_ensure 2>/dev/null; [[ $? == 0 && ! -s $req ]]'
# shellcheck disable=SC2016
t "calendar_pages_ensure : seul pollEnable présent → les deux posés à false, rc 2" bash -c "$pages_mock"'
  CUR="{\"pollEnable\":true}" calendar_pages_ensure 2>/dev/null; [[ $? == 2 ]] || exit 1
  jq -e ".[0][0] == \"x:CalendarScheduling/set\" and .[0][1].update == {singleton: {bookingEnable: false, pollEnable: false}}" "$req" >/dev/null'
# shellcheck disable=SC2016
t "calendar_pages_ensure : bookingEnable déjà false → seul pollEnable écrit" bash -c "$pages_mock"'
  CUR="{\"bookingEnable\":false}" calendar_pages_ensure 2>/dev/null; [[ $? == 2 ]] || exit 1
  jq -e ".[0][1].update.singleton == {pollEnable: false}" "$req" >/dev/null'
# shellcheck disable=SC2016
t "calendar_pages_ensure : déjà réglé → aucune écriture, rc 0" bash -c "$pages_mock"'
  CUR="{\"bookingEnable\":false,\"pollEnable\":false}" calendar_pages_ensure 2>/dev/null; [[ $? == 0 && ! -s $req ]]'
# shellcheck disable=SC2016
t "calendar_pages_ensure : écriture refusée → rc 1" bash -c "$pages_mock"'
  CUR="{\"pollEnable\":true}" UPDATED={} calendar_pages_ensure 2>/dev/null; [[ $? == 1 ]]'
# shellcheck disable=SC2016
t "calendar_pages_ensure : lecture impossible → rc 1, aucune écriture" bash -c "$pages_mock"'
  GET_FAIL=1 calendar_pages_ensure 2>/dev/null; [[ $? == 1 && ! -s $req ]]'
# shellcheck disable=SC2016
t "stalwart_hardening : pages publiques impossibles → warn, rc 1 ; posées → rechargement" bash -c '
  source ./install.sh; set +e
  proxy_listener_ensure() { :; }; ban_periods_ensure() { :; }; log_tracer_ensure() { :; }; oauth_scopes_ensure() { :; }
  account_locale_ensure() { :; }; sieve_limits_ensure() { :; }; calendar_pages_ensure() { return 1; }
  out=$(stalwart_hardening 2>&1); rc=$?
  [[ $rc == 1 && $out == *"réglage impossible : pages publiques de rendez-vous et de sondage"* ]] || exit 1
  calls=$(mktemp); calendar_pages_ensure() { return 2; }; stalwart_api() { cat >>"$calls"; }
  stalwart_hardening >/dev/null 2>&1 && grep -q ReloadSettings "$calls"'
t "install.sh n'écrit plus httpRsvpUrl" bash -c '! grep -q httpRsvpUrl install.sh'
# sieve_limits_ensure : plafond de transferts Sieve relevé (maxRedirects >= 5, maxOutMessages >= 10), jamais abaissé.
# Faux stalwart_api : x:SieveUserInterpreter/get renvoie $CUR (objet JSON, champs absents = défauts) ; /set journalisé.
# shellcheck disable=SC2016
sieve_mock='
  source ./install.sh; set +e
  req=$(mktemp)
  stalwart_api() { local r; r=$(cat)
    case $r in
      *SieveUserInterpreter/get*) [[ -z ${GET_FAIL:-} ]] || return 1
        jq -cn --argjson c "${CUR:-{\}}" "{methodResponses: [[\"g\", {list: [{id: \"singleton\"} + \$c]}, \"g\"]]}" ;;
      *) printf "%s" "$r" >"$req"; echo "{\"methodResponses\":[[\"s\",{\"updated\":${UPDATED-{\"singleton\":null\}}},\"s\"]]}" ;;
    esac; }'
# shellcheck disable=SC2016
t "sieve_limits_ensure : défauts (champs absents) → relevés, rc 2" bash -c "$sieve_mock"'
  sieve_limits_ensure 2>/dev/null; [[ $? == 2 ]] || exit 1
  jq -e ".[0][0] == \"x:SieveUserInterpreter/set\" and .[0][1].update == {singleton: {maxRedirects: 5, maxOutMessages: 10}}" "$req" >/dev/null'
# shellcheck disable=SC2016
t "sieve_limits_ensure : 1 / 3 explicites → relevés, rc 2" bash -c "$sieve_mock"'
  CUR="{\"maxRedirects\":1,\"maxOutMessages\":3}" sieve_limits_ensure 2>/dev/null; [[ $? == 2 ]] || exit 1
  jq -e ".[0][1].update == {singleton: {maxRedirects: 5, maxOutMessages: 10}}" "$req" >/dev/null'
# shellcheck disable=SC2016
t "sieve_limits_ensure : maxRedirects 8 gardé, seul maxOutMessages relevé, rc 2" bash -c "$sieve_mock"'
  CUR="{\"maxRedirects\":8,\"maxOutMessages\":3}" sieve_limits_ensure 2>/dev/null; [[ $? == 2 ]] || exit 1
  jq -e ".[0][1].update == {singleton: {maxOutMessages: 10}}" "$req" >/dev/null'
# shellcheck disable=SC2016
t "sieve_limits_ensure : 5 / 10 ou plus → aucune écriture, rc 0" bash -c "$sieve_mock"'
  CUR="{\"maxRedirects\":5,\"maxOutMessages\":10}" sieve_limits_ensure 2>/dev/null; [[ $? == 0 && ! -s $req ]] || exit 1
  CUR="{\"maxRedirects\":9,\"maxOutMessages\":50}" sieve_limits_ensure 2>/dev/null; [[ $? == 0 && ! -s $req ]]'
# shellcheck disable=SC2016
t "sieve_limits_ensure : écriture refusée → rc 1" bash -c "$sieve_mock"'
  UPDATED={} sieve_limits_ensure 2>/dev/null; [[ $? == 1 ]]'
# shellcheck disable=SC2016
t "sieve_limits_ensure : lecture en erreur → rc 1, aucune écriture" bash -c "$sieve_mock"'
  GET_FAIL=1 sieve_limits_ensure 2>/dev/null; [[ $? == 1 && ! -s $req ]]'
# shellcheck disable=SC2016
t "stalwart_hardening : plafond de transferts impossible → warn, rc 1 ; relevé → rechargement" bash -c '
  source ./install.sh; set +e
  proxy_listener_ensure() { :; }; ban_periods_ensure() { :; }; log_tracer_ensure() { :; }; oauth_scopes_ensure() { :; }
  account_locale_ensure() { :; }; calendar_pages_ensure() { :; }; sieve_limits_ensure() { return 1; }
  out=$(stalwart_hardening 2>&1); rc=$?
  [[ $rc == 1 && $out == *"réglage impossible : plafond de transferts"* ]] || exit 1
  calls=$(mktemp); sieve_limits_ensure() { return 2; }; stalwart_api() { cat >>"$calls"; }
  stalwart_hardening >/dev/null 2>&1 && grep -q ReloadSettings "$calls"'
# Étape 1.0.0 → 1.1.0 d'un chemin 0.4.x → latest (STALMAIL_HEALTH_CHECKED vide) : santé jugée par le install.sh en service.
# shellcheck disable=SC2016
t "apply-upgrade : santé de départ jugée par le install.sh sur le disque" bash -c '
  source ./install.sh; set +e
  load_env() { :; }; migration_interrupted_check() { :; }; stalwart_guard() { :; }; stalwart_migrates() { return 1; }
  git() { case $1 in rev-parse) echo abc ;; symbolic-ref) echo main ;; *) return 1 ;; esac; }
  stalwart_of() { :; }; v1_served() { echo non; }
  health_check() { return 1; }; health_check_on_disk() { echo on-disk; }
  out=$( (STALMAIL_HEALTH_CHECKED= cmd_apply_upgrade 1.0.0 1.1.0) 2>&1)
  [[ $out == *on-disk* && $out != *"ne passe pas le contrôle de santé"* ]]'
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
      "scope=urn%3Aietf%3Aparams%3Aoauth%3Ascope%3Amail%20urn%3Aietf%3Aparams%3Aoauth%3Ascope%3Acontacts%20urn%3Aietf%3Aparams%3Aoauth%3Ascope%3Acalendars"; do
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
t "status DNS : tâche en nouvel essai → Stalwart réessaie, avec la raison" has "$(st '{"mode":"Automatic","server":"CF","failed":[{"type":"DnsManagement","state":"Retry","reason":"délai dépassé"}],"keys":[]}')" \
  "Attention : tâche DnsManagement : Stalwart réessaie (délai dépassé) — si cela dure, vérifiez le serveur DNS puis relancez ./install.sh dns"
# shellcheck disable=SC2016
t "status DNS : nouvel essai sans raison → jamais « null », jamais « en échec »" bash -c '[[ $1 == *"tâche DnsManagement : Stalwart réessaie — si cela dure"* && $1 != *null* && $1 != *"en échec"* ]]' _ "$(st '{"mode":"Automatic","server":"CF","failed":[{"type":"DnsManagement","state":"Retry","reason":null}],"keys":[]}')"
t "status DNS : échec sans raison → raison inconnue" has "$(st '{"mode":"Automatic","server":"CF","failed":[{"type":"DkimManagement","state":"Stalled","reason":null}],"keys":[]}')" \
  "Attention : tâche DkimManagement en échec : raison inconnue — relancez ./install.sh dns"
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
# 1.0.0 : le rechargement périodique des bannissements disparaît (bug corrigé en Stalwart 1.0.1) ; cron_cleanup retire l'ancienne ligne
ct=$(mktemp); calls=$(mktemp)
fake_crontab() { if [[ $1 == -l ]]; then cat "$ct"; else echo w >>"$calls"; cat >"$ct"; fi; }
sd=$(mktemp -d); touch "$sd/.bans-state" "$sd/.bans.lock"
printf '0 3 * * * echo autre\n*/5 * * * * cd /srv/y && ./install.sh bans >/dev/null 2>&1 # stalmail-bans /srv/y\n*/5 * * * * cd /srv/z && ./install.sh bans # stalmail-bans /srv/z\n' >"$ct"
(STALMAIL_DIR=/srv/y STALMAIL_CRONTAB=fake_crontab cron_cleanup >/dev/null 2>&1)
# shellcheck disable=SC2016
t "cron_cleanup : ligne du dossier retirée" bash -c '! grep -q "stalmail-bans /srv/y" "$1"' _ "$ct"
t "cron_cleanup : lignes étrangères conservées" grep -q "echo autre" "$ct"
t "cron_cleanup : ligne d'un autre dossier conservée" grep -q "stalmail-bans /srv/z" "$ct"
printf '0 3 * * * echo autre\n' >"$ct"; : >"$calls"
(STALMAIL_DIR=/srv/y STALMAIL_CRONTAB=fake_crontab cron_cleanup >/dev/null 2>&1)
t "cron_cleanup : ligne absente → crontab - jamais appelé" test ! -s "$calls"
printf 'ligne précieuse\n*/5 * * * * x # stalmail-bans /srv/w\n' >"$ct"
broken_crontab() { if [[ $1 == -l ]]; then echo "crontab: permission denied" >&2; return 1; else echo w >>"$calls"; cat >"$ct"; fi; }
out=$( (STALMAIL_DIR=/srv/w STALMAIL_CRONTAB=broken_crontab cron_cleanup; echo "rc=$?") 2>&1)
t "cron_cleanup : lecture en échec → rien écrit" test ! -s "$calls"
t "cron_cleanup : lecture en échec → pas d'arrêt" grep -q "rc=0" <<<"$out"
t "cron_cleanup : lecture en échec → avertissement" grep -q "Attention : .*crontab" <<<"$out"
none_crontab() { if [[ $1 == -l ]]; then echo "no crontab for super" >&2; return 1; else echo w >>"$calls"; fi; }
out=$( (STALMAIL_DIR=/srv/n STALMAIL_CRONTAB=none_crontab cron_cleanup; echo "rc=$?") 2>&1)
# shellcheck disable=SC2016
t "cron_cleanup : « no crontab » → rien à faire, sans avertissement" bash -c 'grep -q rc=0 <<<"$1" && ! grep -q Attention <<<"$1" && test ! -s "$2"' _ "$out" "$calls"
out=$( (STALMAIL_DIR=/srv/n STALMAIL_CRONTAB=/nonexistent/crontab cron_cleanup; echo "rc=$?") 2>&1)
t "cron_cleanup : crontab absente → pas d'arrêt" grep -q "rc=0" <<<"$out"
(STALMAIL_DIR=$sd STALMAIL_CRONTAB=none_crontab cron_cleanup >/dev/null 2>&1)
t "cron_cleanup : .bans-state et .bans.lock supprimés" test ! -e "$sd/.bans-state" -a ! -e "$sd/.bans.lock"
rm -rf "$sd" "$ct" "$calls"
many=$(jq -cn '[range(0; 40) | {address: "10.0.0.\(. % 20)", expiresAt: null}]')
out=$( (STALMAIL_DIR=$(mktemp -d); stalwart_api() { jq -cn --argjson l "$many" '{methodResponses: [["x:BlockedIp/get", {list: $l}, "b"]]}'; }; set -eo pipefail; bans_status; echo "rc=$?") 2>&1)
t "bans_status : nombreux récidivistes → pas d'arrêt (SIGPIPE)" grep -q "rc=0" <<<"$out"
t "bans_status : cinq récidivistes au plus" test "$(grep -c "bannie plusieurs fois" <<<"$out")" = 5
t "recidivists : adresses bannies au moins deux fois" eq "$(recidivists <<<'[{"address":"1.2.3.4"},{"address":"5.6.7.8"},{"address":"1.2.3.4"},{"address":"9.9.9.9"},{"address":"9.9.9.9"},{"address":"9.9.9.9"}]')" $'9.9.9.9 (3)\n1.2.3.4 (2)'
# ---------- 1.0.0 : migration Stalwart 0.16.27 → 1.0 ----------
t "migration : v0.16.27 → v1.0.1 admise" stalwart_step_allowed v0.16.27 v1.0.1
t "migration : v0.16.27 → v1.0.2 admise" stalwart_step_allowed v0.16.27 v1.0.2
t "migration : v0.16.27 → v1.0.9 admise" stalwart_step_allowed v0.16.27 v1.0.9
t "migration : v0.16.26 → v1.0.1 refusée" eq "$(stalwart_step_allowed v0.16.26 v1.0.1; echo $?)" 1
t "migration : v0.16.27 → v1.1.0 refusée" eq "$(stalwart_step_allowed v0.16.27 v1.1.0; echo $?)" 1
t "migration : v1.0.1 → v0.16.27 refusée" eq "$(stalwart_step_allowed v1.0.1 v0.16.27; echo $?)" 1
t "migration : v1.0.1 → v2.0.0 refusée" eq "$(stalwart_step_allowed v1.0.1 v2.0.0; echo $?)" 1
t "1.0 : v1.0.1 → v1.0.2 admise" stalwart_step_allowed v1.0.1 v1.0.2
t "1.x : v1.0.3 → v1.2.4 admise" stalwart_step_allowed v1.0.3 v1.2.4
t "1.x : v1.0.3 → v1.9.0 admise" stalwart_step_allowed v1.0.3 v1.9.0
t "1.x : v1.2.4 → v1.3.2 admise" stalwart_step_allowed v1.2.4 v1.3.2
t "1.x : v1.2.4 → v1.0.3 refusée" eq "$(stalwart_step_allowed v1.2.4 v1.0.3; echo $?)" 1
t "1.x : v1.2.4 → v2.0.0 refusée" eq "$(stalwart_step_allowed v1.2.4 v2.0.0; echo $?)" 1
t "0.x inchangé : +1 mineure admise" stalwart_step_allowed v0.16.24 v0.17.0
t "0.x inchangé : +2 mineures refusées" eq "$(stalwart_step_allowed v0.16.24 v0.18.0; echo $?)" 1
t "refus : 0.16 antérieure à 0.16.27 → stalmail 0.4.2 d'abord" has "$(upgrade_refusal_msg v0.16.26 v1.0.1)" "./install.sh upgrade 0.4.2"
# shellcheck disable=SC2016
t "migration : seulement de 0.x vers 1.x" bash -c 'source ./install.sh; stalwart_migrates v0.16.27 v1.0.1 && ! stalwart_migrates v1.0.1 v1.0.2 && ! stalwart_migrates v0.16.24 v0.16.27'

# migration_prereqs (Review Focus 1) : docker et df simulés. $1 : DockerRootDir (vide : df en échec), $2/$3 : Kio libres
# sur DockerRootDir et sur « . », $4 : taille de stalwart-data (Kio), $5 : version de l'outil.
prereqs() {
  ROOT_FREE=$2 DOT_FREE=$3 SIZE=$4 TOOL=$5 DROOT=$1 bash -c '
    source ./install.sh; set +e; PROJECT=p STALMAIL_DIR=$PWD
    git() { [[ $2 == v1.0.0:docker-compose.yml ]] && echo "    image: stalwartlabs/stalwart-migrate:1.0.6@sha256:abc"; }
    docker() {
      case "$*" in
        info*) echo "$DROOT" ;;
        volume*) ;;
        "compose up --help") [[ -n ${OLDCOMPOSE:-} ]] || echo "      --wait-timeout int   Maximum duration" ;;
        "image inspect"*) return 1 ;;
        "pull -q stalwartlabs/stalwart-migrate:1.0.6@sha256:abc") [[ -z ${NOPULL:-} ]] ;;
        *"p_stalwart-data:/v:ro"*"du -sk /v") printf "%s\t/v\n" "$SIZE" ;;
        *"stalwart-migrate:1.0.6@sha256:abc --version") echo "stalwart-migrate $TOOL" ;;
        *) echo "docker inattendu : $*" >&2; return 1 ;;
      esac; }
    df() { case $2 in /docker) echo h; echo "x 1 1 $ROOT_FREE 1% ${DMNT:-/docker}" ;; .) echo h; echo "x 1 1 $DOT_FREE 1% /" ;; *) return 1 ;; esac; }
    ( migration_prereqs v1.0.0 ); echo "rc=$?"' 2>&1
}
t "prérequis : espace suffisant → admis" has "$(prereqs /docker 5000000 5000000 100000 1.0.6)" "rc=0"
out=$(prereqs /docker 1200000 5000000 100000 1.0.6)
t "prérequis : DockerRootDir < 2 × taille + 1 Gio → refus" has "$out" "rc=1"
t "prérequis : place nécessaire indiquée (1220 Mo)" has "$out" "1220 Mo"
out=$(prereqs /docker 5000000 50000 100000 1.0.6)
t "prérequis : « . » < taille (archive) → refus" has "$out" "rc=1"
t "prérequis : place de la sauvegarde indiquée (98 Mo)" has "$out" "98 Mo"
out=$(prereqs "" 0 5000000 100000 1.0.6)
t "prérequis : df en échec sur DockerRootDir → avertissement" has "$out" "Attention : "
t "prérequis : df en échec sur DockerRootDir → mesure sur « . »" has "$out" "rc=0"
# Même partition pour Docker et le dossier de stalmail : copie et sauvegarde s'additionnent (2 × 100 Mo + 1 Gio + 100 Mo).
out=$(DMNT=/ prereqs /docker 1300000 1300000 100000 1.0.6)
t "prérequis : même partition, 2 × taille + 1 Gio mais pas + sauvegarde → refus" has "$out" "rc=1"
t "prérequis : même partition, place totale indiquée (1317 Mo)" has "$out" "1317 Mo"
t "prérequis : même partition, place suffisante → admis" has "$(DMNT=/ prereqs /docker 1400000 1400000 100000 1.0.6)" "rc=0"
t "prérequis : df en échec et « . » trop petit → refus" has "$(prereqs "" 0 1100000 100000 1.0.6)" "rc=1"
out=$(prereqs /docker 5000000 5000000 100000 1.0.5)
t "prérequis : outil 1.0.5 (écrit pour Stalwart 1.0.1) → refus" has "$out" "rc=1"
t "prérequis : outil trop ancien nommé" has "$out" "1.0.6"
out=$(NOPULL=1 prereqs /docker 5000000 5000000 100000 1.0.6)
t "prérequis : outil non téléchargé → refus" has "$out" "rc=1"
t "prérequis : outil non téléchargé → réseau, pas de version" has "$out" "téléchargement de l'outil de migration impossible"
# shellcheck disable=SC2016
t "prérequis : outil non téléchargé → aucune version réclamée" bash -c '[[ $1 != *"1.0.6 ou plus"* ]]' _ "$out"
# shellcheck disable=SC2016
t "check-upgrade : prérequis seulement pour l'étape qui migre" bash -c '
  source ./install.sh; set +e
  git() { case $2 in a:*) echo "image: stalwartlabs/stalwart:v0.16.27@x" ;; b:*) echo "image: stalwartlabs/stalwart:v1.0.1@x" ;; c:*) echo "image: stalwartlabs/stalwart:v1.0.2@x" ;; esac; }
  migration_prereqs() { echo "PREREQS $*"; }
  [[ $(cmd_check_upgrade a b) == "PREREQS b" && -z $(cmd_check_upgrade b c) ]]'

# cmd_apply_upgrade d'une étape qui migre : migrate_stalwart, jamais le compose up ordinaire ni le trap rollback_upgrade
apply_migrating() {
  CHECKED=$1 FROM=$2 bash -c '
    source ./install.sh; set +e
    cd "$(mktemp -d)"; STALMAIL_DIR=$PWD ENV_FILE=$PWD/.env; calls=$PWD/calls
    load_env() { STALMAIL_VERSION=0.4.2; }; health_check() { echo "santé-nouvelle" >>"$calls"; }
    git() { case $1 in
        show) case $2 in HEAD:docker-compose.yml) echo "image: stalwartlabs/stalwart:$FROM@x" ;; *:docker-compose.yml) echo "image: stalwartlabs/stalwart:v1.0.1@x" ;; esac ;;
        rev-parse) echo abc ;; symbolic-ref) echo main ;; *) echo "git $*" >>"$calls" ;; esac; }
    bash() { echo "bash $*" >>"$calls"; }
    compose() { echo "compose $*" >>"$calls"; }
    do_backup() { echo "do_backup $*" >>"$calls"; echo backups/a.tar.gz; }
    cmd_post_upgrade() { echo "post-upgrade" >>"$calls"; }
    migrate_stalwart() { echo "migrate_stalwart archive=$archive $(trap -p INT TERM HUP | grep -c rollback_upgrade)" >>"$calls"; }
    STALMAIL_HEALTH_CHECKED=$CHECKED cmd_apply_upgrade 0.4.2 1.0.0 >/dev/null 2>&1; echo "rc=$?" >>"$calls"
    cat "$calls"'
}
out=$(apply_migrating 1 v0.16.27)
t "apply-upgrade qui migre : migrate_stalwart appelé" has "$out" "migrate_stalwart archive=backups/a.tar.gz 0"
t "apply-upgrade qui migre : sauvegarde des volumes 0.16" has "$out" "do_backup stalwart-etc stalwart-data"
t "apply-upgrade qui migre : outil téléchargé" has "$out" "pull -q stalwart stalwart-migrate"
# shellcheck disable=SC2016
t "apply-upgrade qui migre : aucun compose up ordinaire" bash -c '! grep -q "compose up" <<<"$1"' _ "$out"
# shellcheck disable=SC2016
t "apply-upgrade qui migre : santé déjà contrôlée, non refaite" bash -c '! grep -q "health-check\|santé-nouvelle" <<<"$1"' _ "$out"
out=$(apply_migrating "" v0.16.27)
# shellcheck disable=SC2016
t "apply-upgrade qui migre : santé de départ par install.sh sur le disque" bash -c 'grep -q "^bash .*/install.sh health-check$" <<<"$1" && ! grep -q santé-nouvelle <<<"$1"' _ "$out"
out=$(apply_migrating "" v1.0.1)
# shellcheck disable=SC2016
t "apply-upgrade sans migration (1.0 → 1.0) : voie ordinaire, santé de départ sur le disque" bash -c 'grep -q "compose up -d --no-build --force-recreate --wait" <<<"$1" && grep -q "^bash .*/install.sh health-check$" <<<"$1" && ! grep -q "santé-nouvelle\|migrate_stalwart" <<<"$1"' _ "$out"
# shellcheck disable=SC2016
t "apply-upgrade 1.0.0 1.0.0 : voie ordinaire, sans migration" bash -c '
  source ./install.sh; set +e
  cd "$(mktemp -d)"; STALMAIL_DIR=$PWD ENV_FILE=$PWD/.env; calls=$PWD/calls
  load_env() { STALMAIL_VERSION=1.0.0; }; health_check() { :; }
  git() { case $1 in show) echo "image: stalwartlabs/stalwart:v1.0.1@x" ;; rev-parse) echo abc ;; symbolic-ref) echo main ;; esac; }
  compose() { echo "compose $*" >>"$calls"; }; do_backup() { echo a.tar.gz; }; cmd_post_upgrade() { :; }
  migrate_stalwart() { echo MIGRATE >>"$calls"; }
  STALMAIL_HEALTH_CHECKED=1 cmd_apply_upgrade 1.0.0 1.0.0 >/dev/null 2>&1
  grep -q "compose up" "$calls" && ! grep -q MIGRATE "$calls"'

# Nettoyage des données 0.16 : seulement sur une mise à jour ordinaire (1.0 → 1.0) en bonne santé
cleanup_run() {
  CUR=$1 TGT=$2 HEALTHRC=$3 SERVED=${4:-oui} bash -c '
    source ./install.sh; set +e
    v1_served() { [[ $SERVED != echec ]] || return 1; echo "$SERVED"; }
    cd "$(mktemp -d)"; STALMAIL_DIR=$PWD ENV_FILE=$PWD/.env; calls=$PWD/calls
    load_env() { STALMAIL_VERSION=$CUR; }; health_check_on_disk() { return "$HEALTHRC"; }
    git() { case $1 in show) echo "image: stalwartlabs/stalwart:v1.0.1@x" ;; rev-parse) echo abc ;; symbolic-ref) echo main ;; esac; }
    compose() { :; }; do_backup() { echo "do_backup" >>"$calls"; echo a.tar.gz; }; cmd_post_upgrade() { :; }
    old_volumes_cleanup() { echo CLEANUP >>"$calls"; }; migrate_stalwart() { :; }
    cmd_apply_upgrade "$CUR" "$TGT" >/dev/null 2>&1; touch "$calls"; cat "$calls"'
}
out=$(cleanup_run 1.0.0 1.0.1 0)
# shellcheck disable=SC2016
t "nettoyage 0.16 : appelé avant la sauvegarde (1.0.0 → 1.0.1)" bash -c '[[ $(head -n 1 <<<"$1") == CLEANUP && $1 == *do_backup* ]]' _ "$out"
# shellcheck disable=SC2016
t "nettoyage 0.16 : jamais si la santé échoue" bash -c '[[ $1 != *CLEANUP* ]]' _ "$(cleanup_run 1.0.0 1.0.1 1)"
# shellcheck disable=SC2016
t "nettoyage 0.16 : jamais en réparation (cur == cible)" bash -c '[[ $1 != *CLEANUP* ]]' _ "$(cleanup_run 1.0.0 1.0.0 0)"
# shellcheck disable=SC2016
t "nettoyage 0.16 : jamais à l'étape qui migre" bash -c '[[ $1 != *CLEANUP* ]]' _ "$(apply_migrating 1 v0.16.27)"

# shellcheck disable=SC2016
t "nettoyage 0.16 : jamais sans drapeau « 1.0 en service »" bash -c '[[ $1 != *CLEANUP* ]]' _ "$(cleanup_run 1.0.0 1.0.1 0 non)"
# shellcheck disable=SC2016
t "nettoyage 0.16 : jamais si v1_served échoue (inconnu)" bash -c '[[ $1 != *CLEANUP* ]]' _ "$(cleanup_run 1.0.0 1.0.1 0 echec)"

# old_volumes_cleanup : outil retiré avant les volumes, absents ignorés
cl=$(bash -c '
  source ./install.sh; PROJECT=p
  migrate_tool_rm() { echo TOOL; }; compose() { :; }
  docker() { case $2 in inspect) [[ $3 != p_stalwart-data ]] ;; rm) echo "rm $3" >&2 ;; esac; }
  old_volumes_cleanup 2>&1')
t "old_volumes_cleanup : outil d'abord, volumes présents supprimés, absent ignoré" eq \
  "$(tr '\n' '|' <<<"$cl" | sed 's/|$//')" "TOOL|rm p_stalwart-etc|rm p_stalwart-migrate"

# Sondes en lecture seule : volume absent → aucun « docker run » (il créerait le volume)
probe=$(bash -c '
  source ./install.sh; PROJECT=p
  docker() { echo "docker $*" >>"$LOG"; [[ $1 == volume ]] && { echo "Error response from daemon: get $3: no such volume" >&2; return 1; }; return 0; }
  LOG=$(mktemp); r=$(v1_served); old_volumes_size; echo "$r:$(grep -c "docker run" "$LOG")"')
t "v1_served / old_volumes_size : volume absent → « non », aucun docker run" eq "$probe" "non:0"
probe=$(bash -c '
  source ./install.sh; PROJECT=p
  docker() { echo "docker $*" >>"$LOG"; case $1 in volume) return 1 ;; compose) return 1 ;; run) echo "1.0.6" ;; esac; }
  git() { echo "image: stalwartlabs/stalwart-migrate:1.0.6"; }
  migrate_tool_ok() { :; }; die() { :; }
  LOG=$(mktemp); migration_prereqs v1.0.0 >/dev/null 2>&1; grep "docker run" "$LOG" | grep -c stalwart-data')
t "migration_prereqs : stalwart-data absent → pas de docker run dessus" eq "$probe" "0"

# old_volumes_size / cmd_status : volumes absents ou vides → rien
size_run() {
  EXIST=$1 OUT=$2 bash -c '
    source ./install.sh; PROJECT=p
    docker() { case $1 in volume) [[ " $EXIST " == *" ${3#p_} "* ]] ;; run) echo "$OUT" ;; esac; }
    old_volumes_size'
}
t "old_volumes_size : volumes absents → vide" test -z "$(size_run "" "1.2M")"
t "old_volumes_size : volumes présents → taille" test "$(size_run "stalwart-etc stalwart-data" "1.2M")" = 1.2M
t "old_volumes_size : volumes vides (sortie vide) → vide" test -z "$(size_run "stalwart-etc" "")"
status_old() {
  OLD=$1 bash -c '
    source ./install.sh; set +e
    load_env() { MAIL_HOSTNAME=localhost WEBMAIL_PORT=1 ADMIN_PORT=2; }; compose() { :; }; df() { :; }; cert_expiry() { :; }; dns_status() { :; }
    services_status() { :; }; bans_status() { :; }; old_volumes_size() { printf "%s" "$OLD"; }
    cmd_status 2>&1'
}
t "status : anciennes données non vides → ligne" has "$(status_old 3,4G)" "Anciennes données (avant Stalwart 1.0) : 3,4G, supprimées à la prochaine mise à jour"
# shellcheck disable=SC2016
t "status : aucune ancienne donnée → aucune ligne" bash -c '[[ $1 != *Anciennes* ]]' _ "$(status_old "")"

# migrate_stalwart : séquence complète (compose et docker simulés), $MIGFAIL : motif de la commande qui échoue
migrate_run() {
  MIGFAIL=${1:-} REPORT=${2:-[]} HEALTH=${3:-0} bash -c '
    source ./install.sh; set +e
    cd "$(mktemp -d)"; STALMAIL_DIR=$PWD ENV_FILE=$PWD/.env; calls=$PWD/calls; mkdir backups; PROJECT=p
    cur=0.4.2 target=1.0.0 prev=abc prev_ref=main archive=backups/a.tar.gz STALWART_ADMIN=admin:x
    log() { echo "$*" >>"$calls"; }
    compose() { local c="compose ${STALMAIL_BIND:+STALMAIL_BIND=$STALMAIL_BIND }$*"; log "$c"; [[ -n $MIGFAIL && $c == *$MIGFAIL* ]] && return 1
      case "$*" in *--version) echo "stalwart-migrate 1.0.6" ;; *" report "*) echo "$REPORT" ;; esac; return 0; }
    docker() { log "docker $*"; [[ $* != *"echo oui"* ]] || echo "${SERVED:-non}"; return 0; }
    env_set() { log "env_set $*"; }
    oauth_scopes_ensure() { log "oauth_scopes_ensure API_AUTH=$API_AUTH"; return 2; }
    cmd_post_upgrade() { log post-upgrade; }
    health_check() { log health_check; ((HEALTH == 0)); }
    sleep() { log "sleep $*"; }
    migration_abort() { log "ABORT $1 | ${2:-}"; exit 1; }
    ( migrate_stalwart ) >/dev/null 2>"$PWD/err"; log "rc=$?"
    cat "$calls" "$PWD/err"'
}
out=$(migrate_run)
order=$(grep -oE 'docker ps -aq|docker volume rm [^ ]*_stalwart-v1-etc|stalwart-migrate --version|docker run --rm -i|stalwart-migrate prepare|stalwart-migrate run --log-format text --source|compose stop stalwart|run --log-format text --final|stalwart-migrate verify|stalwart-migrate report|env_set STALMAIL_VERSION 1.0.0|STALMAIL_BIND|oauth_scopes_ensure|post-upgrade|compose up -d --no-build --force-recreate --wait --wait-timeout 300$|health_check|rc=0' <<<"$out" | paste -sd'>' -)
t "migrate_stalwart : ordre des points 1 à 8" eq "$order" \
  "docker ps -aq>docker volume rm p_stalwart-v1-etc>stalwart-migrate --version>docker run --rm -i>stalwart-migrate prepare>stalwart-migrate run --log-format text --source>compose stop stalwart>run --log-format text --final>stalwart-migrate verify>stalwart-migrate report>env_set STALMAIL_VERSION 1.0.0>STALMAIL_BIND>oauth_scopes_ensure>post-upgrade>compose up -d --no-build --force-recreate --wait --wait-timeout 300>health_check>rc=0"
# shellcheck disable=SC2016
t "migrate_stalwart : chaque commande de l'outil par compose run --rm -T" bash -c '! grep "stalwart-migrate [a-z-]" <<<"$1" | grep -v "^docker" | grep -qv "compose --profile migrate run --rm -T stalwart-migrate"' _ "$out"
# shellcheck disable=SC2016
t "migrate_stalwart : finale avec file et tâches, sans options dangereuses" bash -c 'grep -- "--final" <<<"$1" | grep -q -- "--yes --include queue,tasks" && ! grep -qE -- "--allow-mass-removal|--force-after-final|--allow-errors" <<<"$1"' _ "$out"
t "migrate_stalwart : options de l'essai (cible, state, path-map)" has "$out" "--source /etc/stalwart/config.json --target /etc/stalwart-v1/config.json --state /var/lib/stalwart-migrate --target-path-map /var/lib/stalwart=/var/lib/stalwart-v1"
t "migrate_stalwart : ports sur 127.0.0.1 avant la bascule" has "$out" "compose STALMAIL_BIND=127.0.0.1"
t "migrate_stalwart : scopes OAuth avec l'admin" has "$out" "oauth_scopes_ensure API_AUTH=admin:x"
# stalwart-migrate 1.0.6 : sans réponse à oauth_client_scopes, prepare sort en 1 (essai sur une vraie sauvegarde, PR #43) ;
# le comportement réel de l'outil est couvert par tests/e2e-migrate.sh.
# shellcheck disable=SC2016
t "answers.toml : scopes OAuth et en-têtes protégés répondus" bash -c 'b=$(sed -n "/^migrate_files()/,/^}/p" install.sh); grep -q "^\[global.oauth_client_scopes\]$" <<<"$b" && grep -q "^scopes = \"none\"$" <<<"$b" && grep -q "^\[global.encryption_at_rest\]$" <<<"$b"'
# shellcheck disable=SC2016
t "migrate_stalwart : fichiers 0600 et 2000:2000" bash -c 'grep -q "chown 2000:2000 /e /d /m" <<<"$1" && grep -q "chmod 600 /e/config.json /m/answers.toml" <<<"$1"' _ "$out"
# shellcheck disable=SC2016
t "migrate_stalwart : volumes v1 et state supprimés s'ils existent" bash -c 'grep -q "volume rm p_stalwart-v1-data" <<<"$1" && grep -q "volume rm p_stalwart-migrate" <<<"$1"' _ "$out"
for p in "--version:préparation de l'outil" "prepare:préparation" "--source /etc/stalwart/config.json --target:copie à chaud" "stop stalwart:arrêt" "verify:vérification" "STALMAIL_BIND:démarrage"; do
  t "migrate_stalwart : échec « ${p%%:*} » → migration_abort (${p#*:})" has "$(migrate_run "${p%%:*}")" "ABORT ${p#*:}"
done
# shellcheck disable=SC2016
t "migrate_stalwart : prepare en échec → rien d'arrêté" bash -c '! grep -q "compose stop" <<<"$1"' _ "$(migrate_run prepare)"
out=$(migrate_run "" '[{"object":"Email","category":"failed","message":"blob perdu"}]')
t "migrate_stalwart : rapport avec erreurs → annulation, erreurs reprises" has "$out" "ABORT rapport de migration | erreurs de l'outil de migration : blob perdu"
t "migrate_stalwart : rapport avec erreurs → signaler le problème" has "$out" "signalez le problème"
# Ruling --allow-errors : finale en échec dont toutes les erreurs sont des échantillons antispam → relancée une fois
spam='[{"object":"SpamTrainingSample","category":"failed","message":"blob absent"}]'
out=$(migrate_run "--final --yes --include queue,tasks --source" "$spam")
t "allow-errors : échantillons antispam seuls → finale relancée avec --allow-errors" has "$out" "--final --yes --include queue,tasks --allow-errors"
t "allow-errors : la sortie le dit" has "$out" "antispam"
t "allow-errors : migration menée à son terme" has "$out" "rc=0"
out=$(migrate_run "--final --yes --include queue,tasks --source" '[{"object":"SpamTrainingSample","category":"failed","message":"a"},{"object":"Email","category":"failed","message":"b"}]')
# shellcheck disable=SC2016
t "allow-errors : autre erreur → annulation, sans --allow-errors" bash -c 'grep -q "ABORT copie finale | erreurs de l.outil de migration : b ;" <<<"$1" && ! grep -q -- --allow-errors <<<"$1"' _ "$out"
t "allow-errors : finale en échec sans rapport d'erreurs → annulation" has "$(migrate_run "--final --yes --include queue,tasks --source")" "ABORT copie finale"
# Review Focus 6 : échec persistant après la bascule → 3 contrôles à 10 s, message autonome, rc 1, sans annulation
out=$(migrate_run "" "[]" 1)
# shellcheck disable=SC2016
t "bascule : santé refaite 3 fois à 10 s" bash -c '[[ $(grep -c ^health_check <<<"$1") == 3 && $(grep -c "^sleep 10" <<<"$1") == 2 ]]' _ "$out"
# shellcheck disable=SC2016
t "bascule : échec persistant → rc 1, sans annulation" bash -c 'grep -q rc=1 <<<"$1" && ! grep -q ABORT <<<"$1"' _ "$out"
t "bascule : échec persistant → message de la 1.0.0" has "$out" "Ne restaurez aucune sauvegarde"
msg=$(migration_post_switch_msg 1.0.0 2>&1)
# shellcheck disable=SC2016
t "message post-bascule : Stalwart 1.0 en service, données migrées" bash -c 'grep -q "Stalwart 1.0 est en service" <<<"$1" && grep -q "données sont migrées" <<<"$1"' _ "$msg"
t "message post-bascule : relancer upgrade 1.0.0, pas latest" has "$msg" "./install.sh upgrade 1.0.0 (pas « latest »)"
t "message post-bascule : aucune sauvegarde à restaurer" has "$msg" "Ne restaurez aucune sauvegarde : elles datent d'avant la migration"
t "message post-bascule : lignes « arrêtée en 0.4.2 » à ignorer" has "$msg" "« arrêtée en 0.4.2 »"

# Review Focus 2 : Ctrl-C, kill ou coupure SSH pendant la finale → migration_abort ; trap retiré à la bascule
sigtest() {
  SIG=$1 bash -c '
    source ./install.sh; set +e
    cd "$(mktemp -d)"; STALMAIL_DIR=$PWD ENV_FILE=$PWD/.env; mkdir backups
    cur=0.4.2 target=1.0.0 prev=abc prev_ref=main archive=a STALWART_ADMIN=a:b
    compose() { case "$*" in *--final*) kill -"$SIG" "$me"; command sleep 0.2 ;; *--version) echo "stalwart-migrate 1.0.6" ;; *" report "*) echo "[]" ;;
        *"up -d --no-build --force-recreate --wait --wait-timeout 300") echo "trap à la bascule : $(trap -p INT TERM HUP | grep -c migration_abort)" >&2 ;; esac; }
    docker() { [[ $* != *"echo oui"* ]] || echo non; }; env_set() { :; }; oauth_scopes_ensure() { :; }; cmd_post_upgrade() { :; }; health_check() { :; }
    migration_abort() { echo "ABORT $1"; exit 1; }
    ( me=$BASHPID; migrate_stalwart; echo "rc=$?" ); cat backups/migration.log 2>/dev/null' 2>&1
}
t "INT pendant la finale → migration_abort" has "$(sigtest INT)" "ABORT"
t "TERM pendant la finale → migration_abort" has "$(sigtest TERM)" "ABORT"
t "HUP (coupure SSH) pendant la finale → migration_abort" has "$(sigtest HUP)" "ABORT connexion coupée"
# shellcheck disable=SC2016
t "bascule : trap migration_abort retiré" bash -c '
  source ./install.sh; set +e
  cd "$(mktemp -d)"; STALMAIL_DIR=$PWD ENV_FILE=$PWD/.env; mkdir backups
  cur=0.4.2 target=1.0.0 prev=abc prev_ref=main archive=a STALWART_ADMIN=a:b
  compose() { case "$*" in *--version) echo "stalwart-migrate 1.0.6" ;; *" report "*) echo "[]" ;;
      *STALMAIL_BIND*) ;; *"up -d --no-build --force-recreate --wait --wait-timeout 300") trap -p INT TERM HUP >"$PWD/traps" ;; esac; }
  docker() { [[ $* != *"echo oui"* ]] || echo non; }; env_set() { :; }; oauth_scopes_ensure() { :; }; cmd_post_upgrade() { :; }; health_check() { :; }
  migrate_stalwart >/dev/null 2>&1
  [[ -e $PWD/traps ]] && ! grep -q migration_abort "$PWD/traps" && [[ -z $(trap -p INT) ]]'

# migration_abort : ordre, options, messages
abort_run() {
  HEALTH=$1 UPFAIL=${2:-0} POSTUP=${3:-} bash -c '
    source ./install.sh; set +e
    cd "$(mktemp -d)"; STALMAIL_DIR=$PWD ENV_FILE=$PWD/.env; calls=$PWD/calls; PROJECT=p
    [[ -z $POSTUP ]] || printf "%s\n" "cmd_post_upgrade() {" >install.sh
    cur=0.4.2 target=1.0.0 prev_ref=main archive=backups/a.tar.gz
    log() { echo "$*" >>"$calls"; }
    docker() { log "docker $*"; [[ $1 == ps ]] && echo c1; return 0; }
    git() { log "git $*"; }
    env_set() { log "env_set $*"; }
    compose() { log "compose $*"; [[ $1 == up ]] && return "$UPFAIL"; return 0; }
    bash() { log "bash $*"; return "$HEALTH"; }
    mkdir backups; echo "abc main 0.4.2" >backups/.migration-in-progress
    out=$( (migration_abort "copie finale") 2>&1 ); log "rc=$?"; log "$out"
    [[ -e backups/.migration-in-progress ]] || log rm-mark-gone
    cat "$calls"'
}
out=$(abort_run 0)
order=$(grep -oE '^docker ps|^docker rm -f c1|^git checkout -q main|^env_set STALMAIL_VERSION 0.4.2|^compose up -d --no-build --force-recreate --wait --wait-timeout 300$|^bash .*install.sh health-check|^rc=1' <<<"$out" | sed 's|^bash .*/install.sh|bash install.sh|' | paste -sd'>' -)
t "migration_abort : ordre (outil, checkout, version, up, santé)" eq "$order" \
  "docker ps>docker rm -f c1>git checkout -q main>env_set STALMAIL_VERSION 0.4.2>compose up -d --no-build --force-recreate --wait --wait-timeout 300>bash install.sh health-check>rc=1"
# shellcheck disable=SC2016
t "migration_abort : jamais de down" bash -c '! grep -q "compose.* down" <<<"$1"' _ "$out"
t "migration_abort : conteneur de l'outil cherché par labels du projet" has "$out" "docker ps -aq --filter label=com.docker.compose.project=p --filter label=com.docker.compose.service=stalwart-migrate"
t "migration_abort : santé OK → « rien n'est perdu »" has "$out" "migration annulée à l'étape copie finale : version 0.4.2 restaurée, rien n'est perdu ("
t "migration_abort : santé en échec → « ne répond pas »" has "$(abort_run 1)" "migration annulée, mais l'ancienne version ne répond pas : "
t "migration_abort : up en échec → « ne répond pas »" has "$(abort_run 0 1)" "migration annulée, mais l'ancienne version ne répond pas : "
# M1 : annulation après le point 7 (crontab de la 0.4.2 retirée) → post-upgrade de la version de départ, qui la remet
out=$(abort_run 0 0 1)
# shellcheck disable=SC2016
t "migration_abort : post-upgrade de départ s'il existe, pas health-check" bash -c 'grep -q "^bash .*install.sh post-upgrade$" <<<"$1" && ! grep -q "install.sh health-check" <<<"$1"' _ "$out"
t "migration_abort : post-upgrade OK → « rien n'est perdu »" has "$out" "version 0.4.2 restaurée, rien n'est perdu ("
t "migration_abort : post-upgrade en échec → « ne répond pas »" has "$(abort_run 1 0 1)" "migration annulée, mais l'ancienne version ne répond pas : "
# Second signal pendant l'annulation : consigne, jamais un état muet
# shellcheck disable=SC2016
t "migration_abort : second Ctrl-C → consigne d'intervention" bash -c '
  source ./install.sh; set +e
  cur=0.4.2 target=1.0.0 prev_ref=main archive=a STALMAIL_DIR=$PWD
  docker() { :; }; git() { :; }; env_set() { :; }; bash() { :; }
  compose() { [[ $1 == up ]] && { kill -INT "$BASHPID"; command sleep 0.2; }; return 0; }
  out=$( (migration_abort "copie finale") 2>&1 )
  [[ $out == *"annulation interrompue : la 0.16 et ses données sont intactes ; git checkout main puis docker compose up -d"* ]]'
# shellcheck disable=SC2016
t "migration_abort : HUP pendant l'annulation ignoré (l'annulation va au bout)" bash -c '
  source ./install.sh; set +e
  cur=0.4.2 target=1.0.0 prev_ref=main archive=a STALMAIL_DIR=$PWD
  docker() { :; }; git() { :; }; env_set() { :; }; bash() { :; }
  compose() { [[ $1 == up ]] && { kill -HUP "$BASHPID"; command sleep 0.2; }; return 0; }
  out=$( (migration_abort "copie finale") 2>&1 )
  [[ $out == *"rien n'"'"'est perdu"* ]]'
# shellcheck disable=SC2016
# Coupure SSH pendant la sauvegarde des volumes 0.16 : Stalwart redémarré (sinon la 0.16 resterait arrêtée)
t "HUP pendant la sauvegarde : Stalwart redémarré" bash -c '
  source ./install.sh; set +e
  STALMAIL_DIR=$PWD; ENV_FILE=$(mktemp); API_URL=http://x
  calls=$(mktemp)
  compose() { [[ $1 == ps ]] && { echo id; return; }; echo "compose $*" >>"$calls"; }
  docker() { kill -HUP "$BASHPID"; sleep 1; }
  wait_http() { :; }
  ( cd "$(mktemp -d)" && do_backup stalwart-etc stalwart-data ) >/dev/null 2>&1
  grep -q "compose start stalwart" "$calls"'
t "contrat : la santé de départ et d'annulation de l'étape qui migre est celle de la version de départ" \
  bash -c 'sed -n "/^# Contrat inter-versions/,/^cmd_apply_upgrade()/p" install.sh | grep -q "migration_post_switch_msg"'
# --- Correctifs de relecture (tâche 5, tour 1) ---
t "prérequis : Docker Compose sans --wait-timeout (< 2.17) → refus" has "$(OLDCOMPOSE=1 prereqs /docker 5000000 5000000 100000 1.0.6)" "Docker Compose 2.17 ou plus est requis"
t "prérequis : Compose trop ancien → rc 1" has "$(OLDCOMPOSE=1 prereqs /docker 5000000 5000000 100000 1.0.6)" "rc=1"
# shellcheck disable=SC2016
t "prérequis : outil absent du compose cible → message" bash -c '
  source ./install.sh; set +e; PROJECT=p STALMAIL_DIR=$PWD
  git() { echo "image: autre"; }; docker() { [[ $* == "compose up --help" ]] && echo "--wait-timeout"; }
  out=$( (migration_prereqs v1.0.0) 2>&1 ); [[ $out == *"outil de migration introuvable dans la version v1.0.0"* ]]'
# Bascule : SIGHUP pendant le compose up public → compose va au bout, pas d'annulation, consigne dans backups/migration.log
# shellcheck disable=SC2016
t "bascule : HUP pendant compose up → mené à terme, consigne dans migration.log" bash -c '
  source ./install.sh; set +e
  cd "$(mktemp -d)"; STALMAIL_DIR=$PWD ENV_FILE=$PWD/.env; mkdir backups; d=$PWD
  cur=0.4.2 target=1.0.0 prev=abc prev_ref=main archive=a STALWART_ADMIN=a:b
  compose() { case "$*" in *--version) echo "stalwart-migrate 1.0.6" ;; *" report "*) echo "[]" ;; *STALMAIL_BIND*) ;;
      "up -d --no-build --force-recreate --wait --wait-timeout 300") [[ -z ${STALMAIL_BIND:-} ]] || return 0
        kill -HUP "$BASHPID"; command sleep 0.2; echo fini >"$d/up" ;; esac; }
  docker() { [[ $* != *"echo oui"* ]] || echo non; }; env_set() { :; }; oauth_scopes_ensure() { :; }; cmd_post_upgrade() { :; }
  health_check() { return 1; }; sleep() { :; }
  migration_abort() { echo ABORT >"$d/abort"; exit 1; }
  ( migrate_stalwart ) >/dev/null 2>&1; rc=$?
  [[ $rc == 1 && -s $d/up && ! -e $d/abort ]] && grep -q "Ne restaurez aucune sauvegarde" backups/migration.log'
msg=$(migration_post_switch_msg 1.0.0 2>&1)
t "message post-bascule : premier geste (compose up, logs)" has "$msg" "docker compose up -d, puis docker compose logs stalwart stalmail-web"
# Réparation : upgrade vers la version installée malgré un contrôle de santé en échec ; autre version : refus
upg_unhealthy() {
  WANT=$1 bash -c '
    source ./install.sh; set +e
    cd "$(mktemp -d)"; STALMAIL_DIR=$PWD STALMAIL_SELF_COPY=$(mktemp); flag=$PWD/confirmed
    load_env() { STALMAIL_VERSION=1.0.0; }; changelog_between() { :; }; health_check() { return 1; }; verify_release_tag() { :; }
    confirm() { : >"$flag"; }; stalwart_guard() { :; }
    git() { case $1 in rev-parse) echo abc ;; tag) echo v2.0.0 ;; show) [[ $2 == *install.sh ]] && echo "cmd_apply_upgrade() { :; }" ;; esac; }
    bash() { return 0; }
    out=$( (cmd_upgrade "$WANT") 2>&1 ); echo "$out"; [[ -e $flag ]] && echo CONFIRMÉ' 2>&1
}
out=$(upg_unhealthy 1.0.0)
t "réparation : même version malgré la santé en échec → poursuite" has "$out" "CONFIRMÉ"
t "réparation : même version → avertissement" has "$out" "Attention : l'installation actuelle ne passe pas le contrôle de santé : réinstallation de la version 1.0.0"
out=$(upg_unhealthy 2.0.0)
# shellcheck disable=SC2016
t "réparation : autre version, santé en échec → refus avant confirmation" bash -c 'grep -q "corrigez-la avant de mettre à jour" <<<"$1" && ! grep -q CONFIRMÉ <<<"$1"' _ "$out"
# Marqueur de migration en cours (coupure de courant entre l'arrêt de la 0.16 et la bascule)
# shellcheck disable=SC2016
t "marqueur : écrit avant l'arrêt de la 0.16, retiré à la bascule" bash -c '
  source ./install.sh; set +e
  cd "$(mktemp -d)"; STALMAIL_DIR=$PWD ENV_FILE=$PWD/.env; mkdir backups; d=$PWD
  cur=0.4.2 target=1.0.0 prev=abc123 prev_ref=main archive=a STALWART_ADMIN=a:b
  compose() { case "$*" in *--version) echo "stalwart-migrate 1.0.6" ;; *" report "*) echo "[]" ;;
      "stop stalwart") cp backups/.migration-in-progress "$d/vu" ;; esac; }
  docker() { [[ $* != *"echo oui"* ]] || echo non; }; env_set() { :; }; oauth_scopes_ensure() { :; }; cmd_post_upgrade() { :; }; health_check() { :; }
  migration_abort() { exit 1; }
  ( migrate_stalwart ) >/dev/null 2>&1
  [[ $(cat "$d/vu") == "abc123 main 0.4.2" && ! -e backups/.migration-in-progress ]]'
# shellcheck disable=SC2016
t "marqueur : retiré par migration_abort" bash -c 'grep -q "^rm-mark-gone$" <<<"$1"' _ "$(abort_run 0)"
# shellcheck disable=SC2016
t "marqueur : migration interrompue (HEAD 1.0.0) → refus avec la consigne de retour" bash -c '
  source ./install.sh; set +e
  cd "$(mktemp -d)"; ENV_FILE=$PWD/.env; mkdir backups
  echo "abc123 main 0.4.2" >backups/.migration-in-progress; echo "STALMAIL_VERSION='"'"'1.0.0'"'"'" >.env
  git() { echo def456; }; docker() { echo "Error response from daemon: get x: no such volume" >&2; return 1; }
  out=$( (migration_interrupted_check) 2>&1 ); rc=$?
  [[ $rc == 1 && $out == *"git checkout main, remettez STALMAIL_VERSION='"'"'0.4.2'"'"' dans .env, puis docker compose up -d"* && -e backups/.migration-in-progress ]]'
# shellcheck disable=SC2016
t "marqueur : revenu au commit de départ → périmé, retiré" bash -c '
  source ./install.sh; set +e
  cd "$(mktemp -d)"; ENV_FILE=$PWD/.env; mkdir backups
  echo "abc123 main 0.4.2" >backups/.migration-in-progress; git() { echo abc123; }
  migration_interrupted_check && [[ ! -e backups/.migration-in-progress ]]'
# shellcheck disable=SC2016
t "marqueur : vérifié par cmd_upgrade et cmd_apply_upgrade" bash -c '
  [[ $(sed -n "/^cmd_upgrade() {/,/^}/p" install.sh | grep -c "^  migration_interrupted_check$") == 1 &&
     $(sed -n "/^cmd_apply_upgrade() {/,/^}/p" install.sh | grep -c "^  migration_interrupted_check$") == 1 ]]'
# Volumes de la 1.0 qui ont servi : jamais effacés
out=$(SERVED=oui migrate_run)
t "volumes v1 qui ont servi : migration annulée, consigne" has "$out" "ABORT nettoyage d'une tentative précédente | les données de Stalwart 1.0 de cette machine ont déjà servi"
# shellcheck disable=SC2016
t "volumes v1 qui ont servi : rien supprimé" bash -c '! grep -q "docker volume rm\|docker rm" <<<"$1"' _ "$out"
out=$(migrate_run)
# shellcheck disable=SC2016
t "bascule : volumes v1 marqués « en service » avant les ports publics" bash -c '
  grep -n "" <<<"$1" | grep -E "touch /e/stalmail-en-service|^[0-9]+:compose up -d --no-build --force-recreate --wait --wait-timeout 300$" | cut -d: -f2- | cut -c1-20 | paste -sd">" - | grep -q "^docker run --rm -v p>compose up -d --no-"' _ "$out"
# --- Correctifs de relecture (tâche 5, tour 2) : marqueur posé avant le git checkout de l'étape qui migre ---
# $1 : commande qui échoue (pull, build, backup, INT = Ctrl-C pendant le téléchargement, checkout) ; $2 : version de Stalwart de départ
apply_mark() {
  FAIL=$1 FROM=${2:-v0.16.27} bash -c '
    source ./install.sh; set +e
    cd "$(mktemp -d)"; STALMAIL_DIR=$PWD ENV_FILE=$PWD/.env; calls=$PWD/calls
    load_env() { STALMAIL_VERSION=0.4.2; }; health_check() { :; }
    git() { case $1 in
        show) case $2 in HEAD:docker-compose.yml) echo "image: stalwartlabs/stalwart:$FROM@x" ;; *) echo "image: stalwartlabs/stalwart:v1.0.1@x" ;; esac ;;
        rev-parse) echo abc ;; symbolic-ref) echo main ;;
        checkout) [[ $3 == v1.0.0 && $FAIL == checkout ]] && return 1
          [[ -e backups/.migration-in-progress ]] && echo "checkout $3 : marqueur $(cat backups/.migration-in-progress)" >>"$calls" ;; esac; }
    compose() { case "$1 $*" in
        *pull*) [[ $FAIL == INT ]] && { kill -INT "$BASHPID"; command sleep 0.2; }; [[ $FAIL != pull ]] ;;
        *build*) [[ $FAIL != build ]] ;; esac; }
    do_backup() { [[ $FAIL != backup ]] && echo a.tar.gz; }
    migrate_stalwart() { echo "migrate_stalwart : marqueur $(cat backups/.migration-in-progress 2>/dev/null)" >>"$calls"; }
    cmd_post_upgrade() { :; }
    ( STALMAIL_HEALTH_CHECKED=1 cmd_apply_upgrade 0.4.2 1.0.0 ) >/dev/null 2>&1
    [[ -e backups/.migration-in-progress ]] && echo "marqueur restant" >>"$calls"
    cat "$calls" 2>/dev/null'
}
t "marqueur : présent juste après le git checkout de l'étape qui migre" has "$(apply_mark none)" "checkout v1.0.0 : marqueur abc main 0.4.2"
t "marqueur : encore là au lancement de migrate_stalwart" has "$(apply_mark none)" "migrate_stalwart : marqueur abc main 0.4.2"
for f in checkout pull build backup INT; do
  # shellcheck disable=SC2016
  t "marqueur : retiré après l'échec « $f » avant migrate_stalwart" bash -c '! grep -q "marqueur restant\|migrate_stalwart" <<<"$1"' _ "$(apply_mark "$f")"
done
# shellcheck disable=SC2016
t "marqueur : jamais posé hors migration" bash -c '! grep -q marqueur <<<"$1"' _ "$(apply_mark none v1.0.0)"
# shellcheck disable=SC2016
t "marqueur : 1.0 en service (bascule faite) → périmé, jamais renvoyé vers l'ancienne version" bash -c '
  source ./install.sh; set +e
  cd "$(mktemp -d)"; ENV_FILE=$PWD/.env; mkdir backups
  echo "abc123 main 0.4.2" >backups/.migration-in-progress; git() { echo def456; }
  docker() { [[ $* == *"echo oui"* ]] && echo oui; return 0; }
  migration_interrupted_check && [[ ! -e backups/.migration-in-progress ]]'
# --- Correctifs de la revue finale ---
# v1_served : erreur de Docker autre que « no such volume » → inconnu (rc 1, avertissement), jamais « non »
# shellcheck disable=SC2016
t "v1_served : Docker en échec → rc 1 et avertissement" bash -c '
  source ./install.sh; set +e; PROJECT=p
  docker() { echo "Cannot connect to the Docker daemon" >&2; return 1; }
  out=$(v1_served 2>"$PWD/err.$$"); rc=$?; err=$(cat "$PWD/err.$$"); rm -f "$PWD/err.$$"
  [[ $rc == 1 && -z $out && $err == *"Attention : "*"Cannot connect"* ]]'
# shellcheck disable=SC2016
t "migrate_reset : v1_served en échec → refus, rien supprimé" bash -c '
  source ./install.sh; set +e; PROJECT=p; LOG=$(mktemp)
  docker() { echo "docker $*" >>"$LOG"; [[ $1 == volume && $2 == inspect ]] && { echo "permission denied" >&2; return 1; }; return 0; }
  migrate_reset 2>/dev/null; rc=$?
  [[ $rc == 1 ]] && ! grep -q "docker volume rm\|docker rm\|docker ps" "$LOG"'
# shellcheck disable=SC2016
t "migration_interrupted_check : v1_served en échec → refus sans consigne de retour, marqueur gardé" bash -c '
  source ./install.sh; set +e
  cd "$(mktemp -d)"; ENV_FILE=$PWD/.env; mkdir backups
  echo "abc123 main 0.4.2" >backups/.migration-in-progress; git() { echo def456; }
  docker() { echo "Cannot connect to the Docker daemon" >&2; return 1; }
  out=$( (migration_interrupted_check) 2>&1 ); rc=$?
  [[ $rc == 1 && $out == *"Docker ne répond pas"* && $out != *"git checkout main"* && -e backups/.migration-in-progress ]]'
# I1 : ./install.sh, backup et dns refusent une migration interrompue, avant tout compose
# $1 : commande (install|backup|dns), $2 : marqueur (1 = présent, HEAD ≠ départ)
entry_run() {
  CMD=$1 MARK=$2 bash -c '
    source ./install.sh; set +e
    cd "$(mktemp -d)"; STALMAIL_DIR=$PWD ENV_FILE=$PWD/.env; calls=$PWD/calls; mkdir backups; PROJECT=p
    [[ $MARK != 1 ]] || echo "abc123 main 0.4.2" >backups/.migration-in-progress
    echo "STALMAIL_VERSION='"'"'0.4.2'"'"'" >.env
    git() { echo def456; }
    docker() { [[ $1 == volume ]] && { echo "Error response from daemon: get x: no such volume" >&2; return 1; }; echo "docker $*" >>"$calls"; }
    compose() { echo "compose $*" >>"$calls"; }
    check_deps() { :; }; configure_env() { :; }; load_env() { MAIL_HOSTNAME=localhost STALWART_ADMIN=a:b API_URL=http://x; }; check_ports_disk() { :; }
    wait_http() { :; }; bootstrap_stalwart() { :; }; provision() { :; }; services_sync() { :; }; cron_cleanup() { :; }
    print_dns() { :; }; print_summary() { :; }; do_backup() { echo do_backup >>"$calls"; }; stalwart_api() { echo API >>"$calls"; return 1; }
    out=$( (cmd_$CMD) 2>&1 ); echo "rc=$?"; echo "$out"; cat "$calls" 2>/dev/null'
}
for c in install backup dns; do
  out=$(entry_run "$c" 1)
  t "$c : migration interrompue → consigne de retour" has "$out" "une mise à jour vers Stalwart 1.0 a été interrompue"
  # shellcheck disable=SC2016
  t "$c : migration interrompue → aucun compose, aucune sauvegarde, aucune API" bash -c '[[ $1 == *rc=1* ]] && ! grep -q "^compose \|^do_backup\|^API\|^docker " <<<"$1"' _ "$out"
done
# shellcheck disable=SC2016
t "install : sans marqueur → inchangé (compose up)" bash -c 'grep -q "^compose up -d --build --wait" <<<"$1" && [[ $1 == *rc=0* ]]' _ "$(entry_run install 0)"
# shellcheck disable=SC2016
t "backup : sans marqueur → inchangé (sauvegarde)" bash -c 'grep -q "^do_backup" <<<"$1" && [[ $1 == *rc=0* ]]' _ "$(entry_run backup 0)"
t "Compose : --wait-timeout lu sans grep -q (SIGPIPE sous pipefail)" bash -c '! grep -q "grep -q -- --wait-timeout" install.sh'
# 1.3.0 : Stalwart 1.2 — permissions des rôles posées pour un seul démarrage (jamais dans .env ni reprises du shell)
perms_run() {
  NEWV=$1 bash -c '
    source ./install.sh; set +e
    cd "$(mktemp -d)"; STALMAIL_DIR=$PWD ENV_FILE=$PWD/.env; log=$PWD/log
    docker() { :; }; v1_served() { echo non; }; old_volumes_cleanup() { :; }; health_check_on_disk() { :; }
    do_backup() { echo a.tar.gz; }; cmd_post_upgrade() { echo post >>"$log"; }
    upgrade_refresh() { echo "refresh $API_AUTH" >>"$log"; }
    stalwart_guard() { :; }; stalwart_migrates() { return 1; }
    stalwart_of() { [[ $1 == HEAD ]] && echo v1.0.3 || echo "$NEWV"; }
    load_env() { STALMAIL_VERSION=1.0.0 STALWART_ADMIN=a:b; }
    git() { case $1 in rev-parse) echo abc ;; symbolic-ref) echo main ;; esac; }
    compose() { echo "${STALMAIL_ROLE_PERMS:-}|$*" >>"$log"; }
    STALMAIL_HEALTH_CHECKED=1 cmd_apply_upgrade 1.0.0 1.0.1 >/dev/null 2>&1; cat "$log"'
}
t "apply-upgrade : Stalwart change → variable au premier démarrage, puis recréation sans" eq \
  "$(perms_run v1.2.4 | grep -v '|pull\||build' | tr '\n' ' ')" \
  "true|up -d --no-build --force-recreate --wait |up -d --no-build --force-recreate --wait stalwart post refresh a:b "
t "apply-upgrade : même Stalwart → variable jamais posée, pas de recréation, pas de refresh" eq \
  "$(perms_run v1.0.3 | grep -v '|pull\||build' | tr '\n' ' ')" \
  "|up -d --no-build --force-recreate --wait post "
refresh_run() { # $1 = réponse du faux stalwart_api à la 2e requête
  R2=$1 bash -c '
    source ./install.sh; set +e
    calls=$(mktemp); API_AUTH=a:b
    stalwart_api() { local req; req=$(cat); echo "${API_AUTH:-VIDE} $req" >>"$calls"
      if [[ $req == *updateRules* ]]; then echo "$R2"; else echo "{\"methodResponses\":[[\"x:Action/set\",{\"created\":{\"a\":{}}},\"a\"]]}"; fi; }
    out=$(upgrade_refresh 2>&1); echo "rc=$?"; echo "$out"; cat "$calls"'
}
out=$(refresh_run '{"methodResponses":[["x:Task/set",{"created":{"t":{"id":"x"}}},"t"]]}')
# shellcheck disable=SC2016
t "upgrade_refresh : UpdateApps puis updateRules, deux appels" bash -c \
  '[[ $(grep -c "^a:b " <<<"$1") == 2 && $(grep "^a:b " <<<"$1" | sed -n 1p) == *UpdateApps* && $(grep "^a:b " <<<"$1" | sed -n 2p) == *updateRules* && $1 == *rc=0* && $1 == *github.com* ]]' _ "$out"
out=$(refresh_run '{"methodResponses":[["x:Task/set",{"notCreated":{"t":{}}},"t"]]}')
t "upgrade_refresh : refus de l'API → rc 0 et avertissement" has "$out" "refusée"
# UpdateApps refusé : les règles antispam sont tout de même demandées
refresh_run1() {
  bash -c '
    source ./install.sh; set +e
    calls=$(mktemp); API_AUTH=a:b
    stalwart_api() { local req; req=$(cat); echo "$req" >>"$calls"
      if [[ $req == *UpdateApps* ]]; then echo "{\"methodResponses\":[[\"x:Action/set\",{\"notCreated\":{\"a\":{}}},\"a\"]]}"
      else echo "{\"methodResponses\":[[\"x:Task/set\",{\"created\":{\"t\":{}}},\"t\"]]}"; fi; }
    out=$(upgrade_refresh 2>&1); echo "rc=$?"; echo "$out"; cat "$calls"'
}
out=$(refresh_run1)
# shellcheck disable=SC2016
t "upgrade_refresh : UpdateApps refusé → updateRules tout de même envoyé, rc 0, avertissement" bash -c \
  '[[ $1 == *rc=0* && $1 == *refusée* && $1 == *updateRules* ]]' _ "$out"
# Ctrl-C pendant le démarrage qui pose la variable : le retour arrière ne la reprend pas
# shellcheck disable=SC2016
t "retour arrière : STALMAIL_ROLE_PERMS jamais transmis au compose up" bash -c '
  source ./install.sh; set +e
  cd "$(mktemp -d)"; log=$PWD/log
  archive=x.tar.gz prev_ref=main cur=1.0.0
  compose() { echo "${STALMAIL_ROLE_PERMS:-}|$*" >>"$log"; }; git() { :; }; restore_backup() { :; }
  health_check_on_disk() { :; }
  export STALMAIL_ROLE_PERMS=true
  ( rollback_upgrade ) >/dev/null 2>&1
  grep -q "^|up " "$log" && ! grep -q "^true|up" "$log"'
# shellcheck disable=SC2016
t "compose : variable du shell ignorée" bash -c '
  grep -qF "STALWART_UPDATE_ROLE_PERMISSIONS: \${STALMAIL_ROLE_PERMS:-}" docker-compose.yml \
    && [[ $(grep -c STALWART_UPDATE_ROLE_PERMISSIONS docker-compose.yml) == 1 ]] \
    && ! grep -v "^ *#" install.sh | grep -q STALWART_UPDATE_ROLE_PERMISSIONS \
    && STALMAIL_ROLE_PERMS=true bash -c "source ./install.sh; [[ -z \${STALMAIL_ROLE_PERMS:-} ]]"'
# validate_hostname, pick_public_ip, wizard validate|check
t "hostname valide" validate_hostname mail.exemple.fr
t "hostname localhost" validate_hostname localhost
t "hostname un seul label refusé" eq "$(validate_hostname mail >/dev/null; echo $?)" 1
t "hostname avec apostrophe refusé" eq "$(validate_hostname "mail.a'b.fr" >/dev/null; echo $?)" 1
t "hostname avec espace refusé" eq "$(validate_hostname "mail .a.fr" >/dev/null; echo $?)" 1
t "hostname label > 63 refusé" eq "$(validate_hostname "$(printf 'a%.0s' {1..64}).fr" >/dev/null; echo $?)" 1
t "pick_public_ip privée -> distante" eq "$(pick_public_ip 192.168.1.5 9.9.9.9)" 9.9.9.9
t "pick_public_ip CGNAT -> distante" eq "$(pick_public_ip 100.64.0.1 9.9.9.9)" 9.9.9.9
t "pick_public_ip 172.16/12 -> distante" eq "$(pick_public_ip 172.20.0.1 9.9.9.9)" 9.9.9.9
t "pick_public_ip vide -> distante" eq "$(pick_public_ip '' 9.9.9.9)" 9.9.9.9
t "pick_public_ip publique -> locale" eq "$(pick_public_ip 1.2.3.4 9.9.9.9)" 1.2.3.4
t "pick_public_ip 172.32 est publique" eq "$(pick_public_ip 172.32.0.1 9.9.9.9)" 172.32.0.1
wv() { MAIL_DOMAIN=a.fr MAIL_HOSTNAME=mail.a.fr ADMIN_EMAIL=z@a.fr ADMIN_EMAIL_PASSWORD=abcdefghijkl env "$@" bash ./install.sh wizard validate; }
t "wizard validate ok" eq "$(wv)" '{"ok":true}'
t "wizard validate email hors domaine" eq "$(wv ADMIN_EMAIL=z@b.fr | jq -r .field)" email
t "wizard validate nom avec apostrophe accepté" eq "$(wv ADMIN_NAME="Zoé O'Brien" | jq -r .ok)" true
t "wizard validate mot de passe relais avec apostrophe refusé" eq "$(wv RELAY_HOST=r.fr RELAY_PASS="a'b" | jq -r .field)" relay
t "wizard validate port relais invalide" eq "$(wv RELAY_HOST=r.fr RELAY_PORT=x | jq -r .field)" relay
for p in 0 65536 99999 123456; do
  t "wizard validate port relais $p refusé" eq "$(wv RELAY_HOST=r.fr RELAY_PORT=$p | jq -r .field)" relay
done
for p in 1 587 65535; do
  t "wizard validate port relais $p accepté" eq "$(wv RELAY_HOST=r.fr RELAY_PORT=$p | jq -r .ok)" true
done
t "wizard validate mot de passe absent refusé" eq "$(wv ADMIN_EMAIL_PASSWORD= | jq -r .field)" password
t "wizard validate mot de passe court refusé" eq "$(wv ADMIN_EMAIL_PASSWORD=court | jq -r .field)" password
t "wizard validate mot de passe apostrophe refusé" eq "$(wv ADMIN_EMAIL_PASSWORD="abcdefghijkl'm" | jq -r .field)" password
t "wizard validate mot de passe > 128 refusé" eq "$(wv ADMIN_EMAIL_PASSWORD="$(printf 'a%.0s' {1..129})" | jq -r .field)" password
t "wizard validate mot de passe 12 car. accepté" eq "$(wv ADMIN_EMAIL_PASSWORD=abcdefghijkl | jq -r .ok)" true
t "wizard validate nom > 100 refusé" eq "$(wv ADMIN_NAME="$(printf 'a%.0s' {1..101})" | jq -r .field)" name
t "wizard validate relais > 255 refusé" eq "$(wv RELAY_HOST=r.fr RELAY_USER="$(printf 'a%.0s' {1..256})" | jq -r .field)" relay
t "wizard validate domaine invalide" eq "$(wv MAIL_DOMAIN=a | jq -r .field)" domain
t "wizard validate hostname invalide" eq "$(wv MAIL_HOSTNAME=mail | jq -r .field)" hostname
t "wizard validate relais hôte invalide" eq "$(wv RELAY_HOST=r | jq -r .field)" relay
t "wizard validate premier champ fautif gagne" eq "$(wv MAIL_DOMAIN=a MAIL_HOSTNAME=m | jq -r .field)" domain
for f in MAIL_DOMAIN:domain MAIL_HOSTNAME:hostname ADMIN_EMAIL:email ADMIN_NAME:name RELAY_HOST:relay RELAY_USER:relay RELAY_PASS:relay ADMIN_EMAIL_PASSWORD:password; do
  t "wizard validate saut de ligne dans ${f%%:*}" eq "$(wv RELAY_HOST=r.fr "${f%%:*}=x"$'\n'"y" | jq -r .field)" "${f##*:}"
done
for h in 't*.fr' 'a?.fr' 'a[b].fr' 'a.fr.' '.a.fr' 'a..fr'; do
  t "hostname refusé : $h" eq "$(validate_hostname "$h" >/dev/null; echo $?)" 1
  t "wizard validate domaine refusé : $h" eq "$(wv MAIL_DOMAIN="$h" ADMIN_EMAIL="z@$h" | jq -r .field)" domain
done
t "wizard validate hostname point final" eq "$(wv MAIL_HOSTNAME=mail.a.fr. | jq -r .field)" hostname
t "wizard validate email point final" eq "$(wv ADMIN_EMAIL=z@a.fr. | jq -r .field)" email
for e in "z'x@a.fr" 'z$(x)@a.fr' 'z`x`@a.fr' 'z x@a.fr' 'z"x@a.fr' 'z\x@a.fr'; do
  t "wizard validate email refusé : $e" eq "$(wv ADMIN_EMAIL="$e" | jq -r .field)" email
done
t "wizard validate email hors domaine : message sans nom de variable" eq "$(wv ADMIN_EMAIL=z@b.fr | jq -r .error)" "l'adresse doit se terminer par @a.fr"
for e in .z@a.fr z.@a.fr admin@a.fr; do
  t "wizard validate email refusé : $e" eq "$(wv ADMIN_EMAIL="$e" | jq -r .field)" email
done
# Mot de passe valide (wv) : c'est bien le message de l'adresse qui est vérifié.
email_msgs_plain() {
  local e out
  for e in z@b.fr z@a.fr. "z x@a.fr" admin@a.fr .z@a.fr; do
    out=$(wv ADMIN_EMAIL="$e")
    [[ $(jq -r .field <<<"$out") == email && $(jq -r .error <<<"$out") != *ADMIN_* ]] || { echo "    $e : $out"; return 1; }
  done
}
t "wizard validate : messages d'adresse sans nom de variable" email_msgs_plain
t "wizard validate email local pointé accepté" eq "$(wv ADMIN_EMAIL=a.b+c@a.fr | jq -r .ok)" true
t "wizard check JSON" bash -c '
  source ./install.sh; set +e
  public_ip() { echo 1.2.3.4; }; resolve_a() { echo 1.2.3.4; }; resolve_ptr() { echo mail.a.fr; }
  probe_port25() { echo closed; }; df() { printf "Avail\n5000000\n"; }; ip() { echo "1.1.1.1 via 10.0.0.1 src 10.0.0.2"; }
  [[ $(MAIL_HOSTNAME=mail.a.fr cmd_wizard check) == "{\"ip\":\"1.2.3.4\",\"a\":\"1.2.3.4\",\"ptr\":\"mail.a.fr\",\"port25\":\"closed\",\"disk_free_kb\":5000000}" ]]'
t "wizard check PUBLIC_IP prioritaire" bash -c '
  source ./install.sh; set +e
  public_ip() { echo 1.2.3.4; }; resolve_a() { echo ""; }; resolve_ptr() { :; }; probe_port25() { echo ok; }
  df() { printf "Avail\n1\n"; }; ip() { echo "1.1.1.1 src 8.8.8.8"; }
  [[ $(PUBLIC_IP=5.6.7.8 MAIL_HOSTNAME=mail.a.fr cmd_wizard check | jq -r .ip) == 5.6.7.8 ]]'
t "STALMAIL_WIZARD=1 masque le mot de passe du résumé" bash -c '
  source ./install.sh; set +e
  MAIL_HOSTNAME=m.a.fr WEBMAIL_PORT=443 ADMIN_PORT=8443 USER_CREATED=1 ADMIN_EMAIL=z@a.fr ADMIN_EMAIL_PASSWORD=s3cretpass12
  [[ $(STALMAIL_WIZARD=1 print_summary 2>&1) != *"Mot de passe"* && $(print_summary 2>&1) == *"Mot de passe"* ]]'
t "STALMAIL_WIZARD=1 masque le mot de passe de l'administrateur Stalwart" bash -c '
  source ./install.sh; set +e; d=$(mktemp -d); trap "rm -rf $d" EXIT
  BOOTSTRAP_RESPONSE=$d/r STALWART_RECOVERY_ADMIN=
  env_set() { :; }; compose() { :; }; auth_status() { echo 200; }
  fin() { echo "{\"methodResponses\":[[\"x\",{\"updated\":{\"singleton\":{\"username\":\"admin\",\"secret\":\"S3cr3t-adm\"}}}]]}" >"$d/r"; bootstrap_finalize 2>&1; }
  w=$(STALMAIL_WIZARD=1 fin); n=$(fin)
  [[ $w != *S3cr3t-adm* && $w == *"Administrateur Stalwart : admin"* && $n == *"S3cr3t-adm"* ]]'
# dns_record_ok TYPE ATTENDU (valeurs lues sur stdin)
dkim='v=DKIM1; k=rsa; p=AAAA'
t "dns_record_ok TXT identique" bash -c 'source ./install.sh; set +e; dns_record_ok TXT "$1" <<<"$1"' _ "$dkim"
t "dns_record_ok TXT recolle les morceaux" bash -c 'source ./install.sh; set +e; dns_record_ok TXT "$1" <<<"v=DKIM1; k=rsa; p=\" \"AAAA"' _ "$dkim"
t "dns_record_ok TXT différent refusé" bash -c 'source ./install.sh; set +e; ! dns_record_ok TXT "$1" <<<"v=DKIM1; k=rsa; p=BBBB"' _ "$dkim"
t "dns_record_ok TXT absent refusé" bash -c 'source ./install.sh; set +e; ! dns_record_ok TXT "$1" </dev/null' _ "$dkim"
t "dns_record_ok MX avec point final" bash -c 'source ./install.sh; set +e; dns_record_ok MX "10 mail.a.fr" <<<"10 mail.a.fr."'
t "dns_record_ok MX sans point, casse ignorée" bash -c 'source ./install.sh; set +e; dns_record_ok MX "10 mail.a.fr." <<<"10 MAIL.a.fr"'
t "dns_record_ok MX autre hôte refusé" bash -c 'source ./install.sh; set +e; ! dns_record_ok MX "10 mail.a.fr" <<<"10 autre.a.fr."'
t "dns_record_ok CNAME cible égale" bash -c 'source ./install.sh; set +e; dns_record_ok CNAME "mail.a.fr." <<<"mail.a.fr"'
t "dns_record_ok CNAME : A vers ce serveur" bash -c 'source ./install.sh; set +e; MAIL_HOSTNAME=mail.a.fr PUBLIC_IP=1.2.3.4 dns_record_ok CNAME "mail.a.fr." <<<"1.2.3.4"'
t "dns_record_ok CNAME autre cible refusé" bash -c 'source ./install.sh; set +e; export MAIL_HOSTNAME=mail.a.fr PUBLIC_IP=1.2.3.4; ! dns_record_ok CNAME "mail.a.fr." <<<"x.b.fr."'
t "dns_record_ok A égal" bash -c 'source ./install.sh; set +e; dns_record_ok A 1.2.3.4 <<<"1.2.3.4"'
t "dns_record_ok A différent refusé" bash -c 'source ./install.sh; set +e; ! dns_record_ok A 1.2.3.4 <<<"5.6.7.8"'

# wizard dns : JSON (zone et résolution factices)
wdns='source ./install.sh; set +e; MAIL_DOMAIN=a.fr MAIL_HOSTNAME=mail.a.fr PUBLIC_IP=1.2.3.4 WEBMAIL_PORT=443
  load_env() { :; }; alpine_ready() { return 0; }
  dns_zone_lines() { printf "%s\n" "a.fr. MX   10 mail.a.fr." "sel._domainkey.a.fr. TXT  \"v=DKIM1; p=AA\"" "mta-sts.a.fr. CNAME mail.a.fr."; }'
t "wizard dns : ok / pas ok selon le DNS" bash -c "$wdns"'
  dns_authority() { echo 9.9.9.9; }
  dns_lookup() { case "$2 $3" in "MX a.fr") echo "10 mail.a.fr.";; "TXT sel._domainkey.a.fr") echo "v=DKIM1; p=ZZ";; "A mail.a.fr") echo 1.2.3.4;; esac; }
  out=$(cmd_wizard dns)
  [[ $(jq -c "[.records[]|[.type,.ok]]" <<<"$out") == "[[\"MX\",true],[\"TXT\",false],[\"CNAME\",false],[\"A\",true]]" ]] \
  && [[ $(jq -r ".readable, .records[1].name, .records[1].value" <<<"$out" | tr "\n" " ") == "true sel._domainkey.a.fr v=DKIM1; p=AA " ]]'
t "wizard dns : autorité illisible" bash -c "$wdns"'
  dns_authority() { return 1; }
  out=$(cmd_wizard dns)
  [[ $(jq -c "[.readable, ([.records[].ok]|any), (.records|length)]" <<<"$out") == "[false,false,4]" ]]'
t "wizard dns : zone lue avec l admin de .env (API_AUTH)" bash -c "$wdns"'
  load_env() { STALWART_ADMIN=admin:s3cret; }; dns_authority() { return 1; }
  dns_zone_lines() { [[ ${API_AUTH:-} == admin:s3cret ]] && echo "a.fr. MX 10 mail.a.fr."; }
  out=$(cmd_wizard dns) && [[ $(jq ".records | length" <<<"$out") == 2 ]]'

# compose : surcharge seulement si l'assistant tourne (.setup/active et server.pid vivant)
cws='source ./install.sh; set +e; d=$(mktemp -d); trap "rm -rf $d" EXIT
  mkdir -p "$d/bin" "$d/.setup" "$d/proc/42"; STALMAIL_DIR=$d STALMAIL_PROC=$d/proc ENV_FILE=/dev/null
  printf "#!/bin/sh\necho \"\$@\" >> %s/args\n" "$d" > "$d/bin/docker"; chmod +x "$d/bin/docker"; PATH=$d/bin:$PATH'
t "compose sans .setup/active : sans surcharge" bash -c "$cws"'
  compose ps; ! grep -q compose.setup.yml "$d/args"'
t "compose avec .setup/active et assistant vivant : surcharge" bash -c "$cws"'
  touch "$d/.setup/active"; echo 42 > "$d/.setup/server.pid"; printf "python3\0/x/setup/server.py\0" > "$d/proc/42/cmdline"
  compose ps; grep -q -- "-f $d/docker-compose.yml -f $d/compose.setup.yml" "$d/args" && [[ -e $d/.setup/active ]]'
t "compose : pid mort ou autre processus → .setup/active supprimé, sans surcharge" bash -c "$cws"'
  touch "$d/.setup/active"; echo 42 > "$d/.setup/server.pid"; printf "bash\0" > "$d/proc/42/cmdline"
  compose ps; ! grep -q compose.setup.yml "$d/args" && [[ ! -e $d/.setup/active ]]'
t "compose : active sans server.pid → supprimé" bash -c "$cws"'
  touch "$d/.setup/active"; compose ps; ! grep -q compose.setup.yml "$d/args" && [[ ! -e $d/.setup/active ]]'

# setup_alive : un élément de argv se termine par /setup/server.py, lancé par python (pas un éditeur ouvert dessus)
sa='source ./install.sh; set +e; d=$(mktemp -d); trap "rm -rf $d" EXIT
  mkdir -p "$d/.setup" "$d/proc/42"; STALMAIL_DIR=$d STALMAIL_PROC=$d/proc; echo 42 > "$d/.setup/server.pid"'
t "setup_alive : python3 /chemin/setup/server.py" bash -c "$sa"'
  printf "python3\0-I\0/x/setup/server.py\0--dir\0/x\0" > "$d/proc/42/cmdline"; setup_alive'
t "setup_alive : vim setup/server.py n'est pas l'assistant" bash -c "$sa"'
  printf "vim\0setup/server.py\0" > "$d/proc/42/cmdline"; ! setup_alive'
t "setup_alive : vim /x/setup/server.py n'est pas l'assistant" bash -c "$sa"'
  printf "vim\0/x/setup/server.py\0" > "$d/proc/42/cmdline"; ! setup_alive'
t "setup_alive : nom approchant refusé" bash -c "$sa"'
  printf "python3\0/x/setup/server.py.bak\0" > "$d/proc/42/cmdline"; ! setup_alive'

# setup-web : docker, curl, python3, setsid, sleep factices (PATH) ; le code n'apparaît dans aucun argument.
sw='source ./install.sh; set +e; d=$(mktemp -d); trap "rm -rf $d" EXIT
  mkdir -p "$d/bin" "$d/proc" "$d/setup"; cd "$d"; echo 1.4.0 > VERSION; REALPY=$(command -v python3)
  STALMAIL_DIR=$d STALMAIL_PROC=$d/proc ENV_FILE=.env PUBLIC_IP=203.0.113.5; export D=$d REALPY
  cat > bin/docker <<\EOF
#!/bin/bash
echo "docker $*" >> "$D/args"
[[ $1 == run ]] && echo "site=$SETUP_SITE tls=$SETUP_TLS" > "$D/runenv"
[[ $1 == inspect && ! -e $D/caddy_here ]] && exit 1
[[ -e $D/up_fail && " $* " == *" --wait "* ]] && exit 1
[[ $1 == logs ]] && { echo "{\"level\":\"error\",\"msg\":\"challenge failed\",\"error\":\"acme: timeout\"}"; echo "serving initial configuration"; }
[[ " $* " == *" ps -q stalmail-web "* && -e $D/web_running ]] && echo abc123
exit 0
EOF
  cat > bin/curl <<\EOF
#!/bin/bash
echo "curl $*" >> "$D/args"
[[ $* == *ipify* ]] && { echo "${IPIFY:-}"; exit 0; }
[[ -e $D/hup && $* == */setup/* ]] && { kill -HUP "$(cat "$D/hup")"; exit 7; }
[[ ! -e $D/cert_fail ]]
EOF
  cat > bin/python3 <<\EOF
#!/bin/bash
echo "python3 $*" >> "$D/args"
[[ $1 == -c ]] && echo ABCDE-FGHJK
exit 0
EOF
  cat > bin/setsid <<\EOF
#!/bin/bash
echo "setsid $*" >> "$D/args"
echo "code=$STALMAIL_SETUP_CODE" > "$D/env"
[[ ! -e /proc/$$/fd/9 ]] || touch "$D/fd9"
echo "serveur lancé : $*"
[[ -e $D/nosock ]] && exit 0
while (($#)); do [[ $1 == --socket ]] && s=$2; shift; done
echo 4242 > "$D/.setup/server.pid"; mkdir -p "$D/proc/4242"; printf "python3\0%s\0" "$D/setup/server.py" > "$D/proc/4242/cmdline"
"$REALPY" -c "import socket,sys; socket.socket(socket.AF_UNIX).bind(sys.argv[1])" "$s"
EOF
  printf "#!/bin/sh\nexit 0\n" > bin/sleep
  chmod +x bin/*; PATH=$d/bin:$PATH
  kill() { echo "kill $*" >> "$d/kills"; rm -rf "${d:?}/proc/$1"; }
  nocode() { ! grep -q ABCDE-FGHJK "$d/args"; }'
t "setup-web : déjà installé (.setup/done) → message, code 0, rien lancé, volume du certificat retiré" bash -c "$sw"'
  mkdir .setup; touch .setup/done; echo "MAIL_HOSTNAME='"'"'mail.a.fr'"'"'" > .env
  out=$(cmd_setup_web 2>&1) && [[ $out == *"déjà installé sur ce serveur : https://mail.a.fr/"* ]] \
  && ! grep -qE "^(docker (run|build|rm)|setsid)" "$d/args" && grep -qx "docker volume rm -f stalmail-setup-caddy-data" "$d/args"'
t "setup-web : .env sans state.json → déjà installé" bash -c "$sw"'
  echo "MAIL_HOSTNAME='"'"'mail.a.fr'"'"'" > .env
  out=$(cmd_setup_web 2>&1) && [[ $out == *"déjà installé"* ]] && ! grep -qE "^(docker (run|build|rm)|setsid)" "$d/args"'
t "setup-web : déjà installé, Caddy temporaire présent → volume gardé" bash -c "$sw"'
  mkdir .setup; touch .setup/done caddy_here; echo "MAIL_HOSTNAME='"'"'mail.a.fr'"'"'" > .env
  out=$(cmd_setup_web 2>&1) && [[ $out == *"déjà installé"* ]] && ! grep -q "volume rm" "$d/args"'
t "setup-web phase ip : build, puis Caddy temporaire (ports publiés, socket en :ro, admin off)" bash -c "$sw"'
  out=$(cmd_setup_web 2>&1) || { echo "$out"; exit 1; }
  b=$(grep -n "^docker build -t stalmail-web:1.4.0 $d\$" args | cut -d: -f1); r=$(grep -n "^docker run -d --name stalmail-setup-caddy " args | cut -d: -f1)
  [[ -n $b && -n $r ]] && ((b < r)) && grep -q "^docker rm -f stalmail-setup-caddy" args \
  && grep "^docker run" args | grep -q -- "-p 0.0.0.0:80:80 -p 0.0.0.0:443:443 --restart no -v $d/.setup/run:/run/stalmail-setup:ro -v $d/setup/Caddyfile:/etc/caddy/Caddyfile:ro -v stalmail-setup-caddy-data:/data -e SETUP_SITE -e SETUP_TLS stalmail-web:1.4.0$" \
  && ! grep -q -- "--network" args && [[ $(cat runenv) == "site=203.0.113.5 tls=ip" ]] \
  && grep -q "^setsid python3 $d/setup/server.py --dir $d --socket $d/.setup/run/setup.sock --public-ip 203.0.113.5 --site 203.0.113.5$" args \
  && grep -q "^curl -fsS --max-time 5 -o /dev/null https://203.0.113.5/setup/$" args \
  && [[ $(cat env) == code=ABCDE-FGHJK ]] && nocode && [[ $(grep -c ABCDE-FGHJK <<<"$out") == 1 ]] \
  && [[ $out == *"https://203.0.113.5/setup/"* && $out == *"gardez ce code pour vous"* ]] \
  && [[ $(stat -c %a .setup) == 700 && $(stat -c %a .setup/server.log) == 600 ]]'
t "setup-web : STALMAIL_SETUP_IMAGE → pas de build" bash -c "$sw"'
  STALMAIL_SETUP_IMAGE=img:test cmd_setup_web >/dev/null 2>&1 && ! grep -q "^docker build" args && grep -q "^docker run .* img:test$" args'
t "setup-web : state.json mais stalmail arrêté → phase ip" bash -c "$sw"'
  mkdir .setup; echo "{}" > .setup/state.json; echo "MAIL_HOSTNAME='"'"'mail.a.fr'"'"'" > .env
  cmd_setup_web >/dev/null 2>&1 && grep -q "^docker run -d --name stalmail-setup-caddy" args'
t "setup-web : ancien assistant en phase nom arrêté avant le choix de la phase (son arrêt relance stalmail-web)" bash -c "$sw"'
  mkdir -p .setup proc/77; echo 77 > .setup/server.pid; printf "python3\0%s/setup/server.py\0" "$d" > proc/77/cmdline
  echo "{}" > .setup/state.json; echo "MAIL_HOSTNAME='"'"'mail.a.fr'"'"'" > .env
  kill() { echo "kill $*" >> "$d/kills"; rm -rf "${d:?}/proc/$1"; touch "$d/web_running"; } # wizard detach
  out=$(cmd_setup_web 2>&1) || { echo "$out"; exit 1; }
  grep -q "^kill 77$" kills && ! grep -qE "^docker (run|build)" args && [[ $out == *"https://mail.a.fr/setup/"* ]]'
t "setup-web phase name : surcharge compose, pas de Caddy temporaire" bash -c "$sw"'
  mkdir .setup; echo "{}" > .setup/state.json; echo "MAIL_HOSTNAME='"'"'mail.a.fr'"'"'" > .env; touch web_running
  out=$(cmd_setup_web 2>&1) || { echo "$out"; exit 1; }
  ! grep -qE "^docker (run|build|rm)" args && [[ -e .setup/active ]] \
  && grep -q -- "-f $d/docker-compose.yml -f $d/compose.setup.yml .* up -d --no-deps --wait stalmail-web$" args \
  && [[ $out == *"https://mail.a.fr/setup/"* ]] && nocode && [[ $(cat env) == code=ABCDE-FGHJK ]]'
t "setup-web : certificat non obtenu → tout arrêté, erreurs ACME, commande de secours, code 1" bash -c "$sw"'
  touch cert_fail; out=$(cmd_setup_web 2>&1); rc=$?
  ((rc == 1)) && [[ $out == *"| sudo bash -s -- --hostname mail.votre-domaine.fr"* && $out == *"acme: timeout"* && $out != *"serving initial"* ]] \
  && [[ $(grep -c "^curl .*/setup/" args) -ge 20 ]] \
  && l=$(grep -n "^docker logs stalmail-setup-caddy" args | cut -d: -f1) && r=$(grep -n "^docker rm -f stalmail-setup-caddy" args | tail -n 1 | cut -d: -f1) \
  && ((l < r)) && grep -q "^docker volume rm -f stalmail-setup-caddy-data" args && grep -q "^kill 4242" kills && nocode && [[ $out != *ABCDE-FGHJK* ]]'
t "setup-web : socket absent → échec clair, pas de Caddy" bash -c "$sw"'
  touch nosock; out=$(cmd_setup_web 2>&1); rc=$?
  ((rc == 1)) && [[ $out == *"server.log"* ]] && ! grep -q "^docker run" args'
t "setup-web : socket périmé supprimé avant le lancement" bash -c "$sw"'
  mkdir -p .setup/run; "$REALPY" -c "import socket,sys; socket.socket(socket.AF_UNIX).bind(sys.argv[1])" .setup/run/setup.sock; touch nosock
  (cmd_setup_web >/dev/null 2>&1); [[ $? == 1 ]] && ! grep -q "^docker run" args'
t "setup-web : assistant précédent arrêté" bash -c "$sw"'
  mkdir -p .setup proc/77; echo 77 > .setup/server.pid; printf "python3\0%s/setup/server.py\0" "$d" > proc/77/cmdline
  cmd_setup_web >/dev/null 2>&1 && grep -q "^kill 77$" kills'
t "setup-web : autre processus sous ce pid → pas tué" bash -c "$sw"'
  mkdir -p .setup proc/77; echo 77 > .setup/server.pid; printf "vim\0setup/server.py\0" > proc/77/cmdline
  cmd_setup_web >/dev/null 2>&1 && ! grep -q "^kill 77" kills 2>/dev/null'
t "setup-web : nom de secours dont l'A désigne ce serveur" bash -c "$sw"'
  resolve_a() { echo 203.0.113.5; }
  out=$(STALMAIL_SETUP_HOSTNAME=mail.a.fr cmd_setup_web 2>&1) && [[ $(cat runenv) == "site=mail.a.fr tls=name" ]] \
  && grep -q -- "--site mail.a.fr$" args && [[ $out == *"https://mail.a.fr/setup/"* ]]'
t "setup-web : nom de secours sans le bon A → refus expliqué" bash -c "$sw"'
  resolve_a() { echo 198.51.100.1; }
  out=$(STALMAIL_SETUP_HOSTNAME=mail.a.fr cmd_setup_web 2>&1); [[ $? == 1 && $out == *"A"*"203.0.113.5"* ]] && ! grep -q "^setsid" args'
t "setup-web : nom de secours invalide refusé" bash -c "$sw"'
  out=$(STALMAIL_SETUP_HOSTNAME="a.fr}x" cmd_setup_web 2>&1); [[ $? == 1 ]] && ! grep -q "^setsid" args'
t "setup-web : SETUP_TLS inconnu refusé" bash -c "$sw"'
  (SETUP_TLS=bidon cmd_setup_web >/dev/null 2>&1); [[ $? == 1 ]] && ! grep -qs "^setsid" args'
t "setup-web : SETUP_TLS=internal → curl -k" bash -c "$sw"'
  SETUP_TLS=internal cmd_setup_web >/dev/null 2>&1 && grep -q "^curl -fsS --max-time 5 -o /dev/null -k https://203.0.113.5/setup/$" args'
t "setup-web : IP locale publique ≠ ipify sans PUBLIC_IP → arrêt" bash -c "$sw"'
  unset PUBLIC_IP; local_ipv4() { echo 198.51.100.7; }; export IPIFY=203.0.113.9
  out=$(cmd_setup_web 2>&1); [[ $? == 1 && $out == *PUBLIC_IP* ]] && ! grep -q "^setsid" args'
t "setup-web : IP locale privée → IP vue de l extérieur" bash -c "$sw"'
  unset PUBLIC_IP; local_ipv4() { echo 10.0.0.2; }; export IPIFY=203.0.113.9
  cmd_setup_web >/dev/null 2>&1 && grep -q -- "--public-ip 203.0.113.9 --site 203.0.113.9$" args'
t "setup-web : PUBLIC_IP invalide refusée" bash -c "$sw"'
  (PUBLIC_IP="1.2.3.4 x" cmd_setup_web >/dev/null 2>&1); [[ $? == 1 ]] && ! grep -q "^setsid" args'
t "setup-web : installation en cours (assistant vivant) → refus, rien d'arrêté ni lancé" bash -c "$sw"'
  mkdir -p .setup proc/77; echo 77 > .setup/server.pid; printf "python3\0%s/setup/server.py\0" "$d" > proc/77/cmdline
  for st in "{\"running\":true}" "{\"running\":false,\"switching\":true}"; do
    echo "$st" > .setup/state.json; out=$( (cmd_setup_web) 2>&1); rc=$?
    ((rc == 1)) && [[ $out == *"une installation est en cours"* && $out == *"ne peut pas être réaffiché"* ]] || exit 1
  done
  [[ ! -e kills ]] && ! grep -qE "^(docker (run|build|rm)|setsid)" args'
t "setup-web : état « running » d'un assistant mort → relance permise" bash -c "$sw"'
  mkdir .setup; echo "{\"running\":true}" > .setup/state.json; cmd_setup_web >/dev/null 2>&1 && grep -q "^setsid" args'
t "setup-web : Caddy précédent retiré avant le serveur (même s'il ne démarre pas)" bash -c "$sw"'
  touch nosock; (cmd_setup_web >/dev/null 2>&1)
  r=$(grep -n "^docker rm -f stalmail-setup-caddy" args | head -n 1 | cut -d: -f1); l=$(grep -n "^setsid" args | cut -d: -f1)
  [[ -n $r && -n $l ]] && ((r < l))'
t "setup-web : SIGHUP pendant l attente du certificat → tout arrêté sauf le certificat, pas de code" bash -c "$sw"'
  out=$(echo "$BASHPID" > hup; cmd_setup_web 2>&1); rc=$?
  ((rc == 130)) && grep -q "^docker rm -f stalmail-setup-caddy" <(sed -n "/^docker run/,\$p" args) \
  && ! grep -q "^docker volume rm" args && grep -q "^kill 4242" kills && [[ $out != *ABCDE-FGHJK* ]]'
t "setup-web phase name : échec de compose up → stalmail-web relancé sans la surcharge" bash -c "$sw"'
  mkdir .setup; echo "{}" > .setup/state.json; echo "MAIL_HOSTNAME='"'"'mail.a.fr'"'"'" > .env; touch web_running up_fail
  out=$( (cmd_setup_web) 2>&1); rc=$?
  ((rc == 1)) && [[ ! -e .setup/active ]] && grep -q "^kill 4242" kills \
  && tail -n 1 args | grep -q "up -d --no-deps stalmail-web$" && ! tail -n 1 args | grep -q compose.setup.yml && [[ $out != *ABCDE-FGHJK* ]]'
t "setup-web : second lancement simultané refusé" bash -c "$sw"'
  mkdir .setup; exec 8>.setup/launch.lock; flock -n 8
  out=$( (cmd_setup_web) 2>&1); [[ $? == 1 && $out == *"un autre ./install.sh setup-web est en cours"* ]] && ! grep -qs "^setsid" args'
t "setup-web : verrou de lancement non hérité par le serveur, code absent de server.log" bash -c "$sw"'
  cmd_setup_web >/dev/null 2>&1 && [[ ! -e fd9 ]] && grep -q "serveur lancé" .setup/server.log && ! grep -q ABCDE-FGHJK .setup/server.log'
t "usage : setup-web listé" bash -c 'source ./install.sh; set +e; grep -q "setup-web" <<<"$(main nimporte 2>&1)"'


# Certificat du nom introuvable : cause en clair tirée du journal de Caddy (stalmail-web).
tc() { bash -c 'source ./install.sh; set +e; tls_cause' <<<"$1"; }
L429='{"level":"error","ts":1,"logger":"tls.obtain","msg":"could not get certificate from issuer","identifier":"mail.ex.fr","error":"HTTP 429 urn:ietf:params:acme:error:rateLimited - too many certificates (5) already issued for this exact set of identifiers in the last 168h0m0s"}'
LCAA='{"level":"error","ts":1,"logger":"tls.obtain","msg":"could not get certificate from issuer","error":"HTTP 403 urn:ietf:params:acme:error:caa - CAA record for ex.fr prevents issuance"}'
LDNS='{"level":"error","ts":1,"logger":"tls.obtain","msg":"could not get certificate from issuer","error":"HTTP 400 urn:ietf:params:acme:error:dns - DNS problem: NXDOMAIN looking up A for mail.ex.fr"}'
LUNA='{"level":"error","ts":1,"logger":"tls.issuance.acme.acme_client","msg":"challenge failed","problem":{"type":"urn:ietf:params:acme:error:unauthorized"}}'
LOK='{"level":"info","ts":1,"logger":"tls.obtain","msg":"certificate obtained successfully","identifier":"mail.ex.fr"}'
t "tls_cause : limite de Let's Encrypt" has "$(tc "$L429")" "trop de certificats pour ce nom cette semaine"
t "tls_cause : CAA" eq "$(tc "$LCAA")" "un enregistrement CAA interdit Let's Encrypt"
t "tls_cause : DNS" eq "$(tc "$LDNS")" "le nom ne mène pas encore à ce serveur"
t "tls_cause : défi refusé" eq "$(tc "$LUNA")" "le nom ne mène pas encore à ce serveur"
t "tls_cause : dernier échec retenu" eq "$(tc "$L429"$'\n'"$LCAA")" "un enregistrement CAA interdit Let's Encrypt"
t "tls_cause : aucun échec → rien" eq "$(tc "$LOK")" ""
# shellcheck disable=SC2016
wcc() { L=$1 RC=${2:-60} bash -c 'source ./install.sh; set +e; curl() { return "$RC"; }
  compose() { [[ $1 == logs ]] && printf "%s\n" "$L"; }
  MAIL_HOSTNAME=mail.ex.fr WEBMAIL_PORT=443 TLS_MODE=auto web_cert_check; echo "rc=$?"' 2>&1; }
t "web_cert_check : certificat refusé → cause affichée" has "$(wcc "$L429")" "Attention : le certificat HTTPS de mail.ex.fr n'est pas (encore) valide : Let's Encrypt a déjà délivré"
t "web_cert_check : certificat refusé → code 1" has "$(wcc "$L429")" "rc=1"
t "web_cert_check : poignée de main refusée (curl 35) → cause lue" has "$(wcc "$LCAA" 35)" "un enregistrement CAA interdit"
# shellcheck disable=SC2016
t "web_cert_check : journal des 15 dernières minutes seulement" has "$(bash -c 'source ./install.sh; set +e; curl() { return 60; }
  compose() { echo "compose $*" >&3; }; MAIL_HOSTNAME=m WEBMAIL_PORT=443 web_cert_check' 3>&1 2>/dev/null)" "compose logs --no-color --no-log-prefix --since 15m stalmail-web"
t "web_cert_check : connexion refusée (curl 7) → pas d'accusation de Let's Encrypt" bash -c 'o=$1; [[ $o == *"ne répond pas en HTTPS"*"code 7"* && $o != *"Let'"'"'s Encrypt"* ]]' _ "$(wcc "$L429" 7)"
# shellcheck disable=SC2016
t "web_cert_check : certificat valide → silence" eq "$(bash -c 'source ./install.sh; set +e; curl() { return 0; }; MAIL_HOSTNAME=mail.ex.fr web_cert_check; echo "rc=$?"' 2>&1)" "rc=0"
# shellcheck disable=SC2016
t "install (assistant) : marqueur de stabilité de stalmail-web après services_sync, avant Stalwart" bash -c '
  out=$(bash -c '"'"'source ./install.sh; set +e
    check_deps() { :; }; migration_interrupted_check() { :; }; configure_env() { :; }; load_env() { MAIL_HOSTNAME=localhost API_URL=http://x; }; check_ports_disk() { :; }
    compose() { echo "compose $*"; }; services_sync() { echo sync; }; wait_http() { echo wait_http; }; bootstrap_stalwart() { :; }; provision() { :; }
    cron_cleanup() { :; }; print_dns() { :; }; print_summary() { :; }; STALMAIL_WIZARD=1 cmd_install'"'"' 2>&1)
  [[ $(grep -E "^(Construction|sync|::stalmail-web-stable|wait_http)" <<<"$out" | tr "\n" "|") == "Construction et démarrage des conteneurs…|sync|::stalmail-web-stable|wait_http|" ]]'
# shellcheck disable=SC2016
t "install (ligne de commande) : pas de marqueur" bash -c '! bash -c '"'"'source ./install.sh; set +e
    check_deps() { :; }; migration_interrupted_check() { :; }; configure_env() { :; }; load_env() { MAIL_HOSTNAME=localhost API_URL=http://x; }; check_ports_disk() { :; }
    compose() { :; }; services_sync() { :; }; wait_http() { :; }; bootstrap_stalwart() { :; }; provision() { :; }
    cron_cleanup() { :; }; print_dns() { :; }; print_summary() { :; }; cmd_install'"'"' 2>&1 | grep -q stalmail-web-stable'

# --- restore ---
# rs_archive FICHIER CONTENU_ENV : archive de sauvegarde de test (volumes.tar.gz valide) ; CONTENU_ENV « - » : pas de env.
rs_archive() {
  local d; d=$(mktemp -d)
  echo x >"$d/f"; tar czf "$d/volumes.tar.gz" -C "$d" f
  if [[ $2 == - ]]; then tar czf "$1" -C "$d" volumes.tar.gz; else printf '%s\n' "$2" >"$d/env"; tar czf "$1" -C "$d" volumes.tar.gz env; fi
}
# rs ARCHIVE : cmd_restore avec des faux ; sortie, « rc=N », puis « -- » et les appels qui modifient quelque chose.
# Réglages : RS_NOENV=1 (pas de .env), RS_TAG=0 (étiquette absente), RS_ANC=0 (non ancêtre), RS_CO=1 (checkout en échec), RS_RB=1 / RS_HC=1
# (restore_backup / santé en échec), RS_NO=1 (confirmation refusée, invite affichée), RS_SETUP=1 (assistant actif),
# RS_BK=1 (do_backup en échec), RS_LOG=1 (backups/restore.log affiché à la fin).
rs() {
  RS_ARCHIVE=$1 bash -c '
    source ./install.sh; set +e
    d=$(mktemp -d); cd "$d"; mkdir backups; STALMAIL_DIR=$d STALMAIL_SELF_COPY=$(mktemp); ENV_FILE=$d/.env
    [[ ${RS_NOENV:-} == 1 ]] || : >"$ENV_FILE"
    echo 1.7.1 >VERSION
    calls=$(mktemp)
    load_env() { API_URL=http://x; }; migration_interrupted_check() { :; }; setup_alive() { [[ ${RS_SETUP:-} == 1 ]]; }
    git() { case $1 in
        rev-parse) [[ ${RS_TAG:-1} == 1 ]] ;; merge-base) [[ ${RS_ANC:-1} == 1 ]] ;; symbolic-ref) echo main ;;
        *) echo "git $*" >>"$calls"; [[ ${RS_CO:-} != 1 ]] ;; esac; }
    if [[ ${RS_NO:-} == 1 ]]; then confirm() { echo "invite : $1"; die annulé; }; fi
    do_backup() { echo do_backup >>"$calls"; [[ ${RS_BK:-} != 1 ]] && echo backups/avant.tar.gz; }
    compose() { echo "compose $*" >>"$calls"; }
    restore_backup() { echo "restore_backup $1" >>"$calls"; [[ ${RS_RB:-} != 1 ]]; }
    health_check_on_disk() { echo health >>"$calls"; [[ ${RS_HC:-} != 1 ]]; }
    out=$( (cmd_restore "$RS_ARCHIVE") 2>&1 ); rc=$?
    printf "%s\nrc=%s\n--\n" "$out" "$rc"; cat "$calls"
    [[ ${RS_LOG:-} != 1 ]] || cat backups/restore.log'
}
rsd=$(mktemp -d)
rs_archive "$rsd/20261229T101500Z.tar.gz" "STALMAIL_VERSION='1.7.1'"
rs_archive "$rsd/autre.tar.gz" "STALMAIL_VERSION='1.7.0'"
rs_archive "$rsd/ancienne.tar.gz" "STALMAIL_VERSION='0.4.2'"
rs_archive "$rsd/sans-env.tar.gz" -
rs_archive "$rsd/sans-version.tar.gz" "MAIL_HOSTNAME='m'"
head -c 100 "$rsd/autre.tar.gz" >"$rsd/corrompue.tar.gz"
# Refus : message attendu, code ≠ 0, aucun appel qui modifie (rien après « -- »).
rs_refused() { local o=$1 want=$2; [[ $o == *"$want"* && $o != *$'\nrc=0\n'* && $o == *$'\n--' ]] || { printf '%s\n' "$o"; return 1; }; }
t "restore : sans argument → usage" rs_refused "$(rs "")" "usage : "
t "restore : archive absente → refus" rs_refused "$(rs "$rsd/absente.tar.gz")" "absente.tar.gz"
t "restore : archive illisible → refus" rs_refused "$(rs "$rsd/corrompue.tar.gz")" "illisible"
t "restore : archive sans env → refus" rs_refused "$(rs "$rsd/sans-env.tar.gz")" "illisible"
t "restore : env sans STALMAIL_VERSION → refus" rs_refused "$(rs "$rsd/sans-version.tar.gz")" "STALMAIL_VERSION"
rs_old() { local o; o=$(RS_NOENV=1 rs "$rsd/ancienne.tar.gz"); rs_refused "$o" "Sauvegarde d'avant la 1.0.0" && [[ $o != *"installez d"* ]]; }
t "restore : version 0.4.2 → renvoi au README, avant la consigne d'installation" rs_old
t "restore : pas de .env → installez d'abord" rs_refused "$(RS_NOENV=1 rs "$rsd/autre.tar.gz")" "installez d'abord : ./install.sh, puis relancez"
t "restore : assistant web actif → refus" rs_refused "$(RS_SETUP=1 rs "$rsd/autre.tar.gz")" "assistant"
t "restore : étiquette absente → git fetch --tags" rs_refused "$(RS_TAG=0 rs "$rsd/autre.tar.gz")" "git fetch --tags"
t "restore : étiquette non ancêtre → refus" rs_refused "$(RS_ANC=0 rs "$rsd/autre.tar.gz")" "1.7.0"
out=$(RS_NO=1 rs "$rsd/20261229T101500Z.tar.gz")
t "restore : confirmation refusée → rien modifié" rs_refused "$out" "annulé"
t "restore : invite avec la date, la version et l'avertissement" bash -c \
  '[[ $1 == *"invite : "*"29/12/2026 à 10:15"*"1.7.1"*"courrier reçu depuis"* ]] || { echo "$1"; exit 1; }' _ "$out"
out=$(STALMAIL_ASSUME_YES=1 rs "$rsd/20261229T101500Z.tar.gz")
t "restore même version : sauvegarde, restauration, redémarrage, santé, sans checkout" eq "${out#*$'\n'rc=}" "0
--
do_backup
compose down
restore_backup $rsd/20261229T101500Z.tar.gz
compose up -d --build --force-recreate --wait
health"
out=$(STALMAIL_ASSUME_YES=1 rs "$rsd/autre.tar.gz")
t "restore autre version : checkout entre compose down et restore_backup" eq "${out#*$'\n'rc=}" "0
--
do_backup
compose down
git checkout -q v1.7.0
restore_backup $rsd/autre.tar.gz
compose up -d --build --force-recreate --wait
health"
t "restore autre version : retour à la dernière version annoncé" bash -c '[[ $1 == *"upgrade latest"* ]]' _ "$out"
t "restore autre version : annulation par git checkout de la version d'avant" \
  has "$out" "git checkout main, puis ./install.sh restore backups/avant.tar.gz"
t "restore autre version : version d'avant dans la ligne « terminée » du journal" bash -c \
  '[[ $1 == *"terminée"*"git checkout main, puis ./install.sh restore"* ]] || { echo "$1"; exit 1; }' _ "$(RS_LOG=1 STALMAIL_ASSUME_YES=1 rs "$rsd/autre.tar.gz")"
out=$(RS_BK=1 STALMAIL_ASSUME_YES=1 rs "$rsd/autre.tar.gz")
t "restore : do_backup en échec → refus, état de Stalwart à vérifier, aucun compose down" bash -c \
  '[[ $1 == *"docker compose ps"* && $1 != *$'"'"'\nrc=0\n'"'"'* && ${1#*$'"'"'\n--\n'"'"'} == do_backup ]] || { echo "$1"; exit 1; }' _ "$out"
out=$(RS_RB=1 STALMAIL_ASSUME_YES=1 rs "$rsd/autre.tar.gz")
t "restore : restore_backup en échec → rc ≠ 0, archive d'avant nommée, pas de santé" bash -c \
  '[[ $1 == *"backups/avant.tar.gz"* && $1 == *"git checkout main"* && $1 != *$'"'"'\nrc=0\n'"'"'* && $1 != *health* ]] || { echo "$1"; exit 1; }' _ "$out"
out=$(RS_HC=1 STALMAIL_ASSUME_YES=1 rs "$rsd/autre.tar.gz")
t "restore : santé en échec → rc ≠ 0, archive d'avant nommée" bash -c \
  '[[ $1 == *"backups/avant.tar.gz"* && $1 != *$'"'"'\nrc=0\n'"'"'* && $1 == *health ]] || { echo "$1"; exit 1; }' _ "$out"
out=$(RS_CO=1 STALMAIL_ASSUME_YES=1 rs "$rsd/autre.tar.gz")
t "restore : git checkout en échec → services relancés, rien restauré" eq "${out#*$'\n'rc=}" "1
--
do_backup
compose down
git checkout -q v1.7.0
compose up -d --wait"
t "restore : git checkout en échec → modifications locales évoquées" bash -c '[[ $1 == *"git status"* ]]' _ "$out"
# Ctrl-C pendant la restauration des volumes : consigne de reprise avec l'archive d'avant
t "restore : INT pendant restore_backup → consigne avec l'archive d'avant" bash -c '
  source ./install.sh; set +e
  d=$(mktemp -d); cd "$d"; STALMAIL_DIR=$d STALMAIL_SELF_COPY=$(mktemp); ENV_FILE=$d/.env; : >"$ENV_FILE"; echo 1.7.1 >VERSION
  load_env() { :; }; migration_interrupted_check() { :; }; setup_alive() { return 1; }
  do_backup() { echo backups/avant.tar.gz; }; compose() { :; }; health_check_on_disk() { :; }
  out=$( (me=$BASHPID; restore_backup() { kill -INT "$me"; sleep 1; }; STALMAIL_ASSUME_YES=1 cmd_restore "$1") 2>&1 )
  [[ $out == *"backups/avant.tar.gz"* && $out != *"restaurée"* ]] || { echo "$out"; exit 1; }' _ "$rsd/20261229T101500Z.tar.gz"
# Coupure SSH pendant la restauration des volumes : ignorée, la restauration va au bout et le journal la consigne
t "restore : HUP pendant restore_backup → ignoré, restauration terminée" bash -c '
  source ./install.sh; set +e
  d=$(mktemp -d); cd "$d"; mkdir backups; STALMAIL_DIR=$d STALMAIL_SELF_COPY=$(mktemp); ENV_FILE=$d/.env; : >"$ENV_FILE"; echo 1.7.1 >VERSION
  load_env() { :; }; migration_interrupted_check() { :; }; setup_alive() { return 1; }
  do_backup() { echo backups/avant.tar.gz; }; compose() { :; }; health_check_on_disk() { :; }
  out=$( (me=$BASHPID; restore_backup() { kill -HUP "$me"; sleep 1; }; STALMAIL_ASSUME_YES=1 cmd_restore "$1") 2>&1 ); rc=$?
  [[ $rc == 0 && $out == *"restaurée"* ]] && grep -q "terminée.*backups/avant.tar.gz" backups/restore.log || { echo "rc=$rc $out"; exit 1; }' _ "$rsd/20261229T101500Z.tar.gz"
# Coupure d'une session sans terminal : SIGPIPE ignoré, la restauration va au bout
t "restore : PIPE pendant restore_backup → ignoré, restauration terminée" bash -c '
  source ./install.sh; set +e
  d=$(mktemp -d); cd "$d"; mkdir backups; STALMAIL_DIR=$d STALMAIL_SELF_COPY=$(mktemp); ENV_FILE=$d/.env; : >"$ENV_FILE"; echo 1.7.1 >VERSION
  load_env() { :; }; migration_interrupted_check() { :; }; setup_alive() { return 1; }
  do_backup() { echo backups/avant.tar.gz; }; compose() { :; }; health_check_on_disk() { :; }
  out=$( (me=$BASHPID; restore_backup() { kill -PIPE "$me"; sleep 1; }; STALMAIL_ASSUME_YES=1 cmd_restore "$1") 2>&1 ); rc=$?
  [[ $rc == 0 && $out == *"restaurée"* ]] || { echo "rc=$rc $out"; exit 1; }' _ "$rsd/20261229T101500Z.tar.gz"
# Vrai do_backup sur une pile arrêtée (docker compose down, reprise de restore) : archive écrite, Stalwart non relancé
t "do_backup : pile arrêtée → archive écrite, pas de compose start ni d'attente" bash -c '
  source ./install.sh; set +e
  d=$(mktemp -d); cd "$d"; STALMAIL_DIR=$d; ENV_FILE=$d/.env; echo "STALMAIL_VERSION=1.7.1" >"$ENV_FILE"; API_URL=http://x
  calls=$(mktemp)
  compose() { echo "compose $*" >>"$calls"; [[ $1 != start ]]; }
  docker() { echo volumes; }
  wait_http() { echo wait_http >>"$calls"; }
  a=$(do_backup 2>/dev/null); rc=$?
  [[ $rc == 0 && -s $a ]] && tar tzf "$a" | grep -qx env && ! grep -qE "compose start|wait_http" "$calls" || { echo "rc=$rc"; cat "$calls"; exit 1; }'
# Conteneur présent mais pas en marche (restarting, exited) : Stalwart relancé après la sauvegarde
t "do_backup : conteneur présent mais pas running → compose start appelé" bash -c '
  source ./install.sh; set +e
  d=$(mktemp -d); cd "$d"; STALMAIL_DIR=$d; ENV_FILE=$d/.env; echo "STALMAIL_VERSION=1.7.1" >"$ENV_FILE"; API_URL=http://x
  calls=$(mktemp)
  compose() { echo "compose $*" >>"$calls"; [[ $1 == ps && $* != *running* && $* == *-a* ]] && echo id; return 0; }
  docker() { echo volumes; }
  wait_http() { echo wait_http >>"$calls"; }
  a=$(do_backup 2>/dev/null); rc=$?
  [[ $rc == 0 && -s $a ]] && grep -q "compose start stalwart" "$calls" && grep -q wait_http "$calls" || { echo "rc=$rc"; cat "$calls"; exit 1; }'
t "restore : échec consigné dans backups/restore.log" bash -c '
  source ./install.sh; set +e
  d=$(mktemp -d); cd "$d"; mkdir backups; STALMAIL_DIR=$d STALMAIL_SELF_COPY=$(mktemp); ENV_FILE=$d/.env; : >"$ENV_FILE"; echo 1.7.1 >VERSION
  load_env() { :; }; migration_interrupted_check() { :; }; setup_alive() { return 1; }
  do_backup() { echo backups/avant.tar.gz; }; compose() { :; }; health_check_on_disk() { return 1; }; restore_backup() { :; }
  (STALMAIL_ASSUME_YES=1 cmd_restore "$1") >/dev/null 2>&1
  grep -q "inachevée.*backups/avant.tar.gz" backups/restore.log' _ "$rsd/20261229T101500Z.tar.gz"
t "restore : sous-commande" grep -q '^    restore) shift; cmd_restore' install.sh

echo "# $PASS ok, $FAIL échec(s)"
((FAIL == 0))
