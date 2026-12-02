import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { annonces, verifyChain } from '@aimmo/core';
import { handleRequest } from '../src/app.ts';
import { sha256Hex } from '../src/index.ts';
import { quarterSlot, runListingSync, type MediaStore } from '../src/vitrine.ts';
import { DELAY_END, MIN, setupAnnonce } from '../../core/test/annonces-jeu.ts';
import { describeWithSqlite } from '../../core/test/sqlite.ts';
import { publicPhotoFixture, jpegWithPrivateBlock, pngWithPrivateBlock, webpWithPrivateBlock } from '../../core/test/photos-publiques-jeu.ts';

// Réseau, bien, vendeur, photos et clés inventés.
const BASE = 'https://aimmo-api.example.test';
const KEYS = { alex: 'test-cle-p10-alex-aaaaaaaaaaaaaaaaaaaaaaaaaaaaa', sam: 'test-cle-p10-sam-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', compliance: 'test-cle-p10-conformite-cccccccccccccccccccccc' };
type Who = keyof typeof KEYS;

async function setup() {
  const t = await setupAnnonce();
  const ids: Record<Who, { role: string; userId: string }> = { alex: { role: 'agent', userId: t.alexId }, sam: { role: 'agent', userId: t.sam.userId }, compliance: { role: 'compliance', userId: 'c-1' } };
  const apiKeys = JSON.stringify(await Promise.all((Object.keys(KEYS) as Who[]).map(async (w) => ({ sha256: await sha256Hex(KEYS[w]), networkId: t.network.id, ...ids[w] }))));
  const stored = new Map<string, string | ArrayBuffer>();
  const media: MediaStore = { get: async (key) => (stored.has(key) ? { body: stored.get(key)! } : null) };
  const fetchAs = async (who: Who | null, method: string, path: string) => {
    const headers: Record<string, string> = who ? { authorization: `Bearer ${KEYS[who]}` } : {};
    return handleRequest(new Request(`${BASE}${path}`, { method, headers }), { db: t.db, apiKeys, mode: 'essai', media, now: t.now });
  };
  const publish = async (draftId = t.draftId) => {
    const v = await t.annonces.validate(t.agent, draftId);
    if (!v.ok) throw new Error(v.code);
    t.setClock(new Date(DELAY_END.getTime() + 5 * MIN));
    await runListingSync(t.db, t.now);
  };
  return { ...t, fetchAs, stored, media, publish };
}

describeWithSqlite('P10 · branchement de M07 dans le socle', () => {
  it('[R46, R130, R42] DS019b1 · les trois pleins formats sont vérifiés, jamais l’original privé en secours', async () => {
    const t = await setup(), fiche = new annonces.FicheBien(t.db, t.acces, t.journal, { now: t.now });
    const row = await fiche.read(t.agent, t.propertyId); if (!row.ok) throw new Error(row.code);
    const formats = [['image/jpeg', 'jpg', jpegWithPrivateBlock(225, true)], ['image/png', 'png', pngWithPrivateBlock('tEXt', true)], ['image/webp', 'webp', webpWithPrivateBlock('XMP ')]] as const;
    const media = formats.map(([, ext], i) => ({ ref: `biens/${t.propertyId}/0b6f1d2e-1111-4a2b-8c3d-00000000000${i + 1}.${ext}`, kind: 'photo', edit: 'aucune' }));
    expect((await fiche.save(t.agent, t.propertyId, { ...row.value.sheet, media })).ok).toBe(true);
    const draft = await t.annonces.propose(t.agent, t.propertyId); if (!draft.ok) throw new Error(draft.code);
    await t.publish(draft.value.id);
    const original = `biens/${t.propertyId}/originaux/0b6f1d2e-1111-4a2b-8c3d-000000000009.jpg`; t.stored.set(original, jpegWithPrivateBlock().buffer);
    const reads = vi.spyOn(t.media, 'get');
    for (const [i, [type, , unsafe]] of formats.entries()) {
      const ref = media[i]!.ref; t.stored.set(ref, unsafe.buffer);
      for (const method of ['GET', 'HEAD']) { const refused = await t.fetchAs(null, method, `/medias/${ref}`); expect(refused.status, type).toBe(404); expect(refused.headers.get('access-control-allow-origin')).toBeNull(); expect(await refused.text()).not.toMatch(/Client|GPS|adresse imaginaire/); }
      const safe = publicPhotoFixture(type); t.stored.set(ref, safe.buffer);
      const served = await t.fetchAs(null, 'GET', `/medias/${ref}`); expect(served.status).toBe(200); expect(served.headers.get('content-type')).toBe(type); expect(served.headers.get('access-control-allow-origin')).toBe('*'); expect(new Uint8Array(await served.arrayBuffer())).toEqual(safe);
      const head = await t.fetchAs(null, 'HEAD', `/medias/${ref}`); expect(head.status).toBe(200); expect(await head.text()).toBe('');
    }
    expect((await t.fetchAs(null, 'GET', `/medias/${original}`)).status).toBe(404); expect(reads.mock.calls.some(([key]) => key.includes('/originaux/'))).toBe(false);
    await t.db.run("UPDATE properties SET status = 'withdrawn' WHERE id = ?", [t.propertyId]); reads.mockClear();
    expect((await t.fetchAs(null, 'GET', `/medias/${media[0]!.ref}`)).status).toBe(404); expect(reads).not.toHaveBeenCalled();
  });

  it('[R16, R42, R46, R130, R201] DS019a · la miniature reste sous la publication et le mandat, sans original lourd en secours', async () => {
    const t = await setup();
    const photo = `biens/${t.propertyId}/0b6f1d2e-1111-4a2b-8c3d-000000000001.jpg`;
    const path = `/medias/${photo}?vignette=1`;
    const small = publicPhotoFixture();
    t.stored.set(photo, 'original lourd');
    t.stored.set(`vignettes/${photo}`, small.buffer);
    const storeReads = vi.spyOn(t.media, 'get');
    expect((await t.fetchAs(null, 'GET', path)).status).toBe(404);
    expect(await (await t.fetchAs('alex', 'GET', '/v1/annonces')).json()).toMatchObject({ data: [{ photo: null }] });
    await t.publish();
    expect(await (await t.fetchAs('alex', 'GET', '/v1/annonces')).json()).toMatchObject({ data: [{ photo }] });
    const response = await t.fetchAs(null, 'GET', path);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('access-control-allow-credentials')).toBeNull();
    expect(response.headers.get('content-length')).toBe(String(small.length));
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([...small]);
    expect(storeReads.mock.calls.every(([key]) => key === `vignettes/${photo}`)).toBe(true);
    for (const query of ['vignette=2', 'vignette=1&vignette=1', 'vignette=1&largeur=999']) expect((await t.fetchAs(null, 'GET', `/medias/${photo}?${query}`)).status).toBe(404);
    const virtual = photo.replace('1111-4a2b', '2222-4a2b').replace('000000000001.jpg', '000000000002.jpg');
    expect((await t.fetchAs(null, 'GET', `/medias/${virtual}?vignette=1`)).status).toBe(404);
    t.stored.delete(`vignettes/${photo}`);
    expect((await t.fetchAs(null, 'GET', path)).status).toBe(404);
    t.stored.set(`vignettes/${photo}`, new Uint8Array(32769).buffer);
    expect((await t.fetchAs(null, 'GET', path)).status).toBe(404);
    t.stored.set(`vignettes/${photo}`, small.buffer);
    await t.db.run("UPDATE properties SET status = 'withdrawn' WHERE id = ?", [t.propertyId]);
    expect((await t.fetchAs(null, 'GET', path)).status).toBe(404);
    expect(storeReads.mock.calls.some(([key]) => key === photo)).toBe(false);
  });

  it('[R42, R46] DS019a · le mandat expiré ferme la miniature avant de lire le stockage, sans CORS de secours', async () => {
    const t = await setup();
    const photo = `biens/${t.propertyId}/0b6f1d2e-1111-4a2b-8c3d-000000000001.jpg`;
    t.stored.set(`vignettes/${photo}`, publicPhotoFixture().buffer);
    await t.publish();
    expect((await t.fetchAs(null, 'GET', `/medias/${photo}?vignette=1`)).status).toBe(200);
    const reads = vi.spyOn(t.media, 'get');
    t.setClock(new Date(DELAY_END.getTime() + 800 * 24 * 60 * MIN));
    const refused = await t.fetchAs(null, 'GET', `/medias/${photo}?vignette=1`);
    expect(refused.status).toBe(404);
    expect(refused.headers.get('access-control-allow-origin')).toBeNull();
    expect(reads).not.toHaveBeenCalled();
  });

  it('[R16, R201] DS019a · la liste lit ses couvertures en lot, sans requête par ligne ni contenu de fiche dans la réponse', async () => {
    const t = await setup();
    const first = vi.spyOn(t.db, 'first'), all = vi.spyOn(t.db, 'all');
    await t.fetchAs('alex', 'GET', '/v1/annonces');
    const small = first.mock.calls.length + all.mock.calls.length;
    for (let i = 0; i < 20; i++) await t.store.createProperty({ networkId: t.network.id, agentId: t.alexId, reference: `FICTIF-${i}`, kind: 'home', city: 'Ville-Inventée', priceEur: 150000, surfaceM2: 45, rooms: 2, status: 'available' });
    first.mockClear(); all.mockClear();
    const response = await t.fetchAs('alex', 'GET', '/v1/annonces');
    expect(first.mock.calls.length + all.mock.calls.length).toBe(small);
    const body = await response.json() as { data: Array<Record<string, unknown>> };
    expect(body.data).toHaveLength(21);
    expect(body.data.every((p) => !('payload' in p) && !('sheet' in p))).toBe(true);
  });

  it('[R16] les routes de M07 répondent derrière la clé d’API, sous les droits ; la liste des biens est celle de l’agent', async () => {
    const t = await setup();
    expect((await t.fetchAs(null, 'GET', `/v1/annonces/${t.propertyId}/controle`)).status).toBe(401);
    const check = await t.fetchAs('alex', 'GET', `/v1/annonces/${t.propertyId}/controle`);
    expect(check.status).toBe(200);
    expect(await check.json()).toMatchObject({ ok: true, data: { complete: true, publishedPriceEur: 210000 } });
    expect(await (await t.fetchAs('alex', 'GET', '/v1/annonces')).json()).toMatchObject({ ok: true, data: [{ id: t.propertyId, reference: 'REF-T-1', city: 'Dijon', state: null }] });
    // DS023 · de quoi nommer le bien : son genre, ses pièces, maison ou appartement ; la fiche, plus récente, l'emporte (AU070).
    expect(await (await t.fetchAs('alex', 'GET', '/v1/annonces')).json()).toMatchObject({ data: [{ kind: 'home', rooms: 3, dwelling: 'house' }] });
    const sheet = await t.db.first<{ data: string; version: number }>('SELECT data, version FROM property_sheets WHERE property_id = ? ORDER BY version DESC LIMIT 1', [t.propertyId]);
    const said = JSON.parse(sheet!.data) as { characteristics: Record<string, unknown> };
    said.characteristics.dwelling = 'apartment';
    await t.db.run('INSERT INTO property_sheets (id, property_id, network_id, version, data, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', ['fiche-ds023', t.propertyId, t.network.id, sheet!.version + 1, JSON.stringify(said), 'essai', '2027-01-01T00:00:00.000Z']);
    expect(await (await t.fetchAs('alex', 'GET', '/v1/annonces')).json()).toMatchObject({ data: [{ kind: 'home', rooms: 3, dwelling: 'apartment' }] });
    // Un terrain n'est ni l'un ni l'autre, quoi qu'on ait rangé.
    await t.db.run("UPDATE properties SET kind = 'land' WHERE id = ?", [t.propertyId]);
    expect(await (await t.fetchAs('alex', 'GET', '/v1/annonces')).json()).toMatchObject({ data: [{ kind: 'land', dwelling: null }] });
    await t.db.run("UPDATE properties SET kind = 'home' WHERE id = ?", [t.propertyId]);
    expect((await (await t.fetchAs('sam', 'GET', '/v1/annonces')).json()) as unknown).toMatchObject({ ok: true, data: [] });
    const before = (await t.journal.all()).filter((e) => e.type === 'acces.refuse').length;
    expect((await t.fetchAs('compliance', 'GET', '/v1/annonces')).status).toBe(403);
    expect((await t.fetchAs('sam', 'POST', `/v1/annonces/brouillons/${t.draftId}/validation`)).status).toBe(403);
    expect((await t.journal.all()).filter((e) => e.type === 'acces.refuse').length - before).toBe(2);
    // Un agent parti ne voit plus ses biens.
    await t.db.run("UPDATE agents SET status = 'left' WHERE id = ?", [t.alexId]);
    expect((await t.fetchAs('alex', 'GET', '/v1/annonces')).status).toBe(403);
  });

  it('le passage tourne toutes les 15 minutes, une seule fois par créneau, et publie dans l’heure qui suit la fin du délai', async () => {
    const t = await setup();
    await t.annonces.validate(t.agent, t.draftId);
    t.setClock(new Date(DELAY_END.getTime() - 10 * MIN));
    expect(await runListingSync(t.db, t.now)).toMatchObject({ ran: true });
    // Deux déclencheurs dans le même quart d'heure n'en font qu'un.
    t.setClock(new Date(DELAY_END.getTime() - 9 * MIN));
    expect(await runListingSync(t.db, t.now)).toMatchObject({ ran: false });
    expect(await t.db.first('SELECT COUNT(*) AS n FROM listing_versions')).toEqual({ n: 0 });
    let published: Date | null = null;
    for (let at = DELAY_END.getTime(); at <= DELAY_END.getTime() + 60 * MIN && !published; at += 15 * MIN) {
      t.setClock(new Date(at));
      await runListingSync(t.db, t.now);
      if (((await t.db.first<{ n: number }>('SELECT COUNT(*) AS n FROM listing_versions'))!.n as number) > 0) published = new Date(at);
    }
    expect(published).not.toBeNull();
    expect(published!.getTime() - DELAY_END.getTime()).toBeLessThan(60 * MIN);
    const runs = await t.db.all<{ slot: string }>("SELECT slot FROM scheduled_runs WHERE job = 'annonces.publication' ORDER BY slot");
    expect(new Set(runs.map((r) => r.slot)).size).toBe(runs.length);
    expect(quarterSlot(new Date('2027-02-24T23:14:59.000Z'))).toBe('2027-02-24T23:00Z');
    expect(quarterSlot(new Date('2027-02-24T23:15:00.000Z'))).toBe('2027-02-24T23:15Z');
    // L'heure qui revient au changement d'heure d'automne garde ses propres créneaux.
    expect(quarterSlot(new Date('2027-10-31T00:00:00.000Z'))).not.toBe(quarterSlot(new Date('2027-10-31T01:00:00.000Z')));
    // Le Worker n'a qu'un déclencheur, chaque minute ; la publication ne passe qu'aux quarts d'heure (BR65).
    expect(readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8')).toMatch(/^crons = \["\* \* \* \* \*"\]$/m);
  });

  it('[R46] la page publique ne montre qu’une version publiée, sans adresse ni nom du vendeur ; la fiche imprimable aussi ; jamais indexée', async () => {
    const t = await setup();
    // Validée mais pas encore publiée : rien.
    await t.annonces.validate(t.agent, t.draftId);
    expect((await t.fetchAs(null, 'GET', `/biens/${t.propertyId}`)).status).toBe(404);
    t.setClock(new Date(DELAY_END.getTime() + 5 * MIN));
    await runListingSync(t.db, t.now);
    const page = await t.fetchAs(null, 'GET', `/biens/${t.propertyId}`);
    expect(page.status).toBe(200);
    expect(page.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(page.headers.get('content-security-policy')).toContain("default-src 'none'");
    const html = await page.text();
    expect(html).toContain('Dijon');
    expect(html).not.toMatch(/Léa|Exemple|scans\//);
    expect(html).not.toMatch(/<script/);
    const print = await t.fetchAs(null, 'GET', `/biens/${t.propertyId}/fiche`);
    expect(print.status).toBe(200);
    expect((await t.fetchAs(null, 'GET', '/biens/bien-inconnu')).status).toBe(404);
    expect((await t.fetchAs(null, 'POST', `/biens/${t.propertyId}`)).status).toBe(405);
    expect((await verifyChain(await t.journal.all())).ok).toBe(true);
  });

  it('[R46, R48] une photo n’est servie que si la version publiée la porte ; rien sans stockage', async () => {
    const t = await setup();
    const photo = `biens/${t.propertyId}/0b6f1d2e-1111-4a2b-8c3d-000000000001.jpg`;
    const stranger = `biens/${t.propertyId}/0b6f1d2e-9999-4a2b-8c3d-000000000009.jpg`;
    const bytes = publicPhotoFixture(); t.stored.set(photo, bytes.buffer);
    t.stored.set(stranger, 'photo-cachee');
    expect((await t.fetchAs(null, 'GET', `/medias/${photo}`)).status).toBe(404);
    await t.publish();
    const served = await t.fetchAs(null, 'GET', `/medias/${photo}`);
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toBe('image/jpeg');
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(bytes);
    expect(served.headers.get('access-control-allow-origin')).toBe('*');
    expect(served.headers.get('access-control-allow-credentials')).toBeNull();
    const page = await t.fetchAs(null, 'GET', `/biens/${t.propertyId}`);
    expect(page.headers.get('access-control-allow-origin')).toBeNull();
    const api = await t.fetchAs('alex', 'GET', '/v1/annonces');
    expect(api.headers.get('access-control-allow-origin')).toBeNull();
    const refused = await t.fetchAs(null, 'GET', `/medias/${stranger}`);
    expect(refused.headers.get('access-control-allow-origin')).toBeNull();
    expect((await t.fetchAs(null, 'GET', `/medias/${stranger}`)).status).toBe(404);
    expect((await t.fetchAs(null, 'GET', '/medias/biens/x/../../secret.jpg')).status).toBe(404);
    const without = await handleRequest(new Request(`${BASE}/medias/${photo}`), { db: t.db, apiKeys: undefined, mode: 'essai', now: t.now });
    expect(without.status).toBe(404);
    // Hors mode essai, la vitrine est fermée comme le reste.
    expect((await handleRequest(new Request(`${BASE}/biens/${t.propertyId}`), { db: t.db, apiKeys: undefined, mode: 'reel', now: t.now })).status).toBe(503);
  });

  it('une panne d’un réseau n’empêche pas les autres de publier ; elle va au journal et le créneau est en erreur', async () => {
    const t = await setup();
    await t.annonces.validate(t.agent, t.draftId);
    await t.db.run("INSERT INTO networks (id, name, created_at) VALUES ('0-reseau-en-panne', 'Réseau en panne', '2027-01-01T00:00:00.000Z')");
    const real = annonces.Publication.prototype.syncAll;
    const spy = vi.spyOn(annonces.Publication.prototype, 'syncAll').mockImplementation(async function (this: InstanceType<typeof annonces.Publication>, networkId: string) {
      if (networkId === '0-reseau-en-panne') throw new TypeError('panne');
      return real.call(this, networkId);
    });
    try {
      t.setClock(new Date(DELAY_END.getTime() + 5 * MIN));
      expect(await runListingSync(t.db, t.now)).toMatchObject({ ran: true, properties: 1 });
    } finally {
      spy.mockRestore();
    }
    expect(await t.db.first<{ n: number }>('SELECT COUNT(*) AS n FROM listing_versions')).toEqual({ n: 1 });
    expect(await t.db.all("SELECT outcome FROM scheduled_runs WHERE job = 'annonces.publication'")).toEqual([{ outcome: 'error' }]);
    expect((await t.journal.all()).filter((e) => e.type === 'api.erreur' && e.data.route === 'annonces.publication')).toHaveLength(1);
  });
});
