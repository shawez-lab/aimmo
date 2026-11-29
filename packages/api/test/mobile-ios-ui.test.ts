import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runIOSUITests } from '../../mobile/scripts/test-ios.mjs';

// Simulateur, identifiants et réponses d'outils inventés. Aucun appel de SDK dans ce test du lanceur.
const SIM = '11111111-2222-4333-8444-555555555555';
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
const temporary = (): string => { const root = mkdtempSync(join(tmpdir(), 'aimmo-ios-ui-')); roots.push(root); return root; };
const read = (path: string): string => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');

function fixture(failure = false, available = true) {
  const calls: { command: string; args: readonly string[] }[] = [];
  const run = (command: string, args: readonly string[]): string => {
    calls.push({ command, args });
    if (args.join(' ') === 'simctl list runtimes --json') return JSON.stringify({ runtimes: [{ identifier: 'runtime-ios-26', version: '26.2', name: 'iOS 26.2', isAvailable: available }] });
    if (args.join(' ') === 'simctl list devicetypes --json') return JSON.stringify({ devicetypes: [{ identifier: 'iphone-futur', name: 'iPhone futur', productFamily: 'iPhone', minRuntimeVersionString: '28.0.0' }, { identifier: 'iphone-invente', name: 'iPhone de test', productFamily: 'iPhone', minRuntimeVersionString: '26.0.0' }] });
    if (args[1] === 'create') return SIM + '\n';
    if (command === 'xcodebuild' && failure) throw new Error('compilation refusée inventée');
    return '';
  };
  return { run, calls };
}

describe('NAT02 · le vrai lanceur XCUITest emploie un iPhone neuf', () => {
  it('crée un appareil compatible à part, teste cet identifiant, puis ne retire que cet appareil', () => {
    const f = fixture();
    const result = runIOSUITests({ root: temporary(), run: f.run, nonce: () => 'invente' });
    expect(result.simulatorId).toBe(SIM);
    const assets = f.calls.findIndex((c) => c.command === process.execPath && c.args[0] === 'scripts/assets.mjs');
    const web = f.calls.findIndex((c) => c.command === process.execPath && c.args[0] === 'scripts/build.mjs');
    expect(assets).toBeGreaterThanOrEqual(0);
    expect(assets).toBeLessThan(web);
    const create = f.calls.find((c) => c.args[1] === 'create')!;
    expect(create.args).toEqual(['simctl', 'create', 'AIMMO-UI-invente', 'iphone-invente', 'runtime-ios-26']);
    const build = f.calls.find((c) => c.command === 'xcodebuild')!;
    expect(build.args).toContain('test');
    expect(build.args).toContain('CODE_SIGNING_ALLOWED=NO');
    expect(build.args).toContain(`id=${SIM}`);
    expect(build.args).toContain('-only-testing:AppUITests');
    expect(f.calls.filter((c) => ['shutdown', 'delete'].includes(c.args[1] ?? '')).map((c) => c.args)).toEqual([['simctl', 'shutdown', SIM], ['simctl', 'delete', SIM]]);
    expect(f.calls.some((c) => c.args.includes('booted') || c.args.includes('all'))).toBe(false);
  });

  it('nettoie son seul simulateur même si Xcode échoue, et laisse l’échec remonter', () => {
    const f = fixture(true);
    expect(() => runIOSUITests({ root: temporary(), run: f.run, nonce: () => 'invente' })).toThrow('compilation refusée inventée');
    expect(f.calls.at(-1)?.args).toEqual(['simctl', 'delete', SIM]);
  });

  it('ne prend jamais un appareil existant quand aucun runtime iOS n’est disponible', () => {
    const f = fixture(false, false);
    expect(() => runIOSUITests({ root: temporary(), run: f.run, nonce: () => 'invente' })).toThrow(/iOS/);
    expect(f.calls.some((c) => ['create', 'boot', 'shutdown', 'delete'].includes(c.args[1] ?? ''))).toBe(false);
  });

  it('raccorde le vrai bundle UI, le schéma partagé et son exécution macOS', () => {
    expect(read('packages/mobile/ios/App/App.xcodeproj/project.pbxproj')).toContain('com.apple.product-type.bundle.ui-testing');
    expect(read('packages/mobile/ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme')).toContain('BlueprintName="AppUITests"');
    expect(read('.github/workflows/mobile.yml')).toContain('npm run test:ios --workspace @aimmo/mobile');
    expect(read('packages/mobile/ios/App/AppUITests/AimmoShellUITests.swift')).toContain('app.webViews.firstMatch');
  });
});
