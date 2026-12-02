import { createContext, runInContext } from 'node:vm';
import { transformSync } from 'esbuild';
import { afterEach, describe, expect, it } from 'vitest';
import { AGENT_APP_FILES, AGENT_APP_SHELL } from '../src/agent-app.ts';
import { packNativeFiles } from '../../mobile/src/pack.ts';
import { createNativeSession } from '../../mobile/src/session.ts';
import { FakeElement, fakeDocument, pageIds, placeTool } from './fake-dom.ts';

const KEY = 'acces-invente-vente-' + 'k'.repeat(32);
const PLACES = ['b1', 'b2'].map((id, i) => ({ id, reference: 'REF-INVENTEE-' + (i + 1), city: 'Villebrune', state: null, kind: 'home', rooms: i + 2, dwelling: 'house' }));
const DRAFT = { id: 'draft-invente', title: 'Titre inventé du bien', body: 'Une pièce lumineuse.', sentences: [], validated: null };
const ok = (data: unknown) => Response.json({ ok: true, data });
const idle = async () => { for (let i = 0; i < 8; i++) await new Promise((yes) => setTimeout(yes, 0)); };
const deferred = () => { let resolve!: (value: Response) => void; const promise = new Promise<Response>((yes) => { resolve = yes; }); return { promise, resolve }; };
const originalServed = FakeElement.served;
afterEach(() => { FakeElement.served = originalServed; });

async function run(native: boolean, hash = '') {
  FakeElement.served = { ...originalServed }; delete FakeElement.served['/app/vente.js'];
  const files = native ? packNativeFiles(AGENT_APP_FILES, (source, options) => transformSync(source, options)) : AGENT_APP_FILES;
  const js = files[native ? 'app/app.js' : '/app/app.js']!;
  const html = files[native ? 'app/index.html' : '/app/']!;
  const { els, listeners, document } = fakeDocument(pageIds(html));
  const memory = new Map(native ? [] : [['aimmo.cle', KEY]]);
  let saved: { primary: string | null; management: string | null } = { primary: KEY, management: null };
  const auth = createNativeSession({ read: async () => ({ initialized: true, ...saved, launchId: 'lancement-invente-vente' }), write: async (next) => { saved = { ...next }; } });
  const calls: { method: string; path: string; body?: unknown; authorization: string }[] = [];
  const answers: Record<string, () => Response | Promise<Response>> = {};
  for (const id of ['b1', 'b2', 'bien_invente']) {
    answers['GET /v1/annonces/' + id + '/controle'] = () => ok({ complete: true, publishedPriceEur: id === 'b1' ? 220000 : 330000, items: [] });
    answers['GET /v1/annonces/' + id + '/brouillon'] = () => ok({ ...DRAFT, title: 'Annonce inventée ' + id });
    answers['GET /v1/annonces/' + id + '/publication'] = () => ok(null);
  }
  const context = createContext({
    document, location: { hash, origin: 'https://app.example.test', pathname: '/app/', replace: () => {} },
    localStorage: { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => { memory.set(key, value); }, removeItem: (key: string) => { memory.delete(key); } },
    AIMMO_NATIVE_SHELL: native, AIMMO_NATIVE_AUTH: auth, AIMMO_NATIVE_READY: auth.ready,
    fetch: async (path: string, init: { method?: string; headers: { authorization: string }; body?: string }) => {
      calls.push({ path, method: init.method || 'GET', authorization: init.headers.authorization, ...(init.body ? { body: JSON.parse(init.body) } : {}) });
      const answer = answers[(init.method || 'GET') + ' ' + path]; if (answer) return answer();
      if (path === '/v1/moi') return ok({ role: 'agent', firstName: 'Camille' });
      if (path === '/v1/annonces') return ok(PLACES);
      if (path === '/v1/plan-du-jour') return ok({ items: [] });
      return ok({});
    },
    navigator: { serviceWorker: { register: async () => ({}) } },
    history: { pushState: () => {}, replaceState: () => {} }, addEventListener: () => {},
    setTimeout: () => 0,
  });
  runInContext(js, context); listeners.DOMContentLoaded!(); await idle();
  const scripts = () => els.vente!.all().filter((node) => node.tagName === 'script' && node.attributes.src === '/app/vente.js');
  const load = async () => {
    const script = scripts().at(-1); expect(script, 'le geste doit charger le vrai module').toBeDefined();
    const source = files[native ? 'app/vente.js' : '/app/vente.js']; expect(source, 'le module doit être livré dans le catalogue').toBeTypeOf('string');
    runInContext(source!, context); script!.listeners.load!({}); await idle();
  };
  const click = async (node: FakeElement) => { node.listeners.click!({}); await idle(); };
  const open = async (at = 0) => { await click(placeTool(els, 'Mettre en vente', at)); };
  const body = () => els['vente-corps']!;
  const button = (label: string) => { const node = body().all().find((n) => n.tagName === 'button' && n.textContent === label); expect(node, label).toBeDefined(); return node!; };
  const field = (id: string) => { const node = body().all().find((n) => n.attributes.id === id); expect(node, id).toBeDefined(); return node!; };
  const controls = () => calls.filter((call) => /\/annonces\/[^/]+\/(controle|brouillon|publication)$/.test(call.path));
  return { els, calls, answers, context, scripts, load, click, open, body, button, field, controls, memory };
}

describe.each([false, true])('NAT07a · vente différée, natif=%s', (native) => {
  it('[R201, R16] garde toute la journée initiale puis charge le vrai module au clic avec le transport de session', async () => {
    const t = await run(native);
    expect(t.calls.map((call) => call.path)).toEqual(['/v1/moi', '/v1/plan-du-jour', '/v1/alertes-agent', '/v1/offres/a-tenir', '/v1/contacts-chauds', '/v1/annonces', '/v1/rendez-vous/jour', '/v1/apres-vente/journee', '/v1/usage/matin']);
    expect(t.scripts()).toHaveLength(0); expect(t.controls()).toEqual([]);
    await t.open(); expect(t.scripts()).toHaveLength(1); expect(t.controls()).toEqual([]);
    await t.load(); expect(t.body().textContent).toContain('Annonce inventée b1');
    expect(t.controls().map((call) => call.path)).toEqual(['/v1/annonces/b1/controle', '/v1/annonces/b1/brouillon', '/v1/annonces/b1/publication']);
    expect(t.calls.every((call) => call.authorization === 'Bearer ' + KEY)).toBe(true);
    expect(AGENT_APP_SHELL).not.toContain('/app/vente.js');
  });
  it('[R16, R201] le lien DS007 garde les identifiants avec underscore admis par le socle', async () => {
    const t = await run(native, '#vente/bien_invente/REF_INVENTEE'); await t.load();
    expect(t.controls().map((call) => call.path)).toEqual(['/v1/annonces/bien_invente/controle', '/v1/annonces/bien_invente/brouillon', '/v1/annonces/bien_invente/publication']);
    expect(t.body().textContent).toContain('Annonce inventée bien_invente');
  });
  it('[R201, R16] reprend une panne puis un module incomplet au prochain geste, sans lecture anticipée', async () => {
    const t = await run(native); await t.open();
    expect(t.scripts()).toHaveLength(1); t.scripts()[0]!.listeners.error!({}); await idle();
    expect(t.els['vente-etat']!.textContent).toContain('Pas de réseau');
    await t.open(); t.scripts().at(-1)!.listeners.load!({}); await idle();
    expect(t.els['vente-etat']!.textContent).toContain('Indisponible'); expect(t.controls()).toEqual([]);
    await t.open(); await t.load(); expect(t.body().textContent).toContain('Annonce inventée b1');
  });
  it('[R16, R201] le dernier bien demandé pendant le chargement gagne, avec un seul script', async () => {
    const t = await run(native); await t.open(0); await t.open(1);
    expect(t.scripts()).toHaveLength(1); await t.load();
    expect(t.controls().every((call) => call.path.includes('/b2/'))).toBe(true);
    expect(t.body().textContent).toContain('Annonce inventée b2'); expect(t.body().textContent).not.toContain('Annonce inventée b1');
  });
  it('[R16] une ancienne lecture du même module ne remplace jamais le dernier bien demandé', async () => {
    const t = await run(native), held = deferred();
    t.answers['GET /v1/annonces/b1/controle'] = () => held.promise;
    await t.open(); if (t.scripts().length) await t.load();
    await t.open(1); held.resolve(ok({ complete: true, publishedPriceEur: 220000, items: [] })); await idle();
    expect(t.body().textContent).toContain('Annonce inventée b2'); expect(t.body().textContent).not.toContain('Annonce inventée b1');
  });
  it('[R16] le lien DS007 charge le même module et la sortie pendant son chargement ne lance aucune lecture', async () => {
    const t = await run(native, '#vente/b1/REF-INVENTEE-1');
    expect(t.scripts()).toHaveLength(1); await t.click(t.els.sortir!); await t.load();
    expect(t.controls()).toEqual([]); expect(t.body().textContent).toBe(''); expect(t.els.vente!.hidden).toBe(true);
  });
  it('[R16] la sortie pendant une lecture retire le formulaire et une réponse tardive ne redessine rien', async () => {
    const t = await run(native), held = deferred(); t.answers['GET /v1/annonces/b1/controle'] = () => held.promise;
    await t.open(); await t.load(); await t.click(t.els.sortir!);
    held.resolve(ok({ complete: true, items: [] })); await idle();
    expect(t.body().textContent).toBe(''); expect(t.els.vente!.hidden).toBe(true);
  });
  it('[R16, R47] garde la correction pendant l’envoi, interdit le double envoi et conserve le texte sur refus de droits', async () => {
    const t = await run(native), held = deferred(); await t.open(); await t.load();
    await t.click(t.button('Corriger le texte')); t.field('vente-correction-texte').value = 'Texte inventé en cours.';
    t.answers['POST /v1/annonces/b1/correction'] = () => held.promise;
    const go = t.button('Enregistrer la correction'); await t.click(go); await t.open(1); await t.click(go);
    expect(t.field('vente-correction-texte').value).toBe('Texte inventé en cours.');
    expect(t.calls.filter((call) => call.method === 'POST')).toHaveLength(1);
    held.resolve(Response.json({ ok: false, code: 'role' }, { status: 403 })); await idle();
    expect(t.body().textContent).toContain('Ce bien n’est pas dans vos droits.'); expect(t.field('vente-correction-texte').value).toBe('Texte inventé en cours.');
  });
  it('[R16] une ancienne fiche ne libère pas l’envoi d’une nouvelle session et ne retrouve aucun accès au transport', async () => {
    const t = await run(native), child: Record<string, any>[] = [];
    await t.open(); await t.load();
    // Double explicite du contrat enfant : son écriture se termine après la sortie et la reconnexion.
    t.context.AIMMO_FICHE_BIEN = (tools: Record<string, any>) => { child.push(tools); return { open: async () => true }; };
    await t.click(t.button('Remplir la fiche du bien'));
    const script = t.body().all().find((node) => node.tagName === 'script' && node.attributes.src === '/app/fiche-bien.js');
    expect(script).toBeDefined(); script!.listeners.load!({}); await idle();
    expect(child).toHaveLength(1); child[0]!.sending(true);
    await t.click(t.els.sortir!);
    t.els.cle!.value = KEY; t.els['form-connexion']!.listeners.submit!({ preventDefault: () => {} }); await idle();
    await t.open(); await t.click(t.button('Corriger le texte'));
    const held = deferred(); t.answers['POST /v1/annonces/b1/correction'] = () => held.promise;
    await t.click(t.button('Enregistrer la correction'));
    expect(child[0]!.current()).toBeNull();
    const before = t.calls.length;
    expect(await child[0]!.send('/v1/annonces/b1/fiche', 'GET')).toEqual({ gone: true });
    expect(t.calls).toHaveLength(before);
    child[0]!.sending(false); await t.open(1);
    expect(t.body().textContent).toContain('Envoi…');
    expect(t.controls().some((call) => call.path.includes('/b2/'))).toBe(false);
    held.resolve(Response.json({ ok: false, code: 'role' }, { status: 403 })); await idle();
  });
  it('[R16] une ancienne armoire ne peut plus lire ni écrire après sortie et reconnexion avec un autre accès', async () => {
    const t = await run(native), child: Record<string, any>[] = [];
    const route = '/v1/trousseaux/biens/b1'; t.answers['GET ' + route] = () => ok([]);
    await t.open(); await t.load(); await t.click(t.button('Ouvrir l’armoire'));
    // La vraie fabrique enfant est exécutée ; seuls les outils reçus sont capturés à sa frontière.
    const source = AGENT_APP_FILES['/app/armoire.js']; expect(source).toBeTypeOf('string');
    runInContext(source!, t.context);
    const make = t.context.AIMMO_ARMOIRE as (tools: Record<string, any>) => unknown;
    t.context.AIMMO_ARMOIRE = (tools: Record<string, any>) => { child.push(tools); return make(tools); };
    const script = t.body().all().find((node) => node.tagName === 'script' && node.attributes.src === '/app/armoire.js');
    expect(script).toBeDefined(); script!.listeners.load!({}); await idle(); expect(child).toHaveLength(1);
    const old = child[0]!;
    await t.click(t.els.sortir!);
    const nextKey = 'autre-acces-invente-vente-' + 'm'.repeat(32);
    t.els.cle!.value = nextKey; t.els['form-connexion']!.listeners.submit!({ preventDefault: () => {} }); await idle();
    await t.open(); await t.click(t.button('Ouvrir l’armoire')); expect(child).toHaveLength(2);
    const before = t.calls.length;
    const results = await Promise.all([old.send(route, 'GET'), old.send(route, 'POST', { label: 'Entrée inventée' })]);
    expect(results).toEqual([{ gone: true }, { gone: true }]); expect(t.calls).toHaveLength(before);
    expect(await child[1]!.send(route, 'GET')).toMatchObject({ ok: true });
    expect(t.calls.at(-1)).toMatchObject({ path: route, method: 'GET', authorization: 'Bearer ' + nextKey });
  });
  it('[R16, R47] une correction répondue après sortie ne recharge ni ne montre l’ancien bien', async () => {
    const t = await run(native), held = deferred(); await t.open(); await t.load();
    await t.click(t.button('Corriger le texte')); t.answers['POST /v1/annonces/b1/correction'] = () => held.promise;
    await t.click(t.button('Enregistrer la correction')); const before = t.controls().length;
    await t.click(t.els.sortir!); held.resolve(ok({ id: 'nouveau-brouillon-invente' })); await idle();
    expect(t.controls()).toHaveLength(before); expect(t.body().textContent).toBe(''); expect(t.els.vente!.hidden).toBe(true);
    expect(t.memory.has('aimmo.brouillons')).toBe(false);
  });
});
