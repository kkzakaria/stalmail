#!/usr/bin/env bash
# shellcheck disable=SC2016  # les $1/$c des bash -c sont volontairement évalués par le sous-shell
# Test de la pile compose sans install.sh : routage Caddy, en-têtes, redirections, port non standard.
# Détruit le projet compose « stalmail-stack ».
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
P=stalmail-stack
ENVF=$(mktemp)
cat >"$ENVF" <<'ENV'
STALMAIL_VERSION='0.0.0-stack'
MAIL_HOSTNAME='localhost'
WEBMAIL_PORT='8444'
ADMIN_PORT='8445'
STALWART_API_PORT='18081'
TLS_MODE='internal'
ADMIN_EMAIL='alice@example.test'
ACME_DIRECTORY='https://acme-staging-v02.api.letsencrypt.org/directory'
STALWART_RECOVERY_ADMIN='admin:stack-test'
ENV
dc() { docker compose -p "$P" --env-file "$ENVF" "$@"; }
cleanup() { dc down -v --remove-orphans >/dev/null 2>&1 || true; rm -f "$ENVF"; }
trap cleanup EXIT

PASS=0 FAIL=0
t() { local name=$1; shift; if "$@"; then echo "ok - $name"; PASS=$((PASS + 1)); else echo "not ok - $name"; FAIL=$((FAIL + 1)); fi; }
hdr() { curl -sk -D - -o /dev/null "$1" | tr -d '\r'; }

dc config --quiet
dc up -d --build --wait >/dev/null

t "SPA : / en 200" test "$(curl -sk -o /dev/null -w '%{http_code}' https://localhost:8444/)" = 200
t "SPA : route profonde servie par index.html" \
  bash -c 'curl -sk https://localhost:8444/mail/inbox | grep -q "stalmail"'
t "CSP stricte" bash -c 'grep -qi "^content-security-policy: default-src .self.; script-src .self.;" <<<"$1"' _ "$(hdr https://localhost:8444/)"
t "Referrer-Policy no-referrer" bash -c 'grep -qi "^referrer-policy: no-referrer" <<<"$1"' _ "$(hdr https://localhost:8444/)"
t "index.html en no-cache (route profonde)" bash -c 'grep -qi "^cache-control: no-cache" <<<"$1"' _ "$(hdr https://localhost:8444/mail/inbox)"
asset=$(curl -sk https://localhost:8444/ | grep -oE '/assets/[^"]+\.js' | head -n 1)
t "assets Vite en immutable" bash -c 'grep -qi "^cache-control: public, max-age=31536000, immutable" <<<"$1"' _ "$(hdr "https://localhost:8444$asset")"
t "SPA : bundle JavaScript référencé" test -n "$asset"
t "/.well-known/jmap relayé à Stalwart (307 vers /jmap/session)" \
  bash -c 'grep -qi "^location: /jmap/session" <<<"$1"' _ "$(hdr https://localhost:8444/.well-known/jmap)"
t "/api/auth relayé à Stalwart (pas le fallback SPA)" \
  bash -c 'c=$(curl -sk -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" -d "{}" https://localhost:8444/api/auth); [[ $c != 200 ]]'
t "/config.json : adresse de l'espace compte (port d'administration)" \
  test "$(curl -sk https://localhost:8444/config.json | jq -r .accountUrl)" = "https://localhost:8445/account/"
t "PWA : manifeste servi en JSON de manifeste, sans cache" \
  bash -c 'grep -qi "^content-type: application/manifest+json" <<<"$1" && grep -qi "^cache-control: no-cache" <<<"$1"' _ "$(hdr https://localhost:8444/manifest.webmanifest)"
t "PWA : icônes du manifeste servies" \
  bash -c 'icons=$(curl -sk https://localhost:8444/manifest.webmanifest | jq -r ".icons[].src"); [[ -n $icons ]] || exit 1; for i in $icons; do [[ $(curl -sk -o /dev/null -w "%{http_code}" "https://localhost:8444$i") == 200 ]] || exit 1; done'
t "HTTP → HTTPS avec le port 8444" \
  test "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' http://localhost/boite?x=1)" = "308 https://localhost:8444/boite?x=1"
t "challenge ACME relayé à Stalwart (pas de redirection)" \
  bash -c 'c=$(curl -s -o /dev/null -w "%{http_code}" http://localhost/.well-known/acme-challenge/test); [[ $c != 308 ]]'
t "API Stalwart sur 127.0.0.1:18081 seulement" \
  bash -c 'docker port '"$P"'-stalwart-1 8080/tcp | grep -qx "127.0.0.1:18081"'
t "port 8080 de Stalwart non publié publiquement" \
  bash -c '! docker port '"$P"'-stalwart-1 8080/tcp | grep -q "0.0.0.0"'
t "oauth-* relayé à Stalwart (métadonnées JSON)" \
  bash -c 'curl -sk https://localhost:8444/.well-known/oauth-authorization-server | jq -e ".token_endpoint" >/dev/null'
t "pas de CSP sur une réponse relayée" \
  bash -c 'grep -q "^HTTP/" <<<"$1" && ! grep -qi "^content-security-policy:" <<<"$1"' _ "$(hdr https://localhost:8444/.well-known/oauth-authorization-server)"
t "pas d'en-tête Server sur une réponse relayée" \
  bash -c 'grep -q "^HTTP/" <<<"$1" && ! grep -qi "^server:" <<<"$1"' _ "$(hdr https://localhost:8444/.well-known/oauth-authorization-server)"
t "pas d'en-tête Server sur la SPA" \
  bash -c 'grep -q "^HTTP/" <<<"$1" && ! grep -qi "^server:" <<<"$1"' _ "$(hdr https://localhost:8444/)"
t "HTTP→HTTPS : status et pas d'en-tête Server" \
  bash -c 'grep -q "^HTTP/" <<<"$1" && ! grep -qi "^server:" <<<"$1"' _ "$(hdr http://localhost/boite)"

# Audit F2 : HSTS sur l'origine du webmail (page, relais Stalwart, DAV), sinon la redirection HTTP→HTTPS peut être supprimée
for u in / /.well-known/jmap /dav/cal/; do
  t "HSTS sur $u" bash -c 'grep -qi "^strict-transport-security: max-age=31536000" <<<"$1"' _ "$(hdr "https://localhost:8444$u")"
done

# 0.3 : snippets MTA-STS et autoconfiguration valides dans toutes les combinaisons (Review Focus 5 : clés absentes → off)
for m in on off; do for a in on off; do
  t "Caddyfile valide (MTA_STS=$m, AUTOCONFIG=$a)" \
    dc run --rm --no-deps -e MAIL_DOMAIN=example.test -e "MTA_STS=$m" -e "AUTOCONFIG=$a" --entrypoint caddy stalmail-web validate --config /etc/caddy/Caddyfile
done; done
t "compose : MTA_STS et AUTOCONFIG à off sans clé dans .env" \
  bash -c 'docker compose -p '"$P"' --env-file "$1" config | grep -qE "MTA_STS: .?off" && docker compose -p '"$P"' --env-file "$1" config | grep -qE "AUTOCONFIG: .?off"' _ "$ENVF"
echo "# $PASS ok, $FAIL échec(s)"
((FAIL == 0))
