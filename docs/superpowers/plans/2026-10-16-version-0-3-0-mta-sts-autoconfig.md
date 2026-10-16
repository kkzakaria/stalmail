# MTA-STS et autoconfiguration (0.3.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Servir MTA-STS (`mta-sts.<d>`) et l'autoconfiguration (`autoconfig.<d>`, `autodiscover.<d>`) via Caddy quand ces noms désignent le serveur, les publier par `./install.sh dns`, basculer MTA-STS par `./install.sh mta-sts enforce|testing`, et en rendre compte dans `status`.

**Architecture:** Contenu servi par Stalwart, relayé par des snippets Caddy `*-on`/`*-off` choisis par des interrupteurs `.env` (`MTA_STS`, `AUTOCONFIG`). install.sh décide des interrupteurs d'après le DNS lu sur le serveur faisant autorité (fonctions de 0.2), recrée le conteneur du webmail quand ils changent. Tout dans `install.sh` (fichier unique), section « MTA-STS et autoconfiguration » après la section « DNS automatique ».

**Tech Stack:** bash, jq, curl, docker compose, Caddy 2.11.4, busybox `nslookup` (`$ALPINE`), API JMAP de Stalwart v0.16.24, BIND 9.20 (tests).

**Spec:** `docs/superpowers/specs/2026-10-16-mta-sts-autoconfig-design.md`

## Global Constraints

- Services seulement si `WEBMAIL_PORT = 443` ; sinon `MTA_STS=off`, `AUTOCONFIG=off`, et ni `mtaSts`, ni `autoConfigLegacy`, ni `autoDiscover` publiés.
- Un nom n'est activé dans Caddy que s'il désigne le serveur : une valeur A = IP publique, ou une cible CNAME = `MAIL_HOSTNAME` (casse et point final ignorés), lue sur le serveur faisant autorité (`dns_authority` + `dns_lookup`). `AUTOCONFIG=on` exige `autoconfig.` **et** `autodiscover.`.
- Lecture DNS impossible → interrupteurs inchangés (jamais `off` par erreur de lecture).
- Toutes les réponses des nouveaux noms : `Content-Security-Policy: sandbox; default-src 'none'` ; autre chemin → 404.
- PACC (`autoConfig`, `ua-auto-config`) jamais publié ni servi.
- MTA-STS démarre en `testing` (défaut de Stalwart, aucun réglage à l'installation). `enforce` seulement par `./install.sh mta-sts enforce`, refusé si la politique n'est pas servie en HTTPS.
- `_smtp._tls` existant et différent : gardé sauf « oui » explicite dans un terminal (règle `dns_decide` de 0.2).
- Messages en français, style d'install.sh ; aucun secret en argument ni à l'écran.
- Commits signés (jamais `--no-gpg-sign`), message terminé par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- `shellcheck install.sh tests/*.sh scripts/*.sh` (toujours lancé ainsi, tous fichiers ensemble) sans sortie.
- Ne jamais toucher `stalmail-stalwart-1`, `interesting_pike`, `twenty-*`.

## Faits vérifiés (en direct, 2026-10-16)

- Stalwart sert : `GET /.well-known/mta-sts.txt` (texte `version: STSv1\r\nmode: testing\r\n…`) ; `GET /mail/config-v1.1.xml`, `/.well-known/autoconfig/mail/config-v1.1.xml`, `/.well-known/mail-v1.xml` ; `POST /autodiscover/autodiscover.xml` (GET → 404), `/autodiscover/autodiscover.json`. Aucune dépendance au Host.
- `x:MtaSts` (ids `["singleton"]`) : `mode` `enforce|testing|disable` ; changement effectif après `["x:Action/set", {create: {a: {"@type": "ReloadSettings"}}}, "r"]`. L'id du TXT change avec le mode (déterministe).
- `dnsZoneFile` (hostname `mail.example.test`) : `mta-sts.example.test. IN CNAME mail.example.test.`, `_mta-sts.example.test. IN TXT "v=STSv1; id=8430040749345519133"`, `_smtp._tls.example.test. IN TXT "v=TLSRPTv1; rua=mailto:postmaster@example.test"`, `ua-auto-config…` (ignoré), `autoconfig.example.test. IN CNAME mail.example.test.`, `autodiscover.example.test. IN CNAME mail.example.test.`.
- `publishRecords` : `mtaSts`, `tlsRpt`, `autoConfigLegacy`, `autoDiscover` (PACC = `autoConfig`, exclu).
- busybox `nslookup -type=a` : CNAME → `nom<TAB>canonical name = cible` (sans point final), puis `Name:`/`Address: ip` si la cible est dans la zone ; A direct → `Name:`/`Address: ip`.
- Caddy 2.11.4 : `import x-{$VAR}` avec snippets `(x-on)`/`(x-off){}` fonctionne ; `VAR` définie mais vide → erreur de démarrage ; changement de valeur → recréer le conteneur.
- Limite anonyme Stalwart : 100 requêtes/min, toutes vues depuis Caddy. **Ruling (plan)** : laissé tel quel — activer `useXForwarded` rendrait l'en-tête falsifiable sur le port 8443 exposé ; politique MTA-STS en cache 7 j chez les expéditeurs, autoconfiguration rare.

## Review Focus

1. Installation en mode localhost sans serveur DNS joignable pour le domaine → `services_sync` n'échoue pas et n'écrit pas `on`. Test e2e Task 3.
2. `WEBMAIL_PORT ≠ 443` → interrupteurs `off`, aucun type de service publié. Tests unitaires Task 1 (`service_switch`, `dns_service_list`).
3. `autodiscover.` déjà pointé ailleurs → `autoDiscover` exclu, `AUTOCONFIG=off`, `MTA_STS=on` quand même. Test e2e Task 4.
4. `./install.sh mta-sts enforce` alors que MTA-STS n'est pas actif → refus, mode inchangé. Test e2e Task 5.
5. Interrupteur absent du `.env` (installation antérieure à 0.3) → Caddy démarre (`off` par défaut du compose). Test Task 2 (`stack.sh`, `.env` sans les clés).

---

### Task 1: Fonctions pures (DNS, interrupteurs, zone)

**Files:**
- Modify: `install.sh` (`filter_dns_zone`, `nslookup_values` ; nouvelle section « MTA-STS et autoconfiguration (spec 2026-10-16) » insérée juste avant `# ---------- Sauvegarde, restauration, mise à jour ----------`)
- Test: `tests/unit.sh` (avant `echo "# $PASS ok, $FAIL échec(s)"`)

**Interfaces:**
- Produces :
  - `nslookup_values` : rend aussi les cibles CNAME (`canonical name = x` → `x`).
  - `points_here <ip> <hôte>` : stdin = valeurs A/CNAME → 0 si l'une vaut l'IP ou l'hôte (casse, point final ignorés).
  - `name_free <ip> <hôte> <valeurs>` → 0 si valeurs vides ou `points_here`.
  - `service_switch <port> <ip> <hôte> <valeurs>…` → `on` | `off`.
  - `dns_service_list <tlsrpt publish|keep> <port> <mta ok|busy> <autoconfig ok|busy> <autodiscover ok|busy>` → JSON compact.
  - `mta_sts_id` : stdin = TXT `v=STSv1; id=N` → `N`.
  - `filter_dns_zone` : garde aussi TXT `v=STSv1`/`v=TLSRPTv1` et CNAME `mta-sts.`, `autoconfig.`, `autodiscover.` (format `%-42s CNAME %s`).

- [ ] **Step 1: Tests (rouge)**

```bash
# 0.3 : MTA-STS et autoconfiguration (spec 2026-10-16)
t "nslookup_values : CNAME → cible" eq "$(nslookup_values <<<$'Server:\t\t1.2.3.4\nAddress:\t1.2.3.4:53\n\nmta-sts.ex.fr\tcanonical name = mail.ex.fr\nName:\tmail.ex.fr\nAddress: 10.0.0.1\n')" $'mail.ex.fr\n10.0.0.1'
t "points_here : IP" eq "$(echo 10.0.0.1 | points_here 10.0.0.1 mail.ex.fr; echo $?)" 0
t "points_here : CNAME vers l'hôte (casse, point)" eq "$(echo Mail.Ex.fr. | points_here 10.0.0.1 mail.ex.fr; echo $?)" 0
t "points_here : ailleurs" eq "$(printf '%s\n' ailleurs.net 192.0.2.1 | points_here 10.0.0.1 mail.ex.fr; echo $?)" 1
t "points_here : vide" eq "$(printf '' | points_here 10.0.0.1 mail.ex.fr; echo $?)" 1
t "points_here : IP inconnue, CNAME ok" eq "$(echo mail.ex.fr | points_here "" mail.ex.fr; echo $?)" 0
t "name_free : vide" eq "$(name_free 10.0.0.1 mail.ex.fr ""; echo $?)" 0
t "name_free : désigne le serveur" eq "$(name_free 10.0.0.1 mail.ex.fr "mail.ex.fr"; echo $?)" 0
t "name_free : occupé ailleurs" eq "$(name_free 10.0.0.1 mail.ex.fr "192.0.2.1"; echo $?)" 1
t "service_switch : tous les noms ici" eq "$(service_switch 443 10.0.0.1 mail.ex.fr mail.ex.fr 10.0.0.1)" on
t "service_switch : un nom ailleurs" eq "$(service_switch 443 10.0.0.1 mail.ex.fr mail.ex.fr 192.0.2.1)" off
t "service_switch : nom absent" eq "$(service_switch 443 10.0.0.1 mail.ex.fr "")" off
t "service_switch : port ≠ 443" eq "$(service_switch 8443 10.0.0.1 mail.ex.fr mail.ex.fr)" off
t "dns_service_list : tout" eq "$(dns_service_list publish 443 ok ok ok)" '{"tlsRpt":true,"mtaSts":true,"autoConfigLegacy":true,"autoDiscover":true}'
t "dns_service_list : port ≠ 443 → TLS-RPT seul" eq "$(dns_service_list publish 8443 ok ok ok)" '{"tlsRpt":true}'
t "dns_service_list : TLS-RPT gardé, autodiscover occupé" eq "$(dns_service_list keep 443 ok ok busy)" '{"mtaSts":true,"autoConfigLegacy":true}'
t "mta_sts_id" eq "$(echo 'v=STSv1; id=8430040749345519133' | mta_sts_id)" 8430040749345519133
zone03=$'mta-sts.ex.fr. IN CNAME mail.ex.fr.\n_mta-sts.ex.fr. IN TXT "v=STSv1; id=42"\n_smtp._tls.ex.fr. IN TXT "v=TLSRPTv1; rua=mailto:postmaster@ex.fr"\nua-auto-config.ex.fr. IN CNAME mail.ex.fr.\n_ua-auto-config.ex.fr. IN TXT "v=UAAC1; a=sha256; d=x"\nautoconfig.ex.fr. IN CNAME mail.ex.fr.\nautodiscover.ex.fr. IN CNAME mail.ex.fr.\n_imaps._tcp.ex.fr. IN SRV 0 1 993 mail.ex.fr.'
t "filter_dns_zone : MTA-STS, TLS-RPT, CNAME autoconfig ; ni PACC ni SRV" eq "$(filter_dns_zone <<<"$zone03" | awk '{ print $1, $2 }')" \
  $'mta-sts.ex.fr. CNAME\n_mta-sts.ex.fr. TXT\n_smtp._tls.ex.fr. TXT\nautoconfig.ex.fr. CNAME\nautodiscover.ex.fr. CNAME'
```

Dans le même fichier, deux tests 0.2 sur la fixture `spikes/evidence/zone.txt` (qui contient déjà les lignes MTA-STS, TLS-RPT et CNAME) changent de sens — les remplacer :
- `t "DNS : 6 enregistrements retenus" eq "$(wc -l <<<"$zone")" "6"` → `t "DNS : 11 enregistrements retenus" eq "$(wc -l <<<"$zone")" "11"`
- `t "DNS : ni SRV, ni MTA-STS, ni CNAME" eq "$(grep -cE ' (SRV|CNAME) |STSv1|TLSRPT' <<<"$zone")" "0"` → `t "DNS : ni SRV, ni PACC" eq "$(grep -cE ' SRV |UAAC1|ua-auto-config' <<<"$zone")" "0"`

- [ ] **Step 2: Vérifier le rouge**

Run: `bash tests/unit.sh 2>&1 | grep '^not ok'`
Expected: les nouveaux tests `not ok` (fonctions absentes, CNAME non rendu), ainsi que « 11 enregistrements retenus » ; les autres `ok`.

- [ ] **Step 3: Implémenter**

Dans `filter_dns_zone`, remplacer la ligne
`        if (v ~ /^v=(spf1|DKIM1|DMARC1)/) printf "%-42s TXT  \"%s\"\n", name, v`
par
`        if (v ~ /^v=(spf1|DKIM1|DMARC1|STSv1|TLSRPTv1)/) printf "%-42s TXT  \"%s\"\n", name, v`
et, après le bloc `} else if (type == "MX") { … }`, ajouter la branche :

```awk
      } else if (type == "CNAME" && name ~ /^(mta-sts|autoconfig|autodiscover)\./) {
        sub(/ +$/, "", r); printf "%-42s CNAME %s\n", name, r
```

(le commentaire au-dessus de `filter_dns_zone` devient : `# Zone BIND (dnsZoneFile de Stalwart) → MX, SPF, DKIM, DMARC, MTA-STS, TLS-RPT, CNAME d'autoconfiguration ; recolle les TXT multi-lignes.`)

Dans `nslookup_values`, remplacer `(text|mail exchanger|nameserver)` par `(text|mail exchanger|nameserver|canonical name)` et compléter son commentaire (`… CNAME « cible »`).

Nouvelle section avant `# ---------- Sauvegarde, restauration, mise à jour ----------` :

```bash
# ---------- MTA-STS et autoconfiguration (spec 2026-10-16) ----------

# Le nom désigne-t-il ce serveur ? stdin = valeurs A ou cibles CNAME (nslookup_values).
points_here() {
  local -a pat=(-e "$2")
  [[ -z $1 ]] || pat+=(-e "$1")
  sed 's/\.$//' | grep -qixF "${pat[@]}"
}

name_free() { [[ -z $3 ]] || points_here "$1" "$2" <<<"$3"; }

# service_switch PORT IP HÔTE VALEURS… → on si port 443 et chaque nom désigne ce serveur.
service_switch() {
  local port=$1 ip=$2 host=$3 v
  shift 3
  if [[ $port != 443 ]]; then echo off; return; fi
  for v in "$@"; do
    if ! points_here "$ip" "$host" <<<"$v"; then echo off; return; fi
  done
  echo on
}

# Types publiés en plus de 0.2 : TLS-RPT (sauf gardé) ; services seulement sur le port 443 et noms libres.
dns_service_list() {
  jq -cn --arg t "$1" --arg p "$2" --arg m "$3" --arg c "$4" --arg d "$5" '
    (if $t == "publish" then {tlsRpt: true} else {} end)
    + (if $p == "443" and $m == "ok" then {mtaSts: true} else {} end)
    + (if $p == "443" and $c == "ok" then {autoConfigLegacy: true} else {} end)
    + (if $p == "443" and $d == "ok" then {autoDiscover: true} else {} end)'
}

mta_sts_id() { sed -nE 's/.*(^|[; ])id=([A-Za-z0-9]+).*/\2/p'; }
```

- [ ] **Step 4: Vérifier le vert**

Run: `bash tests/unit.sh | tail -1 && shellcheck install.sh tests/*.sh scripts/*.sh`
Expected: `0 échec(s)` ; ShellCheck muet.

- [ ] **Step 5: Commit**

```bash
git add install.sh tests/unit.sh
git commit -m "feat(install): MTA-STS et autoconfiguration, fonctions de décision

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Caddy (snippets on/off) et compose

**Files:**
- Modify: `Caddyfile` (fin de fichier), `docker-compose.yml` (environnement de `stalmail-web`)
- Test: `tests/stack.sh` (avant sa ligne finale `echo "# $PASS ok, $FAIL échec(s)"`)

**Interfaces:**
- Produces : variables d'environnement de `stalmail-web` `MAIL_DOMAIN`, `MTA_STS` (`on`|`off`), `AUTOCONFIG` (`on`|`off`), lues dans `.env` (défaut `off`).

- [ ] **Step 1: Tests (rouge)**

Dans `tests/stack.sh`, avant la ligne finale :

```bash
# 0.3 : snippets MTA-STS et autoconfiguration valides dans toutes les combinaisons (Review Focus 5 : clés absentes → off)
for m in on off; do for a in on off; do
  t "Caddyfile valide (MTA_STS=$m, AUTOCONFIG=$a)" \
    dc run --rm --no-deps -e MAIL_DOMAIN=example.test -e "MTA_STS=$m" -e "AUTOCONFIG=$a" --entrypoint caddy stalmail-web validate --config /etc/caddy/Caddyfile
done; done
t "compose : MTA_STS et AUTOCONFIG à off sans clé dans .env" \
  bash -c 'docker compose -p '"$P"' --env-file "$1" config | grep -qE "MTA_STS: .?off" && docker compose -p '"$P"' --env-file "$1" config | grep -qE "AUTOCONFIG: .?off"' _ "$ENVF"
```

Note : `$ENVF` de stack.sh n'a pas `MAIL_DOMAIN` ; le compose doit fournir un défaut vide accepté par Caddy (`MAIL_DOMAIN: ${MAIL_DOMAIN:-}` ; les snippets `off` ne l'utilisent pas).

Run: `bash tests/stack.sh 2>&1 | grep -E '^(not ok|# )'`
Expected: les 5 nouveaux tests `not ok` (snippets absents → validation identique mais `config` sans MTA_STS ; au moins le test compose échoue, et `MTA_STS=on` ne crée aucun site — vérifier que le test compose est rouge).

- [ ] **Step 2: Implémenter**

`docker-compose.yml`, dans `stalmail-web.environment`, après `ACME_DIRECTORY: …` :

```yaml
      # 0.3 : services activés par install.sh quand leurs noms désignent ce serveur (spec 2026-10-16).
      MAIL_DOMAIN: ${MAIL_DOMAIN:-}
      MTA_STS: ${MTA_STS:-off}
      AUTOCONFIG: ${AUTOCONFIG:-off}
```

Fin du `Caddyfile` :

```
# MTA-STS et autoconfiguration (spec 2026-10-16) : un site par service, activé par install.sh (on/off dans .env)
# seulement quand le nom désigne ce serveur ; contenu servi par Stalwart, réponses isolées (sandbox).
(mta-sts-on) {
	https://mta-sts.{$MAIL_DOMAIN} {
		import tls-{$TLS_MODE}
		header -Server
		handle /.well-known/mta-sts.txt {
			header Content-Security-Policy "sandbox; default-src 'none'"
			header X-Content-Type-Options "nosniff"
			reverse_proxy stalwart:8080
		}
		respond 404
	}
}

(mta-sts-off) {
}

(autoconfig-on) {
	https://autoconfig.{$MAIL_DOMAIN}, https://autodiscover.{$MAIL_DOMAIN} {
		import tls-{$TLS_MODE}
		header -Server
		@auto path /mail/config-v1.1.xml /.well-known/autoconfig/mail/config-v1.1.xml /.well-known/mail-v1.xml /autodiscover/* /Autodiscover/* /AutoDiscover/*
		handle @auto {
			header Content-Security-Policy "sandbox; default-src 'none'"
			header X-Content-Type-Options "nosniff"
			reverse_proxy stalwart:8080
		}
		respond 404
	}
}

(autoconfig-off) {
}

import mta-sts-{$MTA_STS}
import autoconfig-{$AUTOCONFIG}
```

- [ ] **Step 3: Vérifier le vert**

Run: `bash tests/stack.sh 2>&1 | grep -E '^(not ok|# )' && bash tests/e2e-web.sh 2>&1 | grep -E 'passed|failed'`
Expected: stack `0 échec(s)` ; e2e-web `51 passed` (le webmail n'est pas affecté).

Si `caddy validate` échoue dans le conteneur faute de résolution de `stalwart` : c'est sans incidence (validate ne résout pas les amonts) ; si ce n'est pas la cause, lire l'erreur avant de modifier le snippet.

- [ ] **Step 4: Commit**

```bash
git add Caddyfile docker-compose.yml tests/stack.sh
git commit -m "feat(caddy): sites MTA-STS et autoconfiguration activables (on/off), réponses en sandbox

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: `services_sync` (activation), installation et liste DNS manuelle

**Files:**
- Modify: `install.sh` (`ENV_KEYS`, section MTA-STS, `print_dns`, `cmd_install`)
- Test: `tests/e2e-install.sh` (section « Installation initiale »)

**Interfaces:**
- Consumes : `service_switch`, `points_here` (Task 1) ; `dns_docker_ready`, `dns_authority`, `dns_lookup`, `public_ip`, `env_set`, `env_get`, `compose`, `filter_dns_zone`.
- Produces :
  - `services_sync` : met `MTA_STS`/`AUTOCONFIG` dans `.env` et recrée `stalmail-web` si l'un change ; ne meurt pas sur une lecture DNS impossible (avertissement, état inchangé).
  - `print_dns` affiche aussi CNAME/TXT 0.3 quand `WEBMAIL_PORT = 443`, sinon les masque.

- [ ] **Step 1: Tests (rouge)**

Dans `tests/e2e-install.sh`, remplacer le test
`t "DNS : MX, SPF du domaine, 2 DKIM, DMARC, A (hôte hors zone en mode localhost)" test "$(grep -cE '^[^ ]+ +(MX|TXT|A) ' out-install.txt)" = 6`
par :

```bash
t "DNS : MX, SPF du domaine, 2 DKIM, DMARC, _mta-sts, _smtp._tls, A (hôte hors zone en mode localhost)" test "$(grep -cE '^[^ ]+ +(MX|TXT|A) ' out-install.txt)" = 8
t "DNS : CNAME mta-sts, autoconfig, autodiscover affichés" test "$(grep -cE '^(mta-sts|autoconfig|autodiscover)\.example\.test\. +CNAME ' out-install.txt)" = 3
t "DNS : pas de PACC (ua-auto-config)" bash -c '! grep -q ua-auto-config out-install.txt'
# Review Focus 1 : pas de serveur DNS pour example.test → rien activé, installation réussie
t "services : MTA_STS non activé sans DNS" bash -c '[[ $(bash -c "source ./install.sh; env_get MTA_STS") != on ]]'
```

Run: `bash tests/e2e-install.sh 2>&1 | grep -E '^(not ok|# )'`
Expected: les tests DNS (8 lignes, 3 CNAME) en `not ok` ; « pas de PACC » et « MTA_STS non activé » peuvent déjà passer.

- [ ] **Step 2: Implémenter**

`ENV_KEYS` : ajouter `MTA_STS AUTOCONFIG` à la fin de la liste (avant `)`).

Section MTA-STS d'`install.sh`, après `mta_sts_id` :

```bash
# Active dans Caddy les services dont les noms désignent ce serveur (spec 2026-10-16 §5).
# Lecture DNS impossible → état inchangé (ne jamais couper un service sur une panne de lecture).
services_sync() {
  local auth ip vm va vd mta auto changed=0
  if [[ ${WEBMAIL_PORT:-443} != 443 ]]; then
    mta=off auto=off
    [[ -n $(env_get MTA_STS) ]] || info "MTA-STS et autoconfiguration : désactivés (le webmail doit être sur le port 443)."
  else
    dns_docker_ready
    if ! auth=$(dns_authority) || ! vm=$(dns_lookup "$auth" A "mta-sts.$MAIL_DOMAIN") \
      || ! va=$(dns_lookup "$auth" A "autoconfig.$MAIL_DOMAIN") || ! vd=$(dns_lookup "$auth" A "autodiscover.$MAIL_DOMAIN"); then
      warn "MTA-STS et autoconfiguration : DNS de $MAIL_DOMAIN illisible, état inchangé"
      return 0
    fi
    ip=${PUBLIC_IP:-$(public_ip)}
    mta=$(service_switch 443 "$ip" "$MAIL_HOSTNAME" "$vm")
    auto=$(service_switch 443 "$ip" "$MAIL_HOSTNAME" "$va" "$vd")
  fi
  # Toujours écrit (le message « port ≠ 443 » ne s'affiche qu'une fois) ; recréation seulement si la valeur effective change.
  [[ $mta == "${MTA_STS:-off}" ]] || changed=1
  [[ $auto == "${AUTOCONFIG:-off}" ]] || changed=1
  env_set MTA_STS "$mta"; MTA_STS=$mta
  env_set AUTOCONFIG "$auto"; AUTOCONFIG=$auto
  if ((changed)); then
    compose up -d --no-deps --wait stalmail-web >/dev/null || die "le webmail ne redémarre pas après l'activation de MTA-STS ou de l'autoconfiguration"
    info "MTA-STS : $mta · autoconfiguration : $auto (webmail redémarré)"
  fi
}
```

`print_dns` : remplacer la ligne
`    | jq -r --arg d "$MAIL_DOMAIN" '.methodResponses[0][1].list[] | select(.name == $d) | .dnsZoneFile' | filter_dns_zone`
par
```bash
    | jq -r --arg d "$MAIL_DOMAIN" '.methodResponses[0][1].list[] | select(.name == $d) | .dnsZoneFile' | filter_dns_zone \
    | if [[ ${WEBMAIL_PORT:-443} == 443 ]]; then cat; else grep -vE '^(_?mta-sts|autoconfig|autodiscover)\.'; fi
```
et, avant la ligne `info "Ou laissez Stalwart les publier …"`, ajouter :
```bash
  [[ ${WEBMAIL_PORT:-443} != 443 ]] || info "MTA-STS et autoconfiguration (mta-sts, autoconfig, autodiscover) s'activent une fois ces noms publiés : relancez alors ./install.sh."
```

`cmd_install` : ajouter `services_sync` entre `provision` et `print_dns`.

- [ ] **Step 3: Vérifier le vert**

Run: `bash tests/unit.sh | tail -1 && shellcheck install.sh tests/*.sh scripts/*.sh && bash tests/e2e-install.sh 2>&1 | grep -E '^(not ok|# )'`
Expected: `0 échec(s)` partout.

- [ ] **Step 4: Commit**

```bash
git add install.sh tests/e2e-install.sh
git commit -m "feat(install): MTA-STS et autoconfiguration activés quand leurs noms désignent le serveur

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: `./install.sh dns` publie TLS-RPT, MTA-STS et les CNAME, puis active

**Files:**
- Modify: `install.sh` (`cmd_dns`, section MTA-STS)
- Test: `tests/e2e-install.sh` (section DNS automatique)

**Interfaces:**
- Consumes : `dns_service_list`, `name_free`, `points_here`, `services_sync`, `dns_decide`, `txt_of_family`, `zone_txt`, `dns_lookup`.
- Produces : `dns_wait_names <serveur> <ip> <nom>…` → 0 quand tous désignent le serveur (60 s max), 1 sinon.

- [ ] **Step 1: Tests e2e (rouge)**

Dans le fichier de zone de `tests/e2e-install.sh` (heredoc `dnstest/example.test.db`), ajouter la ligne :
```
autodiscover IN A 192.0.2.1
```
Juste après `run out-dns.txt ./install.sh dns` et les tests qui le suivent immédiatement (avant `keys() {`), ajouter :

```bash
# 0.3 : TLS-RPT, MTA-STS et CNAME publiés ; activation dans Caddy (Review Focus 3 : autodiscover occupé)
t "dns : _smtp._tls publié" bash -c 'grep -q "v=TLSRPTv1" <<<"$1"' _ "$(dig TXT _smtp._tls.example.test)"
t "dns : _mta-sts publié" bash -c 'grep -q "v=STSv1; id=" <<<"$1"' _ "$(dig TXT _mta-sts.example.test)"
t "dns : CNAME mta-sts → localhost" test "$(dig CNAME mta-sts.example.test)" = "localhost."
t "dns : CNAME autoconfig → localhost" test "$(dig CNAME autoconfig.example.test)" = "localhost."
t "dns : autodiscover occupé → laissé tel quel" test "$(dig A autodiscover.example.test)" = "192.0.2.1"
t "dns : autodiscover occupé signalé" grep -q "autodiscover.example.test est déjà utilisé" out-dns.txt
t "services : MTA_STS=on" test "$(envv MTA_STS)" = on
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
```

Après la ligne `docker rm -f "$COMPOSE_PROJECT_NAME-dns" >/dev/null` (fin de la section DNS), ajouter `unset DNS_CHECK_SERVER` (sinon les `./install.sh` suivants interrogent une IP morte, ~16 s chacun, et `services_sync` pourrait lire un autre conteneur qui reprend l'IP).

Run: `bash tests/e2e-install.sh 2>&1 | grep -E '^(not ok|# )'`
Expected: ces tests `not ok` (rien de publié ni activé) ; le reste `ok`. Le script peut s'arrêter sur `run out-dns-auto.txt` si `dns` échoue : lire alors le log affiché.

- [ ] **Step 2: Implémenter**

Section MTA-STS d'`install.sh`, après `services_sync` :

```bash
# Attend (60 s max) que les noms publiés désignent ce serveur sur le serveur faisant autorité.
dns_wait_names() {
  local auth=$1 ip=$2 n i ok
  shift 2
  for ((i = 0; i < 12; i++)); do
    ok=1
    for n in "$@"; do points_here "$ip" "$MAIL_HOSTNAME" <<<"$(dns_lookup "$auth" A "$n" || true)" || ok=0; done
    ((ok)) && return 0
    sleep 5
  done
  return 1
}
```

Dans `cmd_dns` :
- ajouter aux `local` : `tls_txt tlsrpt n v busy_m busy_c busy_d names`.
- remplacer la ligne `  list=$(dns_publish_list "$spf" "$dmarc")` par :

```bash
  # 0.3 : TLS-RPT (gardé s'il diffère, sauf accord) ; noms de service déjà pris par autre chose → exclus.
  tls_txt=$(dns_lookup "$auth" TXT "_smtp._tls.$MAIL_DOMAIN") || die "serveur DNS injoignable ($auth) : rien n'a été modifié"
  tlsrpt=$(dns_decide TLS-RPT "$(txt_of_family TLSRPTv1 <<<"$tls_txt")" "$(zone_txt "$zone" "_smtp._tls.$MAIL_DOMAIN" TLSRPTv1)")
  busy_m=ok busy_c=ok busy_d=ok
  if [[ ${WEBMAIL_PORT:-443} == 443 ]]; then
    for n in mta-sts autoconfig autodiscover; do
      v=$(dns_lookup "$auth" A "$n.$MAIL_DOMAIN") || die "serveur DNS injoignable ($auth) : rien n'a été modifié"
      if ! name_free "$ip" "$MAIL_HOSTNAME" "$v"; then
        warn "$n.$MAIL_DOMAIN est déjà utilisé (${v//$'\n'/, }) : non publié"
        case $n in mta-sts) busy_m=busy ;; autoconfig) busy_c=busy ;; autodiscover) busy_d=busy ;; esac
      fi
    done
  else
    info "MTA-STS et autoconfiguration non publiés : le webmail doit être sur le port 443."
  fi
  list=$(jq -cn --argjson a "$(dns_publish_list "$spf" "$dmarc")" \
    --argjson b "$(dns_service_list "$tlsrpt" "${WEBMAIL_PORT:-443}" "$busy_m" "$busy_c" "$busy_d")" '$a + $b')
```

- remplacer `  confirm "Publier ces enregistrements ?"` par :

```bash
  if jq -e '.mtaSts or .autoConfigLegacy or .autoDiscover' <<<"$list" >/dev/null; then
    info "Une fois ces noms visibles, le webmail redémarre quelques secondes pour les activer."
  fi
  confirm "Publier ces enregistrements ?"
```

- dans la branche succès, après la ligne `dkim_adopt "$did" || warn …`, ajouter :

```bash
    names=$(jq -r --arg d "$MAIL_DOMAIN" '[(if .mtaSts then "mta-sts." + $d else empty end),
      (if .autoConfigLegacy then "autoconfig." + $d else empty end), (if .autoDiscover then "autodiscover." + $d else empty end)] | join(" ")' <<<"$list")
    if [[ -n $names ]]; then
      # shellcheck disable=SC2086 # liste de noms sans espace
      dns_wait_names "$auth" "$ip" $names || warn "noms pas encore visibles ($names) : relancez ./install.sh dans quelques minutes"
      services_sync
    fi
```

- [ ] **Step 3: Vérifier le vert**

Run: `shellcheck install.sh tests/*.sh scripts/*.sh && bash tests/unit.sh | tail -1 && bash tests/e2e-install.sh 2>&1 | grep -E '^(not ok|# )'`
Expected: `0 échec(s)` partout (les tests 0.2 du DNS restent verts : SPF gardé, MX intact, etc.).

- [ ] **Step 4: Commit**

```bash
git add install.sh tests/e2e-install.sh
git commit -m "feat(install): dns publie TLS-RPT, MTA-STS et les CNAME d'autoconfiguration, puis les active

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: `./install.sh mta-sts enforce|testing`

**Files:**
- Modify: `install.sh` (section MTA-STS ; `main` ; en-tête `# Usage`)
- Test: `tests/e2e-install.sh` (section DNS)

**Interfaces:**
- Consumes : `stalwart_api`, `dns_tasks`, `dns_wait`, `filter_dns_zone`, `zone_txt`, `mta_sts_id`.
- Produces : `mta_policy` → politique servie (stdout) via `https://mta-sts.$MAIL_DOMAIN` résolu sur 127.0.0.1 (certificat vérifié sauf `TLS_MODE=internal`), code ≠ 0 sinon ; `cmd_mta_sts <enforce|testing>`.

- [ ] **Step 1: Tests e2e (rouge)**

Dans la section DNS de `tests/e2e-install.sh`, **avant** `run out-dns.txt ./install.sh dns` (MTA-STS pas encore actif) :

```bash
# Review Focus 4 : enforce refusé tant que MTA-STS n'est pas actif
if ./install.sh mta-sts enforce >out-sts0.txt 2>&1; then rc=0; else rc=$?; fi
t "mta-sts : refusé si inactif" test "$rc" != 0
mtamode() { echo '[["x:MtaSts/get",{"ids":["singleton"]},"g"]]' | api | jq -r '.methodResponses[0][1].list[0].mode'; }
t "mta-sts : mode resté testing" test "$(mtamode)" = testing
```

Après les tests de Task 4 (après `t "autodiscover : POST Outlook servi" …`) :

```bash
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
```

Run: `bash tests/e2e-install.sh 2>&1 | grep -E '^(not ok|# )'`
Expected: « refusé si inactif » peut passer (usage inconnu → code ≠ 0) ; les tests enforce `not ok` ou arrêt sur `run out-sts1.txt` (commande inconnue).

- [ ] **Step 2: Implémenter**

Section MTA-STS d'`install.sh`, après `dns_wait_names` :

```bash
# Politique MTA-STS servie par ce serveur (Caddy) ; certificat vérifié sauf en TLS interne (localhost).
mta_policy() {
  local -a k=()
  [[ ${TLS_MODE:-auto} != internal ]] || k=(-k)
  curl -fsS "${k[@]}" --max-time 10 --resolve "mta-sts.$MAIL_DOMAIN:443:127.0.0.1" "https://mta-sts.$MAIL_DOMAIN/.well-known/mta-sts.txt"
}

# ./install.sh mta-sts enforce|testing (spec 2026-10-16 §7). Le changement de mode change l'id du TXT _mta-sts.
cmd_mta_sts() {
  local mode=${1:-} cur resp did dmode before reason old new i
  [[ $mode == enforce || $mode == testing ]] || die "usage : $0 mta-sts enforce|testing"
  load_env
  API_AUTH=$STALWART_ADMIN
  [[ ${MTA_STS:-off} == on ]] || die "MTA-STS n'est pas actif (mta-sts.$MAIL_DOMAIN doit désigner ce serveur, port 443) : voir ./install.sh status"
  mta_policy >/dev/null || die "la politique n'est pas servie en HTTPS sur mta-sts.$MAIL_DOMAIN : rien n'a été modifié"
  # En enforce, un certificat SMTP invalide bloque le courrier entrant : le vérifier d'abord (sauf TLS interne, localhost).
  if [[ $mode == enforce && ${TLS_MODE:-auto} != internal ]]; then
    openssl s_client -starttls smtp -connect 127.0.0.1:25 -servername "$MAIL_HOSTNAME" -verify_hostname "$MAIL_HOSTNAME" \
      -verify_return_error </dev/null >/dev/null 2>&1 \
      || die "certificat SMTP de $MAIL_HOSTNAME invalide (port 25) : enforce bloquerait le courrier entrant ; rien n'a été modifié"
  fi
  cur=$(jq -cn '[["x:MtaSts/get", {ids: ["singleton"]}, "g"]]' | stalwart_api | jq -r '.methodResponses[0][1].list[0].mode') \
    || die "Stalwart injoignable"
  if [[ $cur == "$mode" ]]; then info "MTA-STS déjà en mode $mode."; return 0; fi
  old=$(jq -cn --arg n "$MAIL_DOMAIN" '[["x:Domain/query", {filter: {name: $n}}, "q"],
      ["x:Domain/get", {"#ids": {resultOf: "q", name: "x:Domain/query", path: "/ids"}, properties: ["dnsZoneFile"]}, "d"]]' \
    | stalwart_api | jq -r '.methodResponses[1][1].list[0].dnsZoneFile' | filter_dns_zone | grep -E '^_mta-sts\.' | mta_sts_id) || old=""
  jq -cn --arg m "$mode" '[["x:MtaSts/set", {update: {singleton: {mode: $m}}}, "u"],
      ["x:Action/set", {create: {a: {"@type": "ReloadSettings"}}}, "r"]]' | stalwart_api >/dev/null \
    || die "changement de mode refusé par Stalwart"
  info "MTA-STS : mode $mode."
  # Le rechargement peut ne pas être instantané : attendre le nouvel id avant de publier (sinon l'ancien repartirait).
  for ((i = 0; i < 10; i++)); do
    resp=$(jq -cn --arg n "$MAIL_DOMAIN" '[["x:Domain/query", {filter: {name: $n}}, "q"],
        ["x:Domain/get", {"#ids": {resultOf: "q", name: "x:Domain/query", path: "/ids"}, properties: ["dnsManagement", "dnsZoneFile"]}, "d"]]' \
      | stalwart_api) || die "Stalwart injoignable"
    new=$(jq -r '.methodResponses[1][1].list[0].dnsZoneFile' <<<"$resp" | filter_dns_zone | grep -E '^_mta-sts\.' | mta_sts_id)
    [[ -n $new && $new != "$old" ]] && break
    sleep 1
  done
  [[ -n $new && $new != "$old" ]] || die "Stalwart n'a pas pris en compte le mode $mode (id inchangé) : relancez ./install.sh mta-sts $mode"
  did=$(jq -r '.methodResponses[1][1].list[0].id' <<<"$resp")
  dmode=$(jq -r '.methodResponses[1][1].list[0].dnsManagement["@type"]' <<<"$resp")
  if [[ $dmode == Automatic ]]; then
    before=$(dns_tasks "$did" | jq -c '[.[] | select(.status["@type"] == "Failed") | .id]') || die "Stalwart injoignable"
    jq -cn --arg i "$did" '[["x:Task/set", {create: {t: {"@type": "DnsManagement", domainId: $i, updateRecords: {mtaSts: true}}}}, "t"]]' \
      | stalwart_api >/dev/null || die "republication du TXT _mta-sts refusée par Stalwart"
    if reason=$(dns_wait "$did" "$before"); then
      info "✓ TXT _mta-sts republié."
    else
      die "republication du TXT _mta-sts en échec : ${reason:-délai dépassé} ; relancez ./install.sh mta-sts $mode"
    fi
  else
    info "Publiez ce TXT chez votre fournisseur (il remplace l'ancien) :"
    jq -r '.methodResponses[1][1].list[0].dnsZoneFile' <<<"$resp" | filter_dns_zone | grep -E '^_mta-sts\.'
  fi
}
```

`main` : ajouter `mta-sts) shift; cmd_mta_sts "$@" ;;` après `dns) cmd_dns ;;` ; usage → `"usage : $0 [install|status|dns|mta-sts enforce|testing|backup|upgrade <version>]"` ; en-tête `# Usage :` aligné.

- [ ] **Step 3: Vérifier le vert**

Run: `shellcheck install.sh tests/*.sh scripts/*.sh && bash tests/e2e-install.sh 2>&1 | grep -E '^(not ok|# )'`
Expected: `0 échec(s)`.

Si « id changé » échoue alors que le mode est bien `enforce` : vérifier dans les journaux Stalwart que la tâche a publié (`dns.record-created`) avant de toucher au code ; l'id dépend du mode (fait vérifié).

- [ ] **Step 4: Commit**

```bash
git add install.sh tests/e2e-install.sh
git commit -m "feat(install): ./install.sh mta-sts enforce|testing, republication du TXT _mta-sts

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: `./install.sh status`

**Files:**
- Modify: `install.sh` (section MTA-STS ; `cmd_status`)
- Test: `tests/unit.sh`, `tests/e2e-install.sh`

**Interfaces:**
- Consumes : `service_switch`, `points_here`, `mta_policy`, `mta_sts_id`, `filter_dns_zone`, `zone_txt`, `dns_lookup`, `dns_authority`.
- Produces : `services_report <port> <mode> <mta on|off> <mta_pts 0|1> <auto on|off> <auto_pts 0|1> <policy_ok 0|1> <id_stalwart> <id_publié>` → lignes `info`/`warn` ; `services_status` (lecture, ne meurt jamais).

- [ ] **Step 1: Tests (rouge)**

`tests/unit.sh` :

```bash
MAIL_DOMAIN=ex.fr # unit.sh tourne en set -u
sr() { services_report "$@" 2>&1; }
t "status services : port ≠ 443" eq "$(sr 8443 testing off 0 off 0 0 "" "")" "MTA-STS et autoconfiguration : indisponibles (webmail sur le port 8443, 443 requis)"
t "status services : tout actif et conforme" eq "$(sr 443 testing on 1 on 1 1 42 42)" $'MTA-STS : actif, mode testing\nAutoconfiguration : active'
t "status services : nom prêt mais non activé" has "$(sr 443 testing off 1 off 0 0 42 "")" "Attention : mta-sts.ex.fr désigne ce serveur mais n'est pas activé : relancez ./install.sh"
t "status services : inactif, nom absent" has "$(sr 443 testing off 0 off 0 0 42 "")" "MTA-STS : inactif (mta-sts.ex.fr ne désigne pas ce serveur)"
t "status services : politique non servie" has "$(sr 443 testing on 1 off 0 0 42 42)" "Attention : politique MTA-STS non servie en HTTPS"
t "status services : id publié différent" has "$(sr 443 enforce on 1 off 0 1 7 42)" "Attention : TXT _mta-sts (id 42) différent de celui de Stalwart (id 7)"
```

`tests/e2e-install.sh`, section DNS, juste après les tests qui suivent `run out-dns-status.txt ./install.sh status` (0.2) :

```bash
t "status : MTA-STS actif" grep -q "MTA-STS : actif, mode testing" out-dns-status.txt
t "status : autoconfiguration active" grep -q "Autoconfiguration : active" out-dns-status.txt
```

Run: `bash tests/unit.sh 2>&1 | grep '^not ok'`
Expected: les 6 tests `status services` `not ok`.

- [ ] **Step 2: Implémenter**

Section MTA-STS, après `cmd_mta_sts` :

```bash
services_report() {
  local port=$1 mode=$2 mta=$3 mpts=$4 auto=$5 apts=$6 pol=$7 ids=$8 idp=$9
  if [[ $port != 443 ]]; then info "MTA-STS et autoconfiguration : indisponibles (webmail sur le port $port, 443 requis)"; return; fi
  if [[ $mta == on ]]; then
    info "MTA-STS : actif, mode $mode"
    ((pol)) || warn "politique MTA-STS non servie en HTTPS sur mta-sts.$MAIL_DOMAIN (certificat ?)"
    [[ -z $ids || $ids == "$idp" ]] || warn "TXT _mta-sts (id ${idp:-absent}) différent de celui de Stalwart (id $ids) : relancez ./install.sh dns, ou publiez le TXT affiché par ./install.sh"
  elif ((mpts)); then warn "mta-sts.$MAIL_DOMAIN désigne ce serveur mais n'est pas activé : relancez ./install.sh"
  else info "MTA-STS : inactif (mta-sts.$MAIL_DOMAIN ne désigne pas ce serveur)"; fi
  if [[ $auto == on ]]; then info "Autoconfiguration : active"
  elif ((apts)); then warn "autoconfig.$MAIL_DOMAIN et autodiscover.$MAIL_DOMAIN désignent ce serveur mais ne sont pas activés : relancez ./install.sh"
  else info "Autoconfiguration : inactive (autoconfig.$MAIL_DOMAIN et autodiscover.$MAIL_DOMAIN doivent désigner ce serveur)"; fi
}

services_status() {
  local auth ip mode resp zone vm va vd mpts=0 apts=0 pol=0 ids="" idp=""
  if [[ ${WEBMAIL_PORT:-443} != 443 ]]; then services_report "$WEBMAIL_PORT" "" off 0 off 0 0 "" ""; return 0; fi
  resp=$(jq -cn --arg n "$MAIL_DOMAIN" '[["x:MtaSts/get", {ids: ["singleton"]}, "m"], ["x:Domain/query", {filter: {name: $n}}, "q"],
      ["x:Domain/get", {"#ids": {resultOf: "q", name: "x:Domain/query", path: "/ids"}, properties: ["dnsZoneFile"]}, "d"]]' \
    | stalwart_api 2>/dev/null) || { warn "MTA-STS : état illisible dans Stalwart"; return 0; }
  mode=$(jq -r '.methodResponses[0][1].list[0].mode' <<<"$resp")
  zone=$(jq -r '.methodResponses[2][1].list[0].dnsZoneFile' <<<"$resp" | filter_dns_zone)
  ids=$(zone_txt "$zone" "_mta-sts.$MAIL_DOMAIN" STSv1 | mta_sts_id)
  ip=${PUBLIC_IP:-$(public_ip)}
  if auth=$(dns_authority 2>/dev/null) && vm=$(dns_lookup "$auth" A "mta-sts.$MAIL_DOMAIN") \
    && va=$(dns_lookup "$auth" A "autoconfig.$MAIL_DOMAIN") && vd=$(dns_lookup "$auth" A "autodiscover.$MAIL_DOMAIN"); then
    points_here "$ip" "$MAIL_HOSTNAME" <<<"$vm" && mpts=1
    points_here "$ip" "$MAIL_HOSTNAME" <<<"$va" && points_here "$ip" "$MAIL_HOSTNAME" <<<"$vd" && apts=1
    idp=$(dns_lookup "$auth" TXT "_mta-sts.$MAIL_DOMAIN" | txt_of_family STSv1 | mta_sts_id)
  else
    warn "MTA-STS : DNS de $MAIL_DOMAIN illisible"
  fi
  [[ ${MTA_STS:-off} != on ]] || ! mta_policy >/dev/null 2>&1 || pol=1
  services_report 443 "$mode" "${MTA_STS:-off}" "$mpts" "${AUTOCONFIG:-off}" "$apts" "$pol" "$ids" "$idp"
}
```

`cmd_status` : après `dns_status`, ajouter `services_status`.

- [ ] **Step 3: Vérifier le vert**

Run: `bash tests/unit.sh | tail -1 && shellcheck install.sh tests/*.sh scripts/*.sh && bash tests/e2e-install.sh 2>&1 | grep -E '^(not ok|# )'`
Expected: `0 échec(s)`. (`has` vient du bloc 0.2 de unit.sh.)

- [ ] **Step 4: Commit**

```bash
git add install.sh tests/unit.sh tests/e2e-install.sh
git commit -m "feat(install): status affiche MTA-STS et l'autoconfiguration

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Documentation

**Files:**
- Modify: `README.md`, `CHANGELOG.md`

- [ ] **Step 1: README**

Tableau « Exploitation », après la ligne `./install.sh dns` :

```markdown
| `./install.sh mta-sts enforce` | MTA-STS en mode strict, après observation des rapports TLS-RPT (`testing` pour revenir) |
```

Nouvelle section après « ### DNS automatique » :

```markdown
### MTA-STS et autoconfiguration

- **MTA-STS** : les serveurs qui vous écrivent exigent une connexion chiffrée valide. Démarre en `testing` (les problèmes sont signalés dans les rapports TLS-RPT reçus sur `postmaster@`, le courrier est livré) ; `./install.sh mta-sts enforce` une fois les rapports propres.
- **Autoconfiguration** : Thunderbird et Outlook se configurent avec l'adresse et le mot de passe.
- Exige le webmail sur le port 443. Enregistrements : CNAME `mta-sts`, `autoconfig`, `autodiscover` vers le nom d'hôte, TXT `_mta-sts` et `_smtp._tls` (affichés par `./install.sh`, publiés par `./install.sh dns`). Chaque nom n'est activé (certificat Let's Encrypt) qu'une fois qu'il désigne ce serveur : en DNS manuel, relancez `./install.sh` après les avoir créés.
- Un nom déjà utilisé par autre chose n'est pas touché par `./install.sh dns`.
- `./install.sh mta-sts enforce` vérifie d'abord la politique servie et le certificat SMTP du port 25 : un certificat invalide en enforce bloquerait le courrier entrant.
```

- [ ] **Step 2: CHANGELOG** (sous `## [Unreleased]`)

```markdown
### Ajouté
- MTA-STS (mode `testing`, `./install.sh mta-sts enforce|testing`) et TLS-RPT : les serveurs qui vous écrivent exigent un chiffrement valide.
- Autoconfiguration des clients : Thunderbird (`autoconfig.`) et Outlook (`autodiscover.`).
- Ces noms sont servis par Caddy et activés dès qu'ils désignent le serveur ; `./install.sh dns` les publie ; `./install.sh status` en rend compte.

### Migration
- DNS automatique : relancez `./install.sh dns`.
- DNS manuel : créez les enregistrements affichés par `./install.sh` (CNAME `mta-sts`, `autoconfig`, `autodiscover`, TXT `_mta-sts`, `_smtp._tls`), puis relancez `./install.sh`.
- Webmail sur un autre port que 443 : rien ne change (services indisponibles).
```

- [ ] **Step 3: Vérifier**

Run: `bash tests/unit.sh | tail -1 && shellcheck install.sh tests/*.sh scripts/*.sh`
Expected: `0 échec(s)`.

- [ ] **Step 4: Commit**

```bash
git add README.md CHANGELOG.md
git commit -m "docs: MTA-STS et autoconfiguration (README, CHANGELOG)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Acceptation sur getstalmail.com (avec l'utilisateur)

Pas de code. Après fusion et publication de la 0.3.0, avec l'accord de l'utilisateur :

- [ ] `STALMAIL_ASSUME_YES=1 ./install.sh upgrade 0.3.0`, puis `./install.sh dns` dans un terminal (questions éventuelles). Attendu : `_mta-sts` et `mta-sts` créés, `autoconfig`/`autodiscover` déjà corrects, `MTA_STS=on`, `AUTOCONFIG=on`.
- [ ] `./install.sh status` : MTA-STS actif, mode testing ; autoconfiguration active ; ids identiques.
- [ ] Un testeur MTA-STS public lit la politique ; Thunderbird configure un compte depuis l'adresse seule.
