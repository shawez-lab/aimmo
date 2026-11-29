import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { NATIVE_APP_JS } from '../app/fichiers.ts';
import { createNativeSession, type SessionValues } from '../../mobile/src/session.ts';

// Accès synthétiques en mémoire ; aucune requête ne quitte ce test.
const OLD = { primary: 'ancienne-connexion-inventee-' + 'a'.repeat(32), management: 'ancienne-direction-inventee-' + 'b'.repeat(32) };
const NEXT = { primary: 'nouvelle-connexion-inventee-' + 'c'.repeat(32), management: 'nouvelle-direction-inventee-' + 'd'.repeat(32) };
const empty = (): SessionValues => ({ primary: null, management: null });
const defer = () => { let resolve!: (value: boolean) => void; let reject!: (error: Error) => void; const promise = new Promise<boolean>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
function between(start: string, end: string): string {
  const from = NATIVE_APP_JS.indexOf(start), to = NATIVE_APP_JS.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error('Le vrai parcours natif doit rester audité.');
  return NATIVE_APP_JS.slice(from, to);
}
async function harness(initial: SessionValues = OLD) {
  let saved = { ...initial };
  const writes: SessionValues[] = [], privateCalls: string[] = [], entered: string[] = [];
  const backend = { read: async () => ({ initialized: true, ...saved, launchId: 'lancement-invente-0001' }), write: async (values: SessionValues) => { saved = { ...values }; writes.push({ ...values }); } };
  const auth = createNativeSession(backend); await auth.ready;
  const privateErase = defer();
  const elements = new Map<string, { hidden: boolean; textContent: string; addEventListener: (_event: string, handler: () => void) => void }>();
  let logout!: () => void, screen = 'accueil';
  const context: any = {
    AIMMO_NATIVE_AUTH: auth, Promise,
    OLD_PRIMARY: initial.primary,
    localStorage: { removeItem: () => {} },
    offline: (work: (privateStore: { oublier: (key: string) => Promise<boolean> }) => Promise<boolean>) => Promise.resolve(work({ oublier: (key) => { privateCalls.push(key); return privateErase.promise; } })),
    $: (id: string) => {
      if (!elements.has(id)) elements.set(id, { hidden: false, textContent: 'Vue inventée', addEventListener: (_event, handler) => { if (id === 'sortir') logout = handler; } });
      return elements.get(id);
    },
    wipe: () => {}, show: (id: string) => { screen = id; },
    enter: (key: string) => { entered.push(key); screen = 'accueil'; return true; },
    fetch: async (path: string) => {
      expect(path).toBe('/v1/acces/invitation');
      return { status: 200, json: async () => ({ data: { cles: [{ role: 'agent', cle: NEXT.primary }, { role: 'direction', cle: NEXT.management }] } }) };
    },
  };
  // Ces fonctions et le geste de sortie sont ceux du corps commun réellement livré ; seul le nettoyage privé est retardé.
  runInNewContext("var session=0,currentKey=OLD_PRIMARY,agentIn=true,tab='accueil',KEY_RESEAU='aimmo.reseau';\n" +
    between('  function nativeAuth()', '  function el(') +
    between('  function refuse(message)', '  /* AU018') +
    between("    $('sortir').addEventListener('click'", "    $('vers-reseau').addEventListener") +
    '\nglobalThis.snapshot=function(){return {currentKey:currentKey,agentIn:agentIn};};', context);
  return { auth, backend, writes, privateCalls, privateErase, entered, elements, accept: () => context.accept('invitation-inventee'), replace: () => context.replaceKeys(NEXT.primary, NEXT.management), logout: () => logout(), snapshot: () => context.snapshot(), screen: () => screen, saved: () => ({ ...saved }) };
}

describe('NAT02 · un remplacement retardé ne survit pas à une sortie', () => {
  it('[R16, R676] la fin du nettoyage privé après sortie ne réécrit aucun accès, même à la relance', async () => {
    const t = await harness();
    const accepting = t.accept();
    await expect.poll(() => t.privateCalls.length).toBe(2);
    await expect.poll(() => t.saved()).toEqual(empty());
    t.logout(); await expect.poll(t.screen).toBe('connexion');
    expect(t.snapshot()).toEqual({ currentKey: null, agentIn: false });
    t.privateErase.resolve(true);
    expect(await accepting).toBe(false);
    expect(t.entered).toEqual([]); expect(t.screen()).toBe('connexion');
    expect(t.elements.get('bonjour')!.textContent).toBe('');
    const reopened = createNativeSession(t.backend); await reopened.ready;
    expect(reopened.get('primary')).toBeNull(); expect(reopened.get('management')).toBeNull();
    expect(t.saved()).toEqual(empty());
    expect(t.writes.every((values) => values.primary === null && values.management === null)).toBe(true);
  });
  it('[R16, R676] un nettoyage privé refusé après sortie ne réactive ni écran ni accès', async () => {
    const t = await harness(), accepting = t.accept();
    await expect.poll(() => t.privateCalls.length).toBe(2);
    t.logout(); await expect.poll(t.screen).toBe('connexion');
    t.privateErase.reject(new Error('panne privée inventée'));
    expect(await accepting).toBe(false);
    const reopened = createNativeSession(t.backend); await reopened.ready;
    expect(reopened.get('primary')).toBeNull(); expect(reopened.get('management')).toBeNull();
    expect(t.entered).toEqual([]); expect(t.screen()).toBe('connexion');
  });
  it('[R16] une sortie annule aussi la continuation sans ancienne clé à nettoyer', async () => {
    const t = await harness(empty()), replacing = t.replace();
    t.logout(); await expect.poll(t.screen).toBe('connexion');
    expect(await replacing).toBe(false); expect(t.saved()).toEqual(empty());
  });
  it('[R16, R676] sans sortie, le nettoyage confirmé autorise le nouveau couple et la continuité prévue', async () => {
    const t = await harness(), accepting = t.accept();
    await expect.poll(() => t.privateCalls.length).toBe(2);
    expect(t.entered).toEqual([]); expect(t.screen()).toBe('attente');
    t.privateErase.resolve(true);
    expect(await accepting).toBe(true); expect(t.entered).toEqual([NEXT.primary]);
    expect(t.screen()).toBe('accueil'); expect(t.saved()).toEqual(NEXT);
    const reopened = createNativeSession(t.backend); await reopened.ready;
    expect(reopened.get('primary')).toBe(NEXT.primary); expect(reopened.get('management')).toBe(NEXT.management);
  });
});
