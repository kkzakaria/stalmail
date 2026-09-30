/* ============================================================
   Données seed — webmail
   Exporté sur window: MAIL
   ============================================================ */
(function () {
  const ACCOUNT = {
    name: 'Marie Lefebvre',
    email: 'marie.lefebvre@studio-arène.fr',
    initials: 'ML',
    color: '#2a6fdb',
  };

  // Palette d'avatars (couleurs stables par expéditeur)
  const AV = {
    thomas: '#e1664d', clara: '#7a5ae0', yacine: '#1f8a5b',
    sophie: '#d6932b', notion: '#111317', figma: '#e1664d',
    paul: '#3a7bd5', lina: '#c2417a', equipe: '#0a9396',
    bank: '#2c6e49', voyage: '#d6932b', newsletter: '#6b7280',
    julien: '#9b5de5', amelie: '#ef476f', remi: '#118ab2',
  };

  const LABELS = [
    { id: 'travail', name: 'Travail', color: '#2a6fdb' },
    { id: 'clients', name: 'Clients', color: '#7a5ae0' },
    { id: 'perso', name: 'Perso', color: '#1f8a5b' },
    { id: 'factures', name: 'Factures', color: '#d6932b' },
    { id: 'voyages', name: 'Voyages', color: '#0a9396' },
    { id: 'admin', name: 'Administratif', color: '#6b7280' },
    { id: 'recrut', name: 'Recrutement', color: '#c2417a' },
  ];

  const FOLDERS = [
    { id: 'inbox', name: 'Boîte de réception', icon: 'inbox' },
    { id: 'starred', name: 'Favoris', icon: 'star' },
    { id: 'snoozed', name: 'En attente', icon: 'clock' },
    { id: 'sent', name: 'Envoyés', icon: 'send' },
    { id: 'drafts', name: 'Brouillons', icon: 'draft' },
    { id: 'archive', name: 'Archivés', icon: 'archive' },
    { id: 'spam', name: 'Indésirables', icon: 'spam' },
    { id: 'trash', name: 'Corbeille', icon: 'trash' },
  ];

  const p = (...t) => t; // paragraphes

  const THREADS = [
    {
      id: 't1', folder: 'inbox', unread: true, starred: true, dayOffset: 0,
      labels: ['clients', 'travail', 'factures'], attachments: true,
      subject: 'Validation des maquettes — refonte Helios',
      preview: 'Bonjour Marie, on a bien reçu la V3, quelques retours de l’équipe produit avant le sprint…',
      ai: {
        summary: 'Le client valide globalement la V3 des maquettes mais demande 3 ajustements avant le sprint de jeudi.',
        points: [
          'Header : réduire la hauteur et ancrer le logo à gauche.',
          'Tarifs : afficher le prix annuel par défaut avec le mensuel en secondaire.',
          'Échéance souhaitée : retours intégrés pour jeudi 11 juin, réunion de cadrage à 14h.',
        ],
      },
      people: [
        { name: 'Thomas Béranger', email: 't.beranger@helios.io', color: AV.thomas },
        { name: 'Marie Lefebvre', email: ACCOUNT.email, color: ACCOUNT.color },
      ],
      messages: [
        {
          from: 'Thomas Béranger', email: 't.beranger@helios.io', color: AV.thomas,
          to: 'Marie Lefebvre', cc: 'Sophie Aubert, Clara Nguyen', time: '09:42', date: 'Aujourd’hui',
          body: p(
            'Bonjour Marie,',
            'On a bien reçu la V3 des maquettes hier soir — merci pour la réactivité, c’est du beau travail. L’équipe produit a fait un tour ce matin et le ressenti est très positif. Il nous reste trois points à caler avant de lancer le sprint :',
            '1) Le header est un peu trop haut sur desktop, on perd de l’espace au-dessus du fold. Est-ce qu’on peut le compacter et ancrer le logo franchement à gauche ?',
            '2) Sur la page tarifs, on aimerait afficher le prix annuel par défaut (avec le mensuel en option secondaire), c’est ce qui convertit le mieux chez nous.',
            '3) Dernier point, plus cosmétique : les illustrations de la section « intégrations » mériteraient un peu plus de contraste.',
            'Idéalement on aimerait avoir les retours intégrés pour jeudi, avec une réunion de cadrage à 14h. Ça te semble jouable ?',
          ),
          signature: 'Thomas Béranger\nHead of Product · Helios',
          attachments: [
            { name: 'retours-equipe-produit.pdf', size: '248 Ko', kind: 'PDF', color: '#e1664d' },
            { name: 'helios-v3-annotee.fig', size: '1,4 Mo', kind: 'FIG', color: '#7a5ae0' },
          ],
        },
      ],
    },
    {
      id: 't12', folder: 'inbox', unread: true, starred: true, dayOffset: 0,
      labels: ['clients', 'travail'], attachments: false,
      subject: 'Organisation du kickoff Flore — qui fait quoi ?',
      preview: 'Très bien pour mardi 10h. De mon côté je prépare le déroulé, est-ce que quelqu’un peut s’occuper…',
      ai: {
        summary: 'Fil de coordination pour le kickoff Flore de mardi 10h : répartition des tâches entre Marie, Yacine et Clara, salle réservée.',
        points: [
          'Marie prépare le déroulé et la présentation studio.',
          'Yacine apporte 3 références moodboard ; Clara cale la prise de notes.',
          'RDV mardi 10h en visio, lien envoyé par Sophie.',
        ],
      },
      people: [
        { name: 'Clara Nguyen', email: 'clara@studio-arène.fr', color: AV.clara },
        { name: 'Yacine Lahmar', email: 'yacine@studio-arène.fr', color: AV.yacine },
        { name: 'Sophie Aubert', email: 'sophie@studio-arène.fr', color: AV.sophie },
        { name: 'Marie Lefebvre', email: ACCOUNT.email, color: ACCOUNT.color },
      ],
      messages: [
        {
          from: 'Clara Nguyen', email: 'clara@studio-arène.fr', color: AV.clara,
          to: 'Marie Lefebvre, Yacine Lahmar', cc: 'Sophie Aubert', time: 'Hier 16:40', date: 'Hier',
          body: p(
            'Bonjour à tous,',
            'On a confirmé le kickoff avec Flore pour mardi 10h. Avant ça, il faut qu’on se répartisse un peu le travail pour arriver carrés. Je propose qu’on cale ça aujourd’hui par mail pour ne pas perdre de temps.',
            'Qui peut prendre quoi ?',
          ),
          signature: 'Clara',
        },
        {
          from: 'Marie Lefebvre', email: ACCOUNT.email, color: ACCOUNT.color,
          to: 'Clara Nguyen, Yacine Lahmar', cc: 'Sophie Aubert', time: 'Hier 17:05', date: 'Hier',
          body: p(
            'Très bien pour mardi 10h.',
            'De mon côté je prépare le déroulé de la réunion et une courte présentation du studio (5-6 slides max, on reste léger pour un premier échange). Je m’occupe aussi de relancer Julien la veille pour confirmer.',
            'Yacine, tu pourrais réunir deux ou trois références de moodboard dans l’univers cosmétique naturel ? Ça donnera de la matière concrète.',
          ),
          signature: 'Marie',
        },
        {
          from: 'Yacine Lahmar', email: 'yacine@studio-arène.fr', color: AV.yacine,
          to: 'Marie Lefebvre, Clara Nguyen', cc: 'Sophie Aubert', time: 'Hier 17:32', date: 'Hier',
          body: p(
            'Parfait, je m’en charge.',
            'Je prépare un moodboard avec trois directions assez différentes (minimal/botanique, artisanal/kraft, et une plus premium) histoire d’avoir de quoi faire réagir le client. Je le partage lundi en fin de journée.',
          ),
          signature: 'Yacine',
        },
        {
          from: 'Sophie Aubert', email: 'sophie@studio-arène.fr', color: AV.sophie,
          to: 'Marie Lefebvre, Clara Nguyen, Yacine Lahmar', time: '08:50', date: 'Aujourd’hui',
          body: p(
            'Super, c’est clair pour tout le monde alors.',
            'J’ai créé l’événement et envoyé le lien visio à Julien et à vous trois. Clara, tu veux bien prendre les notes pendant l’appel ? Je serai en déplacement et je ne pourrai suivre qu’en partie.',
            'À mardi !',
          ),
          signature: 'Sophie Aubert\nOffice Manager · Studio Arène',
        },
      ],
    },
    {
      id: 't2', folder: 'inbox', unread: true, starred: false, dayOffset: 0,
      labels: ['travail'], attachments: false,
      subject: 'Compte-rendu — atelier design system',
      preview: 'Merci à tous pour l’atelier de cet après-midi. Voici les décisions actées et les prochaines étapes…',
      preview: 'Merci à tous pour l’atelier de cet après-midi. Voici les décisions actées et les prochaines étapes…',
      ai: {
        summary: 'CR de l’atelier design system : tokens de couleur validés, refonte des composants formulaire à planifier.',
        points: [
          'Tokens couleur et typographie figés en v1.',
          'Composants formulaire à refactorer (responsable : Yacine).',
          'Prochain point de synchro vendredi 11h.',
        ],
      },
      people: [
        { name: 'Clara Nguyen', email: 'clara@studio-arène.fr', color: AV.clara },
      ],
      messages: [
        {
          from: 'Clara Nguyen', email: 'clara@studio-arène.fr', color: AV.clara,
          to: 'Yacine Lahmar <yacine@studio-arène.fr>, Rémi Faure <remi@studio-arène.fr>, Sophie Aubert <sophie@studio-arène.fr>, Marie Lefebvre <marie.lefebvre@studio-arène.fr>', cc: 'Thomas Béranger <t.beranger@helios.io>, Paul Vasseur <paul@studio-arène.fr>, Lina Costa <lina@studio-arène.fr>, Julien Mercier <julien@flore-cosmetiques.fr>, Amélie Roux <amelie.roux@gmail.com>, Direction Studio <direction@studio-arène.fr>', time: '17:08', date: 'Aujourd’hui',
          body: p(
            'Bonjour à toutes et tous,',
            'Merci pour l’atelier de cet après-midi, c’était dense mais très productif. Voici un résumé des décisions :',
            'On fige la v1 des tokens de couleur et de typographie — plus de modifications jusqu’à la sortie. Yacine prend le lead sur le refactor des composants de formulaire, l’objectif est d’avoir une première passe pour la fin de semaine.',
            'On se retrouve vendredi à 11h pour un point de synchro rapide. N’hésitez pas à ajouter vos sujets dans le doc partagé.',
            'Bonne soirée,',
          ),
          signature: 'Clara Nguyen\nDesign Lead',
        },
      ],
    },
    {
      id: 't3', folder: 'inbox', unread: false, starred: false, dayOffset: 0,
      labels: ['factures'], attachments: true,
      subject: 'Votre facture de mai est disponible',
      preview: 'Bonjour, votre facture du mois de mai (réf. INV-2026-0531) d’un montant de 49,00 € est prête…',
      ai: {
        summary: 'Facture mensuelle de 49,00 € (abonnement Pro) disponible, prélèvement le 5 juin.',
        points: [
          'Montant : 49,00 € TTC.',
          'Prélèvement automatique le 5 juin.',
        ],
      },
      people: [{ name: 'Facturation', email: 'billing@noteflow.com', color: AV.notion }],
      messages: [
        {
          from: 'Noteflow', email: 'billing@noteflow.com', color: AV.notion,
          to: 'Marie Lefebvre', time: '08:15', date: 'Aujourd’hui',
          body: p(
            'Bonjour Marie,',
            'Votre facture du mois de mai est désormais disponible dans votre espace client. Le montant de 49,00 € sera prélevé automatiquement le 5 juin sur le moyen de paiement enregistré.',
            'Merci de votre confiance,',
          ),
          signature: 'L’équipe Noteflow',
          attachments: [{ name: 'facture-mai-2026.pdf', size: '86 Ko', kind: 'PDF', color: '#2c6e49' }],
        },
      ],
    },
    {
      id: 't4', folder: 'inbox', unread: false, starred: true, dayOffset: 1,
      labels: ['perso', 'voyages'], attachments: false,
      subject: 'Re: Week-end à Lisbonne en juillet ?',
      preview: 'Carrément partante ! J’ai regardé les vols, il y a des choses correctes le vendredi soir…',
      ai: null,
      people: [
        { name: 'Amélie Roux', email: 'amelie.roux@gmail.com', color: AV.amelie },
        { name: 'Marie Lefebvre', email: ACCOUNT.email, color: ACCOUNT.color },
      ],
      messages: [
        {
          from: 'Marie Lefebvre', email: ACCOUNT.email, color: ACCOUNT.color,
          to: 'Amélie Roux', time: 'Lun. 16:20', date: 'Lundi',
          body: p('Hello ! Ça te dirait un week-end à Lisbonne mi-juillet ? J’ai quelques jours à poser.'),
          signature: 'M',
        },
        {
          from: 'Amélie Roux', email: 'amelie.roux@gmail.com', color: AV.amelie,
          to: 'Marie Lefebvre', time: 'Hier 21:34', date: 'Hier',
          body: p(
            'Carrément partante !! 🙌',
            'J’ai jeté un œil aux vols, il y a des choses correctes le vendredi soir vers 19h et un retour le dimanche en fin d’aprem. On serait autour de 140 € l’aller-retour si on réserve cette semaine.',
            'Je te fais suivre deux ou trois adresses où dormir à Alfama, j’ai des supers souvenirs du quartier.',
          ),
          signature: 'Bises, Amélie',
        },
      ],
    },
    {
      id: 't5', folder: 'inbox', unread: true, starred: false, pinned: true, dayOffset: 0,
      labels: ['clients'], attachments: false,
      subject: 'Demande de devis — identité visuelle',
      preview: 'Bonjour, nous lançons une marque de cosmétiques naturels et cherchons un studio pour…',
      ai: {
        summary: 'Prospect (cosmétiques naturels) demande un devis pour une identité visuelle complète, lancement à l’automne.',
        points: [
          'Périmètre : logo, charte, packaging, site vitrine.',
          'Budget évoqué : 8–12 k€.',
          'Souhaite un premier échange visio la semaine prochaine.',
        ],
      },
      people: [{ name: 'Julien Mercier', email: 'julien@flore-cosmetiques.fr', color: AV.julien }],
      messages: [
        {
          from: 'Julien Mercier', email: 'julien@flore-cosmetiques.fr', color: AV.julien,
          to: 'Studio Arène', time: '11:27', date: 'Aujourd’hui',
          body: p(
            'Bonjour,',
            'Nous lançons à l’automne une marque de cosmétiques naturels et sommes à la recherche d’un studio pour construire notre identité visuelle de A à Z : logo, charte graphique, packaging et un petit site vitrine.',
            'Votre portfolio nous a beaucoup parlé, en particulier le travail réalisé pour Helios. Notre budget se situe autour de 8 à 12 k€. Seriez-vous disponibles pour un premier échange en visio la semaine prochaine ?',
            'Au plaisir d’échanger,',
          ),
          signature: 'Julien Mercier\nCo-fondateur · Flore',
        },
      ],
    },
    {
      id: 't6', folder: 'inbox', unread: false, starred: false, dayOffset: 1,
      labels: ['travail'], attachments: true,
      subject: 'Assets exportés — campagne été',
      preview: 'Salut Marie, j’ai poussé tous les exports dans le drive. Les bannières sont aux 3 formats…',
      ai: null,
      people: [{ name: 'Yacine Lahmar', email: 'yacine@studio-arène.fr', color: AV.yacine }],
      messages: [
        {
          from: 'Yacine Lahmar', email: 'yacine@studio-arène.fr', color: AV.yacine,
          to: 'Marie Lefebvre', time: 'Hier 18:02', date: 'Hier',
          body: p(
            'Salut Marie,',
            'J’ai poussé tous les exports de la campagne été dans le drive partagé. Les bannières sont disponibles aux trois formats demandés (1:1, 4:5 et 16:9), plus les versions animées.',
            'Dis-moi si tu veux que je prépare aussi les déclinaisons stories.',
          ),
          signature: 'Yacine',
          attachments: [
            { name: 'campagne-ete-exports.zip', size: '24,6 Mo', kind: 'ZIP', color: '#d6932b' },
          ],
        },
      ],
    },
    {
      id: 't7', folder: 'inbox', unread: false, starred: false, dayOffset: 6,
      labels: [], attachments: false,
      subject: 'Newsletter — Les tendances design de juin',
      preview: 'Au sommaire ce mois-ci : le retour du brutalisme soft, les micro-interactions qui comptent…',
      ai: null,
      people: [{ name: 'Designer Weekly', email: 'hello@designerweekly.co', color: AV.newsletter }],
      messages: [
        {
          from: 'Designer Weekly', email: 'hello@designerweekly.co', color: AV.newsletter,
          to: 'Abonnés', time: 'Mar. 07:30', date: 'Mardi',
          body: p(
            'Bonjour,',
            'Au sommaire de l’édition de juin : le retour du « brutalisme soft », un dossier sur les micro-interactions qui font vraiment la différence, et une interview de l’équipe derrière le rebrand de l’année.',
            'Bonne lecture !',
          ),
          signature: 'L’équipe Designer Weekly',
        },
      ],
    },
    {
      id: 't8', folder: 'inbox', unread: false, starred: false, dayOffset: 7,
      labels: ['travail'], attachments: false,
      subject: 'Re: Planning des congés d’été',
      preview: 'Parfait pour moi, je pose la dernière semaine de juillet et la première d’août…',
      ai: null,
      people: [{ name: 'Rémi Faure', email: 'remi@studio-arène.fr', color: AV.remi }],
      messages: [
        {
          from: 'Rémi Faure', email: 'remi@studio-arène.fr', color: AV.remi,
          to: 'Équipe', time: 'Lun. 10:11', date: 'Lundi',
          body: p('Parfait pour moi, je pose la dernière semaine de juillet et la première d’août. On garde une permanence à deux sur cette période ?'),
          signature: 'Rémi',
        },
      ],
    },

    // Snoozé
    {
      id: 't9', folder: 'snoozed', unread: false, starred: false, dayOffset: 5,
      labels: ['factures'], attachments: false, snoozedUntil: 'Demain · 09:00',
      subject: 'Renouvellement nom de domaine',
      preview: 'Votre domaine studio-arene.fr expire dans 30 jours. Pensez à renouveler pour éviter…',
      ai: null,
      people: [{ name: 'Gandi', email: 'noreply@gandi.net', color: '#1d4e89' }],
      messages: [
        {
          from: 'Gandi', email: 'noreply@gandi.net', color: '#1d4e89',
          to: 'Marie Lefebvre', time: 'Mer. 14:00', date: 'Mercredi',
          body: p('Bonjour, votre nom de domaine studio-arene.fr expire dans 30 jours. Pensez à le renouveler pour éviter toute interruption de service.'),
          signature: 'L’équipe Gandi',
        },
      ],
    },

    // Envoyés
    {
      id: 't10', folder: 'sent', unread: false, starred: false, dayOffset: 0,
      labels: ['clients'], attachments: false,
      subject: 'Proposition créneau — kickoff projet',
      preview: 'Bonjour Julien, merci pour votre message, votre projet nous intéresse beaucoup…',
      ai: null,
      people: [{ name: 'Julien Mercier', email: 'julien@flore-cosmetiques.fr', color: AV.julien }],
      messages: [
        {
          from: 'Marie Lefebvre', email: ACCOUNT.email, color: ACCOUNT.color,
          to: 'Julien Mercier', time: '12:05', date: 'Aujourd’hui',
          body: p('Bonjour Julien, merci pour votre message, votre projet nous intéresse beaucoup. Seriez-vous disponible mardi prochain à 10h pour un premier échange ?'),
          signature: 'Marie Lefebvre · Studio Arène',
        },
      ],
    },

    // Brouillon
    {
      id: 't11', folder: 'drafts', unread: false, starred: false, dayOffset: 0,
      labels: [], attachments: false, draft: true,
      subject: 'Re: Validation des maquettes — refonte Helios',
      preview: 'Bonjour Thomas, c’est noté pour les trois points, je m’en occupe et je vous renvoie…',
      ai: null,
      people: [{ name: 'Thomas Béranger', email: 't.beranger@helios.io', color: AV.thomas }],
      messages: [
        {
          from: 'Marie Lefebvre', email: ACCOUNT.email, color: ACCOUNT.color,
          to: 'Thomas Béranger', time: 'Brouillon', date: '—',
          body: p('Bonjour Thomas, c’est noté pour les trois points, je m’en occupe et je vous renvoie une version corrigée'),
          signature: '',
        },
      ],
    },
  ];

  /* ============================================================
     Génération d'un grand volume de messages (scroll infini)
     ============================================================ */
  // RNG déterministe (mulberry32) -> données stables d'un chargement à l'autre
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let tt = Math.imul(a ^ (a >>> 15), 1 | a);
      tt = (tt + Math.imul(tt ^ (tt >>> 7), 61 | tt)) ^ tt;
      return ((tt ^ (tt >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rng = mulberry32(20260608);
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  const chance = (p) => rng() < p;

  // Expéditeurs récurrents
  const SENDERS = [
    { name: 'Thomas Béranger', email: 't.beranger@helios.io', color: AV.thomas, kind: 'client' },
    { name: 'Julien Mercier', email: 'julien@flore-cosmetiques.fr', color: AV.julien, kind: 'client' },
    { name: 'Camille Roussel', email: 'c.roussel@atelier-nord.fr', color: '#b5651d', kind: 'client' },
    { name: 'Hugo Bertrand', email: 'hugo@maison-velvet.com', color: '#5a7d9a', kind: 'client' },
    { name: 'Nadia Belkacem', email: 'nadia@studiolune.fr', color: '#a8327d', kind: 'client' },
    { name: 'Clara Nguyen', email: 'clara@studio-arène.fr', color: AV.clara, kind: 'equipe' },
    { name: 'Yacine Lahmar', email: 'yacine@studio-arène.fr', color: AV.yacine, kind: 'equipe' },
    { name: 'Rémi Faure', email: 'remi@studio-arène.fr', color: AV.remi, kind: 'equipe' },
    { name: 'Sophie Aubert', email: 'sophie@studio-arène.fr', color: AV.sophie, kind: 'equipe' },
    { name: 'Paul Vasseur', email: 'paul@studio-arène.fr', color: AV.paul, kind: 'equipe' },
    { name: 'Lina Costa', email: 'lina@studio-arène.fr', color: AV.lina, kind: 'equipe' },
    { name: 'Amélie Roux', email: 'amelie.roux@gmail.com', color: AV.amelie, kind: 'perso' },
    { name: 'Maxime Dubois', email: 'max.dubois@proton.me', color: '#3a7bd5', kind: 'perso' },
    { name: 'Inès Moreau', email: 'ines.moreau@gmail.com', color: '#c2417a', kind: 'perso' },
    { name: 'Designer Weekly', email: 'hello@designerweekly.co', color: AV.newsletter, kind: 'news' },
    { name: 'Type Notes', email: 'news@typenotes.io', color: '#6b7280', kind: 'news' },
    { name: 'Figma', email: 'updates@figma.com', color: AV.figma, kind: 'news' },
    { name: 'Noteflow', email: 'billing@noteflow.com', color: AV.notion, kind: 'facture' },
    { name: 'OVHcloud', email: 'noreply@ovh.com', color: '#123a6b', kind: 'facture' },
    { name: 'URSSAF', email: 'noreply@urssaf.fr', color: '#2c6e49', kind: 'facture' },
    { name: 'Adobe', email: 'message@adobe.com', color: '#d1410c', kind: 'facture' },
    { name: 'Trainline', email: 'info@trainline.fr', color: AV.voyage, kind: 'voyage' },
  ];

  // Modèles de sujets / aperçus par type
  const TPL = {
    client: [
      ['Retours sur la dernière itération', 'Merci pour l’envoi, l’équipe a quelques remarques avant de valider la suite…'],
      ['Point d’avancement projet', 'Petit récap de là où on en est et des prochaines étapes à caler ensemble…'],
      ['Question sur le devis', 'Bonjour, nous avons relu la proposition et il nous reste deux ou trois points à éclaircir…'],
      ['Demande de modification', 'Est-ce qu’on pourrait ajuster la section d’en-tête avant la mise en ligne ?'],
      ['Validation du jalon 2', 'C’est tout bon de notre côté pour le jalon 2, vous pouvez lancer la phase suivante…'],
      ['Planning de livraison', 'On aimerait caler une date de livraison ferme pour présenter en interne…'],
      ['Brief complémentaire', 'Voici quelques éléments de contexte supplémentaires pour cadrer le travail…'],
      ['Relecture avant mise en prod', 'Dernière relecture avant la mise en production, deux coquilles repérées…'],
    ],
    equipe: [
      ['Compte-rendu de réunion', 'Voici les décisions actées cet après-midi et qui fait quoi pour la suite…'],
      ['Synchro de la semaine', 'On se cale un point rapide demain ? J’ai deux sujets à débloquer…'],
      ['Revue de design', 'J’ai poussé les écrans sur le board, dites-moi vos retours avant jeudi…'],
      ['Demande de relecture', 'Tu pourrais jeter un œil au doc avant que je l’envoie au client ?'],
      ['Mise à jour du planning', 'J’ai décalé deux tâches, regardez si ça tient toujours de votre côté…'],
      ['Partage de ressources', 'J’ai rangé tous les assets dans le drive, le lien est dans le doc partagé…'],
      ['Organisation kickoff', 'On se répartit le travail avant le kickoff ? Je propose qu’on cale ça par mail…'],
      ['Congés et permanence', 'Pensez à poser vos dates avant la fin du mois pour qu’on organise la permanence…'],
    ],
    perso: [
      ['Week-end à prévoir', 'Carrément partante ! J’ai regardé, il y a des créneaux sympas si on réserve tôt…'],
      ['Des nouvelles', 'Hello ! Ça fait un moment, on se cale un verre la semaine prochaine ?'],
      ['Photos du week-end', 'Je t’envoie quelques photos, on s’est vraiment régalés, merci pour l’organisation…'],
      ['Anniversaire de Léa', 'On prépare une surprise pour Léa, tu serais dispo le samedi soir ?'],
      ['Recommandation resto', 'Tu m’avais demandé une adresse, j’ai testé un super endroit ce week-end…'],
    ],
    news: [
      ['Les tendances de la semaine', 'Au sommaire : nouveautés outils, une interview et trois ressources à garder…'],
      ['Nouveautés produit', 'On a déployé plusieurs améliorations cette semaine, voici ce qui change pour vous…'],
      ['Sélection du mois', 'Notre sélection de projets inspirants et un dossier sur la typographie éditoriale…'],
      ['Webinaire à venir', 'Inscrivez-vous à notre prochaine session en ligne, places limitées…'],
    ],
    facture: [
      ['Votre facture est disponible', 'Votre facture du mois est prête, le prélèvement interviendra dans quelques jours…'],
      ['Confirmation de paiement', 'Nous confirmons la réception de votre paiement, merci de votre confiance…'],
      ['Renouvellement d’abonnement', 'Votre abonnement sera renouvelé automatiquement à la date d’échéance…'],
      ['Échéance à venir', 'Un rappel : une échéance arrive bientôt, pensez à vérifier vos coordonnées…'],
    ],
    voyage: [
      ['Votre billet de train', 'Votre billet est confirmé, retrouvez les détails du trajet en pièce jointe…'],
      ['Rappel de voyage', 'Votre départ approche, voici un récapitulatif pratique avant le jour J…'],
      ['Modification d’horaire', 'L’horaire de votre trajet a légèrement changé, vérifiez les nouveaux détails…'],
    ],
  };

  const KIND_LABELS = {
    client: ['clients'], equipe: ['travail'], perso: ['perso'],
    news: [], facture: ['factures'], voyage: ['voyages', 'perso'],
  };

  // Base : 8 juin 2026 = lundi
  const DOW = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  const DOW_FULL = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
  function hhmm() {
    const h = 7 + Math.floor(rng() * 13);
    const m = Math.floor(rng() * 60);
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  }
  function timeLabel(off, hm) {
    if (off === 0) return hm;
    if (off === 1) return 'Hier ' + hm;
    if (off <= 6) {
      const base = new Date(2026, 5, 8);
      base.setDate(base.getDate() - off);
      return DOW[base.getDay()] + ' ' + hm;
    }
    const base = new Date(2026, 5, 8);
    base.setDate(base.getDate() - off);
    return base.getDate() + ' ' + FR_MONTHS_SHORT[base.getMonth()];
  }
  function dateLabel(off) {
    if (off === 0) return 'Aujourd’hui';
    if (off === 1) return 'Hier';
    const base = new Date(2026, 5, 8);
    base.setDate(base.getDate() - off);
    if (off <= 6) return DOW_FULL[base.getDay()];
    return base.getDate() + ' ' + FR_MONTHS_SHORT[base.getMonth()] + ' 2026';
  }
  const FR_MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

  const BODY_FILL = [
    'Je reste évidemment disponible si vous avez la moindre question, n’hésitez pas à revenir vers moi.',
    'Dites-moi ce que vous en pensez et on avance en conséquence dès cette semaine.',
    'Je vous laisse regarder de votre côté et reviens vers vous très vite avec une proposition.',
    'On peut aussi en discuter de vive voix si c’est plus simple, je me cale sur vos dispos.',
    'Merci d’avance pour votre retour, ça nous aiderait à tenir le planning prévu.',
  ];
  const ATTACH_POOL = [
    { name: 'document.pdf', size: '142 Ko', kind: 'PDF', color: '#e1664d' },
    { name: 'maquette.fig', size: '2,1 Mo', kind: 'FIG', color: '#7a5ae0' },
    { name: 'export-assets.zip', size: '18,3 Mo', kind: 'ZIP', color: '#d6932b' },
    { name: 'facture.pdf', size: '86 Ko', kind: 'PDF', color: '#2c6e49' },
    { name: 'planning.xlsx', size: '64 Ko', kind: 'XLS', color: '#1f8a5b' },
  ];

  // Distribution des dates sur ~30 jours, plus dense vers aujourd'hui
  function genOffset(i, total) {
    const r = rng();
    // courbe : plus de messages récents
    return Math.floor(Math.pow(r, 1.7) * 30);
  }

  const GEN = [];
  const TARGET = 160;
  let gi = 0;
  while (GEN.length < TARGET) {
    const s = pick(SENDERS);
    const tpls = TPL[s.kind];
    const [subjBase, preview] = pick(tpls);
    const off = genOffset(gi, TARGET);
    const hm = hhmm();
    const isReply = s.kind !== 'news' && s.kind !== 'facture' && s.kind !== 'voyage' && chance(0.35);
    const subject = (isReply ? 'Re: ' : '') + subjBase;
    const unread = off <= 2 ? chance(0.55) : off <= 6 ? chance(0.2) : chance(0.06);
    const starred = chance(0.08);
    const hasAttach = (s.kind === 'facture' || s.kind === 'voyage') ? chance(0.5) : chance(0.18);
    const nMsg = isReply ? 1 + Math.floor(rng() * 3) : 1;

    const messages = [];
    for (let k = 0; k < nMsg; k++) {
      const fromMe = isReply && k % 2 === 1;
      const sender = fromMe ? { name: ACCOUNT.name, email: ACCOUNT.email, color: ACCOUNT.color } : s;
      const body = [
        'Bonjour' + (s.kind === 'perso' ? ' !' : ','),
        preview,
        pick(BODY_FILL),
      ];
      messages.push({
        from: sender.name, email: sender.email, color: sender.color,
        to: fromMe ? s.name : ACCOUNT.name,
        time: k === nMsg - 1 ? timeLabel(off, hm) : timeLabel(off + (nMsg - k), hhmm()),
        date: k === nMsg - 1 ? dateLabel(off) : dateLabel(off + (nMsg - k)),
        body,
        signature: fromMe ? 'Marie' : s.name.split(' ')[0],
        attachments: (k === nMsg - 1 && hasAttach) ? [ { ...pick(ATTACH_POOL) } ] : undefined,
      });
    }

    GEN.push({
      id: 'g' + (gi++),
      folder: 'inbox',
      unread, starred,
      dayOffset: off,
      labels: KIND_LABELS[s.kind].slice(),
      attachments: hasAttach,
      subject,
      preview,
      ai: null,
      people: [
        { name: s.name, email: s.email, color: s.color },
        { name: ACCOUNT.name, email: ACCOUNT.email, color: ACCOUNT.color },
      ],
      messages,
    });
  }

  // Les messages écrits à la main restent en tête ; le reste vient gonfler la liste
  THREADS.push(...GEN);

  /* ============================================================
     Vivier de messages « entrants » (simulation d'arrivée live)
     ============================================================ */
  const INCOMING = [
    {
      from: { name: 'Thomas Béranger', email: 't.beranger@helios.io', color: AV.thomas },
      labels: ['clients', 'travail'], attachments: true,
      subject: 'Re: Validation des maquettes — refonte Helios',
      preview: 'Parfait, merci Marie ! On valide les trois points. Une dernière chose côté tarifs avant jeudi…',
      body: [
        'Bonjour Marie,',
        'Parfait, merci pour la réactivité ! On valide les trois points de notre côté. Juste une dernière chose sur la page tarifs : peux-tu prévoir une petite mention « sans engagement » sous le bouton annuel ?',
        'On se voit jeudi à 14h pour le cadrage. Belle journée,',
      ],
      signature: 'Thomas Béranger\nHead of Product · Helios',
      attach: { name: 'mention-tarifs.pdf', size: '64 Ko', kind: 'PDF', color: '#e1664d' },
    },
    {
      from: { name: 'Julien Mercier', email: 'julien@flore-cosmetiques.fr', color: AV.julien },
      labels: ['clients'], attachments: false,
      subject: 'Re: Proposition créneau — kickoff projet',
      preview: 'Mardi 10h nous convient parfaitement. On a hâte de démarrer, à très vite !',
      body: [
        'Bonjour Marie,',
        'Mardi 10h nous convient parfaitement. On vous prépare un petit brief avec nos références et nos contraintes packaging d’ici là.',
        'On a hâte de démarrer, merci à vous !',
      ],
      signature: 'Julien Mercier\nCo-fondateur · Flore',
    },
    {
      from: { name: 'Sophie Aubert', email: 'sophie@studio-arène.fr', color: AV.sophie },
      labels: ['travail'], attachments: false,
      subject: 'Salle réservée pour le kickoff',
      preview: 'C’est bon, j’ai réservé la grande salle mardi de 10h à 12h. Le café sera prêt 😉',
      body: [
        'Coucou,',
        'J’ai réservé la grande salle mardi de 10h à 12h, et commandé de quoi tenir (café, viennoiseries). L’écran et le visio sont vérifiés.',
        'Dites-moi s’il vous faut autre chose !',
      ],
      signature: 'Sophie',
    },
    {
      from: { name: 'Amélie Roux', email: 'amelie.roux@gmail.com', color: AV.amelie },
      labels: ['perso', 'voyages'], attachments: false,
      subject: 'Re: Week-end à Lisbonne en juillet ?',
      preview: 'J’ai bloqué les vols !! Vendredi 19h, retour dimanche. Je t’envoie l’adresse de l’appart à Alfama 🏠',
      body: [
        'Ça y est, j’ai bloqué les vols !! 🙌',
        'Vendredi 19h à l’aller, retour dimanche en fin d’après-midi, comme prévu. J’ai aussi trouvé un super petit appart à Alfama avec terrasse — je te fais suivre le lien.',
        'On part en vacances ✨',
      ],
      signature: 'Bisous, Amélie',
    },
    {
      from: { name: 'Yacine Lahmar', email: 'yacine@studio-arène.fr', color: AV.yacine },
      labels: ['travail'], attachments: true,
      subject: 'Moodboard Flore — 3 directions',
      preview: 'Comme promis, le moodboard est prêt. Trois pistes assez différentes, dis-moi laquelle te parle…',
      body: [
        'Salut Marie,',
        'Le moodboard pour Flore est prêt, avec les trois directions dont on avait parlé : minimal/botanique, artisanal/kraft, et une plus premium. J’ai mis une planche par piste.',
        'Dis-moi laquelle te parle le plus, qu’on arrive alignés mardi.',
      ],
      signature: 'Yacine',
      attach: { name: 'moodboard-flore.pdf', size: '4,2 Mo', kind: 'PDF', color: '#7a5ae0' },
    },
    {
      from: { name: 'Noteflow', email: 'billing@noteflow.com', color: AV.notion },
      labels: ['factures'], attachments: true,
      subject: 'Confirmation de paiement — 49,00 €',
      preview: 'Nous confirmons la réception de votre paiement de 49,00 € pour le mois de juin. Merci !',
      body: [
        'Bonjour Marie,',
        'Nous confirmons la réception de votre paiement de 49,00 € pour l’abonnement Pro du mois de juin. Votre reçu est disponible en pièce jointe.',
        'Merci de votre confiance,',
      ],
      signature: 'L’équipe Noteflow',
      attach: { name: 'recu-juin-2026.pdf', size: '72 Ko', kind: 'PDF', color: '#2c6e49' },
    },
  ];

  // Événements calendrier (mois de juin 2026)
  const EVENTS = [
    { day: 3, title: 'Atelier design system', start: '15:00', color: '#2a6fdb' },
    { day: 5, title: 'Prélèvement Noteflow', start: '—', color: '#d6932b' },
    { day: 8, title: 'Synchro équipe', start: '10:00', color: '#1f8a5b' },
    { day: 8, title: 'Revue portfolio', start: '16:30', color: '#7a5ae0' },
    { day: 11, title: 'Cadrage Helios', start: '14:00', color: '#e1664d' },
    { day: 11, title: 'Déj. client Flore', start: '12:30', color: '#0a9396' },
    { day: 12, title: 'Synchro design', start: '11:00', color: '#2a6fdb' },
    { day: 16, title: 'Kickoff Flore', start: '10:00', color: '#7a5ae0' },
    { day: 19, title: 'Livraison campagne été', start: '18:00', color: '#d6932b' },
    { day: 24, title: 'Rétro sprint', start: '15:00', color: '#1f8a5b' },
    { day: 26, title: 'Off — congé', start: '—', color: '#0a9396' },
  ];

  /* ---------- compte secondaire : Studio Arène (boîte partagée) ---------- */
  const STUDIO_ACCOUNT = { id: 'studio', name: 'Studio Arène', email: 'contact@studio-arene.fr', initials: 'SA', color: '#1f8a5b', square: true };
  const STUDIO_LABELS = [
    { id: 's1', name: 'Clients', color: '#1f8a5b' },
    { id: 's2', name: 'Devis', color: '#d6932b' },
    { id: 's3', name: 'Presse', color: '#7a5ae0' },
  ];
  const sMe = { name: STUDIO_ACCOUNT.name, email: STUDIO_ACCOUNT.email, color: STUDIO_ACCOUNT.color };
  const sThread = (id, o, from, msg) => ({
    id, folder: 'inbox', unread: false, starred: false, dayOffset: 0, labels: [], attachments: false, ai: null,
    ...o, people: [from, sMe],
    messages: [{ from: from.name, email: from.email, color: from.color, to: STUDIO_ACCOUNT.name, ...msg }],
  });
  const STUDIO_THREADS = [
    sThread('st1', { unread: true, labels: ['s2'], attachments: true, subject: 'Demande de devis — identité visuelle Maison Oré', preview: 'Bonjour, nous ouvrons une épicerie fine à Lyon en septembre et cherchons un studio pour…' },
      { name: 'Hélène Marchand', email: 'helene@maison-ore.fr', color: '#d6932b' },
      { time: '10:18', date: 'Aujourd’hui', body: p('Bonjour,', 'Nous ouvrons une épicerie fine à Lyon en septembre et cherchons un studio pour créer notre identité : logo, packaging et enseigne.', 'Vous trouverez notre brief en pièce jointe. Seriez-vous disponibles pour un premier appel la semaine prochaine ?', 'Bien à vous,'), signature: 'Hélène Marchand\nFondatrice · Maison Oré', attachments: [{ name: 'brief-maison-ore.pdf', size: '412 Ko', kind: 'PDF', color: '#d6932b' }] }),
    sThread('st2', { unread: true, starred: true, labels: ['s3'], subject: 'Interview pour le dossier « Studios à suivre »', preview: 'Nous préparons un dossier sur les jeunes studios de design et aimerions vous interviewer…' },
      { name: 'Antoine Kessler', email: 'a.kessler@etapes-mag.fr', color: '#7a5ae0' },
      { time: '08:52', date: 'Aujourd’hui', body: p('Bonjour à l’équipe,', 'Nous préparons pour le numéro de juillet un dossier sur les jeunes studios de design à suivre, et Studio Arène fait partie de notre sélection.', 'Auriez-vous 30 minutes pour un entretien d’ici fin juin ? Nous aurions aussi besoin de 3 à 4 visuels de projets récents.'), signature: 'Antoine Kessler\nJournaliste · Étapes' }),
    sThread('st3', { labels: ['s1'], dayOffset: 1, subject: 'Re: Livraison des fichiers Flore', preview: 'Merci, tout est bien arrivé ! Petite question sur les déclinaisons pour les réseaux…' },
      { name: 'Sophie Aubert', email: 'sophie@flore-cosmetiques.fr', color: '#c2417a' },
      { time: '17:40', date: 'Hier', body: p('Merci, tout est bien arrivé !', 'Petite question : pourriez-vous nous faire les déclinaisons pour les stories Instagram ? On aimerait les avoir avant le lancement.'), signature: 'Sophie Aubert\nMarketing · Flore' }),
    sThread('st4', { labels: ['s2'], dayOffset: 3, subject: 'Relance — devis site vitrine Atelier Nord', preview: 'Je reviens vers vous concernant le devis envoyé le 2 juin, avez-vous pu en discuter…' },
      { name: 'Karim Benali', email: 'karim@ateliernord.fr', color: '#118ab2' },
      { time: '11:05', date: 'Lun.', body: p('Bonjour,', 'Je reviens vers vous au sujet du devis pour notre site vitrine. Nous avons une réunion d’associés vendredi : pouvez-vous nous confirmer le calendrier proposé ?', 'Merci d’avance,'), signature: 'Karim Benali\nAtelier Nord' }),
  ];

  window.MAIL = { ACCOUNT, LABELS, FOLDERS, THREADS, EVENTS, AV, INCOMING, STUDIO: { ACCOUNT: STUDIO_ACCOUNT, LABELS: STUDIO_LABELS, THREADS: STUDIO_THREADS } };
})();
