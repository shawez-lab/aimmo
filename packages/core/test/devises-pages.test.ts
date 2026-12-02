import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { currencyPageFixtures, CURRENCY_GBP } from './devises-pages-jeu.ts';
import { htmlProblems, budgetProblems, BUDGETS } from '../src/design/audit.ts';
import type { CurrencyView } from '../src/attirer/devises-affichage.ts';

const variants: Record<string, CurrencyView | undefined> = { eur: undefined, gbp: CURRENCY_GBP, usd: { ...CURRENCY_GBP, code: 'USD' }, ancien: { code: 'USD', state: { ...CURRENCY_GBP.state!, status: 'stale', date: '2027-07-02', rates: null } }, absent: { code: 'USD', state: { ...CURRENCY_GBP.state!, status: 'unavailable', date: null, rates: null, refresh: 'failed' } } };
it('[R10, R43, R44, R201] chaque page et langue garde EUR, mentions, état sourcé et budget, sans script nouveau', () => {
  for (const language of ['fr', 'en'] as const) for (const [name, currency] of Object.entries(variants)) for (const html of Object.values(currencyPageFixtures(language, currency))) {
    expect(htmlProblems(html), language + name).toEqual([]); expect(budgetProblems({ html }, BUDGETS.page), language + name).toEqual([]);
    expect(html).toContain('240'); expect(html).toContain('€'); expect(html).toContain('Classe énergie C, classe climat A.');
    expect(html).toContain('name="devise"'); expect(html).not.toMatch(/<script|fetch\(|localStorage/);
    if (name === 'gbp') expect(html.replaceAll('\u00a0', ' ')).toMatch(/180[ ,\u202f]000/);
    if (name === 'usd') expect(html.replaceAll('\u00a0', ' ')).toMatch(/300[ ,\u202f]000/);
    if (name === 'ancien' || name === 'absent') expect(html).not.toContain('class="conversion"');
  }
});

type Browser = { newPage(options?: object): Promise<any>; close(): Promise<void> };
async function launch(): Promise<Browser | null> { try { return await (createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<Browser> } }).chromium.launch(); } catch { return null; } }
const browser = await launch(); afterAll(async () => { await browser?.close(); });
it.skipIf(browser === null)('[R10, R201] Chromium · devise explicite, aucune requête extérieure, clair/sombre et texte agrandi', async () => {
  const canvas = await browser!.newPage();
  const jpeg = await canvas.evaluate(() => {
    const c = (globalThis as any).document.createElement('canvas'); c.width = 1200; c.height = 900; const g = c.getContext('2d'); g.scale(3.75, 3.75);
    g.fillStyle = '#eee5d4'; g.fillRect(0, 0, 320, 240); g.fillStyle = '#c6aa83'; g.beginPath(); g.moveTo(0, 180); g.lineTo(320, 160); g.lineTo(320, 240); g.lineTo(0, 240); g.fill();
    g.fillStyle = '#c7dbe0'; g.fillRect(22, 20, 104, 146); g.fillStyle = '#65917b'; g.fillRect(28, 118, 92, 42); g.strokeStyle = '#63594c'; g.lineWidth = 5; g.strokeRect(22, 20, 104, 146);
    g.fillStyle = '#38535a'; g.fillRect(187, 40, 61, 51); g.fillStyle = '#faf6ed'; g.fillRect(149, 125, 147, 65); g.fillRect(140, 151, 20, 45); g.fillRect(283, 151, 20, 45); g.fillStyle = '#c59c62'; g.fillRect(128, 195, 118, 8); g.fillRect(137, 203, 5, 27); g.fillRect(231, 203, 5, 27);
    return c.toDataURL('image/jpeg', .85).split(',')[1];
  }); await canvas.close();
  const captures = process.env.AIMMO_DS073C2_CAPTURE, measurements: object[] = [];
  if (captures) { mkdirSync(captures, { recursive: true }); writeFileSync(join(captures, 'photo-inventee.jpg'), Buffer.from(jpeg, 'base64')); }
  const external: string[] = [];
  for (const language of ['fr', 'en'] as const) for (const [variant, currency] of Object.entries(variants)) for (const [name, html] of Object.entries(currencyPageFixtures(language, currency, true))) for (const theme of ['light', 'dark']) {
    const page = await browser!.newPage({ viewport: { width: 390, height: 844 }, colorScheme: theme });
    try {
      await page.route('**/*', (route: any) => { const url = new URL(route.request().url()); if (url.origin !== 'https://site.example.test') { external.push(url.origin); return route.abort(); } return url.pathname.startsWith('/medias/') ? route.fulfill({ status: 200, contentType: 'image/jpeg', body: Buffer.from(jpeg, 'base64') }) : route.fulfill({ status: 200, contentType: 'text/html', body: html }); });
      await page.goto('https://site.example.test/page'); await page.waitForFunction(() => [...(globalThis as any).document.images].every((image: any) => image.complete));
      expect(await page.locator('select[name=devise]').inputValue()).toBe(currency?.code ?? 'EUR');
      if (captures && (variant === 'gbp' || (name === 'bien' && ['ancien', 'absent'].includes(variant)))) await page.screenshot({ path: join(captures, `${name}-${language}-${variant}-${theme}.jpg`), fullPage: true, animations: 'disabled' });
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        const overflow = await page.evaluate(() => (globalThis as any).document.documentElement.scrollWidth > (globalThis as any).innerWidth);
        expect(overflow, `${name} ${language} ${variant} ${theme} ${width}`).toBe(false); measurements.push({ name, language, variant, theme, width, overflow });
      }
      await page.setViewportSize({ width: 320, height: 844 }); await page.evaluate(() => { (globalThis as any).document.documentElement.style.fontSize = '200%'; });
      const overflow = await page.evaluate(() => (globalThis as any).document.documentElement.scrollWidth > (globalThis as any).innerWidth);
      const details = overflow ? await page.evaluate(() => [...(globalThis as any).document.body.querySelectorAll('*')].map((node: any) => { const rect = node.getBoundingClientRect(); return { tag: node.tagName, class: node.className?.baseVal ?? node.className, right: Math.round(rect.right * 100) / 100, scroll: node.scrollWidth, width: node.clientWidth }; }).filter((node: any) => node.right > 320.25 || node.scroll > node.width + 1).slice(0, 12)) : [];
      if (captures && overflow) await page.screenshot({ path: join(captures, 'defaut.jpg'), fullPage: true, animations: 'disabled' });
      expect(overflow, `${name} ${language} ${variant} ${theme} 200% ${JSON.stringify(details)}`).toBe(false); measurements.push({ name, language, variant, theme, width: 320, text: '200%', overflow });
      if (captures && variant === 'gbp') await page.screenshot({ path: join(captures, `${name}-${language}-${variant}-${theme}-zoom.jpg`), fullPage: true, animations: 'disabled' });
    } finally { await page.close(); }
  }
  expect(external).toEqual([]); if (captures) writeFileSync(join(captures, 'mesures.json'), JSON.stringify(measurements, null, 2));
  const page = await browser!.newPage();
  try {
    await page.route('**/*', (route: any) => { const code = new URL(route.request().url()).searchParams.get('devise'); return route.fulfill({ contentType: 'text/html', body: currencyPageFixtures('en', code === 'GBP' ? CURRENCY_GBP : undefined).liste }); });
    await page.goto('https://site.example.test/en/biens?commune=villebrune&page=2');
    await page.locator('select[name=devise]').selectOption('GBP'); await page.getByRole('button', { name: 'Apply', exact: true }).click();
    expect(page.url()).toBe('https://site.example.test/en/biens?commune=villebrune&page=2&devise=GBP');
    expect(await page.locator('.conversion').innerText()).toContain('180,000');
  } finally { await page.close(); }
}, 90_000);
