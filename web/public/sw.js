// Service worker de stalmail : rappels de l'agenda par Web Push, rien d'autre (aucun cache hors ligne, aucun fetch,
// aucun jeton). Aucune chaîne d'interface ici : titres et libellés viennent de l'index écrit par la page
// (app/reminders.ts, Cache Storage « stalmail-alerts » : stockage partagé, pas un cache de pages).
const STORE = 'stalmail-alerts';
const NAME = 'stalmail'; // index absent (jamais écrit, effacé) : iOS exige quand même une notification par push

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

async function read(key) {
  try {
    const r = await (await self.caches.open(STORE)).match(key);
    return r ? await r.json() : null;
  } catch {
    return null;
  }
}

// Recopié de web/src/jmap/calendar.ts (tzOffset, zonedMs, alertText) : garder les deux en accord.
const DAY = 86_400_000;
const wallMs = (local) => Date.parse(`${local.slice(0, 19)}Z`);
function tzOffset(ms, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(ms);
  const v = (type) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(v('year'), v('month') - 1, v('day'), v('hour'), v('minute'), v('second')) - Math.floor(ms / 1000) * 1000;
}
function zonedMs(local, timeZone) {
  const guess = wallMs(local);
  const before = guess - tzOffset(guess - DAY, timeZone), after = guess - tzOffset(guess + DAY, timeZone);
  const valid = [before, after].filter((ms) => ms + tzOffset(ms, timeZone) === guess);
  return valid.length ? Math.min(...valid) : before;
}
function alertBody(ev, recurrenceId) {
  if (ev.allDay) {
    const [y, m, d] = (recurrenceId || ev.start).slice(0, 10).split('-').map(Number);
    return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeZone: 'UTC' }).format(Date.UTC(y, m - 1, d));
  }
  const browser = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zone = ev.timeZone || browser; // heure flottante : celle du navigateur
  // Occurrence : recurrenceId en heure locale de l'évènement ; maître : utcStart calculé par le serveur.
  const at = recurrenceId ? zonedMs(recurrenceId, zone) : ev.utcStart ? Date.parse(ev.utcStart) : zonedMs(ev.start, zone);
  let body = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeStyle: 'short', timeZone: browser }).format(at);
  if (ev.timeZone && ev.timeZone !== browser) body += ` (${ev.timeZone.split('/').pop().replace(/_/g, ' ')})`;
  return body;
}

// Rappels déjà montrés sur cet appareil (lus par la page pour les rappels manqués, app/reminders.ts) : gardés 2 h.
async function markShown(tag) {
  try {
    const cache = await self.caches.open(STORE);
    const now = Date.now();
    const m = (await read('/__shown.json')) || {};
    for (const k of Object.keys(m)) if (now - m[k] >= 7_200_000) delete m[k];
    m[tag] = now;
    await cache.put('/__shown.json', new Response(JSON.stringify(m), { headers: { 'Content-Type': 'application/json' } }));
  } catch {
    // stockage indisponible : la page montrera ce rappel comme manqué
  }
}

async function onPush(msg) {
  const index = await read('/__alerts.json');
  const labels = (index && index.labels) || {};
  const show = (title, opts) => self.registration.showNotification(title || NAME, opts);
  // RFC 8620 §7.2.2 : code transmis à la page, qui le renvoie au serveur (le service worker n'a aucun jeton).
  if (msg && msg['@type'] === 'PushVerification') {
    const v = { id: msg.pushSubscriptionId, code: msg.verificationCode };
    await (await self.caches.open(STORE)).put('/__verify.json', new Response(JSON.stringify(v), { headers: { 'Content-Type': 'application/json' } }));
    for (const w of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) w.postMessage({ type: 'push-verification', ...v });
    return show(labels.verified, { tag: 'stalmail-verified' });
  }
  if (!msg || msg['@type'] !== 'CalendarAlert') return show(labels.reminder, { tag: 'stalmail-push' });
  // Même tag que la page (jmap/webpush.ts alertTag) : une seule notification par rappel.
  const tag = `stalmail-alert:${msg.calendarEventId}:${msg.recurrenceId ?? ''}:${msg.alertId}`;
  await markShown(tag);
  const data = { url: '/agenda?event=' + encodeURIComponent(msg.calendarEventId) };
  const ev = index && index.events && index.events[msg.calendarEventId];
  if (!ev) return show(labels.reminder, { tag, data });
  return show(ev.title || labels.reminder, { body: alertBody(ev, msg.recurrenceId), tag, data });
}

self.addEventListener('push', (e) => {
  let msg = null;
  try {
    msg = e.data ? e.data.json() : null;
  } catch {
    // contenu illisible : notification générique
  }
  e.waitUntil(onPush(msg));
});

// Fenêtre ouverte (même pas encore contrôlée) : premier plan et navigation par la page ; sinon nouvelle fenêtre.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil((async () => {
    const [w] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!w) return self.clients.openWindow(url);
    w.postMessage({ type: 'open', url });
    await w.focus().catch(() => {}); // refusé hors geste : la page a déjà le message
  })());
});
