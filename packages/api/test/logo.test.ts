import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { DESIGN_CSS, DESIGN_ICON_SVG as ICON_SVG, LOGO_SVG, PRINT_DESIGN_CSS, renderPublicPage } from '@aimmo/core';
import { AGENT_APP_FILES } from '../src/agent-app.ts';
import { screens } from './ecrans.ts';

describe('DS016 · la signature dessinée d’AIMMO', () => {
  it('[R201] le logotype est accessible et autonome, sans police ni ressource extérieure', () => {
    expect(LOGO_SVG).toContain('role="img"');
    expect(LOGO_SVG).toContain('aria-label="AIMMO"');
    expect(LOGO_SVG).toContain('fill="currentColor"');
    expect(LOGO_SVG).toMatch(/<path /);
    expect(LOGO_SVG).not.toMatch(/<text|<image|<script|<style|href=|\son\w+=|<foreignObject/);
    expect(Buffer.byteLength(LOGO_SVG)).toBeLessThan(1800);
  });

  it('[R201] chaque surface, y compris le papier, porte le même dessin', async () => {
    for (const screen of await screens()) expect(screen.html, screen.name).toContain(LOGO_SVG);
    expect(renderPublicPage({ title: 'Votre espace', body: '<p>Votre vente</p>' })).toContain(LOGO_SVG);
    expect(DESIGN_CSS).toContain('.logo{');
    expect(PRINT_DESIGN_CSS).toContain('.logo{');
  });

  it('[R201] le monogramme de l’icône est celui du logo et le manifeste le distribue', () => {
    const symbol = /data-monogram="passage"[^>]*d="([^"]+)"/.exec(LOGO_SVG)?.[1];
    expect(symbol).toBeTruthy();
    expect(ICON_SVG).toContain(`d="${symbol}"`);
    expect(ICON_SVG).not.toMatch(/<text|<image|href=/);
    expect(AGENT_APP_FILES['/app/icon.svg']).toBe(ICON_SVG);
    expect(AGENT_APP_FILES['/app/manifest.webmanifest']).toContain('/app/icon.svg');
  });

  it('[R201] le dessin reste visible à 16 px et dans un en-tête de 320 px avec texte doublé, en clair et sombre', async (ctx) => {
    let browser;
    try {
      const { chromium } = createRequire(import.meta.url)('playwright');
      browser = await chromium.launch();
    } catch {
      ctx.skip();
      return;
    }
    try {
      for (const theme of ['light', 'dark'] as const) {
        const page = await browser.newPage({ viewport: { width: 320, height: 844 }, colorScheme: theme });
        try {
          await page.setContent(`<html lang="fr"><head><style>${DESIGN_CSS}</style></head><body><header><h1 class="marque">${LOGO_SVG}</h1></header>${ICON_SVG}</body></html>`);
          await page.evaluate(() => {
            const d = (globalThis as any).document;
            d.documentElement.style.fontSize = '200%';
            const icon = d.querySelector('body>svg')!;
            icon.setAttribute('width', '16');
            icon.setAttribute('height', '16');
          });
          expect(await page.getByRole('img', { name: 'AIMMO', exact: true }).count()).toBe(2);
          const sizes = await page.evaluate(() => [...(globalThis as any).document.querySelectorAll('svg')].map((svg: any) => {
            const r = svg.getBoundingClientRect();
            return { width: r.width, height: r.height, right: r.right, paths: [...svg.querySelectorAll('path')].every((p: any) => p.getBoundingClientRect().height > 0) };
          }));
          expect(sizes[0]!.right).toBeLessThanOrEqual(320);
          expect(sizes[0]!.height).toBeGreaterThan(20);
          expect(sizes[1]).toMatchObject({ width: 16, height: 16, paths: true });
        } finally {
          await page.close();
        }
      }
    } finally {
      await browser.close();
    }
  });
});
