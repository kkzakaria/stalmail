#!/usr/bin/env bash
# Spike jetable : amène un Stalwart neuf à l'état stalmail, de façon idempotente.
set -euo pipefail
cd "$(dirname "$0")"; source lib.sh
DOMAIN=${MAIL_DOMAIN:-example.test}
HOST=${MAIL_HOSTNAME:-mail.example.test}
USER_LOCAL=${ADMIN_LOCAL:-alice}
USER_PASS=${ALICE_PASS:-alice-dev-password}
COMPOSE=${COMPOSE:-docker compose -f ../compose.dev.yml}

first() { jq -r '.methodResponses[0][1].ids[0] // empty'; }

# 0. Mode bootstrap : un Stalwart neuf n'accepte que x:Bootstrap.
if api '[["x:Domain/query",{},"q"]]' 2>/dev/null | jq -e '.methodResponses[0][0]=="error"' >/dev/null \
   || ! api '[["x:Domain/query",{},"q"]]' >/dev/null 2>&1; then
  api "[[\"x:Bootstrap/set\",{\"update\":{\"singleton\":{\"serverHostname\":\"$HOST\",\"defaultDomain\":\"$DOMAIN\",\"requestTlsCertificate\":false}}},\"s\"]]" \
    | jq -c '.methodResponses[0][1].updated.singleton | {username}'
  $COMPOSE up -d --force-recreate stalwart >/dev/null 2>&1   # restart ne relit pas l'environnement
  for _ in $(seq 30); do api '[["x:Domain/query",{},"q"]]' >/dev/null 2>&1 && break; sleep 2; done
  echo "Bootstrap done"
else
  echo "Bootstrap exists"
fi

# ensure <Objet> <filtre JSON> <objet à créer JSON> → "exists <id>" | "created <id>"
ensure() {
  local obj=$1 filter=$2 create=$3 id
  id=$(api "[[\"x:$obj/query\",{\"filter\":$filter},\"q\"]]" | first)
  if [[ -n "$id" ]]; then echo "$obj exists $id"; REPLY_ID=$id; return; fi
  id=$(api "[[\"x:$obj/set\",{\"create\":{\"n\":$create}},\"s\"]]" \
    | jq -r '.methodResponses[0][1].created.n.id // empty')
  [[ -n "$id" ]] || { echo "$obj create failed" >&2; exit 1; }
  echo "$obj created $id"; REPLY_ID=$id
}

ensure Domain "{\"name\":\"$DOMAIN\"}" "{\"name\":\"$DOMAIN\"}"
DOMAIN_ID=$REPLY_ID
ensure Account "{\"name\":\"$USER_LOCAL\"}" \
  "{\"@type\":\"User\",\"name\":\"$USER_LOCAL\",\"domainId\":\"$DOMAIN_ID\",
    \"credentials\":{\"0\":{\"@type\":\"Password\",\"secret\":\"$USER_PASS\"}},
    \"aliases\":{\"0\":{\"name\":\"postmaster\",\"domainId\":\"$DOMAIN_ID\"},\"1\":{\"name\":\"abuse\",\"domainId\":\"$DOMAIN_ID\"}}}"
ensure OAuthClient "{\"clientId\":\"stalmail-web\"}" \
  "{\"clientId\":\"stalmail-web\",\"redirectUris\":{\"https://$HOST\":true},\"contacts\":{}}"
