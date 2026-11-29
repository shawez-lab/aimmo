import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const platform = process.argv[2];
if (!['ios', 'android'].includes(platform)) throw new Error('Choisir ios ou android.');
const run = (command, args, cwd = root) => {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.error) throw new Error(`${command} indisponible : installer le SDK décrit dans docs/mobile/CONSTRUCTION.md.`);
  if (result.status !== 0) process.exit(result.status ?? 1);
};
run(process.execPath, ['scripts/assets.mjs']);
run(process.execPath, ['scripts/build.mjs']);
run(process.execPath, ['../../node_modules/@capacitor/cli/bin/capacitor', 'sync', platform]);
if (platform === 'ios') {
  run('xcodebuild', ['-project', 'ios/App/App.xcodeproj', '-scheme', 'App', '-configuration', 'Release', '-sdk', 'iphonesimulator', '-derivedDataPath', 'build/ios', 'CODE_SIGNING_ALLOWED=NO', 'build']);
} else {
  if (!process.env.ANDROID_HOME && !process.env.ANDROID_SDK_ROOT && !existsSync(resolve(root, 'android/local.properties'))) throw new Error('SDK Android absent : installer les outils décrits dans docs/mobile/CONSTRUCTION.md.');
  run('sh', ['./gradlew', '--no-daemon', 'bundleRelease'], resolve(root, 'android'));
}
