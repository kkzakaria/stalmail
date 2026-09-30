/* ============================================================
   Aide & raccourcis — webmail
   Vue plein-cadre : référence des raccourcis clavier, gestes
   tactiles et liens d'aide. Les raccourcis listés correspondent
   à ceux réellement câblés dans App (mail-app.jsx).
   Dépend de: Icon (window). Exporté sur window: HelpView
   ============================================================ */
const { useState } = React;

const SHORTCUT_GROUPS = [
  {
    title: 'Général',
    items: [
      { keys: ['?'], desc: 'Ouvrir l’aide et les raccourcis' },
      { keys: ['/'], desc: 'Rechercher dans les messages' },
      { keys: ['C'], desc: 'Rédiger un nouveau message' },
      { keys: ['Échap'], desc: 'Fermer la fenêtre ou annuler' },
    ],
  },
  {
    title: 'Navigation',
    items: [
      { keys: ['J'], desc: 'Conversation suivante' },
      { keys: ['K'], desc: 'Conversation précédente' },
      { keys: ['Entrée'], desc: 'Ouvrir la conversation' },
      { keys: ['U'], desc: 'Revenir à la liste' },
    ],
  },
  {
    title: 'Aller à',
    combo: true,
    items: [
      { keys: ['G', 'I'], desc: 'Boîte de réception' },
      { keys: ['G', 'F'], desc: 'Favoris' },
      { keys: ['G', 'E'], desc: 'Messages envoyés' },
      { keys: ['G', 'B'], desc: 'Brouillons' },
      { keys: ['G', 'A'], desc: 'Archivés' },
      { keys: ['G', 'C'], desc: 'Corbeille' },
    ],
  },
  {
    title: 'Sur la conversation',
    items: [
      { keys: ['E'], desc: 'Archiver' },
      { keys: ['#'], desc: 'Supprimer' },
      { keys: ['S'], desc: 'Activer / retirer le favori' },
      { keys: ['X'], desc: 'Sélectionner la conversation' },
    ],
  },
];

const GESTURES = [
  { ic: 'archive', bg: '#2f9e64', title: 'Glisser vers la droite', desc: 'Archive la conversation.' },
  { ic: 'trash2', bg: '#d6493b', title: 'Glisser vers la gauche', desc: 'Déplace la conversation vers la corbeille.' },
  { ic: 'more', bg: '#6b7280', title: 'Appui long', desc: 'Ouvre le menu d’actions de la conversation.' },
];

const HELP_LINKS = [
  { ic: 'book', title: 'Centre d’aide', desc: 'Guides et articles pour prendre en main votre messagerie', toast: 'Ouverture du centre d’aide' },
  { ic: 'mail', title: 'Contacter le support', desc: 'Notre équipe répond sous 24 h ouvrées', toast: 'Formulaire de contact ouvert' },
  { ic: 'sparkle', title: 'Nouveautés', desc: 'Découvrez les dernières fonctionnalités', toast: 'Journal des nouveautés' },
];

function HelpKeys({ keys, combo }) {
  return (
    <span className="kr-keys">
      {keys.map((k, i) => (
        <React.Fragment key={i}>
          {i > 0 && (combo ? <span className="kr-then">puis</span> : <span className="kr-plus">+</span>)}
          <kbd className="kc">{k}</kbd>
        </React.Fragment>
      ))}
    </span>
  );
}

function HelpView({ touch, onOpenNav, onClose, onToast }) {
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();

  const groups = SHORTCUT_GROUPS
    .map((g) => ({
      ...g,
      items: query ? g.items.filter((it) => it.desc.toLowerCase().includes(query) || it.keys.join(' ').toLowerCase().includes(query)) : g.items,
    }))
    .filter((g) => g.items.length > 0);

  const gesturesMatch = !query || 'gestes tactiles glisser appui'.includes(query)
    ? GESTURES.filter((g) => !query || (g.title + ' ' + g.desc).toLowerCase().includes(query) || 'gestes'.includes(query))
    : [];
  const showGestures = gesturesMatch.length > 0;
  const noResult = query && groups.length === 0 && !showGestures;

  return (
    <section className="help">
      <div className="set-top">
        <button className="icon-btn nav-toggle" onClick={onOpenNav} title="Menu"><Icon name="menu" size={20} /></button>
        <h2>Aide &amp; raccourcis</h2>
        <span className="set-top-sp"></span>
        <button className="icon-btn sm" onClick={onClose} title="Fermer"><Icon name="x" size={18} /></button>
      </div>

      <div className="help-body scroll">
        <div className="help-inner fade-in">
          <div className="help-hero">
            <span className="hh-badge"><Icon name="help" size={26} /></span>
            <div>
              <h1>Aide &amp; raccourcis</h1>
              <p>Travaillez plus vite au clavier. Voici les raccourcis disponibles dans votre messagerie.</p>
            </div>
          </div>

          <div className="help-search">
            <Icon name="search" size={16} style={{ color: 'var(--muted)' }} />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Rechercher un raccourci ou une action…"
            />
            {q && <button className="icon-btn sm" style={{ minWidth: 24, height: 24 }} onClick={() => setQ('')}><Icon name="x" size={14} /></button>}
          </div>

          {noResult && (
            <div className="set-card" style={{ marginBottom: 16 }}>
              <div className="set-card-body">
                <div className="set-row" style={{ color: 'var(--muted)' }}>
                  <div className="set-row-k">
                    <div className="set-row-title">Aucun résultat pour « {q} »</div>
                    <div className="set-row-desc">Essayez un autre mot-clé, comme « archiver » ou « rechercher ».</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {groups.map((g) => (
            <div className="set-card" key={g.title}>
              <div className="set-card-h">{g.title}</div>
              <div className="kbd-list">
                {g.items.map((it, i) => (
                  <div className="kbd-row" key={i}>
                    <span className="kr-desc">{it.desc}</span>
                    <HelpKeys keys={it.keys} combo={g.combo} />
                  </div>
                ))}
              </div>
            </div>
          ))}

          {showGestures && (
            <div className="set-card">
              <div className="set-card-h">Gestes tactiles</div>
              <div className="set-card-body">
                {gesturesMatch.map((g) => (
                  <div className="help-gesture" key={g.title}>
                    <span className="hg-ic" style={{ background: g.bg }}><Icon name={g.ic} size={19} /></span>
                    <div className="hg-tx">
                      <b>{g.title}</b>
                      <span>{g.desc}</span>
                    </div>
                  </div>
                ))}
              </div>
              {!touch && (
                <div className="set-row" style={{ borderTop: '1px solid var(--line-2)' }}>
                  <div className="set-row-k">
                    <div className="set-row-desc" style={{ marginTop: 0 }}>
                      Disponibles sur écran tactile — passez l’aperçu sur « Mobile » ou « Tablette » pour les essayer.
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {!query && (
            <div className="set-card last">
              <div className="set-card-h">Besoin d’aide ?</div>
              <div className="set-card-body">
                {HELP_LINKS.map((l) => (
                  <button className="help-link" key={l.title} onClick={() => onToast && onToast(l.toast)}>
                    <span className="hl-ic"><Icon name={l.ic} size={18} /></span>
                    <span className="hl-tx">
                      <b>{l.title}</b>
                      <span>{l.desc}</span>
                    </span>
                    <Icon name="chevRight" size={17} className="hl-caret" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {!query && <div className="help-foot">Arène mail · version 2.4</div>}
        </div>
      </div>
    </section>
  );
}

Object.assign(window, { HelpView });
