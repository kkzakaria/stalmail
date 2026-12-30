#!/usr/bin/env bash
# Test de bout en bout d'install.sh en mode localhost, dans une copie du dépôt.
# shellcheck disable=SC2016  # les bash -c de t() sont volontairement en apostrophes
# Construit puis supprime des images locales stalmail-web:90.0.x à 93.0.x (portée : toute la machine).
# Détruit le projet compose « stalmail-e2e ». Ports utilisés : 25, 80, 443, 465, 993, 4190, 8443, 18080.
# Ne pas lancer depuis un worktree git : `cp -a` copie le fichier .git, les tags/branches créés ici atterriraient dans le dépôt partagé.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
TMPDIR=$(mktemp -d); export TMPDIR # privé : permet de vérifier qu'aucun fichier d'identifiants ne survit
W=$(mktemp -d)
export COMPOSE_PROJECT_NAME=stalmail-e2e
export MAIL_HOSTNAME=localhost MAIL_DOMAIN=example.test ADMIN_EMAIL=alice@example.test ADMIN_NAME="Alice Martin" STALMAIL_ASSUME_YES=1
# Fausse commande crontab : les tests ne doivent jamais toucher la crontab réelle de l'utilisateur.
CRON_DIR=$(mktemp -d)
printf '#!/usr/bin/env bash\nf=%s/crontab.txt\nif [[ ${1:-} == -l ]]; then cat "$f" 2>/dev/null || { echo "no crontab for test" >&2; exit 1; }; else cat >"$f"; fi\n' "$CRON_DIR" >"$CRON_DIR/crontab"
chmod +x "$CRON_DIR/crontab"
export STALMAIL_CRONTAB=$CRON_DIR/crontab
cleanup() { docker rm -f "$COMPOSE_PROJECT_NAME-dns" >/dev/null 2>&1 || true; (cd "$W" && docker compose -p "$COMPOSE_PROJECT_NAME" down -v --remove-orphans >/dev/null 2>&1) || true; docker rmi stalmail-web:90.0.1 stalmail-web:90.0.2 stalmail-web:90.0.3 stalmail-web:91.0.1 stalmail-web:91.0.2 stalmail-web:92.0.1 stalmail-web:92.0.2 stalmail-web:93.0.1 >/dev/null 2>&1 || true; rm -rf "$W" "$TMPDIR" "$CRON_DIR"; docker rm -f stalmail-e2e-probe >/dev/null 2>&1 || true; }
trap cleanup EXIT

cp -a "$ROOT/." "$W/"
cd "$W"
git tag -l | xargs -r git tag -d >/dev/null # pas de collision avec des tags hérités
git checkout -q -B e2e-main # branche nommée : le rollback doit la restaurer (détaché → détaché serait vide de sens)
rm -rf .env .bootstrap-response.json backups
# Installation initiale sur le correctif précédent de Stalwart (1.0.0) : l'upgrade vers v90.0.1 change réellement d'image.
STALWART_PIN=$(grep -oE 'stalwartlabs/stalwart:v[^ ]+' docker-compose.yml | head -n 1)
sed -i -E 's#stalwartlabs/stalwart:v[0-9.]+@sha256:[0-9a-f]{64}#stalwartlabs/stalwart:v1.0.0@sha256:baafeacd6cbde77acdd94af49972d41c6709e54a376df48e18a9fe3f445eb3d5#' docker-compose.yml
# Versions de test signées par une clé jetable, seule clé de confiance de l'instantané.
ssh-keygen -q -t ed25519 -N "" -f "$TMPDIR/e2e-signing-key" -C e2e
echo "e2e@example.test $(cut -d' ' -f1,2 "$TMPDIR/e2e-signing-key.pub")" >release-signers
: >upgrade-stops # arrêts livrés sans étiquette ici (tags supprimés) : chaque test fixe les siens par TAG_STOPS
git add -A
git -c user.name=e2e -c user.email=e2e@example.test commit -qm "e2e : instantané" --allow-empty
docker compose -p "$COMPOSE_PROJECT_NAME" down -v >/dev/null 2>&1 || true

PASS=0 FAIL=0
t() { local name=$1; shift; if "$@"; then echo "ok - $name"; PASS=$((PASS + 1)); else echo "not ok - $name"; FAIL=$((FAIL + 1)); fi; }
envv() { bash -c 'source ./install.sh; env_get "$1"' _ "$1"; }
api() { bash -c 'source ./install.sh; load_env; API_AUTH=$STALWART_ADMIN stalwart_api'; }
run() { local log=$1; shift; if ! "$@" >"$log" 2>&1; then echo "--- $log"; cat "$log"; return 1; fi; }

# --- Installation initiale ---
run out-install.txt ./install.sh
t ".env en 0600" test "$(stat -c %a .env)" = 600
t "admin de secours vidé dans .env" test -z "$(envv STALWART_RECOVERY_ADMIN)"
t "admin permanent enregistré" test -n "$(envv STALWART_ADMIN)"
t "réponse de bootstrap supprimée" test ! -e .bootstrap-response.json
t "aucun netrc d'identifiants laissé dans TMPDIR" bash -c '! grep -rl --exclude-dir="$(basename "$1")" "machine 127.0.0.1" "$2"' _ "$W" "$TMPDIR"
t "secret admin affiché une fois" test "$(grep -c '^Mot de passe (affiché une seule fois' out-install.txt)" = 2
t "compte alice avec alias abuse, postmaster" test "$(
  echo '[["x:Account/query",{"filter":{"name":"alice"}},"q"],["x:Account/get",{"#ids":{"resultOf":"q","name":"x:Account/query","path":"/ids"},"properties":["aliases"]},"g"]]' \
    | api | jq -r '[.methodResponses[1][1].list[0].aliases[].name] | sort | join(",")')" = "abuse,postmaster"
# Garde-fou : DNS géré à la main → Stalwart ne doit prévoir aucune rotation (sinon clé non publiée, DKIM cassé).
# Les clés sont générées de façon asynchrone : attendre les deux avant de conclure.
for _ in $(seq 30); do
  dkim=$(printf '%s' '[["x:DkimSignature/get",{"ids":null,"properties":["stage","nextTransitionAt"]},"k"]]' | api \
    | jq -r '[.methodResponses[0][1].list[] | select(.stage == "active" and .nextTransitionAt == null)] | length')
  [[ $dkim == 2 ]] && break; sleep 1
done
t "DKIM : 2 clés actives, aucune rotation prévue" test "$dkim" = 2
t "journaux : traceur Stdout" test "$(printf '%s' '[["x:Tracer/get",{"ids":null},"t"]]' | api \
  | jq '[.methodResponses[0][1].list[] | select(.["@type"] == "Stdout")] | length')" = 1
t "journaux : docker compose logs stalwart non vide" test -n "$(docker compose -p "$COMPOSE_PROJECT_NAME" logs --no-log-prefix stalwart 2>&1 | head -1)"
for _ in $(seq 10); do # écriture tamponnée : le fichier peut rester vide quelques instants après le démarrage
  logf=$(docker compose -p "$COMPOSE_PROJECT_NAME" exec -T stalwart find /var/log/stalwart -type f -size +0)
  [[ -n $logf ]] && break; sleep 1
done
t "journaux : fichier écrit dans le volume stalwart-logs" test -n "$logf"
t "journaux : traceur fichier sans couleurs" test "$(printf '%s' '[["x:Tracer/get",{"ids":null},"t"]]' | api \
  | jq '[.methodResponses[0][1].list[] | select(.["@type"] == "Log" and .ansi == false)] | length')" = 1
# Dernières lignes seulement : celles d'avant le redémarrage qui applique le réglage sont encore en couleur.
t "journaux : fichier sans codes ANSI" bash -c '! docker compose -p "$1" exec -T stalwart sh -c "tail -n 5 /var/log/stalwart/*" | grep -q $'"'"'\e\['"'"'' _ "$COMPOSE_PROJECT_NAME"
t "journaux : aucune erreur de fichier (telemetry.log-error)" bash -c '! docker compose -p "$1" logs stalwart 2>&1 | grep -q telemetry.log-error' _ "$COMPOSE_PROJECT_NAME"
t "nom affiché d'alice : description du compte" test "$(printf '%s' '[["x:Account/query",{"filter":{"name":"alice"}},"q"],["x:Account/get",{"#ids":{"resultOf":"q","name":"x:Account/query","path":"/ids"},"properties":["description"]},"g"]]' | api \
  | jq -r '.methodResponses[1][1].list[0].description')" = "Alice Martin"
t "client OAuth stalmail-web (origine https://localhost)" test "$(
  echo '[["x:OAuthClient/query",{"filter":{"clientId":"stalmail-web"}},"q"],["x:OAuthClient/get",{"#ids":{"resultOf":"q","name":"x:OAuthClient/query","path":"/ids"}},"g"]]' \
    | api | jq -r '.methodResponses[1][1].list[0].redirectUris | keys[0]')" = "https://localhost"
t "client OAuth stalmail-web : scopes mail, contacts et calendars (Stalwart 1.0)" test "$(
  echo '[["x:OAuthClient/query",{"filter":{"clientId":"stalmail-web"}},"q"],["x:OAuthClient/get",{"#ids":{"resultOf":"q","name":"x:OAuthClient/query","path":"/ids"}},"g"]]' \
    | api | jq -c '.methodResponses[1][1].list[0].scopes')" = '{"mail":true,"contacts":true,"calendars":true}'
alice_locale() { echo '[["x:Account/query",{"filter":{"name":"alice"}},"q"],["x:Account/get",{"#ids":{"resultOf":"q","name":"x:Account/query","path":"/ids"},"properties":["locale"]},"g"]]' | api | jq -r '.methodResponses[1][1].list[0].locale'; }
t "compte d'alice en fr-FR (invitations en français)" test "$(alice_locale)" = fr-FR
t "connexion OAuth d'alice" bash -c 'source ./install.sh; load_env; oauth_login_ok'
t "DNS : MX, SPF du domaine, 2 DKIM, DMARC, _mta-sts, _smtp._tls, A (hôte hors zone en mode localhost)" test "$(grep -cE '^[^ ]+ +(MX|TXT|A) ' out-install.txt)" = 8
t "DNS : CNAME mta-sts, autoconfig, autodiscover affichés" test "$(grep -cE '^(mta-sts|autoconfig|autodiscover)\.example\.test\. +CNAME ' out-install.txt)" = 3
t "DNS : pas de PACC (ua-auto-config)" bash -c '! grep -q ua-auto-config out-install.txt'
# Review Focus 1 : pas de serveur DNS pour example.test → rien activé, installation réussie
t "services : MTA_STS non activé sans DNS" bash -c '[[ $(bash -c "source ./install.sh; env_get MTA_STS") != on ]]'
t "fin d'installation : voie automatique proposée" grep -q "./install.sh dns" out-install.txt
t "webmail servi avec CSP" bash -c 'curl -sk -D - -o /dev/null https://localhost/ | grep -qi "^content-security-policy:"'
# SRV _caldavs/_carddavs publiés par Stalwart → port 443 : Caddy doit relayer DAV (sinon page du webmail, 405)
t "CalDAV relayé à Stalwart (PROPFIND → 401)" test "$(curl -sk -X PROPFIND -H 'Depth: 0' -o /dev/null -w '%{http_code}' https://localhost/dav/cal/)" = 401
t "/.well-known/caldav → /dav/cal" bash -c 'curl -sk -o /dev/null -w "%{redirect_url}" https://localhost/.well-known/caldav | grep -q "/dav/cal"'
t "/.well-known/carddav → /dav/card" bash -c 'curl -sk -o /dev/null -w "%{redirect_url}" https://localhost/.well-known/carddav | grep -q "/dav/card"'
# Sécurité : pas de stockage WebDAV (/dav/file) sur l'origine du webmail (HTML déposé = XSS) ; réponses DAV isolées (sandbox)
t "WebDAV fichiers non relayé (/dav/file)" test "$(curl -sk -X PROPFIND -H 'Depth: 0' -o /dev/null -w '%{http_code}' https://localhost/dav/file/)" = 405
t "réponses DAV en CSP sandbox" bash -c 'curl -sk -X PROPFIND -H "Depth: 0" -D - -o /dev/null https://localhost/dav/cal/ | grep -qi "^content-security-policy: sandbox"'
t "admin Stalwart sur 8443" bash -c 'c=$(curl -sk -o /dev/null -w "%{http_code}" https://localhost:8443/admin); [[ $c =~ ^(200|30[0-9])$ ]]'
# La connexion de l'admin suit authorization_endpoint : sans le port, elle part vers le webmail.
t "OAuth : authorization_endpoint sur le port de l'admin" \
  bash -c 'curl -sk https://localhost:8443/.well-known/oauth-authorization-server | jq -e '"'"'.authorization_endpoint | startswith("https://localhost:8443/")'"'"' >/dev/null'

# --- Audit F1 : relais Caddy → listener PROXY de Stalwart (vraie IP du client), bans d'une journée ---
listener_count() { echo '[["x:NetworkListener/query",{"filter":{"name":"http-proxy"}},"q"]]' | api | jq '.methodResponses[0][1].ids | length'; }
security() { echo '[["x:Security/get",{"ids":["singleton"]},"g"]]' | api | jq -r ".methodResponses[0][1].list[0].$1"; }
hdr() { curl -sk -D - -o /dev/null "$@" | tr -d '\r'; }
t "F1 : listener http-proxy créé" test "$(listener_count)" = 1
t "F1 : ban d'authentification d'une journée" test "$(security authBanPeriod)" = 86400000
t "F1 : ban de scan d'une journée" test "$(security scanBanPeriod)" = 86400000
t "F1 : ban d'abus d'une journée" test "$(security abuseBanPeriod)" = 86400000
t "F1 : ban de connexions traînantes d'une journée" test "$(security loiterBanPeriod)" = 86400000
t "F1 : listener http-proxy fait aussi confiance au réseau IPv6 interne (fd00::/8)" test "$(echo '[["x:NetworkListener/query",{"filter":{"name":"http-proxy"}},"q"],["x:NetworkListener/get",{"#ids":{"resultOf":"q","name":"x:NetworkListener/query","path":"/ids"}},"g"]]' | api | jq -r '.methodResponses[1][1].list[0].overrideProxyTrustedNetworks["fd00::/8"]')" = true
t "relais : /.well-known/jmap → /jmap/session" bash -c 'grep -qi "^location: /jmap/session" <<<"$1"' _ "$(hdr https://localhost/.well-known/jmap)"
t "relais : /api/auth servi par Stalwart" bash -c 'c=$(curl -sk -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" -d "{}" https://localhost/api/auth); [[ $c != 200 && $c != 502 ]]'
t "relais : oauth-* (métadonnées JSON)" bash -c 'curl -sk https://localhost/.well-known/oauth-authorization-server | jq -e ".token_endpoint" >/dev/null'
t "relais : challenge ACME relayé (ni redirection ni 502)" bash -c 'c=$(curl -s -o /dev/null -w "%{http_code}" http://localhost/.well-known/acme-challenge/test); [[ $c != 308 && $c != 502 ]]'
t "RSVP : /rsvp jamais servi sur l'origine du webmail (SPA)" bash -c 'curl -sk https://localhost/rsvp | grep -q "id=\"root\""'
t "relais : pas de CSP ni d'en-tête Server" bash -c 'grep -q "^HTTP/" <<<"$1" && ! grep -qiE "^(content-security-policy|server):" <<<"$1"' _ "$(hdr https://localhost/.well-known/oauth-authorization-server)"
# Un client qui scanne est banni seul : Caddy, et donc les autres utilisateurs, continuent d'être servis.
STALWART_IMG=$(grep -oE 'stalwartlabs/stalwart:[^ ]+' docker-compose.yml | head -n 1)
CADDY_IP=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$(docker compose -p "$COMPOSE_PROJECT_NAME" ps -q stalmail-web)")
PROBE_IP=$(docker run --rm --network "${COMPOSE_PROJECT_NAME}_default" --entrypoint sh "$STALWART_IMG" -c \
  'curl -sk -o /dev/null --resolve "localhost:443:$1" https://localhost/jmap/x.php; hostname -i' _ "$CADDY_IP" | tr -d ' \n')
t "F1 : adresse de la sonde lue" test -n "$PROBE_IP"
blocked() { echo '[["x:BlockedIp/get",{"ids":null},"b"]]' | api | jq -r '.methodResponses[0][1].list[].address'; }
t "F1 : le client scanneur est banni" bash -c 'grep -qxF "$1" <<<"$2"' _ "$PROBE_IP" "$(blocked)"
t "F1 : Caddy n'est pas banni" bash -c '! grep -qxF "$1" <<<"$2"' _ "$CADDY_IP" "$(blocked)"
t "F1 : les autres clients restent servis" bash -c 'grep -qi "^location: /jmap/session" <<<"$1"' _ "$(hdr https://localhost/.well-known/jmap)"
ids=$(echo '[["x:BlockedIp/get",{"ids":null},"b"]]' | api | jq -c '[.methodResponses[0][1].list[].id]')
echo "[[\"x:BlockedIp/set\",{\"destroy\":$ids},\"d\"],[\"x:Action/set\",{\"create\":{\"r\":{\"@type\":\"ReloadBlockedIps\"}}},\"r\"]]" | api >/dev/null

# --- Bannissements : plus de rechargement périodique (bug corrigé en Stalwart 1.0.1) ---
t "crontab : aucune ligne stalmail-bans après l'installation" test -z "$(grep -s stalmail-bans "$CRON_DIR/crontab.txt")"
# Aucune adresse exemptée : sur un hôte où Docker relaie en espace utilisateur, la passerelle porte tout le trafic externe.
t "aucune exemption de bannissement posée par stalmail" test "$(echo '[["x:AllowedIp/get",{"ids":null},"a"]]' | api | jq '.methodResponses[0][1].list | length')" = 0
# Récidive : après expiration d'un ban, le 2e ban de la même IP doit s'appliquer sans aucun rechargement.
setban() { echo "[[\"x:Security/set\",{\"update\":{\"singleton\":{\"scanBanPeriod\":$1}}},\"s\"],[\"x:Action/set\",{\"create\":{\"r\":{\"@type\":\"ReloadSettings\"}}},\"r\"]]" | api >/dev/null; }
setban 10000
docker run -d --name stalmail-e2e-probe --network "${COMPOSE_PROJECT_NAME}_default" --entrypoint sleep "$STALWART_IMG" 600 >/dev/null
probe() { docker exec stalmail-e2e-probe curl -sk --max-time 5 -o /dev/null -w '%{http_code}' --resolve "localhost:443:$CADDY_IP" "https://localhost$1"; }
probe /jmap/x.php >/dev/null
t "récidive : 1er ban appliqué" test "$(probe /.well-known/jmap)" != 307
sleep 15
t "récidive : ban expiré, sonde de nouveau servie" test "$(probe /.well-known/jmap)" = 307
probe /jmap/y.php >/dev/null
t "récidive : 2e ban appliqué sans rechargement" test "$(probe /.well-known/jmap)" != 307
setban 86400000
docker rm -f stalmail-e2e-probe >/dev/null
ids=$(echo '[["x:BlockedIp/get",{"ids":null},"b"]]' | api | jq -c '[.methodResponses[0][1].list[].id]')
echo "[[\"x:BlockedIp/set\",{\"destroy\":$ids},\"d\"],[\"x:Action/set\",{\"create\":{\"r\":{\"@type\":\"ReloadBlockedIps\"}}},\"r\"]]" | api >/dev/null

# --- Idempotence (Review Focus) ---
started=$(docker inspect -f '{{.State.StartedAt}}' "$(docker compose -p "$COMPOSE_PROJECT_NAME" ps -q stalwart)")
run out-rerun.txt ./install.sh
t "relance : Stalwart pas redémarré (traceur déjà présent)" test "$(docker inspect -f '{{.State.StartedAt}}' "$(docker compose -p "$COMPOSE_PROJECT_NAME" ps -q stalwart)")" = "$started"
t "2e passage : aucun secret réaffiché" test "$(grep -c 'affiché une seule fois' out-rerun.txt)" = 0
t "2e passage : aucune création" test "$(grep -c ': créé' out-rerun.txt)" = 0
t "2e passage : pas de reprise de bootstrap" test "$(grep -c 'Reprise' out-rerun.txt)" = 0
t "2e passage : listener http-proxy non recréé" test "$(listener_count)" = 1
t "2e passage : toujours aucune ligne stalmail-bans" test -z "$(grep -s stalmail-bans "$CRON_DIR/crontab.txt")"

# --- DNS automatique (spec 2026-10-13) : BIND local, mises à jour RFC 2136 signées TSIG ---
NET=${COMPOSE_PROJECT_NAME}_default
BIND=internetsystemsconsortium/bind9:9.20@sha256:071465f88068854d0ceadd9b985fb1acae4071e80754e545cd811fde57541ad0
TSIG=$(openssl rand -base64 32)
mkdir -p dnstest
cat >dnstest/named.conf <<EOF
key "stalwart." { algorithm hmac-sha256; secret "$TSIG"; };
options { directory "/var/cache/bind"; listen-on { any; }; listen-on-v6 { none; }; recursion no; allow-query { any; }; dnssec-validation no; };
zone "example.test" { type primary; file "/var/lib/bind/example.test.db"; allow-update { key "stalwart."; }; };
EOF
cat >dnstest/example.test.db <<'EOF'
$TTL 300
@   IN SOA ns1.example.test. hostmaster.example.test. ( 1 3600 600 86400 300 )
@   IN NS  ns1.example.test.
ns1 IN A   127.0.0.1
@   IN MX  10 localhost.
@   IN TXT "v=spf1 include:_spf.google.com ~all"
@   IN TXT "google-site-verification=abc"
autodiscover IN A 192.0.2.1
EOF
docker run -d --name "$COMPOSE_PROJECT_NAME-dns" --network "$NET" -v "$W/dnstest:/conf:ro" --entrypoint /bin/sh "$BIND" \
  -c 'cp /conf/example.test.db /var/lib/bind/ && chown -R bind:bind /var/lib/bind && exec /usr/sbin/named -g -u bind -c /conf/named.conf' >/dev/null
DNS_IP=$(docker inspect -f "{{(index .NetworkSettings.Networks \"$NET\").IPAddress}}" "$COMPOSE_PROJECT_NAME-dns")
dig() { docker run --rm --network "$NET" --entrypoint dig "$BIND" +short "@$DNS_IP" "$@"; }
for _ in $(seq 30); do [[ -n $(dig SOA example.test) ]] && break; sleep 1; done
export DNS_CHECK_SERVER=$DNS_IP PUBLIC_IP=127.0.0.1
did=$(echo '[["x:Domain/query",{"filter":{"name":"example.test"}},"q"]]' | api | jq -r '.methodResponses[0][1].ids[0]')
dns_mode() { echo '[["x:Domain/get",{"ids":["'"$did"'"],"properties":["dnsManagement"]},"g"]]' | api | jq -r '.methodResponses[0][1].list[0].dnsManagement["@type"]'; }

if ./install.sh dns >out-dns0.txt 2>&1; then rc=0; else rc=$?; fi
t "dns : sans serveur DNS → arrêt" test "$rc" != 0
t "dns : sans serveur DNS → chemin de l'admin indiqué" grep -q "DNS Providers" out-dns0.txt
sid=$(TSIG=$TSIG IP=$DNS_IP jq -cn '[["x:DnsServer/set",{create:{d:{"@type":"Tsig",description:"BIND e2e",host:env.IP,port:53,
  keyName:"stalwart.",key:{"@type":"Value",secret:env.TSIG},protocol:"tcp",tsigAlgorithm:"hmac-sha256"}}},"c"]]' \
  | api | jq -r '.methodResponses[0][1].created.d.id')
# Review Focus 1 : serveur faisant autorité injoignable → rien d'écrit
if DNS_CHECK_SERVER=192.0.2.1 ./install.sh dns >out-dns1.txt 2>&1; then rc=0; else rc=$?; fi
t "dns : serveur faisant autorité injoignable → arrêt" test "$rc" != 0
t "dns : serveur faisant autorité injoignable → domaine resté manuel" test "$(dns_mode)" = Manual
# Review Focus 4 : NXDOMAIN lu comme absent
t "dns_lookup : NXDOMAIN → vide, code 0" test "$(bash -c 'source ./install.sh; dns_lookup "$1" TXT _dmarc.example.test; echo "rc=$?"' _ "$DNS_IP")" = "rc=0"

# Review Focus 4 : enforce refusé tant que MTA-STS n'est pas actif
if ./install.sh mta-sts enforce >out-sts0.txt 2>&1; then rc=0; else rc=$?; fi
t "mta-sts : refusé si inactif" test "$rc" != 0
mtamode() { echo '[["x:MtaSts/get",{"ids":["singleton"]},"g"]]' | api | jq -r '.methodResponses[0][1].list[0].mode'; }
t "mta-sts : mode resté testing" test "$(mtamode)" = testing
run out-dns.txt ./install.sh dns
t "dns : domaine en automatique" test "$(dns_mode)" = Automatic
sels=$(echo '[["x:DkimSignature/get",{"ids":null,"properties":["selector","stage"]},"k"]]' | api | jq -r '.methodResponses[0][1].list[] | select(.stage == "active") | .selector')
t "dns : 2 clés DKIM actives" test "$(wc -l <<<"$sels")" = 2
for s in $sels; do t "dns : DKIM $s publiée" test -n "$(dig TXT "$s._domainkey.example.test")"; done
t "dns : SRV IMAPS publié" test "$(dig SRV _imaps._tcp.example.test)" = "0 1 993 localhost."
t "dns : MX intact" test "$(dig MX example.test)" = "10 localhost."
t "dns : SPF existant gardé (sans terminal)" bash -c 'grep -q "include:_spf.google.com" <<<"$1"' _ "$(dig TXT example.test)"
t "dns : TXT de vérification intact" bash -c 'grep -q "google-site-verification=abc" <<<"$1"' _ "$(dig TXT example.test)"
t "dns : DMARC non publié (SPF gardé)" test -z "$(dig TXT _dmarc.example.test)"
t "dns : SPF gardé expliqué" grep -q "SPF gardé" out-dns.txt
# 0.3 : TLS-RPT, MTA-STS et CNAME publiés ; activation dans Caddy (Review Focus 3 : autodiscover occupé)
t "dns : _smtp._tls publié" bash -c 'grep -q "v=TLSRPTv1" <<<"$1"' _ "$(dig TXT _smtp._tls.example.test)"
t "dns : _mta-sts publié" bash -c 'grep -q "v=STSv1; id=" <<<"$1"' _ "$(dig TXT _mta-sts.example.test)"
t "dns : CNAME mta-sts → localhost" test "$(dig CNAME mta-sts.example.test)" = "localhost."
t "dns : CNAME autoconfig → localhost" test "$(dig CNAME autoconfig.example.test)" = "localhost."
t "dns : autodiscover occupé → laissé tel quel" test "$(dig A autodiscover.example.test)" = "192.0.2.1"
t "dns : autodiscover occupé signalé" grep -q "autodiscover.example.test est déjà utilisé" out-dns.txt
t "services : MTA_STS=on" test "$(envv MTA_STS)" = on
t "dns : pas de sortie brute de docker compose" bash -c '! grep -qE "^\[\+\]|Container " "$1"' _ out-dns.txt
t "services : AUTOCONFIG=off (autodiscover ailleurs)" test "$(envv AUTOCONFIG)" = off
sts() { curl -sk --resolve "$1.example.test:443:127.0.0.1" "${@:3}" "https://$1.example.test$2"; }
t "MTA-STS : politique servie" bash -c 'grep -q "^version: STSv1" <<<"$1"' _ "$(sts mta-sts /.well-known/mta-sts.txt)"
t "MTA-STS : réponse en sandbox" bash -c 'grep -qi "^content-security-policy: sandbox" <<<"$1"' _ "$(sts mta-sts /.well-known/mta-sts.txt -D - -o /dev/null)"
t "MTA-STS : autre chemin → 404" test "$(sts mta-sts / -o /dev/null -w '%{http_code}')" = 404
t "webmail toujours servi" test "$(curl -sk -o /dev/null -w '%{http_code}' https://localhost/)" = 200
# autodiscover libéré → relance : autoconfiguration activée
docker exec -i "$COMPOSE_PROJECT_NAME-dns" nsupdate <<EOF
server 127.0.0.1
key hmac-sha256:stalwart. $TSIG
zone example.test
update delete autodiscover.example.test A
send
EOF
run out-dns-auto.txt ./install.sh dns
t "services : AUTOCONFIG=on après libération" test "$(envv AUTOCONFIG)" = on
t "autoconfig : XML Thunderbird servi" bash -c 'grep -q "<clientConfig" <<<"$1"' _ "$(sts autoconfig '/mail/config-v1.1.xml?emailaddress=alice@example.test')"
t "autodiscover : POST Outlook servi" bash -c 'grep -q "<Autodiscover" <<<"$1"' _ "$(sts autodiscover /autodiscover/autodiscover.xml -X POST -H 'Content-Type: text/xml' --data '<?xml version="1.0"?><Autodiscover xmlns="http://schemas.microsoft.com/exchange/autodiscover/outlook/requestschema/2006"><Request><EMailAddress>alice@example.test</EMailAddress><AcceptableResponseSchema>http://schemas.microsoft.com/exchange/autodiscover/outlook/responseschema/2006a</AcceptableResponseSchema></Request></Autodiscover>')"
id1=$(dig TXT _mta-sts.example.test)
run out-sts1.txt ./install.sh mta-sts enforce
t "mta-sts enforce : mode enforce" test "$(mtamode)" = enforce
t "mta-sts enforce : politique servie en enforce" bash -c 'grep -q "^mode: enforce" <<<"$1"' _ "$(sts mta-sts /.well-known/mta-sts.txt)"
t "mta-sts enforce : TXT _mta-sts republié (id changé)" bash -c '[[ -n $2 && $1 != "$2" ]]' _ "$id1" "$(dig TXT _mta-sts.example.test)"
t "mta-sts enforce : un seul TXT _mta-sts" test "$(dig TXT _mta-sts.example.test | wc -l)" = 1
run out-sts2.txt ./install.sh mta-sts enforce
t "mta-sts enforce : relance sans effet" grep -q "déjà en mode enforce" out-sts2.txt
run out-sts3.txt ./install.sh mta-sts testing
t "mta-sts testing : retour à testing" test "$(mtamode)" = testing
keys() { echo '[["x:DkimSignature/get",{"ids":null,"properties":["stage","nextTransitionAt"]},"k"]]' | api | jq -c '[.methodResponses[0][1].list[] | select(.stage == "active") | .nextTransitionAt]'; }
k1=$(keys)
t "dns : 2 clés DKIM avec échéance" test "$(jq '[.[] | select(. != null)] | length' <<<"$k1")" = 2
t "dns : échéance dans ~90 jours" test "$(jq -r '.[0][0:10]' <<<"$k1")" = "$(date -u -d '+90 days' +%F)"
t "dns : tâche de rotation DKIM programmée" test "$(echo '[["x:Task/query",{"filter":{"@type":"DkimManagement"}},"q"]]' | api | jq '.methodResponses[0][1].ids | length')" -ge 1
t "dns : rotation annoncée" grep -q "Rotation DKIM : prochaine le" out-dns.txt
run out-dns2.txt ./install.sh dns
t "dns : relance → échéances DKIM inchangées" test "$(keys)" = "$k1"
# origin réglé dans l'admin (zone parente) : une relance ne doit pas l'effacer
echo '[["x:Domain/set",{"update":{"'"$did"'":{"dnsManagement/origin":"example.test"}}},"u"]]' | api >/dev/null
run out-dns-origin.txt ./install.sh dns
t "dns : relance → origin conservé" test "$(echo '[["x:Domain/get",{"ids":["'"$did"'"],"properties":["dnsManagement"]},"g"]]' | api | jq -r '.methodResponses[0][1].list[0].dnsManagement.origin')" = example.test
t "dns : relance réussie" grep -q "Publié chez" out-dns2.txt
# Review Focus 5 : échec (mauvais secret) puis relance réussie qui efface l'échec
skey() { K=$1 jq -cn --arg s "$sid" '[["x:DnsServer/set",{update:{($s):{key:{"@type":"Value",secret:env.K}}}},"u"]]' | api >/dev/null; }
skey "$(openssl rand -base64 32)"
if ./install.sh dns >out-dns3.txt 2>&1; then rc=0; else rc=$?; fi
t "dns : mauvais secret → échec signalé" test "$rc" != 0
t "dns : mauvais secret → raison affichée" grep -q "échec de la publication" out-dns3.txt
skey "$TSIG"
run out-dns4.txt ./install.sh dns
# Stalwart 1.0 : une erreur passagère laisse la tâche en Retry (jamais Failed) ; Stalled après plusieurs essais.
failed() { echo '[["x:Task/query",{"filter":{"@type":"DnsManagement"}},"q"],["x:Task/get",{"#ids":{"resultOf":"q","name":"x:Task/query","path":"/ids"}},"g"]]' \
  | api | jq '[.methodResponses[1][1].list[] | select(.status["@type"] | IN("Failed", "Retry", "Stalled"))] | length'; }
t "dns : relance après correction → ancien échec effacé" test "$(failed)" = 0
run out-dns-status.txt ./install.sh status
t "status : DNS automatique (BIND e2e)" grep -q "DNS : automatique (BIND e2e)" out-dns-status.txt
t "status : prochaine rotation DKIM" grep -q "Rotation DKIM : prochaine le" out-dns-status.txt
t "status : MTA-STS actif" grep -q "MTA-STS : actif, mode testing" out-dns-status.txt
t "status : autoconfiguration active" grep -q "Autoconfiguration : active" out-dns-status.txt
docker rm -f "$COMPOSE_PROJECT_NAME-dns" >/dev/null
unset DNS_CHECK_SERVER

# --- Reprise d'un bootstrap interrompu (Review Focus) ---
docker compose -p "$COMPOSE_PROJECT_NAME" down -v >/dev/null 2>&1
bash -c 'source ./install.sh; env_set STALWART_ADMIN ""; env_set STALWART_RECOVERY_ADMIN "admin:$(gen_secret)"'
docker compose -p "$COMPOSE_PROJECT_NAME" up -d --wait >/dev/null 2>&1
bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; bootstrap_request'
t "réponse de bootstrap persistée en 0600" test "$(stat -c %a .bootstrap-response.json)" = 600
run out-resume.txt ./install.sh
t "reprise annoncée" grep -q "Reprise d'un bootstrap interrompu" out-resume.txt
t "admin permanent accepté après reprise" bash -c 'source ./install.sh; load_env; [[ $(auth_status "$STALWART_ADMIN") == 200 ]]'
t "réponse de bootstrap supprimée après reprise" test ! -e .bootstrap-response.json

# Volumes effacés, .env encore rempli : message clair au lieu d'une erreur obscure
docker compose -p "$COMPOSE_PROJECT_NAME" down -v >/dev/null 2>&1
if ./install.sh >out-wiped.txt 2>&1; then rc=0; else rc=$?; fi
t "volumes effacés : échec explicite" test "$rc" != 0
t "volumes effacés : message de récupération" grep -q "les volumes de Stalwart ont-ils été effacés" out-wiped.txt
# Récupération documentée : vider STALWART_ADMIN → nouveau bootstrap
bash -c 'source ./install.sh; env_set STALWART_ADMIN ""; env_set STALWART_RECOVERY_ADMIN ""'
run out-rebootstrap.txt ./install.sh
t "re-bootstrap : admin permanent accepté" bash -c 'source ./install.sh; load_env; [[ $(auth_status "$STALWART_ADMIN") == 200 ]]'

# --- status ---
run out-status.txt ./install.sh status
t "status : conteneurs listés" grep -q "stalwart" out-status.txt
t "status : espace disque" grep -q "Espace disque libre" out-status.txt
t "status : certificat du webmail" grep -qE "Certificat du webmail : .+ GMT" out-status.txt
t "status : ne pose aucune question (stdin fermé)" bash -c './install.sh status </dev/null >/dev/null 2>&1'

# --- backup ---
run out-backup.txt ./install.sh backup
archive=$(find backups -maxdepth 1 -name '*.tar.gz' | sort | tail -n 1)
t "backup : archive créée" test -f "$archive"
t "backup : archive en 0600" test "$(stat -c %a "$archive")" = 600
t "backup : contient volumes et .env" test "$(tar tzf "$archive" | sort | tr '\n' ' ')" = "env volumes.tar.gz "
t "backup : volumes etc et data" bash -c 'tar xzf "$1" -O volumes.tar.gz | tar tz | grep -qE "^(\./)?etc/" && tar xzf "$1" -O volumes.tar.gz | tar tz | grep -qE "^(\./)?data/"' _ "$archive"
t "backup : Stalwart redémarré" bash -c 'source ./install.sh; load_env; [[ $(auth_status "$STALWART_ADMIN") == 200 ]]'
t "backup : aucun répertoire temporaire résiduel" bash -c '[[ -z $(find backups -mindepth 1 ! -name "*.tar.gz") ]]'

# --- restore (même version) : état d'avant sauvegardé, données de l'archive remises ; refus sans rien modifier ---
acct_count() { echo '[["x:Account/query",{"filter":{"name":"'"$1"'"}},"q"]]' | api | jq -r '.methodResponses[0][1].ids | length'; }
nb_archives() { find backups -maxdepth 1 -name '*.tar.gz' | wc -l; }
add_user() {
  local d; d=$(echo '[["x:Domain/query",{"filter":{"name":"example.test"}},"q"]]' | api | jq -r '.methodResponses[0][1].ids[0]')
  jq -cn --arg d "$d" --arg n "$1" --arg p "$(openssl rand -hex 16)" '[["x:Account/set",{create:{b:{"@type":"User",name:$n,domainId:$d,
    credentials:{"0":{"@type":"Password",secret:$p}}}}},"c"]]' | api >/dev/null
}
# Copie de l'archive $1 dont env porte STALMAIL_VERSION='$3', écrite dans $2 (hors de backups/ : ne compte pas parmi les sauvegardes).
archive_as() {
  local d; d=$(mktemp -d)
  tar xzf "$1" -C "$d" && sed -i "s/^STALMAIL_VERSION=.*/STALMAIL_VERSION='$3'/" "$d/env" && tar czf "$2" -C "$d" volumes.tar.gz env
  rm -rf "$d"
}
healthy() { bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; health_check'; }
add_user restoretest
t "restore : restoretest créé après la sauvegarde" test "$(acct_count restoretest)" = 1
before=$(nb_archives) head_before=$(git rev-parse HEAD)
if ./install.sh restore "$archive" >out-restore.txt 2>&1; then rc=0; else rc=$?; cat out-restore.txt; fi
t "restore : réussi" test "$rc" = 0
t "restore : restoretest disparu" test "$(acct_count restoretest)" = 0
t "restore : alice conservée" test "$(acct_count alice)" = 1
t "restore : santé OK" healthy
t "restore : état d'avant sauvegardé (une archive de plus)" test "$(nb_archives)" = "$((before + 1))"
t "restore : état d'avant nommé" grep -q "état d'avant est sauvegardé dans backups/" out-restore.txt
t "restore : même version, pas de changement de commit" test "$(git rev-parse HEAD)" = "$head_before"
# Reprise sur une pile arrêtée (après un échec ou un docker compose down) : la sauvegarde d'avant ne relance pas Stalwart
bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; compose down' >/dev/null 2>&1
t "restore pile arrêtée : aucun conteneur avant" bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; [[ -z $(compose ps -aq) ]]'
if ./install.sh restore "$archive" >out-restore-down.txt 2>&1; then rc=0; else rc=$?; cat out-restore-down.txt; fi
t "restore pile arrêtée : réussi" test "$rc" = 0
t "restore pile arrêtée : santé OK" healthy
add_user restoretest
before=$(nb_archives)
archive_as "$archive" "$TMPDIR/ancienne.tar.gz" 0.4.2
if ./install.sh restore "$TMPDIR/ancienne.tar.gz" >out-restore-old.txt 2>&1; then rc=0; else rc=$?; fi
t "restore 0.4.2 : refusé" test "$rc" != 0
t "restore 0.4.2 : renvoi au README" grep -q "Sauvegarde d'avant la 1.0.0" out-restore-old.txt
archive_as "$archive" "$TMPDIR/sans-etiquette.tar.gz" 89.0.0
if ./install.sh restore "$TMPDIR/sans-etiquette.tar.gz" >out-restore-tag.txt 2>&1; then rc=0; else rc=$?; fi
t "restore sans étiquette : refusé" test "$rc" != 0
t "restore sans étiquette : git fetch --tags" grep -q "git fetch --tags" out-restore-tag.txt
t "restore refusé : rien modifié (restoretest présent)" test "$(acct_count restoretest)" = 1
t "restore refusé : aucune sauvegarde" test "$(nb_archives)" = "$before"

# --- upgrade vers la même version (spec §8.4) ---
cur=$(cat VERSION)
run out-upgrade.txt ./install.sh upgrade "$cur"
t "upgrade même version : terminé" grep -q "Mise à jour vers $cur terminée" out-upgrade.txt
t "upgrade même version : santé OK" bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; health_check'

# --- même version, installation qui échoue au contrôle de santé : réparation tentée (1.0.0 : voie de réparation après une
# bascule inachevée), puis retour arrière sur la sauvegarde qu'elle vient de prendre ; une autre version est refusée avant
# toute sauvegarde (tests/unit.sh) ---
good_pass=$(envv ADMIN_EMAIL_PASSWORD)
before=$(nb_archives)
bash -c 'source ./install.sh; env_set ADMIN_EMAIL_PASSWORD faux-mot-de-passe'
if ./install.sh upgrade "$cur" >out-preflight.txt 2>&1; then rc=0; else rc=$?; fi
bash -c 'source ./install.sh; env_set ADMIN_EMAIL_PASSWORD "$1"' _ "$good_pass"
t "réparation même version : échec signalé" test "$rc" != 0
t "réparation même version : avertissement" grep -q "l'installation actuelle ne passe pas le contrôle de santé : réinstallation de la version $cur" out-preflight.txt
t "réparation même version : sauvegarde prise avant" test "$(nb_archives)" = "$((before + 1))"
t "réparation même version : pile toujours saine" bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; health_check'

# make_tag VERSION [expressions sed sur docker-compose.yml] : commit + tag v<VERSION> depuis HEAD, puis retour à HEAD
# TAG_INSTALL_SED : expression sed sur install.sh ; TAG_STOPS : versions obligatoires (séparées par des espaces) de upgrade-stops
make_tag() {
  local v=$1 head; shift
  head=$(git symbolic-ref -q --short HEAD || git rev-parse HEAD)
  git checkout -q --detach # le commit de test ne doit pas faire avancer la branche
  echo "$v" >VERSION
  sed -i "s/## \[Unreleased\]/## [Unreleased]\n\n## [$v] - 2026-10-02\n### Migration\n- Test e2e./" CHANGELOG.md
  if (($#)); then sed -i -E "$@" docker-compose.yml; fi
  if [[ -n ${TAG_INSTALL_SED:-} ]]; then sed -i -E "$TAG_INSTALL_SED" install.sh; fi
  if [[ -n ${TAG_STOPS:-} ]]; then tr ' ' '\n' <<<"$TAG_STOPS" >upgrade-stops; fi
  git -c user.name=e2e -c user.email=e2e@example.test commit -qam "e2e : $v"
  git -c user.name=e2e -c user.email=e2e@example.test -c gpg.format=ssh -c user.signingkey="$TMPDIR/e2e-signing-key" tag -s -m "v$v" "v$v"
  git checkout -q "$head"
}
webmail_image() { docker inspect -f '{{.Config.Image}}' "$(docker compose -p "$COMPOSE_PROJECT_NAME" ps -q stalmail-web)"; }

# --- upgrade réel réussi (version différente : l'image du webmail porte la version cible) ---
# Version cible : Stalwart épinglé par le dépôt, et un install.sh dont post-upgrade laisse une trace.
TAG_INSTALL_SED="s#^cmd_post_upgrade\\(\\) \\{#&\\n  touch '$CRON_DIR/post-upgrade-cible'#" \
  make_tag 90.0.1 -e "s#stalwartlabs/stalwart:v[^ ]+#$STALWART_PIN#"
stalwart_image() { docker inspect -f '{{.Config.Image}}' "$(docker compose -p "$COMPOSE_PROJECT_NAME" ps -q stalwart)"; }
t "upgrade réel : départ sur Stalwart v1.0.0" bash -c '[[ $1 == stalwartlabs/stalwart:v1.0.0@* ]]' _ "$(stalwart_image)"
before=$(nb_archives)
if env STALMAIL_VERSION=9.9.9 ./install.sh upgrade 90.0.1 >out-upgrade-ok.txt 2>&1; then rc=0; else rc=$?; cat out-upgrade-ok.txt; fi
t "upgrade réel : réussi" test "$rc" = 0
t "upgrade réel : annoncé" grep -q "Mise à jour vers 90.0.1 terminée" out-upgrade-ok.txt
t "upgrade réel : STALMAIL_VERSION=90.0.1" test "$(envv STALMAIL_VERSION)" = 90.0.1
t "upgrade réel : HEAD sur v90.0.1" test "$(git rev-parse HEAD)" = "$(git rev-parse 'v90.0.1^{commit}')"
t "upgrade réel : webmail en stalmail-web:90.0.1" test "$(webmail_image)" = stalmail-web:90.0.1
t "upgrade réel : Stalwart passé à l'image épinglée" test "$(stalwart_image)" = "$STALWART_PIN"
t "upgrade réel : réglages appliqués par le install.sh de la version cible" test -e "$CRON_DIR/post-upgrade-cible"
t "upgrade réel : sauvegarde créée" test "$(nb_archives)" -gt "$before"
t "upgrade réel : compte alice présent" test "$(echo '[["x:Account/query",{"filter":{"name":"alice"}},"q"]]' | api | jq -r '.methodResponses[0][1].ids | length')" = 1
t "upgrade réel : santé OK" bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; health_check'
t "upgrade réel : image de l'ancienne version supprimée" bash -c '! docker image inspect stalmail-web:$1 >/dev/null 2>&1' _ "$cur"
# Pages publiques de Stalwart 1.3 : n'existent pas sur l'installation initiale (1.0.0), désactivées par l'upgrade vers l'image épinglée.
calendar_pages() { echo '[["x:CalendarScheduling/get",{"ids":["singleton"]},"g"]]' | api | jq -c '.methodResponses[0][1].list[0] | {b: .bookingEnable, p: .pollEnable}'; }
t "pages publiques de rendez-vous et de sondage désactivées" test "$(calendar_pages)" = '{"b":false,"p":false}'
# Boutons Oui/Non/Peut-être : invitation réelle d'alice à chloé (image épinglée), lien vers Stalwart sur 8443, réponse enregistrée.
admin_jmap() { bash -c 'source ./install.sh; load_env; jq -c "{using: [\"urn:ietf:params:jmap:core\", \"urn:ietf:params:jmap:$1\"], methodCalls: .}" \
  | curl -s -u "$STALWART_ADMIN" -H "Content-Type: application/json" --data @- "$API_URL/jmap/"' _ "$1"; }
alice_jmap() { jq -c '{using: ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:calendars"], methodCalls: .}' \
  | curl -sk -u "alice@example.test:$(envv ADMIN_EMAIL_PASSWORD)" -H 'Content-Type: application/json' --data @- https://localhost/jmap/; }
did=$(echo '[["x:Domain/query",{"filter":{"name":"example.test"}},"q"]]' | api | jq -r '.methodResponses[0][1].ids[0]')
chloe=$(jq -cn --arg d "$did" --arg p "$(openssl rand -hex 16)" '[["x:Account/set",{create:{b:{"@type":"User",name:"chloe",domainId:$d,
  credentials:{"0":{"@type":"Password",secret:$p}}}}},"c"]]' | api | jq -r '.methodResponses[0][1].created.b.id')
aacc=$(curl -sk -u "alice@example.test:$(envv ADMIN_EMAIL_PASSWORD)" https://localhost/jmap/session | jq -r '.primaryAccounts["urn:ietf:params:jmap:calendars"]')
acal=$(jq -cn --arg a "$aacc" '[["Calendar/get",{accountId:$a,properties:["id"]},"c"]]' | alice_jmap | jq -r '.methodResponses[0][1].list[0].id')
jq -cn --arg a "$aacc" --arg c "$acal" '[["CalendarEvent/set",{accountId:$a,sendSchedulingMessages:true,create:{e:{calendarIds:{($c):true},
  title:"Réunion e2e",start:"2030-01-07T10:00:00",timeZone:"Europe/Paris",duration:"PT1H",organizerCalendarAddress:"mailto:alice@example.test",
  participants:{o:{calendarAddress:"mailto:alice@example.test",roles:{owner:true,attendee:true},participationStatus:"accepted"},
    b:{calendarAddress:"mailto:chloe@example.test",roles:{attendee:true},participationStatus:"needs-action",expectReply:true}}}}},"s"]]' \
  | alice_jmap >/dev/null
blob=
for _ in $(seq 30); do
  blob=$(jq -cn --arg b "$chloe" '[["Email/query",{accountId:$b},"q"],
      ["Email/get",{accountId:$b,"#ids":{resultOf:"q",name:"Email/query",path:"/ids"},properties:["blobId"]},"g"]]' \
    | admin_jmap mail | jq -r '.methodResponses[1][1].list[0].blobId // empty')
  [[ -n $blob ]] && break; sleep 1
done
# Lien lu dans la partie HTML (quoted-printable : coupures « =\n » recollées, « =3D » décodé).
rsvp_link=$(bash -c 'source ./install.sh; load_env; curl -s -u "$STALWART_ADMIN" "$API_URL/jmap/download/$1/$2/m.eml"' _ "$chloe" "$blob" \
  | tr -d '\r' | sed -e ':a' -e '/=$/{N;s/=\n//;ba' -e '}' | sed 's/=3D/=/g' | grep -oE 'https://[^"<> ]*/rsvp#i=[^"&<> ]*' | head -n 1)
t "invitation : lien de réponse vers Stalwart sur 8443" bash -c '[[ $1 == https://localhost:8443/rsvp#i=* ]]' _ "$rsvp_link"
t "invitation : page RSVP servie par Stalwart sur 8443" bash -c '[[ -n $1 ]] && curl -sk --compressed https://localhost:8443/rsvp | grep -q "src=\"/ui-"' _ "$rsvp_link"
t "invitation : réponse de chloé enregistrée (POST sur 8443)" bash -c 'jq -cn --arg t "$(sed "s/^[^#]*#i=//; s/&.*//" <<<"$1")" "{token: \$t, partstat: \"ACCEPTED\", comment: \"\"}" \
  | curl -sk -H "Content-Type: application/json" --data @- https://localhost:8443/api/rsvp | jq -e ".recorded == \"ACCEPTED\"" >/dev/null' _ "$rsvp_link"
# --- Relais SMTP (FINDINGS : x:MtaRoute Relay + x:MtaOutboundStrategy.route.else) ---
strategy_else() { echo '[["x:MtaOutboundStrategy/get",{"ids":["singleton"]},"g"]]' | api | jq -r '.methodResponses[0][1].list[0].route.else'; }
relay_routes() { echo '[["x:MtaRoute/get",{"ids":null,"properties":["name"]},"g"]]' | api | jq -r '[.methodResponses[0][1].list[] | select(.name == "relay")] | length'; }
run out-relay.txt env RELAY_HOST=smtp.relay.test RELAY_USER=u 'RELAY_PASS=s3cr$t #1' ./install.sh
relay_auth() { echo '[["x:MtaRoute/get",{"ids":null,"properties":["name","auth"]},"g"]]' | api | jq -c '[.methodResponses[0][1].list[] | select(.name == "relay")][0].auth | {t: .["@type"], u: .username}'; }
t "relais : authentification enregistrée (Stalwart 1.2)" test "$(relay_auth)" = '{"t":"Basic","u":"u"}'
t "relais : route créée" test "$(relay_routes)" = 1
t "relais : stratégie sortante → relay" test "$(strategy_else)" = "'relay'"
t "relais : mot de passe conservé littéralement" test "$(envv RELAY_PASS)" = 's3cr$t #1'
relay_route() { echo '[["x:MtaRoute/get",{"ids":null,"properties":["name","host","port"]},"g"]]' | api | jq -c '[.methodResponses[0][1].list[] | select(.name == "relay")]'; }
id1=$(relay_route | jq -r '.[0].id')
run out-relay2.txt env RELAY_HOST=smtp2.relay.test RELAY_PORT=465 RELAY_USER=u 'RELAY_PASS=s3cr$t #1' ./install.sh
t "relais : une seule route après changement" test "$(relay_route | jq length)" = 1
t "relais : mise à jour en place (même id)" test "$(relay_route | jq -r '.[0].id')" = "$id1"
t "relais : authentification conservée au changement de route" test "$(relay_auth)" = '{"t":"Basic","u":"u"}'
t "relais : nouvelle adresse et port" test "$(relay_route | jq -r '.[0] | "\(.host):\(.port)"')" = "smtp2.relay.test:465"
bash -c 'source ./install.sh; env_set RELAY_HOST ""; env_set RELAY_USER ""; env_set RELAY_PASS ""'
run out-norelay.txt ./install.sh
t "sans relais : stratégie sortante → mx" test "$(strategy_else)" = "'mx'"
t "sans relais : route supprimée" test "$(relay_routes)" = 0
run out-badport.txt env RELAY_HOST=smtp.relay.test RELAY_PORT=abc ./install.sh && bad=0 || bad=1
t "relais : port invalide refusé" bash -c '[[ $1 == 1 ]] && grep -q "port du relais invalide" out-badport.txt' _ "$bad"
t "relais : jamais 'relay' sans route" bash -c '[[ $1 != "'"'"'relay'"'"'" || $2 -ge 1 ]]' _ "$(strategy_else)" "$(relay_routes)"

cur=90.0.1

# --- upgrade : une installation sans listener PROXY (ancienne version) en reçoit un, relais vérifié après coup ---
lid=$(echo '[["x:NetworkListener/query",{"filter":{"name":"http-proxy"}},"q"]]' | api | jq -r '.methodResponses[0][1].ids[0]')
echo "[[\"x:NetworkListener/set\",{\"destroy\":[\"$lid\"]},\"d\"]]" | api >/dev/null
# Installation d'avant l'agenda : alice en en-US (défaut de Stalwart), client OAuth sans le scope calendars.
aid=$(echo '[["x:Account/query",{"filter":{"name":"alice"}},"q"]]' | api | jq -r '.methodResponses[0][1].ids[0]')
cid=$(echo '[["x:OAuthClient/query",{"filter":{"clientId":"stalmail-web"}},"q"]]' | api | jq -r '.methodResponses[0][1].ids[0]')
jq -cn --arg a "$aid" --arg c "$cid" '[["x:Account/set",{update:{($a):{locale:"en-US"}}},"a"],
  ["x:OAuthClient/set",{update:{($c):{scopes:{mail:true,contacts:true}}}},"c"],
  ["x:CalendarScheduling/set",{update:{singleton:{bookingEnable:true,pollEnable:true}}},"r"]]' | api >/dev/null
docker compose -p "$COMPOSE_PROJECT_NAME" restart stalwart >/dev/null 2>&1
bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; wait_http "$API_URL/.well-known/jmap"' >/dev/null
t "upgrade sans listener : alice en en-US avant" test "$(alice_locale)" = en-US
t "upgrade sans listener : pages publiques actives avant" test "$(calendar_pages)" = '{"b":true,"p":true}'
t "upgrade sans listener : relais cassé avant (502)" test "$(curl -sk -o /dev/null -w '%{http_code}' https://localhost/.well-known/jmap)" = 502
if ./install.sh upgrade 90.0.1 >out-upgrade-listener.txt 2>&1; then rc=0; else rc=$?; cat out-upgrade-listener.txt; fi
t "upgrade sans listener : réussi" test "$rc" = 0
t "upgrade sans listener : listener recréé" test "$(listener_count)" = 1
t "upgrade sans listener : relais rétabli" bash -c 'grep -qi "^location: /jmap/session" <<<"$1"' _ "$(hdr https://localhost/.well-known/jmap)"
t "upgrade sans listener : alice repassée en fr-FR" test "$(alice_locale)" = fr-FR
t "upgrade sans listener : scope calendars rétabli" test "$(echo "[[\"x:OAuthClient/get\",{\"ids\":[\"$cid\"],\"properties\":[\"scopes\"]},\"g\"]]" | api | jq -c '.methodResponses[0][1].list[0].scopes')" = '{"mail":true,"contacts":true,"calendars":true}'
t "upgrade sans listener : pages publiques désactivées" test "$(calendar_pages)" = '{"b":false,"p":false}'

# --- upgrade vers une image introuvable : échec au pull, avant toute sauvegarde ni modification ---
prev=$(git rev-parse HEAD)
before=$(nb_archives)
make_tag 90.0.2 -e 's#(stalwartlabs/stalwart:v[0-9.]+)@sha256:[0-9a-f]{64}#\1@sha256:0000000000000000000000000000000000000000000000000000000000000000#'
if ./install.sh upgrade 90.0.2 >out-rollback.txt 2>&1; then rc=0; else rc=$?; fi
t "pull en échec : upgrade signalé en échec" test "$rc" != 0
t "pull en échec : annoncé, rien modifié" grep -q "images impossible : mise à jour annulée" out-rollback.txt
t "pull en échec : aucune sauvegarde créée" test "$(nb_archives)" = "$before"
t "pull en échec : STALMAIL_VERSION inchangée" test "$(envv STALMAIL_VERSION)" = "$cur"
t "pull en échec : commit d'origine" test "$(git rev-parse HEAD)" = "$prev"
t "pull en échec : données intactes (compte alice)" test "$(echo '[["x:Account/query",{"filter":{"name":"alice"}},"q"]]' | api | jq -r '.methodResponses[0][1].ids | length')" = 1
t "pull en échec : santé OK" bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; health_check'

# --- échec après la sauvegarde (images valides, Stalwart jamais sain) → restauration complète ---
git checkout -q -B e2e-main # l'upgrade réel laisse HEAD détaché sur v90.0.1 : retour sur une branche nommée
prev=$(git rev-parse HEAD)
branch=$(git symbolic-ref -q --short HEAD || git rev-parse HEAD)
t "rollback : départ sur une branche nommée" test "$branch" = e2e-main
before=$(nb_archives)
make_tag 90.0.3 -e 's#test: \["CMD", "curl", [^]]*/healthz/ready"\]#test: ["CMD-SHELL", "exit 1"]#' -e '0,/retries: 30/s//retries: 1/'
if ./install.sh upgrade 90.0.3 >out-rollback2.txt 2>&1; then rc=0; else rc=$?; fi
t "rollback : upgrade signalé en échec" test "$rc" != 0
t "rollback : annonce de restauration" grep -q "version $cur restaurée" out-rollback2.txt
t "rollback : STALMAIL_VERSION restaurée" test "$(envv STALMAIL_VERSION)" = "$cur"
t "rollback : commit d'origine restauré" test "$(git rev-parse HEAD)" = "$prev"
t "rollback : position git d'origine restaurée" test "$(git symbolic-ref -q --short HEAD || git rev-parse HEAD)" = "$branch"
t "rollback : sauvegarde créée" test "$(nb_archives)" -gt "$before"
t "rollback : compte alice présent" test "$(echo '[["x:Account/query",{"filter":{"name":"alice"}},"q"]]' | api | jq -r '.methodResponses[0][1].ids | length')" = 1
t "rollback : santé OK" bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; health_check'
t "upgrade : saut de 2 mineures Stalwart refusé" bash -c 'source ./install.sh; ! stalwart_upgrade_allowed v0.16.24 v0.18.0'

# --- enchaînement : latest passe par l'arrêt obligatoire ---
make_tag 91.0.1
TAG_STOPS=91.0.1 make_tag 91.0.2
before=$(nb_archives)
run out-chain.txt ./install.sh upgrade latest
t "enchaînement : étapes annoncées" grep -q "Étapes : 91.0.1 → 91.0.2" out-chain.txt
t "enchaînement : arrêt appliqué" grep -q "Mise à jour vers 91.0.1 terminée" out-chain.txt
t "enchaînement : version finale" test "$(envv STALMAIL_VERSION)" = 91.0.2
t "enchaînement : une sauvegarde par étape" test "$(nb_archives)" = "$((before + 2))"
t "enchaînement : santé OK" bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; health_check'
run out-latest2.txt ./install.sh upgrade latest
t "latest : déjà à jour" grep -q "déjà à jour (91.0.2)" out-latest2.txt
t "latest : aucune sauvegarde de plus" test "$(nb_archives)" = "$((before + 2))"
cur=91.0.2

# --- enchaînement : échec de la 2ᵉ étape → arrêt sain sur la 1ʳᵉ ---
git checkout -q -B e2e-main
make_tag 92.0.1
TAG_STOPS=92.0.1 make_tag 92.0.2 -e 's#test: \["CMD", "curl", [^]]*/healthz/ready"\]#test: ["CMD-SHELL", "exit 1"]#' -e '0,/retries: 30/s//retries: 1/'
if ./install.sh upgrade 92.0.2 >out-chain-ko.txt 2>&1; then rc=0; else rc=$?; fi
t "enchaînement en échec : signalé" test "$rc" != 0
t "enchaînement en échec : arrêt annoncé" grep -q "mise à jour arrêtée en 92.0.1 (installation saine)" out-chain-ko.txt
t "enchaînement en échec : version 92.0.1 conservée" test "$(envv STALMAIL_VERSION)" = 92.0.1
t "enchaînement en échec : HEAD sur v92.0.1" test "$(git rev-parse HEAD)" = "$(git rev-parse 'v92.0.1^{commit}')"
t "enchaînement en échec : santé OK" bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; health_check'
git checkout -q -B e2e-main
cur=92.0.1

# --- étape sans cmd_apply_upgrade (version < 0.4.2) : appliquée par l'orchestrateur ---
TAG_INSTALL_SED='s/^cmd_apply_upgrade\(\)/cmd_ancien_apply()/' make_tag 93.0.1
run out-old-target.txt ./install.sh upgrade 93.0.1
t "cible ancienne : appliquée" test "$(envv STALMAIL_VERSION)" = 93.0.1
t "cible ancienne : santé OK" bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; health_check'
git checkout -q -B e2e-main
cur=93.0.1

# --- étiquette non signée par une clé de confiance : refusée avant toute action ---
make_tag 94.0.1
git tag -f v94.0.1 'v94.0.1^{commit}' >/dev/null # étiquette légère : aucune signature
before=$(nb_archives)
if ./install.sh upgrade 94.0.1 >out-unsigned.txt 2>&1; then rc=0; else rc=$?; fi
t "non signée : refusée" bash -c '[[ $1 != 0 ]] && grep -q "pas signée par une clé de confiance" out-unsigned.txt' _ "$rc"
t "non signée : rien appliqué" test "$(envv STALMAIL_VERSION)" = 93.0.1
t "non signée : aucune sauvegarde" test "$(nb_archives)" = "$before"

# --- restauration réelle (le rollback ci-dessus n'atteint pas les données) ---
run out-backup2.txt ./install.sh backup
archive=$(find backups -maxdepth 1 -name '*.tar.gz' | sort | tail -n 1)
did=$(echo '[["x:Domain/query",{"filter":{"name":"example.test"}},"q"]]' | api | jq -r '.methodResponses[0][1].ids[0]')
echo '[["x:Account/set",{"create":{"b":{"@type":"User","name":"bob","domainId":"'"$did"'","credentials":{"0":{"@type":"Password","secret":"Bob-secret-123"}}}}},"s"]]' | api >/dev/null
t "restauration : compte bob créé avant restauration" test "$(acct_count bob)" = 1
t "restauration : restore_backup réussit" bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; restore_backup "$1"; compose up -d --force-recreate --wait >/dev/null' _ "$archive"
bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; health_check' >/dev/null 2>&1 || true
t "restauration : bob disparu" test "$(acct_count bob)" = 0
t "restauration : alice conservée" test "$(acct_count alice)" = 1
head -c 200 "$archive" >backups/corrompu.tar.gz
t "restauration : archive corrompue refusée (illisible)" bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; ! out=$(restore_backup backups/corrompu.tar.gz 2>&1) || exit 1; grep -q illisible <<<"$out"'
t "restauration : volumes intacts après archive corrompue (alice)" test "$(acct_count alice)" = 1
rm -f backups/corrompu.tar.gz

# --- restore d'une archive écrite par une autre version (92.0.1, ancêtre de HEAD) : bascule de version, image reconstruite ---
old92=$(for f in backups/*.tar.gz; do if tar xzf "$f" -O env | grep -qx "STALMAIL_VERSION='92.0.1'"; then echo "$f"; fi; done | sort | tail -n 1)
t "restore autre version : archive de la 92.0.1 trouvée" test -n "$old92"
t "restore autre version : image stalmail-web:92.0.1 supprimée avant" bash -c '! docker image inspect stalmail-web:92.0.1 >/dev/null 2>&1'
archive_as "$old92" "$TMPDIR/non-ancetre.tar.gz" 91.0.1 # v91.0.1 : branche voisine, jamais installée sur cette lignée
before=$(nb_archives)
if ./install.sh restore "$TMPDIR/non-ancetre.tar.gz" >out-restore-anc.txt 2>&1; then rc=0; else rc=$?; fi
t "restore non ancêtre : refusé" bash -c '[[ $1 != 0 ]] && grep -q "pas une version antérieure" out-restore-anc.txt' _ "$rc"
t "restore non ancêtre : aucune sauvegarde" test "$(nb_archives)" = "$before"
if ./install.sh restore "$old92" >out-restore-92.txt 2>&1; then rc=0; else rc=$?; cat out-restore-92.txt; fi
t "restore autre version : réussi" test "$rc" = 0
t "restore autre version : VERSION du dépôt = 92.0.1" test "$(cat VERSION)" = 92.0.1
t "restore autre version : HEAD sur v92.0.1" test "$(git rev-parse HEAD)" = "$(git rev-parse 'v92.0.1^{commit}')"
t "restore autre version : STALMAIL_VERSION=92.0.1" test "$(envv STALMAIL_VERSION)" = 92.0.1
t "restore autre version : webmail en stalmail-web:92.0.1 (reconstruite)" test "$(webmail_image)" = stalmail-web:92.0.1
t "restore autre version : alice présente" test "$(acct_count alice)" = 1
t "restore autre version : santé OK" healthy
t "restore autre version : retour à la dernière version annoncé" grep -q "upgrade latest" out-restore-92.txt

echo "# $PASS ok, $FAIL échec(s)"
((FAIL == 0))
