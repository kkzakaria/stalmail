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

docker compose -f compose.dev.yml up -d --wait >/dev/null
if api <<<'[["x:Domain/query",{},"q"]]' | jq -e '.methodResponses[0][0] == "error"' >/dev/null; then
  api <<<'[["x:Bootstrap/set",{"update":{"singleton":{"serverHostname":"mail.example.test","defaultDomain":"example.test","requestTlsCertificate":false}}},"b"]]' >/dev/null
  docker compose -f compose.dev.yml up -d --force-recreate --wait >/dev/null
fi
did=$(api <<<'[["x:Domain/query",{"filter":{"name":"example.test"}},"q"]]' | jq -r '.methodResponses[0][1].ids[0]')

ensure_user() { # nom mot_de_passe [otpauth]
  if [[ $(jq -cn --arg n "$1" '[["x:Account/query",{filter:{name:$n}},"q"]]' | api | jq '.methodResponses[0][1].ids | length') == 0 ]]; then
    N=$1 P=$2 O=${3:-} D=$did jq -cn '[["x:Account/set",{create:{a:{"@type":"User",name:env.N,domainId:env.D,
      credentials:{"0":({"@type":"Password",secret:env.P} + (if env.O == "" then {} else {otpAuth:env.O} end))}}}},"c"]]' | api >/dev/null
  fi
}
ensure_user alice alice-dev-password
ensure_user totp totp-dev-password "otpauth://totp/stalmail:totp@example.test?secret=$TOTP_SECRET&issuer=stalmail&algorithm=SHA1&digits=6&period=30"

cid=$(api <<<'[["x:OAuthClient/query",{"filter":{"clientId":"stalmail-web"}},"q"]]' | jq -r '.methodResponses[0][1].ids[0] // empty')
uris='{"http://localhost:5173":true,"https://mail.example.test":true}'
if [[ -z $cid ]]; then
  jq -cn --argjson u "$uris" '[["x:OAuthClient/set",{create:{c:{clientId:"stalmail-web",redirectUris:$u,contacts:{}}}},"c"]]' | api >/dev/null
else
  jq -cn --arg i "$cid" --argjson u "$uris" '[["x:OAuthClient/set",{update:{($i):{redirectUris:$u}}},"u"]]' | api >/dev/null
fi
echo "Stalwart de dev prêt : alice@example.test / alice-dev-password ; totp@example.test / totp-dev-password (secret TOTP $TOTP_SECRET)"
