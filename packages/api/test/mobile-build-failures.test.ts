import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

/** Le vrai CLI, avec seulement ses deux préparations web remplacées dans un dossier neuf. Aucun SDK local utilisé. */
function withoutSDK(platform: 'ios' | 'android') {
  const directory = mkdtempSync(join(tmpdir(), 'aimmo sdk absent '));
  try {
    const mobile = join(directory, 'packages/mobile');
    mkdirSync(join(mobile, 'scripts'), { recursive: true });
    mkdirSync(join(directory, 'node_modules/@capacitor/cli/bin'), { recursive: true });
    mkdirSync(join(directory, 'path-sans-sdk'));
    writeFileSync(join(mobile, 'scripts/build-native.mjs'), readFileSync(new URL('../../mobile/scripts/build-native.mjs', import.meta.url)));
    writeFileSync(join(mobile, 'scripts/build.mjs'), "console.log('fixture-web-prepared');\n");
    writeFileSync(join(mobile, 'scripts/assets.mjs'), "console.log('fixture-assets-prepared');\n");
    writeFileSync(join(directory, 'node_modules/@capacitor/cli/bin/capacitor'), "console.log('fixture-cap-sync-' + process.argv[3]);\n");
    const env = { PATH: join(directory, 'path-sans-sdk') };
    const result = spawnSync(process.execPath, [join(mobile, 'scripts/build-native.mjs'), platform], { cwd: mobile, env, encoding: 'utf8' });
    expect(result.error).toBeUndefined();
    expect(result.stdout).toContain('fixture-assets-prepared');
    expect(result.stdout).toContain('fixture-web-prepared');
    expect(result.stdout).toContain('fixture-cap-sync-' + platform);
    expect(result.status).not.toBeNull();
    expect(result.status).not.toBe(0);
    return result.stderr;
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

it('NAT01 · sans configuration SDK Android ni local.properties, le CLI s’arrête avec la marche à suivre', () => {
  const diagnostic = withoutSDK('android');
  expect(diagnostic).toMatch(/Error: SDK Android absent : installer/);
  expect(diagnostic).toContain('docs/mobile/CONSTRUCTION.md');
  expect(diagnostic).not.toContain('sh indisponible');
});

it('NAT01 · sans xcodebuild dans le PATH, le CLI iOS s’arrête avec la marche à suivre', () => {
  const diagnostic = withoutSDK('ios');
  expect(diagnostic).toMatch(/Error: xcodebuild indisponible : installer le SDK/);
  expect(diagnostic).toContain('installer le SDK');
  expect(diagnostic).toContain('docs/mobile/CONSTRUCTION.md');
});
