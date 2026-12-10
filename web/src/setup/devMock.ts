// Maquette de /setup/api pour regarder l'assistant sans serveur : `npx vite --config vite.setup.config.ts`,
// puis /setup/setup.html?mock=<écran> (welcome — avec #suite : reprise après bascule —, domain409, account, checks, install, install-error, switching, dns, done).
// Branchée seulement par le serveur de dev (apply: 'serve') : rien de ceci n'entre dans dist-setup.
import type { Plugin } from 'vite';

const D = 'locagesst.com';
const H = `mail.${D}`;
const RSA = 'v=DKIM1; k=rsa; h=sha256; p=' + 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA'.padEnd(392, 'q3Xz7Lw9');
const RECORDS = [
  { name: D, type: 'MX', value: `10 ${H}.`, ok: false },
  { name: D, type: 'TXT', value: 'v=spf1 mx -all', ok: false },
  { name: H, type: 'TXT', value: 'v=spf1 a -all', ok: false },
  { name: `v1-ed25519-20261209._domainkey.${D}`, type: 'TXT', value: 'v=DKIM1; k=ed25519; h=sha256; p=Xq1n0e7Lr9b8V2yJm4cT5uKfA3dHs6gWzPiQoEtRvY0=', ok: false },
  { name: `v1-rsa-20261209._domainkey.${D}`, type: 'TXT', value: RSA, ok: false },
  { name: `_dmarc.${D}`, type: 'TXT', value: `v=DMARC1; p=reject; rua=mailto:postmaster@${D}; ruf=mailto:postmaster@${D}`, ok: false },
  { name: `mta-sts.${D}`, type: 'CNAME', value: `${H}.`, ok: false },
  { name: `_mta-sts.${D}`, type: 'TXT', value: 'v=STSv1; id=4120861725436197318', ok: false },
  { name: `_smtp._tls.${D}`, type: 'TXT', value: `v=TLSRPTv1; rua=mailto:postmaster@${D}`, ok: false },
  { name: `autoconfig.${D}`, type: 'CNAME', value: `${H}.`, ok: false },
  { name: `autodiscover.${D}`, type: 'CNAME', value: `${H}.`, ok: false },
  { name: H, type: 'A', value: '203.0.113.7', ok: true },
];
const LOG = Array.from({ length: 40 }, (_, i) => `[${String(i).padStart(2, '0')}] ${['Téléchargement des images', 'Création des volumes', 'Démarrage de Stalwart', 'Configuration du domaine', 'Génération des clés DKIM'][i % 5]}… ok`);

function state(mock: string) {
  const step = mock === 'switching' ? 'install' : mock.replace(/-error|409$/, '');
  return {
    step: step || 'welcome',
    answers: { domain: D, hostname: H, name: 'Marie', email: `marie@${D}` },
    log: step === 'install' ? LOG : [],
    error: mock === 'install-error' ? 'compose up: stalmail-web exited with code 1' : null,
    running: mock === 'install',
    switching: mock === 'switching',
    ip: '203.0.113.7',
    hostname: H,
  };
}

export const setupMock = (): Plugin => ({
  name: 'setup-mock',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/setup/api', (req, res) => {
      const mock = new URL(req.headers.referer ?? 'http://x/').searchParams.get('mock') ?? 'welcome';
      const send = (code: number, body: unknown) => {
        res.statusCode = code;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(body));
      };
      const route = `${req.method} ${req.url}`;
      if (route === 'GET /state') return send(200, state(mock));
      if (route === 'POST /domain' && mock === 'domain409') return send(409, { error: 'nom introuvable', ip: '203.0.113.7' });
      if (route === 'POST /checks') return send(200, { port25: 'closed', ptr: '', a: '203.0.113.7', diskOk: true });
      if (route === 'GET /dns' || route === 'POST /dns/refresh') return send(200, { records: RECORDS, readable: true });
      if (route === 'GET /summary') return send(200, { webmail: `https://${H}/`, admin: `https://${H}:8443/admin`, email: `marie@${D}`, checks: { port25: 'ok', ptr: H }, dnsMissing: [] });
      send(200, {});
    });
  },
});
