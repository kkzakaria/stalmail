import { describe, expect, it } from 'vitest';
import { staleBuild } from './update';

const html = (script: string) => `<!doctype html><html><head><script type="module" crossorigin src="${script}"></script></head><body><div id="root"></div></body></html>`;
const CURRENT = '/assets/index-CLYuPkWy.js';

describe('staleBuild', () => {
  it('autre hash : nouvelle version', () => expect(staleBuild(html('/assets/index-Zz_9-abc.js'), CURRENT)).toBe('/assets/index-Zz_9-abc.js'));
  it('même hash : rien', () => expect(staleBuild(html(CURRENT), CURRENT)).toBeNull());
  it('page d’erreur ou HTML de dev : rien', () => {
    expect(staleBuild('<h1>502 Bad Gateway</h1>', CURRENT)).toBeNull();
    expect(staleBuild(html('/src/main.tsx'), CURRENT)).toBeNull();
  });
});
