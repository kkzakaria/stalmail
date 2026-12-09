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

import { pollGaveUp, ptrOk, suggestHostname } from './steps';
describe('helpers', () => {
  it('ptrOk ignore le point final et la casse', () => {
    expect(ptrOk('Mail.Exemple.fr.', 'mail.exemple.fr')).toBe(true);
    expect(ptrOk('autre.fr', 'mail.exemple.fr')).toBe(false);
    expect(ptrOk('', 'mail.exemple.fr')).toBe(false);
  });
  it('suggestHostname', () => {
    expect(suggestHostname(' exemple.fr ')).toBe('mail.exemple.fr');
    expect(suggestHostname('')).toBe('');
  });
  it('pollGaveUp après 5 minutes', () => {
    expect(pollGaveUp(null, 1e9)).toBe(false);
    expect(pollGaveUp(1000, 1000 + 299_000)).toBe(false);
    expect(pollGaveUp(1000, 1000 + 300_000)).toBe(true);
  });
});

import { localPartError, passwordError } from './steps';
describe('compte', () => {
  it('localPartError : même jeu de caractères qu’install.sh', () => {
    for (const ok of ['', 'marie', 'a.b+c', 'x_y-z%1']) expect(localPartError(ok)).toBe('');
    for (const ko of ['.marie', 'marie.', 'zoé', 'a b', "o'brien", 'a@b']) expect(localPartError(ko)).not.toBe('');
  });
  it('passwordError : longueur et confirmation', () => {
    expect(passwordError('', '')).toBe('');
    expect(passwordError('court', '')).toBe('');
    expect(passwordError('court', 'court')).toMatch(/12 caractères/);
    expect(passwordError('abcdefghijkl', 'abcdefghijkm')).toBe('Les deux mots de passe ne sont pas identiques.');
    expect(passwordError('abcdefghijkl', '')).toBe('');
    expect(passwordError('abcdefghijkl', 'abcdefghijkl')).toBe('');
    expect(passwordError("abcdef'ghijkl", '')).toMatch(/apostrophe/);
    expect(passwordError('a'.repeat(129), '')).toMatch(/128/);
    expect(passwordError('a'.repeat(128), 'a'.repeat(128))).toBe('');
  });
});
