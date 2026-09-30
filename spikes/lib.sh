#!/usr/bin/env bash
# Helper jetable pour l'API d'administration Stalwart (spikes uniquement).
set -euo pipefail
: "${STALWART_URL:=http://127.0.0.1:8080}"
: "${STALWART_RECOVERY_ADMIN:=admin:devpassword}"

# api '<methodCalls JSON array>'  → réponse JSON complète sur stdout
api() {
  local body resp code
  body=$(jq -cn --argjson calls "$1" \
    '{using:["urn:ietf:params:jmap:core","urn:stalwart:jmap"], methodCalls:$calls}')
  resp=$(curl -sS -w '\n%{http_code}' -u "$STALWART_RECOVERY_ADMIN" \
    -H 'Content-Type: application/json' -d "$body" "$STALWART_URL/jmap/")
  code=${resp##*$'\n'}; resp=${resp%$'\n'*}
  echo "$resp"
  [[ "$code" == 200 ]] || { echo "HTTP $code" >&2; return 1; }
  ! jq -e '.methodResponses[] | select(.[0]=="error")' <<<"$resp" >/dev/null
}
