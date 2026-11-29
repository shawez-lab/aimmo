import { expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { offres } from '@aimmo/core';
import { filledButtonProblems } from '../../core/src/design/audit.ts';
import { handleRequest, sha256Hex, type ApiConfig } from '../src/index.ts';
import { SESSION_COOKIE } from '../src/espaces.ts';
import { setupOffre } from '../../core/test/offres-jeu.ts';
import { describeWithSqlite } from '../../core/test/sqlite.ts';

// Toutes les personnes, adresses, biens et séances de ce fichier sont inventés.
const ORIGIN = 'https://aimmo-api.example.test';
const KEY = 'test-cle-ds082b-agent-aaaaaaaaaaaaaaaaaaaaaaaa';
async function setup() {
  const t = await setupOffre();
  await t.db.run("UPDATE properties SET status = 'available' WHERE id = ?", [t.propertyId]);
  const offer = await t.record();
  const transmission = new offres.TransmissionOffres(t.db, t.acces, t.journal, { now: t.now });
  expect(await transmission.transmit(t.agent, offer.id, { via: 'telephone' })).toMatchObject({ ok: true });
  const apiKeys = JSON.stringify([{ sha256: await sha256Hex(KEY), ...t.agent }]);
  const config = (patch: Partial<ApiConfig> = {}): ApiConfig => ({ db: t.db, apiKeys, mode: 'essai', now: t.now, espaces: { networkId: t.network.id, baseUrl: `${ORIGIN}/espace/` }, ...patch });
  let n = 0;
  const session = async (personId = t.personId) => {
    const id = `seance-inventee-${++n}`, link = `lien-invente-${n}`, token = String.fromCharCode(96 + n).repeat(40), at = t.now().toISOString();
    await t.store.addConsent({ networkId: t.network.id, personId, purpose: 'espace_client', channel: 'email', proof: 'Accord inventé pour cet essai', givenAt: t.now() });
    await t.db.run("INSERT INTO client_space_links (id, network_id, person_id, token_hash, expires_at, origin, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'invitation', 'agent:test', ?)", [link, t.network.id, personId, await sha256Hex(`lien-${token}`), new Date(t.now().getTime() + 30 * 60000).toISOString(), at]);
    await t.db.run('INSERT INTO client_space_sessions (id, network_id, person_id, link_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [id, t.network.id, personId, link, await sha256Hex(token), new Date(t.now().getTime() + 12 * 3600000).toISOString(), at]);
    return token;
  };
  const path = `/espace/offre?offre=${offer.id}`;
  const call = async (method: string, query = path, options: { token?: string; form?: string; origin?: string | null; agent?: boolean } = {}, patch: Partial<ApiConfig> = {}) => {
    const headers = { ...(options.token ? { cookie: `${SESSION_COOKIE}=${options.token}` } : {}), ...(options.agent ? { authorization: `Bearer ${KEY}` } : {}), ...(method === 'POST' && options.origin !== null ? { origin: options.origin ?? ORIGIN } : {}), ...(options.form === undefined ? {} : { 'content-type': 'application/x-www-form-urlencoded' }) };
    const r = await handleRequest(new Request(`${ORIGIN}${query}`, { method, headers, ...(options.form === undefined ? {} : { body: options.form }) }), config(patch));
    return { status: r.status, headers: r.headers, text: await r.text() };
  };
  return { ...t, offer, transmission, session, call, path };
}

describeWithSqlite('DS082b · le vendeur répond depuis son espace', () => {
  it('[R57, R161, R163, R165] le lien du bon bien ouvre un choix personnel sourcé, puis une réponse horodatée sans acquéreur ni envoi', async () => {
    const t = await setup(), token = await t.session();
    const before = await t.db.all('SELECT id FROM messages');
    const home = await t.call('GET', '/espace/', { token });
    expect(home.text).toContain(`href="/espace/offre?offre=${t.offer.id}"`);
    if (process.env.AIMMO_DS082B_HTML) { mkdirSync(dirname(process.env.AIMMO_DS082B_HTML), { recursive: true }); writeFileSync(process.env.AIMMO_DS082B_HTML.replace(/\.html$/, '-accueil.html'), home.text); }
    const page = await t.call('GET', t.path, { token });
    expect(page.status).toBe(200);
    expect(page.text).toContain('Indiquer mon accord');
    expect(page.text).toContain('Indiquer mon refus');
    expect(filledButtonProblems(page.text)).toEqual([]);
    expect(page.text).toContain('Les autres vendeurs répondent de leur côté');
    expect(page.text).toContain('Source : registre des offres');
    expect(page.text).not.toMatch(/Acheteur|buyer|name="person|name="offre|name="date/);
    expect(page.headers.get('cache-control')).toContain('no-store');
    expect(page.headers.get('access-control-allow-origin')).toBeNull();
    if (process.env.AIMMO_DS082B_HTML) { mkdirSync(dirname(process.env.AIMMO_DS082B_HTML), { recursive: true }); writeFileSync(process.env.AIMMO_DS082B_HTML, page.text); }
    const replies = await Promise.all([t.call('POST', t.path, { token, form: 'choix=acceptee' }), t.call('POST', t.path, { token, form: 'choix=acceptee' })]);
    for (const r of replies) { expect(r.status).toBe(303); expect(r.headers.get('location')).toBe(t.path); }
    const after = await t.call('GET', t.path, { token });
    expect(after.text).toContain('Votre accord personnel est enregistré');
    expect(after.text).toContain('1 mars 2027');
    expect(after.text).not.toContain('Indiquer mon refus');
    expect(after.text).toContain('Source : votre réponse dans l’espace');
    if (process.env.AIMMO_DS082B_HTML) writeFileSync(process.env.AIMMO_DS082B_HTML.replace(/\.html$/, '-reponse.html'), after.text);
    expect(await t.db.all('SELECT id FROM seller_offer_responses')).toHaveLength(1);
    expect(await t.transmission.stateOf(t.offer)).toBe('transmise');
    expect(await t.db.all('SELECT id FROM messages')).toEqual(before);
    expect((await t.call('POST', t.path, { token, form: 'choix=refusee' })).status).toBe(409);
    const agent = await t.call('GET', `/v1/offres/${t.offer.id}/reponses-vendeurs`, { agent: true });
    expect(agent.status).toBe(200);
    expect((await t.call('GET', `/v1/offres/${t.offer.id}/reponses-vendeurs`)).status).toBe(401);
    expect(JSON.parse(agent.text)).toMatchObject({ ok: true, data: [{ outcome: 'acceptee' }] });
  });

  it('[R160, R161] aucune offre sans séance, avec une autre partie, un autre réseau ou une séance fermée ou expirée', async () => {
    const t = await setup(), token = await t.session(), buyer = await t.session(t.buyerId);
    for (const method of ['GET', 'POST']) {
      expect((await t.call(method, t.path, method === 'POST' ? { form: 'choix=acceptee' } : {})).status).toBe(303);
      const r = await t.call(method, t.path, { token: buyer, ...(method === 'POST' ? { form: 'choix=acceptee' } : {}) });
      expect(r.status).toBe(403); expect(r.text).not.toContain('205');
      expect((await t.call(method, t.path, { token }, { espaces: { networkId: 'autre-reseau', baseUrl: `${ORIGIN}/espace/` } })).status).toBe(303);
    }
    await t.call('POST', '/espace/sortie', { token });
    expect((await t.call('POST', t.path, { token, form: 'choix=acceptee' })).status).toBe(303);
    const expiring = await t.session();
    t.setClock(new Date('2027-03-02T01:00:00.000Z'));
    expect((await t.call('POST', t.path, { token: expiring, form: 'choix=acceptee' })).status).toBe(303);
    expect((await t.call('GET', t.path, { token: expiring })).text).not.toContain('205');
    expect((await t.call('GET', t.path, { token: buyer })).status).toBe(303);
    expect(await t.db.all('SELECT id FROM seller_offer_responses')).toHaveLength(0);
  });

  it('[R161, R165] origine étrangère, paramètre doublé, champ injecté et identifiant forgé sont refusés sans écriture', async () => {
    const t = await setup(), token = await t.session();
    for (const origin of [null, 'https://ailleurs.example.test']) expect((await t.call('POST', t.path, { token, form: 'choix=acceptee', origin })).status).toBe(403);
    for (const form of ['choix=acceptee&personId=autre', 'choix=acceptee&choix=refusee', 'choix=contre_offre', '']) expect((await t.call('POST', t.path, { token, form })).status).toBe(400);
    for (const path of [t.path + '&offre=ailleurs', t.path + '&bien=ailleurs', '/espace/offre?offre=%3Cscript%3E', '/espace/offre?offre=inconnue']) {
      const r = await t.call('POST', path, { token, form: 'choix=acceptee' }); expect(r.status).toBe(403); expect(r.text).not.toContain('205');
    }
    expect(await t.db.all('SELECT id FROM seller_offer_responses')).toHaveLength(0);
    expect(JSON.stringify(await t.journal.all())).not.toContain('<script>');
  });

  it('[R57, R59, R161] offre échue, bien retiré ou réponse déjà rapportée : aucun bouton trompeur ni nouveau choix', async () => {
    for (const state of ['expired', 'withdrawn', 'answered'] as const) {
      const t = await setup();
      if (state === 'expired') t.setClock(new Date('2027-03-11T10:00:00.000Z'));
      if (state === 'withdrawn') await t.db.run("UPDATE properties SET status = 'withdrawn' WHERE id = ?", [t.propertyId]);
      if (state === 'answered') expect(await t.transmission.respond(t.agent, t.offer.id, { outcome: 'refusee', proofRef: 'preuves/00000001-0000-4000-8000-000000000000.txt', respondedAt: t.now().toISOString() })).toMatchObject({ ok: true });
      const token = await t.session(), r = await t.call('GET', t.path, { token });
      expect(r.status, state).toBe(200);
      expect(r.text).not.toContain('name="choix"');
      expect(r.text).not.toContain('Acheteur');
      expect((await t.call('POST', t.path, { token, form: 'choix=acceptee' })).status).toBe(409);
      expect(await t.db.all('SELECT id FROM seller_offer_responses')).toHaveLength(0);
    }
  });

});
