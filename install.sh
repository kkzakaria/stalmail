#!/usr/bin/env bash
# stalmail — installe et exploite un serveur mail Stalwart + le webmail stalmail-web.
# Usage : ./install.sh [install|setup-web|status|dns|mta-sts <enforce|testing>|backup|restore <archive>|upgrade <version|latest>]
# shellcheck disable=SC2154,SC2034  # variables de .env chargées dynamiquement par load_env; PROJECT utilisé par les tâches suivantes
set -euo pipefail
umask 077
unset STALMAIL_ROLE_PERMS # variable interne de cmd_apply_upgrade : une valeur exportée par l'utilisateur est ignorée
unset STALMAIL_VERSION # seul .env fait foi (une variable exportée fausserait le tag d'image)

PROJECT=${COMPOSE_PROJECT_NAME:-stalmail}
ENV_FILE=${ENV_FILE:-.env}
TMPFILES=()
# Répertoire de travail privé, créé dans le shell principal : son rm -rf final couvre aussi les fichiers créés dans des sous-shells.
WORKDIR=$(mktemp -d)
TMPFILES+=("$WORKDIR")
cleanup_tmp() { if ((${#TMPFILES[@]})); then rm -rf "${TMPFILES[@]}"; fi; }
trap cleanup_tmp EXIT

die() { printf 'Erreur : %s\n' "$*" >&2; exit 1; }
warn() { printf 'Attention : %s\n' "$*" >&2; }
info() { printf '%s\n' "$*"; }

# ---------- Fonctions pures (tests/unit.sh) ----------

derive_domain() {
  local host=$1
  if [[ $host == *.*.* ]]; then printf '%s\n' "${host#*.}"; else printf '%s\n' "$host"; fi
}

validate_admin_email() {
  local email=${1,,} domain=${2,,}
  if [[ ! $email =~ ^[^@[:space:]]+@[^@[:space:]]+$ ]]; then echo "adresse invalide : $1"; return 1; fi
  if [[ ${email#*@} != "$domain" ]]; then echo "ADMIN_EMAIL doit être sur le domaine $2 (reçu : $1)"; return 1; fi
  if [[ ${email%@*} == admin ]]; then
    echo "la partie locale « admin » est réservée à l'administrateur Stalwart"; return 1
  fi
}

# Nom d'hôte DNS : « localhost » ou au moins 2 labels LDH ; message sur stdout et code 1 sinon.
validate_hostname() {
  local h=${1,,} label='[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?'
  [[ $h == localhost ]] && return 0
  # Une seule regex : pas de découpage (donc pas de globbing), ni point final ni label vide.
  if ((${#h} > 253)) || [[ ! $h =~ ^($label\.)+$label$ ]]; then echo "nom d'hôte invalide : $1"; return 1; fi
}

webmail_origin() {
  if [[ $2 == 443 ]]; then printf 'https://%s\n' "$1"; else printf 'https://%s:%s\n' "$1" "$2"; fi
}

env_get() {
  local key=$1 file=${2:-$ENV_FILE} line
  [[ -f $file ]] || return 0
  line=$(grep -E "^${key}=" "$file" | tail -n 1) || true
  line=${line#*=}
  if [[ $line == \'*\' ]]; then line=${line:1:-1}; fi
  printf '%s\n' "$line"
}

# Écriture atomique ; valeur entre apostrophes (littérale pour Docker Compose).
env_check() { [[ $2 != *"'"* ]] || die "valeur de $1 invalide : l'apostrophe n'est pas autorisée"; }

env_set() {
  local key=$1 val=$2 file=${3:-$ENV_FILE} tmp
  env_check "$key" "$val"
  tmp=$(mktemp "${file}.XXXXXX")
  if [[ -f $file ]]; then
    K=$key V="'$val'" awk 'BEGIN { k = ENVIRON["K"]; v = ENVIRON["V"] }
      index($0, k "=") == 1 { if (!done) print k "=" v; done = 1; next }
      { print }
      END { if (!done) print k "=" v }' "$file" >"$tmp"
  else
    printf "%s='%s'\n" "$key" "$val" >"$tmp"
  fi
  chmod 600 "$tmp"
  mv -f "$tmp" "$file"
}

# Zone BIND (dnsZoneFile de Stalwart) → MX, SPF, DKIM, DMARC, MTA-STS, TLS-RPT, CNAME d'autoconfiguration ; recolle les TXT multi-lignes.
filter_dns_zone() {
  awk '
    function emit(r,   name, type, v) {
      gsub(/[()]/, " ", r); gsub(/[ \t]+/, " ", r); sub(/^ /, "", r)
      split(r, f, " "); name = f[1]; type = f[3]
      sub(/^[^ ]+ IN [^ ]+ /, "", r)
      if (type == "TXT") {
        v = ""
        while (match(r, /"[^"]*"/)) { v = v substr(r, RSTART + 1, RLENGTH - 2); r = substr(r, RSTART + RLENGTH) }
        if (v ~ /^v=(spf1|DKIM1|DMARC1|STSv1|TLSRPTv1)/) printf "%-42s TXT  \"%s\"\n", name, v
      } else if (type == "MX") {
        sub(/ +$/, "", r); printf "%-42s MX   %s\n", name, r
      } else if (type == "CNAME" && name ~ /^(mta-sts|autoconfig|autodiscover)\./) {
        sub(/ +$/, "", r); printf "%-42s CNAME %s\n", name, r
      }
    }
    inparen { buf = buf " " $0; if ($0 ~ /\)/) { inparen = 0; emit(buf) }; next }
    /\(/ && !/\)/ { inparen = 1; buf = $0; next }
    NF { emit($0) }'
}

stalwart_version_in() { grep -oE 'stalwartlabs/stalwart:v[0-9]+\.[0-9]+\.[0-9]+' | head -n 1 | cut -d: -f2; }

minor_of() { local v=${1#v}; printf '%s\n' "${v%.*}"; }

next_stalwart_minor() { local m; m=$(minor_of "$1"); printf '%s.%s\n' "${m%.*}" "$((${m#*.} + 1))"; }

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

# Vrai si $2 est une version antérieure à $1 (v0.16.27 → v0.16.24 compris).
version_lt() { [[ $1 != "$2" && $(printf '%s\n' "${1#v}" "${2#v}" | sort -V | head -n 1) == "${2#v}" ]]; }

# Étiquettes git sur stdin → plus haute version X.Y.Z (sans « v ») ; code 1 s'il n'y en a pas.
latest_version() { grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | sed 's/^v//' | sort -V | tail -n 1 | grep .; }

# Contenu de upgrade-stops sur stdin → versions à traverser de $1 (courante) à $2 (cible), cible comprise.
# Si la cible n'est pas au-dessus de la courante : la cible seule.
upgrade_path() {
  local s
  if version_lt "$2" "$1"; then
    while read -r s; do
      if version_lt "$s" "$1" && version_lt "$2" "$s"; then printf '%s\n' "$s"; fi
    done < <(tr -d ' \t\r' | grep -E '^[0-9]+\.[0-9]+\.[0-9]+$' | sort -uV || true)
  fi
  printf '%s\n' "$2"
}

upgrade_refusal_msg() {
  local c t
  c=$(minor_of "$1"); t=$(minor_of "$2")
  if version_lt "$1" "$2"; then
    printf 'retour de Stalwart %s à %s non pris en charge : restaurez plutôt une sauvegarde (./install.sh backup / README)\n' "$1" "$2"
    return
  fi
  # Stalwart 1.0 : la migration part de 0.16.27 exactement (stalmail 0.4.2) et aboutit en 1.0.x (stalmail 1.0.0).
  if [[ $1 == v0.* && $2 == v1.* ]]; then
    if [[ $1 == v0.16.27 ]]; then
      printf "Stalwart %s → %s : installez d'abord stalmail 1.0.0 (./install.sh upgrade 1.0.0), puis relancez la mise à jour\n" "$1" "$2"
    else
      printf "Stalwart %s → %s : installez d'abord stalmail 0.4.2 (./install.sh upgrade 0.4.2), puis relancez la mise à jour\n" "$1" "$2"
    fi
    return
  fi
  if [[ ${c%.*} != "${t%.*}" ]]; then
    printf "Stalwart %s → %s change de version majeure : ./install.sh upgrade ne s'en charge pas, suivez la migration décrite dans le CHANGELOG de la version cible\n" "$1" "$2"
    return
  fi
  printf "Stalwart %s → %s saute plus d'une version mineure : installez d'abord une version de stalmail livrée avec Stalwart %s\n" \
    "$1" "$2" "$(next_stalwart_minor "$1")"
}

# 0.x : une mineure à la fois. 1.x : toute release de la même majeure peut remplacer une antérieure
# (stalw.art/docs/install/upgrade, « any 1.x release can be installed over an earlier one »).
stalwart_upgrade_allowed() {
  local cur tgt
  cur=$(minor_of "$1"); tgt=$(minor_of "$2")
  ! version_lt "$1" "$2" && [[ ${cur%.*} == "${tgt%.*}" ]] \
    && { [[ ${cur%.*} != 0 ]] || ((${tgt#*.} - ${cur#*.} <= 1)); }
}

# Étape admise par le garde-fou : règles 0.x (au plus une mineure), ou la migration de 0.16.27 vers toute 1.0.x
# (stalwart-migrate cible le schéma de la 1.0, pas un correctif).
stalwart_step_allowed() { stalwart_upgrade_allowed "$1" "$2" || [[ $1 == v0.16.27 && $2 =~ ^v1\.0\.[0-9]+$ ]]; }

# Vrai si l'étape de Stalwart $1 → $2 (déjà admise) migre les données vers Stalwart 1.0.
stalwart_migrates() { [[ $1 == v0.* && $2 == v1.* ]]; }

changelog_between() {
  awk -v from="$2" -v to="$3" '
    function vcmp(a, b,   x, y, i) {
      split(a, x, "."); split(b, y, ".")
      for (i = 1; i <= 3; i++) { if (x[i] + 0 < y[i] + 0) return -1; if (x[i] + 0 > y[i] + 0) return 1 }
      return 0
    }
    /^## \[/ { v = $2; gsub(/[][]/, "", v); show = (v != "Unreleased" && vcmp(v, from) > 0 && vcmp(v, to) <= 0) }
    show' "$1"
}

deliverability_report() {
  local port25=$1 public_ip=$2 a_ip=$3 ptr=$4 host=$5
  if [[ $port25 == ok ]]; then
    info "✓ Port 25 sortant ouvert"
  else
    warn "Port 25 sortant bloqué : votre hébergeur ou votre FAI empêche l'envoi direct. Configurez un relais SMTP (RELAY_HOST, RELAY_PORT, RELAY_USER, RELAY_PASS) puis relancez ./install.sh."
  fi
  if [[ -n $a_ip && $a_ip == "$public_ip" ]]; then
    info "✓ $host pointe vers $public_ip"
  else
    warn "L'enregistrement A de $host (${a_ip:-absent}) ne correspond pas à l'IP publique ${public_ip:-inconnue} (propagation DNS en cours ?)."
  fi
  if [[ ${ptr%.} == "$host" ]]; then
    info "✓ Reverse DNS (PTR) de $public_ip = $host"
  else
    warn "Le reverse DNS (PTR) de ${public_ip:-"l'IP publique"} est « ${ptr:-absent} » au lieu de $host : configurez-le chez votre hébergeur, sinon Gmail et Outlook rejetteront vos mails."
  fi
}

# ---------- Environnement et Docker ----------

ENV_KEYS=(STALMAIL_VERSION MAIL_HOSTNAME MAIL_DOMAIN ADMIN_EMAIL ADMIN_EMAIL_PASSWORD ADMIN_NAME WEBMAIL_PORT ADMIN_PORT
  STALWART_API_PORT TLS_MODE ACME_DIRECTORY RELAY_HOST RELAY_PORT RELAY_USER RELAY_PASS
  STALWART_ADMIN STALWART_RECOVERY_ADMIN MTA_STS AUTOCONFIG)
BOOTSTRAP_RESPONSE=.bootstrap-response.json

# L'assistant web tourne-t-il encore ? server.pid désigne un python dont un argument se termine par /setup/server.py
# (comparaison par argument : « vim setup/server.py » ou un pid recyclé ne passent pas pour l'assistant).
setup_alive() {
  local pid a
  local -a argv=()
  pid=$(cat "$STALMAIL_DIR/.setup/server.pid" 2>/dev/null) || return 1
  [[ $pid =~ ^[0-9]+$ ]] || return 1
  mapfile -d '' -t argv 2>/dev/null <"${STALMAIL_PROC:-/proc}/$pid/cmdline" || return 1
  ((${#argv[@]} > 1)) && [[ ${argv[0]##*/} == python* ]] || return 1
  for a in "${argv[@]:1}"; do [[ $a == */setup/server.py ]] && return 0; done
  return 1
}

# .setup/active : l'assistant est en cours, la surcharge ouvre /setup/ dans stalmail-web. S'il est mort sans nettoyer,
# la marque est supprimée : sinon la surcharge resterait active et /setup/ ouvert à vie.
compose() {
  local -a files=()
  if [[ -e $STALMAIL_DIR/.setup/active ]]; then
    if setup_alive; then files=(-f "$STALMAIL_DIR/docker-compose.yml" -f "$STALMAIL_DIR/compose.setup.yml"); else rm -f "$STALMAIL_DIR/.setup/active"; fi
  fi
  env -u STALWART_RECOVERY_ADMIN docker compose --project-directory "$STALMAIL_DIR" "${files[@]}" -p "$PROJECT" --env-file "$ENV_FILE" "$@"
}

load_env() {
  local k
  for k in "${ENV_KEYS[@]}"; do printf -v "$k" '%s' "$(env_get "$k")"; done
  API_URL="http://127.0.0.1:${STALWART_API_PORT:-18080}"
}

gen_secret() { openssl rand -hex 16; }

# ask VAR "question" [défaut] : environnement, puis .env, puis question (ou défaut en non interactif).
ask() {
  local var=$1 question=$2 def=${3:-} val
  val=${!var:-$(env_get "$var")}
  if [[ -z $val ]]; then
    if [[ -t 0 ]]; then read -r -p "$question${def:+ [$def]} : " val; fi
    val=${val:-$def}
  fi
  [[ -n $val ]] || die "$var est requis (en mode non interactif, exportez $var)"
  printf -v "$var" '%s' "$val"
}

# N'écrit la clé que si elle est absente de .env ; la variable d'environnement du même nom a priorité.
set_default() {
  local key=$1 val=$2
  if ! grep -qE "^${key}=" "$ENV_FILE" 2>/dev/null; then env_set "$key" "${!key:-$val}"; fi
}

confirm() {
  [[ ${STALMAIL_ASSUME_YES:-} == 1 ]] && return 0
  [[ -t 0 ]] || die "confirmation requise (STALMAIL_ASSUME_YES=1 en mode non interactif)"
  local r
  read -r -p "$1 [o/N] " r
  [[ $r == [oOyY]* ]] || die "annulé"
}

check_deps() {
  local c
  for c in docker curl jq openssl awk; do
    command -v "$c" >/dev/null || die "commande manquante : $c (Debian/Ubuntu : sudo apt install $c)"
  done
  docker compose version >/dev/null 2>&1 || die "Docker Compose v2 est requis (commande « docker compose »)"
}

check_ports_disk() {
  local p free
  if [[ -z $(compose ps -q 2>/dev/null) ]] && command -v ss >/dev/null; then
    for p in 25 465 993 4190 80 "$WEBMAIL_PORT" "$ADMIN_PORT" "$STALWART_API_PORT"; do
      if ss -Hltn "sport = :$p" | grep -q .; then die "le port $p est déjà utilisé sur cette machine"; fi
    done
  fi
  free=$(df -Pk . | awk 'NR == 2 { print $4 }')
  ((free > 2 * 1024 * 1024)) || warn "moins de 2 Go d'espace disque libre"
}

configure_env() {
  local k err
  ask MAIL_HOSTNAME "Nom d'hôte du serveur mail (ex. mail.exemple.fr)"
  ask MAIL_DOMAIN "Domaine des adresses e-mail" "$(derive_domain "$MAIL_HOSTNAME")"
  ask ADMIN_EMAIL "Adresse du premier utilisateur" "moi@$MAIL_DOMAIN"
  err=$(validate_admin_email "$ADMIN_EMAIL" "$MAIL_DOMAIN") || die "$err"
  for k in MAIL_HOSTNAME MAIL_DOMAIN ADMIN_EMAIL; do env_set "$k" "${!k}"; done
  # Nom affiché du premier utilisateur (From:) : facultatif, demandé une fois.
  ADMIN_NAME=${ADMIN_NAME:-$(env_get ADMIN_NAME)}
  if [[ -z $ADMIN_NAME && -t 0 && -z $(env_get ADMIN_EMAIL_PASSWORD) ]]; then
    read -r -p "Nom affiché du premier utilisateur (ex. Marie Dupont, vide pour passer) : " ADMIN_NAME
  fi
  # Compose refuse l'apostrophe ASCII dans une valeur : on la rend typographique.
  ADMIN_NAME=${ADMIN_NAME//\'/’}
  env_set ADMIN_NAME "$ADMIN_NAME"
  set_default STALMAIL_VERSION "$(cat VERSION)"
  set_default WEBMAIL_PORT 443
  set_default ADMIN_PORT 8443
  set_default STALWART_API_PORT 18080
  if [[ $MAIL_HOSTNAME == localhost ]]; then set_default TLS_MODE internal; else set_default TLS_MODE auto; fi
  set_default ACME_DIRECTORY https://acme-v02.api.letsencrypt.org/directory
  set_default ADMIN_EMAIL_PASSWORD "$(gen_secret)"
  # Relais : une variable d'environnement non vide remplace la valeur de .env (ajout ou changement de relais).
  [[ -z ${RELAY_PORT:-} ]] || check_relay_port "$RELAY_PORT"
  for k in RELAY_HOST RELAY_PORT RELAY_USER RELAY_PASS; do env_check "$k" "${!k:-}"; done
  for k in RELAY_HOST RELAY_PORT RELAY_USER RELAY_PASS; do
    if [[ -n ${!k:-} ]]; then env_set "$k" "${!k}"; fi
  done
  set_default RELAY_HOST ""
  set_default RELAY_PORT 587
  set_default RELAY_USER ""
  set_default RELAY_PASS ""
  set_default STALWART_ADMIN ""
  if [[ -z $(env_get STALWART_ADMIN) && -z $(env_get STALWART_RECOVERY_ADMIN) ]]; then
    env_set STALWART_RECOVERY_ADMIN "admin:$(gen_secret)"
  fi
  chmod 600 "$ENV_FILE"
}

wait_http() {
  for _ in $(seq 60); do
    if curl -s -o /dev/null "$1"; then return 0; fi
    sleep 2
  done
  return 1
}

# ---------- API Stalwart (secrets jamais en argument de processus) ----------

make_netrc() {
  local f
  [[ $1 != *[[:space:]]* ]] || die "identifiant d'API invalide : il contient un espace (format netrc)"
  f=$(mktemp -p "$WORKDIR")
  printf 'machine 127.0.0.1 login %s password %s\n' "${1%%:*}" "${1#*:}" >"$f"
  printf '%s\n' "$f"
}

stalwart_api() {
  local netrc resp code refused warnings w
  netrc=$(make_netrc "${API_AUTH:?API_AUTH non défini}")
  resp=$(jq -c '{using: ["urn:ietf:params:jmap:core", "urn:stalwart:jmap"], methodCalls: .}' \
    | curl -sS --netrc-file "$netrc" -H 'Content-Type: application/json' --data @- \
      -w '\n%{http_code}' "$API_URL/jmap/") || return 1
  code=${resp##*$'\n'}
  resp=${resp%$'\n'*}
  [[ $code == 200 ]] || { warn "API Stalwart : HTTP $code"; return 1; }
  if jq -e 'any(.methodResponses[]; .[0] == "error")' <<<"$resp" >/dev/null; then
    warn "API Stalwart : ${resp:0:300}"; return 1
  fi
  # Stalwart 1.0 : une action refusée (ReloadSettings dont un réglage ne se construit pas…) n'est pas une erreur de méthode.
  refused=$(jq -c '[.methodResponses[] | select(.[0] == "x:Action/set") | .[1] | (.notCreated // {}) + (.notUpdated // {})
      | select(length > 0)] | if length > 0 then . else empty end' <<<"$resp")
  if [[ -n $refused ]]; then warn "API Stalwart : action refusée : ${refused:0:300}"; return 1; fi
  # Avertissements : un par ligne ; celui du résolveur sans DNSSEC (fréquent, sans gravité) est traduit.
  warnings=$(jq -r '.methodResponses[] | select(.[0] == "x:Action/set") | .[1].created // {} | .[] | .warnings // {}
      | if type == "object" then keys[] elif type == "array" then .[] else empty end' <<<"$resp")
  while IFS= read -r w; do
    case $w in
      "") ;;
      DnsResolver:*DNSSEC*) warn "Stalwart : DANE désactivé : le résolveur DNS ne valide pas DNSSEC" ;;
      *) warn "Stalwart : ${w:0:300}" ;;
    esac
  done <<<"$warnings"
  printf '%s\n' "$resp"
}

auth_status() {
  curl -s -o /dev/null -w '%{http_code}' --netrc-file "$(make_netrc "$1")" "$API_URL/jmap/session"
}

# ---------- Bootstrap (spec §4.5.5, ordre imposé) ----------

bootstrap_request() {
  API_AUTH=$STALWART_RECOVERY_ADMIN
  : >"$BOOTSTRAP_RESPONSE" # umask 077 : 0600, créé avant l'appel
  HOST=$MAIL_HOSTNAME DOM=$MAIL_DOMAIN jq -cn '[["x:Bootstrap/set",
      {update: {singleton: {defaultHostname: env.HOST, defaultDomain: env.DOM, requestTlsCertificate: false,
        tracer: {"@type": "Log", path: "/var/log/stalwart/", prefix: "stalwart", ansi: false, rotate: "daily", level: "info"}}}}, "b"]]' \
    | stalwart_api >"$BOOTSTRAP_RESPONSE"
}

bootstrap_finalize() {
  local admin old=$STALWART_RECOVERY_ADMIN
  admin=$(jq -re '.methodResponses[0][1].updated.singleton | select(.username and .secret)
      | "\(.username):\(.secret)"' "$BOOTSTRAP_RESPONSE") || die "réponse de bootstrap illisible : $BOOTSTRAP_RESPONSE"
  env_set STALWART_ADMIN "$admin"
  env_set STALWART_RECOVERY_ADMIN ""
  compose up -d --force-recreate --wait stalwart >/dev/null
  for _ in $(seq 30); do [[ $(auth_status "$admin") == 200 ]] && break; sleep 2; done
  [[ $(auth_status "$admin") == 200 ]] || die "l'administrateur permanent n'est pas accepté par Stalwart"
  if [[ -n $old && $(auth_status "$old") != 401 ]]; then die "l'administrateur de secours est toujours actif"; fi
  rm -f "$BOOTSTRAP_RESPONSE"
  info "Administrateur Stalwart : ${admin%%:*}"
  # Assistant web : son journal (state.json) ne doit contenir aucun secret.
  [[ ${STALMAIL_WIZARD:-0} == 1 ]] || info "Mot de passe (affiché une seule fois, conservé dans .env) : ${admin#*:}"
}

bootstrap_stalwart() {
  if [[ -s $BOOTSTRAP_RESPONSE ]]; then
    info "Reprise d'un bootstrap interrompu…"
  elif [[ -n $STALWART_ADMIN ]]; then
    [[ $(auth_status "$STALWART_ADMIN") != 401 ]] \
      || die "Stalwart ne reconnaît pas l'administrateur enregistré dans .env : les volumes de Stalwart ont-ils été effacés ? Pour réinitialiser : videz STALWART_ADMIN dans .env et relancez ./install.sh (README, « Récupération »)."
    return 0
  else
    info "Initialisation de Stalwart…"
    bootstrap_request || die "le bootstrap de Stalwart a échoué"
  fi
  bootstrap_finalize
}

# ---------- Provisionnement idempotent ----------

# ensure OBJET FILTRE_JSON < objet_à_créer.json → id (message « OBJET : existe|créé » sur stderr)
ensure() {
  local obj=$1 filter=$2 create id resp desc
  create=$(cat)
  resp=$(jq -cn --argjson f "$filter" --arg m "x:$obj/query" '[[$m, {filter: $f}, "q"]]' | stalwart_api) \
    || die "interrogation impossible : $obj"
  id=$(jq -r '.methodResponses[0][1].ids[0] // empty' <<<"$resp")
  if [[ -n $id ]]; then info "  $obj : existe" >&2; printf '%s\n' "$id"; return 0; fi
  resp=$(printf '%s' "$create" | jq -c --arg m "x:$obj/set" '[[$m, {create: {n: .}}, "s"]]' | stalwart_api) \
    || die "création impossible : $obj"
  id=$(jq -r '.methodResponses[0][1].created.n.id // empty' <<<"$resp")
  if [[ -z $id ]]; then
    # Stalwart 1.0 (installation neuve) : mot de passe soumis à une règle de robustesse (zxcvbn ≥ 3), refus sur « secret ».
    desc=$(jq -r '.methodResponses[0][1].notCreated.n.description // empty' <<<"$resp")
    if jq -e '.methodResponses[0][1].notCreated.n.properties // [] | any(.[]; . == "secret" or startswith("credentials"))' \
        <<<"$resp" >/dev/null; then
      # Seul mot de passe créé par ensure : celui du premier utilisateur. Retiré de .env : une relance simple en génère un robuste.
      sed -i '/^ADMIN_EMAIL_PASSWORD=/d' "$ENV_FILE"
      die "mot de passe refusé par le serveur ($desc). Relancez ./install.sh : un mot de passe robuste sera généré (ou choisissez-en un plus long ou moins prévisible avec ADMIN_EMAIL_PASSWORD=… ./install.sh)"
    fi
    die "création impossible : $obj${desc:+ ($desc)}"
  fi
  info "  $obj : créé" >&2
  printf '%s\n' "$id"
}

provision_acme() {
  local domain_id=$1 pid mode resp desc
  resp=$(jq -cn '[["x:AcmeProvider/get", {ids: null}, "g"]]' | stalwart_api) || die "interrogation impossible : AcmeProvider"
  pid=$(jq -r --arg d "$ACME_DIRECTORY" '[.methodResponses[0][1].list[] | select(.directory == $d) | .id][0] // empty' <<<"$resp")
  if [[ -z $pid ]]; then
    # Stalwart 1.2.4 : contact = adresse nue (« mailto: » refusé) et description obligatoire.
    resp=$(jq -cn --arg d "$ACME_DIRECTORY" --arg c "$ADMIN_EMAIL" --arg n "Let's Encrypt" '[["x:AcmeProvider/set",
        {create: {a: {description: $n, directory: $d, challengeType: "Http01", contact: {($c): true}}}}, "s"]]' \
      | stalwart_api) || die "création impossible : AcmeProvider"
    pid=$(jq -r '.methodResponses[0][1].created.a.id // empty' <<<"$resp")
    desc=$(jq -r '.methodResponses[0][1].notCreated.a.description // empty' <<<"$resp")
    [[ -n $pid ]] || die "création impossible : AcmeProvider${desc:+ ($desc)}"
    info "  AcmeProvider : créé" >&2
  else
    info "  AcmeProvider : existe" >&2
  fi
  mode=$(jq -cn --arg i "$domain_id" '[["x:Domain/get", {ids: [$i], properties: ["certificateManagement"]}, "g"]]' \
    | stalwart_api | jq -r '.methodResponses[0][1].list[0].certificateManagement["@type"]')
  if [[ $mode != Automatic ]]; then
    jq -cn --arg i "$domain_id" --arg p "$pid" --arg h "$MAIL_HOSTNAME" '[["x:Domain/set", {update: {($i):
        {certificateManagement: {"@type": "Automatic", acmeProviderId: $p, subjectAlternativeNames: {($h): true}}}}}, "s"]]' \
      | stalwart_api >/dev/null
    info "  Certificat de Stalwart : demandé à Let's Encrypt" >&2
  fi
}

account_json() {
  jq -cn --arg n "$1" --arg d "$2" --arg name "$3" '{"@type": "User", name: $n, domainId: $d,
      credentials: {"0": {"@type": "Password", secret: env.PASS}},
      aliases: {"0": {name: "postmaster", domainId: $d}, "1": {name: "abuse", domainId: $d}}}
    + (if $name == "" then {} else {description: $name} end)'
}

# Audit F1 : listener HTTP interne à protocole PROXY. Caddy y relaie les visiteurs et Stalwart voit leur vraie IP ;
# seuls les membres du réseau compose (plages privées) s'y présentent, en-tête PROXY obligatoire. Le port 8443 est inchangé.
# Renvoie 0 : déjà là ; 2 : créé (Stalwart doit redémarrer pour l'ouvrir) ; 1 : échec.
proxy_listener_ensure() {
  local n
  n=$(jq -cn '[["x:NetworkListener/query", {filter: {name: "http-proxy"}}, "q"]]' | stalwart_api \
    | jq '.methodResponses[0][1].ids | length') || return 1
  ((n == 0)) || return 0
  jq -cn '[["x:NetworkListener/set", {create: {l: {name: "http-proxy", bind: {"[::]:8081": true},
      protocol: "http", useTls: false, implicitTls: false,
      overrideProxyTrustedNetworks: {"10.0.0.0/8": true, "172.16.0.0/12": true, "192.168.0.0/16": true, "fd00::/8": true}}}}, "s"]]' \
    | stalwart_api | jq -e '.methodResponses[0][1].created.l' >/dev/null || return 1
  info "  Listener http-proxy (8081, protocole PROXY) : créé" >&2
  return 2
}

# Bans d'une journée au lieu de permanents (défaut de Stalwart) ; une durée déjà choisie par l'administrateur est gardée.
# Renvoie 0 : rien à faire ; 2 : réglé ; 1 : échec.
ban_periods_ensure() {
  local upd
  upd=$(jq -cn '[["x:Security/get", {ids: ["singleton"]}, "g"]]' | stalwart_api \
    | jq -c '.methodResponses[0][1].list[0] | {authBanPeriod, scanBanPeriod, abuseBanPeriod, loiterBanPeriod}
      | with_entries(select(.value == null) | .value = 86400000)') \
    || return 1
  [[ $upd != '{}' ]] || return 0
  jq -cn --argjson u "$upd" '[["x:Security/set", {update: {singleton: $u}}, "s"]]' | stalwart_api \
    | jq -e '.methodResponses[0][1].updated | has("singleton")' >/dev/null || return 1
  info "  Bannissements : une journée (au lieu de permanents)" >&2
  return 2
}

# Fichiers de journaux (volume stalwart-logs) sans codes couleur ANSI, actifs par défaut dans Stalwart.
# Renvoie 0 : déjà réglé ; 2 : modifié (Stalwart doit redémarrer) ; 1 : échec.
log_tracer_ensure() {
  local upd
  upd=$(jq -cn '[["x:Tracer/get", {ids: null}, "g"]]' | stalwart_api \
    | jq -c '[.methodResponses[0][1].list[] | select(.["@type"] == "Log" and .ansi != false) | {(.id): {ansi: false}}] | add // {}') \
    || return 1
  [[ $upd != '{}' ]] || return 0
  jq -cn --argjson u "$upd" '[["x:Tracer/set", {update: $u}, "s"]]' | stalwart_api \
    | jq -e --argjson u "$upd" '($u | keys) - (.methodResponses[0][1].updated // {} | keys) == []' >/dev/null || return 1
  info "  Journaux : fichiers sans couleurs" >&2
  return 2
}

# Stalwart 1.0 : un client sans scopes n'obtient que des jetons sans accès JMAP ; le client migré de la 0.16 n'en a pas.
# Renvoie 0 : rien à faire ; 2 : corrigé (pris en compte sans redémarrage) ; 1 : échec.
oauth_scopes_ensure() {
  local upd
  upd=$(jq -cn '[["x:OAuthClient/get", {ids: null}, "g"]]' | stalwart_api \
    | jq -c '[.methodResponses[0][1].list[] | select(.clientId == "stalmail-web" and ((.scopes.mail and .scopes.contacts and .scopes.calendars) | not))
        | {(.id): {scopes: ((.scopes // {}) + {mail: true, contacts: true, calendars: true})}}] | add // {}') \
    || return 1
  [[ $upd != '{}' ]] || return 0
  jq -cn --argjson u "$upd" '[["x:OAuthClient/set", {update: $u}, "s"]]' | stalwart_api \
    | jq -e --argjson u "$upd" '($u | keys) - (.methodResponses[0][1].updated // {} | keys) == []' >/dev/null || return 1
  info "  Client OAuth du webmail : accès au courrier, aux contacts et à l'agenda" >&2
  return 2
}

# Langue des invitations envoyées par Stalwart : fr-FR pour les comptes User sans langue ou en en-US (défaut de Stalwart,
# indiscernable d'un choix) ; les autres langues sont gardées. Renvoie 0 : rien à faire ; 2 : corrigé (sans redémarrage) ; 1 : échec.
account_locale_ensure() {
  local upd
  upd=$(jq -cn '[["x:Account/query", {}, "q"],
      ["x:Account/get", {"#ids": {resultOf: "q", name: "x:Account/query", path: "/ids"}, properties: ["@type", "locale"]}, "g"]]' \
    | stalwart_api \
    | jq -c '[.methodResponses[1][1].list[] | select(.["@type"] == "User" and (.locale == null or .locale == "en-US"))
        | {(.id): {locale: "fr-FR"}}] | add // {}') \
    || return 1
  [[ $upd != '{}' ]] || return 0
  jq -cn --argjson u "$upd" '[["x:Account/set", {update: $u}, "s"]]' | stalwart_api \
    | jq -e --argjson u "$upd" '($u | keys) - (.methodResponses[0][1].updated // {} | keys) == []' >/dev/null || return 1
  info "  Comptes : invitations en français" >&2
  return 2
}

# Pages publiques de prise de rendez-vous et de sondage de Stalwart 1.3 : inutilisées par le webmail, donc désactivées
# (champ absent = vrai, défaut du serveur ; ni l'un ni l'autre = Stalwart antérieur à 1.3, sans ces pages : rien à faire).
# Les pages RSVP des invitations restent servies par Stalwart sur ADMIN_PORT.
# Pris en compte au rechargement des réglages. Renvoie 0 : déjà réglé ; 2 : modifié ; 1 : échec.
calendar_pages_ensure() {
  local upd
  upd=$(jq -cn '[["x:CalendarScheduling/get", {ids: ["singleton"]}, "g"]]' | stalwart_api \
    | jq -ec '.methodResponses[0][1].list[0]
      | if has("bookingEnable") or has("pollEnable")
        then {bookingEnable: (.bookingEnable != false), pollEnable: (.pollEnable != false)} | with_entries(select(.value) | .value = false)
        else {} end') || return 1
  [[ $upd != '{}' ]] || return 0
  jq -cn --argjson u "$upd" '[["x:CalendarScheduling/set", {update: {singleton: $u}}, "s"]]' | stalwart_api \
    | jq -e '.methodResponses[0][1].updated | has("singleton")' >/dev/null || return 1
  info "  Agenda : pages publiques de rendez-vous et de sondage désactivées" >&2
  return 2
}

# Plafond de transferts Sieve (règles de transfert du webmail) : Stalwart ne transfère qu'une adresse par message
# (maxRedirects 1) et la perte au-delà est silencieuse. Relevé à 5 adresses et 10 messages sortants (réponse automatique
# comprise), jamais abaissé ; champ absent = défaut du serveur (1 et 3). Pris en compte au rechargement des réglages.
# Renvoie 0 : déjà réglé ; 2 : modifié ; 1 : échec.
sieve_limits_ensure() {
  local upd
  upd=$(jq -cn '[["x:SieveUserInterpreter/get", {ids: ["singleton"]}, "g"]]' | stalwart_api \
    | jq -ec '.methodResponses[0][1].list[0]
      | {maxRedirects: (.maxRedirects // 1), maxOutMessages: (.maxOutMessages // 3)}
      | with_entries(select((.key == "maxRedirects" and .value < 5) or (.key == "maxOutMessages" and .value < 10)))
      | with_entries(.value = (if .key == "maxRedirects" then 5 else 10 end))') || return 1
  [[ $upd != '{}' ]] || return 0
  jq -cn --argjson u "$upd" '[["x:SieveUserInterpreter/set", {update: {singleton: $u}}, "s"]]' | stalwart_api \
    | jq -e '.methodResponses[0][1].updated | has("singleton")' >/dev/null || return 1
  info "  Transferts : plafond relevé (${upd//\"/})" >&2
  return 2
}

# Après une montée de Stalwart : console d'administration et règles antispam re-téléchargées (github.com).
# Le résultat réel n'est pas observable (« créé » même hors ligne) : meilleur effort, toujours rc 0, jamais de die.
# Demande API_AUTH.
upgrade_refresh() {
  local r ok=1
  r=$(printf '%s' '[["x:Action/set",{"create":{"a":{"@type":"UpdateApps"}}},"a"]]' | stalwart_api) || ok=0
  jq -e '.methodResponses[0][1].created.a' <<<"$r" >/dev/null 2>&1 || ok=0
  r=$(printf '%s' '[["x:Task/set",{"create":{"t":{"@type":"SpamFilterMaintenance","maintenanceType":"updateRules"}}},"t"]]' | stalwart_api) || ok=0
  jq -e '.methodResponses[0][1].created.t' <<<"$r" >/dev/null 2>&1 || ok=0
  if ((ok)); then
    info "  Console d'administration et règles antispam : mise à jour demandée (téléchargement depuis github.com ; en cas d'échec : docker compose logs stalwart)"
  else
    warn "console d'administration ou règles antispam : demande refusée par Stalwart"
  fi
  return 0
}

# Listener PROXY, durée des bans, journaux sans couleurs, scopes OAuth, langue des comptes, pages publiques de l'agenda et plafond de transferts, puis redémarrage (ou rechargement) de Stalwart si nécessaire.
# Sans die : utilisable pendant une mise à jour (l'échec y déclenche le retour arrière). $1 = 1 : redémarrage déjà requis.
stalwart_hardening() {
  local restart=${1:-0} rc reload=0
  rc=0; proxy_listener_ensure || rc=$?
  if ((rc == 1)); then warn "création impossible : listener http-proxy"; return 1; fi
  if ((rc == 2)); then restart=1; fi
  rc=0; ban_periods_ensure || rc=$?
  if ((rc == 1)); then warn "réglage impossible : durée des bannissements"; return 1; fi
  if ((rc == 2)); then reload=1; fi
  rc=0; log_tracer_ensure || rc=$?
  if ((rc == 1)); then warn "réglage impossible : journaux sans couleurs"; return 1; fi
  if ((rc == 2)); then restart=1; fi
  rc=0; oauth_scopes_ensure || rc=$?
  if ((rc == 1)); then warn "réglage impossible : scopes du client OAuth du webmail"; return 1; fi
  rc=0; account_locale_ensure || rc=$?
  if ((rc == 1)); then warn "réglage impossible : langue des comptes"; return 1; fi
  rc=0; calendar_pages_ensure || rc=$?
  if ((rc == 1)); then warn "réglage impossible : pages publiques de rendez-vous et de sondage"; return 1; fi
  if ((rc == 2)); then reload=1; fi
  rc=0; sieve_limits_ensure || rc=$?
  if ((rc == 1)); then warn "réglage impossible : plafond de transferts"; return 1; fi
  if ((rc == 2)); then reload=1; fi
  if ((restart)); then
    { compose restart stalwart >/dev/null && wait_http "$API_URL/.well-known/jmap"; } || { warn "Stalwart ne redémarre pas"; return 1; }
  elif ((reload)); then
    jq -cn '[["x:Action/set", {create: {r: {"@type": "ReloadSettings"}}}, "r"]]' | stalwart_api >/dev/null || return 1
  fi
}

# Journaux sur la sortie standard (docker compose logs) ; pris en compte au redémarrage de Stalwart.
provision_tracer() {
  local has
  has=$(jq -cn '[["x:Tracer/get", {ids: null}, "g"]]' | stalwart_api \
    | jq '[.methodResponses[0][1].list[] | select(.["@type"] == "Stdout")] | length') || die "lecture impossible : Tracer"
  ((has == 0)) || return 1
  jq -cn '[["x:Tracer/set", {create: {t: {"@type": "Stdout", enable: true, level: "info"}}}, "s"]]' \
    | stalwart_api | jq -e '.methodResponses[0][1].created.t' >/dev/null || die "création impossible : Tracer"
  info "  Journaux : sortie standard (docker compose logs stalwart)" >&2
}

provision() {
  local domain_id local_part=${ADMIN_EMAIL%@*} existed restart
  API_AUTH=$STALWART_ADMIN
  info "Configuration de Stalwart :"
  domain_id=$(jq -cn --arg n "$MAIL_DOMAIN" '{name: $n}' | ensure Domain "$(jq -cn --arg n "$MAIL_DOMAIN" '{name: $n}')")
  existed=$(jq -cn --arg n "$local_part" '[["x:Account/query", {filter: {name: $n}}, "q"]]' | stalwart_api \
    | jq -r '.methodResponses[0][1].ids | length')
  PASS=$ADMIN_EMAIL_PASSWORD account_json "$local_part" "$domain_id" "${ADMIN_NAME:-}" \
    | ensure Account "$(jq -cn --arg n "$local_part" '{name: $n}')" >/dev/null
  [[ $existed == 0 ]] && USER_CREATED=1
  jq -cn --arg o "$(webmail_origin "$MAIL_HOSTNAME" "$WEBMAIL_PORT")" \
      '{clientId: "stalmail-web", redirectUris: {($o): true}, contacts: {}, scopes: {mail: true, contacts: true, calendars: true}}' \
    | ensure OAuthClient '{"clientId":"stalmail-web"}' >/dev/null
  # Tracer + redémarrage avant l'ACME : un restart couperait la demande Let's Encrypt en cours.
  restart=0
  if provision_tracer; then restart=1; fi
  stalwart_hardening "$restart" || die "configuration du relais de Stalwart impossible"
  if [[ $TLS_MODE != internal ]]; then provision_acme "$domain_id"; fi
  provision_relay
}

# Scopes demandés par le webmail (URN : les formes courtes « mail », « contacts »… sont refusées dans la requête OAuth).
OAUTH_SCOPES="urn:ietf:params:oauth:scope:mail urn:ietf:params:oauth:scope:contacts urn:ietf:params:oauth:scope:calendars"

# Connexion OAuth du compte de l'administrateur, comme le webmail (contrat /api/auth de Stalwart 1.0), puis échange du code.
oauth_login_ok() {
  local verifier challenge redirect state query params code
  verifier=$(openssl rand -hex 32)
  challenge=$(printf '%s' "$verifier" | openssl dgst -sha256 -binary | openssl base64 -A | tr '+/' '-_' | tr -d '=')
  redirect=$(webmail_origin "$MAIL_HOSTNAME" "$WEBMAIL_PORT")
  state=$(openssl rand -hex 16)
  query=$(R=$redirect C=$challenge S=$state SC=$OAUTH_SCOPES jq -rn '"client_id=stalmail-web&redirect_uri=\(env.R | @uri)"
    + "&response_type=code&state=\(env.S)&code_challenge=\(env.C)&code_challenge_method=S256&scope=\(env.SC | @uri)"')
  # Code et state lus dans location (URL de retour) ; code gardé encodé, tel qu'il repart dans le corps de /auth/token.
  params=$(EMAIL=$ADMIN_EMAIL PASS=$ADMIN_EMAIL_PASSWORD Q=$query jq -cn '{type: "authCode",
      accountName: env.EMAIL, accountSecret: env.PASS, query: env.Q, consent: true}' \
    | curl -sS -H 'Content-Type: application/json' --data @- "$API_URL/api/auth" \
    | jq -c '.location // "" | (split("?")[1] // "") | split("&") | map(capture("^(?<key>[^=]+)=(?<value>.*)$")) | from_entries') \
    || return 1
  [[ $(jq -r '.state // empty' <<<"$params") == "$state" ]] || return 1
  code=$(jq -r '.code // empty' <<<"$params")
  [[ -n $code ]] || return 1
  [[ $(C=$code V=$verifier R=$redirect jq -rn '"grant_type=authorization_code&client_id=stalmail-web"
        + "&code=\(env.C)&code_verifier=\(env.V)&redirect_uri=\(env.R | @uri)"' \
      | curl -s -o /dev/null -w '%{http_code}' --data @- "$API_URL/auth/token") == 200 ]]
}

check_relay_port() { [[ $1 =~ ^[0-9]+$ ]] || die "port du relais invalide : « $1 » (nombre attendu)"; }

set_outbound() {
  local route
  route=$(jq -cn '[["x:MtaOutboundStrategy/get", {ids: ["singleton"]}, "g"]]' | stalwart_api \
    | jq -c '.methodResponses[0][1].list[0].route')
  if [[ $(jq -r '.else' <<<"$route") != "$1" ]]; then
    jq -c --arg t "$1" '.else = $t | [["x:MtaOutboundStrategy/set", {update: {singleton: {route: .}}}, "u"]]' \
      <<<"$route" | stalwart_api >/dev/null
  fi
}

provision_relay() {
  local route_id body resp
  [[ -z $RELAY_HOST ]] || check_relay_port "$RELAY_PORT"
  resp=$(jq -cn '[["x:MtaRoute/get", {ids: null, properties: ["name"]}, "g"]]' | stalwart_api) \
    || die "interrogation impossible : MtaRoute"
  route_id=$(jq -r '[.methodResponses[0][1].list[] | select(.name == "relay") | .id][0] // empty' <<<"$resp")
  if [[ -z $RELAY_HOST ]]; then
    # Plus de relais : retour direct (mx) avant de supprimer la route.
    set_outbound "'mx'" || die "stratégie sortante : changement impossible"
    if [[ -n $route_id ]]; then
      jq -cn --arg i "$route_id" '[["x:MtaRoute/set", {destroy: [$i]}, "d"]]' | stalwart_api >/dev/null \
        || die "suppression du relais impossible"
    fi
    return 0
  fi
  # Format Stalwart 1.2 : `auth` ; ≥ 1.2.2 ignore sans erreur authUsername/authSecret (ancien format).
  body=$(H=$RELAY_HOST P=$RELAY_PORT U=$RELAY_USER S=$RELAY_PASS jq -cn '{host: env.H, port: (env.P | tonumber),
      implicitTls: (env.P == "465")}
    + (if env.U == "" then {auth: {"@type": "None"}}
       else {auth: {"@type": "Basic", username: env.U, secret: {"@type": "Value", secret: env.S}}} end)')
  if [[ -n $route_id ]]; then
    # Mise à jour en place : la stratégie ne bouge que si elle n'était pas déjà « relay ».
    resp=$(printf '%s' "$body" | jq -c --arg i "$route_id" '[["x:MtaRoute/set", {update: {($i): .}}, "u"]]' | stalwart_api) \
      || die "mise à jour du relais impossible"
    jq -e --arg i "$route_id" '.methodResponses[0][1].updated | type == "object" and has($i)' <<<"$resp" >/dev/null \
      || die "mise à jour du relais impossible : $(jq -c '.methodResponses[0][1].notUpdated // .' <<<"$resp" | cut -c1-300)"
  else
    set_outbound "'mx'" || die "stratégie sortante : changement impossible"
    body=$(jq -c '. + {"@type": "Relay", name: "relay", protocol: "smtp", allowInvalidCerts: false}' <<<"$body")
    resp=$(printf '%s' "$body" | jq -c '[["x:MtaRoute/set", {create: {r: .}}, "c"]]' | stalwart_api) \
      || die "création du relais impossible"
    [[ -n $(jq -r '.methodResponses[0][1].created.r.id // empty' <<<"$resp") ]] \
      || die "création du relais impossible : $(jq -c '.methodResponses[0][1].notCreated // .' <<<"$resp" | cut -c1-300)"
  fi
  set_outbound "'relay'" || die "stratégie sortante : changement impossible"
  info "  Relais SMTP : $RELAY_HOST:$RELAY_PORT" >&2
}

# Lignes de la zone de MAIL_DOMAIN que l'utilisateur publie (filtrées ; MTA-STS et autoconfiguration retirés hors port 443).
dns_zone_lines() {
  jq -cn '[["x:Domain/get", {ids: null, properties: ["name", "dnsZoneFile"]}, "g"]]' | stalwart_api \
    | jq -r --arg d "$MAIL_DOMAIN" '.methodResponses[0][1].list[] | select(.name == $d) | .dnsZoneFile' | filter_dns_zone \
    | if [[ ${WEBMAIL_PORT:-443} == 443 ]]; then cat; else grep -vE '^(_?mta-sts|autoconfig|autodiscover)\.'; fi
}

print_dns() {
  local ip=127.0.0.1
  [[ $MAIL_HOSTNAME == localhost ]] || ip=${PUBLIC_IP:-$(curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || true)}
  info ""
  info "Enregistrements DNS à créer chez votre fournisseur de domaine :"
  dns_zone_lines
  printf '%-42s A    %s\n' "$MAIL_HOSTNAME." "${ip:-<IP publique du serveur>}"
  [[ ${WEBMAIL_PORT:-443} != 443 ]] || info "MTA-STS et autoconfiguration (mta-sts, autoconfig, autodiscover) s'activent une fois ces noms publiés : relancez alors ./install.sh."
  info "Ou laissez Stalwart les publier chez votre fournisseur (sauf A et MX) : voir « DNS automatique » dans le README, puis ./install.sh dns."
}

print_summary() {
  info ""
  info "Webmail : $(webmail_origin "$MAIL_HOSTNAME" "$WEBMAIL_PORT")"
  info "Administration Stalwart : https://$MAIL_HOSTNAME:$ADMIN_PORT/admin"
  if [[ ${USER_CREATED:-0} == 1 ]]; then
    info "Premier utilisateur : $ADMIN_EMAIL"
    # Assistant web : la personne a choisi ce mot de passe ; il n'est jamais affiché (ni dans son journal).
    [[ ${STALMAIL_WIZARD:-0} == 1 ]] || info "Mot de passe (affiché une seule fois, conservé dans .env) : $ADMIN_EMAIL_PASSWORD"
  fi
}

probe_port25() {
  local i
  for i in 1 2 3; do
    if timeout 5 bash -c '</dev/tcp/gmail-smtp-in.l.google.com/25' 2>/dev/null; then echo ok; return; fi
    ((i < 3)) && sleep 2
  done
  echo closed
}
public_ip() { curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || true; }
resolve_a() { { getent ahostsv4 "$1" 2>/dev/null || true; } | awk 'NR == 1 { print $1 }'; }
resolve_ptr() { { getent hosts "$1" 2>/dev/null || true; } | awk 'NR == 1 { print $2 }'; }

# AAAA par DNS-over-HTTPS : stalmail n'écoute qu'en IPv4, un AAAA sur le nom d'hôte enverrait les clients IPv6 dans le vide.
resolve_aaaa() {
  curl -fsS --max-time 5 "https://dns.google/resolve?name=$1&type=AAAA" 2>/dev/null \
    | jq -r '.Answer[]? | select(.type == 28) | .data' 2>/dev/null || true
}

# TXT par DNS-over-HTTPS (curl seul ; dig absent des images minimales). Morceaux "…" "…" recollés.
resolve_txt() {
  local resp
  resp=$(curl -fsS --max-time 5 "https://dns.google/resolve?name=$1&type=TXT" 2>/dev/null) || return 1 # injoignable ≠ absent
  jq -r '.Answer[]? | select(.type == 16) | .data | gsub("\" \""; "") | ltrimstr("\"") | rtrimstr("\"")' <<<"$resp" 2>/dev/null || true
}

dkim_dns_report() {
  local sel key txt re='(^|;)p=([^;]*)'
  while IFS=$'\t' read -r sel key; do
    txt=$(resolve_txt "$sel._domainkey.$1") || { warn "DKIM : vérification DNS impossible (résolveur injoignable)"; return 0; }
    if [[ -z $txt ]]; then
      warn "DKIM $sel : enregistrement absent du DNS ($sel._domainkey.$1) — publiez-le (voir « Enregistrements DNS » de ./install.sh)"
    elif [[ ${txt//[[:space:]]/} =~ $re && ${BASH_REMATCH[2]} == "$key" ]]; then
      info "✓ DKIM $sel publiée"
    else
      warn "DKIM $sel : la clé publiée dans le DNS ne correspond pas à celle de Stalwart"
    fi
  done
}

is_tty() { [[ -t 0 ]]; }

deliverability() {
  local mode=${1:-interactive} ip port25 ptr="" k keys aaaa
  ip=${PUBLIC_IP:-$(public_ip)}
  port25=$(probe_port25)
  [[ -z $ip ]] || ptr=$(resolve_ptr "$ip")
  info ""
  info "Diagnostic de délivrabilité :"
  deliverability_report "$port25" "$ip" "$(resolve_a "$MAIL_HOSTNAME")" "$ptr" "$MAIL_HOSTNAME"
  aaaa=$(resolve_aaaa "$MAIL_HOSTNAME")
  [[ -z $aaaa ]] || warn "$MAIL_HOSTNAME a une adresse IPv6 publiée (AAAA ${aaaa//$'\n'/, }) alors que stalmail n'écoute qu'en IPv4 : supprimez cet enregistrement chez votre fournisseur DNS."
  API_AUTH=${STALWART_ADMIN:-}
  if keys=$(jq -cn '[["x:DkimSignature/get", {ids: null, properties: ["selector", "stage", "publicKey"]}, "g"]]' | stalwart_api 2>/dev/null \
    | jq -r '.methodResponses[0][1].list[] | select(.stage == "active") | "\(.selector)\t\(.publicKey)"' 2>/dev/null); then
    if [[ -n $keys ]]; then dkim_dns_report "$MAIL_DOMAIN" <<<"$keys"
    else info "DKIM : clés en cours de génération par Stalwart — relancez ./install.sh status dans une minute"; fi
  else warn "DKIM : clés de Stalwart illisibles (vérification DNS ignorée)"; fi
  if [[ $port25 == closed && -z $RELAY_HOST && $mode == interactive ]] && is_tty; then
    read -r -p "Hôte du relais SMTP (vide pour passer) : " RELAY_HOST
    [[ -n $RELAY_HOST ]] || return 0
    read -r -p "Port du relais [587] : " RELAY_PORT
    RELAY_PORT=${RELAY_PORT:-587}
    check_relay_port "$RELAY_PORT"
    read -r -p "Identifiant du relais : " RELAY_USER
    read -r -s -p "Mot de passe du relais : " RELAY_PASS
    echo
    for k in RELAY_HOST RELAY_PORT RELAY_USER RELAY_PASS; do env_check "$k" "${!k}"; done # tout valider avant d'écrire
    for k in RELAY_HOST RELAY_PORT RELAY_USER RELAY_PASS; do env_set "$k" "${!k}"; done
    API_AUTH=$STALWART_ADMIN provision_relay
  fi
}

cert_expiry() {
  local end
  end=$(openssl s_client -connect "127.0.0.1:$2" -servername "$MAIL_HOSTNAME" </dev/null 2>/dev/null \
    | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2) || true
  info "Certificat $1 : ${end:-indisponible}"
}

# Journal de Caddy (stalmail-web) sur stdin → cause en clair du dernier échec d'obtention de certificat (rien si aucun).
tls_cause() {
  local l
  l=$(grep -E '"logger":"tls[.a-z_]*"' | grep -E '"level":"error"' | tail -n 1) || true
  case $l in
    "") ;;
    *rateLimited*) echo "Let's Encrypt a déjà délivré trop de certificats pour ce nom cette semaine ; réessayez dans quelques jours ou utilisez un autre nom" ;;
    *acme:error:caa* | *CAA*) echo "un enregistrement CAA interdit Let's Encrypt" ;;
    *acme:error:dns* | *acme:error:unauthorized* | *acme:error:connection* | *NXDOMAIN*) echo "le nom ne mène pas encore à ce serveur" ;;
    *) echo "Let's Encrypt refuse pour l'instant (voir docker compose logs stalmail-web)" ;;
  esac
}

# Le webmail présente-t-il un certificat valide pour son nom ? Sinon : avertissement. La cause n'est lue dans Caddy
# (15 dernières minutes) que pour un échec TLS (curl 35 : poignée de main refusée, pas de certificat ; 60 : certificat
# non vérifiable) ; une connexion refusée ou un délai dépassé n'ont rien à voir avec Let's Encrypt.
web_cert_check() {
  local cause rc=0
  [[ ${TLS_MODE:-auto} != internal ]] || return 0
  curl -fsS --max-time 10 -o /dev/null --resolve "$MAIL_HOSTNAME:${WEBMAIL_PORT:-443}:127.0.0.1" \
    "https://$MAIL_HOSTNAME:${WEBMAIL_PORT:-443}/" 2>/dev/null || rc=$?
  case $rc in
    0) return 0 ;;
    35 | 60)
      cause=$(compose logs --no-color --no-log-prefix --since 15m stalmail-web 2>/dev/null | tls_cause)
      warn "le certificat HTTPS de $MAIL_HOSTNAME n'est pas (encore) valide${cause:+ : $cause}" ;;
    *) warn "le webmail ne répond pas en HTTPS sur ce serveur (curl : code $rc) : voir docker compose logs stalmail-web" ;;
  esac
  return 1
}

cmd_status() {
  local old
  load_env
  compose ps || warn "impossible de lister les conteneurs (la pile est-elle démarrée ?)"
  info ""
  df -h . | awk 'NR == 2 { print "Espace disque libre : " $4 " (" $5 " utilisé)" }'
  cert_expiry "du webmail" "$WEBMAIL_PORT"
  web_cert_check || true
  cert_expiry "de Stalwart (admin, IMAP, SMTP)" "$ADMIN_PORT"
  API_AUTH=${STALWART_ADMIN:-}
  info ""
  dns_status
  services_status
  bans_status
  old=$(old_volumes_size) || old=
  [[ -z $old ]] || info "Anciennes données (avant Stalwart 1.0) : $old, supprimées à la prochaine mise à jour"
  if [[ $MAIL_HOSTNAME != localhost ]]; then deliverability batch; fi
}

# ---------- DNS automatique (spec 2026-10-13) ----------

# Sortie de busybox nslookup → une valeur par ligne (TXT sans guillemets, MX « prio hôte », NS « hôte », A « ip », CNAME « cible »).
# L'en-tête « Address:<TAB>ip:port » (serveur interrogé) est exclu : les réponses A ont une espace.
nslookup_values() {
  sed -nE 's/^[^\t]+\t(text|mail exchanger|nameserver|canonical name) = //p; s/^Address: ([0-9a-fA-F.:]+)$/\1/p' | sed -E 's/^"(.*)"$/\1/'
}

in_domain() { [[ ${1,,} == "${2,,}" || ${1,,} == *".${2,,}" ]]; }

# Avant toute lecture DNS : un échec de Docker ne doit pas passer pour un serveur DNS injoignable.
alpine_ready() { docker image inspect "$ALPINE" >/dev/null 2>&1 || docker pull -q "$ALPINE" >/dev/null 2>&1; }
dns_docker_ready() {
  alpine_ready || die "Docker injoignable ou image $ALPINE impossible à télécharger : rien n'a été modifié"
}

txt_of_family() { grep -iE "^v=$1([ ;]|$)" || true; }

record_state() {
  local cur exp
  cur=$(tr -s '[:space:]' ' ' <<<"$1" | sed 's/^ //; s/ $//')
  exp=$(tr -s '[:space:]' ' ' <<<"$2" | sed 's/^ //; s/ $//')
  if [[ -z $cur ]]; then echo absent; elif [[ $cur == "$exp" ]]; then echo same; else echo different; fi
}

mx_includes() { awk '{ sub(/\.$/, "", $2); print $2 }' | grep -qixF "$1"; }

# Oui seulement sur réponse explicite dans un terminal : STALMAIL_ASSUME_YES n'y répond jamais.
yes_no() {
  [[ -t 0 ]] || return 1
  local r
  read -r -p "$1 [o/N] " r
  [[ $r == [oOyY]* ]]
}

# dns_decide LIBELLÉ ACTUEL ATTENDU [ACTUEL2 ATTENDU2] → publish (absent ou identique) | keep (différent, sans accord).
dns_decide() {
  local label=$1 diff=0
  shift
  while (($# >= 2)); do
    if [[ -n $2 && $(record_state "$1" "$2") == different ]]; then
      diff=1
      { info "$label actuel     : $1"; info "$label de Stalwart : $2"; } >&2
    fi
    shift 2
  done
  if ((diff == 0)) || yes_no "Remplacer votre $label par celui de Stalwart ?"; then echo publish; else echo keep; fi
}

dns_publish_list() {
  jq -cn --arg s "$1" --arg d "$2" '{dkim: true, srv: true}
    + (if $s == "publish" then {spf: true} + (if $d == "publish" then {dmarc: true} else {} end) else {} end)'
}

# Serveur faisant autorité « ip[:port] » : DNS_CHECK_SERVER (tests), sinon le premier NS du domaine.
dns_authority() {
  if [[ -n ${DNS_CHECK_SERVER:-} ]]; then echo "$DNS_CHECK_SERVER"; return; fi
  local ns ip
  ns=$(curl -fsS --max-time 5 "https://dns.google/resolve?name=$MAIL_DOMAIN&type=NS" \
    | jq -r '[.Answer[]? | select(.type == 2) | .data][0] // empty') || return 1
  [[ -n $ns ]] || return 1
  ip=$(curl -fsS --max-time 5 "https://dns.google/resolve?name=$ns&type=A" \
    | jq -r '[.Answer[]? | select(.type == 1) | .data][0] // empty') || return 1
  [[ -n $ip ]] && echo "$ip"
}

# dns_lookup SERVEUR TYPE NOM : lu sur le serveur faisant autorité, sans cache. NXDOMAIN = vide.
dns_lookup() {
  local srv=$1 port=53 out rc=0
  if [[ $srv == *:* ]]; then port=${srv##*:}; srv=${srv%:*}; fi
  out=$(docker run --rm --network "${PROJECT}_default" "$ALPINE" nslookup "-type=$2" "-port=$port" "$3" "$srv" 2>&1) || rc=$?
  if ((rc != 0)) && ! grep -q NXDOMAIN <<<"$out"; then return 1; fi
  nslookup_values <<<"$out"
}

# Valeur TXT attendue par Stalwart (zone passée par filter_dns_zone) pour NOM et FAMILLE.
zone_txt() { awk -v n="$2." -v f="\"v=$3" '$1 == n && $2 == "TXT" && index($0, f)' <<<"$1" | sed -E 's/^[^"]*"(.*)"$/\1/'; }

dns_prereq_fail() {
  warn "$1"
  print_dns
  die "créez d'abord ces enregistrements chez votre fournisseur, puis relancez ./install.sh dns"
}

dns_tasks() {
  local resp
  resp=$(jq -cn '[["x:Task/query", {filter: {"@type": "DnsManagement"}}, "q"],
      ["x:Task/get", {"#ids": {resultOf: "q", name: "x:Task/query", path: "/ids"}}, "g"]]' | stalwart_api) || return 1
  jq -c --arg d "$1" '[.methodResponses[1][1].list[] | select(.domainId == $d)]' <<<"$resp"
}

# Tâches en échec (ids) : Failed (permanent), Retry (Stalwart 1.0 : erreur transitoire réessayée sans fin), Stalled.
dns_failed_ids() { dns_tasks "$1" | jq -c '[.[] | select(.status["@type"] | IN("Failed", "Retry", "Stalled")) | .id]'; }

# Succès quand plus aucune tâche DnsManagement du domaine n'attend (Stalwart supprime une tâche réussie), hors échecs
# antérieurs (BEFORE). Un premier Retry peut être un 5xx passager du fournisseur : l'échec n'est rendu qu'au deuxième essai.
dns_wait() {
  local did=$1 before=$2 i tasks reason
  for ((i = 0; i < 40; i++)); do
    tasks=$(dns_tasks "$did") || return 2
    reason=$(jq -r --argjson b "$before" '[.[] | select((.id | IN($b[])) | not) | .status
        | select(.["@type"] == "Failed" or .["@type"] == "Stalled" or (.["@type"] == "Retry" and (.attemptNumber // 0) >= 2))][0]
      // empty | .failureReason // "tâche bloquée par Stalwart"' <<<"$tasks")
    if [[ -n $reason ]]; then printf '%s\n' "$reason"; return 1; fi
    jq -e --argjson b "$before" 'all(.[]; .id | IN($b[]))' <<<"$tasks" >/dev/null && return 0
    sleep 3
  done
  return 3
}

# Clés actives sans échéance (Stalwart < v0.16.25) → rotation dans 90 jours. Jamais « maintenant » : le gabarit de sélecteur est daté au jour,
# une rotation le jour de création réutiliserait le même nom et Stalwart effacerait ensuite le TXT de la clé active.
dkim_adopt() {
  local did=$1 ids when resp
  resp=$(jq -cn '[["x:DkimSignature/get", {ids: null, properties: ["domainId", "stage", "nextTransitionAt"]}, "g"]]' | stalwart_api) || return 1
  ids=$(jq -c --arg d "$did" '[.methodResponses[0][1].list[]
    | select(.domainId == $d and .stage == "active" and .nextTransitionAt == null) | .id]' <<<"$resp")
  if [[ $ids == '[]' ]]; then
    # Depuis Stalwart v0.16.25, passer en DNS automatique programme lui-même la rotation : on l'annonce seulement.
    when=$(jq -r --arg d "$did" '[.methodResponses[0][1].list[] | select(.domainId == $d and .stage == "active")
      | .nextTransitionAt // empty] | min // empty' <<<"$resp")
    [[ -z $when ]] || info "Rotation DKIM : prochaine le ${when%%T*} (puis tous les 90 jours, par Stalwart)"
    return 0
  fi
  when=$(date -u -d '+90 days' +%Y-%m-%dT%H:%M:%SZ)
  resp=$(jq -cn --argjson ids "$ids" --arg w "$when" --arg d "$did" '
      [["x:DkimSignature/set", {update: ($ids | map({(.): {nextTransitionAt: $w}}) | add)}, "u"],
       ["x:Task/set", {create: {k: {"@type": "DkimManagement", domainId: $d}}}, "t"]]' | stalwart_api) || return 1
  jq -e --argjson ids "$ids" '((.methodResponses[0][1].updated // {}) | keys | sort) == ($ids | sort)
    and .methodResponses[1][1].created.k.id != null' <<<"$resp" >/dev/null || return 1
  info "Rotation DKIM : prochaine le ${when%%T*} (puis tous les 90 jours, par Stalwart)"
}

cmd_dns() {
  local resp sid sdesc did mode zone ip a auth mx cur host_txt dmarc_txt spf dmarc list before reason rc others
  local exp_spf exp_host exp_dmarc origin tls_txt tlsrpt n v busy_m busy_c busy_d names
  load_env
  migration_interrupted_check
  API_AUTH=$STALWART_ADMIN
  [[ -n $API_AUTH ]] || die "STALWART_ADMIN absent de .env : lancez d'abord ./install.sh"
  resp=$(jq -cn --arg n "$MAIL_DOMAIN" '[["x:DnsServer/get", {ids: null, properties: ["description"]}, "s"],
      ["x:Domain/query", {filter: {name: $n}}, "q"],
      ["x:Domain/get", {"#ids": {resultOf: "q", name: "x:Domain/query", path: "/ids"},
        properties: ["dnsManagement", "dnsZoneFile"]}, "d"]]' | stalwart_api) \
    || die "Stalwart injoignable : la pile est-elle démarrée ?"
  case $(jq '.methodResponses[0][1].list | length' <<<"$resp") in
    0)
      info "Aucun serveur DNS dans Stalwart. Créez celui de votre fournisseur dans l'administration :"
      info "  https://$MAIL_HOSTNAME:$ADMIN_PORT/admin → Settings › Network › DNS › DNS Providers"
      info "  (Cloudflare : jeton « Zone : Read » + « DNS : Edit », limité à la zone $MAIL_DOMAIN)"
      info "Puis relancez ./install.sh dns."
      exit 1 ;;
    1) ;;
    *) die "plusieurs serveurs DNS dans Stalwart : gardez-en un seul (Settings › Network › DNS › DNS Providers)" ;;
  esac
  sid=$(jq -r '.methodResponses[0][1].list[0].id' <<<"$resp")
  sdesc=$(jq -r '.methodResponses[0][1].list[0].description' <<<"$resp")
  did=$(jq -r '.methodResponses[2][1].list[0].id // empty' <<<"$resp")
  [[ -n $did ]] || die "domaine $MAIL_DOMAIN introuvable dans Stalwart"
  mode=$(jq -r '.methodResponses[2][1].list[0].dnsManagement["@type"]' <<<"$resp")
  origin=$(jq -c '.methodResponses[2][1].list[0].dnsManagement.origin // null' <<<"$resp")
  zone=$(jq -r '.methodResponses[2][1].list[0].dnsZoneFile' <<<"$resp" | filter_dns_zone)

  # Prérequis (spec §4.2) : sans eux, le SPF publié n'autoriserait pas ce serveur.
  dns_docker_ready
  auth=$(dns_authority) || die "serveurs DNS de $MAIL_DOMAIN introuvables : rien n'a été modifié"
  ip=${PUBLIC_IP:-$(public_ip)}
  # Nom d'hôte dans la zone : lu sur le serveur faisant autorité (pas /etc/hosts ni un cache) ; sinon résolution du système.
  if in_domain "$MAIL_HOSTNAME" "$MAIL_DOMAIN"; then
    a=$(dns_lookup "$auth" A "$MAIL_HOSTNAME") || die "serveur DNS de $MAIL_DOMAIN injoignable ($auth) : rien n'a été modifié"
  else
    a=$(resolve_a "$MAIL_HOSTNAME")
  fi
  if [[ -z $ip ]] || ! grep -qxF "$ip" <<<"$a"; then
    dns_prereq_fail "l'enregistrement A de $MAIL_HOSTNAME (${a:-absent}) ne désigne pas ce serveur (${ip:-IP publique inconnue})"
  fi
  mx=$(dns_lookup "$auth" MX "$MAIL_DOMAIN") || die "serveur DNS de $MAIL_DOMAIN injoignable ($auth) : rien n'a été modifié"
  mx_includes "$MAIL_HOSTNAME" <<<"$mx" || dns_prereq_fail "le MX de $MAIL_DOMAIN (${mx:-absent}) doit désigner $MAIL_HOSTNAME"

  exp_spf=$(zone_txt "$zone" "$MAIL_DOMAIN" spf1)
  exp_host=$(zone_txt "$zone" "$MAIL_HOSTNAME" spf1)
  exp_dmarc=$(zone_txt "$zone" "_dmarc.$MAIL_DOMAIN" DMARC1)
  cur=$(dns_lookup "$auth" TXT "$MAIL_DOMAIN") || die "serveur DNS injoignable ($auth) : rien n'a été modifié"
  host_txt=""
  if [[ -n $exp_host ]]; then host_txt=$(dns_lookup "$auth" TXT "$MAIL_HOSTNAME") || die "serveur DNS injoignable ($auth) : rien n'a été modifié"; fi
  spf=$(dns_decide SPF "$(txt_of_family spf1 <<<"$cur")" "$exp_spf" "$(txt_of_family spf1 <<<"$host_txt")" "$exp_host")
  if [[ $spf == keep ]]; then
    warn "SPF gardé : il doit autoriser ce serveur (ajoutez « mx »). DMARC non publié : un « p=reject » rejetterait le courrier de vos autres expéditeurs."
    dmarc=keep
  else
    dmarc_txt=$(dns_lookup "$auth" TXT "_dmarc.$MAIL_DOMAIN") || die "serveur DNS injoignable ($auth) : rien n'a été modifié"
    dmarc=$(dns_decide DMARC "$(txt_of_family DMARC1 <<<"$dmarc_txt")" "$exp_dmarc")
    [[ $dmarc == publish ]] || warn "DMARC gardé tel quel."
    others=$(grep -viE '^v=spf1( |$)' <<<"$cur" || true)
    [[ -z $others ]] || info "Autres TXT de $MAIL_DOMAIN, conservés si votre fournisseur sait les lister :"$'\n'"$others"
  fi
  # 0.3 : TLS-RPT (gardé s'il diffère, sauf accord) ; noms de service déjà pris par autre chose → exclus.
  tls_txt=$(dns_lookup "$auth" TXT "_smtp._tls.$MAIL_DOMAIN") || die "serveur DNS injoignable ($auth) : rien n'a été modifié"
  tlsrpt=$(dns_decide TLS-RPT "$(txt_of_family TLSRPTv1 <<<"$tls_txt")" "$(zone_txt "$zone" "_smtp._tls.$MAIL_DOMAIN" TLSRPTv1)")
  busy_m=ok busy_c=ok busy_d=ok
  if [[ ${WEBMAIL_PORT:-443} == 443 ]]; then
    for n in mta-sts autoconfig autodiscover; do
      v=$(dns_lookup "$auth" A "$n.$MAIL_DOMAIN") || die "serveur DNS injoignable ($auth) : rien n'a été modifié"
      case $(service_name_state "$ip" "$MAIL_HOSTNAME" "$v") in
        publish) continue ;;
        keep) info "$n.$MAIL_DOMAIN désigne déjà ce serveur (enregistrement A) : conservé, non republié"
          [[ $n != mta-sts ]] || info "  Publiez alors vous-même le TXT _mta-sts affiché par ./install.sh." ;;
        *) warn "$n.$MAIL_DOMAIN est déjà utilisé (${v//$'\n'/, }) : non publié" ;;
      esac
      case $n in mta-sts) busy_m=busy ;; autoconfig) busy_c=busy ;; autodiscover) busy_d=busy ;; esac
    done
  else
    info "MTA-STS et autoconfiguration non publiés : le webmail doit être sur le port 443."
  fi
  list=$(jq -cn --argjson a "$(dns_publish_list "$spf" "$dmarc")" \
    --argjson b "$(dns_service_list "$tlsrpt" "${WEBMAIL_PORT:-443}" "$busy_m" "$busy_c" "$busy_d")" '$a + $b')
  info ""
  info "Publication automatique par « $sdesc » : $(jq -r 'keys_unsorted | join(", ")' <<<"$list")"
  info "Jamais publiés : A, MX, CAA (ils restent chez votre fournisseur)."
  if jq -e '.mtaSts or .autoConfigLegacy or .autoDiscover' <<<"$list" >/dev/null; then
    info "Une fois ces noms visibles, le webmail redémarre quelques secondes pour les activer."
  fi
  confirm "Publier ces enregistrements ?"

  before=$(dns_failed_ids "$did") || die "Stalwart injoignable"
  # Domaine déjà automatique : Stalwart ne republie qu'au passage Manuel → Automatique, d'où la tâche explicite.
  # origin (zone parente réglée dans l'admin) conservé : Domain/set remplace tout l'objet dnsManagement.
  resp=$(jq -cn --arg i "$did" --arg s "$sid" --argjson l "$list" --arg m "$mode" --argjson o "$origin" '
      [["x:Domain/set", {update: {($i): {dnsManagement: {"@type": "Automatic", dnsServerId: $s, origin: $o, publishRecords: $l}}}}, "u"]]
      + (if $m == "Automatic" then [["x:Task/set", {create: {t: {"@type": "DnsManagement", domainId: $i, updateRecords: $l}}}, "t"]] else [] end)' \
    | stalwart_api) || die "Stalwart injoignable"
  jq -e --arg i "$did" '.methodResponses[0][1].updated | has($i)' <<<"$resp" >/dev/null 2>&1 \
    || die "activation refusée par Stalwart : $(jq -c '.methodResponses[0][1].notUpdated' <<<"$resp")"
  info "Publication en cours…"
  if reason=$(dns_wait "$did" "$before"); then
    [[ $before == '[]' ]] || jq -cn --argjson b "$before" '[["x:Task/set", {destroy: $b}, "d"]]' | stalwart_api >/dev/null || true
    dkim_adopt "$did" || warn "rotation DKIM non armée : relancez ./install.sh dns"
    names=$(jq -r --arg d "$MAIL_DOMAIN" '[(if .mtaSts then "mta-sts." + $d else empty end),
      (if .autoConfigLegacy then "autoconfig." + $d else empty end), (if .autoDiscover then "autodiscover." + $d else empty end)] | join(" ")' <<<"$list")
    if [[ -n $names ]]; then
      # shellcheck disable=SC2086 # liste de noms sans espace
      dns_wait_names "$auth" "$ip" $names || warn "noms pas encore visibles ($names) : relancez ./install.sh dans quelques minutes"
    fi
    services_sync # aussi quand rien n'est publié : noms déjà en place (A vers ce serveur)
    info "✓ Publié chez « $sdesc » : visible partout sous 30 min environ ; vérifiez ensuite avec ./install.sh status."
  else
    rc=$?
    case $rc in
      2) die "Stalwart injoignable pendant la publication" ;;
      3) warn "publication toujours en cours après 2 minutes : vérifiez avec ./install.sh status" ;;
      *) warn "échec de la publication : $reason"
         die "la publication a pu être partielle ; corrigez le serveur DNS dans l'administration, puis relancez ./install.sh dns" ;;
    esac
  fi
}

dns_status_report() {
  local line
  jq -r '
    (if .mode == "Automatic" then "I:DNS : automatique (\(.server // "serveur DNS inconnu"))" else "I:DNS : manuel" end),
    # Retry : erreur passagère que Stalwart réessaie lui-même (Stalwart 1.0) ; Failed, Stalled : échec définitif.
    (if .mode == "Automatic" then (.failed[] | if .state == "Retry"
        then "W:tâche \(.type) : Stalwart réessaie\(if .reason then " (\(.reason))" else "" end) — si cela dure, vérifiez le serveur DNS puis relancez ./install.sh dns"
        else "W:tâche \(.type) en échec : \(.reason // "raison inconnue") — relancez ./install.sh dns" end) else empty end),
    (if .mode != "Automatic" and any(.keys[]; .nextTransitionAt != null) then
      "W:DNS manuel mais rotation DKIM programmée : la nouvelle clé ne sera pas publiée et la signature DKIM cassera. Repassez en automatique (./install.sh dns) ou retirez l\u0027échéance des clés dans l\u0027administration."
     else empty end),
    ([.keys[] | select(.stage == "active") | .nextTransitionAt // empty] | min
      | if . then "I:Rotation DKIM : prochaine le \(.[0:10])" else "I:Rotation DKIM : aucune rotation prévue" end),
    (.keys[] | select(.stage == "pending") | "W:clé DKIM \(.selector) : publication en attente (Stalwart réessaie ; vérifiez le serveur DNS)"),
    (.keys[] | select(.stage == "retiring") | "I:Clé DKIM \(.selector) : en retrait (fin le \((.nextTransitionAt // "?")[0:10]))")
  ' | while IFS= read -r line; do
    case $line in W:*) warn "${line#W:}" ;; *) info "${line#I:}" ;; esac
  done
}

dns_status() {
  local resp
  resp=$(jq -cn --arg n "$MAIL_DOMAIN" '[["x:Domain/query", {filter: {name: $n}}, "q"],
      ["x:Domain/get", {"#ids": {resultOf: "q", name: "x:Domain/query", path: "/ids"}, properties: ["dnsManagement"]}, "d"],
      ["x:DnsServer/get", {ids: null, properties: ["description"]}, "s"],
      ["x:Task/query", {}, "tq"],
      ["x:Task/get", {"#ids": {resultOf: "tq", name: "x:Task/query", path: "/ids"}}, "t"],
      ["x:DkimSignature/get", {ids: null, properties: ["domainId", "selector", "stage", "nextTransitionAt"]}, "k"]]' \
    | stalwart_api 2>/dev/null) || { warn "DNS : état illisible dans Stalwart"; return 0; }
  jq -c '.methodResponses as $r | $r[1][1].list[0] as $d | {
      mode: $d.dnsManagement["@type"],
      server: ([$r[2][1].list[] | select(.id == $d.dnsManagement.dnsServerId) | .description][0]),
      failed: [$r[4][1].list[] | select(.domainId == $d.id and (.["@type"] == "DnsManagement" or .["@type"] == "DkimManagement")
          and (.status["@type"] | IN("Failed", "Retry", "Stalled")))
        | {type: .["@type"], state: .status["@type"], reason: .status.failureReason}],
      keys: [$r[5][1].list[] | select(.domainId == $d.id)]}' <<<"$resp" | dns_status_report
}

# ---------- MTA-STS et autoconfiguration (spec 2026-10-16) ----------

# Le nom désigne-t-il ce serveur ? stdin = valeurs A ou cibles CNAME (nslookup_values).
points_here() {
  local -a pat=(-e "$2")
  [[ -z $1 ]] || pat+=(-e "$1")
  sed 's/\.$//' | grep -qixF "${pat[@]}"
}

# Publier le CNAME de service ? absent ou déjà CNAME vers l'hôte → publish ; A vers ce serveur → keep (un CNAME au même
# nom serait refusé par le fournisseur, et le A suffit) ; autre chose → busy.
service_name_state() {
  if [[ -z $3 ]] || points_here "" "$2" <<<"$3"; then echo publish
  elif points_here "$1" "$2" <<<"$3"; then echo keep
  else echo busy; fi
}

# service_switch PORT IP HÔTE VALEURS… → on si port 443 et chaque nom désigne ce serveur.
service_switch() {
  local port=$1 ip=$2 host=$3 v
  shift 3
  if [[ $port != 443 ]]; then echo off; return; fi
  for v in "$@"; do
    if ! points_here "$ip" "$host" <<<"$v"; then echo off; return; fi
  done
  echo on
}

# Types publiés en plus de 0.2 : TLS-RPT (sauf gardé) ; services seulement sur le port 443 et noms libres.
dns_service_list() {
  jq -cn --arg t "$1" --arg p "$2" --arg m "$3" --arg c "$4" --arg d "$5" '
    (if $t == "publish" then {tlsRpt: true} else {} end)
    + (if $p == "443" and $m == "ok" then {mtaSts: true} else {} end)
    + (if $p == "443" and $c == "ok" then {autoConfigLegacy: true} else {} end)
    + (if $p == "443" and $d == "ok" then {autoDiscover: true} else {} end)'
}

mta_sts_id() { sed -nE 's/.*(^|[; ])id=([A-Za-z0-9]+).*/\2/p'; }

# Active dans Caddy les services dont les noms désignent ce serveur (spec 2026-10-16 §5).
# Lecture DNS impossible → état inchangé (ne jamais couper un service sur une panne de lecture).
services_sync() {
  local auth ip vm va vd mta auto out changed=0
  if [[ ${WEBMAIL_PORT:-443} != 443 ]]; then
    mta=off auto=off
    [[ -n $(env_get MTA_STS) ]] || info "MTA-STS et autoconfiguration : désactivés (le webmail doit être sur le port 443)."
  else
    # Pendant ./install.sh l'installation est déjà faite : avertir, ne pas l'interrompre.
    if ! alpine_ready; then
      warn "MTA-STS et autoconfiguration : Docker ou l'image $ALPINE indisponible, état inchangé"
      return 0
    fi
    if ! auth=$(dns_authority) || ! vm=$(dns_lookup "$auth" A "mta-sts.$MAIL_DOMAIN") \
      || ! va=$(dns_lookup "$auth" A "autoconfig.$MAIL_DOMAIN") || ! vd=$(dns_lookup "$auth" A "autodiscover.$MAIL_DOMAIN"); then
      warn "MTA-STS et autoconfiguration : DNS de $MAIL_DOMAIN illisible, état inchangé"
      return 0
    fi
    ip=${PUBLIC_IP:-$(public_ip)}
    mta=$(service_switch 443 "$ip" "$MAIL_HOSTNAME" "$vm")
    auto=$(service_switch 443 "$ip" "$MAIL_HOSTNAME" "$va" "$vd")
  fi
  # Toujours écrit (le message « port ≠ 443 » ne s'affiche qu'une fois) ; recréation seulement si la valeur effective change.
  [[ $mta == "${MTA_STS:-off}" ]] || changed=1
  [[ $auto == "${AUTOCONFIG:-off}" ]] || changed=1
  env_set MTA_STS "$mta"; MTA_STS=$mta
  env_set AUTOCONFIG "$auto"; AUTOCONFIG=$auto
  if ((changed)); then
    # Progression de docker compose sur stderr : affichée seulement en cas d'échec.
    if ! out=$(compose up -d --no-deps --wait stalmail-web 2>&1); then
      printf '%s\n' "$out" >&2
      die "le webmail ne redémarre pas après l'activation de MTA-STS ou de l'autoconfiguration"
    fi
    info "MTA-STS : $mta · autoconfiguration : $auto (webmail redémarré)"
  fi
}

# Attend (60 s max) que les noms publiés désignent ce serveur sur le serveur faisant autorité.
dns_wait_names() {
  local auth=$1 ip=$2 n i ok
  shift 2
  for ((i = 0; i < 12; i++)); do
    ok=1
    for n in "$@"; do points_here "$ip" "$MAIL_HOSTNAME" <<<"$(dns_lookup "$auth" A "$n" || true)" || ok=0; done
    ((ok)) && return 0
    sleep 5
  done
  return 1
}

# Politique MTA-STS servie par ce serveur (Caddy) ; certificat vérifié sauf en TLS interne (localhost).
mta_policy() {
  local -a k=()
  [[ ${TLS_MODE:-auto} != internal ]] || k=(-k)
  curl -fsS "${k[@]}" --max-time 10 --resolve "mta-sts.$MAIL_DOMAIN:443:127.0.0.1" "https://mta-sts.$MAIL_DOMAIN/.well-known/mta-sts.txt"
}

# ./install.sh mta-sts enforce|testing (spec 2026-10-16 §7). Le changement de mode change l'id du TXT _mta-sts.
cmd_mta_sts() {
  local mode=${1:-} cur resp did dmode before reason old new i
  [[ $mode == enforce || $mode == testing ]] || die "usage : $0 mta-sts <enforce|testing>"
  load_env
  API_AUTH=$STALWART_ADMIN
  [[ ${MTA_STS:-off} == on ]] || die "MTA-STS n'est pas actif (mta-sts.$MAIL_DOMAIN doit désigner ce serveur, port 443) : voir ./install.sh status"
  mta_policy >/dev/null || die "la politique n'est pas servie en HTTPS sur mta-sts.$MAIL_DOMAIN : rien n'a été modifié"
  # En enforce, un certificat SMTP invalide bloque le courrier entrant : le vérifier d'abord (sauf TLS interne, localhost).
  if [[ $mode == enforce && ${TLS_MODE:-auto} != internal ]]; then
    openssl s_client -starttls smtp -connect 127.0.0.1:25 -servername "$MAIL_HOSTNAME" -verify_hostname "$MAIL_HOSTNAME" \
      -verify_return_error </dev/null >/dev/null 2>&1 \
      || die "certificat SMTP de $MAIL_HOSTNAME invalide (port 25) : enforce bloquerait le courrier entrant ; rien n'a été modifié"
  fi
  cur=$(jq -cn '[["x:MtaSts/get", {ids: ["singleton"]}, "g"]]' | stalwart_api | jq -r '.methodResponses[0][1].list[0].mode') \
    || die "Stalwart injoignable"
  if [[ $cur == "$mode" ]]; then info "MTA-STS déjà en mode $mode."; return 0; fi
  old=$(jq -cn --arg n "$MAIL_DOMAIN" '[["x:Domain/query", {filter: {name: $n}}, "q"],
      ["x:Domain/get", {"#ids": {resultOf: "q", name: "x:Domain/query", path: "/ids"}, properties: ["dnsZoneFile"]}, "d"]]' \
    | stalwart_api | jq -r '.methodResponses[1][1].list[0].dnsZoneFile' | filter_dns_zone | grep -E '^_mta-sts\.' | mta_sts_id) || old=""
  jq -cn --arg m "$mode" '[["x:MtaSts/set", {update: {singleton: {mode: $m}}}, "u"],
      ["x:Action/set", {create: {a: {"@type": "ReloadSettings"}}}, "r"]]' | stalwart_api >/dev/null \
    || die "changement de mode refusé par Stalwart"
  info "MTA-STS : mode $mode."
  # Le rechargement peut ne pas être instantané : attendre le nouvel id avant de publier (sinon l'ancien repartirait).
  for ((i = 0; i < 10; i++)); do
    resp=$(jq -cn --arg n "$MAIL_DOMAIN" '[["x:Domain/query", {filter: {name: $n}}, "q"],
        ["x:Domain/get", {"#ids": {resultOf: "q", name: "x:Domain/query", path: "/ids"}, properties: ["dnsManagement", "dnsZoneFile"]}, "d"]]' \
      | stalwart_api) || die "Stalwart injoignable"
    new=$(jq -r '.methodResponses[1][1].list[0].dnsZoneFile' <<<"$resp" | filter_dns_zone | grep -E '^_mta-sts\.' | mta_sts_id) || new=""
    [[ -n $new && $new != "$old" ]] && break
    sleep 1
  done
  [[ -n $new && $new != "$old" ]] || die "Stalwart n'a pas pris en compte le mode $mode (id inchangé) : relancez ./install.sh dns pour republier le TXT _mta-sts"
  did=$(jq -r '.methodResponses[1][1].list[0].id' <<<"$resp")
  dmode=$(jq -r '.methodResponses[1][1].list[0].dnsManagement["@type"]' <<<"$resp")
  if [[ $dmode == Automatic ]]; then
    before=$(dns_failed_ids "$did") || die "Stalwart injoignable"
    jq -cn --arg i "$did" '[["x:Task/set", {create: {t: {"@type": "DnsManagement", domainId: $i, updateRecords: {mtaSts: true}}}}, "t"]]' \
      | stalwart_api >/dev/null || die "republication du TXT _mta-sts refusée par Stalwart"
    if reason=$(dns_wait "$did" "$before"); then
      info "✓ TXT _mta-sts republié."
    else
      die "republication du TXT _mta-sts en échec : ${reason:-délai dépassé} ; relancez ./install.sh dns pour le republier"
    fi
  else
    info "Publiez ce TXT chez votre fournisseur (il remplace l'ancien) :"
    jq -r '.methodResponses[1][1].list[0].dnsZoneFile' <<<"$resp" | filter_dns_zone | grep -E '^_mta-sts\.'
  fi
}

services_report() {
  local port=$1 mode=$2 mta=$3 mpts=$4 auto=$5 apts=$6 pol=$7 ids=$8 idp=$9
  if [[ $port != 443 ]]; then info "MTA-STS et autoconfiguration : indisponibles (webmail sur le port $port, 443 requis)"; return; fi
  if [[ $mta == on ]]; then
    info "MTA-STS : actif, mode $mode"
    ((mpts)) || warn "mta-sts.$MAIL_DOMAIN ne désigne plus ce serveur : relancez ./install.sh (le service sera désactivé)"
    ((pol)) || warn "politique MTA-STS non servie en HTTPS sur mta-sts.$MAIL_DOMAIN (certificat ?)"
    [[ -z $ids || $ids == "$idp" ]] || warn "TXT _mta-sts (id ${idp:-absent}) différent de celui de Stalwart (id $ids) : relancez ./install.sh dns, ou publiez le TXT affiché par ./install.sh"
  elif ((mpts)); then warn "mta-sts.$MAIL_DOMAIN désigne ce serveur mais n'est pas activé : relancez ./install.sh"
  else info "MTA-STS : inactif (mta-sts.$MAIL_DOMAIN ne désigne pas ce serveur)"; fi
  if [[ $auto == on ]]; then
    info "Autoconfiguration : active"
    ((apts)) || warn "autoconfig.$MAIL_DOMAIN ou autodiscover.$MAIL_DOMAIN ne désigne plus ce serveur : relancez ./install.sh (le service sera désactivé)"
  elif ((apts)); then warn "autoconfig.$MAIL_DOMAIN et autodiscover.$MAIL_DOMAIN désignent ce serveur mais ne sont pas activés : relancez ./install.sh"
  else info "Autoconfiguration : inactive (autoconfig.$MAIL_DOMAIN et autodiscover.$MAIL_DOMAIN doivent désigner ce serveur)"; fi
}

services_status() {
  local auth ip mode resp zone vm va vd mpts=0 apts=0 pol=0 ids="" idp=""
  if [[ ${WEBMAIL_PORT:-443} != 443 ]]; then services_report "$WEBMAIL_PORT" "" off 0 off 0 0 "" ""; return 0; fi
  resp=$(jq -cn --arg n "$MAIL_DOMAIN" '[["x:MtaSts/get", {ids: ["singleton"]}, "m"], ["x:Domain/query", {filter: {name: $n}}, "q"],
      ["x:Domain/get", {"#ids": {resultOf: "q", name: "x:Domain/query", path: "/ids"}, properties: ["dnsZoneFile"]}, "d"]]' \
    | stalwart_api 2>/dev/null) || { warn "MTA-STS : état illisible dans Stalwart"; return 0; }
  mode=$(jq -r '.methodResponses[0][1].list[0].mode' <<<"$resp")
  zone=$(jq -r '.methodResponses[2][1].list[0].dnsZoneFile' <<<"$resp" | filter_dns_zone)
  ids=$(zone_txt "$zone" "_mta-sts.$MAIL_DOMAIN" STSv1 | mta_sts_id)
  ip=${PUBLIC_IP:-$(public_ip)}
  if auth=$(dns_authority 2>/dev/null) && vm=$(dns_lookup "$auth" A "mta-sts.$MAIL_DOMAIN") \
    && va=$(dns_lookup "$auth" A "autoconfig.$MAIL_DOMAIN") && vd=$(dns_lookup "$auth" A "autodiscover.$MAIL_DOMAIN"); then
    points_here "$ip" "$MAIL_HOSTNAME" <<<"$vm" && mpts=1
    points_here "$ip" "$MAIL_HOSTNAME" <<<"$va" && points_here "$ip" "$MAIL_HOSTNAME" <<<"$vd" && apts=1
    idp=$(dns_lookup "$auth" TXT "_mta-sts.$MAIL_DOMAIN" | txt_of_family STSv1 | mta_sts_id) || idp=""
  else
    warn "MTA-STS : DNS de $MAIL_DOMAIN illisible"
  fi
  [[ ${MTA_STS:-off} != on ]] || ! mta_policy >/dev/null 2>&1 || pol=1
  services_report 443 "$mode" "${MTA_STS:-off}" "$mpts" "${AUTOCONFIG:-off}" "$apts" "$pol" "$ids" "$idp"
}

# ---------- Bannissements ----------
# Avant la 1.0.0, stalmail rechargeait la liste des bannissements toutes les 5 minutes (crontab) pour contourner un bug
# de Stalwart 0.16 (bannissement expiré gardé en mémoire), corrigé en Stalwart 1.0.1. cron_cleanup retire cette ligne
# et les fichiers d'état. Ne fait jamais échouer l'appelant.
cron_cleanup() {
  local cmd=${STALMAIL_CRONTAB:-crontab} cur l found=0
  rm -f "$STALMAIL_DIR/.bans-state" "$STALMAIL_DIR/.bans.lock"
  command -v "$cmd" >/dev/null 2>&1 || return 0
  # « crontab -l » échoue aussi quand l'utilisateur n'en a pas : rien à retirer. Tout autre échec : on n'y touche pas.
  if ! cur=$("$cmd" -l 2>"$WORKDIR/crontab.err"); then
    grep -qi "no crontab" "$WORKDIR/crontab.err" \
      || warn "crontab illisible ($(head -n 1 "$WORKDIR/crontab.err")) : l'ancienne ligne de rechargement des bannissements n'est pas retirée"
    return 0
  fi
  while IFS= read -r l; do [[ $l != *"# stalmail-bans $STALMAIL_DIR" ]] || found=1; done <<<"$cur"
  ((found)) || return 0
  { while IFS= read -r l; do [[ $l == *"# stalmail-bans $STALMAIL_DIR" ]] || printf '%s\n' "$l"; done <<<"$cur"; } | "$cmd" - \
    || { warn "crontab non modifiable : l'ancienne ligne de rechargement des bannissements n'est pas retirée"; return 0; }
}

# Adresses bannies au moins deux fois (stdin : liste x:BlockedIp), de la plus fréquente à la moins fréquente.
recidivists() { jq -r 'group_by(.address) | map(select(length > 1) | {a: .[0].address, n: length}) | sort_by(-.n) | .[] | "\(.a) (\(.n))"'; }

bans_status() {
  local resp now
  resp=$(jq -cn '[["x:BlockedIp/get", {ids: null}, "b"]]' | stalwart_api 2>/dev/null) || return 0
  now=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  info "Adresses bannies en ce moment : $(jq --arg n "$now" '[.methodResponses[0][1].list[] | select(.expiresAt == null or .expiresAt > $n)] | length' <<<"$resp")"
  jq -c '.methodResponses[0][1].list' <<<"$resp" | recidivists | head -n 5 | sed 's/^/  bannie plusieurs fois : /' || true
}

# ---------- Sauvegarde, restauration, mise à jour ----------

ALPINE=alpine:3.25@sha256:69447917796609cfd4bc55d0e4989e311549510ca3c5ee4eb768e25dce5f78bc

# Volumes de Stalwart $1 et $2 (par défaut ceux de la 1.0 ; la migration sauvegarde ceux de la 0.16).
do_backup() {
  local etc=${1:-stalwart-v1-etc} data=${2:-stalwart-v1-data} ts dir out ps running=1
  ts=$(date -u +%Y%m%dT%H%M%SZ) || die "date indisponible"
  mkdir -p backups || die "création de backups/ impossible"
  dir=$(mktemp -d -p "$WORKDIR") || die "répertoire temporaire impossible" # dans WORKDIR : supprimé par le trap EXIT (copie de .env = secrets)
  out=$(backup_path backups "$ts") || die "nom d'archive impossible"
  # Aucun conteneur Stalwart (docker compose down, restore après un échec) : pas de relance, compose start échouerait.
  # Conteneur présent dans tout autre état (restarting, paused, exited…) ou ps en échec : relancé comme avant.
  if ps=$(compose ps -aq stalwart 2>/dev/null) && [[ -z $ps ]]; then running=""; fi
  info "Sauvegarde : arrêt de Stalwart…" >&2
  # Armé avant l'arrêt (gracieux, plusieurs secondes) : compose start sur un conteneur actif ne fait rien.
  trap '[[ -z $running ]] || compose start stalwart >/dev/null 2>&1; exit 130' INT TERM HUP
  compose stop stalwart >/dev/null || { trap - INT TERM HUP; die "impossible d'arrêter Stalwart : sauvegarde annulée"; }
  if ! docker run --rm -v "${PROJECT}_$etc:/v/etc:ro" -v "${PROJECT}_$data:/v/data:ro" "$ALPINE" \
      tar czf - -C /v etc data >"$dir/volumes.tar.gz"; then
    [[ -z $running ]] || compose start stalwart >/dev/null
    trap - INT TERM HUP
    die "sauvegarde des volumes impossible"
  fi
  if [[ -n $running ]]; then
    compose start stalwart >/dev/null || { trap - INT TERM HUP; die "Stalwart ne redémarre pas après la sauvegarde"; }
  fi
  trap - INT TERM HUP
  [[ -z $running ]] || wait_http "$API_URL/.well-known/jmap" || warn "Stalwart tarde à redémarrer après la sauvegarde"
  if ! { cp "$ENV_FILE" "$dir/env" && (umask 077; tar czf "$out.part" -C "$dir" volumes.tar.gz env) && mv "$out.part" "$out"; }; then
    rm -f "$out.part"
    die "écriture de l'archive de sauvegarde impossible (espace disque ?)"
  fi
  chmod 600 "$out" || die "chmod de l'archive impossible"
  info "Sauvegarde : $out" >&2
  printf '%s\n' "$out"
}

# Archive $1 extraite dans $2 et vérifiée (volumes.tar.gz valide, env non vide).
backup_extract() {
  { tar xzf "$1" -C "$2" && gzip -t "$2/volumes.tar.gz" && tar tzf "$2/volumes.tar.gz" >/dev/null && [[ -s $2/env ]]; } 2>/dev/null
}

restore_backup() {
  local archive=$1 etc=${2:-stalwart-v1-etc} data=${3:-stalwart-v1-data} dir
  dir=$(mktemp -d -p "$WORKDIR") || return 1
  backup_extract "$archive" "$dir" || die "sauvegarde $archive illisible : volumes non modifiés"
  compose stop stalwart >/dev/null 2>&1 || { warn "impossible d'arrêter Stalwart : volumes non modifiés"; return 1; }
  docker run --rm -i -v "${PROJECT}_$etc:/v/etc" -v "${PROJECT}_$data:/v/data" "$ALPINE" \
    sh -c 'find /v/etc /v/data -mindepth 1 -delete && tar xzf - -C /v' <"$dir/volumes.tar.gz" \
    || { warn "restauration des volumes impossible"; return 1; }
  { cp "$dir/env" "$ENV_FILE" && chmod 600 "$ENV_FILE"; } || { warn "restauration de .env impossible"; return 1; }
}

# Le webmail atteint-il Stalwart à travers Caddy (listener PROXY) ? /.well-known/jmap y répond 307.
relay_ok() {
  local c
  c=$(curl -sk --max-time 10 -o /dev/null -w '%{http_code}' --resolve "$MAIL_HOSTNAME:$WEBMAIL_PORT:127.0.0.1" \
    "https://$MAIL_HOSTNAME:$WEBMAIL_PORT/.well-known/jmap")
  [[ $c == 307 ]] || { warn "santé : le webmail n'atteint pas Stalwart (HTTP $c)"; return 1; }
}

health_check() {
  load_env
  wait_http "$API_URL/.well-known/jmap" || { warn "santé : Stalwart ne répond pas"; return 1; }
  [[ $(auth_status "$STALWART_ADMIN") == 200 ]] || { warn "santé : administrateur refusé"; return 1; }
  oauth_login_ok || { warn "santé : connexion OAuth impossible"; return 1; }
  [[ $(curl -sk -o /dev/null -w '%{http_code}' --resolve "$MAIL_HOSTNAME:$WEBMAIL_PORT:127.0.0.1" \
    "https://$MAIL_HOSTNAME:$WEBMAIL_PORT/") == 200 ]] || { warn "santé : webmail injoignable"; return 1; }
}

cmd_backup() {
  load_env
  migration_interrupted_check
  do_backup >/dev/null
}

# Fin de mise à jour, exécutée par le install.sh de la version cible (sous-commande interne post-upgrade).
# Réglages avant le contrôle de santé : sa connexion OAuth demande les scopes de cette version (calendars depuis la 1.1.0).
cmd_post_upgrade() {
  load_env
  wait_http "$API_URL/.well-known/jmap" && API_AUTH=$STALWART_ADMIN stalwart_hardening && health_check && relay_ok || return 1
  cron_cleanup
}

# Variables de cmd_apply_upgrade (portée dynamique) : aussi appelée par son trap INT/TERM.
rollback_upgrade() {
  local manual="la restauration a échoué : intervention manuelle nécessaire (sauvegarde : $archive)"
  # Interruptible (pas SIG_IGN, hérité par les enfants) mais toujours avec la consigne de récupération.
  trap 'trap - INT TERM; die "$manual"' INT TERM
  warn "échec de la mise à jour : restauration de $archive"
  compose down >/dev/null 2>&1 || true
  git checkout -q "$prev_ref" || die "$manual"
  restore_backup "$archive" || die "$manual"
  # Variable des permissions jamais héritée : un Ctrl-C pendant le démarrage qui la pose ne doit pas la rejouer ici.
  STALMAIL_ROLE_PERMS='' STALMAIL_VERSION=$cur compose up -d --build --force-recreate --wait >/dev/null || die "$manual"
  # Santé jugée par le install.sh restauré : celui-ci peut exiger un scope que l'ancienne version n'a pas.
  health_check_on_disk || die "$manual"
  die "mise à jour annulée, version $cur restaurée"
}

# ---------- Migration vers Stalwart 1.0 (stalmail 1.0.0) ----------
# Outil officiel stalwart-migrate (service compose à profil migrate) : la 0.16 est lue dans stalwart-etc et stalwart-data,
# la 1.0 écrite dans stalwart-v1-etc et stalwart-v1-data, l'état de la migration gardé dans stalwart-migrate.

MIGRATE_STATE=/var/lib/stalwart-migrate
# Configuration cible au même chemin que la 0.16, réécrit par --target-path-map (variante validée par l'essai du 2026-11-01).
MIGRATE_OPTS=(--source /etc/stalwart/config.json --target /etc/stalwart-v1/config.json --state "$MIGRATE_STATE"
  --target-path-map /var/lib/stalwart=/var/lib/stalwart-v1)

# Une sous-commande de l'outil ; journaux en texte (une ligne JSON par message hors terminal, sinon).
mig() { local c=$1; shift; compose --profile migrate run --rm -T stalwart-migrate "$c" --log-format text "$@"; }

mib() { printf '%s Mo' $((($1 + 1023) / 1024)); }

# Vrai si « stalwart-migrate X.Y.Z » ($1) est la 1.0.6 ou plus : elle écrit pour Stalwart v1.0.3, première étape vers la 1.x.
migrate_tool_ok() { local v; v=$(awk '{ print $2 }' <<<"$1"); [[ -n $v ]] && ! version_lt 1.0.6 "$v"; }

# Prérequis de la migration vers la version $1 (référence git), avant la confirmation : outil ≥ 1.0.6, place pour une copie
# des données (DockerRootDir : autre partition, ou disque d'une VM sous Docker Desktop) et pour la sauvegarde (dossier de stalmail).
migration_prereqs() {
  local img v size root dot dock need
  # --wait-timeout (Compose ≥ 2.17) borne chaque démarrage de la migration et de son annulation : sans lui, l'ancienne
  # version, arrêtée pour la copie finale, ne pourrait pas non plus redémarrer.
  docker compose up --help 2>/dev/null | grep -- --wait-timeout >/dev/null \
    || die "Docker Compose 2.17 ou plus est requis pour la migration : mettez Docker à jour (https://docs.docker.com/engine/install/, Debian/Ubuntu : sudo apt install docker-compose-plugin), puis relancez la mise à jour"
  img=$(git show "$1:docker-compose.yml" | grep -oE 'stalwartlabs/stalwart-migrate:[^[:space:]"]+' | head -n 1) \
    || die "outil de migration introuvable dans la version $1"
  docker image inspect "$img" >/dev/null 2>&1 || docker pull -q "$img" >/dev/null \
    || die "téléchargement de l'outil de migration impossible ($img) : vérifiez l'accès à Internet et à Docker Hub, puis relancez la mise à jour"
  v=$(docker run --rm --network none "$img" --version 2>/dev/null) || v=
  migrate_tool_ok "$v" || die "outil de migration ${v:-illisible} : la version 1.0.6 ou plus est requise"
  # Volume absent : « docker run -v » le créerait (sans étiquette) ; absent = vide.
  if docker volume inspect "${PROJECT}_stalwart-data" >/dev/null 2>&1; then
    size=$(docker run --rm -v "${PROJECT}_stalwart-data:/v:ro" "$ALPINE" du -sk /v | awk '{ print $1 }') || size=
  else size=0; fi
  [[ $size =~ ^[0-9]+$ ]] || die "taille des données du serveur mail illisible : migration impossible"
  root=$(docker info -f '{{.DockerRootDir}}' 2>/dev/null) || root=
  # Copie 1.0 (2 × données + 1 Gio) côté Docker, archive de sauvegarde (≤ données) dans le dossier de stalmail ;
  # sur une même partition (cas d'un VPS : /var/lib/docker et /home sur /), les deux s'additionnent.
  dot=$(df -Pk . | awk 'NR == 2 { print $4, $6 }') || dot=
  [[ $dot =~ ^[0-9]+\ . ]] || die "espace disque libre non mesurable (df) : migration impossible"
  if ! dock=$(df -Pk "$root" 2>/dev/null | awk 'NR == 2 { print $4, $6 }') || [[ ! $dock =~ ^[0-9]+\ . ]]; then
    warn "espace libre de Docker (${root:-dossier inconnu}) non mesurable d'ici : mesuré sur le dossier de stalmail"
    dock=$dot
  fi
  need=$((2 * size + 1024 * 1024))
  if [[ ${dock#* } == "${dot#* }" ]]; then
    need=$((need + size))
    ((${dot%% *} >= need)) || die "espace disque insuffisant pour la migration : $(mib "$need") nécessaires (copie des données et sauvegarde), $(mib "${dot%% *}") libres"
    return 0
  fi
  ((${dock%% *} >= need)) || die "espace disque insuffisant pour la migration : $(mib "$need") nécessaires pour les données de Docker${root:+ ($root)}, $(mib "${dock%% *}") libres"
  ((${dot%% *} >= size)) || die "espace disque insuffisant pour la sauvegarde d'avant la migration : $(mib "$size") nécessaires dans $STALMAIL_DIR, $(mib "${dot%% *}") libres"
}

# Contrôle de santé du install.sh sur le disque : avant le git checkout de l'étape qui migre et après celui de son
# annulation, c'est celui de la version de départ, qui parle le langage de Stalwart 0.16.
health_check_on_disk() { STALMAIL_DIR=$STALMAIL_DIR bash ./install.sh health-check; }

# Conteneurs de l'outil : « compose rm » et « compose down » ignorent ceux de « compose run », et un « compose run » tué
# (Ctrl-C, coupure SSH) laisse le sien tourner ; il bloquerait la suppression des volumes à la tentative suivante.
migrate_tool_rm() {
  local ids
  ids=$(docker ps -aq --filter "label=com.docker.compose.project=$PROJECT" --filter label=com.docker.compose.service=stalwart-migrate) || return 1
  # shellcheck disable=SC2086 # un identifiant par mot
  [[ -z $ids ]] || docker rm -f $ids >/dev/null
}

# Volumes de la 0.16 qui existent (point de départ de la migration).
old_volumes() {
  local v
  for v in stalwart-etc stalwart-data; do
    if docker volume inspect "${PROJECT}_$v" >/dev/null 2>&1; then echo "${PROJECT}_$v"; fi
  done
}

# Taille lisible des anciennes données ; vide s'il n'y en a pas ou si elles sont vides (compose peut recréer des volumes vides).
old_volumes_size() {
  local v out
  local -a mounts=()
  for v in $(old_volumes); do mounts+=(-v "$v:/v/$v:ro"); done
  ((${#mounts[@]})) || return 0
  out=$(docker run --rm "${mounts[@]}" "$ALPINE" sh -c 'find /v -mindepth 2 | head -n 1 | grep -q . && du -shc /v/* | tail -n 1 | cut -f1') || return 0
  printf '%s' "$out"
}

# Supprime les anciennes données et l'outil de migration. « compose rm » ignore les conteneurs de « compose run » : migrate_tool_rm d'abord.
old_volumes_cleanup() {
  local v
  migrate_tool_rm || warn "conteneur de l'outil de migration non supprimé"
  compose --profile migrate rm -sf stalwart-migrate >/dev/null 2>&1 || true
  for v in $(old_volumes) "${PROJECT}_stalwart-migrate"; do
    if docker volume inspect "$v" >/dev/null 2>&1; then docker volume rm "$v" >/dev/null || warn "volume $v non supprimé"; fi
  done
  return 0
}

# Fichier posé dans stalwart-v1-etc juste avant la bascule : ces volumes ont reçu du courrier, ne jamais les effacer.
V1_SERVED=stalmail-en-service

# « oui » si les volumes de la 1.0 ont servi (bascule faite), « non » sinon ; code non nul si la lecture échoue
# (inconnu : ne rien effacer).
v1_served() {
  local err
  # Volume absent : « docker run -v » le créerait ; il n'a donc pas servi. Toute autre erreur de Docker : inconnu.
  if ! err=$(docker volume inspect "${PROJECT}_stalwart-v1-etc" 2>&1 >/dev/null); then
    [[ $err == *"no such volume"* || $err == *"No such volume"* ]] && { echo non; return 0; }
    warn "Docker ne dit pas si ${PROJECT}_stalwart-v1-etc existe : ${err:-erreur inconnue}"
    return 1
  fi
  docker run --rm -v "${PROJECT}_stalwart-v1-etc:/e:ro" "$ALPINE" sh -c "if [ -e /e/$V1_SERVED ]; then echo oui; else echo non; fi"
}

migrate_mark_served() {
  docker run --rm -v "${PROJECT}_stalwart-v1-etc:/e" "$ALPINE" \
    sh -c "touch /e/$V1_SERVED && chown 2000:2000 /e/$V1_SERVED && chmod 600 /e/$V1_SERVED"
}

# Point 1 : restes d'une tentative annulée (cible et état neufs à chaque tentative). Refus (code 2) si la 1.0 a servi :
# ses volumes sont alors la seule copie du courrier reçu depuis la bascule. Un volume monté ne se supprime pas.
migrate_reset() {
  local v served
  served=$(v1_served) || return 1
  [[ $served == non ]] || return 2
  migrate_tool_rm || return 1
  for v in stalwart-v1-etc stalwart-v1-data stalwart-migrate; do
    if docker volume inspect "${PROJECT}_$v" >/dev/null 2>&1; then docker volume rm "${PROJECT}_$v" >/dev/null || return 1; fi
  done
}

# Point 2 : configuration de la cible et réponses de l'outil (validées par stalwart-migrate 1.0.6), 0600 et 2000:2000.
# oauth_client_scopes = none : le client stalmail-web migré n'a aucun scope, oauth_scopes_ensure lui donne ensuite
# exactement mail et contacts (comme une installation neuve). encryption_at_rest : l'outil ne pose la question que si un
# compte est chiffré au repos ; sinon la réponse est acceptée et sans effet. noConfidentiality est sa valeur recommandée :
# en-têtes des nouveaux messages chiffrés protégés sans être masqués, comme les réglages par défaut de Stalwart 1.0.
migrate_files() {
  docker run --rm -i -v "${PROJECT}_stalwart-v1-etc:/e" -v "${PROJECT}_stalwart-v1-data:/d" -v "${PROJECT}_stalwart-migrate:/m" \
    "$ALPINE" sh -c 'chown 2000:2000 /e /d /m && printf "%s" "{\"@type\":\"RocksDb\",\"path\":\"/var/lib/stalwart/\"}" >/e/config.json &&
      cat >/m/answers.toml && chown 2000:2000 /e/config.json /m/answers.toml && chmod 600 /e/config.json /m/answers.toml' <<'TOML'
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
[global.oauth_client_scopes]
scopes = "none"
[global.encryption_at_rest]
header_protection = "noConfidentiality"
TOML
}

# Erreurs du rapport de l'outil (JSON), hors échantillons antispam admis par migrate_final.
migrate_errors() {
  mig report --state "$MIGRATE_STATE" --severity error --format json \
    | jq -c '[.[] | select(.object != "SpamTrainingSample" or .category != "failed")]'
}

# Consigne d'annulation qui reprend les erreurs de l'outil ($1, JSON) ; rien sans erreur.
migrate_problem() {
  jq -e 'length > 0' <<<"$1" >/dev/null 2>&1 || return 0
  printf "erreurs de l'outil de migration : %s ; signalez le problème avec ces lignes\n" "$(jq -r '.[:5][] | .message' <<<"$1" | paste -sd ';' -)"
}

# Point 6 : copie finale, file sortante et tâches comprises. Une finale en échec dont toutes les erreurs portent sur des
# échantillons d'apprentissage antispam au fichier disparu (comportement documenté de l'outil) est relancée une fois
# avec --allow-errors. Coût si ce tri se trompe : des échantillons antispam perdus, jamais un courrier.
migrate_final() {
  local errs
  mig run --final --yes --include queue,tasks "${MIGRATE_OPTS[@]}" && return 0
  errs=$(mig report --state "$MIGRATE_STATE" --severity error --category failed --format json) || return 1
  jq -e 'length > 0 and all(.[]; .object == "SpamTrainingSample")' <<<"$errs" >/dev/null 2>&1 || return 1
  warn "$(jq length <<<"$errs") échantillon(s) d'apprentissage antispam illisible(s) (fichier disparu) : copie finale relancée sans eux"
  mig run --final --yes --include queue,tasks --allow-errors "${MIGRATE_OPTS[@]}"
}

# Migration en cours entre l'arrêt de l'ancienne version (point 5) et la bascule ou l'annulation : survit à une coupure
# de courant ou à un SIGKILL, qu'aucun trap ne couvre. Contenu : commit et référence de départ, version de départ.
MIGRATION_MARK=backups/.migration-in-progress

# Refus, avec la consigne de retour, si une migration a été interrompue sans annulation. Revenu au commit de départ
# (git checkout fait) : marqueur périmé, retiré, la migration repart de zéro.
migration_interrupted_check() {
  local hash ref from served env_step=""
  [[ -f $MIGRATION_MARK ]] || return 0
  read -r hash ref from <"$MIGRATION_MARK" || true
  # Revenu au départ, ou bascule faite (la 1.0 a servi : jamais renvoyer vers l'ancienne version) : marqueur périmé.
  # État illisible : marqueur gardé, aucune consigne de retour (elle serait fausse si la 1.0 a servi).
  if ! [[ -n $hash && $(git rev-parse HEAD 2>/dev/null) == "$hash" ]]; then
    served=$(v1_served) || die "Docker ne répond pas : impossible de savoir où en est la migration vers Stalwart 1.0 ; relancez quand Docker fonctionne (systemctl status docker)"
    if [[ $served != oui ]]; then
      [[ $(env_get STALMAIL_VERSION) == "$from" ]] || env_step=", remettez STALMAIL_VERSION='$from' dans .env"
      die "une mise à jour vers Stalwart 1.0 a été interrompue (coupure ?) ; les données de l'ancienne version sont intactes. Revenez-y : git checkout $ref$env_step, puis docker compose up -d ; relancez ensuite ./install.sh upgrade latest"
    fi
  fi
  rm -f "$MIGRATION_MARK" || die "suppression de $MIGRATION_MARK impossible : supprimez ce fichier puis relancez"
}

# Après la bascule : Caddy et Stalwart viennent d'être recréés, le contrôle a droit à trois essais.
migrate_switch_health() {
  local i
  for i in 1 2 3; do
    health_check && return 0
    ((i == 3)) || sleep 10
  done
  return 1
}

# Échec après la bascule (Review Focus 6) : l'orchestrateur de la version de départ parle ensuite à la 1.0 avec son ancien
# contrôle de santé et conclut à tort « ne répond pas » ; ce message, imprimé avant, dit quoi faire.
migration_post_switch_msg() {
  warn "Stalwart 1.0 est en service et toutes vos données sont migrées (stalmail $1), mais le contrôle final a échoué.
  1. docker compose up -d, puis docker compose logs stalwart stalmail-web pour voir ce qui ne va pas ;
  2. relancez ./install.sh upgrade $1 (pas « latest ») pour terminer.
  Ne restaurez aucune sauvegarde : elles datent d'avant la migration, le courrier reçu depuis serait perdu.
  Ignorez les lignes qui suivent (« arrêtée en ${cur:-0.4.2} », « ne répond pas ») : elles viennent du script de l'ancienne version."
}

# Annulation avant la bascule (variables de cmd_apply_upgrade) : la version de départ repart sur les volumes de la 0.16,
# que la migration ne modifie pas. $1 = point atteint, $2 = consigne (défaut : relancer).
migration_abort() {
  local point=$1 advice=${2:-"relancez ./install.sh upgrade $target ; si l'échec se répète, signalez le problème"} manual down
  manual="annulation interrompue : la 0.16 et ses données sont intactes ; git checkout $prev_ref puis docker compose up -d"
  down="vos données sont intactes ; docker compose up -d, puis docker compose logs stalwart (sauvegarde d'avant la migration : $archive)"
  # Second Ctrl-C : consigne de reprise. Coupure SSH (SIGHUP, souvent reçu deux fois) : ignorée, y compris par les
  # commandes lancées ci-dessous, pour que l'annulation aille au bout.
  trap 'trap - INT TERM HUP; die "$manual"' INT TERM
  trap '' HUP
  warn "migration interrompue ($point) : retour à la version $cur"
  migrate_tool_rm || warn "conteneur de l'outil de migration non supprimé"
  git checkout -q "$prev_ref" || die "$manual"
  rm -f "$MIGRATION_MARK"
  env_set STALMAIL_VERSION "$cur" || warn "STALMAIL_VERSION à remettre à $cur dans .env"
  # Compose de départ revenu sur le disque : --force-recreate remplace les conteneurs de la 1.0 s'ils existent (pas de down).
  STALMAIL_VERSION=$cur compose up -d --no-build --force-recreate --wait --wait-timeout 300 >/dev/null \
    || die "migration annulée, mais l'ancienne version ne répond pas : $down"
  # post-upgrade de la version de départ (santé, réglages, crontab que le point 7 a pu retirer) ; sinon sa santé seule.
  if grep -q '^cmd_post_upgrade()' install.sh; then
    STALMAIL_DIR=$STALMAIL_DIR bash ./install.sh post-upgrade || die "migration annulée, mais l'ancienne version ne répond pas : $down"
  else
    health_check_on_disk || die "migration annulée, mais l'ancienne version ne répond pas : $down"
  fi
  die "migration annulée à l'étape $point : version $cur restaurée, rien n'est perdu ($advice)"
}

# Étape qui migre Stalwart 0.16.27 → 1.0 (variables de cmd_apply_upgrade ; lancée après git checkout, téléchargement des
# images, construction du webmail et sauvegarde des volumes 0.16). Tout échec avant la bascule → migration_abort.
# Pas de mode recovery : il n'ouvre que l'API, ni Caddy ni IMAP n'y seraient contrôlés. La 1.0 démarre plutôt avec tous ses
# ports liés à 127.0.0.1 : contrôle complet sans accepter de courrier. Coût : une annulation après ce démarrage peut faire
# repartir un message de la file sortante migrée (déjà envoyé par la 1.0) et rejouer des tâches : un doublon, jamais une perte.
migrate_stalwart() {
  local v rc errs
  trap 'migration_abort interruption' INT TERM
  # Terminal perdu : les messages iraient nulle part (et leur échec arrêterait l'annulation).
  trap 'exec >>"$STALMAIL_DIR/backups/migration.log" 2>&1 || exec >/dev/null 2>&1; migration_abort "connexion coupée"' HUP
  info "Migration des données du serveur mail (coupure de quelques minutes)…"
  # 1-2. Cible et état neufs ; volumes créés par compose run (pas create : il laisserait un conteneur).
  rc=0; migrate_reset || rc=$?
  ((rc != 2)) || migration_abort "nettoyage d'une tentative précédente" \
    "les données de Stalwart 1.0 de cette machine ont déjà servi et n'ont pas été effacées (volume ${PROJECT}_stalwart-v1-data) : ne relancez pas la migration, signalez le problème"
  ((rc == 0)) || migration_abort "nettoyage d'une tentative précédente"
  v=$(compose --profile migrate run --rm -T stalwart-migrate --version) || migration_abort "préparation de l'outil"
  migrate_tool_ok "$v" || migration_abort "préparation de l'outil" "outil de migration trop ancien (${v:-version illisible}) ; signalez le problème"
  migrate_files || migration_abort "préparation de l'outil"
  # 3-4. Questions toutes répondues, puis copie à chaud (la 0.16 sert encore).
  mig prepare --source /etc/stalwart/config.json --state "$MIGRATE_STATE" --non-interactive || migration_abort "préparation"
  mig run "${MIGRATE_OPTS[@]}" || migration_abort "copie à chaud"
  # 5-6. Coupure : plus rien n'écrit dans la 0.16 ; fin de la copie, vérification complète, rapport sans erreur.
  printf '%s %s %s\n' "$prev" "$prev_ref" "$cur" >"$MIGRATION_MARK" || migration_abort "arrêt du serveur mail"
  compose stop stalwart >/dev/null || migration_abort "arrêt du serveur mail"
  migrate_final || migration_abort "copie finale" "$(migrate_problem "$(migrate_errors 2>/dev/null)")"
  mig verify --full "${MIGRATE_OPTS[@]}" || migration_abort "vérification"
  errs=$(migrate_errors) || migration_abort "rapport de migration"
  jq -e 'length == 0' <<<"$errs" >/dev/null || migration_abort "rapport de migration" "$(migrate_problem "$errs")"
  # 7. La 1.0 sur 127.0.0.1 seulement : scopes du client OAuth migré, puis santé à travers Caddy, réglages, crontab.
  env_set STALMAIL_VERSION "$target" || migration_abort "démarrage de la nouvelle version"
  STALMAIL_BIND=127.0.0.1 STALMAIL_VERSION=$target compose up -d --no-build --force-recreate --wait --wait-timeout 300 >/dev/null \
    || migration_abort "démarrage de la nouvelle version"
  rc=0; API_AUTH=$STALWART_ADMIN oauth_scopes_ensure || rc=$?
  ((rc != 1)) || migration_abort "client OAuth du webmail"
  cmd_post_upgrade || migration_abort "contrôle de la nouvelle version"
  # 8. Bascule : ports publics, la 1.0 reçoit du courrier, plus d'annulation. Ctrl-C ne laisse que la consigne ; une
  # coupure SSH est ignorée (aussi par compose up, qui va au bout) et la consigne écrite aussi dans backups/migration.log.
  migrate_mark_served || migration_abort "bascule"
  trap 'trap - INT TERM; migration_post_switch_msg "$target" 2>>backups/migration.log || true; migration_post_switch_msg "$target"; exit 1' INT TERM
  trap '' HUP
  # Marqueur resté : sans gravité, migration_interrupted_check le sait périmé (volumes de la 1.0 marqués en service).
  rm -f "$MIGRATION_MARK" || warn "$MIGRATION_MARK non supprimé : supprimez-le (la nouvelle version est en service)" || true
  if STALMAIL_VERSION=$target compose up -d --no-build --force-recreate --wait --wait-timeout 300 >/dev/null && migrate_switch_health; then
    trap - INT TERM HUP
    docker image rm "stalmail-web:$cur" >/dev/null 2>&1 || true
    info "Mise à jour vers $target terminée (sauvegarde d'avant la migration : $archive)" || true
  else
    trap - INT TERM HUP
    migration_post_switch_msg "$target" 2>>backups/migration.log || true
    migration_post_switch_msg "$target" || true
    return 1
  fi
}

# Version de Stalwart épinglée par la référence git $1.
stalwart_of() { git show "$1:docker-compose.yml" | stalwart_version_in; }

# Garde-fou Stalwart de la version $1 vers la version $2 (références git).
stalwart_guard() {
  local from to
  from=$(stalwart_of "$1")
  to=$(stalwart_of "$2")
  stalwart_step_allowed "$from" "$to" || die "$(upgrade_refusal_msg "$from" "$to")"
}

# Étiquette $2 signée par une clé du release-signers de la version $1 : chaque version désigne les clés de la suivante.
# Le nom inscrit dans l'objet signé doit être $2 : une ancienne étiquette signée republiée sous un autre nom est refusée.
verify_release_tag() {
  local signers
  signature_tools_ok
  signers=$(mktemp)
  TMPFILES+=("$signers")
  git show "$1:release-signers" >"$signers" 2>/dev/null \
    || die "aucune clé de confiance (release-signers) dans la version installée ou précédente : impossible de vérifier la signature de $2"
  git -c gpg.format=ssh -c gpg.ssh.allowedSignersFile="$signers" verify-tag "$2" >/dev/null 2>&1 \
    && [[ $(git for-each-ref --format='%(tag)' "refs/tags/$2") == "$2" ]]
}

# Outils de vérification des signatures (ssh-keygen, git ≥ 2.34) : sans eux, une version signée passerait pour non signée.
signature_tools_ok() {
  command -v ssh-keygen >/dev/null || die "ssh-keygen introuvable : installez le paquet openssh-client (vérification de la signature des versions)"
  ! version_lt 2.34.0 "$(git version | awk '{print $3}')" || die "git $(git version | awk '{print $3}') trop ancien : la vérification de la signature des versions demande git 2.34 ou plus"
}

# Mise à jour vers $1 (X.Y.Z ou latest) en passant par les versions obligatoires (upgrade-stops de la cible).
# Chaque étape est contrôlée (check-upgrade) avant la confirmation, puis appliquée (apply-upgrade) par le install.sh de sa version.
cmd_upgrade() {
  local want=${1:-} target self cur start ref prev steps step copy rc i checked=1
  local -a copies=()
  [[ -n $want ]] || die "usage : $0 upgrade <version|latest>"
  [[ $want == latest || $want =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "version invalide : $want (attendu X.Y.Z ou latest)"
  # git checkout réécrit ce script : on s'exécute depuis une copie.
  if [[ -z ${STALMAIL_SELF_COPY:-} ]]; then
    self=$(mktemp)
    cp "$STALMAIL_DIR/install.sh" "$self"
    rm -rf "$WORKDIR" # exec ne déclenche pas le trap EXIT
    STALMAIL_SELF_COPY=$self STALMAIL_DIR=$STALMAIL_DIR exec bash "$self" upgrade "$want"
  fi
  TMPFILES+=("$STALMAIL_SELF_COPY")
  load_env
  migration_interrupted_check
  cur=$STALMAIL_VERSION start=$STALMAIL_VERSION
  git rev-parse --git-dir >/dev/null 2>&1 || die "la mise à jour nécessite une installation par « git clone »"
  if [[ $want == "$cur" ]]; then
    target=$cur ref=HEAD
  else
    git fetch --tags --quiet 2>/dev/null || warn "git fetch impossible : utilisation des versions locales"
    if [[ $want == latest ]]; then
      target=$(git tag -l | latest_version) || die "aucune version publiée trouvée : vérifiez l'accès au dépôt (git fetch --tags)"
      if ! version_lt "$target" "$cur"; then info "stalmail est déjà à jour ($cur)"; return 0; fi
    else
      target=$want
      git rev-parse -q --verify "refs/tags/v$target" >/dev/null || die "version inconnue : $target"
      if version_lt "$cur" "$target"; then warn "retour à une version antérieure ($cur → $target)"; fi
    fi
    ref="v$target"
  fi
  steps=$({ git show "$ref:upgrade-stops" 2>/dev/null || :; } | upgrade_path "$cur" "$target")
  # Avant la confirmation : chaque étape publiée, signée par une clé de la version qui la précède (au départ : celle
  # installée), et admise par son propre install.sh (garde-fou Stalwart, prérequis propres à sa version).
  prev=HEAD
  for step in $steps; do
    if [[ $step == "$cur" ]]; then
      ref=HEAD
    else
      ref="v$step"
      git rev-parse -q --verify "refs/tags/$ref" >/dev/null \
        || die "version obligatoire $step introuvable : vérifiez l'accès au dépôt (git fetch --tags)"
      verify_release_tag "$prev" "$ref" \
        || die "la version $step n'est pas signée par une clé de confiance (release-signers) : mise à jour refusée"
    fi
    copy=$(mktemp)
    TMPFILES+=("$copy")
    git show "$ref:install.sh" >"$copy" || die "extraction de install.sh de la version $step impossible"
    if grep -q '^cmd_check_upgrade()' "$copy"; then
      STALMAIL_DIR=$STALMAIL_DIR bash "$copy" check-upgrade "$prev" "$ref" || exit 1 # refus déjà affiché
    else
      stalwart_guard "$prev" "$ref"
    fi
    copies+=("$copy")
    prev=$ref
  done
  info "Notes de migration $cur → $target :"
  git show "$ref:CHANGELOG.md" 2>/dev/null | changelog_between /dev/stdin "$cur" "$target" || info "(pas de notes de migration)"
  if [[ $steps == *$'\n'* ]]; then info "Étapes : ${steps//$'\n'/ → }"; fi
  if ! health_check; then
    # Même version : la mise à jour est la voie de réparation (après une bascule vers Stalwart 1.0 inachevée, par exemple).
    [[ $want == "$cur" ]] || die "l'installation actuelle ne passe pas le contrôle de santé : corrigez-la avant de mettre à jour"
    warn "l'installation actuelle ne passe pas le contrôle de santé : réinstallation de la version $cur pour la réparer"
  fi
  confirm "Poursuivre la mise à jour ?"
  i=0
  for step in $steps; do
    copy=${copies[i]}
    i=$((i + 1))
    set +e # code de l'étape recueilli, pas d'arrêt avant le bilan ci-dessous
    # STALMAIL_HEALTH_CHECKED : contrôle de santé de départ déjà fait ci-dessus, la première étape ne le refait pas.
    if grep -q '^cmd_apply_upgrade()' "$copy"; then
      STALMAIL_HEALTH_CHECKED=$checked STALMAIL_SELF_COPY=$copy STALMAIL_DIR=$STALMAIL_DIR bash "$copy" apply-upgrade "$cur" "$step"
    else
      # Version antérieure à 0.4.2, sans apply-upgrade : ce script applique l'étape (sous-shell : son die ne nous arrête pas).
      (set -e; STALMAIL_HEALTH_CHECKED=$checked cmd_apply_upgrade "$cur" "$step")
    fi
    rc=$?
    set -e
    checked=
    if ((rc != 0)); then
      # Santé jugée par le install.sh de la version atteinte : la sienne peut différer (Stalwart 1.0…).
      # La version de départ est ce script ; une version atteinte depuis a été vérifiée avant la confirmation.
      if [[ $cur == "$start" ]]; then
        cmd_health_check
      else
        copy=$(mktemp) # le fils a supprimé la copie de l'étape : copie neuve pour le bilan
        TMPFILES+=("$copy")
        git show "v$cur:install.sh" >"$copy" 2>/dev/null || : >"$copy"
        if grep -q '^cmd_health_check()' "$copy"; then
          STALMAIL_DIR=$STALMAIL_DIR bash "$copy" health-check
        else
          cmd_health_check
        fi
      fi && die "mise à jour arrêtée en $cur (installation saine) : corrigez le problème affiché ci-dessus puis relancez ./install.sh upgrade $want"
      die "mise à jour arrêtée en $cur : l'installation ne répond pas, voir le message ci-dessus (sauvegardes dans backups/)"
    fi
    cur=$step
  done
  if [[ $steps == *$'\n'* ]]; then info "Mise à jour vers $target terminée"; fi
}

# Ligne horodatée dans backups/restore.log (sans effet si l'écriture échoue).
restore_log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" 2>/dev/null >>backups/restore.log || true; }
restore_log_die() { restore_log "$*"; die "$*"; }

# Restauration de la sauvegarde $1, sur la version de stalmail qui l'a écrite (git checkout si elle diffère de VERSION).
# Tous les contrôles avant toute modification ; l'état actuel est sauvegardé avant d'être écrasé.
cmd_restore() {
  local archive=${1:-} self dir ver cur when prev_ref="" before manual undo
  [[ -n $archive ]] || die "usage : $0 restore <archive>"
  # git checkout peut réécrire ce script : on s'exécute depuis une copie.
  if [[ -z ${STALMAIL_SELF_COPY:-} ]]; then
    self=$(mktemp)
    cp "$STALMAIL_DIR/install.sh" "$self"
    rm -rf "$WORKDIR" # exec ne déclenche pas le trap EXIT
    STALMAIL_SELF_COPY=$self STALMAIL_DIR=$STALMAIL_DIR exec bash "$self" restore "$archive"
  fi
  TMPFILES+=("$STALMAIL_SELF_COPY")
  [[ -f $archive ]] || die "sauvegarde introuvable : $archive"
  dir=$(mktemp -d -p "$WORKDIR") || die "répertoire temporaire impossible" # copie de .env (secrets) : supprimée par le trap EXIT
  backup_extract "$archive" "$dir" || die "sauvegarde $archive illisible : rien n'a été modifié"
  ver=$(env_get STALMAIL_VERSION "$dir/env")
  rm -rf "$dir" # restore_backup extrait l'archive à nouveau : pas de double occupation, copie des secrets effacée tôt
  [[ $ver =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "sauvegarde $archive sans STALMAIL_VERSION valide : rien n'a été modifié"
  ! version_lt 1.0.0 "$ver" \
    || die "sauvegarde de stalmail $ver, d'avant la 1.0.0 : elle ne se restaure pas avec cette commande, voir « Sauvegarde d'avant la 1.0.0 » dans le README"
  [[ -f $ENV_FILE ]] || die "aucune installation de stalmail ici : installez d'abord : ./install.sh, puis relancez ./install.sh restore $archive"
  load_env
  migration_interrupted_check
  ! setup_alive || die "l'assistant web (./install.sh setup-web) est en cours : attendez qu'il se termine, puis relancez"
  cur=$(<VERSION)
  if [[ $ver != "$cur" ]]; then
    git rev-parse -q --verify "refs/tags/v$ver" >/dev/null \
      || die "version $ver (celle de la sauvegarde) introuvable dans le dépôt : récupérez les versions (git fetch --tags), puis relancez"
    # Version déjà passée par cette installation, donc de confiance (pas de vérification de signature).
    git merge-base --is-ancestor "v$ver^{commit}" HEAD \
      || die "la version $ver (celle de la sauvegarde) n'est pas une version antérieure de cette installation : restauration refusée"
    prev_ref=$(git symbolic-ref -q --short HEAD || git rev-parse HEAD)
  fi
  if [[ ${archive##*/} =~ ^([0-9]{4})([0-9]{2})([0-9]{2})T([0-9]{2})([0-9]{2}) ]]; then
    when="du ${BASH_REMATCH[3]}/${BASH_REMATCH[2]}/${BASH_REMATCH[1]} à ${BASH_REMATCH[4]}:${BASH_REMATCH[5]} UTC"
  else
    when="$archive"
  fi
  confirm "Restaurer la sauvegarde $when (stalmail $ver) ? Les données actuelles, dont le courrier reçu depuis, seront remplacées (elles sont d'abord sauvegardées)."
  before=$(do_backup) || die "sauvegarde de l'état actuel impossible : restauration annulée, données non modifiées ; vérifiez que Stalwart tourne (docker compose ps)"
  manual="restauration de $archive inachevée ; l'état d'avant est sauvegardé dans $before. Pour réessayer : ${prev_ref:+git checkout $prev_ref, puis }./install.sh restore $archive ; pour revenir à l'état d'avant : ${prev_ref:+git checkout $prev_ref, puis }./install.sh restore $before"
  # Coupure SSH ignorée (aussi par docker, compose et health-check) : la restauration va au bout ; messages aussi
  # écrits dans backups/restore.log, puisque le terminal peut être mort. PIPE : coupure d'une session sans terminal.
  trap 'trap - INT TERM; restore_log_die "$manual"' INT TERM
  trap '' HUP PIPE
  compose down >/dev/null || restore_log_die "$manual"
  if [[ -n $prev_ref ]] && ! git checkout -q "v$ver"; then
    compose up -d --wait >/dev/null 2>&1 || true
    restore_log_die "impossible de passer à la version $ver (modifications locales du dépôt ? git status) : rien n'a été restauré, services relancés sur la version $cur (docker compose ps pour vérifier)"
  fi
  # Sous-shell : un die de restore_backup doit aussi afficher la consigne de reprise.
  (restore_backup "$archive") || restore_log_die "$manual"
  # Image du webmail de la version restaurée reconstruite si elle a été supprimée (STALMAIL_VERSION du .env restauré).
  compose up -d --build --force-recreate --wait >/dev/null || restore_log_die "$manual"
  # Santé jugée par le install.sh de la version restaurée.
  health_check_on_disk || restore_log_die "$manual"
  trap - INT TERM HUP PIPE
  undo="${prev_ref:+ ; pour annuler ou restaurer une autre sauvegarde : git checkout $prev_ref, puis ./install.sh restore <archive>}"
  restore_log "restauration de $archive terminée (stalmail $ver) ; état d'avant : $before$undo"
  info "Sauvegarde $archive restaurée (stalmail $ver) ; l'état d'avant est sauvegardé dans $before"
  [[ -z $prev_ref ]] || info "Pour annuler ou restaurer une autre sauvegarde : git checkout $prev_ref, puis ./install.sh restore $before (ou une autre archive) ; pour revenir à la dernière version : ./install.sh upgrade latest"
}

# Contrôle de santé seul (sous-commande interne health-check : bilan d'échec de cmd_upgrade d'une autre version).
cmd_health_check() {
  load_env
  health_check
}

# Contrôle d'une étape de la version $1 vers la version $2 (références git), avant confirmation (sous-commande check-upgrade).
cmd_check_upgrade() {
  stalwart_guard "$1" "$2"
  if stalwart_migrates "$(stalwart_of "$1")" "$(stalwart_of "$2")"; then migration_prereqs "$2"; fi
}

# Retour au commit de départ avant toute modification (variables de cmd_apply_upgrade), marqueur de migration retiré.
back_to_start() {
  git checkout -q "$prev_ref" || die "retour au commit $prev impossible : intervention manuelle nécessaire"
  rm -f "$MIGRATION_MARK"
}

# Une étape de mise à jour de $1 vers $2 (sans confirmation : l'orchestrateur cmd_upgrade l'a demandée).
# Contrat inter-versions (ne jamais renommer) : cmd_upgrade d'une autre version appelle ces sous-commandes.
#  - post-upgrade : appelée par la 0.4.1 si « ^cmd_post_upgrade() » existe ;
#  - apply-upgrade CUR STEP : détectée par « ^cmd_apply_upgrade() », lancée depuis une copie temporaire avec
#    STALMAIL_SELF_COPY et STALMAIL_DIR exportés ; code 0 = étape appliquée et saine, sinon message déjà affiché
#    et état non présumé ;
#  - health-check : détectée par « ^cmd_health_check() » sur le install.sh de la version atteinte après l'échec
#    d'une étape, lancée depuis une copie temporaire avec STALMAIL_DIR exporté ; code 0 = installation saine,
#    sinon installation qui ne répond pas. Absente (version < 0.4.2) : l'orchestrateur fait son propre contrôle ;
#  - check-upgrade FROM_REF TO_REF : détectée par « ^cmd_check_upgrade() », lancée avant la confirmation depuis
#    une copie temporaire avec STALMAIL_DIR exporté ; code 0 = étape admise, sinon refus déjà affiché.
#    Absente : l'orchestrateur applique son propre garde-fou Stalwart ;
#  - STALMAIL_HEALTH_CHECKED=1 (environnement de apply-upgrade) : contrôle de santé de départ déjà fait ; sinon
#    apply-upgrade et rollback_upgrade lancent le health-check du install.sh sur le disque (toute version atteignable,
#    ≥ 0.4.2, l'a).
# L'étape qui migre vers Stalwart 1.0 juge la santé de départ et celle de son annulation avec le health-check de la version
# de départ (install.sh sur le disque avant et après git checkout). Après la bascule, le bilan d'échec de l'orchestrateur
# 0.4.2 parle à la 1.0 avec l'ancien contrat OAuth et conclut à tort « ne répond pas » : migration_post_switch_msg, imprimé
# avant, le dit. rollback_upgrade n'y est jamais armé : il écrirait une archive de la 0.16 dans les volumes de la 1.0.
# Une étiquette n'est exécutée que signée par une clé du fichier release-signers de la version qui la précède.
cmd_apply_upgrade() {
  local cur=$1 target=$2 ref prev prev_ref archive perms="" migrating=0
  local -a pull=(pull -q stalwart) vols=()
  load_env
  migration_interrupted_check
  prev=$(git rev-parse HEAD)
  prev_ref=$(git symbolic-ref -q --short HEAD || printf '%s' "$prev")
  if [[ $target == "$cur" ]]; then ref=HEAD; else ref="v$target"; fi
  stalwart_guard HEAD "$ref"
  # Nouvelles permissions des rôles par défaut de Stalwart : pour un seul démarrage, quand sa version change (jamais en réparation).
  [[ $(stalwart_of HEAD) == "$(stalwart_of "$ref")" ]] || perms=true
  if stalwart_migrates "$(stalwart_of HEAD)" "$(stalwart_of "$ref")"; then
    migrating=1 pull=(--profile migrate pull -q stalwart stalwart-migrate) vols=(stalwart-etc stalwart-data)
  fi
  # Santé de départ jugée par le install.sh sur le disque, celui de la version en service : le contrôle de cette version-ci
  # peut exiger plus (scope calendars de la 1.1.0 sur une 1.0.0, deuxième étape d'un chemin 0.4.x → latest).
  if [[ ${STALMAIL_HEALTH_CHECKED:-} != 1 ]]; then
    health_check_on_disk \
      || die "l'installation actuelle ne passe pas le contrôle de santé : corrigez-la avant de mettre à jour"
  fi
  # Mise à jour ordinaire d'une installation en 1.0 en bonne santé : les données de la 0.16 ne servent plus (jamais lors d'une réparation).
  # Preuve positive que la 1.0 a servi (drapeau posé à la bascule) avant d'effacer la 0.16.
  if ! ((migrating)) && [[ $target != "$cur" && $(v1_served) == oui ]]; then old_volumes_cleanup; fi
  # Images préparées avant la sauvegarde : un rollback ne perd que le courrier reçu pendant le redémarrage.
  # Étape qui migre : marqueur posé avant le git checkout (coupure de courant d'ici à la bascule → consigne de retour).
  if ((migrating)); then
    { mkdir -p backups && printf '%s %s %s\n' "$prev" "$prev_ref" "$cur" >"$MIGRATION_MARK"; } \
      || die "écriture de $MIGRATION_MARK impossible : mise à jour annulée, rien n'a été modifié"
  fi
  [[ $ref == HEAD ]] || git checkout -q "$ref" 2>/dev/null \
    || { rm -f "$MIGRATION_MARK"; die "impossible de passer à la version $target : le dépôt contient des modifications locales (git status)"; }
  # Ctrl-C ou coupure SSH : bash quitte après une substitution de commande interrompue sans exécuter son « || » ; seul un trap ramène au commit précédent.
  trap 'trap - INT TERM HUP; back_to_start; die "mise à jour interrompue : rien n'"'"'a été modifié"' INT TERM HUP
  # Image du webmail étiquetée avec la version cible (l'environnement prime sur .env) : celle de $cur reste intacte.
  if ! { compose "${pull[@]}" && STALMAIL_VERSION=$target compose build -q; }; then
    trap - INT TERM HUP
    back_to_start
    die "téléchargement ou construction des images impossible : mise à jour annulée, rien n'a été modifié"
  fi
  # .env et volumes encore d'avant la mise à jour : la sauvegarde les capture tels quels.
  archive=$(do_backup "${vols[@]}") || {
    trap - INT TERM HUP
    back_to_start
    die "sauvegarde impossible : mise à jour annulée"
  }
  if ((migrating)); then
    migrate_stalwart
    return
  fi
  trap - HUP
  trap rollback_upgrade INT TERM
  env_set STALMAIL_VERSION "$target"
  # Après coup : listener PROXY et bans (une installation qui n'en a pas les reçoit), puis relais vérifié.
  # Ce script est celui de la version cible (apply-upgrade) : il connaît les réglages qu'elle introduit.
  # Avec les permissions des rôles : une recréation de plus, sans la variable, pour qu'elle ne reste pas posée.
  if STALMAIL_ROLE_PERMS=$perms STALMAIL_VERSION=$target compose up -d --no-build --force-recreate --wait >/dev/null \
    && { [[ -z $perms ]] || STALMAIL_VERSION=$target compose up -d --no-build --force-recreate --wait stalwart >/dev/null; } \
    && cmd_post_upgrade; then
    trap - INT TERM
    [[ -z $perms ]] || API_AUTH=$STALWART_ADMIN upgrade_refresh
    [[ $target == "$cur" ]] || docker image rm "stalmail-web:$cur" >/dev/null 2>&1 || true
    info "Mise à jour vers $target terminée (sauvegarde : $archive)"
  else
    rollback_upgrade
  fi
}

cmd_install() {
  check_deps
  migration_interrupted_check
  configure_env
  load_env
  check_ports_disk
  info "Construction et démarrage des conteneurs…"
  compose up -d --build --wait >/dev/null
  # Juste après le démarrage (lecture DNS seulement) : seule recréation possible de stalmail-web pendant l'installation.
  services_sync
  # Assistant web : stalmail-web ne sera plus recréé, la page peut basculer sur le nom (setup/server.py, ready.svg).
  [[ ${STALMAIL_WIZARD:-0} != 1 ]] || echo "::stalmail-web-stable"
  wait_http "$API_URL/.well-known/jmap" || die "Stalwart ne répond pas sur $API_URL"
  bootstrap_stalwart
  load_env
  provision
  cron_cleanup
  print_dns
  if [[ $MAIL_HOSTNAME != localhost ]]; then deliverability; fi
  print_summary
}

# ---------- Sous-commandes internes de l'assistant web ----------

local_ipv4() { ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -n 1; }

# IP à publier : l'adresse locale si publique, sinon celle vue de l'extérieur (NAT, CGNAT).
pick_public_ip() {
  local l=$1
  if [[ ! $l =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ || $l =~ ^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2[0-9]|3[01])\.|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.) ]]; then
    printf '%s\n' "$2"
  else
    printf '%s\n' "$l"
  fi
}

# Premier défaut trouvé : message sur stdout et code 1. Ne meurt jamais (la sortie doit rester du JSON).
wizard_validate_field() {
  local f=$1 mine
  case $f in
    domain) mine=$MAIL_DOMAIN ;; hostname) mine=$MAIL_HOSTNAME ;; email) mine=$ADMIN_EMAIL ;; name) mine=$ADMIN_NAME ;;
    relay) mine=$RELAY_HOST$RELAY_PORT$RELAY_USER$RELAY_PASS ;; password) mine=$ADMIN_EMAIL_PASSWORD ;;
  esac
  [[ $mine != *[[:cntrl:]]* ]] || { echo "caractère de contrôle interdit"; return 1; }
  case $f in
    domain) validate_hostname "$MAIL_DOMAIN" ;;
    hostname) validate_hostname "$MAIL_HOSTNAME" ;;
    email)
      # Messages pour l'assistant, sans nom de variable. Partie locale restreinte : env_set et le shell
      # n'aiment ni apostrophe, ni $, ni guillemets.
      local lp=${ADMIN_EMAIL%@*} dom=${ADMIN_EMAIL#*@}
      [[ ${dom,,} == "${MAIL_DOMAIN,,}" ]] || { echo "l'adresse doit se terminer par @$MAIL_DOMAIN"; return 1; }
      [[ $lp =~ ^[A-Za-z0-9._%+-]+$ && $lp != .* && $lp != *. ]] || {
        echo "avant le @, seuls les lettres sans accent, les chiffres et . _ % + - sont permis (pas de point au début ni à la fin)"
        return 1
      }
      [[ ${lp,,} != admin ]] || { echo "« admin » est réservé : choisissez un autre début d'adresse"; return 1; }
      validate_admin_email "$ADMIN_EMAIL" "$MAIL_DOMAIN" >/dev/null || { echo "adresse invalide : $ADMIN_EMAIL"; return 1; } ;;
    name) ((${#ADMIN_NAME} <= 100)) || { echo "nom affiché trop long (100 caractères au plus)"; return 1; } ;;
    relay) wizard_validate_relay ;;
    password)
      # Assistant : mot de passe toujours choisi par la personne (la ligne de commande, elle, en génère un).
      [[ -n $ADMIN_EMAIL_PASSWORD ]] || { echo "choisissez un mot de passe (12 caractères au moins)"; return 1; }
      [[ $ADMIN_EMAIL_PASSWORD != *"'"* ]] || { echo "l'apostrophe n'est pas autorisée"; return 1; }
      ((${#ADMIN_EMAIL_PASSWORD} >= 12 && ${#ADMIN_EMAIL_PASSWORD} <= 128)) || { echo "le mot de passe doit faire de 12 à 128 caractères"; return 1; } ;;
  esac
}

wizard_validate_relay() {
  local v
  [[ -n $RELAY_HOST ]] || return 0
  for v in "$RELAY_HOST" "$RELAY_PORT" "$RELAY_USER" "$RELAY_PASS"; do
    ((${#v} <= 255)) || { echo "valeur du relais trop longue (255 caractères au plus)"; return 1; }
  done
  validate_hostname "$RELAY_HOST" || return 1
  [[ -z $RELAY_PORT ]] || { [[ $RELAY_PORT =~ ^[0-9]{1,5}$ ]] && ((10#$RELAY_PORT >= 1 && 10#$RELAY_PORT <= 65535)); } \
    || { echo "port du relais invalide : « $RELAY_PORT » (nombre de 1 à 65535 attendu)"; return 1; }
  [[ $RELAY_USER$RELAY_PASS != *"'"* ]] || { echo "l'apostrophe n'est pas autorisée dans l'identifiant ni le mot de passe du relais"; return 1; }
}

wizard_validate() {
  local MAIL_DOMAIN=${MAIL_DOMAIN:-} MAIL_HOSTNAME=${MAIL_HOSTNAME:-} ADMIN_EMAIL=${ADMIN_EMAIL:-} ADMIN_NAME=${ADMIN_NAME:-}
  local RELAY_HOST=${RELAY_HOST:-} RELAY_PORT=${RELAY_PORT:-} RELAY_USER=${RELAY_USER:-} RELAY_PASS=${RELAY_PASS:-}
  local ADMIN_EMAIL_PASSWORD=${ADMIN_EMAIL_PASSWORD:-} f err
  for f in domain hostname email name relay password; do
    if ! err=$(wizard_validate_field "$f"); then
      jq -nc --arg f "$f" --arg e "$err" '{ok: false, field: $f, error: $e}'
      return 0
    fi
  done
  echo '{"ok":true}'
}

wizard_check() {
  local host=${MAIL_HOSTNAME:?MAIL_HOSTNAME requis} ip local_ip
  if [[ -n ${PUBLIC_IP:-} ]]; then
    ip=$PUBLIC_IP
  else
    local_ip=$(local_ipv4)
    if [[ -n $local_ip ]] && [[ $(pick_public_ip "$local_ip" x) == "$local_ip" ]]; then ip=$local_ip; else ip=$(public_ip); fi
  fi
  jq -nc --arg ip "$ip" --arg a "$(resolve_a "$host")" --arg ptr "$(resolve_ptr "${ip:-0.0.0.0}")" \
    --arg p25 "$(probe_port25)" --argjson d "$(df --output=avail . | tail -n 1 | tr -d ' ')" \
    '{ip: $ip, a: $a, ptr: $ptr, port25: $p25, disk_free_kb: $d}'
}

# dns_record_ok TYPE ATTENDU : valeurs DNS lues sur stdin (une par ligne) ; 0 si l'enregistrement attendu y figure.
dns_record_ok() {
  local type=$1 exp=$2 v
  local -a vals
  mapfile -t vals
  case $type in
    TXT) for v in "${vals[@]}"; do [[ ${v//\" \"/} == "$exp" ]] && return 0; done ;;
    MX) exp=${exp##* } exp=${exp%.}
      for v in "${vals[@]}"; do v=${v##* } v=${v%.}; [[ ${v,,} == "${exp,,}" ]] && return 0; done ;;
    CNAME) exp=${exp%.}
      points_here "${PUBLIC_IP:-}" "${MAIL_HOSTNAME:-}" <<<"$(printf '%s\n' "${vals[@]}")" && return 0
      for v in "${vals[@]}"; do v=${v%.}; [[ ${v,,} == "${exp,,}" ]] && return 0; done ;;
    A) for v in "${vals[@]}"; do [[ $v == "$exp" ]] && return 0; done ;;
  esac
  return 1
}

# Zone attendue + ligne A du nom d'hôte, comparées au DNS qui fait autorité : un JSON {records, readable}.
wizard_dns() {
  local zone ip auth line name type val readable=1 vals ok recs='[]'
  zone=$(dns_zone_lines) || die "zone DNS illisible"
  ip=${PUBLIC_IP:-$(public_ip)}
  zone+=$'\n'$(printf '%s. A %s' "$MAIL_HOSTNAME" "$ip")
  alpine_ready && auth=$(dns_authority) || readable=0
  while IFS= read -r line; do
    [[ -n $line ]] || continue
    read -r name type val <<<"$line"
    [[ $type != TXT ]] || val=${val#\"} val=${val%\"}
    ok=false
    if ((readable)); then
      if vals=$(dns_lookup "$auth" "$type" "${name%.}"); then
        [[ $type == CNAME ]] && vals+=$'\n'$(dns_lookup "$auth" A "${name%.}" || true)
        if dns_record_ok "$type" "$val" <<<"$vals"; then ok=true; fi
      else
        readable=0
      fi
    fi
    recs=$(jq -c --arg n "${name%.}" --arg t "$type" --arg v "$val" --argjson o "$ok" '. + [{name: $n, type: $t, value: $v, ok: $o}]' <<<"$recs")
  done <<<"$zone"
  # Lecture impossible en cours de route : aucun « ok » ne doit survivre.
  jq -c --argjson r "$readable" '{records: (if $r == 1 then . else map(.ok = false) end), readable: ($r == 1)}' <<<"$recs"
}

# Construction de l'image du webmail avec les réponses de l'assistant (environnement, comme « install »).
wizard_build() {
  configure_env
  load_env
  compose build stalmail-web
}

# Arrêt de l'assistant en phase « nom » : retire la surcharge (plus de /setup/). Le certificat de l'IP est l'affaire
# de setup/server.py (gardé pour une relance, retiré à la fin).
wizard_detach() {
  rm -f "$STALMAIL_DIR/.setup/active"
  compose up -d --no-deps --wait stalmail-web
}

cmd_wizard() {
  case ${1:-} in
    validate) wizard_validate ;;
    check) wizard_check ;;
    dns) load_env; API_AUTH=${STALWART_ADMIN:-} wizard_dns ;; # zone lue par l'API de Stalwart
    build) wizard_build ;;
    services) load_env; services_sync ;;
    detach) load_env; wizard_detach ;;
    *) die "usage : $0 wizard <validate|check|dns|build|services|detach>" ;;
  esac
}

# ---------- Assistant web : lancement (./install.sh setup-web) ----------

# Mêmes noms que setup/server.py, qui les retire à la bascule et à l'arrêt.
SETUP_CADDY=stalmail-setup-caddy
SETUP_VOLUME=stalmail-setup-caddy-data
SETUP_FALLBACK='curl -fsSL https://raw.githubusercontent.com/kkzakaria/stalmail/main/setup.sh | sudo bash -s -- --hostname mail.votre-domaine.fr'

# IP de l'assistant : PUBLIC_IP, sinon l'adresse locale si publique, sinon celle vue d'Internet. Message sur stdout et
# code 1 si elle est introuvable, ou si l'adresse locale est publique mais pas celle vue d'Internet (on ne devine pas).
setup_public_ip() {
  local ip l ext
  if [[ -n ${PUBLIC_IP:-} ]]; then
    ip=$PUBLIC_IP
  else
    l=$(local_ipv4) ext=$(public_ip)
    if [[ -n $l && -n $ext && $ext != "$l" && $(pick_public_ip "$l" x) == "$l" ]]; then
      echo "l'adresse de ce serveur ($l) n'est pas celle vue d'Internet ($ext) : relancez avec PUBLIC_IP=<adresse publique> ./install.sh setup-web"
      return 1
    fi
    ip=$(pick_public_ip "$l" "$ext")
  fi
  # Substituée dans le Caddyfile ({$SETUP_SITE}) et dans l'adresse affichée : une IPv4, rien d'autre.
  [[ $ip =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || { echo "IP publique introuvable ou invalide (« $ip ») : relancez avec PUBLIC_IP=<adresse publique> ./install.sh setup-web"; return 1; }
  printf '%s\n' "$ip"
}

# Arrête l'assistant de server.pid, seulement si c'est bien lui (un pid recyclé peut désigner n'importe quel processus).
setup_stop_server() {
  local i
  setup_alive || return 0
  kill "$(cat "$STALMAIL_DIR/.setup/server.pid")" 2>/dev/null || true
  # Jusqu'à 2 min : en phase « nom », son arrêt rend stalmail-web sans l'assistant (wizard detach).
  for ((i = 0; i < 600; i++)); do setup_alive || return 0; sleep 0.2; done
  die "l'assistant précédent (pid $(cat "$STALMAIL_DIR/.setup/server.pid")) ne s'arrête pas : arrêtez-le, puis relancez"
}

# Lance setup/server.py hors de la session (setsid : il survit à la fermeture du terminal SSH). Le code d'accès est
# rangé dans la variable « code » de l'appelant et ne passe au serveur que par son environnement : jamais en argument
# (visible de tous dans /proc), jamais dans un fichier.
setup_server_start() {
  local ip=$1 site=$2 i run=$STALMAIL_DIR/.setup/run log=$STALMAIL_DIR/.setup/server.log
  code=$(python3 -c 'import sys; sys.path.insert(0, sys.argv[1]); from wizard import new_code; print(new_code())' "$STALMAIL_DIR/setup") || code=
  [[ -n $code ]] || die "impossible de générer le code d'accès"
  setup_stop_server
  mkdir -m 700 "$run" 2>/dev/null || chmod 700 "$run"
  rm -f "$run/setup.sock" # socket périmé d'un arrêt brutal : sinon on le prendrait pour celui du nouveau serveur
  rm -f "$run/ready.svg"  # signal de bascule d'une session précédente : la page partirait trop tôt
  : >>"$log"
  chmod 600 "$log"
  STALMAIL_SETUP_CODE=$code setsid python3 "$STALMAIL_DIR/setup/server.py" --dir "$STALMAIL_DIR" --socket "$run/setup.sock" \
    --public-ip "$ip" --site "$site" </dev/null >>"$log" 2>&1 9>&- &
  for ((i = 0; i < 50; i++)); do [[ -S $run/setup.sock ]] && return 0; sleep 0.2; done
  setup_stop_server
  die "l'assistant n'a pas démarré en 10 s : voir $log"
}

# Plus rien de l'assistant ne tourne : Caddy temporaire, serveur. Le certificat de l'IP (volume) reste pour la
# relance : Let's Encrypt n'en délivre que quelques-uns par semaine pour une même IP.
setup_teardown() {
  docker rm -f "$SETUP_CADDY" >/dev/null 2>&1 || true
  setup_stop_server
}

# Attend que le Caddy temporaire serve /setup/ avec un certificat valide (CA du système), 90 s au plus.
setup_cert_wait() {
  local url=$2 i end=$((SECONDS + 90))
  local -a k=()
  [[ $1 != internal ]] || k=(-k) # tests seulement : certificat de la CA interne de Caddy
  for ((i = 0; i < 30 && SECONDS < end; i++)); do
    curl -fsS --max-time 5 -o /dev/null "${k[@]}" "$url" 2>/dev/null && return 0
    sleep 3
  done
  return 1
}

# Échec du certificat : journal ACME (lu avant de supprimer le conteneur ; Caddy n'y écrit aucun secret), tout arrêté.
setup_cert_fail() {
  local logs
  logs=$(docker logs "$SETUP_CADDY" 2>&1 | grep -iE 'acme|challenge|error' | tail -n 8 | cut -c 1-400) || true
  setup_teardown
  docker volume rm -f "$SETUP_VOLUME" >/dev/null 2>&1 || true # rien d'utile dedans ; la relance part de zéro
  warn "pas de certificat HTTPS pour $1 après 90 s (ports 80 et 443 fermés par un pare-feu ? Let's Encrypt injoignable ?)"
  [[ -z $logs ]] || printf 'Dernières erreurs de Caddy :\n%s\n' "$logs" >&2
  printf "Solution de secours : créez l'enregistrement A d'un nom vers %s, puis lancez :\n  %s\n" "$2" "$SETUP_FALLBACK" >&2
  exit 1
}

# Phase « ip » : Caddy temporaire, image construite depuis l'arbre vérifié (jamais tirée de ghcr par étiquette),
# certificat pour l'IP (ou le nom de secours). Range l'adresse dans « url » de l'appelant.
setup_web_ip() {
  local ip=$1 site=$1 tls=${SETUP_TLS:-ip} image=${STALMAIL_SETUP_IMAGE:-} err
  if [[ -n ${STALMAIL_SETUP_HOSTNAME:-} ]]; then
    site=${STALMAIL_SETUP_HOSTNAME,,} tls=${SETUP_TLS:-name}
    err=$(validate_hostname "$site") || die "$err"
    [[ $(resolve_a "$site") == "$ip" ]] \
      || die "$site ne désigne pas ce serveur : créez chez votre fournisseur DNS l'enregistrement « $site. A $ip », attendez qu'il soit visible, puis relancez"
  fi
  case $tls in ip | name | internal) ;; *) die "SETUP_TLS invalide : « $tls » (ip, name ou internal)" ;; esac
  info "IP publique retenue : $ip"
  if [[ -z $image ]]; then
    image=stalmail-web:$(cat "$STALMAIL_DIR/VERSION")
    info "Construction de l'image depuis cette version vérifiée (quelques minutes ; elle resservira à l'installation)…"
    docker build -t "$image" "$STALMAIL_DIR" || die "construction de l'image impossible"
  fi
  # Avant le serveur : si celui-ci ne démarre pas, aucun Caddy d'une session précédente ne reste sur 80/443.
  docker rm -f "$SETUP_CADDY" >/dev/null 2>&1 || true
  # Ctrl-C ou session SSH coupée avant l'affichage du code : rien ne doit rester ouvert avec un code que personne n'a vu.
  trap 'setup_teardown; exit 130' INT TERM HUP
  setup_server_start "$ip" "$site"
  # Ports publiés plutôt que --network host, en IPv4 seulement (comme docker-compose.yml : en IPv6, docker-proxy
  # présenterait tous les clients sous l'adresse de la passerelle, et le verrou par client les mêlerait). Seul le
  # dossier du socket est monté, en lecture seule.
  if ! SETUP_SITE=$site SETUP_TLS=$tls docker run -d --name "$SETUP_CADDY" -p 0.0.0.0:80:80 -p 0.0.0.0:443:443 --restart no \
    -v "$STALMAIL_DIR/.setup/run:/run/stalmail-setup:ro" -v "$STALMAIL_DIR/setup/Caddyfile:/etc/caddy/Caddyfile:ro" \
    -v "$SETUP_VOLUME:/data" -e SETUP_SITE -e SETUP_TLS "$image" >/dev/null; then
    setup_teardown
    die "le Caddy temporaire ne démarre pas (ports 80 et 443 déjà utilisés ?)"
  fi
  info "Obtention du certificat HTTPS pour $site (jusqu'à 90 s)…"
  url=https://$site/setup/
  setup_cert_wait "$tls" "$url" || setup_cert_fail "$site" "$ip"
}

# Abandon de la phase « nom » : stalmail-web a pu être recréé avec la surcharge (/setup/ relayé vers un socket mort) ;
# il repart sans elle. .setup/active d'abord : l'assistant arrêté ne lance alors pas lui-même wizard detach.
setup_name_abort() {
  rm -f "$STALMAIL_DIR/.setup/active"
  setup_stop_server
  compose up -d --no-deps stalmail-web >/dev/null 2>&1 || warn "stalmail-web ne redémarre pas : ./install.sh status"
}

# Phase « name » (reprise après la bascule, stalmail en service) : /setup/ ouvert dans stalmail-web par la surcharge.
setup_web_name() {
  local port
  trap 'setup_name_abort; exit 130' INT TERM HUP
  setup_server_start "$1" "$1"
  touch "$STALMAIL_DIR/.setup/active"
  if ! compose up -d --no-deps --wait stalmail-web; then
    setup_name_abort
    die "stalmail-web ne redémarre pas avec l'assistant : voir docker compose logs stalmail-web"
  fi
  port=$(env_get WEBMAIL_PORT)
  url=$(webmail_origin "$(env_get MAIL_HOSTNAME)" "${port:-443}")/setup/
  # Certificat du nom absent (limite de Let's Encrypt, CAA, DNS) : la page ne s'ouvrirait pas, dire pourquoi.
  MAIL_HOSTNAME=$(env_get MAIL_HOSTNAME) WEBMAIL_PORT=${port:-443} TLS_MODE=$(env_get TLS_MODE) web_cert_check || true
}

cmd_setup_web() {
  local s=$STALMAIL_DIR/.setup ip code url port c
  if [[ -e $s/done || (-e $ENV_FILE && ! -e $s/state.json) ]]; then
    port=$(env_get WEBMAIL_PORT)
    info "stalmail est déjà installé sur ce serveur : $(webmail_origin "$(env_get MAIL_HOSTNAME)" "${port:-443}")/"
    # Assistant terminé sans nettoyage complet (tué, durée de vie dépassée) : le certificat de l'IP ne servira plus.
    docker inspect "$SETUP_CADDY" >/dev/null 2>&1 || docker volume rm -f "$SETUP_VOLUME" >/dev/null 2>&1 || true
    return 0
  fi
  check_deps
  for c in python3 setsid flock; do command -v "$c" >/dev/null || die "commande manquante : $c"; done
  mkdir -m 700 "$s" 2>/dev/null || chmod 700 "$s"
  # Un seul lancement à la fois (fd 9 fermé pour le serveur, qui sinon garderait le verrou).
  exec 9>"$s/launch.lock"
  flock -n 9 || die "un autre ./install.sh setup-web est en cours sur ce serveur : attendez qu'il se termine"
  # Relancer arrêterait l'assistant, et avec lui install.sh en plein travail. Le code n'est conservé nulle part.
  if setup_alive && jq -e '.running or .switching' "$s/state.json" >/dev/null 2>&1; then
    die "une installation est en cours : attendez la fin avant de relancer. Le code d'accès n'est conservé nulle part et ne peut pas être réaffiché : s'il est perdu, attendez la fin (ou l'échec) de l'installation, puis relancez ./install.sh setup-web pour en obtenir un nouveau."
  fi
  ip=$(setup_public_ip) || die "$ip"
  # Arrêté avant le choix de la phase : en phase « nom », son arrêt relance stalmail-web (wizard detach), qui
  # occuperait alors 80/443 face au Caddy temporaire d'une phase « ip » choisie trop tôt.
  setup_stop_server
  if [[ -e $s/state.json && -n $(compose ps -q stalmail-web 2>/dev/null) ]]; then
    setup_web_name "$ip"
  else
    setup_web_ip "$ip"
  fi
  trap - INT TERM HUP
  info ""
  info "════════════════════════════════════════════════════════════"
  info "  Assistant d'installation : $url"
  info "  Code d'accès             : $code"
  info "════════════════════════════════════════════════════════════"
  info "Ouvrez cette adresse dans votre navigateur et saisissez le code : gardez ce code pour vous."
}

# ---------- Point d'entrée ----------

main() {
  STALMAIL_DIR=${STALMAIL_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}
  cd "$STALMAIL_DIR"
  case ${1:-install} in
    install) cmd_install ;;
    status) cmd_status ;;
    dns) cmd_dns ;;
    mta-sts) shift; cmd_mta_sts "$@" ;;
    backup) cmd_backup ;;
    upgrade) shift; cmd_upgrade "$@" ;;
    restore) shift; cmd_restore "$@" ;;
    post-upgrade) cmd_post_upgrade ;;
    wizard) shift; cmd_wizard "$@" ;; # interne
    health-check) cmd_health_check ;; # interne
    check-upgrade) shift; cmd_check_upgrade "$@" ;; # interne
    apply-upgrade) # interne : étape appliquée depuis une copie extraite par cmd_upgrade (son git checkout réécrirait ce script)
      shift
      [[ -n ${STALMAIL_SELF_COPY:-} ]] || die "apply-upgrade : usage interne de ./install.sh upgrade"
      TMPFILES+=("$STALMAIL_SELF_COPY")
      cmd_apply_upgrade "$@" ;;
    setup-web) cmd_setup_web ;;
    *) die "usage : $0 [install|setup-web|status|dns|mta-sts <enforce|testing>|backup|restore <archive>|upgrade <version|latest>]" ;;
  esac
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then main "$@"; fi
