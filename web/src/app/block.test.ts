import { describe, expect, it } from 'vitest';
import type { FiltersApi, SenderEntry, SenderKind } from '../jmap/filters';
import { applySender, blockTarget, canBlock, canBlockDomain } from './block';

describe('blockTarget', () => {
  const mine = ['moi@ici.fr'];
  it('dernier expéditeur qui n’est pas l’utilisateur (casse ignorée)', () =>
    expect(blockTarget([{ from: [{ email: 'a@x.fr' }] }, { from: [{ email: 'Moi@Ici.fr' }] }], mine)).toBe('a@x.fr'));
  it('tout est de moi : null', () => expect(blockTarget([{ from: [{ email: 'Moi@Ici.fr' }] }], mine)).toBeNull());
  it('from null ignoré', () => expect(blockTarget([{ from: [{ email: 'b@y.fr' }] }, { from: null }], mine)).toBe('b@y.fr'));
  it('adresse en minuscules', () => expect(blockTarget([{ from: [{ email: 'A@X.fr' }] }], mine)).toBe('a@x.fr'));
});

describe('canBlock', () => {
  it('faux dans Envoyés et Brouillons', () => {
    expect(canBlock('sent', 'a@x.fr', false)).toBe(false);
    expect(canBlock('drafts', 'a@x.fr', false)).toBe(false);
  });
  it('faux sur une boîte partagée ou sans cible', () => {
    expect(canBlock('inbox', 'a@x.fr', true)).toBe(false);
    expect(canBlock('inbox', null, false)).toBe(false);
  });
  it('vrai sinon (y compris hors dossier)', () => {
    expect(canBlock('inbox', 'a@x.fr', false)).toBe(true);
    expect(canBlock(null, 'a@x.fr', false)).toBe(true);
  });
});

describe('canBlockDomain', () => {
  const mine = ['moi@ici.fr'];
  it('refusé : messagerie grand public, son domaine, un sous-domaine du sien', () => {
    expect(canBlockDomain('a@gmail.com', mine)).toBe(false);
    expect(canBlockDomain('a@ici.fr', mine)).toBe(false);
    expect(canBlockDomain('a@ici.fr', ['moi@rh.ici.fr'])).toBe(false);
  });
  it('permis : domaine tiers', () => expect(canBlockDomain('a@x.fr', mine)).toBe(true));
});

function fake(other: SenderEntry[]) {
  const log: string[] = [];
  const api = {
    senders: async (_k: SenderKind) => other,
    addSender: async (k: SenderKind, address: string) => (log.push(`add ${k} ${address}`), { id: 'new', address }),
    removeSender: async (k: SenderKind, id: string) => void log.push(`remove ${k} ${id}`),
    swapSender: async (k: SenderKind, address: string, rid: string) => (log.push(`swap ${k} ${address} ${rid}`), { id: 'new', address }),
  } as unknown as FiltersApi;
  const act = async (a: { type: string }, ids: string[], only?: { from: string; except: string[] }) => {
    log.push(`act ${a.type} ${ids} ${only?.from} ${only?.except}`);
    return async () => void log.push('undo move');
  };
  return { api, act, log };
}

describe('applySender', () => {
  it('ajoute puis déplace ; Annuler retire l’entrée puis annule le déplacement', async () => {
    const f = fake([]);
    const r = await applySender('blocked', 'a@x.fr', 't1', ['moi@ici.fr'], f.api, f.act);
    expect(r.kind).toBe('done');
    if (r.kind === 'done') await r.undo();
    expect(f.log).toEqual(['add blocked a@x.fr', 'act spam t1 a@x.fr moi@ici.fr', 'remove blocked new', 'undo move']);
  });
  it('même entrée dans l’autre liste : échange, Annuler la remet', async () => {
    const f = fake([{ id: 's1', address: 'a@x.fr' }]);
    const r = await applySender('blocked', 'a@x.fr', 't1', [], f.api, f.act);
    if (r.kind === 'done') await r.undo();
    expect(f.log).toEqual(['swap blocked a@x.fr s1', 'act spam t1 a@x.fr ', 'remove blocked new', 'add safe a@x.fr', 'undo move']);
  });
  it('couverte par un domaine de l’autre liste : refus sans rien écrire', async () => {
    const f = fake([{ id: 's1', address: '@x.fr' }]);
    expect(await applySender('blocked', 'a@x.fr', 't1', [], f.api, f.act)).toEqual({ kind: 'covered', domain: '@x.fr' });
    expect(f.log).toEqual([]);
  });
  it('échec du déplacement : l’entrée est annulée', async () => {
    const f = fake([]);
    await expect(applySender('safe', 'a@x.fr', 't1', [], f.api, async () => { throw new Error('x'); })).rejects.toThrow('x');
    expect(f.log).toEqual(['add safe a@x.fr', 'remove safe new']);
  });
});
