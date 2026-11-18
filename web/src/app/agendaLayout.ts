// Placement des occurrences dans les grilles : jour et minutes en heure du navigateur, colonnes des chevauchements.
import { myStatus, type Cal, type CalEvent, type Occurrence } from '../jmap/calendar';
import { daysCovered, localDay } from './agendaDates';
import { isoDay } from './format';

export interface Placed { occ: Occurrence; day: string; allDay: boolean; startMin: number; endMin: number; col: number; cols: number; color: string; muted: boolean; past: boolean }

// Minutes depuis minuit local (heure murale du navigateur, celle des lignes de la grille).
const minutes = (iso: string) => {
  const d = new Date(iso);
  return d.getHours() * 60 + d.getMinutes();
};

export function placeOccurrences(items: Occurrence[], days: string[], ctx: { calendars: Cal[]; events: CalEvent[]; identities: string[]; now?: Date }): Map<string, Placed[]> {
  const out = new Map(days.map((d) => [d, [] as Placed[]]));
  const cals = new Map(ctx.calendars.map((c) => [c.id, c]));
  const masters = new Map(ctx.events.map((e) => [e.id, e]));
  const now = ctx.now ?? new Date();
  const today = isoDay(now);
  for (const occ of items) {
    // Agenda inconnu du magasin (pas encore relu) : affiché, couleur par défaut.
    const ids = Object.keys(occ.calendarIds);
    const known = ids.map((id) => cals.get(id)).filter((c): c is Cal => !!c);
    if (known.length && known.every((c) => !c.isVisible)) continue;
    const cal = known.find((c) => c.isVisible);
    const master = masters.get(occ.baseEventId ?? occ.id);
    const muted = occ.status === 'cancelled' || (!!master && myStatus(master, ctx.identities) === 'declined');
    const allDay = !!occ.showWithoutTime;
    const startDay = allDay ? '' : localDay(occ.utcStart);
    const endDay = allDay ? '' : localDay(occ.utcEnd);
    const covered = daysCovered(occ);
    // Journée entière : terminée à la fin de son dernier jour local (son utcEnd est flottant, donc inutilisable ici).
    const past = allDay ? covered[covered.length - 1] < today : Date.parse(occ.utcEnd) <= now.getTime();
    for (const day of covered) {
      const list = out.get(day);
      if (!list) continue;
      const startMin = allDay || day !== startDay ? 0 : minutes(occ.utcStart);
      const endMin = allDay || day !== endDay ? 1440 : minutes(occ.utcEnd);
      list.push({ occ, day, allDay, startMin, endMin, col: 0, cols: 1, color: cal?.color || 'var(--accent)', muted, past });
    }
  }
  for (const list of out.values()) {
    list.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.startMin - b.startMin || b.endMin - a.endMin);
    columns(list.filter((p) => !p.allDay));
  }
  return out;
}

// Glouton : chaque évènement prend la première colonne libre ; un groupe de chevauchements partage son nombre de colonnes.
function columns(timed: Placed[]) {
  let group: Placed[] = [];
  let ends: number[] = [];
  let groupEnd = -1;
  const close = () => group.forEach((p) => (p.cols = ends.length));
  for (const p of timed) {
    if (p.startMin >= groupEnd) {
      close();
      group = [];
      ends = [];
    }
    // Durée nulle : comptée sur une minute pour rester visible et séparée.
    const end = Math.max(p.endMin, p.startMin + 1);
    let col = ends.findIndex((e) => e <= p.startMin);
    if (col === -1) col = ends.push(end) - 1;
    else ends[col] = end;
    p.col = col;
    group.push(p);
    groupEnd = Math.max(groupEnd, end);
  }
  close();
}
