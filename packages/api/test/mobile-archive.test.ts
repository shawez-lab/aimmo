import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// Les outils Apple sont des doubles explicites. Ces essais n’annoncent aucune compilation native.
function fixture(scenario = 'valid', args: string[] = [], noTools = false) {
  const dir = mkdtempSync(join(tmpdir(), 'aimmo archive inventée ')), mobile = join(dir, 'packages/mobile');
  try {
    mkdirSync(join(mobile, 'scripts'), { recursive: true });
    mkdirSync(join(dir, 'bin')); mkdirSync(join(dir, 'SDK inventé'));
    const log = join(dir, 'commands.jsonl');
    for (const name of ['archive-ios.mjs', 'verify-ios-archive.mjs']) {
      const source = new URL('../../mobile/scripts/' + name, import.meta.url);
      if (existsSync(source)) writeFileSync(join(mobile, 'scripts', name), readFileSync(source));
    }
    for (const name of ['assets.mjs', 'build.mjs']) writeFileSync(join(mobile, 'scripts', name), `import fs from 'node:fs';fs.appendFileSync(process.env.FIXTURE_LOG,JSON.stringify(['${name}'])+'\\n');`);
    const cap = join(dir, 'node_modules/@capacitor/cli/bin'); mkdirSync(cap, { recursive: true });
    writeFileSync(join(cap, 'capacitor'), "const fs=require('node:fs');fs.appendFileSync(process.env.FIXTURE_LOG,JSON.stringify(['cap',...process.argv.slice(2)])+'\\n');fs.mkdirSync('ios/App/App',{recursive:true});fs.writeFileSync('ios/App/App/capacitor.config.json',JSON.stringify({appId:'fr.aimmo.agent',appName:'AIMMO'}));");
    const appInfo = { CFBundleIdentifier: 'fr.aimmo.agent', CFBundleDisplayName: 'AIMMO', CFBundleExecutable: 'App', CFBundlePackageType: 'APPL', CFBundleShortVersionString: '1.0', CFBundleVersion: '1', CFBundleDevelopmentRegion: 'fr', CFBundleLocalizations: ['fr'], LSRequiresIPhoneOS: true, DTPlatformName: 'iphoneos', CFBundleSupportedPlatforms: ['iPhoneOS'], UIRequiredDeviceCapabilities: ['arm64'], CFBundleIcons: { CFBundlePrimaryIcon: { CFBundleIconName: 'AppIcon' } } };
    const tool = `#!/` + process.execPath.slice(1) + `
const fs=require('node:fs'),path=require('node:path'),cmd=path.basename(process.argv[1]),args=process.argv.slice(2),scenario=process.env.FAKE_CASE;
fs.appendFileSync(process.env.FIXTURE_LOG,JSON.stringify([cmd,...args])+'\\n');
if(cmd==='xcrun'){
 if(args.includes('--show-sdk-path')){if(scenario==='missing-sdk')process.exit(1);console.log(${JSON.stringify(join(dir, 'SDK inventé'))});}
 else if(args[0]==='lipo')console.log(scenario==='sim-arch'?'x86_64':'arm64');
 else if(args[0]==='vtool')console.log('Load command 1\\n platform '+(scenario==='sim-platform'?'IOSSIMULATOR':'IOS')+'\\n minos 15.0\\n sdk 26.0');
 else process.exit(1);
}else if(cmd==='xcodebuild'){
 if(args.includes('-version')){console.log('Xcode '+(scenario==='old-xcode'?'25.0':'26.3')+'\\nBuild version inventée');process.exit(0);}
 if(scenario==='build-error')process.exit(65);
 const archive=args[args.indexOf('-archivePath')+1],app=path.join(archive,'Products/Applications/App.app');fs.mkdirSync(app,{recursive:true});
 const info=${JSON.stringify(appInfo)};if(scenario==='language')info.CFBundleDevelopmentRegion='en';if(scenario==='bundle')info.CFBundleIdentifier='fr.autre.invente';
 fs.writeFileSync(path.join(app,'Info.plist'),JSON.stringify(info));
 fs.writeFileSync(path.join(archive,'Info.plist'),JSON.stringify({ApplicationProperties:{ApplicationPath:'Applications/App.app',CFBundleIdentifier:'fr.aimmo.agent',CFBundleShortVersionString:'1.0',CFBundleVersion:'1'}}));
 fs.writeFileSync(path.join(app,'capacitor.config.json'),JSON.stringify({appId:'fr.aimmo.agent',appName:'AIMMO'}));
 for(const name of ['App','Assets.car','Base.lproj/Main.storyboardc/fixture','Base.lproj/LaunchScreen.storyboardc/fixture','public/app/index.html','public/app/native.js']){const p=path.join(app,name);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,name.endsWith('.html')?'<html lang="fr">Jeu inventé</html>':'fixture inventée');}
 if(scenario==='resource')fs.rmSync(path.join(app,'public/app/native.js'));
 if(scenario==='profile')fs.writeFileSync(path.join(app,'embedded.mobileprovision'),'fixture inventée');
}else if(cmd==='plutil'){console.log(fs.readFileSync(args.at(-1),'utf8'));}
else if(cmd==='codesign'){if(scenario==='signed')process.exit(0);console.error('code object is not signed at all');process.exit(1);}
else process.exit(1);
`;
    if (!noTools) for (const name of ['xcrun', 'xcodebuild', 'plutil', 'codesign']) writeFileSync(join(dir, 'bin', name), tool, { mode: 0o755 });
    if (scenario === 'existing') mkdirSync(join(mobile, 'build/ios-device/AIMMO.xcarchive'), { recursive: true });
    const result = spawnSync(process.execPath, [join(mobile, 'scripts/archive-ios.mjs'), ...args], { cwd: mobile, env: { PATH: join(dir, 'bin'), FIXTURE_LOG: log, FAKE_CASE: scenario }, encoding: 'utf8' });
    const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line) as string[]) : [];
    return { status: result.status, stdout: result.stdout, stderr: result.stderr, calls, report: existsSync(join(mobile, 'build/ios-device/archive-report.json')) ? JSON.parse(readFileSync(join(mobile, 'build/ios-device/archive-report.json'), 'utf8')) : null };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

it('NAT08 · le vrai CLI prépare puis appelle archive pour iphoneos arm64, sans signature ni export', () => {
  const result = fixture(); expect(result.status, result.stderr).toBe(0);
  const archive = result.calls.find(call => call[0] === 'xcodebuild' && call.includes('archive'))!;
  expect(archive).toEqual(expect.arrayContaining(['-sdk', 'iphoneos', '-destination', 'generic/platform=iOS', 'ARCHS=arm64', 'ONLY_ACTIVE_ARCH=NO', 'CODE_SIGNING_ALLOWED=NO', 'CODE_SIGNING_REQUIRED=NO', 'CODE_SIGN_IDENTITY=', 'DEVELOPMENT_TEAM=']));
  expect(result.calls.some(call => call.includes('-exportArchive') || call.includes('exportArchive') || call.includes('-allowProvisioningUpdates'))).toBe(false);
  expect(result.calls.findIndex(call => call[0] === 'assets.mjs')).toBeLessThan(result.calls.indexOf(archive));
  expect(result.calls).toContainEqual(['cap', 'sync', 'ios']);
  expect(result.report).toMatchObject({ format: 'aimmo-iphone-archive/1', signed: false, installable: false, bundleId: 'fr.aimmo.agent', language: 'fr', architectures: ['arm64'], platform: 'IOS' });
});

it('NAT08 · aucun outil Apple absent ne devient une réussite ou ne lance la préparation', () => {
  const result = fixture('valid', [], true); expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('docs/mobile/CONSTRUCTION.md'); expect(result.calls).toEqual([]); expect(result.report).toBeNull();
});
for (const scenario of ['missing-sdk', 'old-xcode', 'existing']) it('NAT08 · '+scenario+' refuse avant toute préparation', () => {
  const result = fixture(scenario); expect(result.status).not.toBe(0); expect(result.calls.some(call => call[0] === 'assets.mjs')).toBe(false); expect(result.report).toBeNull();
});
for (const scenario of ['build-error', 'sim-arch', 'sim-platform', 'language', 'bundle', 'resource', 'profile', 'signed']) it('NAT08 · '+scenario+' ne produit aucun rapport de réussite', () => {
  const result = fixture(scenario); expect(result.status, result.stdout).not.toBe(0); expect(result.report).toBeNull();
});
it('NAT08 · un argument libre est refusé avant tout sous-processus', () => {
  const result = fixture('valid', ['--archivePath', 'autre chemin']); expect(result.status).not.toBe(0); expect(result.calls).toEqual([]);
});
it('NAT08 · projet, commande npm et job appareil déclarent réellement le français et une archive distincte', () => {
  const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
  const plist = read('../../mobile/ios/App/App/Info.plist'), project = read('../../mobile/ios/App/App.xcodeproj/project.pbxproj');
  expect(plist).toMatch(/<key>CFBundleDevelopmentRegion<\/key>\s*<string>fr<\/string>/);
  expect(plist).toMatch(/<key>CFBundleLocalizations<\/key>\s*<array>\s*<string>fr<\/string>\s*<\/array>/);
  expect(plist).toMatch(/<key>UIRequiredDeviceCapabilities<\/key>\s*<array>\s*<string>arm64<\/string>/);
  expect(project).toContain('developmentRegion = fr;'); expect(project).toMatch(/knownRegions = \(\s*fr,\s*Base,/);
  expect(JSON.parse(read('../../mobile/package.json')).scripts['build:ios:archive']).toBe('node scripts/archive-ios.mjs');
  const workflow = read('../../../.github/workflows/mobile.yml');
  expect(workflow).toMatch(/ios-archive:[\s\S]*?runs-on: macos-15/); expect(workflow).toContain('npm run build:ios:archive --workspace @aimmo/mobile');
  expect(workflow).toContain('packages/mobile/build/ios-device/AIMMO.xcarchive'); expect(workflow).toContain('packages/mobile/build/ios-device/archive-report.json');
});
