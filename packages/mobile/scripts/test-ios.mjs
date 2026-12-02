import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makeStartupReport } from './startup-report.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const version = (text = '0') => String(text).split('.').slice(0, 3).reduce((n, part, index) => n + Number(part) * 256 ** (2 - index), 0);

/** Seulement trois champs fermés ; aucune URL, exception ni valeur fournie par une page. */
export function collectIOSStartupDiagnostic(root, simulatorId, run) {
  const container = run('xcrun', ['simctl', 'get_app_container', simulatorId, 'fr.aimmo.agent', 'data'], { capture: true }).trim();
  if (!container.startsWith('/')) throw new Error('Sandbox de diagnostic iPhone absente.');
  const raw = resolve(container, 'Library/Caches/aimmo-startup-ios-diagnostic.json');
  try {
    if (statSync(raw).size > 4096) throw new Error('Diagnostic iPhone refusé.');
    const value = JSON.parse(readFileSync(raw, 'utf8'));
    if (!value || Object.keys(value).sort().join(',') !== 'cause,format,phase' || value.format !== 1 || !['url', 'load', 'ready', 'collect', 'fetch', 'decode', 'write'].includes(value.phase) || !['pending', 'ok', 'timeout', 'refused', 'outside', 'encoding', 'javascript-exception', 'result-type-unsupported'].includes(value.cause) || (value.phase !== 'collect' && ['javascript-exception', 'result-type-unsupported'].includes(value.cause))) throw new Error('Diagnostic iPhone refusé.');
    const target = resolve(root, 'build/startup-ios-diagnostic.json');
    mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, JSON.stringify(value, null, 2) + '\n');
    return target;
  } catch { throw new Error('Diagnostic iPhone absent ou refusé.'); }
  finally { rmSync(raw, { force: true }); }
}

/** Le brut de code ne survit jamais à la collecte ; seuls tailles et empreintes quittent le simulateur. */
export function collectIOSStartupReport(root, simulatorId, run) {
  const container = run('xcrun', ['simctl', 'get_app_container', simulatorId, 'fr.aimmo.agent', 'data'], { capture: true }).trim();
  if (!container.startsWith('/')) throw new Error('Sandbox de mesure iPhone absente.');
  const raw = resolve(container, 'Library/Caches/aimmo-startup-ios.json');
  try {
    if (statSync(raw).size > 32_000_000) throw new Error('Relevé iPhone trop volumineux.');
    const input = JSON.parse(readFileSync(raw, 'utf8'));
    if (input.platform !== 'ios' || !Array.isArray(input.served)) throw new Error('Relevé iPhone invalide.');
    const catalogue = input.served.map((item) => {
      if (!item || typeof item.path !== 'string' || !/^\/app\/(?:[A-Za-z0-9_-]+\/?)*(?:\.[A-Za-z0-9]+)?$/.test(item.path) || item.path.includes('..')) throw new Error('Chemin de code iPhone invalide.');
      return { path: item.path, source: readFileSync(resolve(root, 'dist', item.path === '/app/' ? 'app/index.html' : item.path.slice(1)), 'utf8') };
    });
    const sdkVersion = JSON.parse(readFileSync(resolve(packageRoot, '../../node_modules/@capacitor/ios/package.json'), 'utf8')).version;
    const report = makeStartupReport({ ...input, sdkVersion, catalogue });
    const target = resolve(root, 'build/startup-ios-report.json');
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, JSON.stringify(report, null, 2) + '\n');
    return target;
  } finally { rmSync(raw, { force: true }); }
}

/** Chaque exécution crée son propre appareil vide : jamais le simulateur personnel déjà ouvert. */
export function runIOSUITests(options = {}) {
  const root = resolve(options.root ?? packageRoot);
  const run = options.run ?? ((command, args, settings = {}) => {
    const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', stdio: settings.capture ? ['ignore', 'pipe', 'inherit'] : 'inherit' });
    if (result.error) throw new Error(`${command} indisponible : installer Xcode et son runtime iOS.`);
    if (result.status !== 0) throw new Error(`${command} a échoué avec le statut ${result.status}.`);
    return result.stdout ?? '';
  });
  const list = (kind) => JSON.parse(run('xcrun', ['simctl', 'list', kind, '--json'], { capture: true }))[kind];
  const runtime = list('runtimes').filter((r) => r.isAvailable === true && String(r.name).startsWith('iOS ')).sort((a, b) => version(b.version) - version(a.version))[0];
  if (!runtime) throw new Error('Aucun runtime iOS disponible : installer un simulateur dans Xcode.');
  const runtimeVersion = version(runtime.version);
  const models = list('devicetypes').filter((d) => d.productFamily === 'iPhone' && (d.minRuntimeVersion ?? version(d.minRuntimeVersionString)) <= runtimeVersion && (d.maxRuntimeVersion ?? (d.maxRuntimeVersionString ? version(d.maxRuntimeVersionString) : Infinity)) >= runtimeVersion);
  models.sort((a, b) => (b.minRuntimeVersion ?? version(b.minRuntimeVersionString)) - (a.minRuntimeVersion ?? version(a.minRuntimeVersionString)) || a.name.localeCompare(b.name));
  const model = models[0];
  if (!model) throw new Error('Aucun modèle iPhone compatible avec le runtime iOS.');
  run(process.execPath, ['scripts/assets.mjs']);
  run(process.execPath, ['scripts/build.mjs']);
  run(process.execPath, ['../../node_modules/@capacitor/cli/bin/capacitor', 'sync', 'ios']);
  const simulatorId = run('xcrun', ['simctl', 'create', `AIMMO-UI-${(options.nonce ?? randomUUID)()}`, model.identifier, runtime.identifier], { capture: true }).trim();
  if (!/^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/.test(simulatorId)) throw new Error('Identifiant du simulateur créé invalide.');
  const resultBundle = resolve(root, 'build/ios-ui-results.xcresult');
  let suiteError, collectionError, startupReport, startupDiagnostic;
  try {
    mkdirSync(resolve(root, 'build'), { recursive: true });
    rmSync(resultBundle, { recursive: true, force: true });
    rmSync(resolve(root, 'build/startup-ios-report.json'), { force: true });
    rmSync(resolve(root, 'build/startup-ios-diagnostic.json'), { force: true });
    run('xcrun', ['simctl', 'boot', simulatorId]);
    run('xcrun', ['simctl', 'bootstatus', simulatorId, '-b']);
    // Le Keychain du simulateur exige les habilitations de base : identité ad hoc locale, jamais un compte Apple.
    run('xcodebuild', ['-project', 'ios/App/App.xcodeproj', '-scheme', 'App', '-configuration', 'Debug', '-sdk', 'iphonesimulator', '-destination', `id=${simulatorId}`, '-derivedDataPath', 'build/ios-ui', '-resultBundlePath', resultBundle, '-parallel-testing-enabled', 'NO', '-only-testing:AppUITests', 'CODE_SIGNING_ALLOWED=YES', 'CODE_SIGN_IDENTITY=-', 'CODE_SIGN_INJECT_BASE_ENTITLEMENTS=YES', 'DEVELOPMENT_TEAM=', 'PROVISIONING_PROFILE_SPECIFIER=', 'test']);
  } catch (error) { suiteError = error; }
  finally {
    try { startupDiagnostic = collectIOSStartupDiagnostic(root, simulatorId, run); }
    catch (error) { collectionError = error; console.warn('Le diagnostic fermé de démarrage iPhone est absent ou refusé.'); }
    try { startupReport = collectIOSStartupReport(root, simulatorId, run); }
    catch (error) { collectionError ??= error; console.warn('Le relevé de démarrage iPhone n’a pas pu être établi.'); }
    // Cet identifiant vient seulement de create. Aucun shutdown/delete global, même en cas d'échec.
    try { run('xcrun', ['simctl', 'shutdown', simulatorId]); }
    finally { run('xcrun', ['simctl', 'delete', simulatorId]); }
  }
  if (suiteError) throw suiteError;
  if (collectionError) throw collectionError;
  return { simulatorId, model: model.name, runtime: runtime.version, resultBundle, startupReport, startupDiagnostic };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  console.log(JSON.stringify(runIOSUITests()));
}
