// Routeur maison (spec §7.1) : routes de l'application sur history.pushState / popstate.
import { useMemo, useSyncExternalStore } from 'react';
import type { AgendaView } from './agendaDates';

export const FOLDERS = ['inbox', 'starred', 'sent', 'drafts', 'archive', 'junk', 'trash'] as const;
export type Folder = (typeof FOLDERS)[number];
export type Route =
  | { name: 'folder'; folder: Folder; threadId?: string }
  | { name: 'label'; id: string; threadId?: string }
  | { name: 'search'; q: string; threadId?: string }
  | { name: 'settings'; section: string }
  | { name: 'help' }
  | { name: 'contacts'; tab: 'contacts' | 'groups'; id?: string }
  | { name: 'agenda'; view?: AgendaView; date?: string; event?: string };

const VIEWS: readonly string[] = ['month', 'week', 'list'] satisfies AgendaView[];

const isFolder = (s: string): s is Folder => (FOLDERS as readonly string[]).includes(s);
const safeDec = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
const dec = (s: string | undefined) => (s ? safeDec(s) : undefined);
const clean = <T extends object>(r: T): T => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined)) as T;

export function parseRoute(pathname: string, search = ''): Route {
  const [a, b, c] = pathname.split('/').filter(Boolean);
  if (a === 'mail' && b && isFolder(b)) return clean({ name: 'folder', folder: b, threadId: dec(c) });
  if (a === 'label' && b) return clean({ name: 'label', id: safeDec(b), threadId: dec(c) });
  if (a === 'search') {
    const p = new URLSearchParams(search);
    return clean({ name: 'search', q: p.get('q') ?? '', threadId: p.get('thread') ?? undefined });
  }
  if (a === 'settings') return { name: 'settings', section: dec(b) ?? 'profile' };
  if (a === 'help') return { name: 'help' };
  if (a === 'contacts') return b === 'groups' ? clean({ name: 'contacts', tab: 'groups', id: dec(c) }) : clean({ name: 'contacts', tab: 'contacts', id: dec(b) });
  if (a === 'agenda') {
    const view = b && VIEWS.includes(b) ? (b as AgendaView) : undefined;
    const date = view && c && /^\d{4}-\d{2}-\d{2}$/.test(c) ? c : undefined;
    return clean({ name: 'agenda', view, date, event: new URLSearchParams(search).get('event') ?? undefined });
  }
  return { name: 'folder', folder: 'inbox' };
}

export function formatRoute(r: Route): string {
  const enc = encodeURIComponent;
  const thread = (id?: string) => (id ? '/' + enc(id) : '');
  switch (r.name) {
    case 'folder':
      return `/mail/${r.folder}${thread(r.threadId)}`;
    case 'label':
      return `/label/${enc(r.id)}${thread(r.threadId)}`;
    case 'search': {
      const p = new URLSearchParams({ q: r.q });
      if (r.threadId) p.set('thread', r.threadId);
      return `/search?${p}`;
    }
    case 'settings':
      return `/settings/${enc(r.section)}`;
    case 'help':
      return '/help';
    case 'contacts':
      return `/contacts${r.tab === 'groups' ? '/groups' : ''}${thread(r.id)}`;
    case 'agenda':
      return `/agenda${r.view ? `/${r.view}${r.date ? `/${r.date}` : ''}` : ''}${r.event ? `?${new URLSearchParams({ event: r.event })}` : ''}`;
  }
}

export function withThread(r: Route, threadId: string | undefined): Route {
  if (r.name !== 'folder' && r.name !== 'label' && r.name !== 'search') return r;
  return clean({ ...r, threadId });
}

// Ctrl/Cmd+clic ou clic molette : la vue s'ouvre dans un nouvel onglet (chaque vue a son URL). Vrai si c'est le cas.
export function newTab(e: { ctrlKey: boolean; metaKey: boolean; button: number; preventDefault(): void }, r: Route): boolean {
  if (!(e.ctrlKey || e.metaKey || e.button === 1)) return false;
  e.preventDefault();
  // Sans 'noopener' : l'onglet reçoit une copie de sessionStorage, donc le même compte actif (boîte partagée).
  const w = window.open(formatRoute(r), '_blank');
  if (w) w.opener = null;
  return true;
}

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const href = () => location.pathname + location.search;

function subscribe(l: () => void) {
  listeners.add(l);
  if (listeners.size === 1) window.addEventListener('popstate', emit);
  return () => {
    listeners.delete(l);
    if (listeners.size === 0) window.removeEventListener('popstate', emit);
  };
}

export function navigate(r: Route, opts: { replace?: boolean; state?: unknown } = {}) {
  const url = formatRoute(r);
  if (url === href()) return;
  history[opts.replace ? 'replaceState' : 'pushState'](opts.state ?? null, '', url);
  emit();
}

export function useRoute(): Route {
  const h = useSyncExternalStore(subscribe, href);
  return useMemo(() => {
    const u = new URL(h, location.origin);
    return parseRoute(u.pathname, u.search);
  }, [h]);
}
