#!/usr/bin/env bash
# Tests navigateur (Playwright) contre une vraie installation en mode localhost, dans une copie du dépôt.
# Détruit le projet compose « stalmail-webe2e ». Ports utilisés : 25, 80, 465, 993, 4190, 8443, 10443, 18080.
# Webmail sur 10443 (WEBMAIL_PORT, mode « autre port » du produit) : certains runners GitHub ont un service sur 127.0.0.2:443.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
W=$(mktemp -d)
export COMPOSE_PROJECT_NAME=stalmail-webe2e
export WEBMAIL_PORT=10443 MAIL_HOSTNAME=localhost MAIL_DOMAIN=example.test ADMIN_EMAIL=alice@example.test STALMAIL_ASSUME_YES=1
# Fausse commande crontab : les tests ne doivent jamais toucher la crontab réelle de l'utilisateur.
CRON_DIR=$(mktemp -d)
# shellcheck disable=SC2016 # script écrit tel quel
printf '#!/usr/bin/env bash\nf=%s/crontab.txt\nif [[ ${1:-} == -l ]]; then cat "$f" 2>/dev/null || { echo "no crontab for test" >&2; exit 1; }; else cat >"$f"; fi\n' "$CRON_DIR" >"$CRON_DIR/crontab"
chmod +x "$CRON_DIR/crontab"
export STALMAIL_CRONTAB=$CRON_DIR/crontab
TOTP_SECRET=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ # 160 bits : Stalwart refuse les secrets < 128 bits
cleanup() { (cd "$W" && docker compose -p "$COMPOSE_PROJECT_NAME" down -v --remove-orphans >/dev/null 2>&1) || true; rm -rf "$W" "$CRON_DIR"; }
trap cleanup EXIT

cp -a "$ROOT/." "$W/"
cd "$W"
rm -rf .env .bootstrap-response.json backups
docker compose -p "$COMPOSE_PROJECT_NAME" down -v >/dev/null 2>&1 || true
./install.sh >"$W/install.log" 2>&1 || { cat "$W/install.log"; exit 1; }

# Compte « totp » avec 2FA, créé par l'API d'administration (secrets via l'environnement de jq).
bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; API_AUTH=$STALWART_ADMIN
  did=$(jq -cn --arg n "$MAIL_DOMAIN" "[[\"x:Domain/query\",{filter:{name:\$n}},\"q\"]]" | stalwart_api | jq -r ".methodResponses[0][1].ids[0]")
  D=$did O="otpauth://totp/stalmail:totp@example.test?secret='"$TOTP_SECRET"'&issuer=stalmail&algorithm=SHA1&digits=6&period=30" \
    jq -cn "[[\"x:Account/set\",{create:{t:{\"@type\":\"User\",name:\"totp\",domainId:env.D,
      credentials:{\"0\":{\"@type\":\"Password\",secret:\"totp-e2e-password\",otpUrl:env.O}}}}},\"c\"]]" | stalwart_api >/dev/null'

# Compte « perf » du protocole de performance (spec §8.3) : courrier de masse, isolé des autres scénarios.
bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; API_AUTH=$STALWART_ADMIN
  did=$(jq -cn --arg n "$MAIL_DOMAIN" "[[\"x:Domain/query\",{filter:{name:\$n}},\"q\"]]" | stalwart_api | jq -r ".methodResponses[0][1].ids[0]")
  D=$did jq -cn "[[\"x:Account/set\",{create:{p:{\"@type\":\"User\",name:\"perf\",domainId:env.D,
      credentials:{\"0\":{\"@type\":\"Password\",secret:\"perf-e2e-password\"}}}}},\"c\"]]" | stalwart_api | jq -e ".methodResponses[0][1].created.p.id" >/dev/null'

# Compte « bob » : second utilisateur local (invitations entre comptes de l'agenda).
bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; API_AUTH=$STALWART_ADMIN
  did=$(jq -cn --arg n "$MAIL_DOMAIN" "[[\"x:Domain/query\",{filter:{name:\$n}},\"q\"]]" | stalwart_api | jq -r ".methodResponses[0][1].ids[0]")
  D=$did jq -cn "[[\"x:Account/set\",{create:{b:{\"@type\":\"User\",name:\"bob\",domainId:env.D,
      credentials:{\"0\":{\"@type\":\"Password\",secret:\"bob-e2e-password\"}}}}},\"c\"]]" | stalwart_api | jq -e ".methodResponses[0][1].created.b.id" >/dev/null'

# Compte de groupe « equipe » dont alice est membre : boîte partagée du sélecteur de comptes (plan 4c).
bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; API_AUTH=$STALWART_ADMIN
  did=$(jq -cn --arg n "$MAIL_DOMAIN" "[[\"x:Domain/query\",{filter:{name:\$n}},\"q\"]]" | stalwart_api | jq -r ".methodResponses[0][1].ids[0]")
  gid=$(D=$did jq -cn "[[\"x:Account/set\",{create:{g:{\"@type\":\"Group\",name:\"equipe\",domainId:env.D,roles:{\"@type\":\"Default\"},permissions:{\"@type\":\"Inherit\"},quotas:{},aliases:{}}}},\"c\"]]" \
    | stalwart_api | jq -r ".methodResponses[0][1].created.g.id")
  aid=$(jq -cn "[[\"x:Account/query\",{filter:{name:\"alice\"}},\"q\"]]" | stalwart_api | jq -r ".methodResponses[0][1].ids[0]")
  A=$aid G=$gid jq -cn "[[\"x:Account/set\",{update:{(env.A):{memberGroupIds:{(env.G):true}}}},\"u\"]]" | stalwart_api | jq -e ".methodResponses[0][1].updated" >/dev/null'

# La suite dépasse 25 messages par heure d'example.test vers alice : limite par défaut de Stalwart désactivée pour
# l'installation de test seulement (prise en compte au redémarrage). Le produit garde la valeur par défaut.
bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; API_AUTH=$STALWART_ADMIN
  q="[[\"x:MtaInboundThrottle/query\",{},\"q\"],[\"x:MtaInboundThrottle/get\",{\"#ids\":{\"resultOf\":\"q\",\"name\":\"x:MtaInboundThrottle/query\",\"path\":\"/ids\"}},\"g\"]]"
  tid=$(echo "$q" | stalwart_api | jq -r ".methodResponses[1][1].list[] | select(.key.senderDomain and .key.rcpt) | .id")
  T=$tid jq -cn "[[\"x:MtaInboundThrottle/set\",{update:{(env.T):{enable:false}}},\"s\"]]" | stalwart_api | jq -e ".methodResponses[0][1].updated" >/dev/null'
# Chaque test se connecte (/api/auth, /auth/token : requêtes anonymes), tous depuis la même IP : la limite anonyme par IP
# de Stalwart (x:Http.rateLimitAnonymous, 100 par minute) renverrait des 429. De même, la suite enchaîne pour alice
# webmail et vérifications JMAP (Basic, deux requêtes par appel) : plus de 1000 requêtes par minute autour de
# filters.spec, limite par compte (x:Http.rateLimitAuthenticated) → 429 au webmail des tests suivants.
# Les deux relevées pour l'installation de test seulement ; le produit garde les valeurs par défaut.
bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; API_AUTH=$STALWART_ADMIN
  R=$(jq -cn "[[\"x:Http/get\",{ids:[\"singleton\"]},\"g\"]]" | stalwart_api | jq -ce ".methodResponses[0][1].list[0] | {rateLimitAnonymous, rateLimitAuthenticated}") \
    jq -cn "[[\"x:Http/set\",{update:{singleton:(env.R | fromjson | map_values(.count = 100000))}},\"s\"]]" \
    | stalwart_api | jq -e ".methodResponses[0][1].updated" >/dev/null'
docker compose -p "$COMPOSE_PROJECT_NAME" up -d --force-recreate --wait stalwart >/dev/null # restart n'attend pas la santé
E2E_ALICE_PASSWORD=$(bash -c 'source ./install.sh; env_get ADMIN_EMAIL_PASSWORD')
export E2E_BASE_URL=https://localhost:$WEBMAIL_PORT E2E_INSTALL_DIR=$W E2E_ALICE_EMAIL=alice@example.test E2E_ALICE_PASSWORD
export E2E_TOTP_EMAIL=totp@example.test E2E_TOTP_PASSWORD=totp-e2e-password E2E_TOTP_SECRET=$TOTP_SECRET
export E2E_PERF_EMAIL=perf@example.test E2E_PERF_PASSWORD=perf-e2e-password
export E2E_BOB_EMAIL=bob@example.test E2E_BOB_PASSWORD=bob-e2e-password
E2E_API_URL="http://127.0.0.1:$(bash -c 'source ./install.sh; env_get STALWART_API_PORT')"
export E2E_API_URL
cd "$ROOT/web"
npx playwright test "$@"
