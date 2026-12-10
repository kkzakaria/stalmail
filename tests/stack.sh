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
cleanup() { dc down -v --remove-orphans >/dev/null 2>&1 || true; docker rm -f stalmail-stack-setup-caddy >/dev/null 2>&1 || true; kill "${SRV:-}" 2>/dev/null || true; rm -rf "$ENVF" "$SETUPD"; }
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
mkdir -p "$SETUPD/run" "$SETUPD/srv"; : >"$SETUPD/conns"
echo '<!doctype html><title>assistant factice</title>' >"$SETUPD/srv/index.html"
cat >"$SETUPD/override.yml" <<YML
services:
  stalmail-web:
    volumes:
      - $SETUPD/srv:/srv-setup:ro
YML
# Serveur factice : GET → {"ping":1} (…/xff : l'en-tête X-Forwarded-For reçu) ; POST → longueur du corps et délai entre l'ouverture de la connexion par Caddy
# et la fin de la lecture du corps (HTTP/1.0 : une connexion par requête, comme setup/server.py).
python3 -c '
import http.server, json, os, socketserver, sys, time
class H(http.server.BaseHTTPRequestHandler):
    def setup(self):
        self.t0 = time.monotonic(); super().setup()
        with open(sys.argv[2], "a") as f: f.write("c\n")
    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        b = json.dumps({"len": len(body), "ms": int((time.monotonic() - self.t0) * 1000)}).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        b = json.dumps({"xff": self.headers.get("X-Forwarded-For")}).encode() if self.path.endswith("/xff") else b"{\"ping\":1}"
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def address_string(self): return "unix"
    def log_message(self, *a): pass
class S(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    def handle_error(self, *a): pass  # 413 : Caddy coupe la connexion, réponse du serveur factice sans destinataire
S(sys.argv[1], H).serve_forever()' "$SETUPD/run/setup.sock" "$SETUPD/conns" &
SRV=$!
for _ in 1 2 3 4 5 6 7 8 9 10; do [[ -S $SETUPD/run/setup.sock ]] && break; sleep 0.3; done
chmod 777 "$SETUPD/run/setup.sock"
SETUP_RUN_DIR=$SETUPD/run dc -f docker-compose.yml -f compose.setup.yml -f "$SETUPD/override.yml" up -d --no-deps --wait stalmail-web >/dev/null
t "assistant : /setup/api/state relayé vers le socket (montage :ro)" \
  test "$(curl -sk https://localhost:8444/setup/api/state)" = '{"ping":1}'
# Verrou par client de l'assistant : il lit X-Forwarded-For, que Caddy doit écraser (sinon chaque essai changerait de client).
xff() { curl -sk -H "X-Forwarded-For: 6.6.6.6, 7.7.7.7" "$1/setup/api/xff" | jq -r .xff; }
xff_ok() { [[ $1 =~ ^[0-9]+(\.[0-9]+){3}$ && $1 != 6.6.6.6 ]] || { echo "    X-Forwarded-For reçu : $1"; return 1; }; }
t "assistant : X-Forwarded-For du client écrasé par Caddy" xff_ok "$(xff https://localhost:8444)"
t "assistant : API en nosniff" bash -c 'grep -qi "^x-content-type-options: nosniff" <<<"$1"' _ "$(hdr https://localhost:8444/setup/api/state)"
t "assistant : /setup/ sert la page" bash -c 'curl -sk https://localhost:8444/setup/ | grep -q "assistant factice"'
t "assistant : /setup/ avec la CSP du webmail, no-store et COOP" \
  bash -c 'grep -qi "^content-security-policy: default-src .self.; script-src .self.;" <<<"$1" && grep -qi "^cache-control: no-store" <<<"$1" && grep -qi "^cross-origin-opener-policy: same-origin" <<<"$1"' _ "$(hdr https://localhost:8444/setup/)"
t "assistant : le webmail reste servi" test "$(curl -sk -o /dev/null -w '%{http_code}' https://localhost:8444/)" = 200
# Signal de bascule : absent → 404 ; écrit par l'assistant dans le dossier du socket → image servie, sans cache.
t "assistant : /setup/ready.svg en 404 tant que l'assistant ne l'a pas écrit" test "$(curl -sk -o /dev/null -w '%{http_code}' https://localhost:8444/setup/ready.svg)" = 404
printf '<svg xmlns="http://www.w3.org/2000/svg"/>\n' >"$SETUPD/run/ready.svg"
chmod 644 "$SETUPD/run/ready.svg"
t "assistant : /setup/ready.svg servi une fois écrit, en image et no-store" \
  bash -c 'grep -q "^HTTP/[0-9.]* 200" <<<"$1" && grep -qi "^content-type: image/svg+xml" <<<"$1" && grep -qi "^cache-control: no-store" <<<"$1"' _ "$(hdr https://localhost:8444/setup/ready.svg)"
t "assistant : seul ready.svg vient du dossier du socket (le reste : la page)" bash -c 'curl -sk https://localhost:8444/setup/setup.sock | grep -q "assistant factice"'
t "pas de HTTP/3 annoncé (UDP non publié)" bash -c '! grep -qi "^alt-svc:" <<<"$1"' _ "$(hdr https://localhost:8444/)"

# Client lent (relecture de sécurité de la tâche 4) : Caddy lit toute la requête avant d'ouvrir le socket, si bien que
# le serveur de l'assistant reçoit tout d'un coup ou rien, et qu'un client lent n'y occupe aucune connexion.
trickle() { # trickle PORT : corps JSON envoyé par morceaux pendant ~2 s ; affiche la réponse du serveur factice
  python3 - "$1" <<'PY'
import socket, ssl, sys, time
port = int(sys.argv[1])
ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE
s = ctx.wrap_socket(socket.create_connection(("127.0.0.1", port)), server_hostname="localhost")
body = b'{"x":"' + b"a" * 200 + b'"}'
s.sendall(b"POST /setup/api/login HTTP/1.1\r\nHost: localhost:%d\r\nContent-Type: application/json\r\nContent-Length: %d\r\nConnection: close\r\n\r\n" % (port, len(body)))
for i in range(0, len(body), 25):
    s.sendall(body[i:i + 25]); time.sleep(0.25)
r = b""
while c := s.recv(4096):
    r += c
print(r.split(b"\r\n\r\n", 1)[-1].decode())
PY
}
stall() { # stall PORT : annonce 20000 octets, en envoie 16384 (la limite pile) puis se tait 3 s ; affiche les connexions vues par le serveur pendant ce temps
  local before
  before=$(wc -l <"$SETUPD/conns")
  python3 - "$1" <<'PY'
import socket, ssl, sys, time
port = int(sys.argv[1])
ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE
s = ctx.wrap_socket(socket.create_connection(("127.0.0.1", port)), server_hostname="localhost")
s.sendall(b"POST /setup/api/login HTTP/1.1\r\nHost: localhost:%d\r\nContent-Type: application/json\r\nContent-Length: 20000\r\n\r\n" % port + b"a" * 16384)
time.sleep(3)
PY
  echo $(($(wc -l <"$SETUPD/conns") - before))
}
big() { head -c 20000 /dev/zero | tr '\0' a | curl -sk -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' --data-binary @- "$1"; }
t "assistant : corps envoyé lentement reçu d'un coup par le serveur (tampon de Caddy)" \
  bash -c 'jq -e ".len == 208 and .ms < 500" <<<"$1" >/dev/null' _ "$(trickle 8444)"
t "assistant : corps > 16 Kio refusé par Caddy (413)" test "$(big https://localhost:8444/setup/api/login)" = 413
t "assistant : client qui se tait à 16 Kio pile → socket jamais ouvert" test "$(stall 8444)" = 0

# Caddy temporaire de setup-web (setup/Caddyfile), même image, TLS interne sur localhost, ports locaux seulement.
SC=stalmail-stack-setup-caddy
sc_adapt() { docker run --rm -e SETUP_SITE=203.0.113.5 -e "SETUP_TLS=$1" -v "$ROOT/setup/Caddyfile:/etc/caddy/Caddyfile:ro" --entrypoint caddy "stalmail-web:0.0.0-stack" "${@:2}" --config /etc/caddy/Caddyfile 2>/dev/null; }
for m in ip name internal; do t "setup/Caddyfile valide (SETUP_TLS=$m)" sc_adapt "$m" validate; done
t "setup/Caddyfile : admin off, default_sni, profil shortlived, délais de lecture" bash -c 'jq -e "
  .admin.disabled == true
  and ([.apps.http.servers[].tls_connection_policies[]?.default_sni] | index(\"203.0.113.5\"))
  and (.apps.tls.automation.policies[0].issuers[0].profile == \"shortlived\")
  and ([.apps.http.servers[] | .read_header_timeout == 5000000000 and .read_timeout == 10000000000] | all)" <<<"$1" >/dev/null' _ "$(sc_adapt ip adapt)"
docker rm -f "$SC" >/dev/null 2>&1 || true
docker run -d --name "$SC" -p 127.0.0.1:18443:443 -p 127.0.0.1:18082:80 --restart no -v "$SETUPD/run:/run/stalmail-setup:ro" \
  -v "$ROOT/setup/Caddyfile:/etc/caddy/Caddyfile:ro" -v "$SETUPD/srv:/srv-setup:ro" -e SETUP_SITE=localhost -e SETUP_TLS=internal \
  stalmail-web:0.0.0-stack >/dev/null
for _ in $(seq 30); do curl -sk -o /dev/null https://localhost:18443/setup/ && break; sleep 0.5; done
t "Caddy temporaire : /setup/ sert la page, CSP, no-store, sans Server ni HSTS" \
  bash -c 'grep -q "^HTTP/[0-9.]* 200" <<<"$1" && grep -qi "^content-security-policy: default-src .self.; script-src .self.;" <<<"$1" && grep -qi "^cache-control: no-store" <<<"$1" && ! grep -qi "^server:" <<<"$1" && ! grep -qi "^strict-transport-security:" <<<"$1"' _ "$(hdr https://localhost:18443/setup/)"
t "Caddy temporaire : pas de HTTP/3 annoncé (UDP non publié)" bash -c '! grep -qi "^alt-svc:" <<<"$1"' _ "$(hdr https://localhost:18443/setup/)"
t "Caddy temporaire : API relayée vers le socket (montage :ro)" test "$(curl -sk https://localhost:18443/setup/api/state)" = '{"ping":1}'
t "Caddy temporaire : X-Forwarded-For du client écrasé" xff_ok "$(xff https://localhost:18443)"
t "Caddy temporaire : corps envoyé lentement reçu d'un coup" bash -c 'jq -e ".len == 208 and .ms < 500" <<<"$1" >/dev/null' _ "$(trickle 18443)"
t "Caddy temporaire : corps > 16 Kio refusé (413)" test "$(big https://localhost:18443/setup/api/login)" = 413
t "Caddy temporaire : client qui se tait à 16 Kio pile → socket jamais ouvert" test "$(stall 18443)" = 0
t "Caddy temporaire : / → /setup/" test "$(curl -sk -o /dev/null -w '%{http_code} %{redirect_url}' https://localhost:18443/)" = "302 https://localhost:18443/setup/"
t "Caddy temporaire : autre chemin en 404" test "$(curl -sk -o /dev/null -w '%{http_code}' https://localhost:18443/admin)" = 404
t "Caddy temporaire : HTTP → HTTPS" test "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' http://localhost:18082/setup/)" = "308 https://localhost/setup/"
echo "# $PASS ok, $FAIL échec(s)"
((FAIL == 0))
