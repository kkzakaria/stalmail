// Dates de l'agenda : jours « AAAA-MM-JJ » calculés sur Date.UTC (aucun changement d'heure), bornes en heure du navigateur.
import { durationMinutes, type Occurrence } from '../jmap/calendar';
import { isoDay } from './format';

export type AgendaView = 'month' | 'week' | 'list';

const utcDay = (day: string) => new Date(`${day}T00:00:00Z`);
export const addDays = (day: string, n: number): string => {
  const d = utcDay(day);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const weekStart = (day: string): string => addDays(day, -((utcDay(day).getUTCDay() + 6) % 7));

// Semaines entières du lundi au dimanche ; au moins 5 (février qui tient en 4 semaines exactes).
export function monthGrid(day: string): string[] {
  const first = weekStart(`${day.slice(0, 8)}01`);
  const lastOfMonth = addDays(`${addDays(`${day.slice(0, 8)}01`, 31).slice(0, 8)}01`, -1);
  const weeks = Math.max(5, (Date.parse(addDays(weekStart(lastOfMonth), 7)) - Date.parse(first)) / (7 * 86_400_000));
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(first, i));
}

export function rangeOf(view: AgendaView, day: string): { first: string; last: string } {
  if (view === 'list') return { first: day, last: addDays(day, 29) };
  if (view === 'week') return { first: weekStart(day), last: addDays(weekStart(day), 6) };
  const grid = monthGrid(day);
  return { first: grid[0], last: grid[grid.length - 1] };
}

const utc = (d: Date) => `${d.toISOString().slice(0, 19)}Z`;
// Minuit local (« AAAA-MM-JJT00:00:00 » sans Z est lu en heure locale) de first, puis du lendemain de last.
export function utcBounds(first: string, last: string): { after: string; before: string } {
  return { after: utc(new Date(`${first}T00:00:00`)), before: utc(new Date(`${addDays(last, 1)}T00:00:00`)) };
}

export const localDay = (iso: string): string => isoDay(new Date(iso));

// Journée entière : jours flottants depuis start ; horaire : jours locaux de utcStart à utcEnd, fin exclue (minuit pile n'ajoute pas de jour).
export function daysCovered(o: Occurrence): string[] {
  const first = o.showWithoutTime ? o.start.slice(0, 10) : localDay(o.utcStart);
  const last = o.showWithoutTime
    ? addDays(first, Math.max(1, Math.ceil(durationMinutes(o.duration ?? 'P1D') / 1440)) - 1)
    : localDay(new Date(Math.max(Date.parse(o.utcStart), Date.parse(o.utcEnd) - 1)).toISOString());
  const out = [first];
  while (out[out.length - 1] < last) out.push(addDays(out[out.length - 1], 1));
  return out;
}
