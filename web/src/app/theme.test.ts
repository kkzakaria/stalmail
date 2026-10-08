// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { applyTheme } from './theme';

describe('thème', () => {
  it('suit le thème choisi : attribut du document et couleur de la barre du système', () => {
    document.head.innerHTML = '<meta name="theme-color" content="#f6f6f4" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#0e0f12" media="(prefers-color-scheme: dark)">';
    const colors = () => [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.getAttribute('content'));
    applyTheme('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(colors()).toEqual(['#0e0f12', '#0e0f12']); // thème choisi, quel que soit celui du système
    applyTheme('light');
    expect(colors()).toEqual(['#f6f6f4', '#f6f6f4']);
  });
});
