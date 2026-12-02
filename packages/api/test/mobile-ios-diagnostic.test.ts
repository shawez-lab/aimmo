import { expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectIOSStartupDiagnostic, runIOSUITests } from '../../mobile/scripts/test-ios.mjs';

const swift = readFileSync(new URL('../../mobile/ios/App/App/SceneDelegate.swift', import.meta.url), 'utf8');
const body = swift.split('// NAT06_PROBE_BEGIN')[1]!.split('// NAT06_PROBE_END')[0]!;
const execute = new Function('environment', 'with(environment){return (async()=>{' + body + '})();}');
const note = 'accès inventé confidentiel à ne pas exporter';
function page() {
  const scope: any = { globalThis: { AIMMO_NATIVE_AUTH: {}, AIMMO_NATIVE_READY: Promise.resolve(), Capacitor: { PluginHeaders: [{ name: 'AimmoSession' }] } },
    location: { hostname: 'localhost', host: 'localhost', protocol: 'capacitor:', href: 'capacitor://localhost/app/' }, document: { readyState: 'complete' }, performance: { getEntriesByType: () => [] }, URL, Promise,
    setTimeout: () => 0, requestAnimationFrame: (f: () => void) => f(), fetch: async () => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode('code inventé').buffer }) };
  return scope;
}
it('[R201] la vraie sonde retourne des phases et causes fermées sans exception ni réponse brute', async () => {
  const cases: Array<[string, string, (scope: any) => void]> = [
    ['ready', 'refused', (s) => { s.globalThis.AIMMO_NATIVE_AUTH = undefined; }],
    ['collect', 'outside', (s) => { s.performance.getEntriesByType = () => [{ name: 'https://ailleurs.invalid/app/' + note, initiatorType: 'script' }]; }],
    ['fetch', 'refused', (s) => { s.fetch = async () => { throw new Error(note); }; }],
    ['fetch', 'refused', (s) => { s.fetch = async () => ({ ok: false }); }],
    ['decode', 'encoding', (s) => { s.fetch = async () => ({ ok: true, arrayBuffer: async () => new Uint8Array([0xff]).buffer }); }],
  ];
  for (const [phase, cause, change] of cases) {
    const scope = page(); change(scope); const value = await execute(scope);
    expect(value).toEqual({ diagnostic: { format: 1, phase, cause } });
    expect(JSON.stringify(value)).not.toContain(note); expect(JSON.stringify(value)).not.toContain('https:');
    expect(value.served).toBeUndefined();
  }
});

it('[R13] recueille uniquement le petit diagnostic fermé de sa sandbox puis efface le cache même refusé', () => {
  const root = mkdtempSync(join(tmpdir(), 'aimmo-ios-diagnostic-'));
  try {
    const sandbox = join(root, 'simulator-data');mkdirSync(join(sandbox, 'Library/Caches'), { recursive: true });
    const raw = join(sandbox, 'Library/Caches/aimmo-startup-ios-diagnostic.json');
    const run = () => sandbox;
    writeFileSync(raw, JSON.stringify({ format: 1, phase: 'decode', cause: 'encoding' }));
    const target = collectIOSStartupDiagnostic(root, '11111111-2222-4333-8444-555555555555', run);
    expect(JSON.parse(readFileSync(target, 'utf8'))).toEqual({ format: 1, phase: 'decode', cause: 'encoding' });
    expect(existsSync(raw)).toBe(false);
    for (const bad of [{ format: 1, phase: 'fetch', cause: note }, { format: 1, phase: 'fetch', cause: 'refused', body: note }, { format: 1, phase: 'inventée', cause: 'refused' }]) {
      writeFileSync(raw, JSON.stringify(bad));
      expect(() => collectIOSStartupDiagnostic(root, '11111111-2222-4333-8444-555555555555', run)).toThrow();
      expect(existsSync(raw)).toBe(false);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it('[R201] même Xcode refusé laisse le diagnostic puis le nettoyage précéder la suppression du seul simulateur', () => {
  const root = mkdtempSync(join(tmpdir(), 'aimmo-ios-diagnostic-failure-'));
  try {
    const sandbox = join(root, 'simulator-data');mkdirSync(join(sandbox, 'Library/Caches'), { recursive: true });
    const raw = join(sandbox, 'Library/Caches/aimmo-startup-ios-diagnostic.json');
    const calls: string[][] = [];
    const run = (command: string, args: readonly string[]) => {
      calls.push([...args]);
      if (args[1] === 'list' && args[2] === 'runtimes') return JSON.stringify({ runtimes: [{ identifier: 'ios-invente', name: 'iOS 26.2', version: '26.2', isAvailable: true }] });
      if (args[1] === 'list' && args[2] === 'devicetypes') return JSON.stringify({ devicetypes: [{ identifier: 'iphone-invente', name: 'iPhone inventé', productFamily: 'iPhone' }] });
      if (args[1] === 'create') return '11111111-2222-4333-8444-555555555555';
      if (args[1] === 'get_app_container') return sandbox;
      if (command === 'xcodebuild') { writeFileSync(raw, JSON.stringify({ format: 1, phase: 'fetch', cause: 'refused' })); throw new Error('Xcode refusé inventé'); }
      if (args[1] === 'delete') { expect(existsSync(raw)).toBe(false); expect(existsSync(join(root, 'build/startup-ios-diagnostic.json'))).toBe(true); }
      return '';
    };
    expect(() => runIOSUITests({ root, run })).toThrow('Xcode refusé inventé');
    expect(calls.at(-1)?.slice(0, 2)).toEqual(['simctl', 'delete']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it('[R201] les deux refus WebKit fermés sont exportables seulement pendant la collecte', () => {
  const root = mkdtempSync(join(tmpdir(), 'aimmo-ios-diagnostic-webkit-'));
  try {
    const sandbox = join(root, 'simulator-data'); mkdirSync(join(sandbox, 'Library/Caches'), { recursive: true });
    const raw = join(sandbox, 'Library/Caches/aimmo-startup-ios-diagnostic.json');
    const target = join(root, 'build/startup-ios-diagnostic.json');
    for (const cause of ['javascript-exception', 'result-type-unsupported']) {
      for (const phase of ['url', 'load', 'ready', 'collect', 'fetch', 'decode', 'write']) {
        const value = { format: 1, phase, cause };
        writeFileSync(raw, JSON.stringify(value));
        if (phase === 'collect') {
          expect(collectIOSStartupDiagnostic(root, '11111111-2222-4333-8444-555555555555', () => sandbox)).toBe(target);
          expect(JSON.parse(readFileSync(target, 'utf8'))).toEqual(value);
          rmSync(target);
        } else {
          expect(() => collectIOSStartupDiagnostic(root, '11111111-2222-4333-8444-555555555555', () => sandbox)).toThrow('Diagnostic iPhone absent ou refusé.');
          expect(existsSync(target)).toBe(false);
        }
        expect(existsSync(raw)).toBe(false);
      }
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it('[R13] les causes WebKit ne permettent aucun champ brut ni dépassement de la taille du diagnostic', () => {
  const root = mkdtempSync(join(tmpdir(), 'aimmo-ios-diagnostic-webkit-private-'));
  try {
    const sandbox = join(root, 'simulator-data'); mkdirSync(join(sandbox, 'Library/Caches'), { recursive: true });
    const raw = join(sandbox, 'Library/Caches/aimmo-startup-ios-diagnostic.json');
    const target = join(root, 'build/startup-ios-diagnostic.json');
    for (const cause of ['javascript-exception', 'result-type-unsupported']) {
      const value = { format: 1, phase: 'collect', cause };
      const rejected = ['domain', 'code', 'message', 'url', 'source', 'tokens', 'body'].map((key) => JSON.stringify({ ...value, [key]: note }));
      rejected.push(JSON.stringify({ ...value, cause: note }), JSON.stringify(value) + ' '.repeat(4096));
      for (const text of rejected) {
        writeFileSync(raw, text);
        expect(() => collectIOSStartupDiagnostic(root, '11111111-2222-4333-8444-555555555555', () => sandbox)).toThrow('Diagnostic iPhone absent ou refusé.');
        expect(existsSync(raw)).toBe(false);
        expect(existsSync(target)).toBe(false);
      }
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});
