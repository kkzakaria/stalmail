# stalmail 0.2.0 — DNS automatique : spécification de conception

Date : 2026-10-13 · Statut : validée (rév. 3 : vérifications en direct du §10, voir le plan)

## 1. Objectif

Stalwart (v0.16.24) sait publier lui-même les enregistrements DNS d'un domaine chez son fournisseur
DNS (71 fournisseurs : Cloudflare, OVH, Hetzner, Route53, Gandi, RFC 2136…) et faire tourner ses
clés DKIM. stalmail 0.2.0 rend cette voie sûre et guidée : l'utilisateur ne recopie plus les
enregistrements de messagerie à la main, et ses clés DKIM tournent seules.

Réussite : sur getstalmail.com (zone Cloudflare), après création du serveur DNS dans l'admin de Stalwart,
`./install.sh dns` publie DKIM et SRV sans toucher aux MX ni au SPF/DMARC existants, arme la rotation
DKIM, et `./install.sh status` reste au vert.

## 2. Décisions

- **Tous les fournisseurs de Stalwart**, sans liste maintenue par stalmail : la vérification des
  identifiants et l'appel au fournisseur sont faits par Stalwart.
- **Identifiants saisis dans l'admin de Stalwart** (`https://<nom d'hôte>:8443/admin`), qui a le
  formulaire de chaque fournisseur. install.sh ne les demande, ne les lit ni ne les affiche jamais.
- **`./install.sh dns`** fait le reste : prérequis, liste d'enregistrements sûre, activation, rotation
  DKIM, suivi de la publication.
- **Publiés : `dkim`, `spf`, `dmarc`, `srv`, au plus.** Jamais MX ni CAA. MTA-STS, TLS-RPT,
  autoconfig et autodiscover attendent une version où Caddy sert ces noms (aujourd'hui seul
  `MAIL_HOSTNAME` a un bloc dans le `Caddyfile` : ces noms n'auraient ni page ni certificat, et
  MTA-STS + TLS-RPT produiraient des rapports d'échec quotidiens dans `postmaster@`).
- **SPF ou DMARC existant et différent : gardé, sauf accord explicite.**
- **Un seul serveur DNS** dans Stalwart.
- **Domaine dont la zone est celle d'un parent** : hors portée, documenté (l'utilisateur règle
  `origin` dans l'admin).

## 3. Ce que fait Stalwart (rappel, v0.16.24, lu dans le code)

- Un domaine passe en DNS automatique par `x:Domain/set` :
  `dnsManagement = {"@type":"Automatic","dnsServerId":…,"origin":null,"publishRecords":{…}}`.
  Seul le passage Manuel → Automatique programme une tâche `DnsManagement` ; une modification
  ultérieure ne programme rien (il faut créer la tâche par `x:Task/set`).
- `dkimManagement` est déjà Automatic chez stalmail : au passage en DNS automatique, les clés DKIM
  existantes sont republiées telles quelles (pas de nouvelle clé). C'est ce qui rend l'adoption sûre.
- La tâche publie par (nom, type) en **remplaçant** l'ensemble existant. Pour les TXT hors noms
  réservés, Stalwart liste d'abord l'existant et garde les TXT d'une autre famille `v=` (un `v=spf1`
  différent est remplacé) — **seulement si le fournisseur sait lister** ; sinon (`Unsupported` ou
  erreur) tout le jeu TXT du nom est écrasé (ex. `google-site-verification` perdu). DMARC : `p=reject`
  en dur.
- Échec : tâche `Failed` avec `failureReason`, publication partielle, pas de nouvel essai ; les tâches
  en échec ne sont jamais purgées. Réussite : la tâche disparaît.
- Pas d'enregistrement A/AAAA ni (ici) MX publié : ce sont des prérequis.
- Les clés DKIM existantes (`nextTransitionAt` nul) ne tournent jamais, même en automatique. Leur
  donner une échéance et créer une tâche `DkimManagement` les fait entrer dans la rotation
  (`rotateAfter` 90 j, `retireAfter` 7 j, `deleteAfter` 30 j). Si la publication d'une nouvelle clé
  échoue, elle reste `Pending` et Stalwart réessaie toutes les 60 s (jamais `Failed`).
- **Piège** : clés avec échéance + domaine repassé en DNS manuel → à l'échéance, Stalwart crée une
  nouvelle clé active **non publiée** ; le courrier échoue alors au contrôle DKIM.
- RFC 2136 : `origin` (ou le nom du domaine) est pris tel quel comme zone ; pas de remontée de labels.

## 4. `./install.sh dns`

Interactif dans un terminal. Sans terminal, il prend toujours l'option prudente. `STALMAIL_ASSUME_YES`
ne répond qu'à la confirmation finale, jamais à « Remplacer ? ». Aucun secret en argument ni à
l'écran ; l'API est appelée avec l'administrateur du `.env`.

1. **Serveur DNS** : `x:DnsServer/get`.
   - Aucun : explique où le créer (URL de l'admin, droits minimaux, §7) et s'arrête (code non nul).
   - Plusieurs : erreur « gardez-en un seul dans l'admin ».
2. **Prérequis** (lus sur les serveurs faisant autorité, §6), sinon arrêt avec la liste manuelle des
   enregistrements à créer :
   - A de `MAIL_HOSTNAME` = IP publique du serveur ;
   - MX du domaine = `MAIL_HOSTNAME` (sans quoi `v=spf1 mx -all` n'autoriserait pas ce serveur).
3. **Liste à publier**, départ `dkim, srv` ; la zone attendue vient de `Domain.dnsZoneFile`.
   - **SPF** (`spf` couvre l'apex et `MAIL_HOSTNAME` : l'un ne va pas sans l'autre) : absent ou
     identique → publié ; différent → affiche l'actuel et le futur, « Remplacer ? [o/N] ». Gardé :
     message « votre SPF doit autoriser ce serveur (ajoutez `mx`) ».
   - **DMARC** : publié seulement si `spf` l'est ; s'il existe et diffère, même question. Gardé ou non
     publié : message expliquant pourquoi (un `p=reject` à côté d'un SPF gardé rejetterait le courrier
     des autres expéditeurs).
   - Si `spf` ou `dmarc` est publié, les autres TXT de l'apex sont affichés : « conservés si votre
     fournisseur sait les lister ».
   - Liste finale affichée avec ce qui est exclu et pourquoi ; confirmation `[o/N]`.
4. **Activation** : `x:Domain/set` avec la liste. Domaine déjà automatique (relance) : mise à jour de
   la liste puis création d'une tâche `DnsManagement` par `x:Task/set`. Commande idempotente.
5. **Rotation DKIM** : chaque clé active sans échéance reçoit `nextTransitionAt = maintenant + 90 j`,
   puis une tâche `DkimManagement` est créée. Aucune clé ne change aujourd'hui.
6. **Suivi** des tâches `DnsManagement` du domaine (`x:Task/query`, filtrées sur `domainId` ; les
   échecs antérieurs sont mis de côté), toutes les 3 s, 120 s au plus. Puis rotation DKIM (étape 5),
   seulement après une publication réussie.
   - Disparue : succès. Les anciennes tâches `DnsManagement` en échec du domaine sont supprimées.
     Message : « publié chez <fournisseur> ; visible partout sous 30 min environ ; vérifiez avec
     ./install.sh status ». Pas de diagnostic DNS immédiat (cache).
   - `Failed` : affiche `failureReason`, rappelle que la publication a pu être partielle et que
     `./install.sh dns` peut être relancé ; code non nul.
   - Confirmation finale `[o/N]` (helper `confirm` existant, auquel `STALMAIL_ASSUME_YES` répond).
   - Délai dépassé : avertissement, renvoi à `./install.sh status`.

## 5. `./install.sh status`

En plus de l'existant :

- Mode DNS du domaine : « manuel » ou « automatique (<description du serveur DNS>) ».
- Automatique : tâches `DnsManagement` ou `DkimManagement` en échec, avec leur raison et « relancez
  ./install.sh dns ».
- Clés DKIM : prochaine rotation (plus petit `nextTransitionAt`) ; clés `pending` ou `retiring` avec
  leur date (une clé `pending` signale une publication qui n'aboutit pas).
- **Manuel avec une clé à échéance** : avertissement fort (piège du §3) — repasser en automatique
  ou retirer l'échéance.
- Le contrôle existant des clés DKIM publiées contre celles de Stalwart est inchangé.

## 6. Résolution DNS

- **Lectures de vérité** (prérequis, pré-contrôle de `dns`) : interrogation directe des serveurs
  faisant autorité, sans cache : `docker run --rm $ALPINE nslookup -type=<type> <nom> <ns>` (image
  déjà épinglée dans install.sh), NS du domaine obtenus par dns.google. Le test e2e impose son
  serveur DNS local par `DNS_CHECK_SERVER` (zone de test invisible depuis dns.google). busybox ne lit
  que les 255 premiers octets d'un TXT : sans gêne pour SPF/DMARC (un SPF plus long paraît
  « différent », donc gardé).
- Le diagnostic existant (`resolve_txt` via dns.google) est inchangé.
- Serveur faisant autorité injoignable : `dns` s'arrête sans rien écrire.

## 7. Documentation

- README, section « DNS automatique » :
  - créer le serveur DNS dans l'admin ; droits minimaux (Cloudflare : jeton « Zone : Read » +
    « DNS : Edit » limité à la zone) ; le jeton n'est vérifié qu'à la première publication ;
  - le jeton est stocké par Stalwart, donc présent dans les sauvegardes (déjà à chiffrer) ;
  - `./install.sh dns`, ce qui est publié et ce qui ne l'est jamais (A, MX, CAA ; MTA-STS et
    autoconfig plus tard) ;
  - fournisseurs qui ne savent pas lister : les autres TXT de l'apex peuvent être écrasés ;
  - zone parente : régler `origin` dans l'admin (hors portée de `dns`) ;
  - **ne repassez pas en DNS manuel** sans retirer l'échéance des clés DKIM (sinon signature cassée
    à la rotation) ; `status` le signale.
- Fin de `./install.sh` : sous la liste des enregistrements à créer, une ligne proposant cette voie.
- Section « Clés DKIM » : en DNS automatique, la rotation est faite par Stalwart.
- CHANGELOG 0.2.0, avec « Migration » : rien d'obligatoire ; `./install.sh dns` pour passer en
  automatique.

## 8. Tests

- `tests/unit.sh` : calcul de la liste (SPF absent / identique / différent accepté / différent refusé ;
  DMARC sans SPF ; sans terminal ; `STALMAIL_ASSUME_YES` ne remplace pas) ; prérequis A et MX ;
  lecture des tâches et des clés pour `status` (échec, `pending`, manuel + échéance) ; serveur DNS
  0 / 1 / plusieurs.
- `tests/e2e-install.sh` : un serveur DNS local (conteneur, mise à jour RFC 2136 signée TSIG, zone =
  le domaine de test) déclaré comme serveur DNS dans Stalwart par l'API. Zone préremplie : A, MX vers
  le nom d'hôte, un SPF différent, un TXT de vérification. Vérifie après `./install.sh dns` : DKIM et
  SRV publiés ; MX, SPF et TXT de vérification intacts ; clés DKIM avec échéance et tâche de rotation
  programmée ; relance sans effet de bord ; mauvais secret TSIG → échec lisible, code non nul, puis
  relance réussie qui efface l'échec.
- Cloudflare : acceptation manuelle sur getstalmail.com (pas de jeton en CI).

## 9. Hors de portée

- Saisie des identifiants hors de l'admin de Stalwart.
- Enregistrements A/AAAA et MX : prérequis manuels, inchangés.
- MTA-STS, TLS-RPT, autoconfig, autodiscover (avec le support Caddy, plus tard).
- CAA, TLSA, certificats par DNS-01.
- Domaine dont la zone est celle d'un parent.
- Retour au mode manuel par install.sh (fait dans l'admin ; `status` avertit du piège DKIM).
- Remontée de la politique DMARC : l'utilisateur garde la main.

## 10. Points à confirmer en direct avant le plan

- Variante RFC 2136/TSIG de `x:DnsServer` (nom `@type`, champs, port non standard) et serveur DNS de
  test retenu.
- Une clé `Retiring` signe-t-elle encore ? (sinon courrier non signé entre rotation et propagation).
- Création de `x:Task` sans `status` explicite ; lecture de `x:Task` (requête par type et domaine,
  forme de `Failed`), suppression d'une tâche en échec.
- `nslookup` busybox de l'image Alpine : `-type=TXT/MX` et serveur explicite.
- Emplacement exact du formulaire « serveur DNS » dans l'admin (pour le README).
