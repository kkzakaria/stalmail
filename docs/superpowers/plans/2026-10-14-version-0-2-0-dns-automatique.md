# DNS automatique (0.2.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `./install.sh dns` active la publication DNS automatique de Stalwart (DKIM, SRV, SPF/DMARC sous conditions) avec un serveur DNS créé dans l'admin, arme la rotation DKIM, et `./install.sh status` en rend compte.

**Architecture:** tout vit dans `install.sh` (fichier unique, comme aujourd'hui), dans une nouvelle section « DNS automatique » placée juste avant « Sauvegarde, restauration, mise à jour ». Fonctions pures (décisions, analyse de sortie) testées par `tests/unit.sh` ; fonctions qui parlent à Stalwart ou au DNS testées par `tests/e2e-install.sh` contre un BIND local mis à jour en RFC 2136/TSIG.

**Tech Stack:** bash, jq, curl, docker (busybox `nslookup` de l'image `$ALPINE` déjà épinglée), API JMAP d'administration de Stalwart v0.16.24, BIND 9.20 (tests seulement).

**Spec:** `docs/superpowers/specs/2026-10-13-dns-automatique-design.md` (rév. 2). Résultats des vérifications en direct (§10 de la spec) : résumés ci-dessous dans « Faits vérifiés » ; ne pas les re-vérifier.

## Global Constraints

- Publiés au plus : `dkim`, `spf`, `dmarc`, `srv`. Jamais `mx`, `caa`, `tlsa`, `mtaSts`, `tlsRpt`, `autoConfig`, `autoConfigLegacy`, `autoDiscover`.
- SPF ou DMARC présent et différent : gardé sauf « oui » explicite dans un terminal. Sans terminal → gardé. `STALMAIL_ASSUME_YES` ne répond **jamais** à « Remplacer ? », seulement à la confirmation finale.
- DMARC publié seulement si SPF l'est.
- Un seul `x:DnsServer` ; plusieurs → erreur.
- Rotation DKIM : `nextTransitionAt` = maintenant + 90 jours, **jamais maintenant** (collision de sélecteurs le même jour, constatée en direct).
- Aucun secret en argument, à l'écran ou dans un fichier ; install.sh ne lit jamais les identifiants du fournisseur.
- Messages en français, style d'install.sh (`info`, `warn` → « Attention : … », `die` → « Erreur : … »).
- Commits signés (signature SSH globale, jamais `--no-gpg-sign`), message terminé par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- ShellCheck propre : `shellcheck install.sh tests/*.sh scripts/*.sh`.
- Ne jamais toucher aux conteneurs `interesting_pike`, `twenty-*`, ni `stalmail-stalwart-1` (production locale de l'utilisateur).

## Faits vérifiés (Stalwart v0.16.24, en direct le 2026-10-14)

- `x:DnsServer` RFC 2136 : `{"@type":"Tsig","description":…,"host":"<IP seulement>","port":53,"keyName":"stalwart.","key":{"@type":"Value","secret":"<base64>"},"protocol":"tcp","tsigAlgorithm":"hmac-sha256"}`. Un secret base64 faux est accepté à la création et n'échoue qu'à l'exécution.
- `x:Domain/set update {dnsManagement:{"@type":"Automatic","dnsServerId":…,"publishRecords":{…}}}` depuis Manual crée aussitôt une tâche `DnsManagement` (visible dans la même requête), exécutée en ~80 ms ; succès = la tâche disparaît.
- `x:Task/query` : filtres `{"@type":"DnsManagement"}` et `{"status":"Failed"}` fonctionnent (combinables) ; pas de filtre par domaine (filtrer `domainId` côté client).
- Tâche en échec : `status = {"@type":"Failed","failedAt":…,"failedAttemptNumber":0,"failureReason":"…"}`, immédiate (mauvais secret) ou ~30 s (serveur injoignable), persistante ; `x:Task/set destroy` fonctionne.
- `x:Task/set create {"@type":"DnsManagement","domainId":…,"updateRecords":{…}}` et `{"@type":"DkimManagement","domainId":…}` sans `status` : acceptés, id dans `created.<clé>.id`, exécutés tout de suite.
- `x:DkimSignature/get` : `selector`, `stage` (minuscules : `active`, `retiring`, `retired`, `pending`), `nextTransitionAt` (`null` ou `"2027-01-12T10:00:00Z"`), `domainId`. `update nextTransitionAt` accepte `YYYY-MM-DDTHH:MM:SSZ` (pas une date seule) ; le PATCH seul ne programme rien : il faut une tâche `DkimManagement` ; avec une échéance future elle ne change aucune clé et en programme une autre à l'échéance.
- Seules les clés `active` signent.
- RFC 2136 : la fusion des TXT marche (`google-site-verification` conservé, `v=spf1` différent remplacé) ; MX intact si `mx` absent de `publishRecords`.
- busybox `nslookup -type=T -port=P <nom> <ip>` : 3 lignes d'en-tête, puis `nom<TAB>text = "…"` (TXT), `nom<TAB>mail exchanger = 10 hôte` (MX), `nom<TAB>nameserver = hôte` (NS). NXDOMAIN : `** server can't find …: NXDOMAIN`, code 1. Pas de données : sortie vide, code 0. Ne montre que les 255 premiers octets d'un TXT multi-chaînes (sans gêne ici : SPF/DMARC courts ; un SPF > 255 octets apparaît « différent » → gardé, sûr).
- Admin : Settings › Network › DNS › DNS Providers ; tâches : Management › Tasks.

## Review Focus

1. Serveur DNS faisant autorité injoignable → `dns` s'arrête sans rien écrire (domaine toujours Manual). Test e2e Task 2.
2. MX multiples dont le nôtre, avec ou sans point final → prérequis accepté ; MX ailleurs → refus. Test unitaire Task 1 (`mx_includes`).
3. SPF identique à l'apex mais différent sur le nom d'hôte → question (gardé sans terminal). Test unitaire Task 1.
4. `_dmarc` inexistant (NXDOMAIN) → lu comme absent, pas comme erreur. Test e2e Task 2.
5. Relance après un échec puis correction → succès et l'ancien échec effacé (sinon `status` crie pour toujours). Test e2e Task 2.

---

## Fichiers

- Modify: `install.sh` — nouvelle section « DNS automatique » (avant `# ---------- Sauvegarde, restauration, mise à jour ----------`), `cmd_status`, `print_dns`, `main`.
- Modify: `tests/unit.sh` — tests des fonctions pures.
- Modify: `tests/e2e-install.sh` — banc BIND + scénario `dns` + `status`.
- Modify: `README.md`, `CHANGELOG.md`.

---

### Task 1: Fonctions pures de décision et d'analyse

**Files:**
- Modify: `install.sh` (nouvelle section, avant `# ---------- Sauvegarde, restauration, mise à jour ----------`)
- Test: `tests/unit.sh` (avant la ligne finale `echo "# $PASS ok, $FAIL échec(s)"`)

**Interfaces:**
- Produces:
  - `nslookup_values` : stdin = sortie busybox nslookup → stdout une valeur par ligne (TXT sans guillemets ; MX `10 hôte` ; NS `hôte`).
  - `txt_of_family <famille>` : stdin = valeurs TXT → celles qui commencent par `v=<famille>` (insensible à la casse), ex. `spf1`, `DMARC1`.
  - `record_state <actuel> <attendu>` → `absent` | `same` | `different` (espaces normalisés).
  - `mx_includes <hôte>` : stdin = valeurs MX → code 0 si l'un des MX est `<hôte>` (point final ignoré).
  - `yes_no <question>` → 0 si « o/y » tapé dans un terminal ; 1 sinon (sans terminal : 1, quel que soit `STALMAIL_ASSUME_YES`).
  - `dns_decide <libellé> <actuel1> <attendu1> [<actuel2> <attendu2>]` → stdout `publish` | `keep` ; paires sans attendu ignorées ; question sur stderr seulement si une paire est `different`.
  - `dns_publish_list <spf> <dmarc>` (`publish`|`keep`) → JSON compact `publishRecords`.

- [ ] **Step 1: Écrire les tests (rouge)**

Ajouter dans `tests/unit.sh`, avant `echo "# $PASS ok, $FAIL échec(s)"` :

```bash
# DNS automatique : analyse busybox nslookup (spec 2026-10-13 §6)
ns_txt=$'Server:\t\t172.31.253.53\nAddress:\t172.31.253.53:53\n\nexample.test\ttext = "v=spf1 include:_spf.google.com ~all"\nexample.test\ttext = "google-site-verification=abc"\n'
t "nslookup_values : TXT sans guillemets" eq "$(nslookup_values <<<"$ns_txt")" $'v=spf1 include:_spf.google.com ~all\ngoogle-site-verification=abc'
t "nslookup_values : MX" eq "$(nslookup_values <<<$'Server:\t\t1.2.3.4\nAddress:\t1.2.3.4:53\n\nexample.test\tmail exchanger = 10 mail.example.test\n')" "10 mail.example.test"
t "nslookup_values : NXDOMAIN → rien" eq "$(nslookup_values <<<$'Server:\t\t1.2.3.4\nAddress:\t1.2.3.4:53\n\n** server can\'t find nope.example.test: NXDOMAIN\n')" ""
t "txt_of_family : SPF parmi d'autres TXT" eq "$(printf '%s\n' google-site-verification=abc 'v=spf1 mx -all' | txt_of_family spf1)" "v=spf1 mx -all"
t "txt_of_family : DMARC, casse ignorée" eq "$(echo 'V=dmarc1; p=none' | txt_of_family DMARC1)" "V=dmarc1; p=none"
t "txt_of_family : spf10 n'est pas spf1" eq "$(echo 'v=spf10 x' | txt_of_family spf1)" ""
t "record_state : absent" eq "$(record_state "" "v=spf1 mx -all")" absent
t "record_state : identique (espaces)" eq "$(record_state "v=spf1  mx -all" "v=spf1 mx -all")" same
t "record_state : différent" eq "$(record_state "v=spf1 include:x ~all" "v=spf1 mx -all")" different
t "record_state : deux SPF = différent" eq "$(record_state $'v=spf1 mx -all\nv=spf1 a -all' "v=spf1 mx -all")" different
# Review Focus 2 : MX multiples, point final
t "mx_includes : le nôtre parmi plusieurs" bash -c 'source "$1"; printf "%s\n" "10 mx.ailleurs.fr." "20 mail.ex.fr." | mx_includes mail.ex.fr' _ "$ROOT/install.sh"
t "mx_includes : ailleurs → refus" bash -c 'source "$1"; ! printf "%s\n" "10 mx.ailleurs.fr" | mx_includes mail.ex.fr' _ "$ROOT/install.sh"
t "mx_includes : absent → refus" bash -c 'source "$1"; ! printf "" | mx_includes mail.ex.fr' _ "$ROOT/install.sh"
t "dns_decide : absent → publish" eq "$(dns_decide SPF "" "v=spf1 mx -all" </dev/null)" publish
t "dns_decide : identique → publish" eq "$(dns_decide SPF "v=spf1 mx -all" "v=spf1 mx -all" </dev/null)" publish
t "dns_decide : différent sans terminal → keep" eq "$(dns_decide SPF "v=spf1 include:x ~all" "v=spf1 mx -all" </dev/null 2>/dev/null)" keep
t "dns_decide : STALMAIL_ASSUME_YES ne remplace pas" eq "$(STALMAIL_ASSUME_YES=1 dns_decide SPF "v=spf1 include:x ~all" "v=spf1 mx -all" </dev/null 2>/dev/null)" keep
# Review Focus 3 : apex identique, nom d'hôte différent
t "dns_decide : 2e paire différente → keep" eq "$(dns_decide SPF "v=spf1 mx -all" "v=spf1 mx -all" "v=spf1 ~all" "v=spf1 a -all" </dev/null 2>/dev/null)" keep
t "dns_decide : paire sans attendu ignorée" eq "$(dns_decide SPF "" "v=spf1 mx -all" "v=spf1 x" "" </dev/null)" publish
t "dns_decide : montre l'actuel et le futur" bash -c 'source "$1"; dns_decide SPF "v=spf1 include:x ~all" "v=spf1 mx -all" </dev/null 2>&1 >/dev/null | grep -qF "v=spf1 include:x ~all"' _ "$ROOT/install.sh"
t "dns_publish_list : tout" eq "$(dns_publish_list publish publish)" '{"dkim":true,"srv":true,"spf":true,"dmarc":true}'
t "dns_publish_list : SPF gardé → ni SPF ni DMARC" eq "$(dns_publish_list keep publish)" '{"dkim":true,"srv":true}'
t "dns_publish_list : DMARC gardé" eq "$(dns_publish_list publish keep)" '{"dkim":true,"srv":true,"spf":true}'
```

- [ ] **Step 2: Vérifier le rouge**

Run: `bash tests/unit.sh 2>&1 | grep -E '^not ok' | head`
Expected: les nouveaux tests en `not ok` (« command not found » pour `nslookup_values` etc.), les anciens `ok`.

- [ ] **Step 3: Implémenter**

Dans `install.sh`, juste avant la ligne `# ---------- Sauvegarde, restauration, mise à jour ----------`, insérer :

```bash
# ---------- DNS automatique (spec 2026-10-13) ----------

# Sortie de busybox nslookup → une valeur par ligne (TXT sans guillemets, MX « prio hôte », NS « hôte »).
nslookup_values() {
  sed -nE 's/^[^\t]+\t(text|mail exchanger|nameserver) = //p' | sed -E 's/^"(.*)"$/\1/'
}

txt_of_family() { grep -iE "^v=$1([ ;]|$)" || true; }

record_state() {
  local cur exp
  cur=$(tr -s '[:space:]' ' ' <<<"$1" | sed 's/^ //; s/ $//')
  exp=$(tr -s '[:space:]' ' ' <<<"$2" | sed 's/^ //; s/ $//')
  if [[ -z $cur ]]; then echo absent; elif [[ $cur == "$exp" ]]; then echo same; else echo different; fi
}

mx_includes() { awk '{ sub(/\.$/, "", $2); print $2 }' | grep -qxF "$1"; }

# Oui seulement sur réponse explicite dans un terminal : STALMAIL_ASSUME_YES n'y répond jamais.
yes_no() {
  [[ -t 0 ]] || return 1
  local r
  read -r -p "$1 [o/N] " r
  [[ $r == [oOyY]* ]]
}

# dns_decide LIBELLÉ ACTUEL ATTENDU [ACTUEL2 ATTENDU2] → publish (absent ou identique) | keep (différent, sans accord).
dns_decide() {
  local label=$1 diff=0
  shift
  while (($# >= 2)); do
    if [[ -n $2 && $(record_state "$1" "$2") == different ]]; then
      diff=1
      { info "$label actuel     : $1"; info "$label de Stalwart : $2"; } >&2
    fi
    shift 2
  done
  if ((diff == 0)) || yes_no "Remplacer votre $label par celui de Stalwart ?"; then echo publish; else echo keep; fi
}

dns_publish_list() {
  jq -cn --arg s "$1" --arg d "$2" '{dkim: true, srv: true}
    + (if $s == "publish" then {spf: true} + (if $d == "publish" then {dmarc: true} else {} end) else {} end)'
}
```

- [ ] **Step 4: Vérifier le vert**

Run: `bash tests/unit.sh | tail -1 && shellcheck install.sh tests/unit.sh`
Expected: `# N ok, 0 échec(s)` ; ShellCheck sans sortie. (Si ShellCheck signale `\t` dans `sed`, garder : GNU sed l'interprète ; ajouter `# shellcheck disable=…` seulement si un code est réellement levé.)

- [ ] **Step 5: Commit**

```bash
git add install.sh tests/unit.sh
git commit -m "feat(install): DNS automatique, fonctions de décision (SPF/DMARC gardés sauf accord)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: `./install.sh dns` — prérequis, activation, suivi, et banc BIND

**Files:**
- Modify: `install.sh` (section DNS automatique ; `main`)
- Test: `tests/e2e-install.sh` (nouvelle section avant `# --- Reprise d'un bootstrap interrompu (Review Focus) ---` ; ligne `cleanup()`)

**Interfaces:**
- Consumes (Task 1) : `nslookup_values`, `txt_of_family`, `mx_includes`, `dns_decide`, `dns_publish_list`.
- Consumes (existant) : `load_env`, `stalwart_api` (stdin = tableau `methodCalls`, utilise `API_AUTH`), `filter_dns_zone`, `print_dns`, `public_ip`, `resolve_a`, `confirm`, `info`/`warn`/`die`, `$ALPINE`, `$PROJECT`.
- Produces :
  - `dns_authority` → `ip[:port]` du serveur faisant autorité (`DNS_CHECK_SERVER` si défini, sinon 1er NS du domaine via dns.google).
  - `dns_lookup <ip[:port]> <type> <nom>` → valeurs (via `nslookup_values`), code 1 si injoignable ; NXDOMAIN = vide, code 0.
  - `zone_txt <zone filtrée> <nom> <famille>` → valeur TXT attendue.
  - `dns_tasks <domainId>` → JSON tableau des tâches `DnsManagement` du domaine.
  - `dns_wait <domainId> <ids Failed avant, JSON>` → 0 succès ; 1 + raison sur stdout si nouvel échec ; 2 Stalwart injoignable ; 3 délai dépassé.
  - `cmd_dns` (Task 3 y insère l'appel `dkim_adopt "$did"`).
  - Variable d'environnement de test `DNS_CHECK_SERVER` (serveur faisant autorité imposé).

- [ ] **Step 1: Banc BIND et tests e2e (rouge)**

Dans `tests/e2e-install.sh`, remplacer la ligne `cleanup()` par (le conteneur DNS doit partir avant le réseau) :

```bash
cleanup() { docker rm -f "$COMPOSE_PROJECT_NAME-dns" >/dev/null 2>&1 || true; (cd "$W" && docker compose -p "$COMPOSE_PROJECT_NAME" down -v --remove-orphans >/dev/null 2>&1) || true; docker rmi stalmail-web:90.0.1 stalmail-web:90.0.2 stalmail-web:90.0.3 >/dev/null 2>&1 || true; rm -rf "$W" "$TMPDIR"; }
```

Épingler l'image BIND : `docker pull internetsystemsconsortium/bind9:9.20 && docker inspect -f '{{index .RepoDigests 0}}' internetsystemsconsortium/bind9:9.20` → utiliser la valeur `internetsystemsconsortium/bind9@sha256:…` obtenue dans `BIND=` ci-dessous (digest vu le 2026-10-14 : `sha256:071465f88068854d0ceadd9b985fb1acae4071e80754e545cd811fde57541ad0` ; garder `9.20@` devant le digest pour la lisibilité si `docker run` l'accepte).

Insérer avant `# --- Reprise d'un bootstrap interrompu (Review Focus) ---` :

```bash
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
  keyName:"stalwart.",key:{"@type":"Value",secret:env.TSIG},protocol:"tcp",tsigAlgorithm:"hmac-sha256"}}}},"c"]]' \
  | api | jq -r '.methodResponses[0][1].created.d.id')
# Review Focus 1 : serveur faisant autorité injoignable → rien d'écrit
if DNS_CHECK_SERVER=192.0.2.1 ./install.sh dns >out-dns1.txt 2>&1; then rc=0; else rc=$?; fi
t "dns : serveur faisant autorité injoignable → arrêt" test "$rc" != 0
t "dns : serveur faisant autorité injoignable → domaine resté manuel" test "$(dns_mode)" = Manual
# Review Focus 4 : NXDOMAIN lu comme absent
t "dns_lookup : NXDOMAIN → vide, code 0" test "$(bash -c 'source ./install.sh; dns_lookup "$1" TXT _dmarc.example.test; echo "rc=$?"' _ "$DNS_IP")" = "rc=0"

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
run out-dns2.txt ./install.sh dns
t "dns : relance réussie" grep -q "Publié chez" out-dns2.txt
# Review Focus 5 : échec (mauvais secret) puis relance réussie qui efface l'échec
skey() { K=$1 jq -cn --arg s "$sid" '[["x:DnsServer/set",{update:{($s):{key:{"@type":"Value",secret:env.K}}}},"u"]]' | api >/dev/null; }
skey "$(openssl rand -base64 32)"
if ./install.sh dns >out-dns3.txt 2>&1; then rc=0; else rc=$?; fi
t "dns : mauvais secret → échec signalé" test "$rc" != 0
t "dns : mauvais secret → raison affichée" grep -q "échec de la publication" out-dns3.txt
skey "$TSIG"
run out-dns4.txt ./install.sh dns
failed() { echo '[["x:Task/query",{"filter":{"@type":"DnsManagement","status":"Failed"}},"q"]]' | api | jq '.methodResponses[0][1].ids | length'; }
t "dns : relance après correction → ancien échec effacé" test "$(failed)" = 0
docker rm -f "$COMPOSE_PROJECT_NAME-dns" >/dev/null
```

- [ ] **Step 2: Vérifier le rouge**

Run: `bash tests/e2e-install.sh 2>&1 | grep -E '^(not ok|# )'`
Expected: les tests `dns : …` en `not ok` (« usage : … » car la commande `dns` n'existe pas) ; les autres `ok`.

- [ ] **Step 3: Implémenter**

Ajouter à la section DNS automatique d'`install.sh`, après `dns_publish_list` :

```bash
# Serveur faisant autorité « ip[:port] » : DNS_CHECK_SERVER (tests), sinon le premier NS du domaine.
dns_authority() {
  if [[ -n ${DNS_CHECK_SERVER:-} ]]; then echo "$DNS_CHECK_SERVER"; return; fi
  local ns ip
  ns=$(curl -fsS --max-time 5 "https://dns.google/resolve?name=$MAIL_DOMAIN&type=NS" \
    | jq -r '[.Answer[]? | select(.type == 2) | .data][0] // empty') || return 1
  [[ -n $ns ]] || return 1
  ip=$(curl -fsS --max-time 5 "https://dns.google/resolve?name=$ns&type=A" \
    | jq -r '[.Answer[]? | select(.type == 1) | .data][0] // empty') || return 1
  [[ -n $ip ]] && echo "$ip"
}

# dns_lookup SERVEUR TYPE NOM : lu sur le serveur faisant autorité, sans cache. NXDOMAIN = vide.
dns_lookup() {
  local srv=$1 port=53 out rc=0
  if [[ $srv == *:* ]]; then port=${srv##*:}; srv=${srv%:*}; fi
  out=$(docker run --rm --network "${PROJECT}_default" "$ALPINE" nslookup "-type=$2" "-port=$port" "$3" "$srv" 2>&1) || rc=$?
  if ((rc != 0)) && ! grep -q NXDOMAIN <<<"$out"; then return 1; fi
  nslookup_values <<<"$out"
}

# Valeur TXT attendue par Stalwart (zone passée par filter_dns_zone) pour NOM et FAMILLE.
zone_txt() { awk -v n="$2." -v f="\"v=$3" '$1 == n && $2 == "TXT" && index($0, f)' <<<"$1" | sed -E 's/^[^"]*"(.*)"$/\1/'; }

dns_prereq_fail() {
  warn "$1"
  print_dns
  die "créez d'abord ces enregistrements chez votre fournisseur, puis relancez ./install.sh dns"
}

dns_tasks() {
  local resp
  resp=$(jq -cn '[["x:Task/query", {filter: {"@type": "DnsManagement"}}, "q"],
      ["x:Task/get", {"#ids": {resultOf: "q", name: "x:Task/query", path: "/ids"}}, "g"]]' | stalwart_api) || return 1
  jq -c --arg d "$1" '[.methodResponses[1][1].list[] | select(.domainId == $d)]' <<<"$resp"
}

# Succès quand plus aucune tâche DnsManagement du domaine n'attend (Stalwart supprime une tâche réussie).
dns_wait() {
  local did=$1 before=$2 i tasks reason
  for ((i = 0; i < 40; i++)); do
    tasks=$(dns_tasks "$did") || return 2
    reason=$(jq -r --argjson b "$before" '[.[] | select(.status["@type"] == "Failed" and ((.id | IN($b[])) | not))][0]
      // empty | .status.failureReason' <<<"$tasks")
    if [[ -n $reason ]]; then printf '%s\n' "$reason"; return 1; fi
    jq -e 'all(.[]; .status["@type"] == "Failed")' <<<"$tasks" >/dev/null && return 0
    sleep 3
  done
  return 3
}

cmd_dns() {
  local resp sid sdesc did mode zone ip a auth mx cur host_txt dmarc_txt spf dmarc list before reason rc others
  local exp_spf exp_host exp_dmarc
  load_env
  API_AUTH=$STALWART_ADMIN
  [[ -n $API_AUTH ]] || die "STALWART_ADMIN absent de .env : lancez d'abord ./install.sh"
  resp=$(jq -cn --arg n "$MAIL_DOMAIN" '[["x:DnsServer/get", {ids: null, properties: ["description"]}, "s"],
      ["x:Domain/query", {filter: {name: $n}}, "q"],
      ["x:Domain/get", {"#ids": {resultOf: "q", name: "x:Domain/query", path: "/ids"},
        properties: ["dnsManagement", "dnsZoneFile"]}, "d"]]' | stalwart_api) \
    || die "Stalwart injoignable : la pile est-elle démarrée ?"
  case $(jq '.methodResponses[0][1].list | length' <<<"$resp") in
    0)
      info "Aucun serveur DNS dans Stalwart. Créez celui de votre fournisseur dans l'administration :"
      info "  https://$MAIL_HOSTNAME:$ADMIN_PORT/admin → Settings › Network › DNS › DNS Providers"
      info "  (Cloudflare : jeton « Zone : Read » + « DNS : Edit », limité à la zone $MAIL_DOMAIN)"
      info "Puis relancez ./install.sh dns."
      exit 1 ;;
    1) ;;
    *) die "plusieurs serveurs DNS dans Stalwart : gardez-en un seul (Settings › Network › DNS › DNS Providers)" ;;
  esac
  sid=$(jq -r '.methodResponses[0][1].list[0].id' <<<"$resp")
  sdesc=$(jq -r '.methodResponses[0][1].list[0].description' <<<"$resp")
  did=$(jq -r '.methodResponses[2][1].list[0].id // empty' <<<"$resp")
  [[ -n $did ]] || die "domaine $MAIL_DOMAIN introuvable dans Stalwart"
  mode=$(jq -r '.methodResponses[2][1].list[0].dnsManagement["@type"]' <<<"$resp")
  zone=$(jq -r '.methodResponses[2][1].list[0].dnsZoneFile' <<<"$resp" | filter_dns_zone)

  # Prérequis (spec §4.2) : sans eux, le SPF publié n'autoriserait pas ce serveur.
  ip=${PUBLIC_IP:-$(public_ip)}
  a=$(resolve_a "$MAIL_HOSTNAME")
  [[ -n $a && $a == "$ip" ]] || dns_prereq_fail "l'enregistrement A de $MAIL_HOSTNAME (${a:-absent}) ne désigne pas ce serveur (${ip:-IP publique inconnue})"
  auth=$(dns_authority) || die "serveurs DNS de $MAIL_DOMAIN introuvables : rien n'a été modifié"
  mx=$(dns_lookup "$auth" MX "$MAIL_DOMAIN") || die "serveur DNS de $MAIL_DOMAIN injoignable ($auth) : rien n'a été modifié"
  mx_includes "$MAIL_HOSTNAME" <<<"$mx" || dns_prereq_fail "le MX de $MAIL_DOMAIN (${mx:-absent}) doit désigner $MAIL_HOSTNAME"

  exp_spf=$(zone_txt "$zone" "$MAIL_DOMAIN" spf1)
  exp_host=$(zone_txt "$zone" "$MAIL_HOSTNAME" spf1)
  exp_dmarc=$(zone_txt "$zone" "_dmarc.$MAIL_DOMAIN" DMARC1)
  cur=$(dns_lookup "$auth" TXT "$MAIL_DOMAIN") || die "serveur DNS injoignable ($auth) : rien n'a été modifié"
  host_txt=""
  if [[ -n $exp_host ]]; then host_txt=$(dns_lookup "$auth" TXT "$MAIL_HOSTNAME") || die "serveur DNS injoignable ($auth) : rien n'a été modifié"; fi
  spf=$(dns_decide SPF "$(txt_of_family spf1 <<<"$cur")" "$exp_spf" "$(txt_of_family spf1 <<<"$host_txt")" "$exp_host")
  if [[ $spf == keep ]]; then
    warn "SPF gardé : il doit autoriser ce serveur (ajoutez « mx »). DMARC non publié : un « p=reject » rejetterait le courrier de vos autres expéditeurs."
    dmarc=keep
  else
    dmarc_txt=$(dns_lookup "$auth" TXT "_dmarc.$MAIL_DOMAIN") || die "serveur DNS injoignable ($auth) : rien n'a été modifié"
    dmarc=$(dns_decide DMARC "$(txt_of_family DMARC1 <<<"$dmarc_txt")" "$exp_dmarc")
    [[ $dmarc == publish ]] || warn "DMARC gardé tel quel."
    others=$(grep -viE '^v=spf1( |$)' <<<"$cur" || true)
    [[ -z $others ]] || info "Autres TXT de $MAIL_DOMAIN, conservés si votre fournisseur sait les lister :"$'\n'"$others"
  fi
  list=$(dns_publish_list "$spf" "$dmarc")
  info ""
  info "Publication automatique par « $sdesc » : $(jq -r 'keys_unsorted | join(", ")' <<<"$list")"
  info "Jamais publiés : A, MX, CAA (ils restent chez votre fournisseur)."
  confirm "Publier ces enregistrements ?"

  before=$(dns_tasks "$did" | jq -c '[.[] | select(.status["@type"] == "Failed") | .id]') || die "Stalwart injoignable"
  # Domaine déjà automatique : Stalwart ne republie qu'au passage Manuel → Automatique, d'où la tâche explicite.
  resp=$(jq -cn --arg i "$did" --arg s "$sid" --argjson l "$list" --arg m "$mode" '
      [["x:Domain/set", {update: {($i): {dnsManagement: {"@type": "Automatic", dnsServerId: $s, publishRecords: $l}}}}, "u"]]
      + (if $m == "Automatic" then [["x:Task/set", {create: {t: {"@type": "DnsManagement", domainId: $i, updateRecords: $l}}}, "t"]] else [] end)' \
    | stalwart_api) || die "Stalwart injoignable"
  jq -e --arg i "$did" '.methodResponses[0][1].updated | has($i)' <<<"$resp" >/dev/null 2>&1 \
    || die "activation refusée par Stalwart : $(jq -c '.methodResponses[0][1].notUpdated' <<<"$resp")"
  info "Publication en cours…"
  if reason=$(dns_wait "$did" "$before"); then
    jq -cn --argjson b "$before" '[["x:Task/set", {destroy: $b}, "d"]]' | stalwart_api >/dev/null || true
    info "✓ Publié chez « $sdesc » : visible partout sous 30 min environ ; vérifiez ensuite avec ./install.sh status."
  else
    rc=$?
    case $rc in
      2) die "Stalwart injoignable pendant la publication" ;;
      3) warn "publication toujours en cours après 2 minutes : vérifiez avec ./install.sh status" ;;
      *) warn "échec de la publication : $reason"
         die "la publication a pu être partielle ; corrigez le serveur DNS dans l'administration, puis relancez ./install.sh dns" ;;
    esac
  fi
}
```

Dans `main`, ajouter `dns) cmd_dns ;;` après `status) cmd_status ;;` et changer l'usage en `"usage : $0 [install|status|dns|backup|upgrade <version>]"`.

- [ ] **Step 4: Vérifier le vert**

Run: `bash tests/unit.sh | tail -1 && shellcheck install.sh tests/*.sh scripts/*.sh && bash tests/e2e-install.sh 2>&1 | grep -E '^(not ok|# )'`
Expected: unit `0 échec(s)` ; ShellCheck muet ; e2e `# N ok, 0 échec(s)`, aucun `not ok`.

Si `dns : mauvais secret → échec signalé` échoue parce que la tâche disparaît sans `Failed` : relire `out-dns3.txt` et les journaux (`docker compose -p stalmail-e2e logs stalwart`) avant de modifier `dns_wait` (le fait vérifié dit : Failed immédiat, `failedAttemptNumber 0`).

- [ ] **Step 5: Commit**

```bash
git add install.sh tests/e2e-install.sh
git commit -m "feat(install): ./install.sh dns, publication automatique par le serveur DNS de Stalwart

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Rotation DKIM armée par `dns`

**Files:**
- Modify: `install.sh` (section DNS automatique ; `cmd_dns`)
- Test: `tests/e2e-install.sh` (section DNS, avant `docker rm -f "$COMPOSE_PROJECT_NAME-dns"`)

**Interfaces:**
- Consumes : `cmd_dns` (Task 2), `stalwart_api`.
- Produces : `dkim_adopt <domainId>` → 0 si rien à faire ou rotation armée ; 1 sinon. Affiche « Rotation DKIM : prochaine le AAAA-MM-JJ » quand elle arme.

- [ ] **Step 1: Tests e2e (rouge)**

Ajouter dans la section DNS de `tests/e2e-install.sh`, juste après `run out-dns.txt ./install.sh dns` et ses tests, **avant** `run out-dns2.txt ./install.sh dns` :

```bash
keys() { echo '[["x:DkimSignature/get",{"ids":null,"properties":["stage","nextTransitionAt"]},"k"]]' | api | jq -c '[.methodResponses[0][1].list[] | select(.stage == "active") | .nextTransitionAt]'; }
k1=$(keys)
t "dns : 2 clés DKIM avec échéance" test "$(jq '[.[] | select(. != null)] | length' <<<"$k1")" = 2
t "dns : échéance dans ~90 jours" test "$(jq -r '.[0][0:10]' <<<"$k1")" = "$(date -u -d '+90 days' +%F)"
t "dns : tâche de rotation DKIM programmée" test "$(echo '[["x:Task/query",{"filter":{"@type":"DkimManagement"}},"q"]]' | api | jq '.methodResponses[0][1].ids | length')" -ge 1
t "dns : rotation annoncée" grep -q "Rotation DKIM : prochaine le" out-dns.txt
```

et juste après `run out-dns2.txt ./install.sh dns` :

```bash
t "dns : relance → échéances DKIM inchangées" test "$(keys)" = "$k1"
```

- [ ] **Step 2: Vérifier le rouge**

Run: `bash tests/e2e-install.sh 2>&1 | grep -E '^(not ok|# )'`
Expected: les 4 nouveaux tests sur l'échéance / tâche / annonce en `not ok` (`nextTransitionAt` encore `null`) ; « relance → échéances inchangées » peut passer (null = null).

- [ ] **Step 3: Implémenter**

Ajouter à la section DNS automatique d'`install.sh`, avant `cmd_dns` :

```bash
# Clés actives sans échéance → rotation dans 90 jours. Jamais « maintenant » : le gabarit de sélecteur est daté au jour,
# une rotation le jour de création réutiliserait le même nom et Stalwart effacerait ensuite le TXT de la clé active.
dkim_adopt() {
  local did=$1 ids when resp
  resp=$(jq -cn '[["x:DkimSignature/get", {ids: null, properties: ["domainId", "stage", "nextTransitionAt"]}, "g"]]' | stalwart_api) || return 1
  ids=$(jq -c --arg d "$did" '[.methodResponses[0][1].list[]
    | select(.domainId == $d and .stage == "active" and .nextTransitionAt == null) | .id]' <<<"$resp")
  [[ $ids != '[]' ]] || return 0
  when=$(date -u -d '+90 days' +%Y-%m-%dT%H:%M:%SZ)
  resp=$(jq -cn --argjson ids "$ids" --arg w "$when" --arg d "$did" '
      [["x:DkimSignature/set", {update: ($ids | map({(.): {nextTransitionAt: $w}}) | add)}, "u"],
       ["x:Task/set", {create: {k: {"@type": "DkimManagement", domainId: $d}}}, "t"]]' | stalwart_api) || return 1
  jq -e --argjson ids "$ids" '((.methodResponses[0][1].updated // {}) | keys | sort) == ($ids | sort)
    and .methodResponses[1][1].created.k.id != null' <<<"$resp" >/dev/null || return 1
  info "Rotation DKIM : prochaine le ${when%%T*} (puis tous les 90 jours, par Stalwart)"
}
```

Dans `cmd_dns`, dans la branche succès, entre la ligne `jq -cn --argjson b "$before" '[["x:Task/set", {destroy: $b}, "d"]]' …` et la ligne `info "✓ Publié chez …"`, ajouter :

```bash
    dkim_adopt "$did" || warn "rotation DKIM non armée : relancez ./install.sh dns"
```

- [ ] **Step 4: Vérifier le vert**

Run: `shellcheck install.sh tests/*.sh && bash tests/e2e-install.sh 2>&1 | grep -E '^(not ok|# )'`
Expected: `# N ok, 0 échec(s)`.

- [ ] **Step 5: Commit**

```bash
git add install.sh tests/e2e-install.sh
git commit -m "feat(install): dns arme la rotation DKIM des clés existantes (échéance à 90 jours)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: `./install.sh status` — mode DNS, échecs, rotation, piège du retour au manuel

**Files:**
- Modify: `install.sh` (section DNS automatique ; `cmd_status`)
- Test: `tests/unit.sh`, `tests/e2e-install.sh`

**Interfaces:**
- Consumes : `stalwart_api`, `warn`, `info`.
- Produces :
  - `dns_status_report` : stdin = `{"mode":"Manual"|"Automatic","server":string|null,"failed":[{"type","reason"}],"keys":[{"selector","stage","nextTransitionAt"}]}` → lignes via `info`/`warn`, dans cet ordre : mode ; échecs (automatique seulement) ; alerte manuel + échéance ; prochaine rotation ; clés `pending` (warn) ; clés `retiring` (info).
  - `dns_status` : lit Stalwart et appelle `dns_status_report` ; n'échoue jamais (`warn` si illisible).

- [ ] **Step 1: Tests (rouge)**

Dans `tests/unit.sh`, avant `echo "# $PASS ok, $FAIL échec(s)"` :

```bash
# dns_status_report (spec §5)
st() { dns_status_report <<<"$1" 2>&1; }
has() { grep -qF -- "$2" <<<"$1" || { printf '    absent : %s\n    dans : %s\n' "$2" "$1"; return 1; }; }
t "status DNS : manuel sans échéance" eq "$(st '{"mode":"Manual","server":null,"failed":[],"keys":[{"selector":"a","stage":"active","nextTransitionAt":null}]}')" \
  $'DNS : manuel\nRotation DKIM : aucune rotation prévue'
t "status DNS : automatique, prochaine rotation = la plus proche" eq "$(st '{"mode":"Automatic","server":"Cloudflare","failed":[],"keys":[{"selector":"a","stage":"active","nextTransitionAt":"2027-01-12T10:00:00Z"},{"selector":"b","stage":"active","nextTransitionAt":"2027-01-10T10:00:00Z"}]}')" \
  $'DNS : automatique (Cloudflare)\nRotation DKIM : prochaine le 2027-01-10'
t "status DNS : tâche en échec signalée" has "$(st '{"mode":"Automatic","server":"CF","failed":[{"type":"DnsManagement","reason":"jeton refusé"}],"keys":[]}')" \
  "Attention : tâche DnsManagement en échec : jeton refusé — relancez ./install.sh dns"
t "status DNS : manuel + échéance → alerte" has "$(st '{"mode":"Manual","server":null,"failed":[],"keys":[{"selector":"a","stage":"active","nextTransitionAt":"2027-01-12T10:00:00Z"}]}')" \
  "Attention : DNS manuel mais rotation DKIM programmée"
t "status DNS : échecs ignorés en manuel" eq "$(st '{"mode":"Manual","server":null,"failed":[{"type":"DnsManagement","reason":"x"}],"keys":[]}' | grep -c 'en échec')" 0
t "status DNS : clé pending signalée" has "$(st '{"mode":"Automatic","server":"CF","failed":[],"keys":[{"selector":"c","stage":"pending","nextTransitionAt":null}]}')" \
  "Attention : clé DKIM c : publication en attente"
t "status DNS : clé retiring listée" has "$(st '{"mode":"Automatic","server":"CF","failed":[],"keys":[{"selector":"d","stage":"retiring","nextTransitionAt":"2026-10-21T10:00:00Z"}]}')" \
  "Clé DKIM d : en retrait (fin le 2026-10-21)"
```

Dans `tests/e2e-install.sh`, section DNS, juste avant `docker rm -f "$COMPOSE_PROJECT_NAME-dns"` :

```bash
run out-dns-status.txt ./install.sh status
t "status : DNS automatique (BIND e2e)" grep -q "DNS : automatique (BIND e2e)" out-dns-status.txt
t "status : prochaine rotation DKIM" grep -q "Rotation DKIM : prochaine le" out-dns-status.txt
```

- [ ] **Step 2: Vérifier le rouge**

Run: `bash tests/unit.sh 2>&1 | grep -E '^not ok'`
Expected: les 7 tests `status DNS : …` en `not ok` (`dns_status_report` introuvable).

- [ ] **Step 3: Implémenter**

Ajouter à la section DNS automatique d'`install.sh`, après `cmd_dns` :

```bash
dns_status_report() {
  local line
  jq -r '
    (if .mode == "Automatic" then "I:DNS : automatique (\(.server // "serveur DNS inconnu"))" else "I:DNS : manuel" end),
    (if .mode == "Automatic" then (.failed[] | "W:tâche \(.type) en échec : \(.reason) — relancez ./install.sh dns") else empty end),
    (if .mode != "Automatic" and any(.keys[]; .nextTransitionAt != null) then
      "W:DNS manuel mais rotation DKIM programmée : la nouvelle clé ne sera pas publiée et la signature DKIM cassera. Repassez en automatique (./install.sh dns) ou retirez l'échéance des clés dans l'administration."
     else empty end),
    ([.keys[] | select(.stage == "active") | .nextTransitionAt // empty] | min
      | if . then "I:Rotation DKIM : prochaine le \(.[0:10])" else "I:Rotation DKIM : aucune rotation prévue" end),
    (.keys[] | select(.stage == "pending") | "W:clé DKIM \(.selector) : publication en attente (Stalwart réessaie ; vérifiez le serveur DNS)"),
    (.keys[] | select(.stage == "retiring") | "I:Clé DKIM \(.selector) : en retrait (fin le \((.nextTransitionAt // "?")[0:10]))")
  ' | while IFS= read -r line; do
    case $line in W:*) warn "${line#W:}" ;; *) info "${line#I:}" ;; esac
  done
}

dns_status() {
  local resp
  resp=$(jq -cn --arg n "$MAIL_DOMAIN" '[["x:Domain/query", {filter: {name: $n}}, "q"],
      ["x:Domain/get", {"#ids": {resultOf: "q", name: "x:Domain/query", path: "/ids"}, properties: ["dnsManagement"]}, "d"],
      ["x:DnsServer/get", {ids: null, properties: ["description"]}, "s"],
      ["x:Task/query", {filter: {status: "Failed"}}, "tq"],
      ["x:Task/get", {"#ids": {resultOf: "tq", name: "x:Task/query", path: "/ids"}}, "t"],
      ["x:DkimSignature/get", {ids: null, properties: ["domainId", "selector", "stage", "nextTransitionAt"]}, "k"]]' \
    | stalwart_api 2>/dev/null) || { warn "DNS : état illisible dans Stalwart"; return 0; }
  jq -c '.methodResponses as $r | $r[1][1].list[0] as $d | {
      mode: $d.dnsManagement["@type"],
      server: ([$r[2][1].list[] | select(.id == $d.dnsManagement.dnsServerId) | .description][0]),
      failed: [$r[4][1].list[] | select(.domainId == $d.id and (.["@type"] == "DnsManagement" or .["@type"] == "DkimManagement"))
        | {type: .["@type"], reason: .status.failureReason}],
      keys: [$r[5][1].list[] | select(.domainId == $d.id)]}' <<<"$resp" | dns_status_report
}
```

Dans `cmd_status`, juste avant la ligne `if [[ $MAIL_HOSTNAME != localhost ]]; then deliverability batch; fi`, ajouter :

```bash
  API_AUTH=${STALWART_ADMIN:-}
  info ""
  dns_status
```

- [ ] **Step 4: Vérifier le vert**

Run: `bash tests/unit.sh | tail -1 && shellcheck install.sh tests/*.sh && bash tests/e2e-install.sh 2>&1 | grep -E '^(not ok|# )'`
Expected: `0 échec(s)` partout. (Si `'` n'est pas accepté par le jq installé, remplacer par l'apostrophe typographique `’`.)

- [ ] **Step 5: Commit**

```bash
git add install.sh tests/unit.sh tests/e2e-install.sh
git commit -m "feat(install): status affiche le mode DNS, les échecs de publication et la rotation DKIM

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Documentation et fin d'installation

**Files:**
- Modify: `install.sh` (`print_dns`), `README.md`, `CHANGELOG.md`
- Test: `tests/e2e-install.sh` (section « Installation initiale »)

**Interfaces:**
- Consumes : `cmd_dns` (Tasks 2–4).
- Produces : rien de consommé par du code.

- [ ] **Step 1: Test (rouge)**

Dans `tests/e2e-install.sh`, après la ligne `t "DNS : MX, SPF du domaine, 2 DKIM, DMARC, A (hôte hors zone en mode localhost)" …`, ajouter :

```bash
t "fin d'installation : voie automatique proposée" grep -q "./install.sh dns" out-install.txt
```

Run: `bash tests/e2e-install.sh 2>&1 | grep -E '^(not ok|# )'`
Expected: ce test en `not ok`.

- [ ] **Step 2: `print_dns`**

À la fin de `print_dns` (après la ligne `printf '%-42s A    %s\n' …`), ajouter :

```bash
  info "Ou laissez Stalwart les publier chez votre fournisseur (sauf A et MX) : voir « DNS automatique » dans le README, puis ./install.sh dns."
```

- [ ] **Step 3: README**

Dans le tableau « Exploitation », après la ligne `./install.sh status`, ajouter :

```markdown
| `./install.sh dns` | Publication automatique des enregistrements DNS par Stalwart chez votre fournisseur (voir ci-dessous) |
```

Remplacer le paragraphe de « ### Clés DKIM » par :

```markdown
Les clés sont générées à l'installation. En DNS manuel, elles ne sont jamais renouvelées : `./install.sh status` vérifie qu'elles sont publiées. Pour les changer : générez de nouvelles clés dans l'administration de Stalwart (`https://<nom d'hôte>:8443/admin`, domaine, DKIM), publiez les nouveaux enregistrements, attendez la propagation, puis retirez les anciennes. En DNS automatique, Stalwart les renouvelle seul tous les 90 jours.
```

Ajouter, après la section « ### Clés DKIM » :

```markdown
### DNS automatique

Stalwart peut publier lui-même les enregistrements DKIM, SRV, SPF et DMARC chez votre fournisseur DNS (Cloudflare, OVH, Hetzner, Gandi, Route53, RFC 2136… : 71 fournisseurs) et renouveler vos clés DKIM.

1. Dans l'administration (`https://<nom d'hôte>:8443/admin`), Settings › Network › DNS › DNS Providers : créez votre fournisseur avec un jeton aux droits minimaux (Cloudflare : « Zone : Read » et « DNS : Edit », limités à votre zone). Un seul fournisseur. Le jeton n'est vérifié qu'à la première publication ; il est stocké par Stalwart, donc présent dans vos sauvegardes.
2. `./install.sh dns`. Il vérifie que l'enregistrement A du nom d'hôte et le MX du domaine désignent ce serveur, montre ce qui sera publié, puis suit la publication.

- Jamais publiés : A, MX et CAA (ils restent chez vous). MTA-STS et l'autoconfiguration des clients viendront dans une version ultérieure.
- Un SPF ou un DMARC existant et différent est gardé, sauf si vous acceptez de le remplacer ; DMARC n'est publié que si SPF l'est.
- Les autres TXT du domaine (vérifications Google, etc.) sont conservés si votre fournisseur sait lister ses enregistrements ; sinon ils peuvent être écrasés.
- Domaine géré dans la zone d'un domaine parent : réglez « origin » du domaine dans l'administration (non pris en charge par `./install.sh dns`).
- **Ne repassez pas en DNS manuel** sans retirer l'échéance des clés DKIM dans l'administration : à la rotation, la nouvelle clé ne serait pas publiée et vos messages échoueraient au contrôle DKIM. `./install.sh status` le signale.
```

- [ ] **Step 4: CHANGELOG**

Sous `## [Unreleased]` :

```markdown
### Ajouté
- `./install.sh dns` : Stalwart publie lui-même DKIM, SRV, SPF et DMARC chez votre fournisseur DNS (71 fournisseurs, configurés dans son administration) et renouvelle les clés DKIM tous les 90 jours. Jamais de MX ni de CAA ; un SPF ou un DMARC existant et différent est gardé sauf accord.
- `./install.sh status` : mode DNS, publications en échec, prochaine rotation DKIM ; alerte si le DNS repasse en manuel avec une rotation programmée.

### Migration
- Aucune obligatoire. Pour passer en DNS automatique : créez votre fournisseur DNS dans l'administration de Stalwart, puis `./install.sh dns`.
```

- [ ] **Step 5: Vérifier le vert**

Run: `shellcheck install.sh tests/*.sh scripts/*.sh && bash tests/unit.sh | tail -1 && bash tests/e2e-install.sh 2>&1 | grep -E '^(not ok|# )'`
Expected: `0 échec(s)` partout.

- [ ] **Step 6: Commit**

```bash
git add install.sh README.md CHANGELOG.md tests/e2e-install.sh
git commit -m "docs: DNS automatique (README, CHANGELOG, fin d'installation)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Acceptation sur getstalmail.com (avec l'utilisateur)

Pas de code. Après fusion et publication de la 0.2.0 (avec l'accord de l'utilisateur), ou directement depuis la branche si l'utilisateur le préfère :

- [ ] L'utilisateur crée le fournisseur Cloudflare dans l'admin (jeton « Zone : Read » + « DNS : Edit » limité à getstalmail.com). Aucun jeton ne transite par la conversation.
- [ ] Sur le serveur : `./install.sh dns` dans un terminal interactif (pas `</dev/null` : il peut y avoir des questions SPF/DMARC). Attendu : prérequis OK, liste affichée, « Publié chez … ».
- [ ] 30 min plus tard : `./install.sh status` → « DNS : automatique (…) », « Rotation DKIM : prochaine le … », diagnostic vert ; MX et autres TXT de la zone inchangés dans le tableau Cloudflare.
