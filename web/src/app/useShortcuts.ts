// Raccourcis clavier du design (spec §7.5) : inactifs dans un champ, avec un modificateur ou sous une modale.
import { useEffect, useRef } from 'react';
import type { Folder } from './route';

export interface Shortcuts {
  search(): void;
  escape(): void;
  go(folder: Folder): void;
  step(dir: 1 | -1): void;
  close(): void;
  archive(): void;
  trash(): void;
  star(): void;
  select(): void;
  compose(): void;
  help(): void;
}

const GO: Record<string, Folder> = { i: 'inbox', f: 'starred', e: 'sent', b: 'drafts', a: 'archive', j: 'junk', c: 'trash' };

export function useShortcuts(handlers: Shortcuts) {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    let awaitingG = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const inField = () => {
      const el = document.activeElement as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
    };
    const onKey = (e: KeyboardEvent) => {
      const k = ref.current;
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        awaitingG = false;
        k.escape();
        return;
      }
      // AltGr (# sur AZERTY Windows) est signalé comme Ctrl+Alt : ce n'est pas un modificateur de raccourci.
      const modifier = e.metaKey || ((e.ctrlKey || e.altKey) && !e.getModifierState('AltGraph'));
      // Menus et fenêtres sans aria-modal : leurs touches restent à eux.
      const inPopup = !!document.activeElement?.closest('.popover, .user-menu, .composer');
      if (e.repeat || inField() || inPopup || modifier || document.querySelector('[aria-modal="true"]')) return;
      if (awaitingG) {
        awaitingG = false;
        clearTimeout(timer);
        const f = GO[e.key.toLowerCase()];
        if (f) {
          e.preventDefault();
          k.go(f);
        }
        return;
      }
      const run = (f: () => void) => {
        e.preventDefault();
        f();
      };
      switch (e.key) {
        case '/':
          return run(k.search);
        case 'g':
        case 'G':
          awaitingG = true;
          clearTimeout(timer);
          timer = setTimeout(() => (awaitingG = false), 1200);
          return;
        case 'j':
        case 'J':
          return run(() => k.step(1));
        case 'k':
        case 'K':
          return run(() => k.step(-1));
        case 'u':
        case 'U':
          return run(k.close);
        case 'e':
        case 'E':
          return run(k.archive);
        case '#':
          return run(k.trash);
        case 's':
        case 'S':
          return run(k.star);
        case 'c':
        case 'C':
          return run(k.compose);
        case 'x':
        case 'X':
          return run(k.select);
        case '?':
          return run(k.help);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      clearTimeout(timer);
    };
  }, []);
}
