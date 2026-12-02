import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { renderListingPage, type PageInput } from '../src/annonces/page-bien.ts';
import { renderAgentPage, type AgentPageInput, mentionsLine } from '../src/attirer/page-agent.ts';
import { publicLanguageLinks, publicLanguagePath } from '../src/attirer/langues.ts';
import { htmlProblems, budgetProblems, BUDGETS } from '../src/design/audit.ts';

const listing: PageInput = { payload: { reference: 'REF-INVENTEE', version: 2, state: 'en_vente', title: 'Appartement de 62 m²', body: 'Un séjour lumineux.', priceEur: 240000, mentions: 'Prix 240 000 € honoraires inclus.\nClasse énergie C, classe climat A.', media: [], surfaces: [{ kind: 'habitable', m2: 62, source: null }] }, agent: { firstName: 'Camille', lastName: 'Exemple', phone: '+33 3 00 00 00 00', email: 'camille@example.test' }, photos: [] };
const agent: AgentPageInput = { agentId: 'agent-invente', firstName: 'Camille', lastName: 'Exemple', zone: 'Villebrune et alentours', phone: '+33 3 00 00 00 00', email: 'camille@example.test', mentions: { rsacNumber: '123 456 789', rsacRegistry: 'Villebrune', cardHolder: 'Société Exemple', cardNumber: 'CPI 0000' }, reviewsUrl: null, listings: [{ propertyId: 'bien-invente', title: 'Appartement de 62 m²', priceEur: 240000, state: 'en_vente', mentions: listing.payload.mentions!, propertyStatus: 'available', publishedAt: '2027-07-01T10:00:00.000Z' }] };

describe('DS073b2 · pages publiques en anglais', () => {
  it('[R43, R46, R257, R258] le texte relu se lit en anglais, les mentions françaises et le prix restent ceux publiés', () => {
    const html = renderListingPage({ ...listing, language: 'en', english: { title: 'Apartment of 62 m²', body: 'A bright living room.', validatedAt: '2027-07-02T10:00:00.000Z' } });
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('Apartment of 62 m²'); expect(html).toContain('A bright living room.');
    expect(html).toContain(listing.payload.mentions!); expect(html).toContain('lang="fr"');
    expect(html).toContain('240,000'); expect(html).toContain('Living area'); expect(html).toContain('Energy class'); expect(html).toContain('Émissions de gaz');
    expect(html).toContain('Request a viewing'); expect(html).toContain('Call');
    expect(html).not.toContain('<h1>Appartement');
    expect(htmlProblems(html)).toEqual([]); expect(budgetProblems({ html }, BUDGETS.page)).toEqual([]);
  });

  it('[R43, R46] sans texte anglais relu : le français est identifié et échappé, jamais présenté comme une traduction', () => {
    const html = renderListingPage({ ...listing, language: 'en', payload: { ...listing.payload, title: '<script>inventé</script>' } });
    expect(html).toContain('No reviewed English description is available');
    expect(html).toContain('&lt;script&gt;inventé&lt;/script&gt;'); expect(html).not.toContain('<script>inventé');
    expect(html).toContain('lang="fr"');
  });

  it('[R152, R43] la page anglaise de l’agent conserve les mentions et annonces originales, avec des liens anglais', () => {
    const html = renderAgentPage(agent, { at: new Date('2027-07-06T08:00:00.000Z'), more: true, language: 'en' });
    expect(html).toContain('<html lang="en">'); expect(html).toContain('Properties');
    expect(html).toContain('Call '); expect(html).toContain('href="/en/biens/bien-invente"');
    expect(html).toContain(mentionsLine(agent.mentions)); expect(html).toContain('lang="fr"');
    expect(htmlProblems(html)).toEqual([]); expect(budgetProblems({ html }, BUDGETS.page)).toEqual([]);
  });

  it('les alternatives restent bornées aux pages réellement livrées et aux origines configurées', () => {
    expect(publicLanguagePath('en', '/biens/bien-invente')).toBe('/en/biens/bien-invente');
    expect(publicLanguagePath('en', '/agents/agent-invente')).toBe('/en/agents/agent-invente');
    const tags = publicLanguageLinks({ origin: 'https://site.example.test', path: '/biens/bien-invente', language: 'en' });
    expect(tags).toContain('hreflang="fr" href="https://site.example.test/biens/bien-invente"');
    expect(tags).toContain('hreflang="en" href="https://site.example.test/en/biens/bien-invente"');
    for (const path of ['/en/biens/b1', '/biens/a/b', '/agents/<script>', '//ailleurs.test', '/biens/b1/fiche']) expect(() => publicLanguagePath('en', path)).toThrow();
  });
});

// Le parcours visuel emploie une pièce lumineuse inventée au canvas, jamais un cliché réel.
type Browser = { newPage(options?: object): Promise<any>; close(): Promise<void> };
async function launch(): Promise<Browser | null> {
  try { return await (createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<Browser> } }).chromium.launch(); }
  catch { return null; }
}
const browser = await launch();
afterAll(async () => { await browser?.close(); });
it.skipIf(browser === null)('[R201, R43, R152] DS073b2 · dans Chromium, deux langues et deux thèmes, petits écrans et texte agrandi', async () => {
  const canvas = await browser!.newPage();
  const jpeg = await canvas.evaluate(() => {
    const c = (globalThis as any).document.createElement('canvas'); c.width = 1200; c.height = 900; const g = c.getContext('2d'); g.scale(3.75, 3.75);
    g.fillStyle = '#eee5d4'; g.fillRect(0, 0, 320, 240); g.fillStyle = '#c6aa83'; g.beginPath(); g.moveTo(0, 180); g.lineTo(320, 160); g.lineTo(320, 240); g.lineTo(0, 240); g.fill();
    g.fillStyle = '#c7dbe0'; g.fillRect(22, 20, 104, 146); g.fillStyle = '#65917b'; g.fillRect(28, 118, 92, 42); g.strokeStyle = '#63594c'; g.lineWidth = 5; g.strokeRect(22, 20, 104, 146);
    g.fillStyle = '#38535a'; g.fillRect(187, 40, 61, 51); g.fillStyle = '#faf6ed'; g.fillRect(149, 125, 147, 65); g.fillRect(140, 151, 20, 45); g.fillRect(283, 151, 20, 45); g.fillStyle = '#c59c62'; g.fillRect(128, 195, 118, 8); g.fillRect(137, 203, 5, 27); g.fillRect(231, 203, 5, 27);
    return c.toDataURL('image/jpeg', .85).split(',')[1];
  });
  await canvas.close();
  const photo = { ref: 'biens/bien-invente/00000001-0000-4000-8000-000000000000.jpg', kind: 'photo' as const, overlay: null, caption: 'Séjour lumineux' };
  const home: PageInput = { ...listing, propertyId: 'bien-invente', payload: { ...listing.payload, media: [photo] }, photos: [photo] };
  const english = { title: 'Apartment of 62 m²', body: 'A bright living room.', validatedAt: '2027-07-02T10:00:00.000Z' };
  const pages = { 'bien-fr': renderListingPage(home), 'bien-en': renderListingPage({ ...home, language: 'en', english }), 'bien-en-grand': renderListingPage({ ...home, language: 'en', english: { ...english, title: 'Property of 25 000,25 m²' }, payload: { ...home.payload, title: 'Logement de 25 000,25 m²', priceEur: 999999999, mentions: 'Prix 999 999 999 € honoraires inclus.\nClasse énergie C, classe climat A.', surfaces: [{ kind: 'habitable', m2: 25000.25, source: null }] } }), 'bien-en-sous-offre': renderListingPage({ ...home, language: 'en', english, payload: { ...home.payload, state: 'sous_offre' } }), 'bien-en-francais': renderListingPage({ ...home, language: 'en' }), 'agent-fr': renderAgentPage(agent, { at: new Date('2027-07-06T08:00:00.000Z'), more: false }), 'agent-en': renderAgentPage(agent, { at: new Date('2027-07-06T08:00:00.000Z'), more: false, language: 'en' }) };
  if (process.env.AIMMO_DS073B2_CAPTURE) {
    mkdirSync(process.env.AIMMO_DS073B2_CAPTURE, { recursive: true });
    writeFileSync(join(process.env.AIMMO_DS073B2_CAPTURE, 'fixtures.json'), JSON.stringify({ home, agent }));
    writeFileSync(join(process.env.AIMMO_DS073B2_CAPTURE, 'photo-inventee.jpg'), Buffer.from(jpeg, 'base64'));
  }
  const measurements: object[] = [];
  for (const [name, html] of Object.entries(pages)) for (const theme of ['light', 'dark']) {
    const page = await browser!.newPage({ viewport: { width: 390, height: 844 }, colorScheme: theme });
    try {
      await page.route('**/*', (route: any) => {
        const u = new URL(route.request().url());
        if (u.origin !== 'https://site.example.test') return route.abort();
        return u.pathname.startsWith('/medias/') ? route.fulfill({ status: 200, contentType: 'image/jpeg', body: Buffer.from(jpeg, 'base64') }) : route.fulfill({ status: 200, contentType: 'text/html', body: html });
      });
      await page.goto('https://site.example.test/page');
      await page.waitForFunction(() => [...(globalThis as any).document.images].every((i: any) => i.complete));
      if (name.startsWith('bien-')) {
        expect(await page.locator('.energie .echelle i').allTextContents()).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G']);
        expect(await page.locator('.energie .ce-bien i').textContent()).toBe('C');
        expect(await page.locator('.climat .ce-bien i').textContent()).toBe('A');
      }
      if (process.env.AIMMO_DS073B2_CAPTURE) {
        mkdirSync(process.env.AIMMO_DS073B2_CAPTURE, { recursive: true });
        await page.screenshot({ path: join(process.env.AIMMO_DS073B2_CAPTURE, `${name}-${theme}.jpg`), fullPage: true, animations: 'disabled' });
        if (name.startsWith('bien-')) {
          await page.locator('.texte').evaluate((node: any) => node.scrollIntoView({ block: 'start' }));
          await page.screenshot({ path: join(process.env.AIMMO_DS073B2_CAPTURE, `${name}-${theme}-details.jpg`), animations: 'disabled' });
        }
      }
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        const overflow = await page.evaluate(() => (globalThis as any).document.documentElement.scrollWidth > (globalThis as any).innerWidth);
        expect(overflow, `${name} ${theme} ${width}`).toBe(false); measurements.push({ name, theme, width, overflow });
      }
      await page.setViewportSize({ width: 320, height: 844 });
      await page.evaluate(() => { (globalThis as any).document.documentElement.style.fontSize = '200%'; });
      await page.waitForFunction(() => parseFloat((globalThis as any).getComputedStyle((globalThis as any).document.body).fontSize) >= 32);
      const overflow = await page.evaluate(() => (globalThis as any).document.documentElement.scrollWidth > (globalThis as any).innerWidth);
      const bad = overflow ? await page.evaluate(() => [...(globalThis as any).document.body.querySelectorAll('*')].map((n: any) => { const r = n.getBoundingClientRect(); return { tag: n.tagName, cls: n.className?.baseVal ?? n.className, left: Math.round(r.left), right: Math.round(r.right) }; }).filter((r: any) => r.right > (globalThis as any).innerWidth + 1 || r.left < -1).slice(0, 15)) : [];
      expect(overflow, `${name} ${theme} 200% ${JSON.stringify(bad)}`).toBe(false); measurements.push({ name, theme, width: 320, text: '200%', overflow });
      if (process.env.AIMMO_DS073B2_CAPTURE) await page.screenshot({ path: join(process.env.AIMMO_DS073B2_CAPTURE, `${name}-${theme}-zoom.jpg`), fullPage: true, animations: 'disabled' });
    } finally { await page.close(); }
  }
  if (process.env.AIMMO_DS073B2_CAPTURE) writeFileSync(join(process.env.AIMMO_DS073B2_CAPTURE, 'mesures.json'), JSON.stringify(measurements, null, 2));
}, 60_000);
