import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listPackageSourceFiles } from './package-source-files.ts';

const roots: string[] = [];
const central = 'packages/core/src/envoi/controle.ts';
const channelCall = /\.deliver\s*\(|\[\s*['"]deliver['"]\s*\]/;

function write(root: string, path: string, contents: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), contents);
}

function git(root: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'aimmo-source-guard-'));
  roots.push(root);
  git(root, 'init', '-q');
  write(root, '.gitignore', 'dist/\n');
  write(root, central, 'await channel.deliver(message);\nawait mailbox.deliver(message);\n');
  git(root, 'add', '.gitignore', central);
  return root;
}

function callers(root: string): string[] {
  return listPackageSourceFiles(root)
    .filter((path) => channelCall.test(readFileSync(path, 'utf8')))
    .map((path) => relative(join(root, 'packages'), path));
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('QA07 · inventaire des sources du garde des canaux', () => {
  it.each([
    ['ts', 'await channel.deliver(message);'],
    ['js', "channel['deliver'](message);"],
    ['mjs', 'channel["deliver"](message);'],
  ])('détecte un appel interdit dans une nouvelle source .%s non committée', (extension, contents) => {
    const root = fixture();
    const source = `packages/new/src/send.${extension}`;
    write(root, source, contents);
    expect(git(root, 'ls-files', '--error-unmatch', central)).toContain(central);
    expect(git(root, 'status', '--short', '--untracked-files=all', '--', source)).toContain(`?? ${source}`);
    expect(callers(root)).toEqual(['core/src/envoi/controle.ts', `new/src/send.${extension}`]);
  });

  it('ne relit pas une copie compilée ignorée du contrôle central et la conserve intacte', () => {
    const root = fixture();
    const compiled = 'packages/demo/dist/demo-worker.mjs';
    mkdirSync(dirname(join(root, compiled)), { recursive: true });
    copyFileSync(join(root, central), join(root, compiled));
    expect(git(root, 'check-ignore', '--', compiled).trim()).toBe(compiled);
    expect(callers(root)).toEqual(['core/src/envoi/controle.ts']);
    expect(readFileSync(join(root, compiled))).toEqual(readFileSync(join(root, central)));
  });

  it('détecte encore un appel interdit dans un dist ignoré puis suivi de force', () => {
    const root = fixture();
    const forced = 'packages/demo/dist/forced.mjs';
    write(root, forced, 'await channel.deliver(message);');
    expect(git(root, 'check-ignore', '--', forced).trim()).toBe(forced);
    git(root, 'add', '-f', forced);
    expect(callers(root)).toEqual(['core/src/envoi/controle.ts', 'demo/dist/forced.mjs']);
  });

  it('relit le contenu de travail d’une source suivie et garde les exclusions et extensions du garde', () => {
    const root = fixture();
    const source = 'packages/new/src/send.ts';
    write(root, source, 'export {};');
    for (const path of ['packages/new/test/fake.ts', 'packages/new/node_modules/fake.js', 'packages/new/src/other.tsx', 'outside.ts']) {
      write(root, path, 'await channel.deliver(message);');
      git(root, 'add', '-f', path);
    }
    git(root, 'add', source);
    write(root, source, 'await channel.deliver(message);');
    expect(callers(root)).toEqual(['core/src/envoi/controle.ts', 'new/src/send.ts']);
  });

  it('préserve les chemins avec des espaces et des retours à la ligne', () => {
    const root = fixture();
    const source = 'packages/new/src/send now\nthen.ts';
    write(root, source, 'await channel.deliver(message);');
    expect(callers(root)).toEqual(['core/src/envoi/controle.ts', 'new/src/send now\nthen.ts']);
  });

  it('échoue quand une source suivie ne peut plus être lue', () => {
    const root = fixture();
    unlinkSync(join(root, central));
    expect(() => callers(root)).toThrow();
  });

  it('échoue hors d’un dépôt Git au lieu de valider un inventaire vide', () => {
    const root = mkdtempSync(join(tmpdir(), 'aimmo-no-git-'));
    roots.push(root);
    mkdirSync(join(root, 'packages'));
    expect(() => listPackageSourceFiles(root)).toThrow();
  });

  it('échoue quand Git est absent', () => {
    const root = fixture();
    const emptyPath = join(root, 'empty-path');
    mkdirSync(emptyPath);
    vi.stubEnv('PATH', emptyPath);
    expect(() => listPackageSourceFiles(root)).toThrow();
  });
});
