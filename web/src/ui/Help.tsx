// Aide et raccourcis (portage de design/mail-help.jsx) : raccourcis réellement câblés, gestes tactiles, version.
// Retirés : liens « Centre d'aide », « Support », « Nouveautés » (pas de service derrière ; aucune ressource externe).
import { Fragment, useEffect, useRef, useState } from 'react';
import { t } from '../strings';
import { Icon } from './icons';

// combo : touches l'une après l'autre ; alt : l'une ou l'autre ; sinon ensemble.
function Keys({ keys, combo, alt }: { keys: string[]; combo?: boolean; alt?: boolean }) {
  return (
    <span className="kr-keys">
      {keys.map((k, i) => (
        <Fragment key={i}>
          {i > 0 && (combo ? <span className="kr-then">{t.help.then}</span> : <span className="kr-plus">{alt ? '/' : '+'}</span>)}
          <kbd className="kc">{k}</kbd>
        </Fragment>
      ))}
    </span>
  );
}

// Filtre sur la description, les touches et, pour les gestes, le titre (sans tenir compte des accents ni de la casse).
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export function filterHelp(q: string) {
  const query = fold(q.trim());
  const match = (...parts: string[]) => !query || parts.some((p) => fold(p).includes(query));
  return {
    groups: t.help.groups.map((g) => ({ ...g, items: g.items.filter((it) => match(it.desc, it.keys.join(' '))) })).filter((g) => g.items.length > 0),
    gestures: t.help.gestureList.filter((g) => match(g.title, g.desc, t.help.gestures)),
  };
}

export function Help({ onClose, onOpenNav, onOpenFilters }: { onClose: () => void; onOpenNav: () => void; onOpenFilters: () => void }) {
  const [q, setQ] = useState('');
  // À l'ouverture, le focus va à la recherche (spec §7.5 : focus déplacé à l'ouverture d'une vue).
  const search = useRef<HTMLInputElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  // Tactile : le titre, pas la recherche (sinon le clavier virtuel s'ouvre à chaque ouverture de l'aide).
  useEffect(() => (window.matchMedia('(hover: none) and (pointer: coarse)').matches ? title : search).current?.focus(), []);
  const { groups, gestures } = filterHelp(q);
  return (
    <section className="help" aria-label={t.help.title}>
      <div className="set-top">
        <button type="button" className="icon-btn nav-toggle" aria-label={t.nav.menu} title={t.nav.menu} onClick={onOpenNav}>
          <Icon name="menu" size={20} />
        </button>
        <h2 ref={title} tabIndex={-1}>{t.help.title}</h2>
        <span className="set-top-sp" />
        <button type="button" className="icon-btn sm" aria-label={t.help.close} title={t.help.close} onClick={onClose}>
          <Icon name="x" size={18} />
        </button>
      </div>
      <div className="help-body scroll">
        <div className="help-inner fade-in">
          <div className="help-hero">
            <span className="hh-badge">
              <Icon name="help" size={26} />
            </span>
            <div>
              <p className="hh-title">{t.help.intro0}</p>
              <p>{t.help.intro}</p>
            </div>
          </div>
          <div className="help-search">
            <Icon name="search" size={16} />
            <input ref={search} value={q} aria-label={t.help.search} placeholder={t.help.search} onChange={(e) => setQ(e.target.value)} />
            {q && (
              <button type="button" className="icon-btn sm" aria-label={t.help.clear} title={t.help.clear} onClick={() => setQ('')}>
                <Icon name="x" size={14} />
              </button>
            )}
          </div>
          {!groups.length && !gestures.length && !fold(`${t.help.filters} ${t.help.filtersDesc}`).includes(fold(q.trim())) && (
            <div className="set-card" role="status">
              <div className="set-card-body">
                <div className="set-row">
                  <div className="set-row-k">
                    <div className="set-row-title">{t.help.none(q.trim())}</div>
                    <div className="set-row-desc">{t.help.noneHint}</div>
                  </div>
                </div>
              </div>
            </div>
          )}
          {groups.map((g) => (
            <div className="set-card" key={g.title}>
              <div className="set-card-h">{g.title}</div>
              <div className="kbd-list">
                {g.items.map((it) => (
                  <div className="kbd-row" key={it.desc}>
                    <span className="kr-desc">{it.desc}</span>
                    <Keys keys={it.keys} combo={g.combo} alt={it.alt} />
                  </div>
                ))}
              </div>
            </div>
          ))}
          {(!q.trim() || fold(`${t.help.filters} ${t.help.filtersDesc}`).includes(fold(q.trim()))) && (
            <div className="set-card">
              <div className="set-card-h">{t.help.filters}</div>
              <div className="set-card-body">
                <div className="set-row">
                  <div className="set-row-k">
                    <div className="set-row-desc">{t.help.filtersDesc}</div>
                  </div>
                  <button type="button" className="btn-soft" onClick={onOpenFilters}>{t.help.filtersOpen}</button>
                </div>
              </div>
            </div>
          )}
          {gestures.length > 0 && (
            <div className="set-card">
              <div className="set-card-h">{t.help.gestures}</div>
              <div className="set-card-body">
                {gestures.map((g) => (
                  <div className="help-gesture" key={g.title}>
                    <span className="hg-ic" style={{ background: g.bg }}>
                      <Icon name={g.icon} size={19} />
                    </span>
                    <div className="hg-tx">
                      <b>{g.title}</b>
                      <span>{g.desc}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {!q.trim() && <div className="help-foot">{t.help.version(__APP_VERSION__)}</div>}
        </div>
      </div>
    </section>
  );
}
