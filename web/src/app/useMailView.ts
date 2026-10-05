// État de la vue liste (spec §7) : filtre rapide, période, tri, cases cochées — remis à zéro au changement de dossier.
import { useCallback, useRef, useState } from 'react';
import type { Chip, DateFilter } from '../jmap/mail';

export function useMailView(viewKey: string) {
  const [chip, setChip] = useState<Chip>('all');
  const [date, setDate] = useState<DateFilter>({ id: 'all' });
  const [sort, setSort] = useState<'desc' | 'asc'>('desc');
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const last = useRef<string | null>(null);
  const [key, setKey] = useState(viewKey);

  // Remise à zéro pendant le rendu : la requête du nouveau dossier ne part jamais avec l'ancien filtre.
  if (key !== viewKey) {
    setKey(viewKey);
    setChip('all');
    setDate({ id: 'all' });
    setChecked(new Set());
    last.current = null;
  }

  // Maj+clic : plage depuis la dernière case cochée, dans l'ordre affiché.
  const toggleCheck = useCallback((id: string, order: string[], range: boolean) => {
    setChecked((prev) => {
      const next = new Set(prev);
      const a = last.current ? order.indexOf(last.current) : -1;
      const b = order.indexOf(id);
      if (range && a !== -1 && b !== -1 && a !== b) {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        for (let i = lo; i <= hi; i++) next.add(order[i]);
      } else if (next.has(id)) next.delete(id);
      else next.add(id);
      last.current = id;
      return next;
    });
  }, []);
  const toggleAll = useCallback((order: string[]) => setChecked((prev) => (order.length && order.every((i) => prev.has(i)) ? new Set() : new Set(order))), []);
  const clearChecks = useCallback(() => {
    setChecked(new Set());
    last.current = null;
  }, []);

  return { chip, setChip, date, setDate, sort, setSort, checked, toggleCheck, toggleAll, clearChecks };
}
