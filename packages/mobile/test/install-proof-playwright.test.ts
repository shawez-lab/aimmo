import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, chmodSync, cpSync, existsSync, lstatSync, readlinkSync, realpathSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const fixtures: string[] = [];
afterEach(() => { for (const dir of fixtures.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function fixture() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'aimmo-proof-install-'))); fixtures.push(dir);
  const repo = join(dir, 'workspace with spaces'), runner = join(dir, 'runner temp'), bin = join(dir, 'fake-bin');
  for (const p of [join(repo, 'packages/mobile/scripts'), join(repo, 'node_modules/rollup'), runner, bin]) mkdirSync(p, { recursive: true });
  const script = join(repo, 'packages/mobile/scripts/install-proof-playwright.mjs');
  cpSync(new URL('../scripts/install-proof-playwright.mjs', import.meta.url), script);
  writeFileSync(join(repo, 'package.json'), '{"private":true,"workspaces":["packages/*"],"devDependencies":{"rollup":"unavailable-fixture"}}\n');
  writeFileSync(join(repo, 'package-lock.json'), 'locked product bytes\n');
  writeFileSync(join(repo, 'node_modules/rollup/marker'), 'existing product module\n');
  const npm = join(bin, 'npm');
  writeFileSync(npm, `#!/usr/bin/env node
const fs = require('node:fs'), path = require('node:path');
const args = process.argv.slice(2), prefix = args[args.indexOf('--prefix') + 1];
fs.writeFileSync(process.env.FAKE_NPM_LOG, JSON.stringify({args,cwd:process.cwd(),prefix}));
if (process.env.FAKE_NPM_FAIL) process.exit(17);
if (args[0] !== 'install' || process.cwd() !== prefix || !args.includes('--workspaces=false') || !args.includes('--ignore-scripts') || !args.includes('--package-lock=false')) process.exit(91);
const pkg = JSON.parse(fs.readFileSync(path.join(prefix,'package.json'),'utf8'));
if (pkg.private !== true || pkg.dependencies.playwright !== '1.65.1' || pkg.workspaces) process.exit(92);
for (const name of ['playwright','playwright-core']) {
  const at = path.join(prefix,'node_modules',name); fs.mkdirSync(at,{recursive:true});
  fs.writeFileSync(path.join(at,'package.json'), JSON.stringify({name,version:process.env.FAKE_NPM_VERSION || '1.65.1'}));
}
fs.writeFileSync(path.join(prefix,'node_modules/playwright/cli.js'), 'console.log("proof CLI");');
`);
  chmodSync(npm, 0o700);
  const log = join(dir, 'npm-call.json');
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: bin + ':' + process.env.PATH, RUNNER_TEMP: runner, FAKE_NPM_LOG: log };
  const run = (extra: NodeJS.ProcessEnv = {}) => spawnSync(process.execPath, [script], { cwd: dir, env: { ...env, ...extra }, encoding: 'utf8' });
  const unchanged = () => {
    expect(readFileSync(join(repo, 'package-lock.json'), 'utf8')).toBe('locked product bytes\n');
    expect(readFileSync(join(repo, 'package.json'), 'utf8')).toBe('{"private":true,"workspaces":["packages/*"],"devDependencies":{"rollup":"unavailable-fixture"}}\n');
    expect(readFileSync(join(repo, 'node_modules/rollup/marker'), 'utf8')).toBe('existing product module\n');
  };
  return { repo, runner, log, run, unchanged };
}

describe('QA14 · navigateur de preuve isolé', () => {
  it('installe hors workspace et expose les deux modules sans retoucher le produit', () => {
    const f = fixture(), r = f.run(); expect(r.status, r.stderr).toBe(0);
    const call = JSON.parse(readFileSync(f.log, 'utf8'));
    expect(call.cwd).toBe(call.prefix); expect(call.prefix.startsWith(f.runner + '/')).toBe(true);
    expect(call.args).toEqual(['install', '--prefix', call.prefix, '--workspaces=false', '--ignore-scripts', '--package-lock=false', '--no-audit', '--no-fund']);
    for (const name of ['playwright', 'playwright-core']) {
      const link = join(f.repo, 'node_modules', name); expect(lstatSync(link).isSymbolicLink()).toBe(true);
      expect(resolve(join(f.repo, 'node_modules'), readlinkSync(link))).toBe(join(call.prefix, 'node_modules', name));
    }
    const cli = spawnSync(process.execPath, [join(f.repo, 'node_modules/playwright/cli.js')], { encoding: 'utf8' });
    expect(cli.status).toBe(0); expect(cli.stdout.trim()).toBe('proof CLI'); f.unchanged();
  });
  it('refuse RUNNER_TEMP absent avant npm', () => {
    const f = fixture(), r = f.run({ RUNNER_TEMP: '' }); expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('RUNNER_TEMP'); expect(existsSync(f.log)).toBe(false); f.unchanged();
  });
  it('refuse un préfixe contenu dans le workspace', () => {
    const f = fixture(), r = f.run({ RUNNER_TEMP: f.repo }); expect(r.status).not.toBe(0);
    expect(existsSync(f.log)).toBe(false); f.unchanged();
  });
  it('propage un échec npm sans exposer de module partiel', () => {
    const f = fixture(), r = f.run({ FAKE_NPM_FAIL: '1' }); expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('17'); expect(existsSync(join(f.repo, 'node_modules/playwright'))).toBe(false); f.unchanged();
  });
  it('refuse une version différente avant les deux liaisons', () => {
    const f = fixture(), r = f.run({ FAKE_NPM_VERSION: '0.0.0' }); expect(r.status).not.toBe(0);
    expect(existsSync(join(f.repo, 'node_modules/playwright'))).toBe(false); expect(existsSync(join(f.repo, 'node_modules/playwright-core'))).toBe(false); f.unchanged();
  });
  it('conserve un module existant au lieu de le remplacer', () => {
    const f = fixture(); mkdirSync(join(f.repo, 'node_modules/playwright'));
    writeFileSync(join(f.repo, 'node_modules/playwright/marker'), 'keep'); const r = f.run();
    expect(r.status).not.toBe(0); expect(existsSync(f.log)).toBe(false); expect(readFileSync(join(f.repo, 'node_modules/playwright/marker'), 'utf8')).toBe('keep'); f.unchanged();
  });
  it('refuse un node_modules entier symbolique', () => {
    const f = fixture(), modules = join(f.repo, 'node_modules'); rmSync(modules, { recursive: true });
    symlinkSync(f.runner, modules, 'dir'); const r = f.run(); expect(r.status).not.toBe(0);
    expect(existsSync(f.log)).toBe(false); expect(lstatSync(modules).isSymbolicLink()).toBe(true);
  });
});
