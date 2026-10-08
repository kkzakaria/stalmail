import { afterEach, describe, expect, it, vi } from 'vitest';
import { chime, summary } from './notify';

const mail = (name: string | null, subject: string | null, n = 1) => ({ id: `e${n}`, threadId: `t${n}`, from: name === null ? null : [{ name, email: `${name}@x.fr` }], subject });

describe('résumé des arrivées', () => {
  it('un message : expéditeur et objet ; plusieurs : nombre et premiers expéditeurs', () => {
    expect(summary([mail('Bob', 'Devis')])).toEqual({ title: 'Nouveau message — Bob', body: 'Devis' });
    expect(summary([mail(null, null)])).toEqual({ title: 'Nouveau message — expéditeur inconnu', body: '(sans objet)' });
    expect(summary([mail('Bob', 'a', 1), mail('Chloé', 'b', 2), mail('Dan', 'c', 3), mail('Eve', 'd', 4)])).toEqual({ title: '4 nouveaux messages', body: 'Bob, Chloé, Dan' });
  });
});

describe('son', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('une rafale d’arrivées ne sonne qu’une fois (10 s entre deux sons)', () => {
    let played = 0;
    const node = { connect: () => node, frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, start: () => played++, stop() {}, type: '' };
    vi.stubGlobal('AudioContext', class { state = 'running'; currentTime = 0; destination = {}; resume = async () => {}; createOscillator = () => node; createGain = () => node; });
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    chime();
    chime();
    vi.setSystemTime(111_000);
    chime();
    vi.useRealTimers();
    expect(played).toBe(2);
  });
});
