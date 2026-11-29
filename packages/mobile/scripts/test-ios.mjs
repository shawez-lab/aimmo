import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const version = (text = '0') => String(text).split('.').slice(0, 3).reduce((n, part, index) => n + Number(part) * 256 ** (2 - index), 0);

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
  try {
    mkdirSync(resolve(root, 'build'), { recursive: true });
    rmSync(resultBundle, { recursive: true, force: true });
    run('xcrun', ['simctl', 'boot', simulatorId]);
    run('xcrun', ['simctl', 'bootstatus', simulatorId, '-b']);
    // Le Keychain du simulateur exige les habilitations de base : identité ad hoc locale, jamais un compte Apple.
    run('xcodebuild', ['-project', 'ios/App/App.xcodeproj', '-scheme', 'App', '-configuration', 'Debug', '-sdk', 'iphonesimulator', '-destination', `id=${simulatorId}`, '-derivedDataPath', 'build/ios-ui', '-resultBundlePath', resultBundle, '-parallel-testing-enabled', 'NO', '-only-testing:AppUITests', 'CODE_SIGNING_ALLOWED=YES', 'CODE_SIGN_IDENTITY=-', 'CODE_SIGN_INJECT_BASE_ENTITLEMENTS=YES', 'DEVELOPMENT_TEAM=', 'PROVISIONING_PROFILE_SPECIFIER=', 'test']);
    return { simulatorId, model: model.name, runtime: runtime.version, resultBundle };
  } finally {
    // Cet identifiant vient seulement de create. Aucun shutdown/delete global, même en cas d'échec.
    try { run('xcrun', ['simctl', 'shutdown', simulatorId]); }
    finally { run('xcrun', ['simctl', 'delete', simulatorId]); }
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  console.log(JSON.stringify(runIOSUITests()));
}
