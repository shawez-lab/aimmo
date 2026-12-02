import { build } from 'esbuild';
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, resolve, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), repo = resolve(root, '../..');
const temp = await mkdtemp(join(tmpdir(), 'aimmo-demo-build-')), out = join(root, 'dist');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
try {
    const generator = join(temp, 'generator.mjs');
    const generated = await build({ absWorkingDir: repo, metafile: true, entryPoints: [join(root, 'tools/generate.ts')], outfile: generator, bundle: true, platform: 'node', format: 'esm', plugins: [{ name: 'node-fixture-only', setup(b) {
                    b.onResolve({ filter: /sqlite\.ts$/ }, args => resolve(args.resolveDir, args.path) === join(repo, 'packages/core/test/sqlite.ts') ? { path: join(root, 'tools/sqlite-fixture.ts') } : undefined);
                    b.onResolve({ filter: /migrations\.ts$/ }, args => resolve(args.resolveDir, args.path) === join(repo, 'packages/core/test/migrations.ts') ? { path: 'demo-migrations', namespace: 'demo-fixture' } : undefined);
                    b.onLoad({ filter: /.*/, namespace: 'demo-fixture' }, () => ({ contents: `import {readdirSync,readFileSync} from 'node:fs';const dir=${JSON.stringify(join(repo, 'db/migrations'))};export const loadMigrations=()=>readdirSync(dir).filter(x=>x.endsWith('.sql')).sort().map(x=>({id:x.slice(0,-4),sql:readFileSync(dir+'/'+x,'utf8')}));`, resolveDir: root }));
                } }] });
    const { generatedSeed } = await import(pathToFileURL(generator).href), seed = await generatedSeed();
    await mkdir(out, { recursive: true });
    const wasmPath = createRequire(import.meta.url).resolve('@sqlite.org/sqlite-wasm/sqlite3.wasm'), wasm = await readFile(wasmPath);
    const expected = { seedSha256: seed.sha256, wasmSha256: digest(wasm), facts: seed.facts };
    const source = `import init from '@sqlite.org/sqlite-wasm';\nimport {attachDemoWorker} from './src/worker.ts';\nimport {sqliteMemory,disablePersistentVfs} from './src/sqlite.ts';\nimport {sealDemoWorkerNetwork} from './src/network.ts';\nsealDemoWorkerNetwork(globalThis);\nglobalThis.sqlite3ApiConfig={disable:{vfs:{kvvfs:true,opfs:true,'opfs-sahpool':true,'opfs-wl':true}}};\nattachDemoWorker(globalThis,${JSON.stringify(expected)},async wasm=>{const sqlite=await init({wasmBinary:wasm});disablePersistentVfs(sqlite);return bytes=>sqliteMemory(sqlite,bytes);});\n`;
    const result = await build({ absWorkingDir: repo, stdin: { contents: source, resolveDir: root, loader: 'js' }, outfile: join(out, 'demo-worker.mjs'), bundle: true, platform: 'browser', format: 'esm', target: ['safari16', 'chrome110'], metafile: true });
    if (Object.keys(result.metafile.inputs).some(p => p.includes('/test/') || p.includes('/tools/')))
        throw Error('Une fabrique Node entre dans le Worker');
    await writeFile(join(out, 'seed.sqlite'), seed.bytes);
    await writeFile(join(out, 'seed.json'), JSON.stringify(seed.facts) + '\n');
    await copyFile(wasmPath, join(out, 'sqlite3.wasm'));
    const files = {};
    for (const name of ['demo-worker.mjs', 'seed.sqlite', 'seed.json', 'sqlite3.wasm'])
        files[name] = digest(await readFile(join(out, name)));
    const sources = {};
    const sourceFiles = new Set([...Object.keys(generated.metafile.inputs), ...Object.keys(result.metafile.inputs), 'package-lock.json', 'packages/demo/scripts/build.mjs', ...await readdir(join(repo, 'db/migrations')).then(names => names.filter(name => name.endsWith('.sql')).map(name => 'db/migrations/' + name))]);
    for (const name of [...sourceFiles].sort()) {
        if (name === '<stdin>' || name.startsWith('demo-fixture:'))
            continue;
        const normalized = name.replaceAll('\\', '/'), at = normalized.lastIndexOf('node_modules/');
        const label = at < 0 ? normalized : normalized.slice(at);
        if (at < 0 && (label.startsWith('../') || label.startsWith('/')))
            throw Error('Source hors dépôt');
        sources[label] = digest(await readFile(resolve(repo, name)));
    }
    await writeFile(join(out, 'manifest.json'), JSON.stringify({ format: 'aimmo-demo-assets/1', invented: true, sqlite: '3.54.1-build1', facts: seed.facts, files, sources, limits: { nativeIsolation: 'not-delivered', persistentStorage: false, productionEntry: false } }, null, 2) + '\n');
    console.log(`Démonstration locale préparée : ${Object.keys(files).length} assets vérifiables dans ${relative(repo, out)}, aucune ouverture de production.`);
}
finally {
    await rm(temp, { recursive: true, force: true });
}
