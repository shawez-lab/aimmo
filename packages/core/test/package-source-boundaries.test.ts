import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { listPackageSourceFiles } from './package-source-files.ts';

const roots: string[] = [];
const vaultAuthors = ['core/src/conformite/coffre.ts', 'core/src/conformite/dossier-fige.ts', 'core/src/conformite/dossier-lcb-agence.ts', 'core/src/conformite/registre-traitements.ts'];
const pushAuthors = ['core/src/envoi/controle.ts'];
const boundaries = [
  { name: '[R15] coffre', authors: vaultAuthors, violation: 'export const query = "SELECT id FROM compliance_vault_pieces";', matches: (source: string) => source.includes('compliance_vault_pieces') },
  { name: '[R225] notifications', authors: pushAuthors, violation: 'await service.pushToDevices(order);', matches: (source: string) => /\.pushToDevices\s*\(|\[\s*['"`]pushToDevices['"`]\s*\]/.test(source) },
];

function write(root: string, path: string, contents: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), contents);
}

function git(root: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'aimmo-source-boundaries-'));
  roots.push(root);
  git(root, 'init', '-q');
  write(root, '.gitignore', 'dist/\n');
  for (const author of vaultAuthors) write(root, 'packages/' + author, 'export const query = "SELECT id FROM compliance_vault_pieces";');
  write(root, 'packages/' + pushAuthors[0], 'await service.pushToDevices(order);');
  git(root, 'add', '.');
  return root;
}

function offenders(root: string, boundary: (typeof boundaries)[number]): string[] {
  return listPackageSourceFiles(root)
    .filter((path) => boundary.matches(readFileSync(path, 'utf8')))
    .map((path) => relative(join(root, 'packages'), path))
    .filter((path) => !boundary.authors.includes(path));
}

function compiledCopy(root: string): { path: string; contents: string } {
  const path = 'packages/demo/dist/bundle.mjs';
  const contents = [...vaultAuthors, ...pushAuthors].map((author) => readFileSync(join(root, 'packages', author), 'utf8')).join('\n');
  write(root, path, contents);
  return { path, contents };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe.each(boundaries)('QA09 · frontière $name', (boundary) => {
  it('détecte une violation dans une nouvelle source non committée', () => {
    const root = fixture();
    expect(offenders(root, boundary)).toEqual([]);
    const path = 'packages/api/src/forbidden-access.ts';
    write(root, path, boundary.violation);
    expect(git(root, 'status', '--short', '--untracked-files=all', '--', path)).toContain(`?? ${path}`);
    expect(offenders(root, boundary)).toEqual(['api/src/forbidden-access.ts']);
  });

  it('conserve un bundle ignoré sans le confondre avec une nouvelle source', () => {
    const root = fixture();
    const copy = compiledCopy(root);
    expect(git(root, 'check-ignore', '--', copy.path).trim()).toBe(copy.path);
    expect(offenders(root, boundary)).toEqual([]);
    expect(readFileSync(join(root, copy.path), 'utf8')).toBe(copy.contents);
  });

  it('détecte le même bundle dans dist dès qu’il est suivi de force', () => {
    const root = fixture();
    const copy = compiledCopy(root);
    expect(git(root, 'check-ignore', '--', copy.path).trim()).toBe(copy.path);
    git(root, 'add', '-f', copy.path);
    expect(offenders(root, boundary)).toEqual(['demo/dist/bundle.mjs']);
    expect(readFileSync(join(root, copy.path), 'utf8')).toBe(copy.contents);
  });
});
