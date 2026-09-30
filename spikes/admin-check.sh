#!/usr/bin/env bash
# Spike jetable : prouve la séquence de la spec §4.5.5 sur une instance de dev NEUVE.
# ⚠️ Détruit les volumes de compose.dev.yml, puis restaure l'état de dev (bootstrap.sh).
set -euo pipefail
cd "$(dirname "$0")/.."
C="docker compose -f compose.dev.yml"
URL=http://127.0.0.1:8080
OUT=spikes/out; mkdir -p "$OUT"; CRED="$OUT/admin.cred"
wait_ok() { timeout 90 bash -c "until curl -s -o /dev/null -u '$1' $URL/jmap/session; do sleep 2; done"; }
code() { curl -s -o /dev/null -w '%{http_code}' -u "$1" "$URL/jmap/session"; }

$C down -v >/dev/null 2>&1
$C up -d >/dev/null 2>&1
wait_ok admin:devpassword

# 1. Bootstrap : on capture le secret renvoyé (écrit avant toute autre étape).
source spikes/lib.sh
api '[["x:Bootstrap/set",{"update":{"singleton":{"serverHostname":"mail.example.test","defaultDomain":"example.test","requestTlsCertificate":false}}},"s"]]' \
  | jq -r '.methodResponses[0][1].updated.singleton | "\(.username):\(.secret)"' > "$CRED.tmp"
chmod 600 "$CRED.tmp" && mv "$CRED.tmp" "$CRED"
ADMIN=$(cat "$CRED")

# 2-3. Admin de secours vidé, conteneur RECRÉÉ (restart ne relit pas l'environnement).
STALWART_RECOVERY_ADMIN= $C up -d --force-recreate >/dev/null 2>&1
wait_ok "$ADMIN"
EMPTY=$($C exec -T stalwart printenv STALWART_RECOVERY_ADMIN || true)

# 4. Contrôles.
P=$(code "$ADMIN"); R=$(code admin:devpassword)
echo "recovery env in container: '${EMPTY}'"
echo "permanent admin ${ADMIN%%:*}: $P"
echo "recovery admin admin:devpassword: $R"
[[ -z "$EMPTY" && "$P" == 200 && "$R" == 401 ]] && echo "admin-check OK" || { echo "admin-check FAILED"; exit 1; }

# Restaure l'instance de dev (admin de secours par défaut + compte alice).
$C up -d --force-recreate >/dev/null 2>&1
wait_ok admin:devpassword
bash spikes/bootstrap.sh >/dev/null
