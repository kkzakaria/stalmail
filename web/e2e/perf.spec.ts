import { expect, test } from '@playwright/test';
import { env, expectInbox, messages, signIn } from './helpers';
import { seed } from './seed';

// Protocole de performance (spec §8.3) sur le compte « perf » (aucun autre scénario ne l'utilise).
// Palier de la CI : 3 000 lignes chargées. Mesure manuelle des autres paliers :
// PERF_SEED=10000 PERF_ROWS=5000 (et PERF_SEED=50000) via tests/e2e-web.sh.
const ROWS = Number(process.env.PERF_ROWS ?? 3000);
const SEED = Number(process.env.PERF_SEED ?? ROWS + 100);

declare global {
  interface Window { __long: number[]; __events: { name: string; duration: number }[] }
}

test(`performance de la liste (spec §8.3) : ${ROWS} lignes, INP sur j < 100 ms, aucune tâche longue > 100 ms au défilement`, async ({ page }, info) => {
  test.setTimeout(900_000);
  await seed(env('E2E_PERF_EMAIL'), env('E2E_PERF_PASSWORD'), SEED);
  await signIn(page, env('E2E_PERF_EMAIL'), env('E2E_PERF_PASSWORD'));
  await expectInbox(page);
  const rows = messages(page).getByRole('option');
  await expect(rows.first()).toBeVisible({ timeout: 30_000 });

  // Défilement jusqu'au palier, tâches longues relevées pendant tout le défilement (chargement des pages compris).
  await page.evaluate(() => {
    window.__long = [];
    new PerformanceObserver((l) => window.__long.push(...l.getEntries().map((e) => e.duration))).observe({ type: 'longtask' });
  });
  // Liste virtualisée : seules les lignes visibles sont dans le DOM ; data-loaded donne le nombre de lignes chargées.
  const scroller = page.locator('.list-rows');
  const loadedRows = async () => Number(await page.locator('[role=listbox]').getAttribute('data-loaded'));
  for (let n = await loadedRows(), stall = 0; n < ROWS && stall < 50; ) {
    await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await page.waitForTimeout(150);
    const m = await loadedRows();
    stall = m === n ? stall + 1 : 0;
    n = m;
  }
  const loaded = await loadedRows();
  const longTasks = await page.evaluate(() => window.__long);

  // Clavier (spec §7.5) : depuis la recherche, Tab atteint la liste virtualisée même défilée.
  await page.getByLabel('Rechercher dans les messages').focus();
  let reached = false;
  for (let i = 0; i < 20 && !reached; i++) {
    await page.keyboard.press('Tab');
    reached = await page.evaluate(() => document.activeElement?.getAttribute('role') === 'option');
  }
  expect(reached).toBe(true);
  // Ligne focalisée retirée du rendu par la molette : les flèches continuent depuis la liste.
  await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight / 2));
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('listbox');
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('option');

  // INP sur j : durée des évènements clavier (Event Timing), du keydown à l'image suivante.
  await page.evaluate(() => {
    window.__events = [];
    new PerformanceObserver((l) => window.__events.push(...l.getEntries().map((e) => ({ name: e.name, duration: e.duration })))).observe({ type: 'event', durationThreshold: 16, buffered: false } as PerformanceObserverInit);
  });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()); // focus hors champ : les raccourcis sont actifs
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('j');
    await page.waitForTimeout(300);
  }
  const keys = await page.evaluate(() => window.__events.filter((e) => e.name.startsWith('key')).map((e) => e.duration));
  // Event Timing ignore les évènements < 16 ms : keys peut être vide (inpJ = 0) ; l'URL et le focus prouvent que j a agi.
  await expect(page).toHaveURL(/\/mail\/inbox\/.+/);
  await expect(messages(page).locator('[role=option][aria-selected=true]')).toBeFocused();
  // Position pour lecteur d'écran (Review Focus) : aria-setsize d'une ligne rendue couvre au moins les lignes chargées.
  expect(Number(await rows.first().getAttribute('aria-setsize'))).toBeGreaterThanOrEqual(loaded);
  const metrics = {
    rows: loaded,
    domNodes: await page.evaluate(() => document.getElementsByTagName('*').length),
    longTaskMax: Math.max(0, ...longTasks),
    longTaskCount: longTasks.length,
    inpJ: Math.max(0, ...keys),
    heapMB: await page.evaluate(() => Math.round(((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1e6)),
  };
  console.log('perf', JSON.stringify(metrics));
  await info.attach('perf.json', { body: JSON.stringify(metrics, null, 2), contentType: 'application/json' });
  expect(loaded).toBeGreaterThanOrEqual(ROWS);
  expect(metrics.inpJ).toBeLessThan(100);
  expect(metrics.longTaskMax).toBeLessThanOrEqual(100);
});
