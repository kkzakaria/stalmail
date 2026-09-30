/* ============================================================
   Ajout de compte — page plein écran, parcours en 2 étapes
   1) adresse → Suivant   2) mot de passe → Se connecter
   Démo : mot de passe « erreur » → refusé ; « reseau » → erreur réseau.
   Exporté sur window: AddAccountView
   ============================================================ */
const AA_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const AA_COLORS = ['#7a5ae0', '#d6932b', '#c2417a', '#0a9396', '#d6493b'];
const AA_KNOWN = [
  { name: 'Marie Lefebvre', email: 'marie.lefebvre.perso@gmail.com', color: '#c2417a', session: true, note: 'Session active · connexion directe' },
  { name: 'Marie Lefebvre', email: 'm.lefebvre@atelier-nord.fr', color: '#0a9396', session: false, note: 'Session expirée · mot de passe requis' },
  { name: 'Marie L.', email: 'marie@studio-lefebvre.com', color: '#7a5ae0', session: true, note: 'Session active · connexion directe' },
  { name: 'Association Les Tilleuls', email: 'contact@lestilleuls-asso.org', color: '#d6932b', session: false, note: 'Session expirée · mot de passe requis' },
  { name: 'Marie Lefebvre', email: 'marie.lefebvre@outlook.fr', color: '#d6493b', session: true, note: 'Session active · connexion directe' },
];

const AA_OPTS = [
  { t: 'Recevoir un code par e-mail', d: 'Sans mot de passe, via une adresse de secours' },
  { t: 'Recevoir un code par SMS', d: 'Sur le numéro associé au compte' },
  { t: 'Clé d’accès', d: 'Empreinte, visage ou code de l’appareil' },
  { t: 'Clé de sécurité physique', d: 'Clé USB ou NFC compatible FIDO2' },
  { t: 'Scanner un QR code', d: 'Depuis un téléphone déjà connecté' },
  { t: 'Authentification unique (SSO)', d: 'Via le portail de votre organisation' },
  { t: 'Configuration manuelle', d: 'Serveurs IMAP et SMTP de votre fournisseur' },
];

function AddAccountView({ accounts, lat, onCancel, onAdded, onToast }) {
  const [step, setStep] = useState('email'); // email | password
  const [email, setEmail] = useState('');
  const [pwd, setPwd] = useState('');
  const [show, setShow] = useState(false);
  const [fieldErr, setFieldErr] = useState(null);
  const [error, setError] = useState(null); // { kind, msg }
  const [loading, setLoading] = useState(false);
  const [picking, setPicking] = useState(null);
  const [panel, setPanel] = useState(() => AA_KNOWN.some((k) => !accounts.some((a) => a.email.toLowerCase() === k.email)) ? 'known' : null);
  const togglePanel = (p) => setPanel((cur) => cur === p ? null : p);
  const emailRef = useRef(null);
  const pwdRef = useRef(null);
  const delay = 1000 * (lat || 0.6);

  useEffect(() => {
    const id = setTimeout(() => { const r = step === 'email' ? emailRef : pwdRef; r.current && r.current.focus(); }, 60);
    return () => clearTimeout(id);
  }, [step]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !loading) onCancel(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [loading, onCancel]);

  const em = email.trim().toLowerCase();
  const known = AA_KNOWN.filter((k) => !accounts.some((a) => a.email.toLowerCase() === k.email));

  const next = (e, override) => {
    e && e.preventDefault();
    const v = (override || em);
    setError(null); setFieldErr(null);
    if (!v) { setFieldErr('Saisissez une adresse e-mail'); emailRef.current && emailRef.current.focus(); return; }
    if (!AA_EMAIL_RE.test(v)) { setFieldErr('Cette adresse n’est pas valide'); emailRef.current && emailRef.current.focus(); return; }
    if (accounts.some((a) => a.email.toLowerCase() === v)) { setError({ kind: 'dup', msg: 'Ce compte est déjà connecté à l’app.' }); return; }
    setLoading(true);
    setTimeout(() => { setLoading(false); setStep('password'); }, delay * 0.6);
  };

  const signIn = (e) => {
    e && e.preventDefault();
    setError(null); setFieldErr(null);
    if (!pwd) { setFieldErr('Saisissez votre mot de passe'); pwdRef.current && pwdRef.current.focus(); return; }
    setLoading(true);
    setTimeout(() => {
      setLoading(false);
      const p = pwd.toLowerCase();
      if (p === 'reseau') { setError({ kind: 'net', msg: 'Connexion au serveur impossible. Vérifiez votre réseau et réessayez.' }); return; }
      if (p === 'erreur' || pwd.length < 6) {
        setError({ kind: 'auth', msg: 'Mot de passe incorrect.' });
        setPwd(''); setTimeout(() => pwdRef.current && pwdRef.current.focus(), 0); return;
      }
      const k = AA_KNOWN.find((x) => x.email === em);
      const name = k ? k.name : em.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      onAdded({ id: 'acc-' + Date.now(), name, email: em, color: k ? k.color : AA_COLORS[accounts.length % AA_COLORS.length], square: false });
    }, delay * 1.3);
  };

  const back = () => { if (loading) return; setStep('email'); setPwd(''); setError(null); setFieldErr(null); };
  const pickKnown = (k) => {
    if (picking || loading) return;
    setPicking(k.email);
    setTimeout(() => {
      if (k.session) { onAdded({ id: 'acc-' + Date.now(), name: k.name, email: k.email, color: k.color, square: false }); return; }
      setPicking(null); setError(null); setFieldErr(null); setEmail(k.email); setPwd(''); setStep('password');
    }, delay * (k.session ? 0.9 : 0.6));
  };

  const Alert = error && (
    <div className={'aa-alert ' + error.kind} role="alert">
      <Icon name="alert" size={17} />
      <div className="aa-alert-tx">
        <span>{error.msg}</span>
        {error.kind === 'net' && <button type="button" className="aa-link" onClick={signIn}>Réessayer</button>}
      </div>
    </div>
  );

  return (
    <section className="aa" aria-labelledby="aa-t">
      <div className="aa-top">
        <button className="aa-back" onClick={onCancel} disabled={loading}>
          <Icon name="x" size={17} /> Fermer
        </button>
      </div>
      <div className="aa-body scroll">
        <div className="aa-stack">
          <form className={'aa-card' + (loading ? ' busy' : '')} onSubmit={step === 'email' ? next : signIn} noValidate>
            <div className="aa-bar" aria-hidden="true"></div>
            <div className="aa-steps" aria-hidden="true">
              <span className="on"></span><span className={step === 'password' ? 'on' : ''}></span>
            </div>

            {step === 'email' ? (
              <div className="aa-pane" key="email">
                <h1 className="aa-t" id="aa-t">Ajouter un compte</h1>
                <p className="aa-d">Saisissez l’adresse e-mail du compte à connecter.</p>
                {Alert}
                <div className="aa-field">
                  <input
                    ref={emailRef} className={'aa-line' + (fieldErr || (error && error.kind === 'dup') ? ' err' : '')}
                    type="email" autoComplete="email" inputMode="email" aria-label="Adresse e-mail"
                    value={email} placeholder="Adresse e-mail" disabled={loading}
                    aria-invalid={!!fieldErr} aria-describedby="aa-ferr"
                    onChange={(e) => { setEmail(e.target.value); setFieldErr(null); if (error) setError(null); }}
                  />
                  {fieldErr && <span className="aa-err" id="aa-ferr">{fieldErr}</span>}
                </div>
                <button type="button" className="aa-link" onClick={() => onToast && onToast('Aide à la connexion (démo)')}>Vous ne connaissez plus votre adresse ?</button>
                <div className="aa-actions">
                  <button type="button" className="aa-cancel" onClick={onCancel} disabled={loading}>Annuler</button>
                  <button type="submit" className="btn-primary aa-submit" disabled={loading}>{loading ? <span className="aa-spin"></span> : 'Suivant'}</button>
                </div>
              </div>
            ) : (
              <div className="aa-pane" key="password">
                <button type="button" className="aa-chip" onClick={back} disabled={loading} title="Modifier l’adresse">
                  <Icon name="chevLeft" size={15} /><span>{em}</span>
                </button>
                <h1 className="aa-t" id="aa-t">Entrez le mot de passe</h1>
                {Alert}
                <div className="aa-field">
                  <span className="aa-pwd">
                    <input
                      ref={pwdRef} className={'aa-line' + (fieldErr || (error && error.kind === 'auth') ? ' err' : '')}
                      type={show ? 'text' : 'password'} autoComplete="current-password" aria-label="Mot de passe"
                      value={pwd} placeholder="Mot de passe" disabled={loading}
                      aria-invalid={!!fieldErr} aria-describedby="aa-ferr"
                      onChange={(e) => { setPwd(e.target.value); setFieldErr(null); if (error && error.kind === 'auth') setError(null); }}
                    />
                    <button type="button" className="aa-eye" onClick={() => setShow((s) => !s)} title={show ? 'Masquer' : 'Afficher'} disabled={loading}>
                      <Icon name={show ? 'eyeOff' : 'eye'} size={16} />
                    </button>
                  </span>
                  {fieldErr && <span className="aa-err" id="aa-ferr">{fieldErr}</span>}
                </div>
                <button type="button" className="aa-link" onClick={() => onToast && onToast('Réinitialisation du mot de passe (démo)')}>Mot de passe oublié ?</button>
                <div className="aa-actions">
                  <button type="button" className="aa-cancel" onClick={back} disabled={loading}>Retour</button>
                  <button type="submit" className="btn-primary aa-submit" disabled={loading}>{loading ? <React.Fragment><span className="aa-spin"></span> Connexion…</React.Fragment> : 'Se connecter'}</button>
                </div>
              </div>
            )}
          </form>

          {step === 'email' && (
            <React.Fragment>
              <div className={'aa-card aa-panel' + (panel === 'opts' ? ' open' : '')}>
                <button type="button" className="aa-panel-h" onClick={() => togglePanel('opts')} aria-expanded={panel === 'opts'}>
                  <span className="aa-opts-ic"><Icon name="lock" size={17} /></span>
                  <span className="aa-panel-t"><b>Options de connexion</b><span>{AA_OPTS.length} autres méthodes</span></span>
                  <Icon name="chevDown" size={16} className="aa-opts-caret" />
                </button>
                {panel === 'opts' && (
                  <div className="aa-panel-list aa-opts-list scroll">
                    {AA_OPTS.map((o) => (
                      <button type="button" key={o.t} onClick={() => onToast && onToast(o.t + ' (démo)')}>
                        <b>{o.t}</b><span>{o.d}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {known.length > 0 && (
                <div className={'aa-card aa-panel' + (panel === 'known' ? ' open' : '')}>
                  <button type="button" className="aa-panel-h" onClick={() => togglePanel('known')} aria-expanded={panel === 'known'}>
                    <span className="aa-panel-stack">{known.slice(0, 3).map((k) => <Avatar key={k.email} name={k.name} color={k.color} />)}</span>
                    <span className="aa-panel-t"><b>{known.length > 1 ? known.length + ' comptes trouvés' : 'Compte trouvé'}</b><span>Sur cet appareil</span></span>
                    <Icon name="chevDown" size={16} className="aa-opts-caret" />
                  </button>
                  {panel === 'known' && (
                    <div className="aa-panel-list scroll">
                      {known.map((k) => (
                        <button type="button" key={k.email} className={'aa-known-row' + (picking === k.email ? ' picking' : '')} onClick={() => pickKnown(k)} disabled={loading || (picking && picking !== k.email)} aria-busy={picking === k.email}>
                          <Avatar name={k.name} color={k.color} size="lg" />
                          <span className="aa-known-tx"><b>{k.name}</b><span>{k.email}</span><em className={k.session ? 'ok' : ''}>{picking === k.email ? (k.session ? 'Ouverture de la session…' : 'Vérification de la session…') : k.note}</em></span>
                          {picking === k.email ? <span className="aa-spin aa-known-spin"></span> : <Icon name="chevRight" size={17} className="aa-known-caret" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </React.Fragment>
          )}
        </div>
      </div>
    </section>
  );
}

Object.assign(window, { AddAccountView });
