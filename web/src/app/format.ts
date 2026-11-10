// Dates et tailles de l'interface (spec §7 : Intl, locale fr).
const time = new Intl.DateTimeFormat('fr', { hour: '2-digit', minute: '2-digit' });
const dayMonth = new Intl.DateTimeFormat('fr', { day: 'numeric', month: 'short' });
const short = new Intl.DateTimeFormat('fr', { dateStyle: 'short' });
const full = new Intl.DateTimeFormat('fr', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const decimal = new Intl.NumberFormat('fr', { maximumFractionDigits: 1 });

export function listDate(iso: string, now = new Date()) {
  const d = new Date(iso);
  if (d.toDateString() === now.toDateString()) return time.format(d);
  if (d.getFullYear() === now.getFullYear()) return dayMonth.format(d);
  return short.format(d);
}

// En-tête de message sur téléphone : la date complète (fullDate) ne tient pas à côté du nom.
export function headDate(iso: string, now = new Date()) {
  const d = new Date(iso);
  if (d.toDateString() === now.toDateString()) return time.format(d);
  if (d.getFullYear() === now.getFullYear()) return `${dayMonth.format(d)}, ${time.format(d)}`;
  return short.format(d);
}

export const timeOf = (iso: string) => time.format(new Date(iso));
export const fullDate = (iso: string) => full.format(new Date(iso));
export const dayLabel = (d: Date) => dayMonth.format(d);
export const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${decimal.format(bytes / 1024)} Ko`;
  return `${decimal.format(bytes / (1024 * 1024))} Mo`;
}
