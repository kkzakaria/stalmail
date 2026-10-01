#!/usr/bin/env bash
# stalmail — installe et exploite un serveur mail Stalwart + le webmail stalmail-web.
# Usage : ./install.sh [install|status|backup|upgrade <version>]
# shellcheck disable=SC2154,SC2034  # variables de .env chargées dynamiquement par load_env; PROJECT utilisé par les tâches suivantes
set -euo pipefail
umask 077

PROJECT=${COMPOSE_PROJECT_NAME:-stalmail}
ENV_FILE=${ENV_FILE:-.env}
TMPFILES=()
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
env_set() {
  local key=$1 val=$2 file=${3:-$ENV_FILE} tmp
  [[ $val != *"'"* ]] || die "valeur de $key invalide : l'apostrophe n'est pas autorisée"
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

# Zone BIND (dnsZoneFile de Stalwart) → MX, SPF, DKIM, DMARC ; recolle les TXT multi-lignes.
filter_dns_zone() {
  awk '
    function emit(r,   name, type, v) {
      gsub(/[()]/, " ", r); gsub(/[ \t]+/, " ", r); sub(/^ /, "", r)
      split(r, f, " "); name = f[1]; type = f[3]
      sub(/^[^ ]+ IN [^ ]+ /, "", r)
      if (type == "TXT") {
        v = ""
        while (match(r, /"[^"]*"/)) { v = v substr(r, RSTART + 1, RLENGTH - 2); r = substr(r, RSTART + RLENGTH) }
        if (v ~ /^v=(spf1|DKIM1|DMARC1)/) printf "%-42s TXT  \"%s\"\n", name, v
      } else if (type == "MX") {
        sub(/ +$/, "", r); printf "%-42s MX   %s\n", name, r
      }
    }
    inparen { buf = buf " " $0; if ($0 ~ /\)/) { inparen = 0; emit(buf) }; next }
    /\(/ && !/\)/ { inparen = 1; buf = $0; next }
    NF { emit($0) }'
}

stalwart_version_in() { grep -oE 'stalwartlabs/stalwart:v[0-9]+\.[0-9]+\.[0-9]+' | head -n 1 | cut -d: -f2; }

minor_of() { local v=${1#v}; printf '%s\n' "${v%.*}"; }

stalwart_upgrade_allowed() {
  local cur tgt
  cur=$(minor_of "$1"); tgt=$(minor_of "$2")
  [[ ${cur%.*} == "${tgt%.*}" ]] && ((${tgt#*.} >= ${cur#*.} && ${tgt#*.} - ${cur#*.} <= 1))
}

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

# ---------- Point d'entrée ----------

main() {
  STALMAIL_DIR=${STALMAIL_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}
  cd "$STALMAIL_DIR"
  case ${1:-install} in
    *) die "usage : $0 [install|status|backup|upgrade <version>]" ;;
  esac
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then main "$@"; fi
