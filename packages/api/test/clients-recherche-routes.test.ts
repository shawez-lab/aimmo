import { afterEach, describe, expect, it } from 'vitest';
import { handleRequest, sha256Hex } from '../src/index.ts';
import { clientSearchWorld } from '../../core/test/clients-search-world.ts';
import { describeWithSqlite } from '../../core/test/sqlite.ts';
import type { Role, SqlDatabase } from '@aimmo/core';
const KEY = 'acces-recherche-entierement-invente-' + 'k'.repeat(32);
const URL_FIXED = 'https://aimmo-api.example.test/v1/fiches/recherche';
const worlds: Awaited<ReturnType<typeof clientSearchWorld>>[] = [];
const world = async () => { const w = await clientSearchWorld(); worlds.push(w); return w; };
afterEach(() => { for (const w of worlds.splice(0)) w.raw.close(); });
async function call(w: Awaited<ReturnType<typeof world>>, value: unknown, options: { role?: Role; url?: string; method?: string; raw?: string; db?: SqlDatabase; headers?: Record<string, string>; stream?: ReadableStream<Uint8Array> } = {}) {
  return handleRequest(new Request(options.url || URL_FIXED, { method: options.method || 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json', ...options.headers }, ...((options.method || 'POST') === 'GET' ? {} : { body: options.stream ?? options.raw ?? JSON.stringify(value) }), ...(options.stream ? { duplex: 'half' } : {}) } as RequestInit), {
    db: options.db || w.db, mode: 'essai', now: w.now,
    apiKeys: JSON.stringify([{ sha256: await sha256Hex(KEY), role: options.role || 'agent', networkId: w.n, userId: w.a }]),
  });
}
describeWithSqlite('DS003a · POST de recherche sans terme dans l’adresse', () => {
  it('[R16, R13] la vraie API applique les droits et rend seulement une synthèse privée sans cache', async () => {
    const w = await world(), r = await call(w, { phone: '06 00 00 00 01', projectKind: 'sell', stage: 'new', propertyId: w.property });
    expect(r.status).toBe(200); expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.json()).toEqual({ ok: true, mode: 'essai', view: 'full', data: { items: [{ id: w.mine, firstName: 'CamilleRechercheInventee', lastName: 'ExempleInventé', lastContactAt: null }], more: false } });
    const text = JSON.stringify(await w.journal.all()); expect(text).not.toContain('06 00 00 00 01'); expect(text).not.toContain('+33600000001'); expect(text).not.toContain('CamilleRechercheInventee');
  });
  it.each([{}, [], null, 'nom-invente', { phone: 1234 }, { phone: '' }, { phone: '0001' }, { projectKind: 'invented_kind' }, { stage: 12 }, { stage: null }, { propertyId: 'https://tiers.example.test' }, { projectKind: 'sell', ignored: true }, { phone: '+33600000001', limit: 1000 }, JSON.parse('{"phone":"+33600000001","__proto__":null}')].map((value) => [value]))('[R16] refuse le corps non prévu sans refléter sa donnée : %j', async (body) => {
    const w = await world(), r = await call(w, body); expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ ok: false, code: 'invalid_search' });
  });
  it.each(['  Étape 2 - vérifiée  ', '', '../new', 'x'.repeat(41)])('[R16] la route conserve l’étape littérale existante : %j', async (stage) => {
    const w = await world(); await w.project(w.mine, 'sell', stage); await w.person(w.n, w.a, 'SansProjetApiInvente');
    const response = await call(w, { stage }); expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: { items: [{ id: w.mine }], more: false } });
    const other = await call(w, { stage: stage + ' ' }); expect(other.status).toBe(200); expect(await other.json()).toMatchObject({ data: { items: [], more: false } });
  });
  it('[R16] JSON mal formé, contenu non JSON ou trop grand sont refusés avant sélection', async () => {
    const w = await world();
    for (const options of [{ raw: '{' }, { headers: { 'content-type': 'text/plain' } }, { raw: JSON.stringify({ phone: ' '.repeat(2050) }) }]) {
      const r = await call(w, { projectKind: 'sell' }, options); expect(r.status).toBe(400); expect(await r.json()).toEqual({ ok: false, code: 'invalid_search' });
    }
    expect((await w.journal.all()).some((e) => e.type === 'fiches.recherche')).toBe(false);
  });
  it('[R16] borne exactement 2 048 octets et arrête un flux qui dépasse sans longueur annoncée', async () => {
    const w = await world(), text = JSON.stringify({ projectKind: 'sell' });
    expect((await call(w, null, { raw: text.padEnd(2048, ' ') })).status).toBe(200);
    expect((await call(w, null, { raw: text.padEnd(2049, ' ') })).status).toBe(400);
    let cancelled = false, chunks = 0;
    const stream = new ReadableStream<Uint8Array>({ pull(controller) { chunks++; controller.enqueue(new TextEncoder().encode(' '.repeat(1000))); }, cancel() { cancelled = true; } });
    const r = await call(w, null, { stream }); expect(r.status).toBe(400); expect(await r.json()).toEqual({ ok: false, code: 'invalid_search' });
    expect(cancelled).toBe(true); expect(chunks).toBeLessThanOrEqual(4);
    expect((await call(w, { projectKind: 'sell' }, { headers: { 'content-length': '3000' } })).status).toBe(400);
  });
  it('[R13] un flux coupé ou UTF-8 invalide n’expose pas le détail de transport', async () => {
    const w = await world(), stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode('{')); controller.error(new Error('terme-prive-invente +33600000001')); } });
    const cut = await call(w, null, { stream }); expect(cut.status).toBe(400); expect(await cut.json()).toEqual({ ok: false, code: 'invalid_search' });
    const invalid = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array([0xc3, 0x28])); controller.close(); } });
    expect((await call(w, null, { stream: invalid })).status).toBe(400);
    expect(JSON.stringify(await w.journal.all())).not.toContain('terme-prive-invente'); expect(JSON.stringify(await w.journal.all())).not.toContain('+33600000001');
  });
  it('[R13] refuse GET et paramètres URL ; aucune réflexion du téléphone ni copie dans notre journal', async () => {
    const w = await world(); expect((await call(w, null, { method: 'GET', url: URL_FIXED + '?phone=%2B33600000001' })).status).toBe(405);
    const r = await call(w, { phone: '+33600000001' }, { url: URL_FIXED + '?phone=%2B33600000001' });
    expect(r.status).toBe(400); expect(await r.json()).toEqual({ ok: false, code: 'query_not_allowed' });
    expect(JSON.stringify(await w.journal.all())).not.toContain('+33600000001');
  });
  it.each(['partner', 'assistant', 'accountant'] as const)('[R16] le rôle %s reste fermé même sur un corps JSON coupé', async (role) => {
    const w = await world(); const r = await call(w, {}, { role, raw: '{' }); expect(r.status).toBe(403); expect(await r.json()).toMatchObject({ ok: false, rule: 'R16' });
  });
  it('[R16] la vraie API ferme en 409 si un nouveau client entre dans la fenêtre après l’audit', async () => {
    const w = await world(); for (let i = 1; i < 50; i++) await w.project((await w.person(w.n, w.a, 'FenetreApiInvente' + i)).id);
    let changed = false;
    const db: SqlDatabase = { ...w.db, run: async (sql, args) => { const result = await w.db.run(sql, args); if (!changed && sql.includes('INSERT INTO journal') && args?.[2] === 'fiches.recherche') { changed = true; await w.project((await w.person(w.n, w.a, 'NouveauApiPendantAuditInvente')).id); } return result; } };
    const response = await call(w, { projectKind: 'sell' }, { db }); expect(response.status).toBe(409); expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ ok: false, code: 'search_changed' }); expect(changed).toBe(true);
  });
  it('[R16, R13] journal défaillant : aucune synthèse, le texte de l’erreur reste fermé', async () => {
    const w = await world(), db: SqlDatabase = { ...w.db, run: (sql, args) => sql.includes('INSERT INTO journal') ? Promise.reject(new Error('Erreur privée inventée +33600000001')) : w.db.run(sql, args) };
    const r = await call(w, { phone: '+33600000001' }, { db }); expect(r.status).toBe(500); expect(await r.json()).toEqual({ ok: false, code: 'internal_error', message: 'Erreur interne, écrite au journal.' });
  });
});
