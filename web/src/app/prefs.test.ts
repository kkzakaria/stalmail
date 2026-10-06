// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

beforeEach(() => {
  localStorage.clear();
  vi.resetModules(); // valeur courante relue du stockage à chaque test
});

describe('préférences de l’appareil', () => {
  it('défauts, puis valeurs enregistrées relues', async () => {
    const p = await import('./prefs');
    expect(p.getPrefs()).toEqual(p.DEFAULT_PREFS);
    p.setPrefs({ accent: '#1f8a5b', density: 'comfy', blockImages: false });
    expect(JSON.parse(localStorage.getItem('stalmail.prefs')!)).toMatchObject({ accent: '#1f8a5b', density: 'comfy', blockImages: false });
    vi.resetModules();
    expect((await import('./prefs')).getPrefs()).toMatchObject({ accent: '#1f8a5b', density: 'comfy', blockImages: false, notify: false });
  });
  it('valeurs inconnues ou illisibles : défauts (pas de couleur ni de police arbitraire injectée dans le CSS)', async () => {
    const { sanitizePrefs, DEFAULT_PREFS } = await import('./prefs');
    expect(sanitizePrefs({ accent: 'red;background:url(x)', density: 'huge', listWidth: 9999, notify: 'yes', font: "x'; }" })).toEqual({ ...DEFAULT_PREFS, listWidth: 460 });
    for (const listWidth of [null, '', true]) expect(sanitizePrefs({ listWidth }).listWidth).toBe(DEFAULT_PREFS.listWidth);
    localStorage.setItem('stalmail.prefs', '{pas du json');
    expect((await import('./prefs')).getPrefs()).toEqual(DEFAULT_PREFS);
  });
  it('apparence appliquée au document', async () => {
    const { applyAppearance, DEFAULT_PREFS } = await import('./prefs');
    applyAppearance({ ...DEFAULT_PREFS, accent: '#7a5ae0', density: 'compact', listWidth: 360, font: 'inter' });
    const s = document.documentElement.style;
    expect([s.getPropertyValue('--accent'), s.getPropertyValue('--row-pad-y'), s.getPropertyValue('--list-w')]).toEqual(['#7a5ae0', '7px', '360px']);
    expect(s.getPropertyValue('--ui-font')).toMatch(/^'Inter Tight Variable', /);
  });
});
