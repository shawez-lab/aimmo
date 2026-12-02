import { createContext, runInContext } from 'node:vm';
import { transformSync } from 'esbuild';
import { afterEach, describe, expect, it } from 'vitest';
import { AGENT_APP_FILES, AGENT_APP_SHELL, handleAgentApp } from '../src/agent-app.ts';
import { packNativeFiles } from '../../mobile/src/pack.ts';
import { createNativeSession } from '../../mobile/src/session.ts';
import { FakeElement, fakeDocument, pageIds } from './fake-dom.ts';

const KEY = 'acces-chiffres-invente-' + 'k'.repeat(32);
const FIGURES = {
  contacts: { value: 1, lines: [{ personId: 'p1', at: '2027-03-31T22:30:00.000Z' }] },
  appointments: { value: 1, lines: [{ kind: 'estimation', at: '2027-03-31T22:30:00.000Z' }] },
  mandates: { value: 0, lines: [] }, sales: { value: 1, lines: [{ signedOn: '2027-03-31' }] },
  upcomingFees: { value: 1234567, lines: [{ status: 'due', amountCents: 1234567 }] },
};
const ok = (data: unknown) => Response.json({ ok: true, data });
const idle = async () => { for (let i = 0; i < 8; i++) await new Promise((yes) => setTimeout(yes, 0)); };
const hold = () => { let resolve!: (value: Response) => void; const promise = new Promise<Response>((yes) => { resolve = yes; }); return { promise, resolve }; };
const served = FakeElement.served;
afterEach(() => { FakeElement.served = served; });

async function run(native: boolean, hash = '') {
  FakeElement.served = { ...served }; delete FakeElement.served['/app/chiffres.js'];
  const files = native ? packNativeFiles(AGENT_APP_FILES, (source, options) => transformSync(source, options)) : AGENT_APP_FILES;
  const { els, listeners, document } = fakeDocument(pageIds(files[native ? 'app/index.html' : '/app/']!));
  const memory = new Map(native ? [] : [['aimmo.cle', KEY]]);
  let saved: { primary: string | null; management: string | null } = { primary: KEY, management: null };
  const auth = createNativeSession({ read: async () => ({ initialized: true, ...saved, launchId: 'lancement-chiffres-invente' }), write: async (next) => { saved = { ...next }; } });
  const calls: { path: string; method: string; authorization: string; body?: unknown }[] = [];
  const answers: Record<string, () => Response | Promise<Response>> = { 'GET /v1/pilotage/mes-chiffres': () => ok(FIGURES), 'GET /v1/finances/rapports': () => ok([]) };
  const events: Record<string, (event: any) => void> = {};
  class Clock extends Date { constructor(value?: string | number) { super(value === undefined ? '2027-03-31T22:30:00.000Z' : value); } }
  const context = createContext({ document, crypto, Date: Clock, location: { hash, origin: 'https://app.example.test', pathname: '/app/', replace: () => {} },
    localStorage: { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => { memory.set(key, value); }, removeItem: (key: string) => { memory.delete(key); } },
    AIMMO_NATIVE_SHELL: native, AIMMO_NATIVE_AUTH: auth, AIMMO_NATIVE_READY: auth.ready,
    fetch: async (path: string, init: { method?: string; headers: { authorization: string }; body?: string }) => {
      const method = init.method || 'GET';
      calls.push({ path, method, authorization: init.headers.authorization, ...(init.body ? { body: JSON.parse(init.body) } : {}) });
      const answer = answers[method + ' ' + path] || answers[method + ' ' + path.split('?')[0]]; if (answer) return answer();
      if (path === '/v1/moi') return ok({ role: 'agent', firstName: 'Camille' });
      if (path === '/v1/annonces') return ok([]); if (path === '/v1/plan-du-jour') return ok({ items: [] }); return ok({});
    }, navigator: { serviceWorker: { register: async () => ({}) } }, history: { pushState: () => {}, replaceState: () => {} }, addEventListener: (name: string, action: (event: any) => void) => { events[name] = action; }, setTimeout: () => 0,
  });
  runInContext(files[native ? 'app/app.js' : '/app/app.js']!, context); listeners.DOMContentLoaded!(); await idle();
  const scripts = (src = '/app/chiffres.js') => Object.values(els).flatMap((node) => node.all()).filter((node) => node.tagName === 'script' && node.attributes.src === src);
  const load = async (src = '/app/chiffres.js') => { const script = scripts(src).at(-1); expect(script, 'module au geste').toBeDefined(); const source = files[native ? src.slice(1) : src]; expect(source).toBeTypeOf('string'); runInContext(source!, context); script!.listeners.load!({}); await idle(); };
  const click = async (node: FakeElement) => { expect(node).toBeDefined(); node.listeners.click!({}); await idle(); };
  const body = () => els['chiffres-corps']!;
  const button = (label: string) => { const node = body().all().find((n) => n.tagName === 'button' && n.textContent === label); expect(node, label).toBeDefined(); return node!; };
  const open = () => click(els['chiffres-ouvrir']!);
  const reads = () => calls.filter((c) => c.path.startsWith('/v1/pilotage/mes-chiffres'));
  const posts = () => calls.filter((c) => c.method === 'POST');
  const reports = () => calls.filter((c) => c.path.startsWith('/v1/finances/rapports'));
  const openReports = () => click(button('Mes rapports sur mesure'));
  const loginOther = async () => { await click(els.sortir!); const key = 'autre-acces-chiffres-invente-' + 'm'.repeat(32); els.cle!.value = key; els['form-connexion']!.listeners.submit!({ preventDefault: () => {} }); await idle(); return key; };
  return { els, context, events, calls, answers, scripts, load, click, open, body, button, reads, posts, reports, openReports, loginOther };
}

describe.each([false, true])('NAT07d · Chiffres différés, natif=%s', (native) => {
  it('[R201, R68] livre le module sans le demander ni lire de chiffres au premier tableau de bord', async () => {
    const t = await run(native); expect(t.scripts()).toHaveLength(0); expect(t.reads()).toEqual([]); expect(t.posts()).toEqual([]);
    expect(AGENT_APP_SHELL).not.toContain('/app/chiffres.js');
    expect(AGENT_APP_FILES['/app/app.js']).not.toContain('function renderChiffres(');
    const response = handleAgentApp(new Request('https://x.test/app/chiffres.js'))!; expect(response.status).toBe(200);
    await t.open(); expect(t.scripts()).toHaveLength(1); expect(t.reads()).toEqual([]); await t.load(); expect(t.reads()).toHaveLength(1);
  });

  it('[R201] panne de script et module incomplet se reprennent au geste sans API anticipée', async () => {
    const t = await run(native); await t.open(); expect(t.scripts()).toHaveLength(1); t.scripts()[0]!.listeners.error!({}); await idle(); expect(t.els['chiffres-etat']!.textContent).toContain('Pas de réseau');
    await t.open(); t.scripts().at(-1)!.listeners.load!({}); await idle(); expect(t.els['chiffres-etat']!.textContent).toContain('Indisponible'); expect(t.reads()).toEqual([]);
    await t.open(); await t.load(); expect(t.body().textContent).toContain('Honoraires à venir');
  });

  it('[R16] le dernier choix pendant le chargement ouvre une seule lecture et garde la période de Paris', async () => {
    const t = await run(native); await t.open(); await t.click(t.els['chiffres-precedent']!); expect(t.scripts()).toHaveLength(1); expect(t.reads()).toEqual([]); await t.load();
    expect(t.reads().map((c) => c.path)).toEqual(['/v1/pilotage/mes-chiffres?du=2027-03-01&au=2027-03-31']);
    expect(t.els['chiffres-precedent']!.attributes['aria-pressed']).toBe('true');
    await t.click(t.els['chiffres-mois']!); expect(t.reads().at(-1)!.path).toBe('/v1/pilotage/mes-chiffres?du=2027-04-01&au=2027-04-01');
    await t.click(t.els['chiffres-annee']!); expect(t.reads().at(-1)!.path).toBe('/v1/pilotage/mes-chiffres?du=2026-04-02&au=2027-04-01');
    expect(t.els['chiffres-etat']!.textContent).toBe('Du 02/04/2026 au 01/04/2027.');
  });

  it('[R68, R69] garde lignes, montants, textes et lien d’une fiche sans requête d’écriture', async () => {
    const t = await run(native); await t.open(); await t.load(); const text = t.body().textContent;
    expect(text).toContain('Contact reçu'); expect(text).toContain('Rendez-vous d’estimation'); expect(text).toContain('Aucune ligne sur la période.'); expect(text).toContain('12 345,67 €'); expect(text).toContain('due, acte signé');
    expect(t.body().all().filter((n) => n.tagName === 'details')).toHaveLength(5); expect(t.posts()).toEqual([]); expect(t.reports()).toEqual([]);
    const before = t.calls.length; await t.click(t.button('Voir la fiche')); expect(t.calls.slice(before).some((c) => c.path === '/v1/fiches/p1/resume')).toBe(true);
  });

  it('[R16] un lien DS007 utilise le chargeur et une sortie pendant chargement interdit toute lecture', async () => {
    const t = await run(native, '#chiffres'); expect(t.scripts()).toHaveLength(1); await t.click(t.els.sortir!); await t.load(); expect(t.reads()).toEqual([]); expect(t.body().textContent).toBe(''); expect(t.els.chiffres!.hidden).toBe(true);
  });

  it('[R16] une réponse après sortie ne dessine aucun chiffre ni état', async () => {
    const t = await run(native), held = hold(); t.answers['GET /v1/pilotage/mes-chiffres'] = () => held.promise; await t.open(); await t.load(); await t.click(t.els.sortir!); held.resolve(ok(FIGURES)); await idle(); expect(t.body().textContent).toBe(''); expect(t.els['chiffres-etat']!.textContent).toBe('');
  });

  it('[R16] la dernière génération gagne aussi pour deux lectures de la même période', async () => {
    const t = await run(native), held = hold(); let first = true;
    t.answers['GET /v1/pilotage/mes-chiffres'] = () => first ? (first = false, held.promise) : ok({ ...FIGURES, contacts: { value: 7, lines: [] } });
    await t.open(); await t.load(); await t.click(t.els['chiffres-mois']!); held.resolve(ok(FIGURES)); await idle();
    expect(t.body().all().find((n) => n.className === 'valeur')!.textContent).toBe('7');
  });

  it('[R16] un ancien lien de ligne ne peut pas emprunter la nouvelle connexion', async () => {
    const t = await run(native); await t.open(); await t.load(); const old = t.button('Voir la fiche'); const nextKey = await t.loginOther(); await t.open(); const before = t.calls.length; await t.click(old); expect(t.calls).toHaveLength(before);
    await t.click(t.button('Voir la fiche')); expect(t.calls.slice(before).some((c) => c.path === '/v1/fiches/p1/resume' && c.authorization === 'Bearer ' + nextKey)).toBe(true);
  });

  it('[R16] hors ligne et refus restent visibles et Journée efface le corps', async () => {
    const t = await run(native); t.answers['GET /v1/pilotage/mes-chiffres'] = () => Promise.reject(Error('hors réseau inventé')); await t.open(); await t.load(); expect(t.els['chiffres-etat']!.textContent).toBe('Pas de réseau.Réessayer');
    t.answers['GET /v1/pilotage/mes-chiffres'] = () => Response.json({ ok: false, code: 'role' }, { status: 403 }); await t.click(t.els['chiffres-mois']!); expect(t.els['chiffres-etat']!.textContent).toBe('Indisponible pour le moment.Réessayer'); expect(t.body().textContent).toBe('');
    await t.click(t.els['journee-ouvrir']!); expect(t.els.accueil!.hidden).toBe(false); expect(t.body().textContent).toBe('');
  });

  it('[R16] un ancien bouton Réessayer ne relit rien sous une nouvelle connexion', async () => {
    const t = await run(native); t.answers['GET /v1/pilotage/mes-chiffres'] = () => Promise.reject(Error('hors réseau inventé')); await t.open(); await t.load();
    const old = t.els['chiffres-etat']!.all().find((node) => node.tagName === 'button' && node.textContent === 'Réessayer')!;
    await t.loginOther(); t.answers['GET /v1/pilotage/mes-chiffres'] = () => ok(FIGURES); await t.open(); const before = t.calls.length; await t.click(old); expect(t.calls).toHaveLength(before);
  });

  it('[R16, R68] les rapports enfants restent au geste, sans POST implicite, et les anciens boutons ne font plus rien', async () => {
    const t = await run(native); await t.open(); await t.load(); expect(t.reports()).toEqual([]); await t.openReports(); expect(t.reports()).toEqual([]); await t.load('/app/rapports-agent.js'); expect(t.reports()).toHaveLength(1); expect(t.posts()).toEqual([]);
    const old = t.button('Lire le rapport'); await t.click(t.els['chiffres-mois']!); await t.openReports(); expect(t.reports()).toHaveLength(2); const before = t.calls.length; await t.click(old); expect(t.calls).toHaveLength(before);
    await t.click(t.button('Lire le rapport')); expect(t.posts()).toHaveLength(1); expect(t.posts()[0]!.path).toBe('/v1/finances/rapports/lecture');
  });

  it('[R16] un ancien bouton ou chargement de rapports ne lit rien après une sortie', async () => {
    const t = await run(native); await t.open(); await t.load(); const old = t.button('Mes rapports sur mesure'); await t.openReports(); expect(t.scripts('/app/rapports-agent.js')).toHaveLength(1); await t.click(t.els.sortir!); await t.load('/app/rapports-agent.js'); const before = t.calls.length; await t.click(old); expect(t.calls).toHaveLength(before); expect(t.reports()).toEqual([]); expect(t.body().textContent).toBe('');
  });

  it('[R16] une réponse ancienne de rapport ne dessine pas dans la nouvelle lecture', async () => {
    const t = await run(native), held = hold(); await t.open(); await t.load(); await t.openReports(); await t.load('/app/rapports-agent.js'); t.answers['POST /v1/finances/rapports/lecture'] = () => held.promise; await t.click(t.button('Lire le rapport'));
    await t.click(t.els['chiffres-mois']!); await t.openReports(); const before = t.body().textContent; held.resolve(ok({ scope: 'agent', agentId: 'agent_invente', from: '2026-05-01', to: '2027-04-01', definition: { measures: ['contacts', 'mandats'], grouping: 'mois' }, cells: [] })); await idle(); expect(t.body().textContent).toBe(before);
  });
});
