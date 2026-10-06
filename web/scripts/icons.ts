// Icônes PNG de la PWA (manifest, écran d'accueil iOS) produites depuis public/icons/icon.svg avec Chromium.
// Usage : cd web && node scripts/icons.ts   (résultat versionné : ce script n'est lancé qu'en cas de changement d'icône)
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const dir = new URL('../public/icons/', import.meta.url);
const svg = readFileSync(new URL('icon.svg', dir), 'utf8');
// maskable : l'icône dans la zone sûre (80 %) sur fond plein ; apple-touch : fond plein, iOS arrondit lui-même.
const OUT = [
  { file: 'icon-192.png', size: 192, pad: 0, bg: 'transparent' },
  { file: 'icon-512.png', size: 512, pad: 0, bg: 'transparent' },
  { file: 'icon-maskable-512.png', size: 512, pad: 0.1, bg: '#2a6fdb' },
  { file: 'apple-touch-icon.png', size: 180, pad: 0.06, bg: '#2a6fdb' },
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const o of OUT) {
  const inner = Math.round(o.size * (1 - 2 * o.pad));
  await page.setViewportSize({ width: o.size, height: o.size });
  await page.setContent(
    `<html><body style="margin:0;background:${o.bg};display:grid;place-items:center;width:${o.size}px;height:${o.size}px">` +
      svg.replace('<svg ', `<svg width="${inner}" height="${inner}" `) +
      '</body></html>',
  );
  await page.screenshot({ path: new URL(o.file, dir).pathname, omitBackground: o.bg === 'transparent' });
}
await browser.close();
