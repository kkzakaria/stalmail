#!/usr/bin/env bash
# shellcheck disable=SC2016  # les $1/$c des bash -c sont volontairement évalués par le sous-shell
# Test de la pile compose sans install.sh : routage Caddy, en-têtes, redirections, port non standard.
# Les relais vers Stalwart passent par son listener PROXY, créé par install.sh : ils sont testés dans e2e-install.sh.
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
SETUPD=$(mktemp -d)
cleanup() { dc down -v --remove-orphans >/dev/null 2>&1 || true; kill "${SRV:-}" 2>/dev/null || true; rm -rf "$ENVF" "$SETUPD"; }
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
t "/config.json : adresse de l'espace compte (port d'administration)" \
  test "$(curl -sk https://localhost:8444/config.json | jq -r .accountUrl)" = "https://localhost:8445/account/"
t "PWA : manifeste servi en JSON de manifeste, sans cache" \
  bash -c 'grep -qi "^content-type: application/manifest+json" <<<"$1" && grep -qi "^cache-control: no-cache" <<<"$1"' _ "$(hdr https://localhost:8444/manifest.webmanifest)"
t "PWA : icônes du manifeste servies" \
  bash -c 'icons=$(curl -sk https://localhost:8444/manifest.webmanifest | jq -r ".icons[].src"); [[ -n $icons ]] || exit 1; for i in $icons; do [[ $(curl -sk -o /dev/null -w "%{http_code}" "https://localhost:8444$i") == 200 ]] || exit 1; done'
t "HTTP → HTTPS avec le port 8444" \
  test "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' http://localhost/boite?x=1)" = "308 https://localhost:8444/boite?x=1"
t "API Stalwart sur 127.0.0.1:18081 seulement" \
  bash -c 'docker port '"$P"'-stalwart-1 8080/tcp | grep -qx "127.0.0.1:18081"'
t "IPv4 seulement : aucun port publié sur [::] (sinon Stalwart verrait la passerelle Docker pour tout client IPv6)" \
  bash -c '! docker port '"$P"'-stalwart-1 | grep -q "\[::\]" && ! docker port '"$P"'-stalmail-web-1 | grep -q "\[::\]"'
t "port 8080 de Stalwart non publié publiquement" \
  bash -c '! docker port '"$P"'-stalwart-1 8080/tcp | grep -q "0.0.0.0"'
t "pas d'en-tête Server sur la SPA" \
  bash -c 'grep -q "^HTTP/" <<<"$1" && ! grep -qi "^server:" <<<"$1"' _ "$(hdr https://localhost:8444/)"
t "HTTP→HTTPS : status et pas d'en-tête Server" \
  bash -c 'grep -q "^HTTP/" <<<"$1" && ! grep -qi "^server:" <<<"$1"' _ "$(hdr http://localhost/boite)"

# Audit F2 : HSTS sur l'origine du webmail (page, relais Stalwart, DAV), sinon la redirection HTTP→HTTPS peut être supprimée
# (relais Stalwart : e2e-install.sh, le listener PROXY étant créé par install.sh)
# HSTS seulement avec un certificat public : en TLS interne (localhost), il épinglerait localhost un an dans le navigateur.
t "pas de HSTS en TLS interne" bash -c 'grep -q "^HTTP/" <<<"$1" && ! grep -qi "^strict-transport-security:" <<<"$1"' _ "$(hdr https://localhost:8444/)"
t "HSTS en mode certificat public" bash -c 'dc() { docker compose -p "$1" --env-file "$2" "${@:3}"; }; dc "$1" "$2" run --rm --no-deps -e TLS_MODE=auto -e MAIL_DOMAIN=example.test --entrypoint caddy stalmail-web adapt --config /etc/caddy/Caddyfile 2>/dev/null | grep -q "max-age=31536000"' _ "$P" "$ENVF"
t "HSTS réservé au port 443 (sinon le navigateur viserait :443 au lieu du port du webmail)" bash -c 'dc() { docker compose -p "$1" --env-file "$2" "${@:3}"; }; dc "$1" "$2" run --rm --no-deps -e TLS_MODE=auto -e MAIL_DOMAIN=example.test --entrypoint caddy stalmail-web adapt --config /etc/caddy/Caddyfile 2>/dev/null | jq -e "[.. | objects | select(.handler? == \"headers\" and (.response.set[\"Strict-Transport-Security\"]? != null))] | length > 0" >/dev/null && dc "$1" "$2" run --rm --no-deps -e TLS_MODE=auto -e MAIL_DOMAIN=example.test --entrypoint caddy stalmail-web adapt --config /etc/caddy/Caddyfile 2>/dev/null | grep -q "http.request.local.port"' _ "$P" "$ENVF"

# 0.3 : snippets MTA-STS et autoconfiguration valides dans toutes les combinaisons (Review Focus 5 : clés absentes → off)
for m in on off; do for a in on off; do
  t "Caddyfile valide (MTA_STS=$m, AUTOCONFIG=$a)" \
    dc run --rm --no-deps -e MAIL_DOMAIN=example.test -e "MTA_STS=$m" -e "AUTOCONFIG=$a" --entrypoint caddy stalmail-web validate --config /etc/caddy/Caddyfile
done; done
t "compose : MTA_STS et AUTOCONFIG à off sans clé dans .env" \
  bash -c 'docker compose -p '"$P"' --env-file "$1" config | grep -qE "MTA_STS: .?off" && docker compose -p '"$P"' --env-file "$1" config | grep -qE "AUTOCONFIG: .?off"' _ "$ENVF"
# 1.0.0 : la migration démarre d'abord la 1.0 sans aucun port public (STALMAIL_BIND), et l'outil n'existe que sous son profil
t "STALMAIL_BIND=127.0.0.1 → aucun port sur 0.0.0.0" \
  bash -c 'STALMAIL_BIND=127.0.0.1 docker compose -p '"$P"' --env-file "$1" config --format json | jq -e "[.services[].ports[]?.host_ip] | length > 0 and all(. == \"127.0.0.1\")" >/dev/null' _ "$ENVF"
t "sans STALMAIL_BIND : ports publics sur 0.0.0.0" \
  bash -c 'docker compose -p '"$P"' --env-file "$1" config --format json | jq -e "[.services.stalwart.ports[].host_ip] | index(\"0.0.0.0\")" >/dev/null' _ "$ENVF"
t "service stalwart-migrate absent sans profil" \
  bash -c '! docker compose -p '"$P"' --env-file "$1" config --services | grep -qx stalwart-migrate && docker compose -p '"$P"' --env-file "$1" --profile migrate config --services | grep -qx stalwart-migrate' _ "$ENVF"
t "stalwart-migrate : aucun conteneur après compose up" bash -c '[[ -z $(docker ps -aq --filter label=com.docker.compose.project='"$P"' --filter label=com.docker.compose.service=stalwart-migrate) ]]'

# Assistant web : /setup/ absent hors assistant ; avec compose.setup.yml, page et API relayées vers le socket.
t "/setup/ en 404 sans l'assistant" test "$(curl -sk -o /dev/null -w '%{http_code}' https://localhost:8444/setup/)" = 404
t "/setup/api/ en 404 sans l'assistant" test "$(curl -sk -o /dev/null -w '%{http_code}' https://localhost:8444/setup/api/state)" = 404
mkdir -p "$SETUPD/run" "$SETUPD/srv"
echo '<!doctype html><title>assistant factice</title>' >"$SETUPD/srv/index.html"
cat >"$SETUPD/override.yml" <<YML
services:
  stalmail-web:
    volumes:
      - $SETUPD/srv:/srv-setup:ro
YML
python3 -c '
import http.server, os, socketserver, sys
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        b = b"{\"ping\":1}"
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def address_string(self): return "unix"
    def log_message(self, *a): pass
class S(socketserver.ThreadingMixIn, socketserver.UnixStreamServer): pass
S(sys.argv[1], H).serve_forever()' "$SETUPD/run/setup.sock" &
SRV=$!
for _ in 1 2 3 4 5 6 7 8 9 10; do [[ -S $SETUPD/run/setup.sock ]] && break; sleep 0.3; done
chmod 777 "$SETUPD/run/setup.sock"
SETUP_RUN_DIR=$SETUPD/run dc -f docker-compose.yml -f compose.setup.yml -f "$SETUPD/override.yml" up -d --no-deps --wait stalmail-web >/dev/null
t "assistant : /setup/api/state relayé vers le socket (montage :ro)" \
  test "$(curl -sk https://localhost:8444/setup/api/state)" = '{"ping":1}'
t "assistant : API en nosniff" bash -c 'grep -qi "^x-content-type-options: nosniff" <<<"$1"' _ "$(hdr https://localhost:8444/setup/api/state)"
t "assistant : /setup/ sert la page" bash -c 'curl -sk https://localhost:8444/setup/ | grep -q "assistant factice"'
t "assistant : /setup/ avec la CSP du webmail, no-store et COOP" \
  bash -c 'grep -qi "^content-security-policy: default-src .self.; script-src .self.;" <<<"$1" && grep -qi "^cache-control: no-store" <<<"$1" && grep -qi "^cross-origin-opener-policy: same-origin" <<<"$1"' _ "$(hdr https://localhost:8444/setup/)"
t "assistant : le webmail reste servi" test "$(curl -sk -o /dev/null -w '%{http_code}' https://localhost:8444/)" = 200
echo "# $PASS ok, $FAIL échec(s)"
((FAIL == 0))
