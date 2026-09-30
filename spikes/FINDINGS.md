# Résultats des spikes

## 1. Environnement
- Image Stalwart : `stalwartlabs/stalwart:v0.16.24` — digest `sha256:ec011be228596e37e65f41aab17deed573859614430472f7eeb42178c50d87b7`
- Healthcheck retenu : `/.well-known/jmap` (répond 307 → `/jmap/session`, suffisant pour « HTTP vivant »).
- **API d'administration = `POST /jmap/`** (l'`apiUrl` de la session JMAP), avec `using: [core, urn:stalwart:jmap]`.
  `/api` répond 404 : les exemples `curl …/api` de la doc de référence sont faux pour 0.16.24.
- Auth Basic `STALWART_RECOVERY_ADMIN` acceptée sur `/jmap/`, y compris après bootstrap.
- **Désactivation de l'admin de secours** : conteneur recréé (`up -d --force-recreate`) avec
  `STALWART_RECOVERY_ADMIN` vide → `admin:devpassword` reçoit **401**, l'admin permanent **200**.
  Un simple `restart` ne relit pas l'environnement. **Reproductible** : `bash spikes/admin-check.sh`
  (instance neuve → bootstrap avec capture du secret → recréation sans la variable → 200/401 ;
  contrôle croisé : sans vider la variable, le script échoue avec 200/200). Sortie : `spikes/evidence/admin-check.txt`.
- **Auth Basic de l'admin permanent** (`admin@example.test` + secret renvoyé par `x:Bootstrap/set`) acceptée
  sur `/jmap/` : `x:Domain/query` et `x:Account/query` OK, et 200 sur `/jmap/session` (`admin-check.sh`).
- La session JMAP annonce aussi `urn:ietf:params:jmap:websocket` (non utilisé en V1).

## 2. Bootstrap par l'API (ex-§12.2, voir spec §11) — VERDICT : OK
- **Instance neuve = mode bootstrap** : seul `x:Bootstrap` est accessible (`forbidden` sinon).
  `x:Bootstrap/set` update `singleton` `{serverHostname, defaultDomain, requestTlsCertificate}` →
  renvoie un admin permanent `admin@<domaine>` + mot de passe généré, puis **redémarrage du conteneur requis**
  (l'API reste en mode bootstrap tant qu'on ne redémarre pas).
- `x:Bootstrap` : `requestTlsCertificate` (défaut `true`) = Stalwart demande lui-même son certificat ACME
  pour `serverHostname`. `generateDkimKeys` défaut `true`.
- Domain : créé par le bootstrap (`defaultDomain`) ; DKIM `Automatic` (Ed25519 + RSA) par défaut ;
  champ `certificateManagement` par domaine (`Manual` par défaut). `x:Domain/query` filtre `name` OK.
- Compte : objet **`x:Account`**, `@type: "User"`, `name` = partie locale, `domainId`,
  `credentials: {"0": {"@type":"Password","secret":…}}`, `aliases: {"0": {"name":"postmaster","domainId":…}}`.
  Adresse résultante `alice@example.test`. `x:Account/query` filtre `name` OK. Basic auth alice sur JMAP : 200.
- Alias postmaster/abuse : champ `aliases` du compte (pas d'objet séparé).
- OAuthClient : `redirectUris` et `contacts` sont des **maps** `{"https://…": true}` (pas des tableaux).
  `x:OAuthClient/query` filtre `clientId` OK.
- dnsZoneFile : **format zone BIND**, noms absolus avec point final, DKIM RSA **multi-lignes entre parenthèses**
  → le filtrage doit parser les parenthèses, pas grep ligne à ligne. Contient MX, SPF (domaine + hôte),
  DKIM ×2, DMARC (`p=reject`), SRV (caldavs, carddavs, imaps, jmap, pop3s, submissions), MTA-STS (CNAME + TXT),
  TLS-RPT, `ua-auto-config`, autoconfig, autodiscover (CNAME vers l'hôte).
- Relais SMTP : objet **`x:MtaRoute`**, variante `@type: "Relay"` (`address`, `port`, `protocol`, `implicitTls`,
  `authUsername`, `authSecret` {`None`|`Value`|`EnvironmentVariable`|`File`}). Existants : `mx` (Mx), `local` (Local).
  Le rattachement d'une route à la stratégie sortante n'a pas été testé (plan 2).
- Purge Corbeille/Indésirables : objet **`x:DataRetention`**, `expungeTrashAfter` — **30 jours par défaut** :
  rien à configurer à l'installation.
- Idempotence : OK (2e exécution = 0 création).

## 3. Authentification (§5) — VERDICT : OK (avec 1 écart de doc)
- `POST /api/auth` : mauvais mot de passe → HTTP 200 `{"type":"failure"}` (pas de 401).
  Succès → `{"type":"authenticated","client_code":"…","iss":"https://<serverHostname>"}`.
  **Le champ est `client_code` (snake_case), pas `clientCode` comme dans la doc** (source :
  `crates/http/src/auth/oauth/auth.rs`, `rename_all` s'applique aux variantes, pas aux champs).
  Utiliser `client_code` ; code attendu `access_denied` au token si on se trompe.
- `redirectUri` en `http://` refusé **sauf si un `codeChallenge` PKCE est présent** (ou mode recovery/dev) →
  en dev local, `http://localhost:5173` fonctionnera avec PKCE.
- `/auth/token` : exige `code`, `client_id`, `redirect_uri` identiques à ceux de `/api/auth`, et
  `code_verifier` si PKCE. Réponse : `access_token`, `token_type`, `expires_in` = 3600, `refresh_token`,
  `id_token`. Codes d'erreur : `access_denied` (code inconnu/expiré), `invalid_client` (client/redirect
  différent), `invalid_grant` (PKCE faux).
- Non testé ici : grant `refresh_token` et branche `mfaRequired` (couverts par les tests du plan 3).

## 4. hasKeyword / notKeyword + collapseThreads (ex-§12.3, voir spec §11) — VERDICT : OK
- Les trois `Email/query` (`hasKeyword:$pinned`, `notKeyword:$pinned` + tri `receivedAt` desc,
  `hasKeyword:$flagged`) avec `collapseThreads:true` passent dans un même lot, sans erreur.
- **Filtrage prouvé** : `node spikes/jmap-spike.mjs keywords` envoie 3 mails (sujets distincts, donc 3 fils),
  pose `$pinned` sur l'un et `$flagged` sur un autre via `Email/set`, puis vérifie les ids exacts :
  `hasKeyword:$pinned` → [pin], `notKeyword:$pinned` → [flag, plain], `hasKeyword:$flagged` → [flag].
  Résultat : `keywords OK` (`spikes/evidence/keywords.txt`). Contrôle croisé : une attente fausse fait échouer
  l'assertion `hasKeyword $flagged`.
- Conséquence spec §6 : aucune sur les filtres (deux requêtes dans le lot, pas de tri client) ; les
  URL de session ci-dessous, elles, modifient §6.
- Les URL de la session (`apiUrl`, `eventSourceUrl`, `downloadUrl`…) sont **absolues** sur
  `https://<serverHostname>` : le client doit les utiliser telles quelles en prod, et les réécrire vers
  l'origine du proxy Vite en dev.

## 5. Push via fetch + Bearer (ex-§12.4, voir spec §11) — VERDICT : OK
- `fetch(eventSourceUrl, {headers:{Authorization:Bearer}})` → 200 `text/event-stream`.
- Évènement reçu ~2 s après livraison SMTP :
  `event: state` / `data: {"@type":"StateChange","changed":{"<accountId>":{"Thread":"…","Mailbox":"…","EmailDelivery":"…","Email":"…"}}}`
- **Ping : minimum 30 s imposé par le serveur** (`max(ping, 30)`, `crates/jmap/src/api/event_source.rs`) ;
  format `event: ping` / `data: {"interval": <ms>}`. `ping=30` de la spec est donc le bon réglage ;
  watchdog client à 2 × 30 s.
- Redémarrage serveur pendant l'écoute : fin de flux détectée immédiatement (`stream ended by server`),
  pas de blocage.

## 6. ACME relayé (ex-§12.1, voir spec §11) — VERDICT : OK
- Montage : Pebble (HTTP-01 sur :80) + `pebble-challtestsrv` (DNS : `mail.example.test` → Caddy).
  **Caddy et Stalwart ont chacun obtenu un certificat pour `mail.example.test`**, les deux challenges
  arrivant sur Caddy:80. Stalwart sert le sien sur 443 (admin) et 993 (IMAPS) ; Caddy sert le sien sur 443.
- Configuration Caddy retenue : bloc `http://<hôte>` avec `handle /.well-known/acme-challenge/*` →
  `reverse_proxy stalwart:8080` ; Caddy intercepte ses propres tokens avant ce handler.
  `cert_issuer acme … { disable_tlsalpn_challenge }` a servi à forcer HTTP-01 côté Caddy (en prod,
  TLS-ALPN sur 443 reste possible pour Caddy, sans impact sur Stalwart).
- Objets Stalwart : `x:AcmeProvider` `{directory, challengeType:"Http01", contact:{"mailto:…":true}}`
  (enum : `TlsAlpn01` (défaut), `Http01`, `Dns01`, `DnsPersist01`), puis sur le `x:Domain` :
  `certificateManagement: {"@type":"Automatic","acmeProviderId":…,"subjectAlternativeNames":{"<hôte>":true}}`.
  L'émission démarre dans la seconde qui suit la mise à jour du domaine.
- `x:Bootstrap.requestTlsCertificate: true` (défaut) crée un provider Let's Encrypt en `TlsAlpn01` et
  enregistre le compte ACME dès le bootstrap (source : `crates/registry/src/mapping/bootstrap.rs:358-372`,
  vérifié par la relecture de branche), qui échouerait derrière Caddy (443 pris) : `install.sh` doit bootstrapper avec `false`
  puis créer le provider en `Http01` comme ci-dessus.
- Confiance CA en local : Stalwart (reqwest + rustls, racines système) ignore `SSL_CERT_FILE` seul ;
  il a fallu remplacer `/etc/ssl/certs/ca-certificates.crt` par bundle système + CA Pebble. Inutile en
  prod avec Let's Encrypt.
- **Preuve** (ré-exécution du 2026-09-30, `spikes/evidence/acme-evidence.txt`) : deux certificats distincts,
  Caddy `serial=529B0756AFD8AF05` sur 10.30.0.10:443, Stalwart `serial=36C5DF031E7AAA5A` sur 10.30.0.20:443
  et :993, tous deux `DNS:mail.example.test`, émetteur Pebble ; deux autorisations `set VALID` distinctes.

```
# ACME evidence 2026-09-30T21:05:37Z
"msg":"certificate obtained successfully","identifier":"mail.example.test","issuer":"pebble:14000-dir"
Pebble 2026/09/30 21:05:24 authz vvNu4oKUktmjUbv_n31p2CHrGWz3u6or33Q7PyZFe3A set VALID by completed challenge TQneSrNIPz7Ebm5nMSOducMrUyBwJ4qyJLmObsdC8Dk
Pebble 2026/09/30 21:05:24 Issued certificate serial 529b0756afd8af05 for order t-ri9288CVIuz9l2mJnT6vuZJDnST-WShecpmOTK438
Pebble 2026/09/30 21:05:34 authz 4rSW1FGPd9Yie1z2fGUhW5r_WX2zZsvGO-Dj2gH4yzM set VALID by completed challenge VcuhXZcniGMocW1idCHpGYdw1be2fBk1eoqV-usKcfs
Pebble 2026/09/30 21:05:35 Issued certificate serial 36c5df031e7aaa5a for order Al1k43dBMmShJm3KYhLVodSCW56AMNJOw_-pGwjdCTE
== 10.30.0.10:443
issuer=CN=Pebble Intermediate CA 59847e
serial=529B0756AFD8AF05
X509v3 Subject Alternative Name: critical
    DNS:mail.example.test
== 10.30.0.20:443
issuer=CN=Pebble Intermediate CA 59847e
serial=36C5DF031E7AAA5A
X509v3 Subject Alternative Name: critical
    DNS:mail.example.test
== 10.30.0.20:993
issuer=CN=Pebble Intermediate CA 59847e
serial=36C5DF031E7AAA5A
X509v3 Subject Alternative Name: critical
    DNS:mail.example.test
```
- Non testé : renouvellement (Pebble émet des certificats longs). Stalwart le gère nativement
  (`renewBefore`), à observer en staging.

## Impacts spec (appliqués en rév. 3)
- §4.1 — `<version figée>` → `v0.16.24` + digest — FINDINGS §1
- §4.2 — `STALWART_RECOVERY_ADMIN` permanent → `STALWART_ADMIN` (admin permanent renvoyé par le bootstrap), recovery admin temporaire — FINDINGS §2 + recommandation doc Stalwart
- §4.4 — spike à mener → validé ; objets `x:AcmeProvider` (`Http01`) + `certificateManagement` ; `requestTlsCertificate:false` — FINDINGS §6
- §4.5.5 — API `/api` → `POST /jmap/` ; étape bootstrap + redémarrage ; noms/formes réels des objets ; relais `x:MtaRoute` ; purge = défaut 30 j (retirée de l'install) — FINDINGS §1, §2
- §4.5.6 — filtrage DNS : format BIND multi-lignes — FINDINGS §2
- §5.3/§5.4 — `clientCode` → `client_code` ; échec = 200 `failure` ; codes d'erreur token ; `http://localhost` accepté avec PKCE en dev — FINDINGS §3
- §6 — URL de session absolues (réécriture en dev) ; ping ≥ 30 s ; format de l'évènement `state` — FINDINGS §4, §5
- §11/ex-§12 — liste des spikes → tableau des points tranchés + 2 vérifications renvoyées au plan 2
  (rattachement `x:MtaRoute` Relay, renouvellement ACME en staging)
