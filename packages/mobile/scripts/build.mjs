import { build } from 'esbuild';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const temp = await mkdtemp(join(tmpdir(), 'aimmo-mobile-'));
try {
  const exporter = join(temp, 'export.mjs');
  await build({ stdin: { contents: "export { AGENT_APP_FILES } from '../api/src/agent-app.ts'; export { createNativeFiles } from './src/shell.ts'; export { checkNativeShellBudget } from './src/budget.ts';", resolveDir: root }, outfile: exporter, bundle: true, platform: 'node', format: 'esm' });
  const { AGENT_APP_FILES, createNativeFiles, checkNativeShellBudget } = await import(pathToFileURL(exporter).href);
  const files = createNativeFiles(AGENT_APP_FILES);
  const out = join(root, 'dist');
  await rm(out, { recursive: true, force: true });
  for (const [path, body] of Object.entries(files)) {
    const file = join(out, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, body);
  }
  await build({ entryPoints: [join(root, 'web/bootstrap.js')], outfile: join(out, 'app/native.js'), bundle: true, platform: 'browser', target: ['safari15', 'chrome100'], minify: true });
  const bytes = checkNativeShellBudget({ ...files, 'app/native.js': await readFile(join(out, 'app/native.js'), 'utf8') });
  console.log(`Coquille native préparée : ${Object.keys(files).length} fichiers, ${bytes} octets compressés, aucun accès ni donnée de l’API.`);
} finally {
  await rm(temp, { recursive: true, force: true });
}
