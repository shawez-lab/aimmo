import { expect, it } from 'vitest';
import { annonces as m07, type SqlDatabase, type SqlValue } from '@aimmo/core';
import * as attirer from '../../core/src/attirer/index.ts';
import { escapeHtml } from '../../core/src/documents/modeles.ts';
import { handleRequest } from '../src/app.ts';
import { setupAnnonce } from '../../core/test/annonces-jeu.ts';
import { describeWithSqlite } from '../../core/test/sqlite.ts';

// Réseaux, agents, clients, biens, textes et domaines entièrement inventés.
const ORIGIN = 'https://reseau.example.test';
async function setup() {
  const t = await setupAnnonce();
  expect(await t.annonces.validate(t.agent, t.draftId)).toMatchObject({ ok: true });
  t.setClock(new Date('2027-03-01T10:00:00.000Z'));
  await t.publication.sync(t.network.id, t.propertyId);
  const ref = new attirer.Referencement(t.db, t.journal, { now: t.now });
  expect(await ref.setSite(t.direction, { kind: 'reseau', baseUrl: ORIGIN, active: true })).toMatchObject({ ok: true });
  const agents = new attirer.PageAgent(t.db, t.journal, { now: t.now });
  await agents.setLegalMentions(t.direction, t.alexId, { rsacNumber: '123456789', rsacRegistry: 'Villebrune' });
  await agents.setCardHolder(t.direction, 'Société Exemple');
  const pages = new m07.PageBien(t.db, t.acces, t.journal, { now: t.now });
  await pages.setAgentCard(t.agent, t.alexId, { phone: '+33 3 00 00 00 00', email: 'agent@example.test' });
  const tr = new m07.AnnoncesTraduites(t.db, t.acces, t.journal, { now: t.now });
  await tr.declareLanguages(t.agent, t.alexId, ['en']);
  const source = (await t.annonces.publishable(t.network.id, t.propertyId))!;
  const english = { title: source.title.replace(/Appartement/g, 'Apartment').replace(/Maison/g, 'House'), body: 'A bright property. ' + source.body.replace(/Appartement/g, 'Apartment').replace(/Maison/g, 'House').replace(/chambres/g, 'bedrooms').replace(/pièces/g, 'rooms') };
  const corrected = await tr.correct(t.agent, t.propertyId, 'en', { ...english, sourceId: source.id });
  if (!corrected.ok) throw new Error(corrected.code);
  const get = async (path: string, origin = ORIGIN, method = 'GET') => {
    const r = await handleRequest(new Request(origin + path, { method }), { db: t.db, apiKeys: '[]', mode: 'essai', now: t.now });
    return { status: r.status, headers: r.headers, html: await r.text() };
  };
  return { ...t, tr, ref, agents, pages, source, english, translation: corrected.value, get, path: `/en/biens/${t.propertyId}` };
}

describeWithSqlite('DS073b2 · pages anglaises branchées au site en service', () => {
  it('[R43, R46, R257, R258] seule la traduction validée du français publié sort, avec prix et mentions intacts', async () => {
    const t = await setup(), original = (await t.pages.inputFor(t.network.id, t.propertyId))!;
    const before = await t.get(t.path);
    expect(before.status).toBe(200); expect(before.html).toContain('No reviewed English description is available');
    expect(before.html).not.toContain(t.english.body);
    expect(await t.tr.validate(t.agent, t.translation.id)).toMatchObject({ ok: true });
    const page = await t.get(t.path);
    expect(page.status).toBe(200); expect(page.headers.get('content-language')).toBe('en');
    expect(page.html).toContain(t.english.body); expect(page.html).toContain(escapeHtml(original.payload.mentions!));
    expect(page.html).not.toMatch(/Léa|lea\.|rue de l’Essai/);
    expect(page.html).toContain(`hreflang="fr" href="${ORIGIN}/biens/${t.propertyId}"`);
    expect(page.html).toContain(`rel="canonical" href="${ORIGIN}${t.path}"`);
    expect(page.headers.get('link')).toContain(ORIGIN + t.path);
    const json = JSON.parse(/<script type="application\/ld\+json">([^<]+)<\/script>/.exec(page.html)![1]!);
    expect(json.offers.price).toBe(original.payload.priceEur);
    expect(json.url).toBe(ORIGIN + t.path);
    const head = await t.get(t.path, ORIGIN, 'HEAD'); expect(head.status).toBe(200); expect(head.html).toBe('');
    expect((await t.get(t.path, ORIGIN, 'POST')).status).toBe(405);
  });

  it('[R258, R43] une nouvelle publication française ne garde pas l’ancien anglais, ni un ancien prix', async () => {
    const t = await setup(); await t.tr.validate(t.agent, t.translation.id);
    const revised = await t.annonces.correct(t.agent, t.propertyId, { title: t.source.title, body: t.source.body + ' Bien lumineux.' });
    if (!revised.ok) throw new Error(revised.code);
    await t.annonces.validate(t.agent, revised.value.id);
    t.setClock(new Date(t.now().getTime() + 120000));
    await t.publication.sync(t.network.id, t.propertyId);
    const page = await t.get(t.path);
    expect(page.status).toBe(200); expect(page.html).toContain('No reviewed English description is available');
    expect(page.html).toContain('Bien lumineux.'); expect(page.html).not.toContain(t.english.body);
    expect(await t.tr.current(t.network.id, t.propertyId, { id: revised.value.id, title: t.source.title, body: t.source.body + ' Bien lumineux.' }, 'en')).toBeNull();
  });

  it('[R16, R42, R153] autre site d’agent, autre réseau, mandat expiré et site arrêté ne rendent pas le bien', async () => {
    const t = await setup();
    await t.ref.setSite(t.direction, { kind: 'agent', agentId: t.sam.userId, baseUrl: 'https://sam.example.test', active: true });
    expect((await t.get(t.path, 'https://sam.example.test')).status).toBe(404);
    const other = await t.store.createNetwork('Autre réseau inventé');
    await t.ref.setSite({ role: 'direction', networkId: other.id, userId: 'direction-inventee' }, { kind: 'reseau', baseUrl: 'https://autre.example.test', active: true });
    expect((await t.get(t.path, 'https://autre.example.test')).status).toBe(404);
    t.setClock(new Date('2029-01-01T10:00:00.000Z'));
    expect((await t.get(t.path)).status).toBe(404);
    await t.ref.setSite(t.direction, { kind: 'reseau', baseUrl: ORIGIN, active: false });
    expect((await t.get(t.path)).status).toBe(404);
  });

  it('[R152, R220] l’agent anglais garde ses mentions et ses liens anglais ; agent parti ou bien retiré : aucun accès nouveau', async () => {
    const t = await setup(), path = `/en/agents/${t.alexId}`;
    const page = await t.get(path);
    expect(page.status).toBe(200); expect(page.html).toContain('<html lang="en">');
    expect(page.html).toContain('Properties'); expect(page.html).toContain(`href="${t.path}"`);
    expect(page.html).toContain('Agent commercial, immatriculé'); expect(page.html).toContain('lang="fr"');
    await t.db.run("UPDATE properties SET status = 'withdrawn' WHERE id = ?", [t.propertyId]);
    expect((await t.get(t.path)).status).toBe(404);
    expect((await t.get(path)).html).not.toContain(`href="${t.path}"`);
    await t.db.run("UPDATE agents SET status = 'left' WHERE id = ?", [t.alexId]);
    expect((await t.get(path)).status).toBe(404);
  });

  it('[R153, R258, R26] plan et suivi anglais changent avec la traduction visible, sans envoi réel ni ancien texte conservé', async () => {
    const t = await setup(), site = (await t.ref.sites(t.network.id)).find((x) => x.kind === 'reseau')!;
    const plan = await t.ref.sitemap(t.network.id, site.siteId);
    expect(plan.ok && plan.entries.map((e) => e.loc)).toContain(ORIGIN + t.path);
    await t.ref.signalChanges(t.network.id);
    await t.tr.validate(t.agent, t.translation.id);
    await t.ref.signalChanges(t.network.id);
    const rows = await t.db.all<{ url: string; change: string; mode: string }>('SELECT url, change, mode FROM seo_signals WHERE url = ? ORDER BY rowid', [ORIGIN + t.path]);
    expect(rows).toEqual([{ url: ORIGIN + t.path, change: 'publiee', mode: 'essai' }, { url: ORIGIN + t.path, change: 'modifiee', mode: 'essai' }]);
    await t.tr.declareLanguages(t.agent, t.alexId, []);
    await t.ref.signalChanges(t.network.id);
    expect((await t.get(t.path)).html).toContain('No reviewed English description is available');
    expect((await t.db.all<{ change: string }>('SELECT change FROM seo_signals WHERE url = ? ORDER BY rowid', [ORIGIN + t.path])).map((r) => r.change)).toEqual(['publiee', 'modifiee', 'modifiee']);
  });


  it('[R43, R44, R258] après un avenant, prix et mentions de la page et du JSON-LD viennent tous de la nouvelle publication', async () => {
    const t = await setup(); await t.tr.validate(t.agent, t.translation.id);
    const old = (await t.pages.inputFor(t.network.id, t.propertyId))!.payload;
    await t.amend(230000);
    t.setClock(new Date(t.now().getTime() + 120000));
    await t.publication.sync(t.network.id, t.propertyId);
    const fresh = (await t.pages.inputFor(t.network.id, t.propertyId))!.payload;
    expect(fresh.priceEur).not.toBe(old.priceEur); expect(fresh.mentions).not.toBe(old.mentions);
    const page = await t.get(t.path);
    expect(page.status).toBe(200); expect(page.html).toContain(escapeHtml(fresh.mentions!));
    const price = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
    expect(page.html).toContain(price.format(fresh.priceEur!)); expect(page.html).not.toContain(price.format(old.priceEur!));
    const json = JSON.parse(/<script type="application\/ld\+json">([^<]+)<\/script>/.exec(page.html)![1]!);
    expect(json.offers.price).toBe(fresh.priceEur);
  });

  it('[R42, R220] une rétractation connue ferme aussi les deux pages de langue sans attendre une publication', async () => {
    const t = await setup(); await t.tr.validate(t.agent, t.translation.id);
    const at = t.now().toISOString();
    await t.db.run("INSERT INTO mandate_withdrawals (mandate_id, network_id, proof, received_at, recorded_by, created_at) VALUES (?, ?, 'Preuve inventée', ?, 'agent:test', ?)", [t.mandateId, t.network.id, at, at]);
    for (const path of [t.path, `/biens/${t.propertyId}`]) expect((await t.get(path)).status).toBe(404);
    expect((await t.get(`/en/agents/${t.alexId}`)).html).not.toContain(`href="${t.path}"`);
  });


  it('[R43, R44] une publication entre la référence SEO et la lecture de page ne laisse pas un ancien prix dans le JSON-LD', async () => {
    const t = await setup(); await t.tr.validate(t.agent, t.translation.id);
    let changed = false;
    const changing: SqlDatabase = { ...t.db, first: async <T>(sql: string, params?: readonly SqlValue[]) => {
      if (!changed && sql.startsWith('SELECT network_id, seq, payload, draft_id FROM listing_versions')) {
        changed = true; await t.amend(230000); t.setClock(new Date(t.now().getTime() + 120000)); await t.publication.sync(t.network.id, t.propertyId);
      }
      return t.db.first<T>(sql, params);
    } };
    const response = await handleRequest(new Request(ORIGIN + t.path), { db: changing, apiKeys: '[]', mode: 'essai', now: t.now });
    expect(response.status).toBe(200); expect(changed).toBe(true);
    const html = await response.text(), fresh = (await t.pages.inputFor(t.network.id, t.propertyId))!.payload;
    const json = JSON.parse(/<script type="application\/ld\+json">([^<]+)<\/script>/.exec(html)![1]!);
    expect(json.offers.price).toBe(fresh.priceEur); expect(html).toContain(escapeHtml(fresh.mentions!));
  });

});
