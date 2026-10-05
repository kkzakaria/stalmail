// Toasts (spec §7.5 : région aria-live, « Annuler » dans le toast).
import { useCallback, useEffect, useRef, useState } from 'react';

export interface ToastAction { label: string; run: () => void }
export interface Toast { msg: string; action?: ToastAction }

export function useToast() {
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dismiss = useCallback(() => {
    clearTimeout(timer.current);
    setToast(null);
  }, []);
  const show = useCallback((msg: string, action?: ToastAction, ms?: number) => {
    clearTimeout(timer.current);
    setToast({ msg, action });
    timer.current = setTimeout(() => setToast(null), ms ?? (action ? 6000 : 3600));
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { toast, show, dismiss };
}
