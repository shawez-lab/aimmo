import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { AGENT_APP_FILES } from '../src/agent-app.ts';

// DS070b : main7d pur, clé et fiches inventées, aucun formulaire téléphone ni bandeau requis.
type Browser = { newPage(options?: object): Promise<any>; close(): Promise<void> };
const capture = process.env.AIMMO_DS070B_CAPTURE_DIR, comparison = process.env.AIMMO_DS070B_COMPARE;
let browser: Browser | null = null;
try {
  const { chromium } = createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<Browser> } };
  browser = await chromium.launch();
} catch { /* L’exécution de preuve exige le navigateur ; sinon le manque est signalé par le cas sauté. */ }
afterAll(async () => { await browser?.close(); });
const records: Record<string, any>[] = [];

async function exercise(width: number, zoom: number, colorScheme: string, preserve: boolean) {
  expect(browser, 'Chromium requis pour la preuve DS070b').not.toBeNull();
  if (capture) mkdirSync(capture, { recursive: true });
  const people = Array.from({ length: 5 }, (_, i) => ({ id: 'p-' + (i + 1), first_name: 'ClientInvente' + (i + 1), last_name: 'ExempleInventé', last_contact_at: null }));
  const data: Record<string, unknown> = {
    '/v1/moi': { role: 'agent', firstName: 'Alex' }, '/v1/fiches': people,
    '/v1/plan-du-jour': { agentId: 'a1', day: '2026-11-10', items: [] }, '/v1/contacts-chauds': { contacts: [] },
    '/v1/annonces': [], '/v1/rendez-vous/jour': { appointments: [] }, '/v1/alertes-agent': { alerts: [], more: false },
    '/v1/offres/a-tenir': { fonds: [], financement: [], echeances: [] }, '/v1/apres-vente/journee': {}, '/v1/usage/matin': { days: [] },
    '/v1/fiches/p-1/resume': { personId: 'p-1', firstName: 'ClientInvente1', lastName: 'ExempleInventé', contact: { allowed: true, reasons: [] }, call: null, callRefusal: 'no_phone', projects: [], sources: [], consents: [], messages: [], callbacks: [], qualification: null },
  };
  const label = width + '-' + colorScheme + '-' + zoom, errors: string[] = [];
  const page = await browser!.newPage({ viewport: { width, height: width === 320 ? 640 : 900 }, colorScheme });
  try {
    await page.addInitScript(() => {
      (globalThis as any).localStorage.setItem('aimmo.cle', 'k'.repeat(40));
      Object.defineProperty((globalThis as any).navigator, 'serviceWorker', { configurable: true, value: { register: () => Promise.resolve({}) } });
    });
    page.on('pageerror', (error: Error) => errors.push(error.name));
    await page.route('**/*', async (route: any) => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== 'https://aimmo.example.test') return route.abort();
      const file = AGENT_APP_FILES[url.pathname];
      if (file !== undefined) return route.fulfill({ status: 200, contentType: url.pathname.endsWith('.js') ? 'text/javascript' : url.pathname.endsWith('.css') ? 'text/css' : 'text/html', body: file });
      expect(request.method()).toBe('GET');
      return route.fulfill({ status: url.pathname in data ? 200 : 503, contentType: 'application/json', body: JSON.stringify(url.pathname in data ? { ok: true, data: data[url.pathname] } : { ok: false }) });
    });
    await page.goto('https://aimmo.example.test/app/'); await page.waitForSelector('#accueil:not([hidden])');
    await page.evaluate((value: number) => { (globalThis as any).document.documentElement.style.fontSize = value + '%'; }, zoom);
    await page.click('#clients-ouvrir'); await page.waitForSelector('#clients-liste button.rangee');
    expect(await page.locator('#note').isHidden()).toBe(true);
    const geometry = await page.evaluate(() => {
      const d = (globalThis as any).document, w = globalThis as any;
      const rect = (e: any) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
      const nav = rect(d.getElementById('onglets')), main = rect(d.querySelector('main')), input = rect(d.getElementById('clients-chercher'));
      const sidebar = w.matchMedia('(min-width: 64rem)').matches;
      const covered = [...d.querySelectorAll('#clients input,#clients button,#clients-titre')].filter((e: any) => e.getClientRects().length).filter((e: any) => { const r = rect(e); return Math.max(nav.left, r.left) < Math.min(nav.right, r.right) && Math.max(nav.top, r.top) < Math.min(nav.bottom, r.bottom); }).map((e: any) => e.id || e.textContent);
      return { nav, main, input, sidebar, covered, viewport: w.innerWidth, scrollWidth: d.documentElement.scrollWidth, font: parseFloat(w.getComputedStyle(d.body).fontSize) };
    });
    const record: Record<string, any> = { label, preserve, geometry }; records.push(record);
    if (capture) { await page.screenshot({ path: capture + '/' + label + '-clients.png', animations: 'disabled' }); writeFileSync(capture + '/geometry.json', JSON.stringify(records, null, 2)); }
    if (geometry.sidebar) {
      expect(geometry.main.left, label + ' : main commence après la navigation').toBeGreaterThanOrEqual(geometry.nav.right);
      expect(geometry.covered, label + ' : aucun champ ou nom sous les onglets latéraux').toEqual([]);
    }
    expect(geometry.scrollWidth, label).toBeLessThanOrEqual(geometry.viewport);
    if (zoom === 200) expect(geometry.font, label).toBeGreaterThanOrEqual(32);
    if (preserve && comparison) {
      const before = (JSON.parse(readFileSync(comparison, 'utf8')) as Record<string, any>[]).find((r) => r.label === label);
      expect(before, label + ' : mesure avant présente').toBeDefined();
      for (const key of ['nav', 'main', 'input']) for (const field of ['left', 'right', 'width', 'height']) expect(Math.abs(geometry[key as 'nav' | 'main' | 'input'][field as 'left' | 'right' | 'width' | 'height'] - before!.geometry[key][field]), label + ' : rectangle conservé ' + key + '.' + field).toBeLessThan(0.5);
    }
    const row = page.locator('#clients-liste button.rangee').first(); await row.scrollIntoViewIfNeeded();
    const receives = await row.evaluate((button: any) => { const r = button.getBoundingClientRect(); return button.contains((globalThis as any).document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)); });
    expect(receives, label + ' : centre de ligne touchable').toBe(true);
    await row.click(); await page.waitForFunction(() => (globalThis as any).document.getElementById('fiche-nom').textContent === 'ClientInvente1 ExempleInventé');
    const back = page.locator('#retour'); await back.scrollIntoViewIfNeeded();
    record.back = await back.evaluate((button: any) => { const r = button.getBoundingClientRect(), hit = (globalThis as any).document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); return { left: r.left, right: r.right, hit: hit && { tag: hit.tagName, id: hit.id }, receives: !!hit && button.contains(hit) }; });
    if (capture) { await page.screenshot({ path: capture + '/' + label + '-fiche.png', animations: 'disabled' }); writeFileSync(capture + '/geometry.json', JSON.stringify(records, null, 2)); }
    expect(record.back.receives, label + ' : Retour touchable').toBe(true);
    await back.click(); await page.waitForSelector('#clients-liste button.rangee');
    expect(await page.locator('#clients-liste button.rangee').count()).toBe(5);
    let axe: { source: string } | undefined;
    try { axe = createRequire(import.meta.url)('axe-core') as { source: string }; } catch { /* Facultatif hors runtime de preuve. */ }
    if (capture) expect(axe, 'axe-core requis pour cette preuve').toBeDefined();
    if (axe) {
      await page.addScriptTag({ content: axe.source });
      record.axe = await page.evaluate(async () => { const r = await (globalThis as any).axe.run((globalThis as any).document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }); return { ran: true, violations: r.violations.map((v: any) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n: any) => n.target) })) }; });
      expect(record.axe.violations, label).toEqual([]);
    }
    if (capture) writeFileSync(capture + '/geometry.json', JSON.stringify(records, null, 2));
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}

describe('DS070b · le contenu garde sa place à côté des onglets', () => {
  it.skipIf(browser === null && !capture)('[R201] les petites largeurs et 1280 à 100 % conservent leurs rectangles et leurs gestes', async () => {
    for (const [width, zoom] of [[320, 100], [320, 200], [1280, 100]] as const) for (const colorScheme of ['light', 'dark']) await exercise(width, zoom, colorScheme, true);
  }, 180_000);
  it.skipIf(browser === null && !capture)('[R201] à 1280 et 200 %, les noms et Retour ne passent pas sous les onglets latéraux', async () => {
    for (const colorScheme of ['light', 'dark']) await exercise(1280, 200, colorScheme, false);
  }, 180_000);
  it.skipIf(browser === null && !capture)('[R201] les onglets masqués ne réservent aucune colonne à la connexion', async () => {
    expect(browser).not.toBeNull();
    const page = await browser!.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      await page.addInitScript(() => { Object.defineProperty((globalThis as any).navigator, 'serviceWorker', { configurable: true, value: { register: () => Promise.resolve({}) } }); });
      await page.route('**/*', (route: any) => {
        const url = new URL(route.request().url()), file = AGENT_APP_FILES[url.pathname];
        if (url.origin !== 'https://aimmo.example.test' || file === undefined) return route.abort();
        return route.fulfill({ status: 200, contentType: url.pathname.endsWith('.js') ? 'text/javascript' : url.pathname.endsWith('.css') ? 'text/css' : 'text/html', body: file });
      });
      await page.goto('https://aimmo.example.test/app/'); await page.waitForSelector('#connexion:not([hidden])');
      await page.evaluate(() => { (globalThis as any).document.documentElement.style.fontSize = '200%'; });
      expect(await page.locator('#onglets').isHidden()).toBe(true);
      const box = await page.locator('main').boundingBox();
      expect(box).not.toBeNull(); expect(Math.abs(box.x - (1280 - box.width) / 2)).toBeLessThan(0.5);
      if (capture) { await page.screenshot({ path: capture + '/connexion-1280-200.png', animations: 'disabled' }); writeFileSync(capture + '/connexion.json', JSON.stringify(box, null, 2)); }
    } finally { await page.close(); }
  });
});
