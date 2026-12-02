import { webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { buildSync } from 'esbuild';
import { describe, expect, it } from 'vitest';
import { API_ORIGIN } from '../../mobile/src/shell.ts';

// Les événements exécutent le vrai bootstrap et son cycle de vie, sans navigateur ni appel sortant.
const script = buildSync({ entryPoints: [fileURLToPath(new URL('../../mobile/web/bootstrap.js', import.meta.url))], bundle: true, platform: 'browser', format: 'cjs', external: ['@capacitor/core'], write: false }).outputFiles[0]!.text;
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
async function phone() {
  const events = new Map<string, (event: any) => unknown>();
  const memory = new Map<string, string>(), warnings: any[] = [], replacements: string[] = [];
  const location = new URL('capacitor://localhost/app/');
  let release!: (value: { url: string } | undefined) => void, launchRead = false, reloads = 0, requests = 0;
  const launch = new Promise<{ url: string } | undefined>((resolve) => { release = resolve; });
  const addListener = async (name: string, handler: (event: any) => unknown) => { events.set(name, handler); return { remove: async () => {} }; };
  const context: any = {
    crypto: webcrypto, TextEncoder, URL,
    location: Object.assign(location, { replace: (url: string) => { replacements.push(url); location.href = new URL(url, location.href).href; }, reload: () => { reloads++; } }),
    history: { replaceState: (_: unknown, __: string, url: string) => { location.href = new URL(url, location.href).href; } },
    localStorage: { getItem: () => null, removeItem: () => {} },
    sessionStorage: { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => memory.set(key, value) },
    fetch: async () => { requests++; throw new Error('Aucun réseau dans ce parcours inventé'); },
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    document: { body: { prepend: (element: any) => warnings.push(element) }, getElementById: () => undefined, createElement: () => ({ setAttribute: () => {} }) },
    require: () => ({
      Capacitor: { isNativePlatform: () => true }, CapacitorHttp: { request: async () => { requests++; throw new Error('Aucun appel natif dans cet essai'); } },
      SystemBarsStyle: { Dark: 'DARK', Light: 'LIGHT' }, SystemBars: { setStyle: async () => {} },
      registerPlugin: (name: string) => name === 'AimmoSession'
        ? { read: async () => ({ initialized: true, primary: null, management: null, launchId: 'lancement-invente-liens' }), write: async () => {} }
        : name === 'App' ? { addListener, getLaunchUrl: async () => { launchRead = true; return launch; } } : { addListener },
    }),
  };
  runInNewContext(script, context);
  for (let n = 0; !launchRead && n < 20; n++) await tick();
  expect(launchRead).toBe(true);
  return { context, location, memory, warnings, replacements, reloads: () => reloads, requests: () => requests,
    open: (url: string) => events.get('appUrlOpen')!({ url }),
    finish: async (url?: string) => { release(url ? { url } : undefined); await context.AIMMO_NATIVE_READY; },
  };
}

describe('NAT02 · liens reçus avant le routeur différé', () => {
  it.each([
    ['/app/#fiche/client-invente', '#fiche/client-invente'],
    ['/app/#anglais/bien_invente/REF_INVENTEE', '#anglais/bien_invente/REF_INVENTEE'],
    ['/notifications/envoi-invente', '#envoi=envoi-invente'],
  ])('[R16] conserve %s dans l’adresse avant le routeur, même si le lien froid identique est dédoublé', async (path, hash) => {
    const t = await phone(), url = API_ORIGIN + path;
    expect(t.context.AIMMO_NATIVE_OPEN).toBeUndefined();
    await t.open(url);
    expect(t.location.hash).toBe(hash);
    await t.finish(url);
    expect(t.location.hash).toBe(hash);
    expect(t.warnings).toEqual([]); expect(t.replacements).toEqual([]); expect(t.reloads()).toBe(0); expect(t.requests()).toBe(0);
    expect([...t.memory.values()].join(' ')).not.toContain(url);
  });

  it('[R16] ouvre le texte anglais au démarrage puis à chaud avec le contrôle du routeur', async () => {
    const t = await phone();
    await t.finish(API_ORIGIN + '/app/#anglais/bien_invente/REF_INVENTEE');
    expect(t.location.hash).toBe('#anglais/bien_invente/REF_INVENTEE');
    expect(t.warnings).toEqual([]); expect(t.requests()).toBe(0);
    const seen: string[] = [];
    t.context.AIMMO_NATIVE_OPEN = (hash: string) => { seen.push(hash); return hash === '#anglais/autre_bien/AUTRE_REF'; };
    await t.open(API_ORIGIN + '/app/#anglais/autre_bien/AUTRE_REF');
    expect(seen).toEqual(['#anglais/autre_bien/AUTRE_REF']);
    expect(t.warnings).toEqual([]); expect(t.replacements).toEqual([]); expect(t.reloads()).toBe(0); expect(t.requests()).toBe(0);
  });

  it('[R16] conserve le dernier écran reçu avant le script, sans rétablir le premier par getLaunchUrl', async () => {
    const t = await phone(), first = API_ORIGIN + '/app/#clients';
    await t.open(first);
    await t.open(API_ORIGIN + '/app/#mes-biens');
    await t.finish(first);
    expect(t.location.hash).toBe('#mes-biens'); expect(t.warnings).toEqual([]); expect(t.requests()).toBe(0);
  });

  it('[R16] après installation du routeur, garde son contrôle et rend son refus visible', async () => {
    const t = await phone(), seen: string[] = [];
    await t.finish();
    t.context.AIMMO_NATIVE_OPEN = (hash: string) => { seen.push(hash); return hash === '#clients'; };
    await t.open(API_ORIGIN + '/app/#clients');
    expect(seen).toEqual(['#clients']); expect(t.warnings).toEqual([]);
    await t.open(API_ORIGIN + '/app/#mes-biens');
    expect(seen).toEqual(['#clients', '#mes-biens']); expect(t.warnings).toHaveLength(1);
    expect(t.location.hash).toBe(''); expect(t.requests()).toBe(0);
  });

  it('[R13] un lien extérieur ou non reconnu ne modifie pas l’adresse en attente', async () => {
    const t = await phone();
    await t.open('https://tiers.example.test/app/#clients');
    await t.open(API_ORIGIN + '/app/#ecran-inconnu');
    await t.finish();
    expect(t.location.hash).toBe(''); expect(t.warnings).toHaveLength(2); expect(t.replacements).toEqual([]); expect(t.requests()).toBe(0);
  });

  it('[R16] le changement de fichier garde la navigation et une invitation garde son rechargement explicite', async () => {
    const network = await phone();
    await network.open(API_ORIGIN + '/app/reseau'); await network.finish();
    expect(network.replacements).toEqual(['/app/reseau.html']); expect(network.context.AIMMO_NATIVE_NAVIGATING).toBe(true);
    const invitation = await phone(), token = 'a'.repeat(43);
    await invitation.open(API_ORIGIN + '/app/#invitation=' + token); await invitation.finish();
    expect(invitation.location.hash).toBe('#invitation=' + token); expect(invitation.reloads()).toBe(1);
    expect(invitation.context.AIMMO_NATIVE_NAVIGATING).toBe(true); expect(invitation.requests()).toBe(0);
  });
});
