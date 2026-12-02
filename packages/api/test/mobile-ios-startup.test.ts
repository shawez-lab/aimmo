import { afterEach, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectIOSStartupReport } from '../../mobile/scripts/test-ios.mjs';

// Code et sandbox inventés. Ce test du collecteur n’exécute aucun SDK.
const roots: string[] = [];
afterEach(() => { for (const path of roots.splice(0)) rmSync(path, { recursive: true, force: true }); });
const paths = ['/app/', '/app/app.css', '/app/app.js', '/app/native.css', '/app/native.js', '/app/extra.js'];
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'aimmo-ios-budget-')); roots.push(root);
  const container = join(root, 'simulator-data'), raw = join(container, 'Library/Caches/aimmo-startup-ios.json');
  mkdirSync(join(container, 'Library/Caches'), { recursive: true });
  mkdirSync(join(root, 'dist/app'), { recursive: true });
  for (const path of paths) writeFileSync(join(root, 'dist', path === '/app/' ? 'app/index.html' : path.slice(1)), 'code original ' + path);
  const input = { format: 1, platform: 'ios', scenario: 'connexion-sans-acces', sdkVersion: '8.6.3', served: paths.map((path) => ({ path, source: 'réponse WK ' + path })), injected: [{ kind: 'wkUserScript', source: 'socle installé' }, { kind: 'wkUserScript', source: 'plugin installé' }], requested: [...paths], pluginNames: ['AimmoSession', 'App'] };
  writeFileSync(raw, JSON.stringify(input));
  const calls: string[][] = [];
  const run = (_command: string, args: readonly string[]) => { calls.push([...args]); return container; };
  return { root, raw, input, run, calls };
}
it('lit le relevé du seul appareil créé, mesure aussi la ressource observée supplémentaire et ne conserve aucun corps', () => {
  const f = fixture();
  const target = collectIOSStartupReport(f.root, '11111111-2222-4333-8444-555555555555', f.run);
  expect(f.calls).toEqual([['simctl', 'get_app_container', '11111111-2222-4333-8444-555555555555', 'fr.aimmo.agent', 'data']]);
  const saved = readFileSync(target, 'utf8'), report = JSON.parse(saved);
  expect(report.nativeServed.files).toHaveLength(6);
  expect(report.webCatalogue.files).toHaveLength(6);
  expect(report.injected.files).toHaveLength(2);
  expect(report.observedCodePaths).toContain('/app/extra.js');
  expect(saved).not.toContain('réponse WK'); expect(saved).not.toContain('socle installé'); expect(saved).not.toContain('code original');
  expect(existsSync(f.raw)).toBe(false);
});
it('refuse un chemin observé non mesuré et détruit néanmoins le relevé brut', () => {
  const f = fixture(); f.input.requested.push('/app/manquant.js'); writeFileSync(f.raw, JSON.stringify(f.input));
  expect(() => collectIOSStartupReport(f.root, '11111111-2222-4333-8444-555555555555', f.run)).toThrow(/mesur/);
  expect(existsSync(f.raw)).toBe(false);
  expect(existsSync(join(f.root, 'build/startup-ios-report.json'))).toBe(false);
});
it('refuse une mesure manquante au lieu de publier un résultat de catalogue seul', () => {
  const f = fixture(); rmSync(f.raw);
  expect(() => collectIOSStartupReport(f.root, '11111111-2222-4333-8444-555555555555', f.run)).toThrow();
  expect(existsSync(join(f.root, 'build/startup-ios-report.json'))).toBe(false);
});

const swift = readFileSync(new URL('../../mobile/ios/App/App/SceneDelegate.swift', import.meta.url), 'utf8');
const body = swift.split('// NAT06_PROBE_BEGIN')[1]!.split('// NAT06_PROBE_END')[0]!;
const execute = new Function('environment', 'with(environment){return (async()=>{' + body + '})();}');
type Entry = string | { name: string; initiatorType: string };
function page(entries: Entry[], cssBytes?: Uint8Array) {
  const fetched: string[] = [];
  const environment = { location: { hostname: 'localhost', host: 'localhost', protocol: 'capacitor:', href: 'capacitor://localhost/app/' }, document: { readyState: 'complete' }, globalThis: { AIMMO_NATIVE_AUTH: {}, AIMMO_NATIVE_READY: Promise.resolve(), Capacitor: { PluginHeaders: [{ name: 'App' }, { name: 'AimmoSession' }] } }, Promise, URL, setTimeout: () => 0, requestAnimationFrame: (callback: () => void) => callback(), performance: { getEntriesByType: () => entries.map((entry) => typeof entry === 'string' ? { name: entry, initiatorType: 'fetch' } : entry) }, fetch: async (path: string) => { fetched.push(path); return { ok: true, arrayBuffer: async () => path === '/app/app.css' && cssBytes ? cssBytes.buffer : new TextEncoder().encode('code ' + path).buffer }; } };
  return { environment, fetched };
}
it('exécute le même corps WK : union des ressources observées sans lire API ni médias', async () => {
  const f = page(['capacitor://localhost/app/extra.js', 'https://aimmo-api.shawez.workers.dev/v1/moi', 'capacitor://localhost/medias/biens/invente/photo.webp']);
  const result = await execute(f.environment);
  expect(result.served.map((value: { path: string }) => value.path)).toEqual(paths);
  expect(result.pluginNames).toEqual(['App', 'AimmoSession']);
  expect(f.fetched).toEqual(paths);
});
it('ferme le relevé sur une ressource extérieure ou un chemin ambigu, sans lire son corps', async () => {
  for (const name of ['https://ailleurs.invalid/app/extra.js', 'capacitor://localhost/app/extra.js?x=1']) {
    const f = page([name]);
    expect(await execute(f.environment)).toEqual({ diagnostic: { format: 1, phase: 'collect', cause: 'outside' } });
    expect(f.fetched).toEqual([]);
  }
});
it('ferme le relevé quand le pont est absent', async () => {
  const f = page([]); f.environment.globalThis.AIMMO_NATIVE_AUTH = undefined as never;
  expect(await execute(f.environment)).toEqual({ diagnostic: { format: 1, phase: 'ready', cause: 'refused' } });
  expect(f.fetched).toEqual([]);
});

it('préserve les octets du BOM et ferme le relevé sur un UTF-8 invalide', async () => {
  const f = page([], new Uint8Array([0xef, 0xbb, 0xbf, 0x61]));
  const result = await execute(f.environment);
  expect(result.served.find((file: { path: string }) => file.path === '/app/app.css').source).toBe('\uFEFFa');
  expect(await execute(page([], new Uint8Array([0xff, 0x61])).environment)).toEqual({ diagnostic: { format: 1, phase: 'decode', cause: 'encoding' } });
});
it('refuse aussi un script extérieur dont le chemin ressemble à une route de données', async () => {
  const f = page([{ name: 'https://ailleurs.invalid/v1/code.js', initiatorType: 'script' }]);
  expect(await execute(f.environment)).toEqual({ diagnostic: { format: 1, phase: 'collect', cause: 'outside' } });
  expect(f.fetched).toEqual([]);
});

it('refuse un import CSS sous une route de données sans lire son corps', async () => {
  const f = page([{ name: 'https://api.example.test/v1/import.css', initiatorType: 'css' }]);
  expect(await execute(f.environment)).toEqual({ diagnostic: { format: 1, phase: 'collect', cause: 'outside' } });
  expect(f.fetched).toEqual([]);
});
