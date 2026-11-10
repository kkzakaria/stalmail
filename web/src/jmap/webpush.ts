// Rappels Web Push (RFC 8620 §7.2, RFC 8030/8291, RFC 9749) : prise en charge, plan d'abonnement, index lu par le
// service worker (public/sw.js). Fonctions pures ; le magasin et les appels vivent dans app/reminders.ts.
import { t } from '../strings';
import type { Alert, Cal, CalEvent } from './calendar';
import type { CalendarAlert } from './push';

export type PushSupport = 'ok' | 'ios-install' | 'unsupported' | 'no-server' | 'denied';

// iOS/iPadOS 16.4+ : Web Push seulement pour une PWA de l'écran d'accueil (iPadOS se présente en « Macintosh » tactile).
export function pushSupport(env: { ua: string; maxTouchPoints: number; standalone: boolean; hasSw: boolean; hasPush: boolean; permission: NotificationPermission | null; vapidKey: string | null }): PushSupport {
  const ios = /iPhone|iPad|iPod/.test(env.ua) || (/Macintosh/.test(env.ua) && env.maxTouchPoints > 1);
  if (ios && !env.standalone) return 'ios-install';
  if (!env.hasSw || !env.hasPush || !env.permission) return 'unsupported';
  if (!env.vapidKey) return 'no-server';
  if (env.permission === 'denied') return 'denied';
  return 'ok';
}

export const b64urlToBytes = (s: string): Uint8Array =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));

// Stalwart ne relit ni url ni verificationCode (get.rs : url illisible, code toujours null) : app/reminders.ts les
// complète depuis ce qu'il a gardé de son propre abonnement ; une inconnue reçoit url '' et sera recréée.
export interface RemoteSub { id: string; deviceClientId: string; url: string; expires: string | null; verificationCode?: string | null }

export function subscriptionPlan(list: RemoteSub[], deviceId: string, endpoint: string, now: Date, pending: { id: string; code: string } | null):
  { destroy: string[]; create: boolean; verify: { id: string; code: string } | null; renew: string | null } {
  const mine = list.filter((s) => s.deviceClientId === deviceId);
  // Code périmé (vérification tardive d'un abonnement déjà remplacé) : ignoré, il ne fait rien détruire.
  const stale = !!pending && !mine.some((s) => s.id === pending.id);
  const usable = mine.find((s) => s.url === endpoint && (!s.expires || Date.parse(s.expires) > now.getTime()));
  const others = mine.filter((s) => s !== usable).map((s) => s.id);
  if (usable?.verificationCode) return { destroy: others, create: false, verify: null, renew: usable.id };
  if (usable && pending?.id === usable.id) return { destroy: others, create: false, verify: pending, renew: usable.id };
  if (usable && stale) return { destroy: others, create: false, verify: null, renew: null }; // attend sa propre vérification
  return { destroy: mine.map((s) => s.id), create: true, verify: null, renew: null };
}

export interface AlertIndex { labels: { reminder: string; verified: string }; events: Record<string, { title?: string; utcStart?: string; start: string; timeZone: string | null; allDay: boolean }> }

const displays = (alerts: Record<string, Alert> | null | undefined) => Object.values(alerts ?? {}).some((a) => a.action === 'display');

// Évènements maîtres qui sonnent : alertes propres, ou alertes par défaut de leur agenda (anniversaires).
export function alertIndex(events: CalEvent[], calendars: Cal[], labels: AlertIndex['labels']): AlertIndex {
  const cals = new Map(calendars.map((c) => [c.id, c]));
  const out: AlertIndex['events'] = {};
  for (const ev of events) {
    const allDay = !!ev.showWithoutTime;
    const rings = ev.useDefaultAlerts
      ? Object.keys(ev.calendarIds).some((id) => displays(allDay ? cals.get(id)?.defaultAlertsWithoutTime : cals.get(id)?.defaultAlertsWithTime))
      : displays(ev.alerts);
    if (rings) out[ev.id] = { title: ev.title || t.calendar.untitled, utcStart: ev.utcStart, start: ev.start, timeZone: ev.timeZone ?? null, allDay };
  }
  return { labels, events: out };
}

// Même tag côté page et service worker : une seule notification par rappel.
export const alertTag = (a: CalendarAlert) => `stalmail-alert:${a.calendarEventId}:${a.recurrenceId ?? ''}:${a.alertId}`;
