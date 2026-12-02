import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from 'vitest';
import { AGENT_APP_FILES } from '../src/agent-app.ts';

// Scénario Chromium DS003 existant, séparé des essais Node. Toutes les données sont inventées.
const KEY = 'k'.repeat(40);
type Answer = () => Promise<Response>;
const ok = (data: unknown): Answer => async () => Response.json({ ok: true, mode: 'essai', data });
const person = (i: number, first: string | null, last: string | null, lastContact: string | null) => ({ id: `p-${i}`, network_id: 'n1', first_name: first, last_name: last, language: 'fr', contact_status: 'active', last_contact_at: lastContact, created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z' });
const PEOPLE = [
  person(1, 'Élodie', 'Exemple', '2026-11-02T09:00:00.000Z'),
  person(2, 'Bruno', 'Inventé', null),
  person(3, 'Camille', 'Fictive', '2026-11-20T15:30:00.000Z'),
  person(4, null, null, '2026-10-01T08:00:00.000Z'),
  person(5, 'Aline', 'Modèle', null),
];
const DAY: Record<string, Answer> = {
  '/v1/plan-du-jour': ok({ agentId: 'a1', day: '2026-11-10', computedAt: '2026-11-10T06:30:00.000Z', hiddenSinceFrozen: 0, items: [] }),
  '/v1/contacts-chauds': ok({ slot: 'morning', contacts: [] }),
  '/v1/annonces': ok([]),
  '/v1/rendez-vous/jour': ok({ day: '2026-11-10', appointments: [] }),
  '/v1/alertes-agent': ok({ alerts: [], more: false }),
  '/v1/offres/a-tenir': ok({ fonds: [], financement: [], echeances: [] }),
  '/v1/apres-vente/journee': ok({}),
  '/v1/usage/matin': ok({ scope: 'agent', openedDays: 0, days: [] }),
};

/** Dans Chromium, là où Playwright et son navigateur sont installés : sinon l'essai se signale sauté. */
type Navigateur = { newPage(o?: object): Promise<any>; close(): Promise<void> };
async function lancer(): Promise<Navigateur | null> {
  try {
    const { chromium } = createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<Navigateur> } };
    return await chromium.launch();
  } catch {
    return null;
  }
}
const navigateur = await lancer();
afterAll(async () => {
  await navigateur?.close();
});

describe('DS003 · dans Chromium', () => {
  it.skipIf(navigateur === null)('les onglets tiennent sur un téléphone ; une ligne de client se touche en entier ; chercher au clavier filtre la liste', async () => {
    const answers: Record<string, Answer> = { ...DAY, '/v1/fiches': ok(PEOPLE) };
    const page = await navigateur!.newPage({ viewport: { width: 320, height: 640 } });
    try {
      await page.addInitScript((k: string) => (globalThis as any).localStorage.setItem('aimmo.cle', k), KEY);
      await page.route('**/*', async (route: any) => {
        const path = new URL(route.request().url()).pathname;
        const file = AGENT_APP_FILES[path];
        if (file !== undefined) return route.fulfill({ status: 200, contentType: path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : path.endsWith('/') ? 'text/html' : 'application/octet-stream', body: file });
        if (path === '/v1/moi') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: { role: 'agent', firstName: 'Alex' } }) });
        const answer = answers[path];
        if (!answer) return route.fulfill({ status: 503, contentType: 'application/json', body: '{"ok":false}' });
        return route.fulfill({ status: 200, contentType: 'application/json', body: await (await answer()).text() });
      });
      await page.goto('https://aimmo.example.test/app/');
      await page.waitForSelector('#accueil:not([hidden])');
      // Sur le plus petit téléphone, les cinq onglets tiennent, chacun à la taille du doigt, sans déborder.
      const tabs = await page.evaluate(() => [...(globalThis as any).document.querySelectorAll('#onglets button')].map((b: any) => { const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), clipped: b.scrollWidth > b.clientWidth + 1 }; }));
      expect(tabs).toHaveLength(5);
      for (const t of tabs) {
        expect(t.w).toBeGreaterThanOrEqual(48);
        expect(t.h).toBeGreaterThanOrEqual(48);
        expect(t.clipped).toBe(false);
      }
      await page.click('#clients-ouvrir');
      await page.waitForSelector('#clients-liste button.rangee');
      expect(await page.title()).toBe('Mes clients · AIMMO');
      const rows = await page.evaluate(() => [...(globalThis as any).document.querySelectorAll('#clients-liste > li')].map((li: any) => { const r = li.getBoundingClientRect(), b = li.querySelector('button').getBoundingClientRect(); return { height: Math.round(r.height), full: Math.round(b.width) >= Math.round(r.width) - 1 && Math.round(b.height) >= Math.round(r.height) - 1 }; }));
      expect(rows).toHaveLength(5);
      for (const row of rows) {
        expect(row.height).toBeLessThanOrEqual(72);
        expect(row.height).toBeGreaterThanOrEqual(48);
        expect(row.full).toBe(true);
      }
      expect(await page.evaluate(() => (globalThis as any).document.documentElement.scrollWidth > (globalThis as any).innerWidth)).toBe(false);
      // Le champ a son libellé ; taper filtre aussitôt.
      await page.getByLabel('Chercher par nom').fill('cam');
      await page.waitForFunction(() => (globalThis as any).document.querySelectorAll('#clients-liste > li').length === 1);
      expect(await page.evaluate(() => (globalThis as any).document.querySelector('#clients-liste strong').textContent)).toBe('Camille Fictive');
      // La ligne ouvre la fiche ; le titre de la page ne dit pas son nom ; « Retour » ramène à la liste filtrée.
      await page.click('#clients-liste button.rangee');
      await page.waitForSelector('#fiche:not([hidden])');
      expect(await page.title()).toBe('Fiche client · AIMMO');
      await page.click('#retour');
      await page.waitForSelector('#clients-liste button.rangee');
      expect(await page.evaluate(() => (globalThis as any).document.getElementById('clients-chercher').value)).toBe('cam');
    } finally {
      await page.close();
    }
  }, 60_000);
});
