import { expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
it('[R26] NAT05b1 · les vrais assets générés portent leurs empreintes et la provenance complète, sans entrée de production', async () => {
    const root = fileURLToPath(new URL('../', import.meta.url));
    await promisify(execFile)(process.execPath, ['scripts/build.mjs'], { cwd: root });
    const manifest = JSON.parse(await readFile(root + 'dist/manifest.json', 'utf8'));
    expect(manifest).toMatchObject({ format: 'aimmo-demo-assets/1', invented: true, sqlite: '3.54.1-build1', limits: { nativeIsolation: 'not-delivered', persistentStorage: false, productionEntry: false } });
    expect(Object.keys(manifest.files).sort()).toEqual(['demo-worker.mjs', 'seed.json', 'seed.sqlite', 'sqlite3.wasm']);
    for (const [name, hash] of Object.entries(manifest.files)) {
        expect(createHash('sha256').update(await readFile(root + 'dist/' + name)).digest('hex')).toBe(hash);
    }
    expect(manifest.sources).toHaveProperty('packages/api/src/app.ts');
    expect(manifest.sources).toHaveProperty('packages/demo/src/seed.ts');
    expect(manifest.sources).toHaveProperty('packages/demo/src/network.ts');
    expect(Object.keys(manifest.sources).some(name => name.startsWith('db/migrations/'))).toBe(true);
    expect(JSON.stringify(manifest)).not.toContain('/Users/');
    const facts = JSON.parse(await readFile(root + 'dist/seed.json', 'utf8'));
    expect(facts).toEqual(manifest.facts);
    expect(facts).not.toHaveProperty('token');
    expect(facts).not.toHaveProperty('apiKeys');
    expect(await readFile(root + 'dist/demo-worker.mjs', 'utf8')).not.toContain('node:sqlite');
}, 15000);
