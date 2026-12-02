import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyIosArchive } from './verify-ios-archive.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const destination = join(root, 'build/ios-device'), archive = join(destination, 'AIMMO.xcarchive');
const help = 'Voir docs/mobile/CONSTRUCTION.md.';
if (process.argv.length !== 2) throw new Error('Cette commande n’accepte aucun argument libre. ' + help);
if (existsSync(archive) || existsSync(join(destination, 'archive-report.json'))) throw new Error('Une archive ou sa preuve existe déjà. Déplacez ce résultat avant une nouvelle construction. ' + help);
const probe = (command, args) => {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8' });
  if (result.error || result.status !== 0) throw new Error('Xcode complet et SDK iPhone requis pour l’archive appareil. ' + help);
  return result.stdout.trim();
};
const sdk = probe('xcrun', ['--sdk', 'iphoneos', '--show-sdk-path']);
if (!isAbsolute(sdk) || !existsSync(sdk) || !statSync(sdk).isDirectory()) throw new Error('SDK iPhone appareil absent. ' + help);
const version = probe('xcodebuild', ['-version']), major = /^Xcode (\d+)/m.exec(version)?.[1];
if (!major || Number(major) < 26) throw new Error('Xcode 26 ou plus récent est requis. ' + help);
const run = (command, args) => {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (result.error || result.status !== 0) throw new Error('Construction de l’archive arrêtée, aucune réussite annoncée. ' + help);
};
run(process.execPath, ['scripts/assets.mjs']);
run(process.execPath, ['scripts/build.mjs']);
run(process.execPath, ['../../node_modules/@capacitor/cli/bin/capacitor', 'sync', 'ios']);
run('xcodebuild', ['-project', 'ios/App/App.xcodeproj', '-scheme', 'App', '-configuration', 'Release', '-sdk', 'iphoneos', '-destination', 'generic/platform=iOS', '-archivePath', archive, '-derivedDataPath', join(destination, 'DerivedData'), 'ARCHS=arm64', 'ONLY_ACTIVE_ARCH=NO', 'CODE_SIGNING_ALLOWED=NO', 'CODE_SIGNING_REQUIRED=NO', 'CODE_SIGN_IDENTITY=', 'CODE_SIGN_STYLE=Manual', 'DEVELOPMENT_TEAM=', 'PROVISIONING_PROFILE=', 'PROVISIONING_PROFILE_SPECIFIER=', 'archive']);
const report = verifyIosArchive(root, archive);
mkdirSync(destination, { recursive: true });
writeFileSync(join(destination, 'archive-report.json'), JSON.stringify({ ...report, xcode: version }, null, 2) + '\n');
console.log('Archive appareil contrôlée sans signature, non installable. Signature et export restent à reprendre dans Xcode avec H80.');
