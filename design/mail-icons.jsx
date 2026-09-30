/* ============================================================
   Icônes (line, stroke 1.7) + helpers — webmail
   Exporté sur window: Icon, Avatar, Tag, initialsOf, hashColor
   ============================================================ */

const ICON_PATHS = {
  inbox: '<path d="M3 13l2.5-7.5A2 2 0 0 1 7.4 4h9.2a2 2 0 0 1 1.9 1.5L21 13M3 13v5a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5M3 13h5l1.5 2.5h5L16 13h5"/>',
  star: '<path d="M12 3.5l2.6 5.3 5.9.86-4.25 4.14 1 5.86L12 17.1 6.75 19.7l1-5.86L3.5 9.66l5.9-.86z"/>',
  'star-fill': '<path d="M12 3.5l2.6 5.3 5.9.86-4.25 4.14 1 5.86L12 17.1 6.75 19.7l1-5.86L3.5 9.66l5.9-.86z" fill="currentColor" stroke="none"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  send: '<path d="M21 4L3 11l6.5 2.5M21 4l-7 16-3.5-9M21 4L10.5 13.5"/>',
  draft: '<path d="M12 20h7M4 20h2.5l9.4-9.4a1.8 1.8 0 0 0 0-2.5l-1-1a1.8 1.8 0 0 0-2.5 0L3 16.5V20z"/>',
  archive: '<rect x="3.5" y="5" width="17" height="4" rx="1"/><path d="M5 9v8.5A1.5 1.5 0 0 0 6.5 19h11A1.5 1.5 0 0 0 19 17.5V9M9.5 13h5"/>',
  spam: '<path d="M12 3.5l8.5 4.5v4c0 4.7-3.4 7.7-8.5 9-5.1-1.3-8.5-4.3-8.5-9V8z"/><path d="M12 8.5v4M12 15.5v.01"/>',
  trash: '<path d="M4 7h16M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M6 7l1 12a1.5 1.5 0 0 0 1.5 1.4h7A1.5 1.5 0 0 0 17 19L18 7"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-3.8-3.8"/>',
  compose: '<path d="M4 20h7M13.5 6.5l3 3M5 16.5l9.5-9.5a1.9 1.9 0 0 1 2.7 0l.8.8a1.9 1.9 0 0 1 0 2.7L8.5 20H5z"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17M8 3.5v3.5M16 3.5v3.5"/>',
  tag: '<path d="M3.5 12.5l8-8H19a1.5 1.5 0 0 1 1.5 1.5v7.5l-8 8a1.5 1.5 0 0 1-2.1 0l-6.9-6.9a1.5 1.5 0 0 1 0-2.1z"/><circle cx="15.5" cy="8.5" r="1.4" fill="currentColor" stroke="none"/>',
  sparkle: '<path d="M12 3l1.8 4.7L18.5 9.5 13.8 11.3 12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M18.5 14l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7z"/>',
  reply: '<path d="M9 7L4 12l5 5M4 12h9a6 6 0 0 1 6 6v1"/>',
  replyAll: '<path d="M8 7l-5 5 5 5M3 12h2M11 7L6 12l5 5M6 12h8a5.5 5.5 0 0 1 5.5 5.5V19"/>',
  forward: '<path d="M15 7l5 5-5 5M20 12h-9a6 6 0 0 0-6 6v1"/>',
  paperclip: '<path d="M18 8.5l-7.6 7.6a3 3 0 0 1-4.2-4.2l8-8a4.2 4.2 0 0 1 6 6l-8 8"/>',
  more: '<circle cx="6" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
  moreV: '<circle cx="12" cy="6" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="18" r="1.4" fill="currentColor" stroke="none"/>',
  chevDown: '<path d="M6 9l6 6 6-6"/>',
  chevUp: '<path d="M6 15l6-6 6 6"/>',
  minimize: '<path d="M6 15h12"/>',
  expand: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  shrink: '<path d="M9 4v5H4M15 4v5h5M15 20v-5h5M9 20v-5H4"/>',
  chevLeft: '<path d="M15 5l-7 7 7 7"/>',
  chevRight: '<path d="M9 5l7 7-7 7"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  trash2: '<path d="M4 7h16M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M6 7l1 12a1.5 1.5 0 0 0 1.5 1.4h7A1.5 1.5 0 0 0 17 19L18 7"/>',
  settings: '<circle cx="12" cy="12" r="3.1"/><path d="M19.5 13.4a7.8 7.8 0 0 0 .07-1.4 7.8 7.8 0 0 0-.07-1.4l1.8-1.4-1.8-3.1-2.2.9a7.6 7.6 0 0 0-2.4-1.4L14.4 2h-4.8l-.4 2.6a7.6 7.6 0 0 0-2.4 1.4l-2.2-.9-1.8 3.1 1.8 1.4a7.8 7.8 0 0 0 0 2.8l-1.8 1.4 1.8 3.1 2.2-.9a7.6 7.6 0 0 0 2.4 1.4l.4 2.6h4.8l.4-2.6a7.6 7.6 0 0 0 2.4-1.4l2.2.9 1.8-3.1z"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14-4M4 5v3.5h3.5M4 13a8 8 0 0 0 14 4M20 19v-3.5h-3.5"/>',
  mailOpen: '<path d="M3 9.5l9-5.5 9 5.5M3 9.5V18a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9.5M3 9.5l9 5.5 9-5.5"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 7l8.5 6 8.5-6"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M10.6 5.6A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.6 3.4M6.6 6.6C3.9 8.3 2.5 12 2.5 12S6 18.5 12 18.5a9 9 0 0 0 5.4-1.9M9.9 9.9a3 3 0 0 0 4.2 4.2M4 4l16 16"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
  alert: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.8v5M12 16.2v.1"/>',
  importExport: '<path d="M8 20V5M8 5L4.5 8.5M8 5l3.5 3.5M16 4v15M16 19l-3.5-3.5M16 19l3.5-3.5"/>',
  upload: '<path d="M12 16V5M7 9l5-5 5 5M5 20h14"/>',
  users: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19.5a6 6 0 0 1 12 0M15.5 5.6a3.2 3.2 0 0 1 0 5.8M17.5 14.2a6 6 0 0 1 3.5 5.3"/>',
  phone: '<path d="M5 4h3.5l1.5 4-2 1.5a11 11 0 0 0 6.5 6.5l1.5-2 4 1.5V19a1.5 1.5 0 0 1-1.5 1.5A16 16 0 0 1 3.5 5.5 1.5 1.5 0 0 1 5 4z"/>',
  building: '<rect x="5" y="3.5" width="14" height="17" rx="1.5"/><path d="M9 7.5h2M13 7.5h2M9 11h2M13 11h2M9 14.5h2M13 14.5h2M10.5 20.5v-2.5h3v2.5"/>',
  mapPin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5a7 7 0 0 1 14 0"/>',
  pin: '<path d="M12 13v7M9 4h6l-1 5 3 2.5H7L10 9z"/>',
  pinOff: '<path d="M12 13v7M9 4h6l-1 5 3 2.5H7L10 9z"/><path d="M4 4l16 16"/>',
  print: '<path d="M7 9V4h10v5M7 17H5a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 5 9h14a1.5 1.5 0 0 1 1.5 1.5v5A1.5 1.5 0 0 1 19 17h-2"/><rect x="7" y="14" width="10" height="6" rx="1"/>',
  bellOff: '<path d="M9.5 19.5a2.5 2.5 0 0 0 5 0M6 16.5h11.5M8.2 5.6A5.5 5.5 0 0 1 17.5 9.5c0 3.5 1.5 5 1.5 5M6.5 9.5c0 3.5-1.5 7-1.5 7M4 4l16 16"/>',
  code: '<path d="M9 7l-5 5 5 5M15 7l5 5-5 5"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>',
  ban: '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  flag: '<path d="M6 21V4M6 4h11l-2 3.5L17 11H6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5 5l1.8 1.8M17.2 17.2L19 19M19 5l-1.8 1.8M6.8 17.2L5 19"/>',
  history: '<path d="M3.8 12a8.2 8.2 0 1 1 2.4 5.8"/><path d="M3.5 8.5v3.5H7"/><path d="M12 8v4.2l3 1.8"/>',
  sortDesc: '<path d="M7 4v15M7 19l-3-3.2M7 19l3-3.2M12.5 6h8M12.5 11h6M12.5 16h3.5"/>',
  sortAsc: '<path d="M7 20V5M7 5L4 8.2M7 5l3 3.2M12.5 6h3.5M12.5 11h6M12.5 16h8"/>',
  bell: '<path d="M18 9a6 6 0 0 0-12 0c0 5-2 6.5-2 6.5h16S18 14 18 9zM10 19a2 2 0 0 0 4 0"/>',
  moon: '<path d="M20 14.2A8.2 8.2 0 0 1 9.8 4 8.2 8.2 0 1 0 20 14.2z"/>',
  logout: '<path d="M15 5.5V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-.5M10 12h11M21 12l-3.5-3.5M21 12l-3.5 3.5"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.4a2.4 2.4 0 0 1 4.6.9c0 1.6-2.2 2-2.2 3.4M12 17.2v.01"/>',
  book: '<path d="M12 6.5C10.5 5 8.5 4.3 4.5 4.3v13C8.5 17.3 10.5 18 12 19.5M12 6.5C13.5 5 15.5 4.3 19.5 4.3v13C15.5 17.3 13.5 18 12 19.5M12 6.5v13"/>',
  bold: '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h6.8a3.5 3.5 0 0 1 0 7H7z"/>',
  italic: '<path d="M10 5h7M7 19h7M14.5 5l-5 14"/>',
  underline: '<path d="M7 4v6a5 5 0 0 0 10 0V4M5 20h14"/>',
  strike: '<path d="M5 12h14M8 7.5A3.5 3 0 0 1 11.5 5h2A3.2 3 0 0 1 17 7.6M16 15a3.4 3 0 0 1-3.5 3h-1.8A3.6 3 0 0 1 7 15.2"/>',
  listBullet: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="4.5" cy="18" r="1.3" fill="currentColor" stroke="none"/>',
  listNumber: '<path d="M10 6h10M10 12h10M10 18h10M4 5.5h1.3V9M3.8 15.2a1 1 0 0 1 1.8.6c0 .7-1.8 1.4-1.8 2.2H6"/>',
  link: '<path d="M10 13.5a3.5 3.5 0 0 0 5 0l2.5-2.5a3.5 3.5 0 0 0-5-5L11 7.5M14 10.5a3.5 3.5 0 0 0-5 0L6.5 13a3.5 3.5 0 0 0 5 5L13 16.5"/>',
  image: '<rect x="3.5" y="5" width="17" height="14" rx="2.2"/><circle cx="8.5" cy="10" r="1.6"/><path d="M5 17l4.5-4.5 3 3 3-3L19 16"/>',
  smile: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14.5a4 4 0 0 0 7 0"/><circle cx="9" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="10" r="1" fill="currentColor" stroke="none"/>',
  signature: '<path d="M3 17.5c2.5 0 3-9 4.5-9s.5 7 2 7 1.5-4.5 3-4.5 1 2.5 2.2 2.5c1.3 0 1.8-1.3 3.3-1.3M3 20.5h18"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a6 6 0 0 1 0 12H8"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a6 6 0 0 0 0 12H16"/>',
  textColor: '<path d="M5.5 16l4-10 4 10M7 12.5h5"/><rect x="4" y="19.2" width="16" height="2.6" rx="1.2" fill="currentColor" stroke="none"/>',
  alignLeft: '<path d="M4 6h16M4 10.5h10M4 15h16M4 19.5h10"/>',
  alignCenter: '<path d="M4 6h16M7 10.5h10M4 15h16M7 19.5h10"/>',
  alignRight: '<path d="M4 6h16M10 10.5h10M4 15h16M10 19.5h10"/>',
  indent: '<path d="M4 6h16M11 10.5h9M11 15h9M4 19.5h16M4 9.5l3 2.5-3 2.5z" />',
  outdent: '<path d="M4 6h16M11 10.5h9M11 15h9M4 19.5h16M7 9.5l-3 2.5 3 2.5z" />',
};

function Icon({ name, size = 18, className = '', style }) {
  const path = ICON_PATHS[name] || '';
  return (
    <svg
      className={'ico ' + className}
      width={size} height={size} viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round"
      style={style} aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: path }}
    />
  );
}

function initialsOf(name) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function Avatar({ name, color, size = 'md', square = false, image }) {
  const cls = 'avatar' + (size === 'sm' ? ' sm' : size === 'lg' ? ' lg' : '') + (square ? ' sq' : '') + (image ? ' img' : '');
  return (
    <div className={cls} style={image ? { backgroundColor: color || '#888', backgroundImage: 'url(' + image + ')' } : { background: color || '#888' }} title={name}>
      {image ? null : initialsOf(name)}
    </div>
  );
}

function Tag({ label, onRemove }) {
  if (!label) return null;
  return (
    <span className={'tag' + (onRemove ? ' removable' : '')} style={{ '--tag-fg': label.color, '--tag-bg': `color-mix(in oklab, ${label.color} 11%, var(--surface))` }}>
      <span className="tdot"></span>{label.name}
      {onRemove && (
        <button className="tag-x" title={'Retirer « ' + label.name + ' »'} onClick={(e) => { e.stopPropagation(); onRemove(label.id); }}>
          <Icon name="x" size={11} />
        </button>
      )}
    </span>
  );
}

Object.assign(window, { Icon, Avatar, Tag, initialsOf });
