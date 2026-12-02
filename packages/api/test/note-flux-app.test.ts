import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { AGENT_APP_FILES } from '../src/agent-app.ts';

// DS070a : application pure main7d, personnes et clé entièrement inventées. Aucun module DS003b1 requis.
type Browser = { newPage(options?: object): Promise<any>; close(): Promise<void> };
const capture = process.env.AIMMO_DS070A_CAPTURE_DIR;
let browser: Browser | null = null;
try {
  const { chromium } = createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<Browser> } };
  browser = await chromium.launch();
} catch { /* L’exécution de preuve exige le navigateur ; les installations sans Playwright le signalent sauté. */ }
afterAll(async () => { await browser?.close(); });

describe('DS070a · le message de conservation ne recouvre aucun geste', () => {
  it.skipIf(browser === null && !capture)('[R201] [R16] cinquante vrais éléments Clients, dernière ligne touchable, message lisible à 100 et 200 %', async () => {
    expect(browser, 'Chromium requis pour la preuve DS070a').not.toBeNull();
    if (capture) mkdirSync(capture, { recursive: true });
    const people = Array.from({ length: 50 }, (_, i) => ({ id: 'p-' + (i + 1), first_name: 'ClientInvente' + String(i + 1).padStart(3, '0'), last_name: 'ExempleInventé', last_contact_at: null }));
    const report: Record<string, unknown>[] = [];
    const errors: string[] = [];
    const warning = 'Cet appareil ne garde pas l’application : elle ne s’ouvrira qu’avec du réseau.';
    const data: Record<string, unknown> = {
      '/v1/moi': { role: 'agent', firstName: 'Alex' }, '/v1/fiches': people,
      '/v1/plan-du-jour': { agentId: 'a1', day: '2026-11-10', items: [] },
      '/v1/contacts-chauds': { contacts: [] }, '/v1/annonces': [], '/v1/rendez-vous/jour': { appointments: [] },
      '/v1/alertes-agent': { alerts: [], more: false }, '/v1/offres/a-tenir': { fonds: [], financement: [], echeances: [] },
      '/v1/apres-vente/journee': {}, '/v1/usage/matin': { days: [] },
      '/v1/fiches/p-50/resume': { personId: 'p-50', firstName: 'ClientInvente050', lastName: 'ExempleInventé', contact: { allowed: true, reasons: [] }, call: null, callRefusal: 'no_phone', projects: [], sources: [], consents: [], messages: [], callbacks: [], qualification: null },
    };
    const page = await browser!.newPage({ viewport: { width: 320, height: 640 } });
    // La preuve sans capture attend la même fin d’animation que la capture équipée.
    const settled = () => page.evaluate(async () => {
      await Promise.all((globalThis as any).document.getAnimations().map((animation: any) => animation.finished.catch(() => {})));
    });
    try {
      await page.addInitScript(() => {
        (globalThis as any).localStorage.setItem('aimmo.cle', 'k'.repeat(40));
        Object.defineProperty((globalThis as any).navigator, 'serviceWorker', { configurable: true, value: { register: () => Promise.reject(new Error('Refus inventé de conservation')) } });
      });
      page.on('pageerror', (error: Error) => errors.push(error.name));
      await page.route('**/*', async (route: any) => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin !== 'https://aimmo.example.test') return route.abort();
        const file = AGENT_APP_FILES[url.pathname];
        if (file !== undefined) return route.fulfill({ status: 200, contentType: url.pathname.endsWith('.js') ? 'text/javascript' : url.pathname.endsWith('.css') ? 'text/css' : 'text/html', body: file });
        expect(request.method()).toBe('GET');
        if (!(url.pathname in data)) return route.fulfill({ status: 503, contentType: 'application/json', body: '{"ok":false}' });
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: data[url.pathname] }) });
      });
      await page.goto('https://aimmo.example.test/app/'); await page.waitForSelector('#accueil:not([hidden])');
      await page.click('#clients-ouvrir'); await page.waitForFunction(() => (globalThis as any).document.querySelectorAll('#clients-liste button.rangee').length === 50);
      expect(await page.locator('#clients-liste').textContent()).not.toContain('Voir la suite');
      expect(await page.locator('#note').textContent()).toBe(warning); expect(await page.locator('#note').getAttribute('role')).toBe('status');
      let axe: { source: string } | undefined;
      try { axe = createRequire(import.meta.url)('axe-core') as { source: string }; } catch { /* Facultatif hors exécution de preuve équipée. */ }
      if (capture) expect(axe, 'axe-core requis pour cette preuve').toBeDefined();
      if (axe) await page.addScriptTag({ content: axe.source });
      for (const width of [320, 1280]) for (const colorScheme of ['light', 'dark']) for (const zoom of [100, 200]) {
        await page.setViewportSize({ width, height: width === 320 ? 640 : 900 }); await page.emulateMedia({ colorScheme });
        await page.evaluate((value: number) => { (globalThis as any).document.documentElement.style.fontSize = value + '%'; }, zoom);
        await settled();
        const last = page.locator('#clients-liste button.rangee').last();
        await page.keyboard.press('End'); await last.scrollIntoViewIfNeeded();
        const label = width + '-' + colorScheme + '-' + zoom;
        const geometry = await page.evaluate(() => {
          const d = (globalThis as any).document, rect = (e: any) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
          const note = d.getElementById('note'), button = d.querySelector('#clients-liste li:last-child button.rangee');
          const n = rect(note), b = rect(button), hit = d.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2);
          const covered = [...d.querySelectorAll('#clients input, #clients button')].filter((e: any) => e.getClientRects().length).filter((e: any) => { const r = rect(e); return Math.max(n.left, r.left) < Math.min(n.right, r.right) && Math.max(n.top, r.top) < Math.min(n.bottom, r.bottom); }).map((e: any) => e.id || e.textContent);
          return { note: n, button: b, hit: hit && { tag: hit.tagName, id: hit.id }, buttonReceivesPointer: !!hit && button.contains(hit), covered, viewport: (globalThis as any).innerWidth, scrollWidth: d.documentElement.scrollWidth, font: parseFloat((globalThis as any).getComputedStyle(d.body).fontSize) };
        });
        if (capture) await page.screenshot({ path: capture + '/' + label + '-ligne.png', animations: 'disabled' });
        const record: Record<string, unknown> = { label, geometry }; report.push(record);
        if (capture) writeFileSync(capture + '/geometry.json', JSON.stringify(report, null, 2));
        expect(geometry.buttonReceivesPointer, label + ' : le centre de la dernière ligne reste touchable').toBe(true);
        expect(geometry.covered, label + ' : aucun champ ou geste sous le bandeau').toEqual([]);
        expect(geometry.scrollWidth, label).toBeLessThanOrEqual(geometry.viewport);
        expect(geometry.button.width, label).toBeGreaterThanOrEqual(48); expect(geometry.button.height, label).toBeGreaterThanOrEqual(48);
        if (zoom === 200) expect(geometry.font, label).toBeGreaterThanOrEqual(32);
        await last.click(); await page.waitForSelector('#fiche:not([hidden])');
        await page.waitForFunction(() => (globalThis as any).document.getElementById('fiche-nom').textContent === 'ClientInvente050 ExempleInventé');
        await page.click('#retour'); await page.waitForFunction(() => (globalThis as any).document.querySelectorAll('#clients-liste button.rangee').length === 50);
        await settled();
        const note = page.locator('#note'); await note.scrollIntoViewIfNeeded();
        const reachable = await page.evaluate(() => { const d = (globalThis as any).document, n = d.getElementById('note').getBoundingClientRect(), header = d.querySelector('.tete').getBoundingClientRect(), tabs = d.getElementById('onglets').getBoundingClientRect(); return { noteTop: n.top, noteBottom: n.bottom, headerBottom: header.bottom, lowerEdge: tabs.height > tabs.width ? (globalThis as any).innerHeight : tabs.top }; });
        record.reachable = reachable;
        if (capture) await page.screenshot({ path: capture + '/' + label + '-message.png', animations: 'disabled' });
        expect(reachable.noteTop, label + ' : message sous l’en-tête').toBeGreaterThanOrEqual(reachable.headerBottom);
        expect(reachable.noteBottom, label + ' : message au-dessus des onglets').toBeLessThanOrEqual(reachable.lowerEdge);
        if (axe) record.axe = await page.evaluate(async () => { const result = await (globalThis as any).axe.run((globalThis as any).document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }); return { ran: true, violations: result.violations.map((v: any) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n: any) => n.target) })) }; });
        if (capture) writeFileSync(capture + '/geometry.json', JSON.stringify(report, null, 2));
        if (record.axe) expect((record.axe as { violations: unknown[] }).violations, label).toEqual([]);
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 180_000);
});
