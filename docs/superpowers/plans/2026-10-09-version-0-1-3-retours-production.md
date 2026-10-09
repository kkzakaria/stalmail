# Version 0.1.3 — Retours de l'essai en production — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Corriger ce qu'a révélé le premier essai en production (serveur Hetzner, `mail.getstalmail.com`, 2026-10-08/09) et publier la version 0.1.3.

**Architecture:** Deux tâches portent sur `install.sh` :
- la configuration de Stalwart par son API d'administration : DKIM sans rotation, journaux sur la sortie standard, nom affiché du premier utilisateur ;
- les diagnostics : clés DKIM absentes du DNS, nouveaux essais du port 25.

Deux tâches portent sur le webmail : aide pour plusieurs destinataires, en-tête de message sur téléphone. La dernière tâche fait passer la version à 0.1.3.

**Tech Stack:** Bash (`install.sh`, `jq`, `curl`), Stalwart `v0.16.24` (API JMAP d'administration `urn:stalwart:jmap`), React 19, TypeScript 7, Vitest 5, Playwright.

**Spec:** `docs/superpowers/specs/2026-09-30-stalmail-design.md` (rév. 9) — §4.5 (configuration de Stalwart par `install.sh`), §6 (délivrabilité, `status`), §7.5 (accessibilité), §10 (versionnage).

**Méthode** : contrairement aux plans 4c, 4d et 0.1.1, le code n'a pas été assemblé dans un brouillon. Les comportements de Stalwart ont été vérifiés en direct sur le Stalwart de dev (voir le tableau). Les extraits de code ci-dessous sont la cible. L'implémenteur les valide par les tests indiqués et les ajuste au code réel s'il le faut, en signalant tout écart dans son rapport.

**Déjà fait sur la branche `v013-finitions-prod`** (commit `b06f33e`) : l'ouverture d'une feuille ne fait plus sauter l'écran principal sur téléphone. Le test Playwright correspondant est dans `web/e2e/settings.spec.ts`.

## Constats de l'essai (source des tâches)

| Constat | Tâche |
|---|---|
| Stalwart renouvelle ses clés DKIM tous les 90 jours (`rotateAfter` 7776000000) sans les publier dans le DNS : DKIM échouera au bout de 90 jours | 1, 2 |
| `docker compose logs stalwart` est vide : impossible de diagnostiquer une remise | 1 |
| Le premier utilisateur n'a pas de nom affiché : `From: <postmaster@getstalmail.com>` | 1 |
| Le test du port 25 a échoué une fois pendant l'installation, puis réussi à chaque nouvel essai | 2 |
| Le compositeur n'indique pas qu'on peut mettre plusieurs adresses (virgule ou point-virgule) | 3 |
| Sur téléphone, la date de l'en-tête d'un message replié chevauche une adresse longue | 4 |

## Sources vérifiées

| Comportement | Documentation | Confirmation (Stalwart de dev, 2026-10-09) |
|---|---|---|
| `dkimManagement` : `{"@type":"Manual"}` ou `{"@type":"Automatic", …}`. `rotateAfter: 0` est refusé (`invalidPatch`). | https://stalw.art/docs/domains/dkim-rotation | Passer en `Manual` garde les 2 `DkimSignature` en `stage: "active"`, avec `nextTransitionAt: null`. `dnsZoneFile` les liste toujours. |
| Un domaine créé directement en `Manual` n'a aucune clé. En `Automatic`, les clés sont générées de façon asynchrone (une par algorithme ; la RSA arrive quelques secondes après la Ed25519). | idem | Créé en `Automatic`, puis passé en `Manual` : clés générées une fois, jamais renouvelées. |
| `x:DkimSignature/get {ids: null, properties: ["selector","stage","domainId","publicKey"]}` | idem | Exemple : `{"selector":"v1-ed25519-20260930","stage":"active","@type":"Dkim1Ed25519Sha256","publicKey":"Y3TJ…=","domainId":"b"}` |
| Journaux sur la sortie standard : `x:Tracer` de type `Stdout` (`enable`, `level`). Au départ, seul un `Tracer` de type `Log` existe et écrit dans un fichier. | https://stalw.art/docs/telemetry/tracing/console | `x:Tracer/set {"create":{"t":{"@type":"Stdout","enable":true,"level":"info"}}}`. **Redémarrage nécessaire**, après quoi `docker logs` affiche l'écoute SMTP, `smtp.ehlo`, `smtp.mail-from` et SPF. |
| Nom affiché par défaut : champ `description` de `x:Account` (type `User`) | https://stalw.art/docs/ref/object/account | Compte créé avec `description: "Prénom Nom"` : `Identity/get` renvoie `name: "Prénom Nom"`. |
| `install.sh upgrade` ne relance pas `provision` | `install.sh` (`cmd_upgrade`) | Lecture du code : après une mise à jour, il faut relancer `./install.sh` (idempotent, voir README) pour appliquer la nouvelle configuration. |

## Écarts et décisions

1. **Rotation DKIM coupée (`Manual`)** plutôt que publiée automatiquement : stalmail ne gère pas le DNS de l'utilisateur. Les clés générées à l'installation restent valables indéfiniment. Pour les changer, la procédure est manuelle et documentée dans le README.
2. **Vérification DKIM dans `status`** par une requête DNS-over-HTTPS (`https://dns.google/resolve`) avec `curl`, déjà requis. `dig` n'est pas installé sur Debian minimal, et `getent` ne lit pas les TXT. Sans réseau, la vérification est sautée avec un avertissement.
3. **Journaux au niveau `info`**, le niveau de la documentation : connexions, remises, SPF/DKIM/DMARC. La rotation est confiée à Docker (pilote `json-file`).
4. **Installations existantes** : la note de migration de 0.1.3 demande de relancer `./install.sh` une fois après `upgrade`. Cela passe le DKIM en `Manual` et ajoute le traceur. Le nom affiché d'un compte existant n'est pas modifié : il se règle dans Réglages → Profil.
5. **Nom affiché facultatif** : demandé en mode interactif, il peut être laissé vide. En mode non interactif, il est lu dans `ADMIN_NAME` s'il est défini.

## Global Constraints

- Secrets jamais en argument de processus (`stalwart_api` lit `API_AUTH` par un fichier netrc ; `jq` reçoit les secrets par `env.`).
- `install.sh` reste idempotent : relancé, il ne recrée rien et ne redémarre Stalwart que s'il a ajouté le traceur.
- Toutes les chaînes UI du webmail en français dans `web/src/strings.ts`.
- Aucune nouvelle dépendance.
- Vérification de type : `npx tsc --noEmit` ou `npm run build`, **jamais `tsc -b`**.
- ShellCheck sans remarque nouvelle sur `install.sh` et `tests/*.sh`.
- Commits signés (configuration git globale) ; ne jamais passer `--no-gpg-sign`.
- Chaque tâche se termine par ses tests verts : tâches 1-2 `bash tests/unit.sh` et `bash tests/e2e-install.sh` ; tâches 3-4 `cd web && npm run build && npm test` et `bash tests/e2e-web.sh` ; tâche 5 tout.

## Review Focus

- **`install.sh` relancé sur une installation existante** (déjà en `Automatic`, un traceur `Stdout` déjà présent) : rien n'est recréé, pas de redémarrage inutile — tâche 1 (e2e-install : second passage).
- **Clés DKIM pas encore générées** quand `provision` s'exécute (génération asynchrone) : `install.sh` attend les deux clés avant de passer en `Manual`, sinon le domaine resterait sans RSA — tâche 1.
- **Nom affiché avec guillemets, accents ou apostrophe** (« Zoé O'Brien ») : transmis tel quel par `jq --arg`, jamais interprété par le shell — tâche 1 (unitaire de la construction JSON).
- **DNS injoignable ou TXT découpé en plusieurs chaînes** (une clé RSA de 400 caractères arrive en morceaux `"…" "…"`) : le contrôle recolle les morceaux et ne déclare pas « absente » une clé présente — tâche 2 (unitaire).
- **Adresse sans espace très longue sur téléphone** (`postmaster@getstalmail.com` dans 390 px) : coupée par des points de suspension, jamais sous la date — tâche 4 (Playwright 390 px).

---

## Structure des fichiers

| Fichier | Rôle |
|---|---|
| `install.sh` | `configure_env` (`ADMIN_NAME`), `provision` (DKIM `Manual`, traceur `Stdout`, `description`), `probe_port25` (3 essais), `dkim_dns_report` et appel dans `deliverability`. |
| `tests/unit.sh` | Fonctions pures : `account_json`, `dkim_dns_report`, `probe_port25`. |
| `tests/e2e-install.sh` | Installation réelle : DKIM `Manual`, traceur, journaux non vides, nom affiché, second passage sans redémarrage. |
| `web/src/strings.ts`, `web/src/ui/Composer.tsx` | Aide sur les destinataires. |
| `web/src/app/format.ts` (+ test), `web/src/ui/Reader.tsx`, `web/src/mail.css` | En-tête de message sur téléphone. |
| `web/e2e/compose.spec.ts`, `web/e2e/reader.spec.ts` | Scénarios Playwright. |
| `VERSION`, `web/package.json`, `web/package-lock.json`, `CHANGELOG.md`, `README.md` | Version 0.1.3, documentation. |

---

### Task 1: `install.sh` — DKIM sans rotation, journaux visibles, nom affiché

**Files:**
- Modify: `install.sh` (`ENV_KEYS` ligne ~156, `configure_env` ~216, `provision` ~363)
- Test: `tests/unit.sh`, `tests/e2e-install.sh`

**Interfaces:**
- Produces: `account_json LOCAL_PART DOMAIN_ID NAME` (affiche le JSON du compte, `description` seulement si NAME non vide ; le mot de passe vient de `env.PASS`) ; `provision_dkim DOMAIN_ID` ; `provision_tracer` (code retour 0 s'il a créé le traceur, 1 s'il existait) ; variable `.env` `ADMIN_NAME`.

- [ ] **Step 1: Tests unitaires (échouent)** — ajouter à `tests/unit.sh`, après la section `webmail_origin` :

```bash
# account_json (Review Focus : nom avec apostrophe, guillemets, accents)
t "account_json : description si nom" eq "$(PASS=s account_json zoe b "Zoé O'Brien \"Z\"" | jq -r .description)" "Zoé O'Brien \"Z\""
t "account_json : pas de description sans nom" eq "$(PASS=s account_json zoe b "" | jq -c 'has("description")')" "false"
t "account_json : secret lu dans PASS" eq "$(PASS='p$1' account_json zoe b "" | jq -r '.credentials["0"].secret')" 'p$1'
t "account_json : alias postmaster et abuse" eq "$(PASS=s account_json zoe b "" | jq -c '[.aliases[].name]')" '["postmaster","abuse"]'
```

- [ ] **Step 2:** `bash tests/unit.sh` → les 4 nouveaux tests échouent (`account_json: command not found`).

- [ ] **Step 3: Implémentation** dans `install.sh`.

`ENV_KEYS` : ajouter `ADMIN_NAME` après `ADMIN_EMAIL_PASSWORD`.

`configure_env`, juste après `for k in MAIL_HOSTNAME MAIL_DOMAIN ADMIN_EMAIL; do env_set "$k" "${!k}"; done` :

```bash
  # Nom affiché du premier utilisateur (From:) : facultatif, demandé une fois.
  ADMIN_NAME=${ADMIN_NAME:-$(env_get ADMIN_NAME)}
  if [[ -z $ADMIN_NAME && -t 0 && -z $(env_get ADMIN_EMAIL_PASSWORD) ]]; then
    read -r -p "Nom affiché du premier utilisateur (ex. Marie Dupont, vide pour passer) : " ADMIN_NAME
  fi
  env_set ADMIN_NAME "$ADMIN_NAME"
```

(La condition `-z $(env_get ADMIN_EMAIL_PASSWORD)` limite la question à la première installation. Une relance ne la pose pas.)

Avant `provision()`, ajouter :

```bash
account_json() {
  jq -cn --arg n "$1" --arg d "$2" --arg name "$3" '{"@type": "User", name: $n, domainId: $d,
      credentials: {"0": {"@type": "Password", secret: env.PASS}},
      aliases: {"0": {name: "postmaster", domainId: $d}, "1": {name: "abuse", domainId: $d}}}
    + (if $name == "" then {} else {description: $name} end)'
}

# DKIM : clés générées par Stalwart à la création du domaine (Automatic, asynchrone), puis rotation coupée
# (Manual) : stalmail ne publie pas le DNS, une clé renouvelée sans publication casserait DKIM.
provision_dkim() {
  local n mode
  for _ in $(seq 30); do
    n=$(jq -cn '[["x:DkimSignature/get", {ids: null, properties: ["domainId", "stage"]}, "g"]]' | stalwart_api \
      | jq --arg d "$1" '[.methodResponses[0][1].list[] | select(.domainId == $d and .stage == "active")] | length')
    ((n >= 2)) && break
    sleep 1
  done
  ((n >= 2)) || die "Stalwart n'a pas généré les clés DKIM du domaine"
  mode=$(jq -cn --arg i "$1" '[["x:Domain/get", {ids: [$i], properties: ["dkimManagement"]}, "g"]]' | stalwart_api \
    | jq -r '.methodResponses[0][1].list[0].dkimManagement["@type"]')
  if [[ $mode != Manual ]]; then
    jq -cn --arg i "$1" '[["x:Domain/set", {update: {($i): {dkimManagement: {"@type": "Manual"}}}}, "s"]]' \
      | stalwart_api | jq -e --arg i "$1" '.methodResponses[0][1].updated | has($i)' >/dev/null \
      || die "impossible de couper la rotation DKIM"
    info "  DKIM : clés fixées (pas de rotation automatique)" >&2
  fi
}

# Journaux sur la sortie standard (docker compose logs) ; pris en compte au redémarrage de Stalwart.
provision_tracer() {
  local has
  has=$(jq -cn '[["x:Tracer/get", {ids: null}, "g"]]' | stalwart_api \
    | jq '[.methodResponses[0][1].list[] | select(.["@type"] == "Stdout")] | length')
  ((has == 0)) || return 1
  jq -cn '[["x:Tracer/set", {create: {t: {"@type": "Stdout", enable: true, level: "info"}}}, "s"]]' \
    | stalwart_api | jq -e '.methodResponses[0][1].created.t' >/dev/null || die "création impossible : Tracer"
  info "  Journaux : sortie standard (docker compose logs stalwart)" >&2
}
```

Dans `provision`, remplacer le bloc `PASS=$ADMIN_EMAIL_PASSWORD jq -cn … | ensure Account …` par :

```bash
  PASS=$ADMIN_EMAIL_PASSWORD account_json "$local_part" "$domain_id" "${ADMIN_NAME:-}" \
    | ensure Account "$(jq -cn --arg n "$local_part" '{name: $n}')" >/dev/null
```

et, à la fin de `provision` (après `provision_relay`) :

```bash
  provision_dkim "$domain_id"
  if provision_tracer; then
    compose restart stalwart >/dev/null && wait_http "$API_URL/.well-known/jmap" || die "Stalwart ne redémarre pas"
  fi
```

- [ ] **Step 4:** `bash tests/unit.sh` → tout vert. `shellcheck install.sh tests/unit.sh` → aucune remarque.

- [ ] **Step 5: Tests d'installation (échouent avant l'étape 3, à vérifier en relançant avec l'étape 3 retirée si besoin)** — dans `tests/e2e-install.sh` :
  - exporter `ADMIN_NAME="Alice Martin"` avec les autres variables (ligne `export MAIL_HOSTNAME=…`) ;
  - après le test « compte alice avec alias abuse, postmaster », ajouter :

```bash
t "DKIM : rotation coupée (Manual), 2 clés actives" test "$(
  printf '%s' '[["x:Domain/get",{"ids":null,"properties":["dkimManagement"]},"d"],["x:DkimSignature/get",{"ids":null,"properties":["stage"]},"k"]]' | api \
    | jq -r '[.methodResponses[0][1].list[0].dkimManagement["@type"], ([.methodResponses[1][1].list[] | select(.stage == "active")] | length)] | join(" ")')" = "Manual 2"
t "journaux : traceur Stdout" test "$(printf '%s' '[["x:Tracer/get",{"ids":null},"t"]]' | api \
  | jq '[.methodResponses[0][1].list[] | select(.["@type"] == "Stdout")] | length')" = 1
t "journaux : docker compose logs stalwart non vide" test -n "$(docker compose -p "$COMPOSE_PROJECT_NAME" logs --no-log-prefix stalwart 2>&1 | head -1)"
t "nom affiché d'alice : description du compte" test "$(printf '%s' '[["x:Account/query",{"filter":{"name":"alice"}},"q"],["x:Account/get",{"#ids":{"resultOf":"q","name":"x:Account/query","path":"/ids"},"properties":["description"]},"g"]]' | api \
  | jq -r '.methodResponses[1][1].list[0].description')" = "Alice Martin"
```

  - repérer dans le fichier l'endroit où `./install.sh` est relancé (test d'idempotence) et ajouter juste après :

```bash
t "relance : Stalwart pas redémarré (traceur déjà présent)" test "$(docker inspect -f '{{.State.StartedAt}}' "$(docker compose -p "$COMPOSE_PROJECT_NAME" ps -q stalwart)")" = "$started"
```

  avec, juste **avant** la relance : `started=$(docker inspect -f '{{.State.StartedAt}}' "$(docker compose -p "$COMPOSE_PROJECT_NAME" ps -q stalwart)")`.

  Ne pas lancer `tests/e2e-install.sh` depuis un worktree git (avertissement en tête du script).

- [ ] **Step 6:** `bash tests/e2e-install.sh` → tout vert (81 + 5).

- [ ] **Step 7: Commit**

```bash
git add install.sh tests/unit.sh tests/e2e-install.sh
git commit -m "feat(install): DKIM sans rotation, journaux de Stalwart sur la sortie standard, nom affiché du premier utilisateur"
```

---

### Task 2: `install.sh` — clés DKIM absentes du DNS signalées, port 25 essayé trois fois

**Files:**
- Modify: `install.sh` (`probe_port25` ~466, `deliverability` ~475)
- Test: `tests/unit.sh`

**Interfaces:**
- Consumes: `stalwart_api`, `API_AUTH` (tâche 1 inchangée).
- Produces: `resolve_txt NAME` (affiche les TXT recollés, une ligne par enregistrement ; vide si absent ou DNS injoignable) ; `dkim_dns_report DOMAIN` (lit sur l'entrée standard des lignes `selector<TAB>publicKey`, affiche `✓` ou un avertissement par clé) ; `probe_port25` (3 essais espacés de 2 s).

- [ ] **Step 1: Tests unitaires (échouent)** — dans `tests/unit.sh`, section `deliverability_report` :

```bash
# probe_port25 : un échec passager n'est pas un blocage
n=0; timeout() { n=$((n + 1)); ((n >= 2)); }; sleep() { :; }
t "probe_port25 : réussit au 2e essai" eq "$(probe_port25)" "ok"
n=0; timeout() { n=$((n + 1)); return 1; }
t "probe_port25 : 3 échecs → closed" eq "$(probe_port25)" "closed"
unset -f timeout sleep

# dkim_dns_report (Review Focus : TXT découpé, DNS injoignable)
resolve_txt() { case $1 in a._domainkey.ex.fr) echo 'v=DKIM1; k=rsa; p=AAA' ;; b._domainkey.ex.fr) echo 'v=DKIM1; k=ed25519; p=OLD' ;; esac; }
out=$(printf 'a\tAAA\nb\tNEW\nc\tCCC\n' | dkim_dns_report ex.fr 2>&1)
t "dkim : clé publiée" grep -q '^✓ DKIM a publiée' <<<"$out"
t "dkim : clé différente signalée" grep -q 'DKIM b : .*ne correspond pas' <<<"$out"
t "dkim : clé absente signalée" grep -q 'DKIM c : .*absent' <<<"$out"
unset -f resolve_txt
t "resolve_txt recolle un TXT découpé" eq "$(curl() { echo '{"Answer":[{"type":16,"data":"\"v=DKIM1; p=AB\" \"CD\""}]}'; }; resolve_txt x)" 'v=DKIM1; p=ABCD'
t "resolve_txt : DNS injoignable → vide" eq "$(curl() { return 7; }; resolve_txt x)" ''
```

- [ ] **Step 2:** `bash tests/unit.sh` → les nouveaux tests échouent.

- [ ] **Step 3: Implémentation** dans `install.sh`.

Remplacer `probe_port25` :

```bash
probe_port25() {
  local i
  for i in 1 2 3; do
    if timeout 5 bash -c '</dev/tcp/gmail-smtp-in.l.google.com/25' 2>/dev/null; then echo ok; return; fi
    ((i < 3)) && sleep 2
  done
  echo closed
}
```

Après `resolve_ptr` :

```bash
# TXT par DNS-over-HTTPS (curl seul ; dig absent des images minimales). Morceaux "…" "…" recollés.
resolve_txt() {
  { curl -fsS --max-time 5 "https://dns.google/resolve?name=$1&type=TXT" 2>/dev/null || true; } \
    | jq -r '.Answer[]? | select(.type == 16) | .data | gsub("\" \""; "") | ltrimstr("\"") | rtrimstr("\"")' 2>/dev/null || true
}

dkim_dns_report() {
  local sel key txt
  while IFS=$'\t' read -r sel key; do
    txt=$(resolve_txt "$sel._domainkey.$1")
    if [[ -z $txt ]]; then
      warn "DKIM $sel : enregistrement absent du DNS ($sel._domainkey.$1) — publiez-le (voir « Enregistrements DNS » de ./install.sh)"
    elif [[ ${txt//[[:space:]]/} == *"p=${key}"* ]]; then
      info "✓ DKIM $sel publiée"
    else
      warn "DKIM $sel : la clé publiée dans le DNS ne correspond pas à celle de Stalwart"
    fi
  done
}
```

Dans `deliverability`, après l'appel à `deliverability_report …` :

```bash
  API_AUTH=$STALWART_ADMIN
  jq -cn '[["x:DkimSignature/get", {ids: null, properties: ["selector", "stage", "publicKey"]}, "g"]]' | stalwart_api 2>/dev/null \
    | jq -r '.methodResponses[0][1].list[] | select(.stage == "active") | "\(.selector)\t\(.publicKey)"' \
    | dkim_dns_report "$MAIL_DOMAIN"
```

(`publicKey` est la valeur `p=` brute. `${txt//[[:space:]]/}` absorbe les espaces que certains fournisseurs DNS insèrent.)

- [ ] **Step 4:** `bash tests/unit.sh` → tout vert. `shellcheck install.sh tests/unit.sh` → aucune remarque. `bash tests/e2e-install.sh` → vert : en mode `localhost`, `deliverability` n'est pas appelé, et le reste ne doit pas régresser.

- [ ] **Step 5: Commit**

```bash
git add install.sh tests/unit.sh
git commit -m "feat(install): clés DKIM absentes du DNS signalées par status ; port 25 essayé trois fois"
```

---

### Task 3: Webmail — aide pour plusieurs destinataires

**Files:**
- Modify: `web/src/strings.ts` (section `compose`), `web/src/ui/Composer.tsx:378` et les champs Cc/Cci
- Test: `web/e2e/compose.spec.ts`

**Interfaces:**
- Produces: `t.compose.recipientsPlaceholder: string`.

- [ ] **Step 1: Test Playwright (échoue)** — dans `web/e2e/compose.spec.ts`, ajouter :

```ts
test('plusieurs destinataires : le champ l’indique, les deux reçoivent le message', async ({ page }) => {
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  await page.evaluate(() => localStorage.setItem('stalmail.sendDelay', '0'));
  await page.getByRole('button', { name: 'Nouveau message' }).first().click();
  const c = page.getByRole('dialog', { name: 'Rédaction' });
  const to = c.getByLabel('À', { exact: true });
  await expect(to).toHaveAttribute('placeholder', /,/);
  const subject = `deux destinataires ${Date.now()}`;
  await to.fill(`${env('E2E_ALICE_EMAIL')}, Alice Deux <${env('E2E_ALICE_EMAIL')}>`);
  await c.getByLabel('Objet').fill(subject);
  await c.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByRole('status').getByText('Message envoyé')).toBeVisible();
  await expect
    .poll(async () => {
      const r = await jmap([
        ['Email/query', { filter: { subject } }, 'q'],
        ['Email/get', { '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: ['to'] }, 'g'],
      ]);
      return r[1][1].list[0]?.to?.length;
    })
    .toBe(2);
});
```

(Importer `jmap` depuis `./helpers` s'il ne l'est pas déjà dans ce fichier. Utiliser les libellés réels du compositeur s'ils diffèrent.)

- [ ] **Step 2:** `bash tests/e2e-web.sh` → ce test échoue sur `placeholder` (`destinataire@exemple.fr`, sans virgule).

- [ ] **Step 3: Implémentation.** Dans `strings.ts`, section `compose` : `recipientsPlaceholder: 'nom@exemple.fr, autre@exemple.fr',`. Dans `Composer.tsx`, remplacer `placeholder="destinataire@exemple.fr"` par `placeholder={t.compose.recipientsPlaceholder}` sur le champ À, et ajouter le même `placeholder` aux champs Cc et Cci.

- [ ] **Step 4:** `cd web && npm run build && npm test` puis `bash tests/e2e-web.sh` → vert.

- [ ] **Step 5: Commit**

```bash
git add web/src/strings.ts web/src/ui/Composer.tsx web/e2e/compose.spec.ts
git commit -m "fix(web): le compositeur indique qu'on peut saisir plusieurs destinataires"
```

---

### Task 4: Webmail — en-tête de message lisible sur téléphone

**Files:**
- Modify: `web/src/app/format.ts`, `web/src/ui/Reader.tsx:119`, `web/src/mail.css` (`.msg-head`, bloc `@container app (max-width: 639px)` ligne ~1195)
- Test: `web/src/app/format.test.ts` (créer s'il n'existe pas), `web/e2e/reader.spec.ts`

**Interfaces:**
- Produces: `headDate(iso: string, now?: Date): string` dans `format.ts`. Même jour → `09:38` ; même année → `9 oct., 09:38` ; sinon → `09/10/2025`.

- [ ] **Step 1: Tests (échouent).** Vitest, dans `web/src/app/format.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { headDate } from './format';

describe('headDate (en-tête de message sur téléphone)', () => {
  const now = new Date('2026-10-09T15:00:00');
  it('même jour : heure seule', () => expect(headDate('2026-10-09T09:38:00', now)).toBe('09:38'));
  it('même année : jour, mois court et heure', () => expect(headDate('2026-10-08T09:38:00', now)).toMatch(/^8 oct\.?,? 09:38$/));
  it('autre année : date courte', () => expect(headDate('2025-10-09T09:38:00', now)).toBe('09/10/2025'));
});
```

Playwright, dans `web/e2e/reader.spec.ts` :

```ts
test.describe('téléphone 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('en-tête replié : l’adresse longue ne passe pas sous la date', async ({ page }) => {
    const subject = `entete ${Date.now()}`;
    sendMail(env('E2E_ALICE_EMAIL'), subject);
    await sendReply(env('E2E_ALICE_EMAIL'), subject); // voir ci-dessous : fil de 2 messages, le 1er replié
    await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
    await expectInbox(page);
    await row(page, subject).first().click();
    const head = page.locator('.msg.collapsed .msg-head').first();
    const nm = await head.locator('.nm').boundingBox();
    const when = await head.locator('.when').boundingBox();
    expect(nm!.x + nm!.width).toBeLessThanOrEqual(when!.x);
  });
});
```

Pour obtenir un fil de deux messages (le premier replié), reprendre ce que font déjà `web/e2e/reply.spec.ts` ou `reader.spec.ts` pour créer une conversation, par exemple `sendMail` avec les options `messageId` et `inReplyTo` de `MailOptions`. L'expéditeur de `sendMail` doit être une adresse longue sans espace et **sans nom affiché**, pour reproduire le constat. Si `sendMail` ne permet pas de choisir l'expéditeur, l'adresse par défaut fait l'affaire tant qu'elle est longue.

- [ ] **Step 2:** `cd web && npx vitest run src/app/format.test.ts` → échoue (`headDate` n'existe pas). Playwright → échoue sur le chevauchement.

- [ ] **Step 3: Implémentation.**

`format.ts` :

```ts
// En-tête de message sur téléphone : la date complète (fullDate) ne tient pas à côté du nom.
export function headDate(iso: string, now = new Date()) {
  const d = new Date(iso);
  if (d.toDateString() === now.toDateString()) return time.format(d);
  if (d.getFullYear() === now.getFullYear()) return `${dayMonth.format(d)}, ${time.format(d)}`;
  return short.format(d);
}
```

`Reader.tsx` (l'élément `<time className="when">` de l'en-tête) :

```tsx
<time className="when" dateTime={email.receivedAt} title={fullDate(email.receivedAt)}>
  <span className="when-full">{fullDate(email.receivedAt)}</span>
  <span className="when-short">{headDate(email.receivedAt)}</span>
</time>
```

(importer `headDate` à côté de `fullDate`).

`mail.css` :
- après `.msg-head .who .nm { … }`, ajouter `.msg-head .who .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }` et `.msg-head .when-short { display: none; }` ;
- dans le bloc `@container app (max-width: 639px)`, ajouter `.msg-head .when-full { display: none; }` et `.msg-head .when-short { display: inline; }`.

- [ ] **Step 4:** `cd web && npm run build && npm test` puis `bash tests/e2e-web.sh` → vert.

- [ ] **Step 5: Commit**

```bash
git add web/src/app/format.ts web/src/app/format.test.ts web/src/ui/Reader.tsx web/src/mail.css web/e2e/reader.spec.ts
git commit -m "fix(web): en-tête de message sur téléphone — nom tronqué, date courte"
```

---

### Task 5: Version 0.1.3 et documentation

**Files:**
- Modify: `VERSION`, `web/package.json`, `web/package-lock.json`, `CHANGELOG.md`, `README.md`

- [ ] **Step 1:** `echo 0.1.3 > VERSION` ; `cd web && npm version 0.1.3 --no-git-tag-version`.

- [ ] **Step 2: CHANGELOG** — sous `## [Unreleased]`, insérer :

```markdown
## [0.1.3] - 2026-10-09

Retours du premier essai en production.

### Corrigé
- DKIM : Stalwart ne renouvelle plus ses clés tous les 90 jours. Une clé renouvelée sans être publiée dans le DNS faisait échouer DKIM. `./install.sh status` signale une clé absente du DNS ou différente.
- Journaux de Stalwart visibles avec `docker compose logs stalwart` (connexions, remises, SPF, DKIM, DMARC).
- Nom affiché du premier utilisateur demandé à l'installation (`ADMIN_NAME` en mode non interactif) : les messages ne partent plus avec l'adresse seule.
- Port 25 sortant : trois essais avant de conclure à un blocage.
- Compositeur : le champ des destinataires indique qu'on peut saisir plusieurs adresses.
- Téléphone : en-tête de message lisible (nom tronqué, date courte) ; l'ouverture d'un menu par le bas ne fait plus sauter l'écran.

### Migration
- Après `./install.sh upgrade 0.1.3`, relancez `./install.sh` une fois. Il coupe la rotation DKIM et active les journaux. Stalwart redémarre quelques secondes.
- Le nom affiché d'un compte existant se règle dans Réglages → Profil.
```

- [ ] **Step 3: README.**
  - Section « Installation », phrase « Mode non interactif : exportez … » : ajouter `ADMIN_NAME` (facultatif).
  - Tableau « Exploitation » : ajouter la ligne `docker compose logs stalwart` (« Journaux de Stalwart : connexions, remises, contrôles SPF/DKIM/DMARC »).
  - Nouvelle sous-section « Clés DKIM » : les clés sont générées à l'installation et ne sont jamais renouvelées automatiquement ; `./install.sh status` vérifie qu'elles sont publiées dans le DNS. Pour les changer, générer de nouvelles clés dans l'administration de Stalwart (`https://<nom d'hôte>:8443/admin`, domaine, DKIM), publier les nouveaux enregistrements, attendre la propagation, puis retirer les anciennes.

- [ ] **Step 4:** `bash tests/unit.sh` (vérifie VERSION = package.json) ; `cd web && npm run build && npm test` ; `bash tests/e2e-web.sh` ; `bash tests/stack.sh` ; `bash tests/e2e-install.sh` ; `shellcheck install.sh tests/*.sh` → tout vert.

- [ ] **Step 5: Commit**

```bash
git add VERSION web/package.json web/package-lock.json CHANGELOG.md README.md
git commit -m "chore: version 0.1.3 — retours de l'essai en production"
```
