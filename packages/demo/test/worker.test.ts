import { afterAll, beforeAll, expect, it } from 'vitest';
import { Worker } from 'node:worker_threads';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { build } from 'esbuild';
import { generatedSeed } from '../tools/generate.ts';
import type { DemoAccess, DemoAnswer, DemoCommand } from '../src/contract.ts';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
let worker: Worker, dir: string, seed: ArrayBuffer, wasm: ArrayBuffer, access: DemoAccess;
let lastDebug = '';
let networkCalls = 0;
let next = 0;
const pending = new Map<number, (answer: DemoAnswer) => void>();
const rpc = (body: object) => new Promise<DemoAnswer>((resolve, reject) => { const id = ++next, timer = setTimeout(() => { pending.delete(id); reject(Error('Worker sans réponse')); }, 5000); pending.set(id, answer => { clearTimeout(timer); resolve(answer); }); worker.postMessage({ ...body, id }); });
const request = (path: string, method = 'GET', body?: unknown) => {
    const command: DemoCommand = { type: 'request', generation: access.generation, url: 'https://demo.aimmo.invalid' + path, method, headers: [['authorization', 'Bearer ' + access.token], ['content-type', 'application/json']], ...(body === undefined ? {} : { body: new TextEncoder().encode(JSON.stringify(body)).buffer }) };
    return rpc({ type: 'command', command });
};
const data = (answer: DemoAnswer) => { expect(answer).toMatchObject({ kind: 'response', status: 200 }); if (answer.kind !== 'response')
    throw Error('Réponse absente'); return JSON.parse(new TextDecoder().decode(answer.body)); };
beforeAll(async () => {
    const made = await generatedSeed();
    seed = made.bytes.buffer;
    wasm = Uint8Array.from(await readFile(createRequire(import.meta.url).resolve('@sqlite.org/sqlite-wasm/sqlite3.wasm'))).buffer;
    const expected = { seedSha256: made.sha256, wasmSha256: createHash('sha256').update(new Uint8Array(wasm)).digest('hex'), facts: made.facts };
    await import('node:fs/promises').then(fs => fs.mkdir(join(root, 'dist'), { recursive: true }));
    dir = await mkdtemp(join(root, 'dist/worker-test-'));
    const file = join(dir, 'worker.mjs');
    const source = `import {parentPort} from 'node:worker_threads';import init from '@sqlite.org/sqlite-wasm';import {attachDemoWorker} from './src/worker.ts';import {sqliteMemory,disablePersistentVfs} from './src/sqlite.ts';import {sealDemoWorkerNetwork} from './src/network.ts';
    let debug='',calls=0;globalThis.SharedArrayBuffer=undefined;globalThis.fetch=async()=>{calls++;throw Error('Aucun réseau');};sealDemoWorkerNetwork(globalThis);globalThis.sqlite3ApiConfig={disable:{vfs:{kvvfs:true,opfs:true,'opfs-sahpool':true,'opfs-wl':true}}};
    const port={onmessage:null,postMessage:answer=>parentPort.postMessage({...answer,debug,calls})};parentPort.on('message',data=>port.onmessage?.({data}));
    attachDemoWorker(port,${JSON.stringify(expected)},async wasm=>{try{await new Promise(r=>setTimeout(r,10));const sqlite=await init({wasmBinary:wasm});disablePersistentVfs(sqlite);for(const vfs of ['opfs','opfs-sahpool','kvvfs'])if(sqlite.capi.sqlite3_vfs_find(vfs))throw Error('VFS persistant');return bytes=>sqliteMemory(sqlite,bytes);}catch(e){debug=String(e);throw e;}});`;
    await build({ stdin: { contents: source, resolveDir: root }, outfile: file, bundle: true, platform: 'node', format: 'esm', external: ['@sqlite.org/sqlite-wasm'] });
    worker = new Worker(new URL('file://' + file));
    worker.on('message', ({ id, answer, debug, calls }) => { lastDebug = debug; networkCalls = calls; pending.get(id)?.(answer); pending.delete(id); });
});
afterAll(async () => { await worker?.terminate(); if (dir)
    await rm(dir, { recursive: true, force: true }); });
it('[R16, R26] NAT05b1 · le vrai Worker refuse des assets altérés avant SQLite et sait reprendre ensuite', async () => {
    const bad = seed.slice(0);
    new Uint8Array(bad)[90] = new Uint8Array(bad)[90]! ^ 1;
    expect(await rpc({ type: 'boot', seed: bad, wasm })).toMatchObject({ kind: 'refused', code: 'invalid' });
    const badWasm = wasm.slice(0);
    new Uint8Array(badWasm)[20] = new Uint8Array(badWasm)[20]! ^ 1;
    expect(await rpc({ type: 'boot', seed, wasm: badWasm })).toMatchObject({ kind: 'refused', code: 'invalid' });
    const boot = rpc({ type: 'boot', seed, wasm }), reset = rpc({ type: 'command', command: { type: 'reset' } });
    const first = await boot;
    expect(first, JSON.stringify(first) + ' ' + lastDebug).toMatchObject({ kind: 'ready' });
    const ready = await reset;
    expect(ready.kind).toBe('ready');
    if (ready.kind !== 'ready')
        throw Error('Accès absent');
    access = ready.access;
    expect(data(await request('/v1/moi'))).toMatchObject({ data: { firstName: 'Camille' } });
    expect(data(await request('/v1/annonces')).data).toHaveLength(1);
    const app = await request('/app/');
    expect(app).toMatchObject({ kind: 'response', status: 200 });
    if (app.kind === 'response')
        expect(new TextDecoder().decode(app.body)).toContain('AIMMO');
});
it('[R16, R26] NAT05b1 · écriture réelle puis reset puis ancienne lecture sont sérialisés et l’écriture disparaît', async () => {
    const path = '/v1/annonces/' + access.facts.propertyId + '/fiche', sheet = data(await request(path)).data.sheet;
    const written = request(path, 'POST', { ...sheet, characteristics: { ...sheet.characteristics, bedrooms: 1 } }), reset = rpc({ type: 'command', command: { type: 'reset' } }), old = request(path);
    expect(await written).toMatchObject({ kind: 'response', status: 200 });
    const ready = await reset;
    expect(ready.kind).toBe('ready');
    expect(await old).toMatchObject({ kind: 'refused', code: 'stale' });
    if (ready.kind !== 'ready')
        throw Error('Accès absent');
    access = ready.access;
    expect(data(await request(path)).data.sheet.characteristics.bedrooms).toBe(2);
});
it('[R16, R26] NAT05b1 · requête extérieure, en-tête libre et séance fermée ne touchent jamais l’API', async () => {
    expect(await request('/v1/moi', 'GET', undefined)).toMatchObject({ kind: 'response', status: 200 });
    for (const patch of [{ url: 'https://elsewhere.example.test/v1/moi' }, { url: 'https://demo.aimmo.invalid/v1/moi#secret' }, { headers: [['cookie', 'inventé']] }, { method: 'TRACE' }])
        expect(await rpc({ type: 'command', command: { type: 'request', generation: access.generation, url: 'https://demo.aimmo.invalid/v1/moi', method: 'GET', ...patch } })).toMatchObject({ kind: 'refused', code: 'invalid' });
    expect(await rpc({ type: 'command', command: { type: 'close' } })).toEqual({ kind: 'closed' });
    expect(await request('/v1/moi')).toMatchObject({ kind: 'refused', code: 'closed' });
    expect(networkCalls).toBe(0);
});
