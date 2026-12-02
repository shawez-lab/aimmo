import { expect, it } from 'vitest';
import init from '@sqlite.org/sqlite-wasm';
import { DemoEngine } from '../src/engine.ts';
import { sqliteMemory } from '../src/sqlite.ts';
import { generatedSeed } from '../tools/generate.ts';
it('[R16, R26] NAT05b1 · la vraie API écrit en mémoire, reset renouvelle l’accès et ferme toute ancienne génération', async () => {
    const seed = await generatedSeed(), sqlite = await init();
    const engine = new DemoEngine(seed, bytes => sqliteMemory(sqlite, bytes));
    const started = await engine.dispatch({ type: 'start' });
    expect(started.kind).toBe('ready');
    if (started.kind !== 'ready')
        throw Error('Accès absent');
    const { access } = started;
    const request = (path: string, method = 'GET', body?: unknown, generation = access.generation, token = access.token) => engine.dispatch({ type: 'request', generation, url: 'https://demo.aimmo.invalid' + path, method, headers: [['authorization', 'Bearer ' + token], ['content-type', 'application/json']], ...(body === undefined ? {} : { body: new TextEncoder().encode(JSON.stringify(body)).buffer }) });
    const read = await request('/v1/moi');
    expect(read.kind).toBe('response');
    if (read.kind !== 'response')
        throw Error('Lecture absente');
    expect(read.status).toBe(200);
    expect(JSON.parse(new TextDecoder().decode(read.body))).toMatchObject({ data: { firstName: 'Camille' } });
    const parse = (r: Awaited<ReturnType<typeof request>>) => { if (r.kind !== 'response' || r.status !== 200)
        throw Error(JSON.stringify(r)); return JSON.parse(new TextDecoder().decode(r.body)); };
    const path = '/v1/annonces/' + seed.facts.propertyId + '/fiche', sheet = parse(await request(path)).data.sheet;
    const written = await request(path, 'POST', { ...sheet, characteristics: { ...sheet.characteristics, bedrooms: 1 } });
    expect(written).toMatchObject({ kind: 'response', status: 200 });
    expect(parse(await request(path)).data.sheet.characteristics.bedrooms).toBe(1);
    const reset = await engine.dispatch({ type: 'reset' });
    expect(reset.kind).toBe('ready');
    if (reset.kind !== 'ready')
        throw Error('Reset absent');
    expect(parse(await request(path, 'GET', undefined, reset.access.generation, reset.access.token)).data.sheet.characteristics.bedrooms).toBe(2);
    expect(reset.access.token).not.toBe(access.token);
    expect(reset.access.generation).not.toBe(access.generation);
    expect(await request('/v1/moi')).toMatchObject({ kind: 'refused', code: 'stale', message: expect.any(String) });
    const badToken = await request('/v1/moi', 'GET', undefined, reset.access.generation, access.token);
    expect(badToken).toMatchObject({ kind: 'response', status: 401 });
    expect(await engine.dispatch({ type: 'close' })).toEqual({ kind: 'closed' });
    expect(await request('/v1/moi', 'GET', undefined, reset.access.generation, reset.access.token)).toMatchObject({ kind: 'refused', code: 'closed', message: expect.any(String) });
});
it('[R16, R26] NAT05b1 · les empreintes, faits invalides et reset en panne restent fermés sans casser la file', async () => {
    const seed = await generatedSeed(), sqlite = await init();
    let opens = 0, closes = 0;
    const open = (bytes: Uint8Array<ArrayBuffer>) => {
        opens++;
        if (opens === 2)
            throw Error('Panne inventée');
        const database = sqliteMemory(sqlite, bytes);
        return { db: database.db, close() { closes++; database.close(); } };
    };
    for (const altered of [{ ...seed, sha256: '0'.repeat(64) }, { ...seed, facts: { ...seed.facts, now: '2027-02-31T09:00:00.000Z' } }]) {
        expect(await new DemoEngine(altered, open).dispatch({ type: 'start' })).toMatchObject({ kind: 'refused', code: 'invalid' });
    }
    expect(opens).toBe(0);
    const wrongNetwork = new DemoEngine({ ...seed, facts: { ...seed.facts, networkId: 'autre-reseau-invente' } }, bytes => sqliteMemory(sqlite, bytes));
    expect(await wrongNetwork.dispatch({ type: 'start' })).toMatchObject({ kind: 'refused', code: 'unavailable' });
    const engine = new DemoEngine(seed, open), ready = await engine.dispatch({ type: 'start' });
    if (ready.kind !== 'ready')
        throw Error('Accès absent');
    expect(await engine.dispatch({ type: 'start' })).toMatchObject({ kind: 'refused', code: 'invalid' });
    expect(await engine.dispatch({ type: 'reset' })).toMatchObject({ kind: 'refused', code: 'unavailable', message: expect.any(String) });
    expect(closes).toBe(1);
    expect(await engine.dispatch({ type: 'request', generation: ready.access.generation, method: 'GET', url: 'https://demo.aimmo.invalid/v1/moi' })).toMatchObject({ kind: 'refused', code: 'closed' });
    expect(await engine.dispatch({ type: 'reset' })).toMatchObject({ kind: 'ready' });
    expect(await engine.dispatch({ type: 'close' })).toEqual({ kind: 'closed' });
    expect(closes).toBe(2);
    expect(await engine.dispatch({ type: 'start' })).toMatchObject({ kind: 'refused', code: 'closed' });
});
