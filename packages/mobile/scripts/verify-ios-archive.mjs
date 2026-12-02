import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const insist = (condition, message) => { if (!condition) throw new Error(message); };
const output = (command, args) => {
  const result = spawnSync(command, args, { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } });
  insist(!result.error && result.status === 0, `Contrôle de l’archive impossible : ${command}.`);
  return result.stdout.trim();
};
const plist = file => JSON.parse(output('plutil', ['-convert', 'json', '-o', '-', file]));
const fileHash = file => createHash('sha256').update(readFileSync(file)).digest('hex');

/** Lit les vrais produits de xcodebuild ; aucun manifeste de source ne remplace leur contrôle. */
export function verifyIosArchive(root, archive) {
  const products = join(archive, 'Products'), applications = join(products, 'Applications');
  insist(readdirSync(products).join() === 'Applications' && readdirSync(applications).join() === 'App.app', 'Une seule application est attendue dans l’archive appareil.');
  const app = join(applications, 'App.app'), info = plist(join(app, 'Info.plist')), archived = plist(join(archive, 'Info.plist')).ApplicationProperties;
  const expected = JSON.parse(readFileSync(join(root, 'ios/App/App/capacitor.config.json'), 'utf8'));
  const embedded = JSON.parse(readFileSync(join(app, 'capacitor.config.json'), 'utf8'));
  insist(typeof expected.appId === 'string' && /^[a-zA-Z0-9]+(?:[.-][a-zA-Z0-9]+)+$/.test(expected.appId), 'Identifiant du projet absent.');
  insist(info.CFBundleIdentifier === expected.appId && embedded.appId === expected.appId && archived?.CFBundleIdentifier === expected.appId && archived.ApplicationPath === 'Applications/App.app', 'Identifiants de projet, bundle et archive incohérents.');
  insist(info.CFBundleDisplayName === expected.appName && embedded.appName === expected.appName && info.CFBundlePackageType === 'APPL', 'Nom ou type du bundle incohérent.');
  for (const key of ['CFBundleShortVersionString', 'CFBundleVersion']) insist(typeof info[key] === 'string' && /^\d+(?:\.\d+){0,2}$/.test(info[key]) && archived[key] === info[key], 'Version du bundle et de l’archive incohérente.');
  insist(info.CFBundleDevelopmentRegion === 'fr' && JSON.stringify(info.CFBundleLocalizations) === '["fr"]', 'Le bundle doit déclarer sa langue française.');
  insist(info.LSRequiresIPhoneOS === true && info.DTPlatformName === 'iphoneos' && JSON.stringify(info.CFBundleSupportedPlatforms) === '["iPhoneOS"]' && JSON.stringify(info.UIRequiredDeviceCapabilities) === '["arm64"]', 'Le bundle ne correspond pas à un appareil iOS arm64.');
  insist(typeof info.CFBundleExecutable === 'string' && /^[A-Za-z0-9_-]+$/.test(info.CFBundleExecutable), 'Nom du binaire invalide.');
  const binary = join(app, info.CFBundleExecutable), architectures = output('xcrun', ['lipo', '-archs', binary]).split(/\s+/);
  insist(JSON.stringify(architectures) === '["arm64"]', 'Le binaire doit être arm64 seulement.');
  const platforms = [...output('xcrun', ['vtool', '-show-build', binary]).matchAll(/\bplatform\s+(\S+)/g)].map(match => match[1]);
  insist(platforms.length > 0 && platforms.every(platform => platform === 'IOS'), 'Le binaire doit cibler iOS appareil, jamais le simulateur.');
  const required = [info.CFBundleExecutable, 'Assets.car', 'Base.lproj/Main.storyboardc', 'Base.lproj/LaunchScreen.storyboardc', 'public/app/index.html', 'public/app/native.js'];
  for (const name of required) insist(existsSync(join(app, name)) && (statSync(join(app, name)).isDirectory() ? readdirSync(join(app, name)).length > 0 : statSync(join(app, name)).size > 0), `Ressource absente de l’archive : ${name}.`);
  insist(info.CFBundleIcons?.CFBundlePrimaryIcon?.CFBundleIconName === 'AppIcon', 'Icône principale absente du bundle.');
  insist(/<html\b[^>]*\blang=["']fr["']/.test(readFileSync(join(app, 'public/app/index.html'), 'utf8')), 'La coquille embarquée doit rester en français.');
  insist(!existsSync(join(app, 'embedded.mobileprovision')) && !existsSync(join(app, '_CodeSignature')) && !archived.SigningIdentity && !archived.Team, 'Une signature ou un profil est présent dans cette archive non signée.');
  const signature = spawnSync('codesign', ['--display', '--verbose=2', app], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } });
  insist(!signature.error && signature.status !== 0 && /not signed at all/.test(signature.stderr), 'L’absence de signature du bundle n’est pas prouvée.');
  return { format: 'aimmo-iphone-archive/1', signed: false, installable: false, bundleId: info.CFBundleIdentifier, version: info.CFBundleShortVersionString, build: info.CFBundleVersion, language: 'fr', architectures, platform: 'IOS', files: Object.fromEntries(required.filter(name => statSync(join(app, name)).isFile()).map(name => [name, fileHash(join(app, name))])) };
}
