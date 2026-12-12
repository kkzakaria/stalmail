// Nouvelle version déployée : le script principal haché de Vite (/assets/index-XXXX.js) a changé dans index.html.
// Le hash suit tout changement de code ou de CSS (et la version, injectée au build) ; un rebuild identique le garde.
const SCRIPT = /\/assets\/index-[\w-]+\.js/;

// Le script de la version servie s'il diffère de `current`, sinon null. Null aussi si la réponse n'est pas un
// index.html de build (page d'erreur, dev) : jamais de bandeau sur un HTML inconnu.
export function staleBuild(html: string, current: string): string | null {
  const m = SCRIPT.exec(html);
  return m && m[0] !== current ? m[0] : null;
}

export const CHECK_EVERY_MS = 5 * 60_000;

// Vérifie au retour au premier plan, au retour du réseau, toutes les 5 min (page visible seulement) et à la demande
// (`check`, appelé quand le flux push se reconnecte : une mise à jour redémarre le service web et coupe le flux).
// Inerte en dev (script non haché). onStale reçoit le script de la nouvelle version.
export function watchUpdate(onStale: (script: string) => void): { stop: () => void; check: () => void } {
  const current = new URL(import.meta.url).pathname;
  if (!SCRIPT.test(current)) return { stop: () => {}, check: () => {} };
  const check = async () => {
    if (document.visibilityState !== 'visible') return;
    try {
      const r = await fetch('/', { cache: 'no-store' });
      const next = r.ok ? staleBuild(await r.text(), current) : null;
      if (next) onStale(next);
    } catch {
      // serveur en cours de redémarrage ou réseau coupé : vérification suivante
    }
  };
  const run = () => void check();
  const id = setInterval(run, CHECK_EVERY_MS);
  document.addEventListener('visibilitychange', run);
  window.addEventListener('online', run);
  return {
    stop() {
      clearInterval(id);
      document.removeEventListener('visibilitychange', run);
      window.removeEventListener('online', run);
    },
    check: run,
  };
}
