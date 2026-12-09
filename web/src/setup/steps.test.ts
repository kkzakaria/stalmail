import { describe, expect, it } from 'vitest';
import { STEPS, codeInput, nextLabel, progress } from './steps';

describe('steps', () => {
  it('progress va de 0 à 100, en croissant', () => {
    expect(progress('welcome')).toBe(0);
    expect(progress('done')).toBe(100);
    const p = STEPS.map(progress);
    expect(p).toEqual([...p].sort((a, b) => a - b));
    expect(new Set(p).size).toBe(STEPS.length);
  });
  it('codeInput met en forme', () => {
    expect(codeInput('abcdeab')).toBe('ABCDE-AB');
    expect(codeInput('abc de-fghij kl')).toBe('ABCDE-FGHIJ');
    expect(codeInput('abcde')).toBe('ABCDE');
    expect(codeInput('')).toBe('');
  });
  it('nextLabel', () => {
    expect(nextLabel('checks')).toBe('Installer');
  });
});
