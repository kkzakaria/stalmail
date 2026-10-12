// Gestes tactiles (portage de design/mail-views.jsx : useSwipe) : glisser → action principale, glisser ← suppression, appui long → menu.
// onRight null : pas d'action principale dans ce dossier, la ligne ne glisse pas vers la droite.
import { useEffect, useRef, useState, type PointerEvent } from 'react';

export const SWIPE_TRIGGER = 84; // px à dépasser pour déclencher l'action

export function useSwipe({ enabled, onRight, onLeft, onLongPress }: { enabled: boolean; onRight: (() => void) | null; onLeft: () => void; onLongPress: (x: number, y: number) => void }) {
  const [dx, setDx] = useState(0);
  const [snap, setSnap] = useState(false);
  const st = useRef<{ id: number | null; x0: number; y0: number; dir: null | 'h' | 'v' | 'lp' }>({ id: null, x0: 0, y0: 0, dir: null });
  const dxRef = useRef(0);
  const lp = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const consumed = useRef(false); // le clic qui suit un geste ne doit pas ouvrir la conversation
  const set = (v: number) => {
    dxRef.current = v;
    setDx(v);
  };
  const clearLP = () => clearTimeout(lp.current);
  useEffect(() => clearLP, []);

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (!enabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const s = st.current;
    Object.assign(s, { id: e.pointerId, x0: e.clientX, y0: e.clientY, dir: null });
    consumed.current = false;
    setSnap(false);
    clearLP();
    lp.current = setTimeout(() => {
      if (s.dir !== null) return;
      s.dir = 'lp';
      consumed.current = true;
      navigator.vibrate?.(12);
      onLongPress(s.x0, s.y0);
    }, 460);
  };

  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const s = st.current;
    if (!enabled || s.id === null || e.pointerId !== s.id || s.dir === 'lp' || s.dir === 'v') return;
    const ax = e.clientX - s.x0;
    const ay = e.clientY - s.y0;
    if (s.dir === null) {
      if (Math.abs(ax) > 9 && Math.abs(ax) > Math.abs(ay)) {
        s.dir = 'h';
        clearLP();
        e.currentTarget.setPointerCapture?.(s.id);
      } else if (Math.abs(ay) > 9) {
        s.dir = 'v';
        clearLP();
        return;
      } else return;
    }
    const max = 150;
    const x = onRight ? ax : Math.min(0, ax);
    set(Math.abs(x) > max ? Math.sign(x) * (max + (Math.abs(x) - max) * 0.22) : x);
  };

  const end = () => {
    const s = st.current;
    if (!enabled || s.id === null) return;
    clearLP();
    const horizontal = s.dir === 'h';
    s.id = null;
    s.dir = null;
    if (!horizontal) return;
    consumed.current = true;
    setSnap(true);
    const v = dxRef.current;
    if (v > SWIPE_TRIGGER && onRight) {
      set(480);
      setTimeout(() => { onRight(); setSnap(false); set(0); }, 190); // ligne retirée : rien de visible ; conservée : retour en place
    } else if (v < -SWIPE_TRIGGER) {
      set(-480);
      setTimeout(() => { onLeft(); setSnap(false); set(0); }, 190);
    } else set(0);
  };

  return { dx, snap, consumed, handlers: { onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end } };
}
