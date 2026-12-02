import { expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { annonces as m07 } from '@aimmo/core';
import { Referencement, PageAgent } from '../../core/src/attirer/index.ts';
import { ECB_RATE_SOURCE, type EuroRateState } from '../../core/src/attirer/devises.ts';
import { escapeHtml } from '../../core/src/documents/modeles.ts';
import { setupAnnonce } from '../../core/test/annonces-jeu.ts';
import { describeWithSqlite } from '../../core/test/sqlite.ts';
import { handleRequest, type ApiConfig } from '../src/app.ts';

const ORIGIN = 'https://reseau.example.test';
const chromium = (() => { try { return (createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<any> } }).chromium; } catch { return null; } })();
async function setup() {
  const t = await setupAnnonce(); await t.annonces.validate(t.agent, t.draftId);
  t.setClock(new Date('2027-03-01T17:00:00Z')); await t.publication.sync(t.network.id, t.propertyId);
  const ref = new Referencement(t.db, t.journal, { now: t.now });
  await ref.setSite(t.direction, { kind: 'reseau', baseUrl: ORIGIN, active: true });
  const agents = new PageAgent(t.db, t.journal, { now: t.now });
  await agents.setLegalMentions(t.direction, t.alexId, { rsacNumber: '123456789', rsacRegistry: 'Villebrune' }); await agents.setCardHolder(t.direction, 'Société Exemple');
  const pages = new m07.PageBien(t.db, t.acces, t.journal, { now: t.now });
  await pages.setAgentCard(t.agent, t.alexId, { phone: '+33 3 00 00 00 00', email: 'agent@example.test' });
  let state: EuroRateState = { status: 'fresh', date: '2027-03-01', checkedAt: t.now().toISOString(), refresh: 'ok', source: ECB_RATE_SOURCE, rates: { GBP: '0.75000', USD: '1.25000' } };
  const read = vi.fn(async () => structuredClone(state));
  const config: ApiConfig = { db: t.db, apiKeys: '[]', mode: 'essai', now: t.now, currencyRates: { read } };
  const get = async (path: string, origin = ORIGIN, method = 'GET') => { const response = await handleRequest(new Request(origin + path, { method }), config); return { status: response.status, headers: response.headers, html: await response.text() }; };
  return { ...t, ref, pages, get, read, config, state: (value: EuroRateState) => { state = value; }, snapshot: () => structuredClone(state) };
}

describeWithSqlite('DS073c2 · prix publics et devise choisie', () => {
  it('[R10, R43, R44, R153] EUR reste la référence sur les quatre pages et les deux langues, une seule lecture de taux par page', async () => {
    const t = await setup(), listing = (await t.pages.inputFor(t.network.id, t.propertyId))!;
    for (const prefix of ['', '/en']) for (const path of [prefix + '/', prefix + '/biens', `${prefix}/biens/${t.propertyId}`, `${prefix}/agents/${t.alexId}`]) {
      t.read.mockClear(); const page = await t.get(path + '?devise=GBP');
      expect(page.status, path).toBe(200); expect(t.read).toHaveBeenCalledTimes(1);
      expect(page.headers.get('cache-control')).toBe('no-store');
      expect(page.html).toContain('value="GBP" selected'); expect(page.html).toContain('class="conversion"'); expect(page.html).toContain('GBP');
      expect(page.html).toContain(escapeHtml(listing.payload.mentions!)); expect(page.html).toContain(ECB_RATE_SOURCE.url);
      expect(page.html).toMatch(/1 EUR = 0\.75000 GBP/);
      const canonical = /<link rel="canonical" href="([^"]+)"/.exec(page.html)![1]!; expect(canonical).not.toContain('devise');
      if (path.includes(`/biens/${t.propertyId}`)) {
        const data = JSON.parse(/<script type="application\/ld\+json">([^<]+)<\/script>/.exec(page.html)![1]!);
        expect(data.offers.price).toBe(listing.payload.priceEur); expect(data.offers.priceCurrency).toBe('EUR'); expect(data.url).not.toContain('devise');
      }
    }
    expect((await t.pages.inputFor(t.network.id, t.propertyId))!.payload).toEqual(listing.payload);
  });

  it('[R10] aucun appel source en EUR, source absente ou ancienne dite sans montant de conversion', async () => {
    const t = await setup();
    for (const query of ['', '?devise=EUR']) { const page = await t.get('/en/biens' + query); expect(page.status).toBe(200); expect(page.html).not.toContain('class="conversion"'); }
    expect(t.read).not.toHaveBeenCalled();
    delete t.config.currencyRates;
    const absent = await t.get('/en/biens?devise=USD'); expect(absent.html).toContain('Indicative conversion unavailable'); expect(absent.html).not.toContain('class="conversion"');
    t.config.currencyRates = { read: t.read }; t.state({ ...t.snapshot(), status: 'stale', rates: null, date: '2027-02-25' });
    const stale = await t.get('/en/biens?devise=USD'); expect(stale.html).toContain('too old'); expect(stale.html).toContain('25 February 2027'); expect(stale.html).not.toContain('class="conversion"');
  });

  it('[R10, R153] choix inconnu ou répété refusé, filtre et langue conservés sans créer une page canonique de devise', async () => {
    const t = await setup();
    for (const path of ['/', '/biens', `/biens/${t.propertyId}`, `/agents/${t.alexId}`]) for (const query of ['devise=JPY', 'devise=', 'devise=GBP&devise=USD']) expect((await t.get(path + '?' + query)).status, path + query).toBe(400);
    expect(t.read).not.toHaveBeenCalled();
    const list = await t.get('/en/biens?devise=USD'); expect(list.html).toContain(`/en/biens/${t.propertyId}?devise=USD`);
    expect(list.html).toContain('href="/biens?devise=USD"');
    const head = await t.get('/en/biens?devise=USD', ORIGIN, 'HEAD'); expect(head.status).toBe(200); expect(head.html).toBe('');
  });

  it('[R42, R153, R220] aucune devise ne rouvre un bien retiré, un autre site ou un mandat échu, ni une fiche imprimée', async () => {
    const t = await setup();
    await t.ref.setSite(t.direction, { kind: 'agent', agentId: t.sam.userId, baseUrl: 'https://autre-agent.example.test', active: true });
    expect((await t.get(`/en/biens/${t.propertyId}?devise=GBP`, 'https://autre-agent.example.test')).status).toBe(404);
    expect(t.read).not.toHaveBeenCalled();
    const print = await t.get(`/biens/${t.propertyId}/fiche?devise=GBP`); expect(print.html).not.toContain('class="conversion"'); expect(print.html).not.toContain('name="devise"');
    await t.db.run("UPDATE properties SET status = 'withdrawn' WHERE id = ?", [t.propertyId]);
    expect((await t.get(`/en/biens/${t.propertyId}?devise=GBP`)).status).toBe(404);
    expect((await t.get('/en/biens?devise=GBP')).html).not.toContain(`href="/en/biens/${t.propertyId}`);
    await t.db.run("UPDATE properties SET status = 'available' WHERE id = ?", [t.propertyId]);
    t.setClock(new Date('2029-01-01T10:00:00Z'));
    expect((await t.get(`/en/biens/${t.propertyId}?devise=GBP`)).status).toBe(404);
    expect((await t.get('/en/biens?devise=GBP')).html).not.toContain(`href="/en/biens/${t.propertyId}`);
  });

  it('[R10, R43, R44] un avenant publié recalcule l’indication depuis le nouveau prix, sans conserver l’ancienne conversion', async () => {
    const t = await setup();
    // Le mandat du jeu est hors honoraires : seule la publication, qui les inclut, fait référence.
    expect((await t.pages.inputFor(t.network.id, t.propertyId))!.payload.priceEur).toBe(210000);
    const before = await t.get(`/en/biens/${t.propertyId}?devise=GBP`); expect(before.html.replaceAll('\u00a0', ' ')).toContain('GBP 157,500');
    await t.amend(260000); t.setClock(new Date(t.now().getTime() + 120000)); await t.publication.sync(t.network.id, t.propertyId);
    const after = await t.get(`/en/biens/${t.propertyId}?devise=GBP`); expect(after.html.replaceAll('\u00a0', ' ')).toContain('GBP 202,500'); expect(after.html).not.toContain('157,500');
    const listing = (await t.pages.inputFor(t.network.id, t.propertyId))!; expect(listing.payload.priceEur).toBe(270000);
    const data = JSON.parse(/<script type="application\/ld\+json">([^<]+)<\/script>/.exec(after.html)![1]!); expect(data.offers.price).toBe(270000); expect(data.offers.priceCurrency).toBe('EUR');
  });

  it.skipIf(chromium === null)('[R10, R201] la CSP réelle des quatre pages permet le choix sur place et ferme une destination extérieure', async () => {
    const t = await setup(), browser = await chromium!.launch();
    const page = await browser.newPage(); const external: string[] = [];
    try {
      await page.route('**/*', async (route: any) => {
        const url = new URL(route.request().url());
        if (url.origin !== ORIGIN) { external.push(url.href); return route.abort(); }
        const response = await t.get(url.pathname + url.search, ORIGIN, route.request().method());
        return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: response.html });
      });
      for (const prefix of ['', '/en']) for (const path of [prefix + '/', prefix + '/biens', `${prefix}/biens/${t.propertyId}`, `${prefix}/agents/${t.alexId}`]) {
        const requested = path === prefix + '/biens' ? path + '?commune=dijon' : path;
        const original = await t.get(requested); expect(original.headers.get('content-security-policy'), path).toContain("form-action 'self'");
        const expected = new URL(ORIGIN + requested); expected.searchParams.set('devise', 'GBP');
        await page.goto(ORIGIN + requested); await page.locator('select[name=devise]').selectOption('GBP');
        await Promise.all([page.waitForURL(expected.href, { timeout: 3_000 }), page.getByRole('button', { name: prefix ? 'Apply' : 'Appliquer', exact: true }).click()]);
        expect((await page.locator('.conversion').first().innerText()).replaceAll('\u202f', ' ')).toMatch(/157[ ,]500/);
      }
      const before = page.url();
      const blocked = await page.evaluate(() => new Promise((resolve) => {
        const document = (globalThis as any).document;
        document.addEventListener('securitypolicyviolation', (event: any) => resolve({ directive: event.effectiveDirective, blocked: event.blockedURI }), { once: true });
        const form = document.querySelector('.devises form'); form.action = 'https://exterieur.example.test/'; form.requestSubmit();
      }));
      expect(blocked).toEqual({ directive: 'form-action', blocked: 'https://exterieur.example.test/?devise=GBP' });
      expect(page.url()).toBe(before); expect(external).toEqual([]);
      const print = await t.get(`/biens/${t.propertyId}/fiche`); expect(print.headers.get('content-security-policy')).toContain("form-action 'none'");
      const media = await t.get(`/medias/biens/${t.propertyId}/0b6f1d2e-1111-4a2b-8c3d-000000000001.jpg`); expect(media.headers.get('content-security-policy')).toContain("form-action 'none'");
      const legal = await t.get('/mentions-legales'); expect(legal.headers.get('content-security-policy')).toContain("form-action 'none'");
    } finally { await page.close(); await browser.close(); }
  });
});
