#!/usr/bin/env bash
# Stalwart local pour « npm run dev » : alice (mot de passe), totp (mot de passe + TOTP),
# client OAuth stalmail-web autorisé pour http://localhost:5173. Idempotent.
# Usage : ./scripts/dev-stalwart.sh   (puis : cd web && npm run dev)
set -euo pipefail
cd "$(dirname "$0")/.."
URL=http://127.0.0.1:8080
ADMIN=admin:devpassword # admin de secours de compose.dev.yml (DEV UNIQUEMENT)
TOTP_SECRET=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ # 160 bits : Stalwart refuse les secrets < 128 bits

netrc=$(mktemp); trap 'rm -f "$netrc"' EXIT
printf 'machine 127.0.0.1 login %s password %s\n' "${ADMIN%%:*}" "${ADMIN#*:}" >"$netrc"
api() { jq -c '{using: ["urn:ietf:params:jmap:core", "urn:stalwart:jmap"], methodCalls: .}' \
  | curl -fsS --netrc-file "$netrc" -H 'Content-Type: application/json' --data @- "$URL/jmap/"; }
# api, puis arrêt si l'écriture est refusée (erreur de méthode, notCreated/notUpdated : mot de passe trop faible pour Stalwart 1.0…).
api_set() {
  local resp
  resp=$(api)
  jq -e '.methodResponses[0] | .[0] != "error" and ((.[1].notCreated // {}) + (.[1].notUpdated // {})) == {}' <<<"$resp" >/dev/null \
    || { echo "Erreur : $1 refusé par Stalwart : $(jq -c '.methodResponses[0][1] | .notCreated // .notUpdated // .' <<<"$resp")" >&2; exit 1; }
}

docker compose -f compose.dev.yml up -d --wait >/dev/null
if api <<<'[["x:Domain/query",{},"q"]]' | jq -e '.methodResponses[0][0] == "error"' >/dev/null; then
  api <<<'[["x:Bootstrap/set",{"update":{"singleton":{"defaultHostname":"mail.example.test","defaultDomain":"example.test","requestTlsCertificate":false}}},"b"]]' >/dev/null
  docker compose -f compose.dev.yml up -d --force-recreate --wait >/dev/null
fi
did=$(api <<<'[["x:Domain/query",{"filter":{"name":"example.test"}},"q"]]' | jq -r '.methodResponses[0][1].ids[0]')

ensure_user() { # nom mot_de_passe [otpauth]
  if [[ $(jq -cn --arg n "$1" '[["x:Account/query",{filter:{name:$n}},"q"]]' | api | jq '.methodResponses[0][1].ids | length') == 0 ]]; then
    N=$1 P=$2 O=${3:-} D=$did jq -cn '[["x:Account/set",{create:{a:{"@type":"User",name:env.N,domainId:env.D,
      credentials:{"0":({"@type":"Password",secret:env.P} + (if env.O == "" then {} else {otpUrl:env.O} end))}}}},"c"]]' | api_set "compte $1"
  fi
}
ensure_user alice alice-dev-password
ensure_user totp totp-dev-password "otpauth://totp/stalmail:totp@example.test?secret=$TOTP_SECRET&issuer=stalmail&algorithm=SHA1&digits=6&period=30"

cid=$(api <<<'[["x:OAuthClient/query",{"filter":{"clientId":"stalmail-web"}},"q"]]' | jq -r '.methodResponses[0][1].ids[0] // empty')
uris='{"http://localhost:5173":true,"https://mail.example.test":true}'
scopes='{"mail":true,"contacts":true,"calendars":true}' # Stalwart 1.0 : sans scopes, jetons sans accès JMAP
if [[ -z $cid ]]; then
  jq -cn --argjson u "$uris" --argjson s "$scopes" '[["x:OAuthClient/set",{create:{c:{clientId:"stalmail-web",redirectUris:$u,contacts:{},scopes:$s}}},"c"]]' | api_set "client OAuth"
else
  jq -cn --arg i "$cid" --argjson u "$uris" --argjson s "$scopes" '[["x:OAuthClient/set",{update:{($i):{redirectUris:$u,scopes:$s}}},"u"]]' | api_set "client OAuth"
fi
echo "Stalwart de dev prêt : alice@example.test / alice-dev-password ; totp@example.test / totp-dev-password (secret TOTP $TOTP_SECRET)"
