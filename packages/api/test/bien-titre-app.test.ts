import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { AGENT_APP_FILES } from '../src/agent-app.ts';

// Tout est inventé : accès, bien et réponses API. Aucune requête ne sort du navigateur.
const KEY = 'acces-bien-titre-invente-' + 'k'.repeat(32);
const TITLE = 'Acquéreurs pour ce bien';
const capture = process.env.DS070C_PROOF_DIR;
if (capture) mkdirSync(capture, { recursive: true });
const require = createRequire(import.meta.url);
async function launch() {
  try { return await require('playwright').chromium.launch(); } catch { return null; }
}
const browser = await launch();
afterAll(async () => { await browser?.close(); console.log('DS070C_CHROMIUM_CLOSED'); });
function data(path: string) {
  if (path === '/v1/moi') return { role: 'agent', firstName: 'Camille' };
  if (path === '/v1/annonces') return [{ id: 'b1', reference: 'REF-ESSAI', city: 'Villebrune', state: null, kind: 'home', rooms: 2, dwelling: 'house' }];
  if (path === '/v1/plan-du-jour') return { items: [] };
  if (path === '/v1/rendez-vous/jour') return { appointments: [] };
  if (path === '/v1/acquereurs/biens/b1') return [];
  if (path === '/v1/acquereurs/biens/b1/carte') return { matching: 0, activeBuyers: 0, nearMisses: [] };
  return {};
}
describe('DS070c · titre lisible des acquéreurs dans Chromium', () => {
  for (const theme of ['light', 'dark']) for (const zoom of [100, 200]) {
    const label = `320-${theme}-${zoom}`;
    it.skipIf(browser === null)(label, async () => {
      const page = await browser.newPage({ viewport: { width: 320, height: 640 }, colorScheme: theme });
      const record: any = { label, requests: [], errors: [], audits: [] };
      page.on('pageerror', (error: Error) => record.errors.push(error.message));
      const settled = () => page.evaluate(async () => { await Promise.all((globalThis as any).document.getAnimations().map((animation: any) => animation.finished.catch(() => {}))); });
      try {
        await page.addInitScript((key: string) => {
          const w = globalThis as any; w.localStorage.setItem('aimmo.cle', key);
          Object.defineProperty(w.navigator, 'serviceWorker', { configurable: true, value: { register: () => Promise.resolve({}) } });
        }, KEY);
        await page.route('**/*', async (route: any) => {
          const request = route.request(), url = new URL(request.url()), path = url.pathname;
          record.requests.push({ path, method: request.method(), local: url.hostname === 'aimmo.example.test' });
          if (url.hostname !== 'aimmo.example.test') return route.abort();
          const file = AGENT_APP_FILES[path];
          if (file !== undefined) return route.fulfill({ status: 200, contentType: path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : path.endsWith('.svg') ? 'image/svg+xml' : path.endsWith('/') ? 'text/html' : 'application/octet-stream', body: file });
          if (path.startsWith('/v1/') && request.method() === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, mode: 'essai', data: data(path) }) });
          return route.fulfill({ status: 503, body: '{"ok":false}' });
        });
        await page.goto('https://aimmo.example.test/app/#bien/b1/REF-ESSAI');
        await page.waitForSelector('#bien:not([hidden])');
        await page.waitForFunction(() => (globalThis as any).document.querySelector('#bien-etat').textContent === '');
        await page.evaluate((value: number) => { (globalThis as any).document.documentElement.style.fontSize = value + '%'; }, zoom);
        await settled();
        record.geometry = await page.locator('#bien-titre').evaluate((heading: any) => {
          const w = globalThis as any, d = w.document, r = heading.getBoundingClientRect(), text = heading.firstChild;
          const glyphs = Array.from(text.textContent as string).map((letter, i) => { const range = d.createRange(); range.setStart(text, i); range.setEnd(text, i + 1); const g = range.getBoundingClientRect(); return { letter, left: g.left, right: g.right, top: g.top, bottom: g.bottom }; });
          return { text: heading.textContent, width: r.width, left: r.left, right: r.right, font: w.getComputedStyle(heading).fontSize, lineHeight: w.getComputedStyle(heading).lineHeight, viewport: w.innerWidth, scrollWidth: d.documentElement.scrollWidth, headingScrollWidth: heading.scrollWidth, glyphs };
        });
        expect(record.geometry.text).toBe(TITLE);
        expect.soft(record.geometry.scrollWidth, 'document sans débordement').toBeLessThanOrEqual(record.geometry.viewport);
        for (const glyph of record.geometry.glyphs.filter((g: any) => g.letter.trim())) {
          expect.soft(glyph.left, glyph.letter).toBeGreaterThanOrEqual(record.geometry.left - 0.1);
          expect.soft(glyph.right, glyph.letter).toBeLessThanOrEqual(record.geometry.right + 0.1);
        }
        const audit = async (view: string) => {
          await page.addScriptTag({ content: require('axe-core').source });
          const violations = await page.evaluate(async () => { const w = globalThis as any, r = await w.axe.run(w.document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }); return r.violations.map((v: any) => ({ id: v.id, nodes: v.nodes.map((n: any) => n.target) })); });
          record.audits.push({ view, violations }); expect(violations).toEqual([]);
        };
        if (capture) await page.screenshot({ path: resolve(capture, label + '-bien.png'), fullPage: true });
        await audit('bien');
        const back = page.locator('#bien-retour'); await back.scrollIntoViewIfNeeded();
        record.back = await back.evaluate((button: any) => { const r = button.getBoundingClientRect(), hit = (globalThis as any).document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); return { receives: !!hit && button.contains(hit), left: r.left, right: r.right, top: r.top, bottom: r.bottom, hit: hit?.id }; });
        expect(record.back.receives).toBe(true); await back.click();
        await page.waitForSelector('#accueil:not([hidden])');
        await page.waitForSelector('#biens button.rangee');
        await settled();
        expect(await page.locator('#bien').isHidden()).toBe(true);
        await audit('retour-journee');
        expect(record.requests.some((r: any) => r.path === '/v1/acquereurs/biens/b1')).toBe(true);
        expect(record.requests.every((r: any) => r.local && r.method === 'GET')).toBe(true);
        expect(record.errors).toEqual([]);
      } finally {
        if (capture) writeFileSync(resolve(capture, label + '.json'), JSON.stringify(record, null, 2));
        await page.close();
      }
    }, 60_000);
  }
});
