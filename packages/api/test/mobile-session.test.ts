import { describe, expect, it } from 'vitest';
import { createNativeSession, type SessionBackend, type SessionValues } from '../../mobile/src/session.ts';

const PRIMARY = 'connexion-inventee-' + 'a'.repeat(32);
const MANAGEMENT = 'direction-inventee-' + 'b'.repeat(32);
const empty = (): SessionValues => ({ primary: null, management: null });
const defer = <T>() => { let resolve!: (value: T) => void; let reject!: (reason: Error) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const backend = (values = empty(), initialized = true) => {
  let saved = { ...values };
  const writes: SessionValues[] = [];
  const store: SessionBackend = {
    read: async () => ({ initialized, ...saved, launchId: 'lancement-invente-1' }),
    write: async (value) => { saved = { ...value }; initialized = true; writes.push({ ...value }); },
  };
  return { store, writes, saved: () => ({ ...saved }) };
};

describe('NAT02 · accès durable dans le rangement natif protégé', () => {
  it('[R16] attend une lecture lente et ne rend aucun accès avant sa fin', async () => {
    const read = defer<unknown>();
    const t = backend();
    t.store.read = () => read.promise;
    const session = createNativeSession(t.store);
    expect(() => session.get('primary')).toThrow('connexion_indisponible');
    expect(t.writes).toEqual([]);
    read.resolve({ initialized: true, primary: PRIMARY, management: null, launchId: 'lancement-invente-1' });
    await session.ready;
    expect(session.get('primary')).toBe(PRIMARY);
  });

  it('[R13] ne retire une ancienne clé de localStorage qu’après son rangement protégé, sans l’y réécrire', async () => {
    const write = defer<void>();
    const t = backend(empty(), false);
    const memory = new Map([['aimmo.cle', PRIMARY], ['aimmo.cle.direction', MANAGEMENT]]);
    let writesInClear = 0;
    const legacy = { getItem: (key: string) => memory.get(key) ?? null, removeItem: (key: string) => { memory.delete(key); }, setItem: () => { writesInClear++; } };
    t.store.write = async (values) => { t.writes.push({ ...values }); await write.promise; };
    const session = createNativeSession(t.store, legacy);
    await Promise.resolve();
    await Promise.resolve();
    expect(memory.get('aimmo.cle')).toBe(PRIMARY);
    expect(t.writes).toEqual([{ primary: PRIMARY, management: MANAGEMENT }]);
    write.resolve();
    await session.ready;
    expect(memory.size).toBe(0);
    expect(writesInClear).toBe(0);
    expect(session.get('primary')).toBe(PRIMARY);
  });

  it('[R16] une écriture refusée ne remplace pas la connexion et ne résout jamais comme une réussite', async () => {
    const t = backend();
    const session = createNativeSession(t.store);
    await session.ready;
    const write = defer<void>();
    t.store.write = () => write.promise;
    let success = false;
    const kept = session.set('primary', PRIMARY).then(() => { success = true; });
    await Promise.resolve();
    expect(session.get('primary')).toBeNull();
    expect(success).toBe(false);
    write.reject(new Error('panne inventée'));
    await expect(kept).rejects.toThrow('connexion_indisponible');
    expect(success).toBe(false);
    expect(session.get('primary')).toBeNull();
  });

  it('[R16] deux accès reçus ensemble se rangent en une seule écriture, ou aucun ne change', async () => {
    const t = backend();
    const session = createNativeSession(t.store);
    await session.ready;
    t.store.write = async () => { throw new Error('panne inventée'); };
    await expect(session.replace({ primary: PRIMARY, management: MANAGEMENT })).rejects.toThrow('connexion_indisponible');
    expect(session.get('primary')).toBeNull();
    expect(session.get('management')).toBeNull();
    t.store.write = async (values) => { t.writes.push({ ...values }); };
    await session.replace({ primary: PRIMARY, management: MANAGEMENT });
    expect(t.writes).toEqual([{ primary: PRIMARY, management: MANAGEMENT }]);
    expect(session.get('management')).toBe(MANAGEMENT);
  });

  it('[R16] la relance retrouve la connexion rangée ; une sortie réussie reste une sortie après relance', async () => {
    const t = backend();
    const first = createNativeSession(t.store);
    await first.ready;
    await first.set('primary', PRIMARY);
    await first.set('management', MANAGEMENT);
    const again = createNativeSession(t.store);
    await again.ready;
    expect(again.get('primary')).toBe(PRIMARY);
    expect(again.get('management')).toBe(MANAGEMENT);
    await again.forget();
    const signedOut = createNativeSession(t.store);
    await signedOut.ready;
    expect(signedOut.get('primary')).toBeNull();
    expect(signedOut.get('management')).toBeNull();
  });

  it('[R16] une clé refusée est inutilisable aussitôt et retirée seule du rangement protégé', async () => {
    const t = backend({ primary: PRIMARY, management: MANAGEMENT });
    const session = createNativeSession(t.store);
    await session.ready;
    const forget = session.forget(PRIMARY);
    expect(session.get('primary')).toBeNull();
    expect(session.get('management')).toBe(MANAGEMENT);
    await forget;
    expect(t.saved()).toEqual({ primary: null, management: MANAGEMENT });
  });

  it('[R16] une sortie pendant une écriture empêche cette écriture de reconnecter ensuite', async () => {
    const t = backend();
    const write = defer<void>();
    let first = true;
    t.store.write = async (values) => { t.writes.push({ ...values }); if (first) { first = false; await write.promise; } };
    const session = createNativeSession(t.store);
    await session.ready;
    const pending = session.set('primary', PRIMARY);
    await new Promise((resolve) => setImmediate(resolve));
    expect(t.writes[0]).toEqual({ primary: PRIMARY, management: null });
    const gone = session.forget();
    write.resolve();
    expect((await Promise.allSettled([pending, gone])).map((r) => r.status)).toEqual(['rejected', 'fulfilled']);
    expect(session.get('primary')).toBeNull();
    expect(t.writes.at(-1)).toEqual(empty());
  });

  it('[R16] un rangement déjà initialisé ne réimporte jamais une ancienne clé en clair', async () => {
    const t = backend();
    const memory = new Map([['aimmo.cle', PRIMARY]]);
    const session = createNativeSession(t.store, { getItem: (key) => memory.get(key) ?? null, removeItem: (key) => { memory.delete(key); } });
    await session.ready;
    expect(session.get('primary')).toBeNull();
    expect(t.writes).toEqual([]);
    expect(memory.size).toBe(0);
  });

  it('[R13] une lecture ou une migration refusée ferme l’accès et rend seulement un code fermé', async () => {
    const t = backend(empty(), false);
    t.store.write = async () => { throw new Error('détail inventé qui reste privé'); };
    const session = createNativeSession(t.store, { getItem: () => PRIMARY, removeItem: () => { throw new Error('Ne doit pas retirer avant rangement'); } });
    await expect(session.ready).rejects.toThrow('connexion_indisponible');
    expect(() => session.get('primary')).toThrow('connexion_indisponible');
    await expect(session.set('primary', PRIMARY)).rejects.toThrow('connexion_indisponible');
  });
  it('[R13] refuse les valeurs natives mal formées et toutes les écritures invalides sans toucher le rangement', async () => {
    for (const raw of [null, [], { initialized: 'oui' }, { initialized: true, primary: 'court', management: null, launchId: 'lancement-invente' }, { initialized: true, primary: null, management: null, launchId: 'mauvais identifiant' }]) {
      const session = createNativeSession({ read: async () => raw, write: async () => { throw new Error('ne doit pas écrire'); } });
      await expect(session.ready).rejects.toThrow('connexion_indisponible');
    }
    const t = backend(), session = createNativeSession(t.store);
    await session.ready;
    for (const bad of ['court', 'a'.repeat(4097), 'a'.repeat(32) + '\n']) await expect(session.set('primary', bad)).rejects.toThrow('connexion_indisponible');
    await expect(session.replace({ primary: PRIMARY, management: 'court' })).rejects.toThrow('connexion_indisponible');
    expect(t.writes).toEqual([]);
  });

});
