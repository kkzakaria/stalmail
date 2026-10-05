// Toasts (spec §7.5 : région aria-live, « Annuler » dans le toast).
import { useCallback, useEffect, useRef, useState } from 'react';

export interface ToastAction { label: string; run: () => void }
export interface Toast { msg: string; action?: ToastAction }

export function useToast() {
  const [toast, setToast] = useState<Toast | null>(null);
  const current = useRef<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const put = useCallback((next: Toast | null) => {
    current.current = next;
    setToast(next);
  }, []);
  const dismiss = useCallback(() => {
    clearTimeout(timer.current);
    put(null);
  }, [put]);
  const show = useCallback((msg: string, action?: ToastAction, ms?: number) => {
    clearTimeout(timer.current);
    put({ msg, action });
    timer.current = setTimeout(() => put(null), ms ?? (action ? 6000 : 3600));
  }, [put]);
  // Information secondaire (arrivée d'un message) : jamais à la place d'un toast affiché (« Annuler », « Message envoyé »…).
  const offer = useCallback((msg: string, action?: ToastAction) => {
    if (!current.current) show(msg, action);
  }, [show]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { toast, show, offer, dismiss };
}
