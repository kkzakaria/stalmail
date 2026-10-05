// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { frameDoc } from './MessageBody';

const csp = (allowRemote: boolean) => {
  const d = new DOMParser().parseFromString(frameDoc('<p>x</p>', allowRemote), 'text/html');
  const first = d.head.firstElementChild;
  return { first, content: first?.getAttribute('content') ?? '' };
};

describe('frameDoc : CSP de l’iframe', () => {
  it('la CSP est le premier élément du head et ferme formulaires et base', () => {
    for (const allow of [false, true]) {
      const { first, content } = csp(allow);
      expect(first?.getAttribute('http-equiv')).toBe('Content-Security-Policy');
      expect(content).toContain("default-src 'none'");
      expect(content).toContain("form-action 'none'");
      expect(content).toContain("base-uri 'none'");
    }
  });
  it('https: dans img-src seulement après consentement', () => {
    expect(csp(false).content).not.toContain('https:');
    expect(csp(true).content).toContain('https:');
  });
});
