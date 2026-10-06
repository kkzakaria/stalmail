// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { applyTheme } from './theme';

describe('thème', () => {
  it('suit le thème choisi : attribut du document et couleur de la barre du système', () => {
    document.head.innerHTML = '<meta name="theme-color" content="#f6f6f4">';
    applyTheme('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.querySelector('meta[name="theme-color"]')!.getAttribute('content')).toBe('#0e0f12');
    applyTheme('light');
    expect(document.querySelector('meta[name="theme-color"]')!.getAttribute('content')).toBe('#f6f6f4');
  });
});
