// Push JMAP (spec §6) : fetch + Bearer sur l'URL d'évènements (EventSource ne peut pas envoyer
// d'en-tête Authorization), flux text/event-stream parsé à la main, reconnexion avec backoff.
export interface SseEvent {
  event: string;
  data: string;
}

export function createSseParser(onEvent: (e: SseEvent) => void) {
  let buf = '';
  return (chunk: string) => {
    buf += chunk;
    // Un \r final peut être la première moitié d'un \r\n : on le garde pour le morceau suivant.
    const keep = buf.endsWith('\r') ? '\r' : '';
    let text = (keep ? buf.slice(0, -1) : buf).replace(/\r\n?/g, '\n');
    let i: number;
    while ((i = text.indexOf('\n\n')) !== -1) {
      const block = text.slice(0, i);
      text = text.slice(i + 2);
      const ev: SseEvent = { event: 'message', data: '' };
      for (const line of block.split('\n')) {
        if (line === '' || line.startsWith(':')) continue;
        const colon = line.indexOf(':');
        const field = colon === -1 ? line : line.slice(0, colon);
        const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
        if (field === 'event') ev.event = value;
        else if (field === 'data') ev.data += (ev.data ? '\n' : '') + value;
      }
      onEvent(ev);
    }
    buf = text + keep;
  };
}

// Rappel d'agenda (Stalwart : `event: calendarAlert`, même objet qu'en Web Push).
export interface CalendarAlert { calendarEventId: string; uid: string; recurrenceId: string | null; alertId: string }

export interface PushDeps {
  types: string; // Email,Mailbox,ContactCard, plus Calendar,CalendarEvent,CalendarAlert si le compte a l'agenda
  url: () => string;
  authed: (url: string, init?: RequestInit) => Promise<Response>;
  onChange: () => void;
  onCalendarAlert?: (a: CalendarAlert) => void;
  onReconnect?: () => void; // flux rouvert après une coupure (pas à la première connexion)
  sleep?: (ms: number) => Promise<void>;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  random?: () => number;
}

const DEFAULT_PING_MS = 30_000;
const MAX_BACKOFF_MS = 30_000;

export function startPush(deps: PushDeps) {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const random = deps.random ?? Math.random;
  let stopped = false;
  let controller: AbortController | null = null;
  let watchdog: unknown = null;

  const arm = (ms: number) => {
    if (watchdog !== null) clearTimer(watchdog);
    watchdog = setTimer(() => controller?.abort(), ms);
  };

  async function run() {
    let failures = 0;
    let opened = 0;
    while (!stopped) {
      controller = new AbortController();
      let silence = 2 * DEFAULT_PING_MS;
      const ctl = controller;
      try {
        const url = deps.url().replace('{types}', deps.types).replace('{closeafter}', 'no').replace('{ping}', '30');
        if (!url) throw new Error('push: URL de session absente'); // pas de requête : backoff
        arm(silence); // armé avant authed : une connexion à moitié ouverte est aussi coupée
        const res = await deps.authed(url, { headers: { Accept: 'text/event-stream' }, signal: ctl.signal });
        if (!res.ok || !res.body) throw new Error(`push HTTP ${res.status}`);
        arm(silence);
        if (opened++ > 0) deps.onReconnect?.();
        // Rattrapage à chaque connexion : un changement survenu pendant l'ouverture du flux n'est pas notifié.
        deps.onChange();
        const feed = createSseParser((e) => {
          failures = 0; // seul un évènement reçu prouve un flux sain (pas un 200 aussitôt fermé)
          if (e.event === 'ping') {
            let interval = DEFAULT_PING_MS;
            try {
              interval = Number(JSON.parse(e.data || '{}').interval) || DEFAULT_PING_MS;
            } catch {
              // ping mal formé : on garde l'intervalle par défaut
            }
            silence = 2 * interval;
            arm(silence);
          } else if (e.event === 'state') {
            arm(silence); // le contenu n'est pas lu : « quelque chose a changé » suffit
            deps.onChange();
          } else if (e.event === 'calendarAlert') {
            arm(silence);
            let a: CalendarAlert;
            try {
              const d = JSON.parse(e.data);
              a = { calendarEventId: d.calendarEventId, uid: d.uid, recurrenceId: d.recurrenceId ?? null, alertId: d.alertId };
            } catch {
              return; // rappel illisible : ignoré
            }
            deps.onCalendarAlert?.(a);
          }
        });
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          feed(value);
        }
      } catch {
        // coupure réseau, redémarrage du serveur, chien de garde ou arrêt : on reconnecte
      } finally {
        ctl.abort(); // libère la connexion quelle que soit la cause de sortie
      }
      if (watchdog !== null) clearTimer(watchdog);
      watchdog = null;
      if (stopped) break;
      const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** failures) * (0.5 + random() / 2);
      failures++;
      await sleep(delay);
    }
  }

  void run();
  return {
    stop() {
      stopped = true;
      controller?.abort();
    },
  };
}
