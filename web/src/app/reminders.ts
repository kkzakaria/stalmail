// Rappels de l'agenda par Web Push (spec agenda, tâche 9) : enregistrement du service worker, abonnement auprès de
// Stalwart (PushSubscription, RFC 8620 §7.2), renouvellement, index lu par le service worker, oubli à la déconnexion.
// Stalwart écrête l'expiration à 7 jours (EXPIRES_MAX) : renouvelée à l'ouverture, au retour au premier plan, toutes les 24 h.
import { useSyncExternalStore } from 'react';
import { alertText, durationMinutes, zonedToUtc, type Cal, type CalEvent, type Occurrence } from '../jmap/calendar';
import { result, type Client } from '../jmap/client';
import type { CalendarAlert } from '../jmap/push';
import { alertTag, b64urlToBytes, pushSupport, subscriptionPlan, type AlertIndex, type PushSupport, type RemoteSub } from '../jmap/webpush';
import { t } from '../strings';
import { navigate, parseRoute } from './route';

// 'pending' : abonnement créé ou renouvelé, pas encore vérifié par Stalwart (RFC 8620 §7.2.2).
export interface RemindersState { status: 'active' | 'pending' | 'off' | PushSupport | 'error'; until: string | null }

// Stockage pour le service worker (pas un cache hors ligne) : index des alertes, code de vérification reçu.
const STORE = 'stalmail-alerts';
const INDEX = '/__alerts.json';
const VERIFY = '/__verify.json';
const SHOWN = '/__shown.json'; // { tag: ms } des rappels déjà montrés sur cet appareil, par la page ou le service worker
const SHOWN_KEEP = 2 * 3_600_000;
const DEVICE_KEY = 'stalmail.deviceId';
const ASKED_KEY = 'stalmail.remindersAsked'; // autorisation ou aide déjà proposée au premier rappel
const SUB_KEY = 'stalmail.pushSub'; // { id, url, code } : ce que Stalwart ne relit pas (url, code confirmé)
const DAY = 86_400_000;
const NO_ACCOUNT = { noAccount: true };

interface SubRecord { id: string; url: string; code: string | null }

let state: RemindersState = { status: 'off', until: null };
const listeners = new Set<() => void>();
const set = (s: RemindersState) => {
  state = s;
  listeners.forEach((l) => l());
};
export const getReminders = () => state;
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
export const useReminders = () => useSyncExternalStore(subscribe, getReminders);

const hasSw = () => typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
const permission = (): NotificationPermission | null => (typeof Notification === 'undefined' ? null : Notification.permission);
function support(client: Pick<Client, 'session'>): PushSupport {
  return pushSupport({
    ua: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints ?? 0,
    standalone: (typeof matchMedia !== 'undefined' && matchMedia('(display-mode: standalone)').matches) || (navigator as { standalone?: boolean }).standalone === true,
    hasSw: hasSw(), hasPush: typeof PushManager !== 'undefined',
    permission: permission(), vapidKey: client.session()?.vapidKey || null,
  });
}

const json = <T>(k: string): T | null => {
  try {
    return JSON.parse(localStorage.getItem(k) ?? 'null') as T | null;
  } catch {
    return null;
  }
};
function deviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) localStorage.setItem(DEVICE_KEY, (id = crypto.randomUUID()));
  return id;
}

async function readFile<T>(key: string): Promise<T | null> {
  try {
    const r = await (await caches.open(STORE)).match(key);
    return r ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

export async function writeAlertIndex(i: AlertIndex): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    await (await caches.open(STORE)).put(INDEX, new Response(JSON.stringify(i), { headers: { 'Content-Type': 'application/json' } }));
  } catch {
    // stockage indisponible (navigation privée) : le service worker affichera le libellé générique
  }
}

async function dropVerify() {
  try {
    await (await caches.open(STORE)).delete(VERIFY);
  } catch {
    // stockage indisponible : un code périmé sera de nouveau ignoré
  }
}

let gen = 0; // forgetReminders() invalide un abonnement en cours
let chain: Promise<void> = Promise.resolve(); // un seul passage à la fois (démarrage, retour au premier plan, vérification)

const utc = (ms: number) => `${new Date(ms).toISOString().slice(0, 19)}Z`;
const sameKey = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);

async function run(client: Pick<Client, 'request' | 'session'>, pendingArg?: { id: string; code: string }): Promise<void> {
  const g = gen;
  const key = b64urlToBytes(client.session()?.vapidKey || '');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // Clé du serveur changée : l'ancien abonnement du navigateur ne serait plus accepté par le service de push.
  if (sub && !sameKey(sub.options?.applicationServerKey, key)) await sub.unsubscribe(), (sub = null);
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key as BufferSource });
  if (g !== gen) return;
  const device = deviceId();
  const pending = pendingArg ?? (await readFile<{ id: string; code: string }>(VERIFY));
  const rec = json<SubRecord>(SUB_KEY);
  const got = result<{ list: RemoteSub[] }>(await client.request([['PushSubscription/get', { ids: null }, 'g']], NO_ACCOUNT), 'g').list;
  const list = got.map((s) => (s.id === rec?.id ? { ...s, url: rec.url, verificationCode: s.verificationCode || rec.code } : { ...s, url: '' }));
  const plan = subscriptionPlan(list, device, sub.endpoint, new Date(), pending);
  const expires = utc(Date.now() + 7 * DAY); // écrêtée par Stalwart
  const { keys } = sub.toJSON() as { keys: { p256dh: string; auth: string } };
  const target = plan.renew;
  // Code lu : consommé ici, accepté ou non, ou périmé (id qui n'est à aucun de mes abonnements) ; jamais rejoué.
  if (pending) await dropVerify();
  if (!target && !plan.create) {
    // Mon abonnement attend sa vérification (code périmé ignoré) : rien d'autre à faire que d'ôter mes doublons.
    if (plan.destroy.length) await client.request([['PushSubscription/set', { destroy: plan.destroy }, 's']], NO_ACCOUNT);
    const until = list.find((s) => s.deviceClientId === device && s.url === sub.endpoint)?.expires ?? null;
    return set({ status: 'pending', until });
  }
  const r = await client.request([
    ['PushSubscription/set', {
      ...(plan.destroy.length ? { destroy: plan.destroy } : {}),
      ...(plan.create ? { create: { s: { deviceClientId: device, url: sub.endpoint, keys, types: ['CalendarAlert'], expires } } } : {}),
      ...(target ? { update: { [target]: { expires, ...(plan.verify ? { verificationCode: plan.verify.code } : {}) } } } : {}),
    }, 's'],
    ...(target ? [['PushSubscription/get', { ids: [target], properties: ['expires'] }, 'r'] as [string, Record<string, unknown>, string]] : []),
  ], NO_ACCOUNT);
  if (g !== gen) return;
  const res = result<{ created?: Record<string, { id: string; expires: string | null }> | null; updated?: Record<string, unknown> | null; notUpdated?: Record<string, unknown> | null }>(r, 's');
  if (plan.create) {
    const c = res.created?.s;
    if (!c) throw new Error('PushSubscription non créée');
    localStorage.setItem(SUB_KEY, JSON.stringify({ id: c.id, url: sub.endpoint, code: null } satisfies SubRecord));
    // Actif après la vérification (RFC 8620 §7.2.2) : le service worker reçoit PushVerification, la page renvoie le code.
    return set({ status: 'pending', until: c.expires });
  }
  const verified = !!target && !!res.updated && target in res.updated;
  // Code accepté : gardé pour les passages suivants. Refusé : 'error', le passage suivant recrée l'abonnement.
  if (plan.verify && verified) localStorage.setItem(SUB_KEY, JSON.stringify({ id: target, url: sub.endpoint, code: plan.verify.code } satisfies SubRecord));
  const until = target ? result<{ list: { expires: string | null }[] }>(r, 'r').list[0]?.expires ?? null : null;
  set({ status: verified ? 'active' : 'error', until });
}

export function ensureSubscription(client: Pick<Client, 'request' | 'session'>, pending?: { id: string; code: string }): Promise<void> {
  chain = chain.then(() => run(client, pending)).catch(() => set({ status: 'error', until: state.until }));
  return chain;
}

async function refresh(client: Pick<Client, 'request' | 'session'>) {
  if (!hasSw()) return set({ status: support(client), until: null });
  try {
    await navigator.serviceWorker.register('/sw.js');
  } catch {
    return set({ status: 'error', until: null });
  }
  const s = support(client);
  if (s !== 'ok') return set({ status: s, until: null });
  if (permission() === 'granted') await ensureSubscription(client);
  else set({ status: 'off', until: null });
}

// Démarrage (session connue) : rappels relancés au retour au premier plan et toutes les 24 h ; arrêt au démontage.
export function startReminders(client: Pick<Client, 'request' | 'session'>): () => void {
  void refresh(client);
  if (!hasSw()) return () => {};
  const onVisible = () => document.visibilityState === 'visible' && void refresh(client);
  const timer = setInterval(() => void refresh(client), DAY);
  const onMessage = (e: MessageEvent) => {
    const m = e.data as { type?: string; id?: string; code?: string; url?: string } | null;
    if (m?.type === 'push-verification' && m.id && m.code) void ensureSubscription(client, { id: m.id, code: m.code });
    if (m?.type === 'open' && typeof m.url === 'string') {
      const u = new URL(m.url, location.origin);
      if (u.origin === location.origin) navigate(parseRoute(u.pathname, u.search));
    }
  };
  document.addEventListener('visibilitychange', onVisible);
  navigator.serviceWorker.addEventListener('message', onMessage);
  navigator.serviceWorker.startMessages?.(); // messages d'un service worker qui ne contrôle pas encore la page
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
    navigator.serviceWorker.removeEventListener('message', onMessage);
  };
}

// Geste de l'utilisateur : la permission d'abord (Safari/iOS l'exige dans le geste), puis l'abonnement.
export async function enableReminders(client: Pick<Client, 'request' | 'session'>): Promise<boolean> {
  const s = support(client);
  if (s !== 'ok' && s !== 'denied') return set({ status: s, until: null }), false; // 'denied' : le navigateur tranche
  const p = await Notification.requestPermission();
  if (p !== 'granted') return set({ status: p === 'denied' ? 'denied' : 'off', until: null }), false;
  try {
    await navigator.serviceWorker.register('/sw.js');
  } catch {
    return set({ status: 'error', until: null }), false;
  }
  await ensureSubscription(client);
  return state.status !== 'error';
}

// Déconnexion confirmée (jeton encore valable) : abonnements de cet appareil détruits sur le serveur, borné à 3 s.
export async function disableReminders(client: Pick<Client, 'request'>): Promise<void> {
  const destroy = async () => {
    const device = localStorage.getItem(DEVICE_KEY);
    if (!device) return;
    const list = result<{ list: RemoteSub[] }>(await client.request([['PushSubscription/get', { ids: null }, 'g']], NO_ACCOUNT), 'g').list;
    const ids = list.filter((s) => s.deviceClientId === device).map((s) => s.id);
    if (ids.length) await client.request([['PushSubscription/set', { destroy: ids }, 'd']], NO_ACCOUNT);
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([destroy().catch(() => {}), new Promise((r) => (timer = setTimeout(r, 3000)))]);
  clearTimeout(timer);
  await forgetReminders();
}

// Toute fin de session (déconnexion, invalid_grant, autre onglet, expiration) : sans jeton ni appel JMAP.
// Le serveur garde au pire un abonnement orphelin, que le service de push refuse (désabonné) et qui expire sous 7 jours.
export async function forgetReminders(): Promise<void> {
  gen++;
  seen.clear(); // rappels montrés : propres au compte qui se déconnecte
  try {
    const reg = hasSw() ? await navigator.serviceWorker.getRegistration() : undefined;
    await (await reg?.pushManager.getSubscription())?.unsubscribe();
  } catch {
    // service worker indisponible : rien à désabonner
  }
  try {
    if (typeof caches !== 'undefined') await caches.delete(STORE);
  } catch {
    // stockage indisponible
  }
  try {
    localStorage.removeItem(SUB_KEY);
  } catch {
    // stockage indisponible
  }
  set({ status: 'off', until: null });
}

// Texte d'un rappel, calculé comme public/sw.js.
export function alertContent(a: CalendarAlert, ev: CalEvent | undefined): { title: string; body: string } {
  const zone = ev?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  return !ev ? { title: t.calendar.pushReminder, body: '' }
    : ev.showWithoutTime ? alertText(ev.title, { day: (a.recurrenceId || ev.start).slice(0, 10) })
    : alertText(ev.title, { utc: a.recurrenceId ? zonedToUtc(a.recurrenceId, zone) : ev.utcStart ?? zonedToUtc(ev.start, zone), timeZone: ev.timeZone });
}

const visible = () => typeof document !== 'undefined' && document.visibilityState === 'visible';

// Rappel reçu par l'EventSource. Page à l'écran ou notifications non autorisées : bandeau (une notification système peut
// être masquée par le système). Autorisée : en plus, notification de même tag que celle du service worker (le navigateur
// les fusionne), quel que soit l'état des rappels — la page ne se tait jamais.
export async function notifyAlert(a: CalendarAlert, ev: CalEvent | undefined, onOpen: () => void, toast: (title: string, body: string) => void): Promise<void> {
  const tag = alertTag(a);
  void markShown([tag]);
  const { title, body } = alertContent(a, ev);
  if (permission() !== 'granted') return toast(title, body);
  if (visible()) toast(title, body);
  try {
    const reg = hasSw() ? await navigator.serviceWorker.getRegistration() : undefined;
    if (reg) {
      const opts: NotificationOptions & { renotify: boolean } = { body, tag, renotify: false, data: { url: '/agenda?event=' + encodeURIComponent(a.calendarEventId) } };
      return await reg.showNotification(title, opts);
    }
    const n = new Notification(title, { body, tag });
    n.onclick = () => {
      window.focus();
      onOpen();
      n.close();
    };
  } catch {
    toast(title, body); // constructeur refusé (Android Chrome) ou notification impossible (bandeau déjà là : ignoré)
  }
}

// Rappels déjà montrés : Cache Storage partagé avec le service worker, plus la mémoire de la page (stockage indisponible).
// ponytail: lecture-écriture sans verrou entre page et service worker ; au pire un rappel compté manqué à tort.
const seen = new Set<string>();
async function shownTags(): Promise<Set<string>> {
  return new Set([...seen, ...Object.keys((await readFile<Record<string, number>>(SHOWN)) ?? {})]);
}
async function markShown(tags: string[]): Promise<void> {
  tags.forEach((tag) => seen.add(tag));
  if (typeof caches === 'undefined') return;
  try {
    const now = Date.now();
    const m = Object.fromEntries(Object.entries((await readFile<Record<string, number>>(SHOWN)) ?? {}).filter(([, at]) => now - at < SHOWN_KEEP));
    for (const tag of tags) m[tag] = now;
    await (await caches.open(STORE)).put(SHOWN, new Response(JSON.stringify(m), { headers: { 'Content-Type': 'application/json' } }));
  } catch {
    // stockage indisponible : la mémoire de la page suffit jusqu'au rechargement
  }
}

// Rappels « display » relatifs au début dont l'heure tombe dans [from, to] (ms), occurrence par occurrence ; alertes par
// défaut de l'agenda si l'évènement les utilise. Journée entière : début à minuit, heure du navigateur.
// ponytail: jours du décalage comptés en 24 h (une heure d'écart possible autour d'un changement d'heure).
export function dueAlerts(occs: Occurrence[], events: CalEvent[], calendars: Cal[], from: number, to: number): CalendarAlert[] {
  const masters = new Map(events.map((e) => [e.id, e]));
  const cals = new Map(calendars.map((c) => [c.id, c]));
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const out: CalendarAlert[] = [];
  for (const o of occs) {
    const ev = masters.get(o.baseEventId ?? o.id);
    if (!ev) continue;
    const allDay = !!o.showWithoutTime;
    const alerts = ev.useDefaultAlerts
      ? Object.keys(ev.calendarIds).map((id) => (allDay ? cals.get(id)?.defaultAlertsWithoutTime : cals.get(id)?.defaultAlertsWithTime)).find(Boolean)
      : ev.alerts;
    const start = allDay ? Date.parse(zonedToUtc(o.start, zone)) : Date.parse(o.utcStart);
    for (const [alertId, al] of Object.entries(alerts ?? {})) {
      if (al.action !== 'display' || al.trigger['@type'] !== 'OffsetTrigger' || (al.trigger.relativeTo ?? 'start') !== 'start') continue;
      const at = start + durationMinutes(al.trigger.offset) * 60_000;
      if (at >= from && at <= to) out.push({ calendarEventId: ev.id, uid: ev.uid, recurrenceId: o.recurrenceId, alertId });
    }
  }
  return out;
}

const MISSED_WINDOW = 3_600_000; // rappels de la dernière heure
const MISSED_GRACE = 120_000; // les plus récents peuvent encore arriver par le flux ou le push
const MISSED_SETTLE = 15_000; // au réveil : laisser le flux et le push se reconnecter et livrer

// Rappels manqués (appareil en veille, page fermée, réseau coupé) : à l'ouverture, au retour au premier plan et au
// réveil (l'horloge a sauté), un bandeau par rappel de la dernière heure que cet appareil n'a pas montré.
export function startMissedCheck(deps: {
  occurrences: (after: string, before: string) => Promise<Occurrence[]>;
  calendar: () => { status: string; events: CalEvent[]; calendars: Cal[] };
  show: (a: CalendarAlert, ev: CalEvent | undefined) => void;
}): () => void {
  const check = async () => {
    const s = deps.calendar();
    if (!visible() || s.status !== 'ready') return;
    const now = Date.now();
    try {
      // Décalages des préréglages : jusqu'à 6 j 15 h avant le début, 9 h après (journée entière).
      const occs = await deps.occurrences(utc(now - MISSED_WINDOW - DAY), utc(now + 8 * DAY));
      const shown = await shownTags();
      const missed = dueAlerts(occs, s.events, s.calendars, now - MISSED_WINDOW, now - MISSED_GRACE).filter((a) => !shown.has(alertTag(a)));
      if (!missed.length) return;
      await markShown(missed.map(alertTag));
      for (const a of missed) deps.show(a, deps.calendar().events.find((e) => e.id === a.calendarEventId));
    } catch {
      // réseau indisponible : nouvel essai au prochain retour au premier plan ou réveil
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void check(), MISSED_SETTLE);
  };
  let last = Date.now();
  const tick = setInterval(() => {
    const n = Date.now();
    if (n - last > 2 * 60_000) later();
    last = n;
  }, 60_000);
  const onVisible = () => visible() && later();
  document.addEventListener('visibilitychange', onVisible);
  later();
  return () => {
    clearTimeout(timer);
    clearInterval(tick);
    document.removeEventListener('visibilitychange', onVisible);
  };
}

// Premier rappel posé sur cet appareil : autorisation à demander ('allow') ou aide à montrer, une seule fois ;
// ensuite, la ligne des Réglages (« Activer », « Comment faire ? ») y ramène.
export function reminderPrompt(): 'allow' | Exclude<PushSupport, 'ok'> | null {
  if (localStorage.getItem(ASKED_KEY)) return null;
  const { status } = state;
  const prompt = status === 'ios-install' || status === 'unsupported' || status === 'no-server' || status === 'denied' ? status
    : status === 'off' && permission() === 'default' ? 'allow' : null;
  if (prompt) localStorage.setItem(ASKED_KEY, '1');
  return prompt;
}
