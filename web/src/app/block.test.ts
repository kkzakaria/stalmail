import { describe, expect, it } from 'vitest';
import type { FiltersApi, SenderEntry, SenderKind } from '../jmap/filters';
import { applySender, blockTarget, canBlock, canBlockDomain, StillListed } from './block';

describe('blockTarget', () => {
  const mine = ['moi@ici.fr'];
  it('dernier expéditeur qui n’est pas l’utilisateur (casse ignorée)', () =>
    expect(blockTarget([{ from: [{ email: 'a@x.fr' }] }, { from: [{ email: 'Moi@Ici.fr' }] }], mine)).toBe('a@x.fr'));
  it('tout est de moi : null', () => expect(blockTarget([{ from: [{ email: 'Moi@Ici.fr' }] }], mine)).toBeNull());
  it('from null ignoré', () => expect(blockTarget([{ from: [{ email: 'b@y.fr' }] }, { from: null }], mine)).toBe('b@y.fr'));
  it('From mal formé : jamais une cible, on passe au précédent', () => {
    for (const bad of ['@gmail.com', 'a@', 'a@@x.fr', 'a@b@x.fr', 'sans-arobase', ' '])
      expect(blockTarget([{ from: [{ email: 'ok@x.fr' }] }, { from: [{ email: bad }] }], mine)).toBe('ok@x.fr');
    expect(blockTarget([{ from: [{ email: '@gmail.com' }] }], mine)).toBeNull();
  });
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
    expect(canBlockDomain('a@rh.ici.fr', mine)).toBe(false);
  });
  it('permis : domaine tiers', () => expect(canBlockDomain('a@x.fr', mine)).toBe(true));
});

function fake(other: SenderEntry[], same: SenderEntry[] = [], failRemove = false) {
  const log: string[] = [];
  const api = {
    senders: async (k: SenderKind) => (k === 'safe' ? other : same),
    addSender: async (k: SenderKind, address: string) => (log.push(`add ${k} ${address}`), { id: 'new', address }),
    removeSender: async (k: SenderKind, id: string) => { if (failRemove) throw new Error('rm'); log.push(`remove ${k} ${id}`); },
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
    expect(f.log.slice(0, 2)).toEqual(['add blocked a@x.fr', 'act spam t1 a@x.fr moi@ici.fr']);
    expect(f.log.slice(2).sort()).toEqual(['remove blocked new', 'undo move']);
  });
  it('même entrée dans l’autre liste : échange, Annuler la remet', async () => {
    const f = fake([{ id: 's1', address: 'a@x.fr' }]);
    const r = await applySender('blocked', 'a@x.fr', 't1', [], f.api, f.act);
    if (r.kind === 'done') await r.undo();
    expect(f.log.slice(0, 2)).toEqual(['swap blocked a@x.fr s1', 'act spam t1 a@x.fr ']);
    expect(f.log.slice(2).sort()).toEqual(['swap safe a@x.fr new', 'undo move']); // annulations indépendantes : ordre libre
  });
  it('relance après un échange partiel : adresse déjà dans la liste d’arrivée et encore dans l’autre → aucune création, un seul retrait', async () => {
    const f = fake([{ id: 's1', address: 'a@x.fr' }], [{ id: 'b1', address: 'a@x.fr' }]);
    const r = await applySender('blocked', 'a@x.fr', 't1', [], f.api, f.act);
    expect(r.kind).toBe('done');
    expect(f.log).toEqual(['remove safe s1', 'act spam t1 a@x.fr ']);
    if (r.kind === 'done') await r.undo();
    expect(f.log.slice(2).sort()).toEqual(['swap safe a@x.fr b1', 'undo move']);
  });
  it('couverte par un domaine de l’autre liste : refus sans rien écrire', async () => {
    const f = fake([{ id: 's1', address: '@x.fr' }]);
    expect(await applySender('blocked', 'a@x.fr', 't1', [], f.api, f.act)).toEqual({ kind: 'covered', domain: '@x.fr' });
    expect(f.log).toEqual([]);
  });
  it('adresse sûre dans un domaine bloqué : acceptée (la liste sûre l’emporte)', async () => {
    const f = fake([{ id: 'b1', address: '@x.fr' }]);
    const r = await applySender('safe', 'a@x.fr', 't1', [], f.api, f.act);
    expect(r.kind).toBe('done');
    expect(f.log).toEqual(['add safe a@x.fr', 'act inbox t1 a@x.fr ']);
  });
  it('échec du déplacement : l’entrée est annulée', async () => {
    const f = fake([]);
    await expect(applySender('safe', 'a@x.fr', 't1', [], f.api, async () => { throw new Error('x'); })).rejects.toThrow('x');
    expect(f.log).toEqual(['add safe a@x.fr', 'remove safe new']);
  });
  it('déjà dans la liste visée (casse ignorée) : pas de nouvel ajout, Annuler ne retire rien', async () => {
    const f = fake([], [{ id: 'b1', address: 'A@X.fr' }]);
    const r = await applySender('blocked', 'a@x.fr', 't1', [], f.api, f.act);
    if (r.kind === 'done') await r.undo();
    expect(f.log).toEqual(['act spam t1 a@x.fr ', 'undo move']);
  });
  it('refuse une entrée mal formée ou un domaine non autorisé, sans rien écrire', async () => {
    const f = fake([]);
    for (const [k, e] of [['blocked', '@gmail.com'], ['blocked', '@ici.fr'], ['blocked', '@rh.ici.fr'], ['safe', '@x.fr'], ['blocked', 'a@'], ['blocked', 'A@x.fr']] as const)
      await expect(applySender(k, e, 't1', ['moi@ici.fr'], f.api, f.act)).rejects.toThrow();
    expect(f.log).toEqual([]);
    await expect(applySender('blocked', '@x.fr', 't1', ['moi@ici.fr'], f.api, f.act)).resolves.toMatchObject({ kind: 'done' });
  });
  it('Annuler : les deux annulations sont tentées même si la première échoue, puis l’erreur est relancée', async () => {
    const f = fake([], [], true);
    const r = await applySender('blocked', 'a@x.fr', 't1', [], f.api, f.act);
    if (r.kind !== 'done') throw new Error('x');
    await expect(r.undo()).rejects.toThrow('rm');
    expect(f.log).toContain('undo move');
  });
  it('échec du déplacement et du retrait de l’entrée : StillListed', async () => {
    const f = fake([], [], true);
    await expect(applySender('safe', 'a@x.fr', 't1', [], f.api, async () => { throw new Error('x'); })).rejects.toBeInstanceOf(StillListed);
  });
});
