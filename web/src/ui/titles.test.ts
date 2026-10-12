import { expect, it } from 'vitest';

// Infobulles du prototype : tout bouton nommé par aria-label (bouton à icône) porte le même texte en title.
// Exceptions : l'interrupteur (libellé visible à côté) et le compte secondaire (nom affiché dans le bouton).
const files = import.meta.glob(['../**/*.tsx', '!../**/*.test.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

it('chaque bouton à icône a une infobulle', () => {
  const missing = Object.entries(files).flatMap(([f, src]) =>
    src.split('\n').filter((l) => /<button[^>]*aria-label=/.test(l) && !/title=/.test(l) && !/'switch|"um-secondary/.test(l)).map((l) => `${f}: ${l.trim().slice(0, 90)}`),
  );
  expect(missing).toEqual([]);
});
