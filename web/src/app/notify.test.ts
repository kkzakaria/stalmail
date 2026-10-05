import { describe, expect, it } from 'vitest';
import { summary } from './notify';

const mail = (name: string | null, subject: string | null, n = 1) => ({ id: `e${n}`, threadId: `t${n}`, from: name === null ? null : [{ name, email: `${name}@x.fr` }], subject });

describe('résumé des arrivées', () => {
  it('un message : expéditeur et objet ; plusieurs : nombre et premiers expéditeurs', () => {
    expect(summary([mail('Bob', 'Devis')])).toEqual({ title: 'Nouveau message — Bob', body: 'Devis' });
    expect(summary([mail(null, null)])).toEqual({ title: 'Nouveau message — expéditeur inconnu', body: '(sans objet)' });
    expect(summary([mail('Bob', 'a', 1), mail('Chloé', 'b', 2), mail('Dan', 'c', 3), mail('Eve', 'd', 4)])).toEqual({ title: '4 nouveaux messages', body: 'Bob, Chloé, Dan' });
  });
});
