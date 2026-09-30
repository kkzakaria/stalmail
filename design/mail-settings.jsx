/* ============================================================
   Réglages — webmail
   Vue plein-cadre : sous-menu de catégories + panneau de contenu.
   Branché sur l'état réel de l'app (thème, accent, densité, police,
   étiquettes, IA, arrivée live) + réglages locaux persistés.
   Dépend de: Icon, Avatar (window). Exporté sur window: SettingsView
   ============================================================ */
const { useState, useEffect, useRef } = React;

const SET_PALETTE = ['#2a6fdb', '#7a5ae0', '#1f8a5b', '#d6932b', '#c2417a', '#0a9396', '#d6493b'];
const SET_ACCENTS = ['#2a6fdb', '#1f8a5b', '#d97757', '#7a5ae0', '#c2417a'];

const SETTINGS_CATS = [
  { id: 'compte', scope: 'account', name: 'Profil', icon: 'user', desc: 'Identité et préférences du compte' },
  { id: 'redaction', scope: 'account', name: 'Rédaction', icon: 'signature', desc: 'Signature et envoi' },
  { id: 'etiquettes', scope: 'account', name: 'Étiquettes', icon: 'tag', desc: 'Organiser vos messages' },
  { id: 'reception', scope: 'account', name: 'Tri et alertes', icon: 'filter', desc: 'Alertes, classement, blocages' },
  { id: 'securite', scope: 'account', name: 'Confidentialité', icon: 'spam', desc: 'Sécurité et données' },
  { id: 'apparence', scope: 'app', name: 'Apparence', icon: 'sun', desc: 'Thème, couleur, densité' },
  { id: 'notifs', scope: 'app', name: 'Notifications', icon: 'bell', desc: 'Alertes sur cet appareil' },
  { id: 'ia', scope: 'app', name: 'Intelligence', icon: 'sparkle', desc: 'Résumés et réponses IA' },
];

/* réglages propres à l'application */
const SETTINGS_DEFAULTS = {
  desktopNotif: true,
  sound: false,
  smartReply: true,
  defaultAccount: 'main',
};

/* réglages propres à chaque compte */
const ACCT_DEFAULTS = { autoSig: true, sendDelay: '10', sendArchive: false, notifFilter: 'all', autoCat: false, tz: 'paris', blockImages: true, readReceipts: false, twofa: true, blockedSenders: ['promos@megastore.fr', 'noreply@offres-news.net'] };
const SECONDARY_ACCOUNTS = [{
  id: 'studio', name: 'Studio Arène', email: 'contact@studio-arene.fr', color: '#1f8a5b', square: true,
  signature: 'L’équipe Studio Arène\nstudio-arene.fr',
  labels: [{ id: 's1', name: 'Clients', color: '#1f8a5b' }, { id: 's2', name: 'Devis', color: '#d6932b' }, { id: 's3', name: 'Presse', color: '#7a5ae0' }],
  notifFilter: 'important', sendDelay: '30', blockedSenders: ['newsletter@salon-deco.fr'],
}];

function useAccountSettings() {
  const init = () => {
    const base = { main: { ...ACCT_DEFAULTS } };
    SECONDARY_ACCOUNTS.forEach((a) => { base[a.id] = { ...ACCT_DEFAULTS, name: a.name, signature: a.signature, labels: a.labels, ...a }; });
    try {
      const old = JSON.parse(localStorage.getItem('mail.settings') || '{}');
      Object.keys(ACCT_DEFAULTS).forEach((k) => { if (old[k] !== undefined) base.main[k] = old[k]; });
      const raw = JSON.parse(localStorage.getItem('mail.settings.accounts') || 'null');
      if (raw) Object.keys(raw).forEach((id) => { base[id] = { ...base[id], ...raw[id] }; });
    } catch (_) {}
    return base;
  };
  const [s, setS] = useState(init);
  useEffect(() => { try { localStorage.setItem('mail.settings.accounts', JSON.stringify(s)); } catch (_) {} }, [s]);
  return [s, setS];
}

function useLocalSettings() {
  const [s, setS] = useState(() => {
    try {
      const raw = localStorage.getItem('mail.settings');
      if (raw) return { ...SETTINGS_DEFAULTS, ...JSON.parse(raw) };
    } catch (_) {}
    return { ...SETTINGS_DEFAULTS };
  });
  useEffect(() => {
    try { localStorage.setItem('mail.settings', JSON.stringify(s)); } catch (_) {}
  }, [s]);
  return [s, setS];
}

/* ---------------- petits contrôles ---------------- */
function SetSwitch({ on, onChange }) {
  return (
    <button
      className={'switch' + (on ? ' on' : '')}
      role="switch" aria-checked={on}
      onClick={() => onChange(!on)}
    >
      <span className="switch-knob"></span>
    </button>
  );
}

function SetSeg({ value, options, onChange }) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button
          key={o.value}
          className={'seg-opt' + (value === o.value ? ' on' : '')}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function SCard({ title, children, last }) {
  return (
    <div className={'set-card' + (last ? ' last' : '')}>
      {title ? <div className="set-card-h">{title}</div> : null}
      <div className="set-card-body">{children}</div>
    </div>
  );
}

function SRow({ title, desc, children, stacked }) {
  return (
    <div className={'set-row' + (stacked ? ' stacked' : '')}>
      <div className="set-row-k">
        <div className="set-row-title">{title}</div>
        {desc ? <div className="set-row-desc">{desc}</div> : null}
      </div>
      {children != null ? <div className="set-row-ctrl">{children}</div> : null}
    </div>
  );
}

/* ---------------- ligne d'étiquette éditable ---------------- */
function SetLabelRow({ label, onRename, onRecolor, onDelete }) {
  const [name, setName] = useState(label.name);
  const [colorOpen, setColorOpen] = useState(false);
  useEffect(() => { setName(label.name); }, [label.name]);
  const commit = () => {
    const n = name.trim();
    if (n && n !== label.name) onRename(label.id, n);
    else setName(label.name);
  };
  return (
    <div className="set-label-row">
      <div className="set-label-color">
        <button
          className="set-label-dot" style={{ background: label.color }}
          onClick={() => setColorOpen((o) => !o)} title="Changer la couleur"
        ></button>
        {colorOpen && (
          <React.Fragment>
            <div className="menu-scrim" onClick={() => setColorOpen(false)}></div>
            <div className="popover" style={{ top: '100%', left: 0, marginTop: 6, minWidth: 0, zIndex: 60 }}>
              <div className="swatches" style={{ padding: 6 }}>
                {SET_PALETTE.map((c) => (
                  <button
                    key={c} className={'sw' + (label.color === c ? ' on' : '')}
                    style={{ background: c }}
                    onClick={() => { onRecolor(label.id, c); setColorOpen(false); }}
                  />
                ))}
              </div>
            </div>
          </React.Fragment>
        )}
      </div>
      <input
        className="set-label-name" value={name}
        onChange={(e) => setName(e.target.value)} onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') { setName(label.name); e.currentTarget.blur(); }
        }}
      />
      <button className="icon-btn sm set-label-del" title="Supprimer" onClick={() => onDelete(label.id)}>
        <Icon name="trash2" size={16} />
      </button>
    </div>
  );
}

/* ============================================================
   SettingsView
   ============================================================ */
function SettingsView({
  account, profile, onProfile,
  accounts, activeId, onSwitchAccount, store, setStore,
  t, setTweak,
  labels, onAddLabel, onRenameLabel, onRecolorLabel, onDeleteLabel,
  touch, onOpenNav, onClose, onToast,
}) {
  const [cat, setCat] = useState('compte');
  const [drill, setDrill] = useState(false); // mobile : panneau ouvert
  const [ls, setLs] = useLocalSettings();
  const setL = (k, v) => setLs((p) => ({ ...p, [k]: v }));

  // compte actif (piloté par l'app)
  const acctId = activeId;
  const cur = accounts.find((a) => a.id === acctId) || accounts[0];
  const isMain = acctId === 'main';
  const as = store[acctId] || ACCT_DEFAULTS;
  const patchA = (patch) => setStore((p) => ({ ...p, [acctId]: { ...p[acctId], ...patch } }));
  const setA = (k, v) => patchA({ [k]: v });
  const [confirmOut, setConfirmOut] = useState(false);
  const copyMail = () => { try { navigator.clipboard.writeText(cur.email).catch(() => {}); } catch (_) {} onToast('Adresse copiée'); };
  const curProfile = isMain ? profile : { name: as.name != null ? as.name : cur.name, signature: as.signature || '' };
  const onCurProfile = isMain ? onProfile : patchA;
  const curLabels = labels;
  const lAdd = onAddLabel, lRename = onRenameLabel, lRecolor = onRecolorLabel, lDelete = onDeleteLabel;

  // création d'étiquette
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState(SET_PALETTE[0]);
  const newRef = useRef(null);
  useEffect(() => { if (creating) setTimeout(() => newRef.current && newRef.current.focus(), 40); }, [creating]);
  const submitNew = () => {
    const n = newName.trim();
    if (!n) return;
    lAdd(n, newColor);
    setNewName(''); setCreating(false);
  };

  // expéditeurs bloqués
  const [blk, setBlk] = useState('');
  const addBlocked = () => {
    const v = blk.trim();
    if (!v || as.blockedSenders.includes(v)) { setBlk(''); return; }
    setA('blockedSenders', [...as.blockedSenders, v]);
    setBlk('');
  };

  const meta = SETTINGS_CATS.find((c) => c.id === cat) || SETTINGS_CATS[0];
  const openCat = (id) => { setCat(id); setDrill(true); };

  function panel() {
    switch (cat) {
      /* ----- COMPTE ----- */
      case 'compte':
        return (
          <React.Fragment>
            <div className="set-id">
              <button className="set-id-av" onClick={() => onToast('Changement de photo (démo)')} title="Changer la photo">
                <Avatar name={cur.name} color={cur.color} size="lg" square={cur.square} />
                <span className="set-id-edit"><Icon name="image" size={13} /></span>
              </button>
              <div className="set-id-meta">
                <div className="set-id-name">
                  <span>{cur.name}</span>
                  <span className={'set-badge' + (isMain ? ' main' : '')}>{isMain ? 'Principal' : 'Secondaire'}</span>
                </div>
                <div className="set-id-mail">{cur.email}</div>
              </div>
            </div>

            <SCard title="Identité">
              <SRow title="Nom affiché" desc="Le nom que voient vos destinataires">
                <input
                  className="set-input" value={curProfile.name}
                  onChange={(e) => onCurProfile({ name: e.target.value })}
                  placeholder="Votre nom"
                />
              </SRow>
              <SRow title="Adresse e-mail" desc="Identifiant du compte, non modifiable">
                <div className="set-copy">
                  <span>{cur.email}</span>
                  <button className="icon-btn sm" onClick={copyMail} title="Copier"><Icon name="link" size={15} /></button>
                </div>
              </SRow>
              <SRow title="Adresse de réponse" desc="Facultatif · les réponses arrivent à cette adresse">
                <input
                  className="set-input" value={as.replyTo || ''} placeholder={cur.email}
                  onChange={(e) => setA('replyTo', e.target.value)}
                />
              </SRow>
            </SCard>

            <SCard title="Préférences du compte">
              <SRow title="Fuseau horaire">
                <select className="set-select" value={as.tz} onChange={(e) => { setA('tz', e.target.value); onToast('Fuseau mis à jour'); }}>
                  <option value="paris">Paris · GMT+2</option>
                  <option value="london">Londres · GMT+1</option>
                  <option value="ny">New York · GMT-4</option>
                  <option value="tokyo">Tokyo · GMT+9</option>
                </select>
              </SRow>
              <SRow title="Couleur du compte" desc="Pour reconnaître ce compte d’un coup d’œil">
                <div className="swatches set-acct-colors">
                  {SET_PALETTE.map((c) => (
                    <button key={c} className={'sw' + (cur.color === c ? ' on' : '')} style={{ background: c }} onClick={() => setA('color', c)} title={c} />
                  ))}
                </div>
              </SRow>
              <SRow title="Compte d’envoi par défaut" desc={ls.defaultAccount === acctId ? 'Utilisé pour les nouveaux messages' : 'Les nouveaux messages partent de ' + (accounts.find((a) => a.id === ls.defaultAccount) || accounts[0]).email}>
                <SetSwitch on={ls.defaultAccount === acctId} onChange={(v) => setL('defaultAccount', v ? acctId : (acctId === 'main' ? accounts[1].id : 'main'))} />
              </SRow>
            </SCard>

            <SCard last>
              <button className="set-danger-row" onClick={() => setConfirmOut(true)}>
                <Icon name="logout" size={17} /> Déconnecter ce compte
              </button>
            </SCard>
          </React.Fragment>
        );

      /* ----- APPARENCE ----- */
      case 'apparence':
        return (
          <React.Fragment>
            <SCard title="Thème">
              <div className="set-theme-grid">
                {[
                  { id: 'light', name: 'Clair épuré', icon: 'sun' },
                  { id: 'dark', name: 'Sombre focus', icon: 'moon' },
                ].map((o) => (
                  <button
                    key={o.id}
                    className={'set-theme-card' + (t.theme === o.id ? ' on' : '')}
                    onClick={() => setTweak('theme', o.id)}
                  >
                    <span className="stc-prev" data-theme={o.id}>
                      <span className="stc-side"></span>
                      <span className="stc-main">
                        <span className="stc-bar"></span>
                        <span className="stc-line"></span>
                        <span className="stc-line sh"></span>
                      </span>
                    </span>
                    <span className="stc-name">
                      <Icon name={o.icon} size={15} /> {o.name}
                      {t.theme === o.id && <Icon name="check" size={16} className="stc-check" />}
                    </span>
                  </button>
                ))}
              </div>
            </SCard>

            <SCard title="Couleur d’accent">
              <div className="set-accent-row">
                {SET_ACCENTS.map((c) => (
                  <button
                    key={c}
                    className={'set-accent' + (t.accent === c ? ' on' : '')}
                    style={{ background: c }}
                    onClick={() => setTweak('accent', c)}
                    title={c}
                  >
                    {t.accent === c && <Icon name="check" size={16} />}
                  </button>
                ))}
              </div>
            </SCard>

            <SCard title="Affichage de la liste" last>
              <SRow title="Densité" desc="Espacement des conversations dans la liste">
                <SetSeg
                  value={t.density}
                  options={[{ value: 'compact', label: 'Compacte' }, { value: 'regular', label: 'Normale' }, { value: 'comfy', label: 'Confort' }]}
                  onChange={(v) => setTweak('density', v)}
                />
              </SRow>
              <SRow title="Police de l’interface">
                <select className="set-select" value={t.font} onChange={(e) => setTweak('font', e.target.value)}>
                  <option value="Onest">Onest</option>
                  <option value="Inter Tight">Inter Tight</option>
                  <option value="Newsreader">Newsreader (serif)</option>
                  <option value="Geist Mono">Geist Mono</option>
                </select>
              </SRow>
              <SRow title="Largeur de la liste" desc={t.listWidth + ' px'}>
                <input
                  type="range" className="set-range"
                  min={320} max={460} step={4} value={t.listWidth}
                  onChange={(e) => setTweak('listWidth', +e.target.value)}
                />
              </SRow>
            </SCard>
          </React.Fragment>
        );

      /* ----- RÉDACTION ----- */
      case 'redaction':
        return (
          <React.Fragment>
            <SCard title="Signature">
              <SRow stacked title="Signature" desc="Ajoutée en bas de vos messages">
                <SigEditor key={acctId} value={curProfile.signature} onChange={(html) => onCurProfile({ signature: html })} />
              </SRow>
              <SRow title="Insérer automatiquement" desc="Ajouter la signature aux nouveaux messages">
                <SetSwitch on={as.autoSig} onChange={(v) => setA('autoSig', v)} />
              </SRow>
            </SCard>

            <SCard title="Envoi" last>
              <SRow title="Annulation d’envoi" desc="Délai pour rappeler un message après l’envoi">
                <SetSeg
                  value={as.sendDelay}
                  options={[{ value: '0', label: 'Off' }, { value: '10', label: '10 s' }, { value: '30', label: '30 s' }]}
                  onChange={(v) => setA('sendDelay', v)}
                />
              </SRow>
              <SRow title="Envoyer puis archiver" desc="Affiche un bouton « Envoyer + archiver » dans les réponses">
                <SetSwitch on={as.sendArchive} onChange={(v) => setA('sendArchive', v)} />
              </SRow>
            </SCard>
          </React.Fragment>
        );

      /* ----- NOTIFICATIONS ----- */
      case 'notifs':
        return (
          <React.Fragment>
            <SCard title="Sur cet appareil" last>
              <SRow title="Notifications bureau" desc="Une alerte à chaque nouveau message">
                <SetSwitch on={ls.desktopNotif} onChange={(v) => setL('desktopNotif', v)} />
              </SRow>
              <SRow title="Son de réception">
                <SetSwitch on={ls.sound} onChange={(v) => setL('sound', v)} />
              </SRow>
              <SRow title="Arrivée automatique" desc="Simule la réception de nouveaux messages en direct (démo)">
                <SetSwitch on={t.liveMail} onChange={(v) => setTweak('liveMail', v)} />
              </SRow>
            </SCard>
            <div className="set-note">
              <Icon name="bell" size={16} />
              <span>Choisissez quels messages déclenchent une alerte pour chaque compte, dans sa rubrique Tri et alertes.</span>
            </div>
          </React.Fragment>
        );

      /* ----- RÉCEPTION (par compte) ----- */
      case 'reception':
        return (
          <React.Fragment>
          <SCard title="Messages entrants">
            <SRow title="Me notifier pour" desc="Messages de ce compte qui déclenchent une alerte">
              <SetSeg
                value={as.notifFilter}
                options={[{ value: 'all', label: 'Tous' }, { value: 'important', label: 'Importants' }, { value: 'none', label: 'Aucun' }]}
                onChange={(v) => setA('notifFilter', v)}
              />
            </SRow>
            <SRow title="Catégorisation automatique" desc="Classe les messages entrants par type">
              <SetSwitch on={as.autoCat} onChange={(v) => setA('autoCat', v)} />
            </SRow>
          </SCard>
            <SCard title="Expéditeurs bloqués" last>
              <div className="set-blocked-list">
                {as.blockedSenders.length === 0 && <div className="set-empty">Aucun expéditeur bloqué.</div>}
                {as.blockedSenders.map((e) => (
                  <div className="set-blocked" key={e}>
                    <span className="sb-mail">{e}</span>
                    <button
                      className="icon-btn sm" title="Débloquer"
                      onClick={() => setA('blockedSenders', as.blockedSenders.filter((x) => x !== e))}
                    ><Icon name="x" size={15} /></button>
                  </div>
                ))}
              </div>
              <div className="set-block-add">
                <input
                  className="set-input" value={blk} placeholder="adresse@exemple.fr"
                  onChange={(e) => setBlk(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') addBlocked(); }}
                />
                <button className="btn-soft" onClick={addBlocked} disabled={!blk.trim()}>Bloquer</button>
              </div>
            </SCard>
          </React.Fragment>
        );

      /* ----- ÉTIQUETTES ----- */
      case 'etiquettes':
        return (
          <SCard title={'Étiquettes · ' + curLabels.length} last>
            <div className="set-labels">
              {curLabels.length === 0 && <div className="set-empty">Aucune étiquette pour le moment.</div>}
              {curLabels.map((l) => (
                <SetLabelRow
                  key={l.id} label={l}
                  onRename={lRename} onRecolor={lRecolor} onDelete={lDelete}
                />
              ))}
            </div>
            {creating ? (
              <div className="set-label-create">
                <span className="set-label-dot" style={{ background: newColor }}></span>
                <input
                  ref={newRef} className="set-label-name" value={newName}
                  placeholder="Nom de l’étiquette"
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') submitNew(); if (e.key === 'Escape') { setCreating(false); setNewName(''); } }}
                />
                <div className="set-label-palette">
                  {SET_PALETTE.map((c) => (
                    <button key={c} className={'sw' + (newColor === c ? ' on' : '')} style={{ background: c }} onClick={() => setNewColor(c)} />
                  ))}
                </div>
                <button className="btn-primary" style={{ height: 32, fontSize: 12.5 }} onClick={submitNew} disabled={!newName.trim()}>Créer</button>
                <button className="icon-btn sm" onClick={() => { setCreating(false); setNewName(''); }} title="Annuler"><Icon name="x" size={16} /></button>
              </div>
            ) : (
              <button className="set-add" onClick={() => setCreating(true)}>
                <Icon name="plus" size={16} /> Nouvelle étiquette
              </button>
            )}
          </SCard>
        );

      /* ----- INTELLIGENCE ----- */
      case 'ia':
        return (
          <React.Fragment>
            <SCard title="Assistance IA">
              <SRow title="Résumés intelligents" desc="Synthèse et points clés au-dessus des longues conversations">
                <SetSwitch on={t.aiSummary} onChange={(v) => setTweak('aiSummary', v)} />
              </SRow>
              <SRow title="Réponses suggérées" desc="Propose des réponses rapides en bas des messages">
                <SetSwitch on={ls.smartReply} onChange={(v) => setL('smartReply', v)} />
              </SRow>
            </SCard>
            <div className="set-note">
              <Icon name="sparkle" size={16} />
              <span>Les fonctions IA analysent le contenu des messages pour générer résumés et suggestions. Le traitement reste sur votre espace.</span>
            </div>
          </React.Fragment>
        );

      /* ----- CONFIDENTIALITÉ ----- */
      case 'securite':
        return (
          <React.Fragment>
            <SCard title="Confidentialité">
              <SRow title="Bloquer les images distantes" desc="Empêche le pistage à l’ouverture des messages">
                <SetSwitch on={as.blockImages} onChange={(v) => setA('blockImages', v)} />
              </SRow>
              <SRow title="Accusés de lecture" desc="Autoriser l’envoi de confirmations de lecture">
                <SetSwitch on={as.readReceipts} onChange={(v) => setA('readReceipts', v)} />
              </SRow>
            </SCard>

            <SCard title="Sécurité" last>
              <SRow title="Authentification à deux facteurs" desc="Protection supplémentaire à la connexion">
                <SetSwitch on={as.twofa} onChange={(v) => setA('twofa', v)} />
              </SRow>
              <button className="set-account-row" onClick={() => onToast('Modification du mot de passe')}>
                <span className="set-account-ic"><Icon name="user" size={17} /></span>
                <div className="set-account-meta">
                  <b>Mot de passe</b>
                  <span>Modifié il y a 3 mois</span>
                </div>
                <Icon name="chevRight" size={17} className="set-account-caret" />
              </button>
            </SCard>

          </React.Fragment>
        );

      default:
        return null;
    }
  }

  return (
    <section className="settings">
      <div className="set-top">
        <button className="icon-btn nav-toggle" onClick={onOpenNav} title="Menu"><Icon name="menu" size={20} /></button>
        {drill && <button className="icon-btn sm set-back" onClick={() => setDrill(false)} title="Retour"><Icon name="chevLeft" size={18} /></button>}
        <h2>Réglages</h2>
        <span className="set-top-sp"></span>
        <button className="icon-btn sm" onClick={onClose} title="Fermer les réglages"><Icon name="x" size={18} /></button>
      </div>

      <div className="set-body" data-drill={drill ? 'true' : 'false'}>
        <nav className="set-nav scroll">
          <div className="set-nav-group first">Compte</div>
          {SETTINGS_CATS.map((c, i) => (
            <React.Fragment key={c.id}>
              {c.scope === 'app' && SETTINGS_CATS[i - 1].scope === 'account' && <div className="set-nav-group">Application · tous les comptes</div>}
              <button
                className={'set-nav-item' + (cat === c.id ? ' on' : '')}
                onClick={() => openCat(c.id)}
              >
                <span className="set-nav-ic"><Icon name={c.icon} size={18} /></span>
                <span className="set-nav-tx">
                  <b>{c.name}</b>
                  <span>{c.desc}</span>
                </span>
                <Icon name="chevRight" size={17} className="set-nav-caret" />
              </button>
            </React.Fragment>
          ))}
        </nav>

        <div className="set-pane scroll">
          <div className="set-pane-inner fade-in" key={cat + (meta.scope === 'account' ? acctId : '')}>
            <div className="set-pane-head">
              <div className="set-pane-title">{meta.name}</div>
              <div className="set-pane-desc">{meta.desc}</div>
              {cat === 'compte' ? null : meta.scope === 'account' ? (
                <div className="set-scope">
                  <Avatar name={cur.name} color={cur.color} size="sm" square={cur.square} />
                  <span>Pour <b>{cur.email}</b></span>
                </div>
              ) : (
                <div className="set-scope is-app">
                  <Icon name="settings" size={14} />
                  <span>S’applique à tous les comptes</span>
                </div>
              )}
            </div>
            {panel()}
          </div>
        </div>
      </div>

      {confirmOut && (
        <LogoutModal acct={cur} onCancel={() => setConfirmOut(false)} onConfirm={() => { setConfirmOut(false); onToast('Déconnexion de ' + cur.email); }} />
      )}
    </section>
  );
}

/* ---------------- éditeur riche de signature ---------------- */
const SIG_COLORS = ['#1c1c22', '#5b5f6b', '#2a6fdb', '#1f8a5b', '#d6932b', '#c2417a', '#d6493b', '#7a5ae0'];
const SIG_SIZES = [{ v: '2', label: 'Petit' }, { v: '3', label: 'Normal' }, { v: '4', label: 'Grand' }];
const sigToHtml = (s) => /<[a-z][\s\S]*>/i.test(s || '') ? s : (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>');

function SigEditor({ value, onChange }) {
  const ref = useRef(null);
  const fileRef = useRef(null);
  const sel = useRef(null);
  const [menu, setMenu] = useState(null);
  const [st, setSt] = useState({});
  useEffect(() => { if (ref.current) ref.current.innerHTML = sigToHtml(value); }, []);
  const save = () => {
    const s = window.getSelection();
    if (s.rangeCount && ref.current && ref.current.contains(s.anchorNode)) sel.current = s.getRangeAt(0).cloneRange();
    try { setSt({ bold: document.queryCommandState('bold'), italic: document.queryCommandState('italic'), underline: document.queryCommandState('underline') }); } catch (_) {}
  };
  const restore = () => {
    ref.current.focus();
    if (sel.current) { const s = window.getSelection(); s.removeAllRanges(); s.addRange(sel.current); }
  };
  const emit = () => onChange(ref.current.innerHTML === '<br>' ? '' : ref.current.innerHTML);
  const exec = (cmd, val) => { restore(); try { document.execCommand(cmd, false, val); } catch (_) {} save(); emit(); };
  const down = (e) => e.preventDefault();
  const addLink = () => {
    const url = window.prompt('Adresse du lien', 'https://');
    if (url && url !== 'https://') exec('createLink', url);
  };
  const addImage = (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => exec('insertHTML', '<img src="' + r.result + '" alt="" style="max-height:64px">');
    r.readAsDataURL(f);
    e.target.value = '';
  };
  return (
    <div className="sig-editor">
      <div className="sig-toolbar">
        <button className={'tb-btn' + (st.bold ? ' on' : '')} title="Gras" onMouseDown={down} onClick={() => exec('bold')}><Icon name="bold" size={16} /></button>
        <button className={'tb-btn' + (st.italic ? ' on' : '')} title="Italique" onMouseDown={down} onClick={() => exec('italic')}><Icon name="italic" size={16} /></button>
        <button className={'tb-btn' + (st.underline ? ' on' : '')} title="Souligné" onMouseDown={down} onClick={() => exec('underline')}><Icon name="underline" size={16} /></button>
        <span className="tb-sep"></span>
        <div className="tb-menu-wrap">
          <button className={'tb-btn tb-size' + (menu === 'size' ? ' on' : '')} title="Taille du texte" onMouseDown={down} onClick={() => setMenu(menu === 'size' ? null : 'size')}>
            <b>T</b><b className="sm">T</b><Icon name="chevDown" size={11} />
          </button>
          {menu === 'size' && (
            <React.Fragment>
              <div className="menu-scrim2" onClick={() => setMenu(null)}></div>
              <div className="tb-pop list">
                {SIG_SIZES.map((s) => <button key={s.v} className="tb-pop-item" onMouseDown={down} onClick={() => { exec('fontSize', s.v); setMenu(null); }}>{s.label}</button>)}
              </div>
            </React.Fragment>
          )}
        </div>
        <div className="tb-menu-wrap">
          <button className={'tb-btn' + (menu === 'color' ? ' on' : '')} title="Couleur du texte" onMouseDown={down} onClick={() => setMenu(menu === 'color' ? null : 'color')}><Icon name="textColor" size={16} /></button>
          {menu === 'color' && (
            <React.Fragment>
              <div className="menu-scrim2" onClick={() => setMenu(null)}></div>
              <div className="tb-pop swatches">
                {SIG_COLORS.map((c) => <button key={c} className="swatch" style={{ background: c }} title={c} onMouseDown={down} onClick={() => { exec('foreColor', c); setMenu(null); }}></button>)}
              </div>
            </React.Fragment>
          )}
        </div>
        <span className="tb-sep"></span>
        <button className="tb-btn" title="Insérer un lien" onMouseDown={down} onClick={addLink}><Icon name="link" size={16} /></button>
        <button className="tb-btn" title="Insérer une image ou un logo" onMouseDown={(e) => { down(e); save(); }} onClick={() => fileRef.current && fileRef.current.click()}><Icon name="image" size={16} /></button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={addImage} />
      </div>
      <div
        ref={ref} className="rte sig-rte" contentEditable suppressContentEditableWarning
        data-placeholder="Votre signature…"
        onInput={emit} onKeyUp={save} onMouseUp={save} onBlur={save}
      ></div>
    </div>
  );
}

/* ---------------- confirmation de déconnexion (partagée) ---------------- */
function LogoutModal({ acct, onCancel, onConfirm }) {
  const cancelRef = useRef(null);
  useEffect(() => {
    const id = setTimeout(() => cancelRef.current && cancelRef.current.focus(), 30);
    const onKey = (e) => { if (e.key === 'Escape') onCancel(); };
    document.addEventListener('keydown', onKey);
    return () => { clearTimeout(id); document.removeEventListener('keydown', onKey); };
  }, [onCancel]);
  return (
    <div className="modal-scrim" onClick={onCancel}>
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="logout-t" onClick={(e) => e.stopPropagation()}>
        <div className="modal-ic"><Icon name="logout" size={20} /></div>
        <div className="modal-t" id="logout-t">Déconnecter ce compte ?</div>
        <div className="modal-who">
          <Avatar name={acct.name} color={acct.color} size="sm" square={acct.square} />
          <span className="set-acct-tx"><b>{acct.name}</b><span>{acct.email}</span></span>
        </div>
        <p className="modal-d">Ses messages ne seront plus disponibles sur cet appareil. Vous pourrez le reconnecter à tout moment.</p>
        <div className="modal-actions">
          <button className="btn-soft" ref={cancelRef} onClick={onCancel}>Annuler</button>
          <button className="btn-danger" onClick={onConfirm}>Déconnecter</button>
        </div>
      </div>
    </div>
  );
}

Object.assign(window, { SettingsView, LogoutModal, useAccountSettings });
