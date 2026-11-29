import { expect, it } from 'vitest';
import { annonces as m07 } from '@aimmo/core';
import { handleRequest, sha256Hex } from '../src/index.ts';
import { setupAnnonce } from '../../core/test/annonces-jeu.ts';
import { describeWithSqlite } from '../../core/test/sqlite.ts';

// Annonces, personnes, réseaux et clés entièrement inventés.
const ORIGIN = 'https://aimmo-api.example.test';
const KEYS = { agent: 'essai-anglais-agent-aaaaaaaaaaaaaaaaaaaaaaaa', sam: 'essai-anglais-sam-bbbbbbbbbbbbbbbbbbbbbbbbbb', direction: 'essai-anglais-direction-dddddddddddddddddd' };
async function setup() {
  const t = await setupAnnonce();
  expect(await t.annonces.validate(t.agent, t.draftId)).toMatchObject({ ok: true });
  t.setClock(new Date('2027-03-01T10:00:00.000Z'));
  await t.publication.sync(t.network.id, t.propertyId);
  const tr = new m07.AnnoncesTraduites(t.db, t.acces, t.journal, { now: t.now });
  const roles = { agent: t.agent, sam: t.sam, direction: t.direction };
  const apiKeys = JSON.stringify(await Promise.all(Object.entries(KEYS).map(async ([who, key]) => ({ sha256: await sha256Hex(key), ...roles[who as keyof typeof roles] }))));
  const call = async (who: keyof typeof KEYS | null, method: string, path: string, body?: unknown) => {
    const r = await handleRequest(new Request(`${ORIGIN}/v1${path}`, { method, headers: { ...(who ? { authorization: `Bearer ${KEYS[who]}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), { db: t.db, apiKeys, mode: 'essai', now: t.now });
    return { status: r.status, headers: r.headers, body: await r.json() as { ok: boolean; code?: string; rule?: string; data: any } };
  };
  const path = `/annonces/${t.propertyId}/anglais`;
  const screen = () => call('agent', 'GET', path);
  const text = (source: { id: string; title: string; body: string }) => ({ sourceId: source.id, title: source.title.replace(/Appartement/g, 'Apartment').replace(/Maison/g, 'House'), body: source.body.replace(/Appartement/g, 'Apartment').replace(/Maison/g, 'House').replace(/chambres/g, 'bedrooms').replace(/pièces/g, 'rooms') });
  return { ...t, tr, call, path, screen, text };
}

describeWithSqlite('DS073b1 · texte anglais relu par le module existant', () => {
  it('[R257, R258, R259] déclaration explicite, correction puis validation distincte ; prix et mentions publiés intacts', async () => {
    const t = await setup(), before = await t.db.all('SELECT id FROM listing_versions');
    const s = await t.screen();
    expect(s.status).toBe(200);
    expect(s.body.data).toMatchObject({ languages: [], languageSeq: 0, canValidate: false, publication: { currentEnglish: false } });
    expect(s.headers.get('cache-control')).toBe('no-store');
    expect((await t.call('agent', 'POST', t.path, t.text(s.body.data.source))).body).toMatchObject({ ok: false, rule: 'R258' });
    expect((await t.call('agent', 'POST', '/annonces/langues', { languages: ['ur', 'en'], expectedSeq: 0 })).status).toBe(200);
    const corrected = await t.call('agent', 'POST', t.path, t.text(s.body.data.source));
    expect(corrected.status).toBe(200);
    expect(corrected.body.data.validated).toBeNull();
    expect((await t.screen()).body.data.publication.currentEnglish).toBe(false);
    const id = corrected.body.data.id;
    expect((await t.call('direction', 'POST', `/annonces/traductions/${id}/validation`)).status).toBe(403);
    expect((await t.call('agent', 'POST', `/annonces/traductions/${id}/validation`)).status).toBe(200);
    const ready = await t.screen();
    expect(ready.body.data.publication).toMatchObject({ currentEnglish: true, version: 1 });
    const original = await t.channels.find((c) => c.channel === 'portails')!.received.at(-1)!;
    expect(ready.body.data.publication.priceEur).toBe(original.priceEur);
    expect(ready.body.data.publication.mentions).toBe(original.mentions);
    expect(await t.tr.languagesOf(t.network.id, t.alexId)).toEqual(['en', 'ur']);
    expect(await t.db.all('SELECT id FROM listing_versions')).toEqual(before);
    expect((await t.call('agent', 'POST', '/annonces/langues', { languages: ['ur'], expectedSeq: 1 })).status).toBe(200);
    expect((await t.screen()).body.data.publication.currentEnglish).toBe(false);
  });

  it('[R16, R257] autre agent, champ injecté, chiffre changé et adresse nommée sont refusés sans traduction rangée', async () => {
    const t = await setup(), source = (await t.screen()).body.data.source;
    expect((await t.call(null, 'GET', t.path)).status).toBe(401);
    expect((await t.call('sam', 'GET', t.path)).status).toBe(403);
    await t.tr.declareLanguages(t.agent, t.alexId, ['en']);
    for (const body of [{ ...t.text(source), priceEur: 1 }, { ...t.text(source), title: 'A house of 999 m²' }, { ...t.text(source), body: t.text(source).body + ' Near Invented Street.' }]) expect((await t.call('agent', 'POST', t.path, body)).body.ok).toBe(false);
    expect(await t.db.all('SELECT id FROM listing_translations')).toHaveLength(0);
  });

  it('[R258] source ou déclaration changée depuis la lecture : aucun écrasement ni validation de texte périmé', async () => {
    const t = await setup(), source = (await t.screen()).body.data.source;
    expect((await t.call('agent', 'POST', '/annonces/langues', { languages: ['en'], expectedSeq: 0 })).status).toBe(200);
    expect((await t.call('agent', 'POST', '/annonces/langues', { languages: [], expectedSeq: 0 })).body).toMatchObject({ ok: false, code: 'stale_languages' });
    const changed = await t.annonces.correct(t.agent, t.propertyId, { title: source.title, body: source.body + ' Bien lumineux.' });
    if (!changed.ok) throw new Error(changed.code);
    expect(await t.annonces.validate(t.agent, changed.value.id)).toMatchObject({ ok: true });
    expect((await t.call('agent', 'POST', t.path, t.text(source))).body).toMatchObject({ ok: false, rule: 'R258', code: 'stale_listing' });
    expect(await t.db.all('SELECT id FROM listing_translations')).toHaveLength(0);
  });

  it('[R16, R258] le relecteur désigné relit sa langue sans écrire le bien, et son retrait rend le texte caduc', async () => {
    const t = await setup(), source = (await t.screen()).body.data.source;
    expect(await t.tr.declareLanguages(t.sam, t.sam.userId, ['en'])).toMatchObject({ ok: true });
    expect(await t.tr.designateReviewer(t.direction, t.propertyId, 'en', t.sam.userId)).toMatchObject({ ok: true });
    const corrected = await t.call('agent', 'POST', t.path, t.text(source));
    expect(corrected.status).toBe(200);
    expect((await t.call('sam', 'GET', t.path)).body.data).toMatchObject({ canWrite: false, canValidate: true });
    expect((await t.call('sam', 'POST', t.path, t.text(source))).status).toBe(403);
    expect((await t.call('agent', 'POST', `/annonces/traductions/${corrected.body.data.id}/validation`)).status).toBe(409);
    expect((await t.call('sam', 'POST', `/annonces/traductions/${corrected.body.data.id}/validation`)).status).toBe(200);
    expect((await t.screen()).body.data.publication.currentEnglish).toBe(true);
    await t.tr.designateReviewer(t.direction, t.propertyId, 'en', null);
    expect((await t.screen()).body.data.publication.currentEnglish).toBe(false);
    await t.db.run("UPDATE agents SET status = 'left' WHERE id = ?", [t.alexId]);
    expect((await t.screen()).status).toBe(403);
  });

});
