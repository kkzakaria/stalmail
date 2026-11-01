#!/usr/bin/env bash
# Vérifie que l'empreinte épinglée de Stalwart est bien celle de son étiquette (sur Docker Hub), et que
# compose.dev.yml épingle la même image que docker-compose.yml. Une PR qui ne changerait que l'étiquette
# ferait sinon tourner l'ancienne image en silence. Étiquettes flottantes (alpine:3.22…) non vérifiées : leur
# empreinte avance légitimement.
set -euo pipefail
cd "$(dirname "$0")/.."
pin=$(grep -oE 'stalwartlabs/stalwart:v[^ ]+' docker-compose.yml | head -n 1)
dev=$(grep -oE 'stalwartlabs/stalwart:v[^ ]+' compose.dev.yml | head -n 1)
[[ $pin == "$dev" ]] || { echo "compose.dev.yml ($dev) diffère de docker-compose.yml ($pin)" >&2; exit 1; }
want=${pin#*@}
got=$(docker buildx imagetools inspect "${pin%@*}" --format '{{.Manifest.Digest}}')
[[ $got == "$want" ]] || { echo "${pin%@*} a l'empreinte $got sur Docker Hub, pas $want" >&2; exit 1; }
echo "ok - ${pin%@*} épinglé sur $want"
