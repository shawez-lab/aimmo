import { build } from 'esbuild';
import { rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const file = join(root, `.assets-export-${process.pid}.mjs`);
try {
  // Le seul module natif de préparation, sharp, reste dans le workspace de construction.
  await build({ stdin: { contents: "export { generateNativeAssets } from './src/assets.ts';", resolveDir: root }, outfile: file, bundle: true, platform: 'node', format: 'esm', external: ['sharp'] });
  const { generateNativeAssets } = await import(pathToFileURL(file).href);
  const manifest = await generateNativeAssets(root);
  console.log(`Ressources AIMMO préparées : ${manifest.files.length} fichiers issus du dessin partagé.`);
} finally { await rm(file, { force: true }); }
