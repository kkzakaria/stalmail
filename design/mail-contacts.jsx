/* ============================================================
   Contacts — carnet d'adresses & gestion
   Exporté sur window: ContactsView, CT_SEED
   ============================================================ */
const CT_GROUPS = [
  { id: 'clients', name: 'Clients', color: '#7a5ae0' },
  { id: 'equipe', name: 'Équipe', color: '#2a6fdb' },
  { id: 'perso', name: 'Perso', color: '#1f8a5b' },
  { id: 'fournisseurs', name: 'Fournisseurs', color: '#d6932b' },
];
const CT_COLORS = ['#2a6fdb', '#7a5ae0', '#1f8a5b', '#d6932b', '#e1664d', '#c2417a', '#0a9396', '#6b7280'];
const ctNorm = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const ctAuto = /noreply|no-reply|news|hello@|updates@|message@|info@|billing@|abonnes/i;

function CT_SEED() {
  const AV = window.MAIL.AV;
  const c = (id, name, email, o) => ({ id, name, email, phone: '', company: '', role: '', address: '', notes: '', groups: [], fav: false, color: '#6b7280', ...o });
  return [
    c('c1', 'Thomas Béranger', 't.beranger@helios.io', { phone: '+33 6 12 48 90 31', company: 'Helios', role: 'Head of Product', groups: ['clients'], fav: true, color: AV.thomas, address: '14 rue de Paradis, 75010 Paris', notes: 'Préfère les points en visio le jeudi après-midi. Valide seul jusqu’à 5 k€.' }),
    c('c2', 'Julien Mercier', 'julien@flore-cosmetiques.fr', { phone: '+33 6 77 21 04 58', company: 'Flore', role: 'Co-fondateur', groups: ['clients'], fav: true, color: AV.julien, address: 'Lyon', notes: 'Prospect identité visuelle — budget 8–12 k€, lancement à l’automne.' }),
    c('c3', 'Camille Roussel', 'c.roussel@atelier-nord.fr', { company: 'Atelier Nord', role: 'Directrice de création', groups: ['clients'], color: '#b5651d' }),
    c('c4', 'Nadia Belkacem', 'nadia@studiolune.fr', { phone: '+33 7 81 30 22 16', company: 'Studio Lune', role: 'Productrice freelance', groups: ['clients', 'fournisseurs'], color: '#a8327d' }),
    c('c5', 'Clara Nguyen', 'clara@studio-arène.fr', { phone: '+33 6 40 18 72 95', company: 'Studio Arène', role: 'Design Lead', groups: ['equipe', 'perso'], fav: true, color: AV.clara }),
    c('c6', 'Yacine Lahmar', 'yacine@studio-arène.fr', { phone: '+33 6 52 09 11 47', company: 'Studio Arène', role: 'Designer graphique', groups: ['equipe', 'perso'], color: AV.yacine }),
    c('c7', 'Rémi Faure', 'remi@studio-arène.fr', { company: 'Studio Arène', role: 'Développeur', groups: ['equipe'], color: AV.remi }),
    c('c8', 'Sophie Aubert', 'sophie@studio-arène.fr', { phone: '+33 1 42 06 88 10', company: 'Studio Arène', role: 'Office Manager', groups: ['equipe'], color: AV.sophie }),
    c('c9', 'Paul Vasseur', 'paul@studio-arène.fr', { company: 'Studio Arène', role: 'Motion designer', groups: ['equipe'], color: AV.paul }),
    c('c10', 'Lina Costa', 'lina@studio-arène.fr', { company: 'Studio Arène', role: 'Cheffe de projet', groups: ['equipe'], color: AV.lina }),
    c('c11', 'Amélie Roux', 'amelie.roux@gmail.com', { phone: '+33 6 98 55 13 20', company: 'Atelier Roux', role: 'Céramiste', groups: ['perso', 'clients'], fav: true, color: AV.amelie, notes: 'Anniversaire le 14 septembre. Week-end Lisbonne en juillet.' }),
    c('c12', 'Maxime Dubois', 'max.dubois@proton.me', { role: 'Développeur freelance', groups: ['perso', 'fournisseurs'], color: '#3a7bd5' }),
    c('c14', 'Hugo Garnier', 'hugo@studio-arène.fr', { company: 'Studio Arène', role: 'Illustrateur', groups: ['equipe'], color: '#b5651d' }),
    c('c15', 'Élodie Marchetti', 'elodie@studio-arène.fr', { phone: '+33 6 21 70 44 82', company: 'Studio Arène', role: 'UX designer', groups: ['equipe'], color: '#0a9396' }),
    c('c16', 'Bastien Leroy', 'bastien@studio-arène.fr', { company: 'Studio Arène', role: 'Développeur front', groups: ['equipe'], color: '#3a7bd5' }),
    c('c17', 'Manon Petit', 'manon@studio-arène.fr', { company: 'Studio Arène', role: 'Stagiaire design', groups: ['equipe'], color: '#c2417a' }),
    c('c18', 'Karim Haddad', 'karim@studio-arène.fr', { phone: '+33 6 33 19 57 04', company: 'Studio Arène', role: 'Directeur technique', groups: ['equipe', 'fournisseurs', 'clients'], color: '#1f8a5b' }),
    c('c19', 'Jeanne Fontaine', 'jeanne@studio-arène.fr', { company: 'Studio Arène', role: 'Rédactrice', groups: ['equipe'], color: '#7a5ae0' }),
    c('c20', 'Victor Lambert', 'victor@studio-arène.fr', { company: 'Studio Arène', role: 'Photographe', groups: ['equipe', 'fournisseurs'], color: '#d6932b' }),
    c('c21', 'Chloé Girard', 'chloe@studio-arène.fr', { company: 'Studio Arène', role: 'Chargée de production', groups: ['equipe'], color: '#e1664d' }),
    c('c22', 'Antoine Kessler', 'a.kessler@etapes-mag.fr', { company: 'Étapes', role: 'Journaliste', groups: [], color: '#6b7280' }),
    c('c13', 'OVHcloud', 'support@ovh.com', { company: 'OVHcloud', role: 'Hébergement', groups: ['fournisseurs'], color: '#123a6b' }),
  ];
}

function ctVcard(list) {
  return list.map((c) => ['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + c.name, 'EMAIL:' + c.email,
    c.phone && 'TEL:' + c.phone, c.company && 'ORG:' + c.company, c.role && 'TITLE:' + c.role,
    c.address && 'ADR:;;' + c.address, c.notes && 'NOTE:' + c.notes.replace(/\n/g, '\\n'), 'END:VCARD'].filter(Boolean).join('\r\n')).join('\r\n');
}

/* ---------- formulaire création / édition ---------- */
function ContactForm({ initial, existing, groups, onCreateGroup, onCancel, onSave }) {
  const [newG, setNewG] = React.useState(null);
  const [f, setF] = React.useState(() => ({ name: '', email: '', phone: '', company: '', role: '', address: '', notes: '', groups: [], fav: false, color: CT_COLORS[Math.floor(Math.random() * CT_COLORS.length)], ...initial }));
  const [tried, setTried] = React.useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim());
  const dup = existing.find((c) => c.id !== f.id && c.email.toLowerCase() === f.email.trim().toLowerCase());
  const err = { name: !f.name.trim() && 'Nom requis', email: !emailOk ? 'Adresse e-mail invalide' : dup ? 'Déjà enregistrée pour ' + dup.name : null };
  const submit = (e) => { e.preventDefault(); setTried(true); if (err.name || err.email) return; onSave({ ...f, name: f.name.trim(), email: f.email.trim() }); };
  React.useEffect(() => { const k = (e) => { if (e.key === 'Escape' && !(document.activeElement && document.activeElement.closest('.ct-newg'))) onCancel(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onCancel]);
  return (
    <div className="modal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <form className="modal ctf" onSubmit={submit} role="dialog" aria-modal="true">
        <div className="ctf-head">
          <Avatar name={f.name || '?'} color={f.color} image={f.image} size="lg" />
          <div className="modal-t">{f.id ? 'Modifier le contact' : 'Nouveau contact'}</div>
        </div>
        <div className="ctf-grid">
          <label className="ctf-field wide"><span>Nom complet</span><input className={'set-input' + (tried && err.name ? ' bad' : '')} value={f.name} onChange={set('name')} autoFocus placeholder="Prénom Nom" />{tried && err.name && <em>{err.name}</em>}</label>
          <label className="ctf-field wide"><span>E-mail</span><input className={'set-input' + (tried && err.email ? ' bad' : '')} value={f.email} onChange={set('email')} placeholder="nom@domaine.fr" inputMode="email" />{tried && err.email && <em>{err.email}</em>}</label>
          <label className="ctf-field"><span>Téléphone</span><input className="set-input" value={f.phone} onChange={set('phone')} placeholder="+33 6 …" inputMode="tel" /></label>
          <label className="ctf-field"><span>Entreprise</span><input className="set-input" value={f.company} onChange={set('company')} /></label>
          <label className="ctf-field"><span>Fonction</span><input className="set-input" value={f.role} onChange={set('role')} /></label>
          <label className="ctf-field"><span>Adresse</span><input className="set-input" value={f.address} onChange={set('address')} /></label>
          <div className="ctf-field wide"><span>Groupes</span>
            <div className="ct-chips">
              {groups.map((g) => { const on = f.groups.includes(g.id); return (
                <button type="button" key={g.id} className={'ct-chip' + (on ? ' on' : '')} style={{ '--c': g.color }} onClick={() => setF((x) => ({ ...x, groups: on ? x.groups.filter((y) => y !== g.id) : [...x.groups, g.id] }))}>
                  {on ? <Icon name="check" size={13} /> : <span className="ct-dot"></span>}{g.name}
                </button>); })}
              {newG === null ? (
                <button type="button" className="ct-chip add" onClick={() => setNewG('')}><Icon name="plus" size={13} />Nouveau groupe</button>
              ) : (
                <span className="ct-newg">
                  <input autoFocus value={newG} onChange={(e) => setNewG(e.target.value)} placeholder="Nom du groupe"
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (newG.trim()) { const id = onCreateGroup(newG.trim()); setF((x) => ({ ...x, groups: [...x.groups, id] })); } setNewG(null); } if (e.key === 'Escape') { e.stopPropagation(); setNewG(null); } }}
                    onBlur={() => { if (newG.trim()) { const id = onCreateGroup(newG.trim()); setF((x) => ({ ...x, groups: [...x.groups, id] })); } setNewG(null); }} />
                </span>
              )}
            </div>
          </div>
          <div className="ctf-field wide"><span>Couleur</span>
            <div className="ct-swatches">
              {CT_COLORS.map((c) => <button type="button" key={c} className={'ct-sw' + (f.color === c ? ' on' : '')} style={{ background: c }} onClick={() => setF((x) => ({ ...x, color: c }))} title={c}></button>)}
            </div>
          </div>
          <label className="ctf-field wide"><span>Notes</span><textarea className="set-input" rows="3" value={f.notes} onChange={set('notes')} placeholder="Contexte, préférences, rappels…"></textarea></label>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-soft" onClick={onCancel}>Annuler</button>
          <button type="submit" className="btn-primary">{f.id ? 'Enregistrer' : 'Créer le contact'}</button>
        </div>
      </form>
    </div>
  );
}

function ctParseVcf(txt) {
  const out = [];
  txt.replace(/\r?\n[ \t]/g, '').split(/BEGIN:VCARD/i).slice(1).forEach((b) => {
    const get = (k) => { const m = b.match(new RegExp('^' + k + '(?:;[^:\\r\\n]*)?:(.*)$', 'im')); return m ? m[1].trim() : ''; };
    const c = { name: get('FN'), email: get('EMAIL'), phone: get('TEL'), company: get('ORG').split(';')[0], role: get('TITLE'), address: get('ADR').split(';').filter(Boolean).join(', '), notes: get('NOTE').replace(/\\n/g, '\n') };
    if (c.email) { if (!c.name) c.name = c.email.split('@')[0]; out.push(c); }
  });
  return out;
}
function ctResizeImage(file, max) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onerror = rej;
    r.onload = () => {
      const img = new Image();
      img.onerror = rej;
      img.onload = () => {
        const side = Math.min(img.width, img.height);
        const cv = document.createElement('canvas'); cv.width = cv.height = max;
        cv.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, max, max);
        res(cv.toDataURL('image/jpeg', 0.85));
      };
      img.src = r.result;
    };
    r.readAsDataURL(file);
  });
}
/* sélecteur de couleur intégré (HSV) */
function ctHexToHsv(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return { h: 210, s: .7, v: .85 };
  const n = parseInt(m[1], 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx };
}
function ctHsvToHex({ h, s, v }) {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return '#' + [f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}
function CtColorPicker({ value, onChange }) {
  const [hsv, setHsv] = React.useState(() => ctHexToHsv(value));
  const [hex, setHex] = React.useState(value);
  const svRef = React.useRef(null), hueRef = React.useRef(null);
  const emit = (n) => { setHsv(n); const x = ctHsvToHex(n); setHex(x); onChange(x); };
  const drag = (ref, fn) => (e) => {
    e.preventDefault();
    const move = (ev) => { const r = ref.current.getBoundingClientRect(); const x = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)); const y = Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)); fn(x, y); };
    move(e);
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const cur = ctHsvToHex(hsv);
  return (
    <div className="ccp">
      <div className="ccp-sv" ref={svRef} style={{ background: 'hsl(' + hsv.h + ' 100% 50%)' }} onPointerDown={drag(svRef, (x, y) => emit({ ...hsv, s: x, v: 1 - y }))}>
        <span className="ccp-knob" style={{ left: hsv.s * 100 + '%', top: (1 - hsv.v) * 100 + '%', background: cur }}></span>
      </div>
      <div className="ccp-hue" ref={hueRef} onPointerDown={drag(hueRef, (x) => emit({ ...hsv, h: x * 360 }))}>
        <span className="ccp-knob" style={{ left: hsv.h / 3.6 + '%', top: '50%', background: 'hsl(' + hsv.h + ' 100% 50%)' }}></span>
      </div>
      <div className="ccp-row">
        <span className="ct-sw" style={{ background: cur }}></span>
        <input className="set-input ccp-hex" value={hex} spellCheck={false} maxLength={7}
          onChange={(e) => { let v = e.target.value.trim(); if (v && v[0] !== '#') v = '#' + v; setHex(v); if (/^#[0-9a-f]{6}$/i.test(v)) { setHsv(ctHexToHsv(v)); onChange(v.toLowerCase()); } }} />
      </div>
    </div>
  );
}
function IconCustomizer({ color, image, onColor, onImage, onClose, onToast, what }) {
  const [custom, setCustom] = React.useState(!CT_COLORS.includes(color));
  return (
    <React.Fragment>
      <div className="ct-menu-scrim" onClick={onClose}></div>
      <div className="popover ctg-pal">
        <div className="ctg-pal-h">Image</div>
        <div className="ctg-imgrow">
          <label className="btn-soft ctg-imgbtn">
            <Icon name="image" size={15} />{image ? 'Remplacer' : 'Choisir une image'}
            <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return; ctResizeImage(f, 160).then((url) => { onImage(url); onToast('Image ' + what + ' mise à jour'); }).catch(() => onToast('Image illisible')); }} />
          </label>
          {image && <button className="icon-btn sm act-danger" onClick={() => { onImage(null); onToast('Image retirée'); }} title="Retirer l’image"><Icon name="trash2" size={15} /></button>}
        </div>
        <div className="ctg-pal-h">{image ? 'Couleur de fond' : 'Couleur'}</div>
        <div className="ctg-pal-grid">
          {CT_COLORS.map((c) => <button key={c} className={'ct-sw' + (color === c ? ' on' : '')} style={{ background: c }} title={c} onClick={() => { onColor(c); onClose(); }}></button>)}
        </div>
        <button className={'ctg-custom' + (custom ? ' open' : '')} onClick={() => setCustom((v) => !v)}>
          <span className="ct-sw custom" style={{ background: CT_COLORS.includes(color) ? 'conic-gradient(#e1664d,#d6932b,#1f8a5b,#0a9396,#2a6fdb,#7a5ae0,#c2417a,#e1664d)' : color }}></span>
          Personnalisée
          <code>{color}</code>
          <Icon name={custom ? 'chevUp' : 'chevDown'} size={14} />
        </button>
        {custom && <CtColorPicker value={color} onChange={onColor} />}
      </div>
    </React.Fragment>
  );
}
function GroupIcon({ group, size, xl }) {
  return group.image
    ? <span className={'ct-gic img' + (xl ? ' xl' : '')} style={{ '--c': group.color, backgroundImage: 'url(' + group.image + ')' }}></span>
    : <span className={'ct-gic' + (xl ? ' xl' : '')} style={{ '--c': group.color }}><Icon name="users" size={size || 16} /></span>;
}
const ctBlank = { phone: '', company: '', role: '', address: '', notes: '', groups: [], fav: false };

/* menu déroulant ancré sous un bouton de la barre d'outils */
function CtMenu({ onClose, children, width }) {
  return (
    <React.Fragment>
      <div className="ct-menu-scrim" onClick={onClose}></div>
      <div className="popover ct-menu" style={{ minWidth: width || 230 }}>{children}</div>
    </React.Fragment>
  );
}
function CtOpt({ on, dot, icon, label, n, onClick }) {
  return (
    <button className={'pop-item ct-opt' + (on ? ' on' : '')} onClick={onClick}>
      {dot ? <span className="ct-dot" style={{ background: dot }}></span> : <Icon name={icon} size={16} className="ico" />}
      <span className="ct-opt-l">{label}</span>
      {n != null && <small>{n}</small>}
      {on && <Icon name="check" size={15} className="ct-opt-ck" />}
    </button>
  );
}

/* ---------- vue principale ---------- */
function ContactsView({ contacts, setContacts, groups, setGroups, threads, account, onOpenNav, onToast, onCompose, onOpenThread }) {
  const [tab, setTab] = React.useState('contacts');
  const [q, setQ] = React.useState('');
  const [grp, setGrp] = React.useState('all');
  const [cSort, setCSort] = React.useState('name'); // 'name' | 'nameDesc' | 'recent' | 'oldest'
  const [selId, setSelId] = React.useState(null);
  const [gq, setGq] = React.useState('');
  const [gFilter, setGFilter] = React.useState('all');
  const [gSort, setGSort] = React.useState('name');
  const [selGid, setSelGid] = React.useState(null);
  const [menu, setMenu] = React.useState(null); // 'filter' | 'io' | 'bulkGroup' | null
  const [picked, setPicked] = React.useState(() => new Set());
  const [confirmBulk, setConfirmBulk] = React.useState(false);
  const lastPick = React.useRef(null);
  const [form, setForm] = React.useState(null);
  const [confirmDel, setConfirmDel] = React.useState(null);
  const [confirmGDel, setConfirmGDel] = React.useState(null);
  const [palette, setPalette] = React.useState(false);
  const [adding, setAdding] = React.useState(null); // recherche du sélecteur de membres
  const [renameFocus, setRenameFocus] = React.useState(null);
  const [mq, setMq] = React.useState('');
  const [cPalette, setCPalette] = React.useState(false);
  const revealRef = React.useRef(null);
  const revealContact = (id) => { setTab('contacts'); setGrp('all'); setQ(''); setSelId(id); revealRef.current = id; };
  const patchContact = (id, patch) => setContacts((l) => l.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const rootRef = React.useRef(null);
  const fileRef = React.useRef(null);
  const importTarget = React.useRef(null);
  const wide = () => (rootRef.current ? rootRef.current.clientWidth >= 640 : true);
  const byName = (a, b) => a.name.localeCompare(b.name, 'fr');

  React.useEffect(() => { setMenu(null); setPalette(false); setAdding(null); }, [tab]);
  React.useEffect(() => {
    const k = (e) => { if (e.key !== 'Escape' || menu || form || /INPUT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName)) return; if (tab === 'contacts') setSelId(null); else setSelGid(null); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [tab, menu, form]);
  React.useEffect(() => { setPalette(false); setAdding(null); setMq(''); }, [selGid]);
  React.useEffect(() => { setPicked(new Set()); lastPick.current = null; }, [tab, grp]);
  React.useEffect(() => { setCPalette(false); }, [selId, tab]);
  React.useEffect(() => {
    const id = revealRef.current; if (!id || tab !== 'contacts') return;
    const t = setTimeout(() => {
      const box = rootRef.current && rootRef.current.querySelector('.ct-rows');
      const row = box && box.querySelector('[data-cid="' + id + '"]');
      if (row) {
        const br = box.getBoundingClientRect(), rr = row.getBoundingClientRect();
        if (rr.top < br.top + 32 || rr.bottom > br.bottom) box.scrollTop += rr.top - br.top - box.clientHeight / 2 + rr.height / 2;
        row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 1200);
      }
      revealRef.current = null;
    }, 30);
    return () => clearTimeout(t);
  });

  const convBy = React.useMemo(() => {
    const m = {};
    threads.forEach((t) => {
      const seen = new Set();
      t.messages.forEach((ms) => { if (ms.email) seen.add(ms.email.toLowerCase()); });
      (t.people || []).forEach((p) => p.email && seen.add(p.email.toLowerCase()));
      seen.forEach((e) => { (m[e] = m[e] || []).push(t); });
    });
    return m;
  }, [threads]);

  const suggestions = React.useMemo(() => {
    const known = new Set(contacts.map((c) => c.email.toLowerCase()));
    const me = (account && account.email || '').toLowerCase();
    const out = {};
    threads.forEach((t) => t.messages.forEach((ms) => {
      const e = (ms.email || '').toLowerCase();
      if (!e || e === me || known.has(e) || ctAuto.test(e) || t.folder === 'spam') return;
      out[e] = out[e] || { email: ms.email, name: ms.from, color: ms.color, n: 0 };
      out[e].n++;
    }));
    return Object.values(out).sort((a, b) => b.n - a.n);
  }, [contacts, threads, account]);

  const list = React.useMemo(() => {
    let l = contacts;
    if (grp === 'fav') l = l.filter((c) => c.fav);
    else if (grp !== 'all' && grp !== 'sugg') l = l.filter((c) => c.groups.includes(grp));
    const nq = ctNorm(q.trim());
    if (nq) l = l.filter((c) => ctNorm([c.name, c.email, c.company, c.role, c.phone].join(' ')).includes(nq));
    const pos = new Map(contacts.map((c, i) => [c.id, i]));
    const cmp = cSort === 'nameDesc' ? (a, b) => byName(b, a) : cSort === 'recent' ? (a, b) => pos.get(b.id) - pos.get(a.id) : cSort === 'oldest' ? (a, b) => pos.get(a.id) - pos.get(b.id) : byName;
    return [...l].sort(cmp);
  }, [contacts, grp, q, cSort]);

  const sections = React.useMemo(() => {
    const s = [];
    const alpha = cSort === 'name' || cSort === 'nameDesc';
    list.forEach((c) => {
      const L = !alpha ? '' : ctNorm(c.name)[0] ? ctNorm(c.name)[0].toUpperCase() : '#';
      if (!s.length || s[s.length - 1].L !== L) s.push({ L, items: [] });
      s[s.length - 1].items.push(c);
    });
    return s;
  }, [list, cSort]);

  const countOf = (gid) => contacts.filter((c) => c.groups.includes(gid)).length;
  const gList = React.useMemo(() => {
    let l = groups.map((g) => ({ ...g, n: contacts.filter((c) => c.groups.includes(g.id)).length }));
    if (gFilter === 'filled') l = l.filter((g) => g.n > 0);
    if (gFilter === 'empty') l = l.filter((g) => g.n === 0);
    const nq = ctNorm(gq.trim());
    if (nq) l = l.filter((g) => ctNorm(g.name).includes(nq));
    const pos = new Map(groups.map((g, i) => [g.id, i]));
    const cmp = gSort === 'size' ? (a, b) => b.n - a.n || byName(a, b) : gSort === 'nameDesc' ? (a, b) => byName(b, a) : gSort === 'recent' ? (a, b) => pos.get(b.id) - pos.get(a.id) : gSort === 'oldest' ? (a, b) => pos.get(a.id) - pos.get(b.id) : byName;
    return l.sort(cmp);
  }, [groups, contacts, gFilter, gSort, gq]);

  const suggView = suggestions.filter((s) => !q.trim() || ctNorm(s.name + ' ' + s.email).includes(ctNorm(q.trim())));
  const visKeys = grp === 'sugg' ? suggView.map((x) => x.email) : list.map((c) => c.id);
  const allPicked = visKeys.length > 0 && visKeys.every((k) => picked.has(k));
  const togglePick = (key, e) => {
    if (e) e.stopPropagation();
    setPicked((prev) => {
      const next = new Set(prev);
      if (e && e.shiftKey && lastPick.current && lastPick.current !== key) {
        const a = visKeys.indexOf(lastPick.current), b = visKeys.indexOf(key);
        if (a > -1 && b > -1) { const [lo, hi] = a < b ? [a, b] : [b, a]; for (let i = lo; i <= hi; i++) next.add(visKeys[i]); lastPick.current = key; return next; }
      }
      next.has(key) ? next.delete(key) : next.add(key);
      lastPick.current = key;
      return next;
    });
  };
  const clearPick = () => { setPicked(new Set()); lastPick.current = null; setMenu(null); };
  const bulkDelete = () => {
    const snap = contacts.map((c, i) => ({ c, i })).filter((x) => picked.has(x.c.id));
    const n = snap.length;
    setContacts((l) => l.filter((c) => !picked.has(c.id)));
    if (picked.has(selId)) setSelId(null);
    setConfirmBulk(false); clearPick();
    onToast(n + ' contact' + (n > 1 ? 's' : '') + ' supprimé' + (n > 1 ? 's' : ''), { action: { label: 'Annuler', onClick: () => setContacts((l) => { const out = l.slice(); snap.forEach(({ c, i }) => out.splice(Math.min(i, out.length), 0, c)); return out; }) } });
  };
  const bulkGroup = (gid) => {
    const ids = picked;
    const allIn = contacts.filter((c) => ids.has(c.id)).every((c) => c.groups.includes(gid));
    setContacts((l) => l.map((c) => (!ids.has(c.id) ? c : { ...c, groups: allIn ? c.groups.filter((x) => x !== gid) : (c.groups.includes(gid) ? c.groups : [...c.groups, gid]) })));
    const G = groups.find((g) => g.id === gid);
    onToast(ids.size + ' contact' + (ids.size > 1 ? 's' : '') + (allIn ? ' retiré' + (ids.size > 1 ? 's' : '') + ' de « ' : ' ajouté' + (ids.size > 1 ? 's' : '') + ' à « ') + (G ? G.name : '') + ' »');
  };
  const bulkAddSugg = () => {
    const chosen = suggestions.filter((x) => picked.has(x.email));
    const now = Date.now();
    setContacts((l) => [...l, ...chosen.map((x, i) => ({ id: 'c-' + now + '-' + i, name: x.name, email: x.email, ...ctBlank, groups: [], color: x.color || CT_COLORS[i % CT_COLORS.length] }))]);
    clearPick();
    onToast(chosen.length + ' contact' + (chosen.length > 1 ? 's' : '') + ' créé' + (chosen.length > 1 ? 's' : ''), { action: { label: 'Voir', onClick: () => { setGrp('all'); setCSort('recent'); } } });
  };
  const sel = contacts.find((c) => c.id === selId) || null;
  const selConv = sel ? (convBy[sel.email.toLowerCase()] || []).slice().sort((a, b) => (a.dayOffset || 0) - (b.dayOffset || 0)) : [];
  const selG = groups.find((g) => g.id === selGid) || null;
  const members = selG ? contacts.filter((c) => c.groups.includes(selG.id)).sort(byName) : [];

  /* ----- contacts ----- */
  const save = (c) => {
    if (c.id) { setContacts((l) => l.map((x) => (x.id === c.id ? c : x))); onToast('Contact mis à jour'); }
    else { const id = 'c-' + Date.now(); setContacts((l) => [...l, { ...c, id }]); setTab('contacts'); setSelId(id); setGrp('all'); setQ(''); onToast('« ' + c.name + ' » ajouté aux contacts'); }
    setForm(null);
  };
  const toggleFav = (id) => setContacts((l) => l.map((x) => (x.id === id ? { ...x, fav: !x.fav } : x)));
  const remove = (c) => {
    const idx = contacts.findIndex((x) => x.id === c.id);
    setContacts((l) => l.filter((x) => x.id !== c.id));
    setConfirmDel(null); setSelId(null);
    onToast('« ' + c.name + ' » supprimé', { action: { label: 'Annuler', onClick: () => { setContacts((l) => { const n = l.slice(); n.splice(idx, 0, c); return n; }); setSelId(c.id); } } });
  };
  const addSuggestion = (s) => {
    const id = 'c-' + Date.now();
    const c = { id, name: s.name, email: s.email, ...ctBlank, groups: [], color: s.color || CT_COLORS[0] };
    setContacts((l) => [...l, c]);
    onToast('« ' + s.name + ' » ajouté aux contacts', { action: { label: 'Compléter', onClick: () => { setGrp('all'); setSelId(id); setForm(c); } } });
  };
  const copy = (txt, what) => { try { navigator.clipboard.writeText(txt); } catch (_) {} onToast(what + ' copié'); };

  /* ----- import / export ----- */
  const download = (src, file) => {
    if (!src.length) { onToast('Aucun contact à exporter'); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ctVcard(src)], { type: 'text/vcard' })); a.download = file; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    onToast(src.length + ' contact' + (src.length > 1 ? 's' : '') + ' exporté' + (src.length > 1 ? 's' : '') + ' (.vcf)');
  };
  const pickImport = (gid) => { importTarget.current = gid || null; setMenu(null); fileRef.current && fileRef.current.click(); };
  const onImport = (ev) => {
    const file = ev.target.files && ev.target.files[0]; ev.target.value = '';
    if (!file) return;
    const gid = importTarget.current;
    file.text().then((txt) => {
      const parsed = ctParseVcf(txt);
      if (!parsed.length) { onToast('Aucun contact lisible dans ce fichier'); return; }
      let added = 0, merged = 0;
      setContacts((l) => {
        const next = l.slice();
        parsed.forEach((p, i) => {
          const ex = next.findIndex((c) => c.email.toLowerCase() === p.email.toLowerCase());
          if (ex >= 0) { if (gid && !next[ex].groups.includes(gid)) { next[ex] = { ...next[ex], groups: [...next[ex].groups, gid] }; } merged++; return; }
          next.push({ ...ctBlank, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v)), id: 'c-' + Date.now() + '-' + i, groups: gid ? [gid] : [], color: CT_COLORS[(l.length + i) % CT_COLORS.length] });
          added++;
        });
        return next;
      });
      setTimeout(() => onToast(added + ' contact' + (added > 1 ? 's' : '') + ' importé' + (added > 1 ? 's' : '') + (merged ? ' · ' + merged + ' déjà présent' + (merged > 1 ? 's' : '') : '')), 0);
    });
  };

  /* ----- groupes ----- */
  const createGroup = (name, color, focus) => {
    const id = 'grp-' + Date.now() + Math.floor(Math.random() * 1000);
    setGroups((l) => [...l, { id, name, color: color || CT_COLORS[l.length % CT_COLORS.length] }]);
    if (focus) { setTab('groups'); setGq(''); setGFilter('all'); setSelGid(id); setRenameFocus(id); }
    onToast('Groupe « ' + name + ' » créé');
    return id;
  };
  const newGroupName = () => { let n = 'Nouveau groupe', i = 2; while (groups.some((g) => g.name === n)) n = 'Nouveau groupe ' + i++; return n; };
  const renameGroup = (id, name) => setGroups((l) => l.map((g) => (g.id === id ? { ...g, name } : g)));
  const setGroupImage = (id, image) => setGroups((l) => l.map((g) => (g.id === id ? { ...g, image: image || undefined } : g)));
  const recolorGroup = (id, color) => setGroups((l) => l.map((g) => (g.id === id ? { ...g, color } : g)));
  const setMember = (cid, gid, on) => setContacts((l) => l.map((c) => (c.id !== cid ? c : { ...c, groups: on ? (c.groups.includes(gid) ? c.groups : [...c.groups, gid]) : c.groups.filter((x) => x !== gid) })));
  const deleteGroup = (g) => {
    const gi = groups.findIndex((x) => x.id === g.id);
    const mem = contacts.filter((c) => c.groups.includes(g.id)).map((c) => c.id);
    setGroups((l) => l.filter((x) => x.id !== g.id));
    setContacts((l) => l.map((c) => (c.groups.includes(g.id) ? { ...c, groups: c.groups.filter((x) => x !== g.id) } : c)));
    setGrp((cur) => (cur === g.id ? 'all' : cur));
    setSelGid(null); setConfirmGDel(null);
    onToast('Groupe « ' + g.name + ' » supprimé', { action: { label: 'Annuler', onClick: () => {
      setGroups((l) => { const n = l.slice(); n.splice(gi, 0, g); return n; });
      setContacts((l) => l.map((c) => (mem.includes(c.id) && !c.groups.includes(g.id) ? { ...c, groups: [...c.groups, g.id] } : c)));
      setSelGid(g.id);
    } } });
  };
  const toStr = (l) => l.map((c) => c.name + ' <' + c.email + '>').join(', ');

  const filterName = grp === 'all' ? null : grp === 'fav' ? 'Favoris' : grp === 'sugg' ? 'Suggestions' : (groups.find((g) => g.id === grp) || {}).name;
  const hasSel = tab === 'contacts' ? !!sel : !!selG;

  const search = (val, set, ph) => (
    <div className="ct-search">
      <Icon name="search" size={15} />
      <input value={val} onChange={(e) => set(e.target.value)} placeholder={ph} />
      {val && <button className="icon-btn sm" onClick={() => set('')} title="Effacer"><Icon name="x" size={14} /></button>}
    </div>
  );

  return (
    <section className="ct" ref={rootRef}>
      <input ref={fileRef} type="file" accept=".vcf,text/vcard" hidden onChange={onImport} />
      <div className={'ct-body' + (hasSel ? ' has-sel' : '')}>
        <div className="ct-list">
          <div className="ct-head">
            <button className="icon-btn nav-toggle" onClick={onOpenNav} title="Menu"><Icon name="menu" size={20} /></button>
            <div className="ct-tabs" role="tablist">
              <button role="tab" aria-selected={tab === 'contacts'} className={'ct-tab' + (tab === 'contacts' ? ' on' : '')} onClick={() => setTab('contacts')}><Icon name="user" size={15} />Contacts<small>{contacts.length}</small></button>
              <button role="tab" aria-selected={tab === 'groups'} className={'ct-tab' + (tab === 'groups' ? ' on' : '')} onClick={() => setTab('groups')}><Icon name="users" size={15} />Groupes<small>{groups.length}</small></button>
            </div>
          </div>

          {tab === 'contacts' && picked.size > 0 ? (
            <div className="ct-tools ct-bulk">
              <button className={'ct-cb' + (allPicked ? ' on' : ' part')} onClick={() => setPicked(allPicked ? new Set() : new Set(visKeys))} title={allPicked ? 'Tout désélectionner' : 'Tout sélectionner'}>{allPicked ? <Icon name="check" size={13} /> : <span className="ct-cb-dash"></span>}</button>
              <b className="ct-bulk-n">{picked.size + ' sélectionné' + (picked.size > 1 ? 's' : '')}</b>
              <span className="set-top-sp"></span>
              {grp === 'sugg' ? (
                <button className="btn-primary ct-bulk-go" onClick={bulkAddSugg}><Icon name="plus" size={15} /><span>{'Créer (' + picked.size + ')'}</span></button>
              ) : (
                <React.Fragment>
                  <button className="icon-btn ghost-line" onClick={() => { onCompose(toStr(contacts.filter((c) => picked.has(c.id)))); }} title="Écrire à la sélection"><Icon name="compose" size={17} /></button>
                  <div className="ct-tool">
                    <button className={'icon-btn ghost-line' + (menu === 'bulkGroup' ? ' open' : '')} onClick={() => setMenu(menu === 'bulkGroup' ? null : 'bulkGroup')} title="Ajouter à un groupe"><Icon name="users" size={17} /></button>
                    {menu === 'bulkGroup' && (
                      <CtMenu onClose={() => setMenu(null)}>
                        <div className="ph">Ajouter au groupe</div>
                        {[...groups].sort(byName).map((g) => { const sc = contacts.filter((c) => picked.has(c.id)); const all = sc.every((c) => c.groups.includes(g.id)); return <CtOpt key={g.id} dot={g.color} label={g.name} on={all} onClick={() => bulkGroup(g.id)} />; })}
                        <div className="um-sep"></div>
                        <button className="pop-item" onClick={() => { const id = createGroup(newGroupName()); setContacts((l) => l.map((c) => (picked.has(c.id) ? { ...c, groups: [...c.groups, id] } : c))); setMenu(null); clearPick(); setTab('groups'); setSelGid(id); setRenameFocus(id); }}><Icon name="plus" size={16} className="ico" /> Nouveau groupe avec la sélection</button>
                      </CtMenu>
                    )}
                  </div>
                  <button className="icon-btn ghost-line" onClick={() => { const sc = contacts.filter((c) => picked.has(c.id)); download(sc, 'contacts-selection-' + sc.length + '.vcf'); }} title="Exporter la sélection (.vcf)"><Icon name="download" size={17} /></button>
                  <button className="icon-btn ghost-line act-danger" onClick={() => setConfirmBulk(true)} title="Supprimer la sélection"><Icon name="trash2" size={17} /></button>
                </React.Fragment>
              )}
              <button className="icon-btn" onClick={clearPick} title="Annuler la sélection"><Icon name="x" size={17} /></button>
            </div>
          ) : (
          <div className="ct-tools">
            {tab === 'contacts' ? search(q, setQ, 'Rechercher un contact…') : search(gq, setGq, 'Rechercher un groupe…')}
            <div className="ct-tool">
              <button className={'icon-btn ghost-line' + ((tab === 'contacts' ? grp !== 'all' || cSort !== 'name' : gFilter !== 'all' || gSort !== 'name') ? ' on' : '') + (menu === 'filter' ? ' open' : '')} onClick={() => setMenu(menu === 'filter' ? null : 'filter')} title="Filtres"><Icon name="filter" size={17} /></button>
              {menu === 'filter' && (
                <CtMenu onClose={() => setMenu(null)}>
                  {tab === 'contacts' ? (
                    <React.Fragment>
                      <div className="ph">Afficher</div>
                      <CtOpt icon="users" label="Tous les contacts" n={contacts.length} on={grp === 'all'} onClick={() => { setGrp('all'); setMenu(null); }} />
                      <CtOpt icon="star" label="Favoris" n={contacts.filter((c) => c.fav).length} on={grp === 'fav'} onClick={() => { setGrp('fav'); setMenu(null); }} />
                      <CtOpt icon="sparkle" label="Suggestions" n={suggestions.length} on={grp === 'sugg'} onClick={() => { setGrp('sugg'); setMenu(null); }} />
                      {groups.length > 0 && <div className="um-sep"></div>}
                      {groups.length > 0 && <div className="ph">Groupes</div>}
                      {[...groups].sort(byName).map((g) => <CtOpt key={g.id} dot={g.color} label={g.name} n={countOf(g.id)} on={grp === g.id} onClick={() => { setGrp(g.id); setMenu(null); }} />)}
                      <div className="um-sep"></div>
                      <div className="ph">Trier par</div>
                      <CtOpt icon="sortAsc" label="Nom (A → Z)" on={cSort === 'name'} onClick={() => setCSort('name')} />
                      <CtOpt icon="sortDesc" label="Nom (Z → A)" on={cSort === 'nameDesc'} onClick={() => setCSort('nameDesc')} />
                      <CtOpt icon="clock" label="Création (plus récents)" on={cSort === 'recent'} onClick={() => setCSort('recent')} />
                      <CtOpt icon="history" label="Création (plus anciens)" on={cSort === 'oldest'} onClick={() => setCSort('oldest')} />
                    </React.Fragment>
                  ) : (
                    <React.Fragment>
                      <div className="ph">Afficher</div>
                      <CtOpt icon="tag" label="Tous les groupes" on={gFilter === 'all'} onClick={() => setGFilter('all')} />
                      <CtOpt icon="users" label="Avec des membres" on={gFilter === 'filled'} onClick={() => setGFilter('filled')} />
                      <CtOpt icon="ban" label="Groupes vides" on={gFilter === 'empty'} onClick={() => setGFilter('empty')} />
                      <div className="um-sep"></div>
                      <div className="ph">Trier par</div>
                      <CtOpt icon="sortAsc" label="Nom (A → Z)" on={gSort === 'name'} onClick={() => setGSort('name')} />
                      <CtOpt icon="sortDesc" label="Nom (Z → A)" on={gSort === 'nameDesc'} onClick={() => setGSort('nameDesc')} />
                      <CtOpt icon="clock" label="Création (plus récents)" on={gSort === 'recent'} onClick={() => setGSort('recent')} />
                      <CtOpt icon="history" label="Création (plus anciens)" on={gSort === 'oldest'} onClick={() => setGSort('oldest')} />
                      <CtOpt icon="users" label="Nombre de membres" on={gSort === 'size'} onClick={() => setGSort('size')} />
                    </React.Fragment>
                  )}
                </CtMenu>
              )}
            </div>
            <div className="ct-tool">
              <button className={'icon-btn ghost-line' + (menu === 'io' ? ' open' : '')} onClick={() => setMenu(menu === 'io' ? null : 'io')} title="Importer / exporter"><Icon name="importExport" size={17} /></button>
              {menu === 'io' && (
                <CtMenu onClose={() => setMenu(null)} width={250}>
                  {tab === 'contacts' ? (
                    <React.Fragment>
                      <button className="pop-item" onClick={() => pickImport(null)}><Icon name="upload" size={16} className="ico" /> Importer un fichier .vcf</button>
                      <div className="um-sep"></div>
                      <button className="pop-item" onClick={() => { setMenu(null); download(contacts, 'contacts.vcf'); }}><Icon name="download" size={16} className="ico" /> Exporter tous les contacts<span className="when">{contacts.length}</span></button>
                      {grp !== 'all' && grp !== 'sugg' && <button className="pop-item" onClick={() => { setMenu(null); download(list, 'contacts-' + ctNorm(filterName).replace(/\W+/g, '-') + '.vcf'); }}><Icon name="filter" size={16} className="ico" /> Exporter la sélection « {filterName} »<span className="when">{list.length}</span></button>}
                    </React.Fragment>
                  ) : (
                    <React.Fragment>
                      <div className="ph">Importer un .vcf dans…</div>
                      <div className="ct-imp-list">
                        {[...groups].sort((a, b) => (b.id === selGid) - (a.id === selGid) || byName(a, b)).map((g) => (
                          <button key={g.id} className={'pop-item ct-opt' + (g.id === selGid ? ' on' : '')} onClick={() => pickImport(g.id)}><GroupIcon group={g} /><span className="ct-imp-n">{g.name}</span><span className="when">{countOf(g.id)}</span></button>
                        ))}
                      </div>
                      <div className="um-sep"></div>
                      <button className="pop-item" disabled={!selG} onClick={() => { setMenu(null); download(members, 'groupe-' + ctNorm(selG.name).replace(/\W+/g, '-') + '.vcf'); }}><Icon name="download" size={16} className="ico" /> Exporter ce groupe{selG && <span className="when">{members.length}</span>}</button>
                      <button className="pop-item" onClick={() => { setMenu(null); download(contacts.filter((c) => c.groups.length), 'contacts-groupes.vcf'); }}><Icon name="download" size={16} className="ico" /> Exporter tous les groupes</button>
                    </React.Fragment>
                  )}
                </CtMenu>
              )}
            </div>
            <button className="btn-primary ct-add" onClick={() => (tab === 'contacts' ? setForm({}) : createGroup(newGroupName(), null, true))} title={tab === 'contacts' ? 'Nouveau contact' : 'Nouveau groupe'}><Icon name="plus" size={17} /></button>
          </div>
          )}

          {tab === 'contacts' && filterName && (
            <div className="ct-activef">
              <span>Filtre :</span><b>{filterName}</b>
              <button className="icon-btn sm" onClick={() => setGrp('all')} title="Retirer le filtre"><Icon name="x" size={13} /></button>
            </div>
          )}

          <div className="ct-rows scroll">
            {tab === 'groups' ? (
              gList.length ? gList.map((g) => (
                <button key={g.id} className={'ct-row' + (g.id === selGid ? ' active' : '')} onClick={() => setSelGid(g.id === selGid ? null : g.id)} title={g.id === selGid ? 'Cliquer pour désélectionner' : undefined}>
                  <GroupIcon group={g} />
                  <div className="ct-row-tx"><b>{g.name}</b></div>
                  <span className={'ct-nbadge' + (g.n ? '' : ' zero')} title={g.n + ' membre' + (g.n > 1 ? 's' : '')}>{g.n}</span>
                </button>
              )) : (
                <div className="ct-empty">
                  {gq ? <React.Fragment>Aucun groupe pour « {gq} ».<button className="btn-soft" onClick={() => { createGroup(gq.trim(), null, true); setGq(''); }}><Icon name="plus" size={14} /><span>{'Créer « ' + gq.trim() + ' »'}</span></button></React.Fragment> : 'Aucun groupe.'}
                </div>
              )
            ) : grp === 'sugg' ? (
              suggestions.length ? (
                <React.Fragment>
                  <div className="ct-hint-row"><p className="ct-hint">Correspondants fréquents absents de vos contacts. Sélectionnez-en plusieurs pour les créer d’un coup.</p>{!picked.size && suggView.length > 1 && <button className="ct-link" onClick={() => setPicked(new Set(suggView.map((x) => x.email)))}>Tout sélectionner</button>}</div>
                  {suggView.map((s) => (
                    <div className={'ct-row sugg' + (picked.has(s.email) ? ' picked' : '') + (picked.size ? ' picking' : '')} key={s.email} onClick={(e) => togglePick(s.email, e)}>
                      <span className="ct-pick"><Avatar name={s.name} color={s.color} /><span className="ct-cb">{picked.has(s.email) && <Icon name="check" size={13} />}</span></span>
                      <div className="ct-row-tx"><b>{s.name}</b><span>{s.email} · {s.n} message{s.n > 1 ? 's' : ''}</span></div>
                      <button className="icon-btn sm ghost-line" onClick={(e) => { e.stopPropagation(); addSuggestion(s); }} title="Ajouter aux contacts"><Icon name="plus" size={15} /></button>
                    </div>
                  ))}
                </React.Fragment>
              ) : <div className="ct-empty">Aucune suggestion pour le moment.</div>
            ) : sections.length ? sections.map((s) => (
              <div key={s.L}>
                {s.L ? <div className="ct-letter">{s.L}</div> : <div className="ct-letter">{cSort === 'recent' ? 'Ajoutés récemment' : 'Ajoutés en premier'}</div>}
                {s.items.map((c) => (
                  <div role="button" tabIndex={0} key={c.id} data-cid={c.id} className={'ct-row' + (c.id === selId ? ' active' : '') + (picked.has(c.id) ? ' picked' : '') + (picked.size ? ' picking' : '')}
                    onClick={(e) => { if (picked.size || e.metaKey || e.ctrlKey || e.shiftKey) togglePick(c.id, e); else setSelId(c.id === selId ? null : c.id); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') setSelId(c.id === selId ? null : c.id); if (e.key === ' ') { e.preventDefault(); togglePick(c.id); } }}>
                    <span className="ct-pick" onClick={(e) => togglePick(c.id, e)} title="Sélectionner"><Avatar name={c.name} color={c.color} image={c.image} /><span className="ct-cb">{picked.has(c.id) && <Icon name="check" size={13} />}</span></span>
                    <div className="ct-row-tx"><b>{c.name}</b><span>{c.company ? c.company + ' · ' : ''}{c.email}</span></div>
                    {c.fav && <Icon name="star-fill" size={14} style={{ color: '#e8b23a' }} />}
                  </div>
                ))}
              </div>
            )) : (
              <div className="ct-empty">
                {q ? <React.Fragment>Aucun contact pour « {q} ».<button className="btn-soft" onClick={() => setForm({ name: q.includes('@') ? '' : q, email: q.includes('@') ? q : '' })}><Icon name="plus" size={14} /><span>{'Créer « ' + q + ' »'}</span></button></React.Fragment> : 'Aucun contact dans ce filtre.'}
              </div>
            )}
          </div>
        </div>

        <div className="ct-detail scroll">
          {tab === 'contacts' && sel ? (
            <div className="ct-detail-inner fade-in" key={sel.id}>
              <button className="icon-btn ct-back" onClick={() => setSelId(null)}><Icon name="chevLeft" size={19} /> Contacts</button>
              <div className="ct-hero">
                <span className="ctg-color ct-av">
                  <button className="ctg-iconbtn round" onClick={() => setCPalette((p) => !p)} title="Personnaliser l’avatar"><Avatar name={sel.name} color={sel.color} image={sel.image} size="lg" /><span className="ctg-colorbadge" style={{ background: sel.color }}><Icon name="draft" size={11} /></span></button>
                  {cPalette && <IconCustomizer what="du contact" color={sel.color} image={sel.image} onColor={(c) => patchContact(sel.id, { color: c })} onImage={(u) => patchContact(sel.id, { image: u || undefined })} onClose={() => setCPalette(false)} onToast={onToast} />}
                </span>
                <div className="ct-hero-tx">
                  <h1>{sel.name}</h1>
                  {(sel.role || sel.company) && <p>{[sel.role, sel.company].filter(Boolean).join(' · ')}</p>}
                </div>
              </div>
              <div className="ct-actions">
                <button className="btn-primary" onClick={() => onCompose(toStr([sel]))}><Icon name="compose" size={16} /> Écrire</button>
                <button className={'icon-btn ghost-line' + (sel.fav ? ' act-star' : '')} onClick={() => toggleFav(sel.id)} title={sel.fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}><Icon name={sel.fav ? 'star-fill' : 'star'} size={17} /></button>
                <button className="icon-btn ghost-line" onClick={() => setForm(sel)} title="Modifier"><Icon name="draft" size={17} /></button>
                <button className="icon-btn ghost-line act-danger" onClick={() => setConfirmDel(sel)} title="Supprimer"><Icon name="trash2" size={17} /></button>
              </div>
              <div className="set-card">
                <div className="set-card-h">Coordonnées</div>
                <div className="set-card-body">
                  <div className="ct-field"><Icon name="mail" size={17} /><div><small>E-mail</small><b>{sel.email}</b></div><button className="icon-btn sm" onClick={() => copy(sel.email, 'E-mail')} title="Copier"><Icon name="link" size={15} /></button></div>
                  {sel.phone && <div className="ct-field"><Icon name="phone" size={17} /><div><small>Téléphone</small><b>{sel.phone}</b></div><button className="icon-btn sm" onClick={() => copy(sel.phone, 'Numéro')} title="Copier"><Icon name="link" size={15} /></button></div>}
                  {sel.company && <div className="ct-field"><Icon name="building" size={17} /><div><small>Entreprise</small><b>{sel.company}{sel.role ? ' — ' + sel.role : ''}</b></div></div>}
                  {sel.address && <div className="ct-field"><Icon name="mapPin" size={17} /><div><small>Adresse</small><b>{sel.address}</b></div></div>}
                  {!sel.phone && !sel.company && !sel.address && <button className="ct-complete" onClick={() => setForm(sel)}><Icon name="plus" size={15} /> Ajouter un téléphone, une entreprise…</button>}
                </div>
              </div>
              {(() => {
                const mine = groups.filter((g) => sel.groups.includes(g.id)).sort(byName);
                const others = groups.filter((g) => !sel.groups.includes(g.id)).sort(byName);
                return (
                  <div className="set-card ct-gcard">
                    <div className="set-card-h ct-card-h"><span>Groupes {mine.length > 0 && <span className="ct-h-n">{mine.length}</span>}</span>
                      {others.length > 0 && (
                        <span className="ct-tool">
                          <button className="ct-link" onClick={() => setMenu(menu === 'cgroup' ? null : 'cgroup')}><Icon name="plus" size={14} /> Ajouter</button>
                          {menu === 'cgroup' && (
                            <CtMenu onClose={() => setMenu(null)}>
                              <div className="ph">Ajouter à un groupe</div>
                              {others.map((g) => <CtOpt key={g.id} dot={g.color} label={g.name} n={countOf(g.id)} onClick={() => { setMember(sel.id, g.id, true); setMenu(null); onToast(sel.name + ' ajouté à « ' + g.name + ' »'); }} />)}
                            </CtMenu>
                          )}
                        </span>
                      )}
                    </div>
                    <div className="set-card-body">
                      {mine.length ? mine.map((g) => (
                        <div className="ct-member" key={g.id}>
                          <button className="ct-member-main" onClick={() => { setTab('groups'); setGq(''); setGFilter('all'); setSelGid(g.id); }}>
                            <GroupIcon group={g} size={15} />
                            <span className="ct-row-tx"><b>{g.name}</b></span>
                            <span className="ct-nbadge" title={countOf(g.id) + ' membres'}>{countOf(g.id)}</span>
                          </button>
                          <button className="icon-btn sm" onClick={() => { setMember(sel.id, g.id, false); onToast(sel.name + ' retiré de « ' + g.name + ' »', { action: { label: 'Annuler', onClick: () => setMember(sel.id, g.id, true) } }); }} title="Retirer de ce groupe"><Icon name="x" size={15} /></button>
                        </div>
                      )) : <div className="ct-empty sm">Ce contact n’appartient à aucun groupe.</div>}
                    </div>
                  </div>
                );
              })()}
              {sel.notes && (
                <div className="set-card">
                  <div className="set-card-h">Notes</div>
                  <p className="ct-notes">{sel.notes}</p>
                </div>
              )}
              <div className="set-card">
                <div className="set-card-h">Conversations récentes {selConv.length > 0 && <span className="ct-h-n">{selConv.length}</span>}</div>
                <div className="set-card-body">
                  {selConv.length ? selConv.slice(0, 5).map((t) => (
                    <button className="ct-conv" key={t.id} onClick={() => onOpenThread(t)}>
                      <span className={'ct-conv-dot' + (t.unread ? ' on' : '')}></span>
                      <span className="ct-conv-tx"><b>{t.subject}</b><span>{t.preview}</span></span>
                      <span className="ct-conv-time">{t.messages[t.messages.length - 1].time}</span>
                    </button>
                  )) : <div className="ct-empty sm">Aucun échange avec ce contact.</div>}
                </div>
              </div>
            </div>
          ) : tab === 'groups' && selG ? (
            <div className="ct-detail-inner ctg-fill fade-in" key={selG.id}>
              <button className="icon-btn ct-back" onClick={() => setSelGid(null)}><Icon name="chevLeft" size={19} /> Groupes</button>
              <div className="ct-hero">
                <span className="ctg-color">
                  <button className="ctg-iconbtn" onClick={() => setPalette((p) => !p)} title="Personnaliser l’icône"><GroupIcon group={selG} size={28} xl /><span className="ctg-colorbadge" style={{ background: selG.color }}><Icon name="draft" size={11} /></span></button>
                  {palette && <IconCustomizer what="du groupe" color={selG.color} image={selG.image} onColor={(c) => recolorGroup(selG.id, c)} onImage={(u) => setGroupImage(selG.id, u)} onClose={() => setPalette(false)} onToast={onToast} />}
                </span>
                <div className="ct-hero-tx grow">
                  <GroupName key={selG.id} group={selG} groups={groups} autoFocus={renameFocus === selG.id} onDone={() => setRenameFocus(null)} onRename={(n) => { renameGroup(selG.id, n); onToast('Groupe renommé'); }} />
                  <p>{members.length ? members.length + ' contact' + (members.length > 1 ? 's' : '') : 'Aucun membre'}</p>
                </div>
              </div>
              <div className="ct-actions">
                <button className="btn-primary" disabled={!members.length} onClick={() => onCompose(toStr(members))}><Icon name="compose" size={16} /> Écrire au groupe</button>
                                <button className="icon-btn ghost-line act-danger" onClick={() => setConfirmGDel(selG)} title="Supprimer le groupe"><Icon name="trash2" size={17} /></button>
              </div>
              <div className="set-card ctg-mcard">
                <div className="set-card-h ct-card-h"><span>Membres {members.length > 0 && <span className="ct-h-n">{members.length}</span>}</span>
                  {adding === null && <button className="ct-link" onClick={() => setAdding('')}><Icon name="plus" size={14} /> Ajouter</button>}
                </div>
                {adding !== null && (() => {
                  const nq = ctNorm(adding.trim());
                  const pool = contacts.filter((c) => !c.groups.includes(selG.id) && (!nq || ctNorm(c.name + ' ' + c.email + ' ' + c.company).includes(nq))).sort(byName);
                  return (
                    <div className="ctg-picker">
                      <div className="ct-search"><Icon name="search" size={15} /><input autoFocus value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="Ajouter un contact au groupe…" /><button className="icon-btn sm" onClick={() => setAdding(null)} title="Fermer"><Icon name="x" size={14} /></button></div>
                      <div className="ctg-pool">
                        {pool.length ? pool.slice(0, 8).map((c) => (
                          <button key={c.id} className="ct-row" onClick={() => { setMember(c.id, selG.id, true); onToast(c.name + ' ajouté à « ' + selG.name + ' »'); }}>
                            <Avatar name={c.name} color={c.color} image={c.image} size="sm" />
                            <div className="ct-row-tx"><b>{c.name}</b><span>{c.email}</span></div>
                            <Icon name="plus" size={15} style={{ color: 'var(--accent)' }} />
                          </button>
                        )) : <div className="ct-empty sm">{contacts.length === members.length ? 'Tous vos contacts sont déjà dans ce groupe.' : 'Aucun contact trouvé.'}</div>}
                      </div>
                    </div>
                  );
                })()}
                {members.length > 10 && (
                  <div className="ct-mfilter"><div className="ct-search"><Icon name="search" size={14} /><input value={mq} onChange={(e) => setMq(e.target.value)} placeholder={members.length > 1 ? 'Rechercher parmi les ' + members.length + ' membres…' : 'Rechercher un membre…'} />{mq && <button className="icon-btn sm" onClick={() => setMq('')} title="Effacer"><Icon name="x" size={13} /></button>}</div></div>
                )}
                <div className="set-card-body ct-members scroll">
                  {members.length > 0 && !!mq.trim() && !members.some((c) => ctNorm(c.name + ' ' + c.email + ' ' + c.company).includes(ctNorm(mq.trim()))) && <div className="ct-empty sm">Aucun membre ne correspond.</div>}
                  {members.length ? members.filter((c) => !mq.trim() || ctNorm(c.name + ' ' + c.email + ' ' + c.company).includes(ctNorm(mq.trim()))).map((c) => (
                    <div className="ct-member" key={c.id}>
                      <button className="ct-member-main" onClick={() => revealContact(c.id)}>
                        <Avatar name={c.name} color={c.color} image={c.image} size="sm" />
                        <span className="ct-row-tx"><b>{c.name}</b><span>{c.company ? c.company + ' · ' : ''}{c.email}</span></span>
                      </button>
                      <button className="icon-btn sm" onClick={() => { setMember(c.id, selG.id, false); onToast(c.name + ' retiré du groupe', { action: { label: 'Annuler', onClick: () => setMember(c.id, selG.id, true) } }); }} title="Retirer du groupe"><Icon name="x" size={15} /></button>
                    </div>
                  )) : adding === null && <button className="ct-complete" onClick={() => setAdding('')}><Icon name="plus" size={15} /> Ajouter des contacts à ce groupe</button>}
                </div>
              </div>
            </div>
          ) : (
            <div className="empty">
              <div>
                <div className="glyph"><Icon name={tab === 'groups' ? 'tag' : 'users'} size={28} /></div>
                <h3>{tab === 'groups' ? 'Sélectionnez un groupe' : 'Sélectionnez un contact'}</h3>
                <p>{tab === 'groups' ? 'Gérez ses membres, son nom et sa couleur.' : 'Consultez ses coordonnées et vos derniers échanges.'}</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {form && <ContactForm initial={form} existing={contacts} groups={groups} onCreateGroup={(n) => createGroup(n)} onCancel={() => setForm(null)} onSave={save} />}
      {confirmDel && (
        <div className="modal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) setConfirmDel(null); }}>
          <div className="modal" role="dialog" aria-modal="true">
            <div className="modal-ic"><Icon name="trash2" size={20} /></div>
            <div className="modal-t">Supprimer ce contact ?</div>
            <div className="modal-who"><Avatar name={confirmDel.name} color={confirmDel.color} image={confirmDel.image} size="sm" /><div className="ct-row-tx"><b>{confirmDel.name}</b><span>{confirmDel.email}</span></div></div>
            <p className="modal-d">La fiche sera retirée du carnet. Vos conversations avec cette personne restent intactes.</p>
            <div className="modal-actions">
              <button className="btn-soft" onClick={() => setConfirmDel(null)}>Annuler</button>
              <button className="btn-danger" onClick={() => remove(confirmDel)}>Supprimer</button>
            </div>
          </div>
        </div>
      )}
      {confirmBulk && (
        <div className="modal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) setConfirmBulk(false); }}>
          <div className="modal" role="dialog" aria-modal="true">
            <div className="modal-ic"><Icon name="trash2" size={20} /></div>
            <div className="modal-t">Supprimer {picked.size} contact{picked.size > 1 ? 's' : ''} ?</div>
            <div className="ct-bulk-who">{contacts.filter((c) => picked.has(c.id)).slice(0, 6).map((c) => <Avatar key={c.id} name={c.name} color={c.color} size="sm" />)}{picked.size > 6 && <span>+{picked.size - 6}</span>}</div>
            <p className="modal-d">Les fiches seront retirées du carnet et de leurs groupes. Vos conversations restent intactes.</p>
            <div className="modal-actions">
              <button className="btn-soft" onClick={() => setConfirmBulk(false)}>Annuler</button>
              <button className="btn-danger" onClick={bulkDelete}>Supprimer</button>
            </div>
          </div>
        </div>
      )}
      {confirmGDel && (
        <div className="modal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) setConfirmGDel(null); }}>
          <div className="modal" role="dialog" aria-modal="true">
            <div className="modal-ic"><Icon name="trash2" size={20} /></div>
            <div className="modal-t">Supprimer le groupe « {confirmGDel.name} » ?</div>
            <p className="modal-d">Les {countOf(confirmGDel.id)} contact(s) du groupe sont conservés ; seul leur rattachement au groupe disparaît.</p>
            <div className="modal-actions">
              <button className="btn-soft" onClick={() => setConfirmGDel(null)}>Annuler</button>
              <button className="btn-danger" onClick={() => deleteGroup(confirmGDel)}>Supprimer</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

/* nom de groupe éditable en place */
function GroupName({ group, groups, autoFocus, onDone, onRename }) {
  const [v, setV] = React.useState(group.name);
  const ref = React.useRef(null);
  React.useEffect(() => { if (autoFocus && ref.current) { ref.current.focus(); ref.current.select(); onDone(); } }, []);
  React.useEffect(() => { setV(group.name); }, [group.name]);
  const dup = groups.some((g) => g.id !== group.id && ctNorm(g.name) === ctNorm(v.trim()));
  const commit = () => { const n = v.trim(); if (!n || dup) { setV(group.name); return; } if (n !== group.name) onRename(n); };
  return (
    <React.Fragment>
      <div className="ctg-titlerow">
        <span className="ctg-tw">
          <span className="ctg-title ctg-mirror" aria-hidden="true">{v || ' '}</span>
          <input ref={ref} size={1} className={'ctg-title' + (dup ? ' bad' : '')} value={v} onChange={(e) => setV(e.target.value)} onBlur={commit}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setV(group.name); e.currentTarget.blur(); } }} aria-label="Nom du groupe" />
        </span>
        <button className="icon-btn sm ctg-edit" onMouseDown={(e) => e.preventDefault()} onClick={() => { if (ref.current) { ref.current.focus(); ref.current.select(); } }} title="Renommer le groupe"><Icon name="draft" size={16} /></button>
      </div>
      {dup && <em className="ctg-err">Un groupe porte déjà ce nom.</em>}
    </React.Fragment>
  );
}

Object.assign(window, { ContactsView, CT_SEED, CT_GROUPS });
