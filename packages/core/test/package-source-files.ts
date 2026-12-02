import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

export function listPackageSourceFiles(repositoryRoot: string): string[] {
  // Les sources suivies restent contrôlées même si elles sont ignorées ; les nouvelles sources non ignorées aussi.
  // Toute erreur Git remonte au garde : un inventaire impossible ne vaut jamais une validation.
  const paths = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', 'packages/'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).split('\0');
  return [...new Set(paths)]
    .filter((path) => path.startsWith('packages/') && /\.(?:ts|js|mjs)$/.test(path))
    .filter((path) => !path.split('/').slice(0, -1).some((name) => name === 'node_modules' || name === 'test'))
    .sort()
    .map((path) => join(repositoryRoot, path));
}
