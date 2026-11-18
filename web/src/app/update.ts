// Nouvelle version déployée : le script principal haché de Vite (/assets/index-XXXX.js) a changé dans index.html.
// Le hash suit tout changement de code ou de CSS (et la version, injectée au build) ; un rebuild identique le garde.
const SCRIPT = /\/assets\/index-[\w-]+\.js/;

// Faux si la réponse n'est pas un index.html de build (page d'erreur, dev) : jamais de bandeau sur un HTML inconnu.
export function staleBuild(html: string, current: string): boolean {
  const m = SCRIPT.exec(html);
  return !!m && m[0] !== current;
}

// Au retour au premier plan et toutes les 30 min, page visible seulement. Inerte en dev (script non haché).
export function watchUpdate(onStale: () => void): () => void {
  const current = new URL(import.meta.url).pathname;
  if (!SCRIPT.test(current)) return () => {};
  const check = async () => {
    if (document.visibilityState !== 'visible') return;
    try {
      const r = await fetch('/', { cache: 'no-store' });
      if (r.ok && staleBuild(await r.text(), current)) onStale();
    } catch {
      // serveur en cours de redémarrage ou réseau coupé : vérification suivante
    }
  };
  const id = setInterval(() => void check(), 30 * 60_000);
  document.addEventListener('visibilitychange', check);
  return () => {
    clearInterval(id);
    document.removeEventListener('visibilitychange', check);
  };
}
