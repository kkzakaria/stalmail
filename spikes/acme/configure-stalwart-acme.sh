#!/usr/bin/env bash
# Spike jetable : bootstrap du Stalwart du spike ACME, puis certificat automatique via Pebble (HTTP-01).
set -euo pipefail
cd "$(dirname "$0")/.."; export STALWART_URL=http://127.0.0.1:18080
export COMPOSE="docker compose -f acme/compose.yml"
MAIL_DOMAIN=example.test MAIL_HOSTNAME=mail.example.test bash bootstrap.sh
source lib.sh
PID=$(api '[["x:AcmeProvider/set",{"create":{"a":{
  "directory":"https://pebble:14000/dir",
  "challengeType":"Http01",
  "contact":{"mailto:spike@example.test":true}
}}},"s"]]' | jq -r '.methodResponses[0][1] | .created.a.id // (.notCreated|tostring)')
echo "AcmeProvider $PID"
DID=$(api '[["x:Domain/query",{"filter":{"name":"example.test"}},"q"]]' | jq -r '.methodResponses[0][1].ids[0]')
api "[[\"x:Domain/set\",{\"update\":{\"$DID\":{\"certificateManagement\":{\"@type\":\"Automatic\",\"acmeProviderId\":\"$PID\",\"subjectAlternativeNames\":{\"mail.example.test\":true}}}}},\"s\"]]" \
  | jq -c '.methodResponses[0][1] | {updated, notUpdated}'
