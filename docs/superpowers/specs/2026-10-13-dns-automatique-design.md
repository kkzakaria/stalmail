# stalmail 0.2.0 — DNS automatique : spécification de conception

Date : 2026-10-13 · Statut : en revue

## 1. Objectif

Stalwart (v0.16.24) sait publier lui-même les enregistrements DNS d'un domaine chez son fournisseur
DNS (71 fournisseurs : Cloudflare, OVH, Hetzner, Route53, Gandi, RFC 2136…) et faire tourner ses
clés DKIM. stalmail 0.2.0 rend cette voie sûre et guidée : l'utilisateur ne recopie plus d'enregistrements
à la main, et ses clés DKIM tournent seules.

Réussite : sur getstalmail.com (zone Cloudflare), après création du serveur DNS dans l'admin de Stalwart,
`./install.sh dns` publie DKIM, SRV, autoconfiguration, MTA-STS et TLS-RPT sans toucher aux MX ni au
SPF/DMARC existants, arme la rotation DKIM, et `./install.sh status` reste au vert.

## 2. Décisions

- **Tous les fournisseurs de Stalwart**, sans liste maintenue par stalmail : la vérification des
  identifiants et l'appel au fournisseur sont faits par Stalwart.
- **Identifiants saisis dans l'admin de Stalwart** (`https://<nom d'hôte>:8443/admin`), qui a le
  formulaire de chaque fournisseur. install.sh ne les demande, ne les lit ni ne les affiche jamais.
- **`./install.sh dns`** fait le reste : choix d'une liste d'enregistrements sûre, activation,
  rotation DKIM, suivi de la publication.
- **SPF ou DMARC existant et différent : gardé, sauf accord explicite.**
- **Jamais MX ni CAA** dans la publication automatique.

## 3. Ce que fait Stalwart (rappel, v0.16.24, lu dans le code)

- Un domaine passe en DNS automatique par `x:Domain/set` :
  `dnsManagement = {"@type":"Automatic","dnsServerId":…,"origin":null,"publishRecords":{…}}`.
  Seul le passage Manuel → Automatique programme une tâche `DnsManagement` ; une modification
  ultérieure ne programme rien (il faut créer la tâche par `x:Task/set`).
- La tâche publie par (nom, type) en **remplaçant** l'ensemble existant. Fusion seulement pour les TXT
  hors noms réservés (les TXT d'une autre famille `v=` sont gardés, un `v=spf1` différent est remplacé)
  et pour CAA. MX : tous les MX existants supprimés. DMARC : `p=reject` en dur.
- Échec : tâche `Failed` avec `failureReason`, publication partielle, pas de nouvel essai. Réussite :
  la tâche disparaît.
- Pas d'enregistrement A/AAAA publié : `mail.<domaine>` reste un prérequis.
- Les clés DKIM existantes (`nextTransitionAt` nul) ne tournent jamais, même en automatique. Leur
  donner une échéance et créer une tâche `DkimManagement` les fait entrer dans la rotation
  (`rotateAfter` 90 j, `retireAfter` 7 j, `deleteAfter` 30 j).

## 4. `./install.sh dns`

Interactif dans un terminal ; sans terminal, il prend toujours l'option prudente (règle commune
d'install.sh). Aucun secret en argument ni à l'écran ; l'API est appelée avec l'administrateur du `.env`.

1. **Serveur DNS** : `x:DnsServer/get`.
   - Aucun : explique où le créer (URL de l'admin, droits minimaux du jeton, cf. §7) et s'arrête
     (code de sortie non nul).
   - Un : utilisé.
   - Plusieurs : choix par numéro ; sans terminal, `DNS_SERVER` (description ou id) est obligatoire.
2. **Liste à publier** : départ = `dkim, spf, dmarc, srv, mtaSts, tlsRpt, autoConfig,
   autoConfigLegacy, autoDiscover` (liste de l'assistant de Stalwart). La zone attendue vient de
   `Domain.dnsZoneFile` ; la zone réelle, du résolveur (§6).
   - SPF (domaine et nom d'hôte) ou DMARC présent et différent de l'attendu : affiche l'actuel et le
     futur, demande « Remplacer ? [o/N] ». Non, ou sans terminal : le type est retiré de la liste.
     Absent : publié.
   - `autoconfig`, `autodiscover`, `mta-sts`, `ua-auto-config` déjà occupés par autre chose qu'un CNAME
     vers le nom d'hôte : le type correspondant est retiré, avec un avertissement (sinon le fournisseur
     refuse et la publication s'arrête à moitié).
   - La liste finale est affichée avant d'écrire, avec ce qui est exclu et pourquoi ; confirmation
     `[O/n]` dans un terminal.
3. **Activation** : `x:Domain/set` avec la liste. Domaine déjà automatique (relance) : mise à jour de
   la liste puis création d'une tâche `DnsManagement` par `x:Task/set`. La commande est idempotente.
4. **Rotation DKIM** : chaque clé active sans échéance reçoit `nextTransitionAt = maintenant + 90 j`,
   puis une tâche `DkimManagement` est créée. Aucune clé ne change aujourd'hui. Seulement si `dkim` est
   dans la liste (sans lui, Stalwart ne peut pas publier les nouvelles clés).
5. **Suivi** : `x:Task/get` toutes les 3 s, 120 s au plus.
   - Tâche disparue : succès, puis le diagnostic de délivrabilité habituel.
   - `Failed` : affiche `failureReason`, rappelle que la publication a pu être partielle et que
     `./install.sh dns` peut être relancé ; code de sortie non nul.
   - Délai dépassé : avertissement, renvoi à `./install.sh status`.

## 5. `./install.sh status`

En plus de l'existant :

- Mode DNS du domaine : « manuel » ou « automatique (<description du serveur DNS>) ».
- En automatique : toute tâche `DnsManagement` ou `DkimManagement` en échec, avec sa raison et
  « relancez ./install.sh dns ».
- Prochaine rotation DKIM (plus petit `nextTransitionAt`), ou « aucune rotation prévue ».
- Le contrôle existant des clés DKIM publiées contre celles de Stalwart est inchangé : il détecte aussi
  une rotation mal publiée.

## 6. Résolution DNS

Les lectures de zone passent par une seule fonction `resolve_rr <nom> <type>` (DNS-over-HTTPS
dns.google, comme `resolve_txt` aujourd'hui, qu'elle généralise). Résolveur injoignable : on ne décide
rien à l'aveugle — les types concernés (SPF, DMARC, CNAME) sont retirés, avec un avertissement.

Pour les tests, `STALMAIL_RESOLVER` peut désigner une commande `<cmd> <nom> <type>` qui remplace
dns.google (le résolveur public ne voit pas une zone de test locale).

## 7. Documentation

- README, nouvelle section « DNS automatique » : créer le serveur DNS dans l'admin (Réglages → DNS),
  droits minimaux (Cloudflare : jeton « Zone : Read » + « DNS : Edit » limité à la zone), lancer
  `./install.sh dns`, ce qui est publié et ce qui ne l'est jamais (A, MX, CAA), retour au mode manuel
  dans l'admin.
- Fin de `./install.sh` : sous la liste des enregistrements à créer, une ligne proposant cette voie.
- Section « Clés DKIM » du README : en DNS automatique, la rotation est faite par Stalwart.
- CHANGELOG 0.2.0, avec « Migration » : rien d'obligatoire ; `./install.sh dns` pour passer en
  automatique.

## 8. Tests

- `tests/unit.sh` : calcul de la liste (SPF absent / identique / différent accepté / différent refusé,
  DMARC idem, nom CNAME occupé, résolveur injoignable, sans terminal) ; lecture des tâches en échec ;
  choix du serveur DNS (0, 1, plusieurs, `DNS_SERVER`).
- `tests/e2e-install.sh` : un serveur DNS local (conteneur Knot ou BIND, mise à jour RFC 2136 signée
  TSIG) déclaré comme serveur DNS dans Stalwart par l'API. Zone préremplie avec un MX et un SPF
  différents. Vérifie après `./install.sh dns` : DKIM, SRV, autoconfig publiés ; MX et SPF intacts ;
  clés DKIM avec échéance et tâche de rotation programmée ; relance sans effet de bord ; mauvais
  secret TSIG → échec lisible et code non nul.
- Cloudflare : acceptation manuelle sur getstalmail.com (pas de jeton en CI).

## 9. Hors de portée

- Saisie des identifiants hors de l'admin de Stalwart.
- Enregistrements A/AAAA et MX : prérequis manuels, inchangés.
- CAA, TLSA, certificats par DNS-01 (Caddy et Stalwart obtiennent déjà les leurs).
- Retour au mode manuel par install.sh (fait dans l'admin).
- Remontée de la politique DMARC : l'utilisateur garde la main (§4.2).

## 10. Points à confirmer en direct avant le plan

- Variante RFC 2136/TSIG de `x:DnsServer` (nom `@type`, champs) et serveur DNS de test retenu.
- Création de `x:Task` sans `status` explicite.
- Lecture de `x:Task` (requête par type, forme de `Failed`).
- Emplacement exact du formulaire « serveur DNS » dans l'admin (pour le README).
