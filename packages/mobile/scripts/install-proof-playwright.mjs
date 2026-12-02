import { lstatSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const version = '1.65.1';
const repository = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../..'));
const packages = ['playwright', 'playwright-core'];

function exists(path) {
  try { lstatSync(path); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

try {
  const configuredTemp = process.env.RUNNER_TEMP;
  if (!configuredTemp || !isAbsolute(configuredTemp)) throw new Error('RUNNER_TEMP doit être un dossier absolu extérieur au dépôt.');
  const runnerTemp = realpathSync(configuredTemp), location = relative(repository, runnerTemp);
  if (!location || (location !== '..' && !location.startsWith('..' + sep) && !isAbsolute(location))) throw new Error('RUNNER_TEMP doit rester extérieur au dépôt.');
  const modules = join(repository, 'node_modules'), stat = lstatSync(modules);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('node_modules doit être un vrai dossier.');
  for (const name of packages) if (exists(join(modules, name))) throw new Error(`Le module existant ${name} est conservé ; installation refusée.`);
  const manifests = ['package.json', 'package-lock.json'].map((name) => [name, readFileSync(join(repository, name))]);
  const tool = mkdtempSync(join(runnerTemp, 'aimmo-playwright-'));
  writeFileSync(join(tool, 'package.json'), JSON.stringify({ name: 'aimmo-proof-playwright', private: true, dependencies: { playwright: version } }) + '\n', { mode: 0o600 });
  const installed = spawnSync('npm', ['install', '--prefix', tool, '--workspaces=false', '--ignore-scripts', '--package-lock=false', '--no-audit', '--no-fund'], {
    cwd: tool, env: { ...process.env, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1' }, stdio: 'inherit',
  });
  if (installed.error) throw installed.error;
  if (installed.status !== 0) throw new Error(`Installation Playwright arrêtée : npm exit ${installed.status ?? installed.signal}.`);
  for (const [name, before] of manifests) if (!readFileSync(join(repository, name)).equals(before)) throw new Error(`Le manifeste produit ${name} a changé.`);
  for (const name of packages) {
    const at = join(tool, 'node_modules', name);
    if (!realpathSync(at).startsWith(tool + sep) || JSON.parse(readFileSync(join(at, 'package.json'), 'utf8')).version !== version) throw new Error(`Version de preuve incorrecte : ${name}.`);
  }
  if (!lstatSync(join(tool, 'node_modules/playwright/cli.js')).isFile()) throw new Error('CLI Playwright absente.');
  for (const name of packages) symlinkSync(relative(modules, join(tool, 'node_modules', name)), join(modules, name), 'dir');
  console.log(`Playwright ${version} prêt hors workspaces ; CLI : node node_modules/playwright/cli.js`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
