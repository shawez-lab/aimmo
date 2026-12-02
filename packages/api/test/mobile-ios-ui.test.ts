import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { runIOSUITests } from '../../mobile/scripts/test-ios.mjs';

// Simulateur, identifiants et réponses d'outils inventés. Aucun appel de SDK dans ce test du lanceur.
const SIM = '11111111-2222-4333-8444-555555555555';
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
const temporary = (): string => { const root = mkdtempSync(join(tmpdir(), 'aimmo-ios-ui-')); roots.push(root); return root; };
const read = (path: string): string => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');

function fixture(failure = false, available = true, root = temporary()) {
  const container = join(root, 'simulator-data');
  mkdirSync(join(container, 'Library/Caches'), { recursive: true });
  mkdirSync(join(root, 'dist/app'), { recursive: true });
  const paths = ['/app/', '/app/app.css', '/app/app.js', '/app/native.css', '/app/native.js'];
  for (const path of paths) writeFileSync(join(root, 'dist', path === '/app/' ? 'app/index.html' : path.slice(1)), 'code inventé');
  const calls: { command: string; args: readonly string[] }[] = [];
  const run = (command: string, args: readonly string[]): string => {
    calls.push({ command, args });
    if (args.join(' ') === 'simctl list runtimes --json') return JSON.stringify({ runtimes: [{ identifier: 'runtime-ios-26', version: '26.2', name: 'iOS 26.2', isAvailable: available }] });
    if (args.join(' ') === 'simctl list devicetypes --json') return JSON.stringify({ devicetypes: [{ identifier: 'iphone-futur', name: 'iPhone futur', productFamily: 'iPhone', minRuntimeVersionString: '28.0.0' }, { identifier: 'iphone-invente', name: 'iPhone de test', productFamily: 'iPhone', minRuntimeVersionString: '26.0.0' }] });
    if (args[1] === 'create') return SIM + '\n';
    if (args[1] === 'get_app_container') return container;
    if (command === 'xcodebuild' && !failure) {
      writeFileSync(join(container, 'Library/Caches/aimmo-startup-ios.json'), JSON.stringify({ format: 1, platform: 'ios', scenario: 'connexion-sans-acces', served: paths.map((path) => ({ path, source: 'réponse de code inventée' })), injected: [{ kind: 'wkUserScript', source: 'socle inventé' }], requested: paths, pluginNames: ['AimmoSession'] }));
      writeFileSync(join(container, 'Library/Caches/aimmo-startup-ios-diagnostic.json'), JSON.stringify({ format: 1, phase: 'write', cause: 'ok' }));
    }
    if (args[1] === 'delete' && !failure) { expect(existsSync(join(root, 'build/startup-ios-report.json'))).toBe(true); expect(existsSync(join(container, 'Library/Caches/aimmo-startup-ios.json'))).toBe(false); }
    if (command === 'xcodebuild' && failure) throw new Error('compilation refusée inventée');
    return '';
  };
  return { run, calls, root };
}

describe('NAT02 · le vrai lanceur XCUITest emploie un iPhone neuf', () => {
  it('crée un appareil compatible à part, teste cet identifiant, puis ne retire que cet appareil', () => {
    const f = fixture();
    const result = runIOSUITests({ root: f.root, run: f.run, nonce: () => 'invente' });
    expect(result.simulatorId).toBe(SIM);
    const assets = f.calls.findIndex((c) => c.command === process.execPath && c.args[0] === 'scripts/assets.mjs');
    const web = f.calls.findIndex((c) => c.command === process.execPath && c.args[0] === 'scripts/build.mjs');
    expect(assets).toBeGreaterThanOrEqual(0);
    expect(assets).toBeLessThan(web);
    const create = f.calls.find((c) => c.args[1] === 'create')!;
    expect(create.args).toEqual(['simctl', 'create', 'AIMMO-UI-invente', 'iphone-invente', 'runtime-ios-26']);
    const build = f.calls.find((c) => c.command === 'xcodebuild')!;
    expect(build.args).toContain('test');
    // Le vrai Keychain refuse un binaire sans habilitations : signature locale seulement, jamais une identité Apple.
    expect(build.args).toContain('CODE_SIGNING_ALLOWED=YES');
    expect(build.args).toContain('CODE_SIGN_IDENTITY=-');
    expect(build.args).toContain('CODE_SIGN_INJECT_BASE_ENTITLEMENTS=YES');
    expect(build.args).toContain('DEVELOPMENT_TEAM=');
    expect(build.args).toContain('PROVISIONING_PROFILE_SPECIFIER=');
    expect(build.args[build.args.indexOf('-sdk') + 1]).toBe('iphonesimulator');
    expect(build.args).not.toContain('CODE_SIGNING_ALLOWED=NO');
    expect(build.args).not.toContain('-allowProvisioningUpdates');
    expect(build.args.some((value) => /^(DEVELOPMENT_TEAM|PROVISIONING_PROFILE|PROVISIONING_PROFILE_SPECIFIER)=.+/.test(value))).toBe(false);
    expect(build.args).toContain(`id=${SIM}`);
    expect(build.args).toContain('-only-testing:AppUITests');
    expect(f.calls.filter((c) => ['shutdown', 'delete'].includes(c.args[1] ?? '')).map((c) => c.args)).toEqual([['simctl', 'shutdown', SIM], ['simctl', 'delete', SIM]]);
    expect(f.calls.some((c) => c.args.includes('booted') || c.args.includes('all'))).toBe(false);
  });

  it('nettoie son seul simulateur même si Xcode échoue, et laisse l’échec remonter', () => {
    const f = fixture(true);
    expect(() => runIOSUITests({ root: f.root, run: f.run, nonce: () => 'invente' })).toThrow('compilation refusée inventée');
    expect(f.calls.at(-1)?.args).toEqual(['simctl', 'delete', SIM]);
  });

  it('ne prend jamais un appareil existant quand aucun runtime iOS n’est disponible', () => {
    const f = fixture(false, false);
    expect(() => runIOSUITests({ root: f.root, run: f.run, nonce: () => 'invente' })).toThrow(/iOS/);
    expect(f.calls.some((c) => ['create', 'boot', 'shutdown', 'delete'].includes(c.args[1] ?? ''))).toBe(false);
  });

  it('raccorde le vrai bundle UI, le schéma partagé et son exécution macOS', () => {
    expect(read('packages/mobile/ios/App/App.xcodeproj/project.pbxproj')).toContain('com.apple.product-type.bundle.ui-testing');
    expect(read('packages/mobile/ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme')).toContain('BlueprintName="AppUITests"');
    expect(read('.github/workflows/mobile.yml')).toContain('npm run test:ios --workspace @aimmo/mobile');
    const ui = read('packages/mobile/ios/App/AppUITests/AimmoShellUITests.swift');
    expect(ui).toContain('app.webViews.firstMatch');
    const logoutLabel = read('packages/api/app/fichiers.ts').match(/<button id="sortir"[^>]*>([^<]+)<\/button>/)?.[1];
    expect(logoutLabel).toBeTruthy();
    // Une négation sur un ancien libellé peut toujours réussir sans contrôler le vrai bouton.
    expect(ui).toContain('web.buttons["' + logoutLabel + '"]');
  });
});

it.skipIf(process.platform !== 'darwin')('[R201] Foundation choisit le volet entier de connexion dans la hiérarchie WebKit, fermé puis ouvert', () => {
  const ui = read('packages/mobile/ios/App/AppUITests/AimmoShellUITests.swift');
  const predicate = ui.match(/let disclosure = .*\.matching\((NSPredicate\(format: "[^"]+"(?:, "[^"]+")*\))\)\.firstMatch/)?.[1];
  expect(predicate, 'le vrai prédicat de sélection du geste doit être exécuté').toBeTruthy();
  const shell = read('packages/api/app/fichiers.ts');
  const title = shell.match(/<details><summary>([^<]+)<\/summary>\s*<form id="form-connexion"/)?.[1];
  const closed = shell.match(/summary::before \{ content: "([^"]+)";/)?.[1];
  const opened = shell.match(/details\[open\] > summary::before \{ content: "([^"]+)";/)?.[1];
  expect(title).toBeTruthy(); expect(closed).toBeTruthy(); expect(opened).toBeTruthy();
  // Réduction sans identifiants privés de la hiérarchie iPhone du refus réel : WebKit
  // expose un bouton pour le summary et deux boutons enfants pour son signe et son texte.
  // Seul le prédicat est exécuté par Foundation ; ceci ne simule ni un tap ni le SDK.
  const source = `import Foundation
let title = ${JSON.stringify(title)}
let predicate = ${predicate}
for marker in [${JSON.stringify(closed)}, ${JSON.stringify(opened)}] {
    let buttons = [
        ["kind": "summary", "label": "\\(marker) \\(title)"],
        ["kind": "marker", "label": marker],
        ["kind": "text", "label": title]
    ]
    guard let selected = buttons.first(where: { predicate.evaluate(with: $0) }), selected["kind"] == "summary" else {
        print("Le prédicat ne sélectionne pas le volet entier.")
        exit(1)
    }
}
for label in [title, ${JSON.stringify(closed)}, ${JSON.stringify(opened)}, "Autre volet inventé"] {
    guard !predicate.evaluate(with: ["label": label]) else { exit(2) }
}
print("Foundation: disclosure parent selected twice")
`;
  const result = spawnSync('swift', ['-e', source], { encoding: 'utf8', timeout: 45_000, maxBuffer: 1024 * 1024 });
  expect(result.status, result.stderr + result.stdout).toBe(0);
  expect(result.stdout.trim()).toBe('Foundation: disclosure parent selected twice');
});
