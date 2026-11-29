import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterAll, describe, expect, it } from 'vitest';
import { TEXTE_ANGLAIS_SCRIPT } from '../app/texte-anglais.ts';
import { BUDGETS, budgetProblems, filledButtonProblems } from '../../core/src/design/audit.ts';
import { AGENT_APP_FILES } from '../src/agent-app.ts';
import { FakeElement, fakeDocument, pageIds, placeTool } from './fake-dom.ts';

// Tout est inventé.
const KEY = 'k'.repeat(40);
const HTML = AGENT_APP_FILES['/app/']!;
const JS = AGENT_APP_FILES['/app/app.js']!;
type Answer = () => Promise<Response>;
type Call = { method: string; url: string; body: unknown; headers?: Record<string, string> };
const ok = (data: unknown): Answer => async () => Response.json({ ok: true, mode: 'essai', data });
const no = (status: number, code: string, extra: Record<string, unknown> = {}): Answer => async () => Response.json({ ok: false, code, ...extra }, { status });
const IGNORE = {
  seq: 1, id: 'o1', amountEur: 205000, offeredEur: 205000, netSellerEur: 195000, conditions: ['pret'], conditionDetails: [{ kind: 'pret', amountEur: 150000, durationMonths: 240 }],
  daysLeft: 3, state: 'recue', counterProposals: 0, buyer: { firstName: 'Acheteur', lastName: '<b>Exemple</b>' }, validUntil: '2027-03-10', downPaymentEur: 70000, loanEur: 150000,
  next: 'transmettre', proposalId: null, file: null, history: [{ at: '2027-03-01T09:00:00.000Z', event: 'recue', amountEur: 205000 }],
};
const SCREEN = { source: { id: 'd1', title: 'Appartement de 62 m²', body: 'Texte validé de 62 m²' }, translation: null, languages: ['ur'], languageSeq: 1, canWrite: true, canValidate: false, publication: { version: 1, priceEur: 240000, mentions: 'Honoraires à la charge du vendeur.', currentEnglish: false } };
const TR = { id: 'tr1', draftId: 'd1', title: 'Apartment of 62 m²', body: 'A bright apartment of 62 m²', validated: null };
const READ = 'GET /v1/annonces/b1/anglais';
const BASE: Record<string, Answer> = {
  'GET /v1/moi': ok({ role: 'agent', firstName: 'Alex' }),
  'GET /v1/plan-du-jour': ok(null),
  'GET /v1/contacts-chauds': ok({ contacts: [] }),
  'GET /v1/annonces': ok([{ id: 'b1', reference: 'AV-1', city: 'Dijon', state: 'en_vente' }]),
};
const pdf = (type = 'application/pdf', size = 8) => ({ type, size, arrayBuffer: async () => new TextEncoder().encode('%PDF-1.7').buffer });

async function run(answers: Record<string, Answer>) {
  const { els, listeners, document } = fakeDocument(pageIds(HTML));
  const storage = new Map<string, string>([['aimmo.cle', KEY]]);
  const calls: Call[] = [];
  const table: Record<string, Answer> = { ...BASE, ...answers };
  const context: Record<string, unknown> = {
    document: { ...document, body: { appendChild() {}, removeChild() {} } },
    localStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v), removeItem: (k: string) => storage.delete(k) },
    fetch: (url: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) => {
      const method = init.method ?? 'GET';
      calls.push({ method, url, body: typeof init.body === 'string' ? JSON.parse(init.body) : (init.body ?? null), ...(init.headers ? { headers: init.headers } : {}) });
      const a = table[`${method} ${url}`];
      return a ? a() : Promise.reject(new TypeError('hors ligne'));
    },
    navigator: { serviceWorker: { register: () => Promise.resolve({}) } },
    crypto: globalThis.crypto,
    setTimeout,
  };
  runInNewContext(JS, context);
  listeners.DOMContentLoaded!();
  const settle = async () => {
    for (let i = 0; i < 16; i++) await new Promise((r) => setTimeout(r, 0));
  };
  await settle();
  const body = () => els['anglais-corps']!;
  const state = () => els['anglais-etat']!.textContent;
  const byText = (text: string) => body().all().find((e) => e.tagName === 'button' && e.textContent === text);
  const click = async (b: FakeElement | undefined) => {
    if (!b) throw new Error('bouton absent');
    b.listeners.click!({});
    await settle();
  };
  const input = (id: string) => body().all().find((e) => e.attributes.id === id)! as FakeElement & { value: string; files?: unknown[] };
  const open = async () => {
    await click(placeTool(els, 'Texte anglais'));
    const s = els.anglais!.children.filter((e) => e.tagName === 'script');
    expect(s.map((e) => e.attributes.src)).toEqual(['/app/texte-anglais.js']);
    runInNewContext(TEXTE_ANGLAIS_SCRIPT, context);
    s[0]!.listeners.load!({});
    await settle();
  };
  const buttons = () => body().all().filter((e) => e.tagName === 'button').map((e) => e.textContent);
  const posts = () => calls.filter((c) => c.method === 'POST');
  return { els, calls, table, body, state, byText, click, input, open, buttons, posts };
}


describe('DS073b1 · relecture explicite du texte anglais', () => {
  it('[R201] le module est chargé au geste et le budget de la coquille reste respecté', () => {
    expect(AGENT_APP_FILES['/app/texte-anglais.js']).toBe(TEXTE_ANGLAIS_SCRIPT);
    expect(budgetProblems({ html: HTML, css: AGENT_APP_FILES['/app/app.css']!, js: JS }, BUDGETS.application)).toEqual([]);
    expect(budgetProblems({ html: '', js: TEXTE_ANGLAIS_SCRIPT }, BUDGETS.page)).toEqual([]);
  });

  it('[R257, R258] déclaration sans perdre une autre langue, français visible, correction puis validation distincte', async () => {
    const t = await run({ [READ]: ok(SCREEN), 'POST /v1/annonces/langues': ok(['en', 'ur']), 'POST /v1/annonces/b1/anglais': ok(TR), 'POST /v1/annonces/traductions/tr1/validation': ok({ ...TR, validated: { at: '2027-03-01T10:00:00.000Z' } }) });
    await t.open();
    expect(t.posts()).toHaveLength(0);
    expect(t.body().textContent).toContain(SCREEN.source.body);
    expect(t.body().textContent).toContain(SCREEN.publication.mentions);
    t.input('anglais-parle').checked = true;
    t.table[READ] = ok({ ...SCREEN, languages: ['en', 'ur'], languageSeq: 2, canValidate: true });
    await t.click(t.byText('Enregistrer ma langue'));
    expect(t.posts()[0]).toMatchObject({ url: '/v1/annonces/langues', body: { languages: ['ur', 'en'], expectedSeq: 1 } });
    t.input('anglais-en-titre').value = TR.title; t.input('anglais-texte').value = TR.body;
    t.table[READ] = ok({ ...SCREEN, languages: ['en', 'ur'], languageSeq: 2, canValidate: true, translation: TR });
    await t.click(t.byText('Enregistrer le texte anglais'));
    expect(t.posts()[1]).toMatchObject({ body: { sourceId: 'd1', title: TR.title, body: TR.body } });
    expect(t.posts()).toHaveLength(2);
    await t.click(t.byText('Valider le texte relu'));
    expect(t.posts()).toHaveLength(2);
    expect(t.state()).toContain('Relisez');
    t.input('anglais-relu').checked = true;
    await t.click(t.byText('Valider le texte relu'));
    expect(t.posts()[2]).toMatchObject({ url: '/v1/annonces/traductions/tr1/validation', body: null });
  });

  it('[R16, R258] source périmée et panne sont explicites, sans prétendre que le texte est enregistré', async () => {
    const t = await run({ [READ]: ok({ ...SCREEN, languages: ['en'], canValidate: true }), 'POST /v1/annonces/b1/anglais': no(409, 'stale_listing') });
    await t.open();
    await t.click(t.byText('Enregistrer le texte anglais'));
    expect(t.state()).toContain('français a changé');
    t.table[READ] = () => Promise.reject(new TypeError('réseau'));
    await t.click(t.byText('Relire la situation'));
    expect(t.state()).toContain('Pas de réseau');
    expect(t.body().textContent).not.toContain(SCREEN.source.body);
  });


  it('[R258] un texte modifié dans le champ ne valide jamais une autre version déjà enregistrée', async () => {
    const t = await run({ [READ]: ok({ ...SCREEN, languages: ['en'], canValidate: true, translation: TR }) });
    await t.open();
    t.input('anglais-en-titre').value = 'A changed title';
    t.input('anglais-relu').checked = true;
    await t.click(t.byText('Valider le texte relu'));
    expect(t.posts()).toHaveLength(0);
    expect(t.state()).toContain('Enregistrez vos modifications');
  });

  it('[R16] la déconnexion efface le texte et une lecture tardive ne le réaffiche pas', async () => {
    const t = await run({ [READ]: ok(SCREEN) });
    await t.open();
    let answer: (response: Response) => void = () => {};
    t.table[READ] = () => new Promise((resolve) => { answer = resolve; });
    await t.click(t.byText('Relire la situation'));
    t.els.sortir!.listeners.click!({});
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(t.body().children).toEqual([]);
    answer(Response.json({ ok: true, data: SCREEN }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(t.body().children).toEqual([]);
    expect(t.state()).toBe('');
  });

});


// Chromium suit le parcours réel sur des données inventées, sans aucune ressource extérieure.
type Browser = { newPage(options?: object): Promise<any>; close(): Promise<void> };
async function launch(): Promise<Browser | null> {
  try { return await (createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<Browser> } }).chromium.launch(); }
  catch { return null; }
}
const browser = await launch();
afterAll(async () => { await browser?.close(); });
it.skipIf(browser === null)('[R201, R257, R258] DS073b1 · relecture dans Chromium à 320 pixels, texte agrandi et deux thèmes', async () => {
  const page = await browser!.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.addInitScript((key: string) => (globalThis as any).localStorage.setItem('aimmo.cle', key), KEY);
    await page.addInitScript(() => Object.defineProperty((globalThis as any).navigator, 'serviceWorker', { value: { register: () => Promise.resolve({}) } }));
    await page.route('**/*', async (route: any) => {
      const url = new URL(route.request().url());
      if (url.origin !== 'https://aimmo.example.test') return route.abort();
      const file = AGENT_APP_FILES[url.pathname];
      if (file !== undefined) return route.fulfill({ status: 200, contentType: url.pathname.endsWith('.js') ? 'text/javascript' : url.pathname.endsWith('.css') ? 'text/css' : 'text/html', body: file });
      const answer = url.pathname === '/v1/annonces/b1/anglais' ? ok({ ...SCREEN, languages: ['en', 'ur'], canValidate: true, translation: TR }) : BASE[`GET ${url.pathname}`];
      if (!answer) return route.fulfill({ status: 503, contentType: 'application/json', body: '{"ok":false}' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: await (await answer()).text() });
    });
    await page.goto('https://aimmo.example.test/app/');
    await page.waitForSelector('#biens button');
    await page.click('#biens button');
    await page.click('#un-bien-anglais');
    await page.waitForSelector('#anglais-relu');
    expect(await page.locator('#anglais-en-titre').inputValue()).toBe(TR.title);
    const rendered = await page.locator('#anglais').evaluate((node: any) => node.outerHTML);
    expect(filledButtonProblems(rendered)).toEqual([]);
    expect(rendered).not.toContain(' style=');
    expect(await page.locator('#anglais-corps').textContent()).toContain(SCREEN.publication.mentions);
    if (process.env.AIMMO_DS073B1_CAPTURE) {
      mkdirSync(dirname(process.env.AIMMO_DS073B1_CAPTURE), { recursive: true });
      await page.screenshot({ path: process.env.AIMMO_DS073B1_CAPTURE, fullPage: true, animations: 'disabled' });
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.screenshot({ path: process.env.AIMMO_DS073B1_CAPTURE.replace('.jpg', '-sombre.jpg'), fullPage: true, animations: 'disabled' });
    }
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => (globalThis as any).document.documentElement.scrollWidth > (globalThis as any).innerWidth), `largeur ${width}`).toBe(false);
    }
    await page.setViewportSize({ width: 320, height: 844 });
    await page.evaluate(() => { (globalThis as any).document.documentElement.style.fontSize = '200%'; });
    await page.waitForFunction(() => parseFloat((globalThis as any).getComputedStyle((globalThis as any).document.body).fontSize) >= 32);
    expect(await page.evaluate(() => (globalThis as any).document.documentElement.scrollWidth > (globalThis as any).innerWidth)).toBe(false);
    // Une réponse lente ne peut pas effacer une nouvelle saisie : les champs restent verrouillés jusqu'au résultat.
    await page.evaluate(() => { (globalThis as any).document.documentElement.style.fontSize = '100%'; });
    let release: () => void = () => {};
    const delayed = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/v1/annonces/b1/anglais', async (route: any) => {
      if (route.request().method() !== 'POST') return route.fallback();
      await delayed;
      return route.fulfill({ status: 503, contentType: 'application/json', body: '{"ok":false}' });
    });
    const draftTitle = 'A revised apartment of 62 m²';
    await page.locator('#anglais-en-titre').fill(draftTitle);
    await page.getByRole('button', { name: 'Enregistrer le texte anglais', exact: true }).click();
    await page.waitForFunction(() => (globalThis as any).document.getElementById('anglais-en-titre').disabled === true, null, { timeout: 1000 });
    const blocked = await page.locator('#anglais-en-titre').fill('A concurrent change', { timeout: 200 }).then(() => false, () => true);
    expect(blocked).toBe(true);
    release();
    await page.waitForFunction(() => (globalThis as any).document.getElementById('anglais-en-titre').disabled === false);
    expect(await page.locator('#anglais-en-titre').inputValue()).toBe(draftTitle);
    expect(await page.locator('#anglais-etat').textContent()).toContain('Rien n’est enregistré');
  } finally { await page.close(); }
});
