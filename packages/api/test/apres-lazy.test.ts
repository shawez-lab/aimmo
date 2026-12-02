import { createContext, runInContext } from 'node:vm';
import { transformSync } from 'esbuild';
import { afterEach, describe, expect, it } from 'vitest';
import { AGENT_APP_FILES, AGENT_APP_SHELL } from '../src/agent-app.ts';
import { packNativeFiles } from '../../mobile/src/pack.ts';
import { createNativeSession } from '../../mobile/src/session.ts';
import { FakeElement, fakeDocument, pageIds } from './fake-dom.ts';
const KEY = 'acces-ventes-conclues-invente-' + 'k'.repeat(32);
const FILES = ['f1', 'f_2'].map((fileId, i) => ({ fileId, reference: 'REF-INVENTEE-' + i, city: 'Villebrune', closedOn: '2027-06-10', clients: [{ personId: i ? 'p_2' : 'p1', side: 'vendeur', firstName: i ? 'Alex' : 'Camille', thankYou: { draft: 'Message inventé à relire.', calledAt: null, decision: null, sendStatus: null }, review: { status: 'sent' }, reminders: [{ year: 1, status: 'sent' }], satisfaction: null }] }));
const DAY = { remercier: [{ firstName: 'Camille', side: 'vendeur', reference: 'REF-INVENTEE-0' }], recommandations: [{ referralId: 'r1', firstName: 'Alex', dueAt: '2027-06-12T09:00:00.000Z' }], taches: [{ kind: 'lien_avis', reference: 'REF-INVENTEE-0' }] };
const ok = (data: unknown) => Response.json({ ok: true, data });
const idle = async () => { for (let i = 0; i < 8; i++) await new Promise((yes) => setTimeout(yes, 0)); };
const hold = () => { let resolve!: (value: Response) => void; const promise = new Promise<Response>((yes) => { resolve = yes; }); return { promise, resolve }; };
const served = FakeElement.served;
afterEach(() => { FakeElement.served = served; });
async function run(native: boolean, hash = '') {
  FakeElement.served = { ...served }; delete FakeElement.served['/app/apres.js'];
  const files = native ? packNativeFiles(AGENT_APP_FILES, (source, options) => transformSync(source, options)) : AGENT_APP_FILES;
  const { els, listeners, document } = fakeDocument(pageIds(files[native ? 'app/index.html' : '/app/']!));
  const memory = new Map(native ? [] : [['aimmo.cle', KEY]]);
  let saved: { primary: string | null; management: string | null } = { primary: KEY, management: null };
  const auth = createNativeSession({ read: async () => ({ initialized: true, ...saved, launchId: 'lancement-apres-invente' }), write: async (next) => { saved = { ...next }; } });
  const calls: { path: string; method: string; authorization: string; body?: unknown }[] = [];
  const answers: Record<string, () => Response | Promise<Response>> = { 'GET /v1/apres-vente/dossiers': () => ok(FILES) };
  const context = createContext({ document, crypto, location: { hash, origin: 'https://app.example.test', pathname: '/app/', replace: () => {} },
    localStorage: { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => { memory.set(key, value); }, removeItem: (key: string) => { memory.delete(key); } },
    AIMMO_NATIVE_SHELL: native, AIMMO_NATIVE_AUTH: auth, AIMMO_NATIVE_READY: auth.ready,
    fetch: async (path: string, init: { method?: string; headers: { authorization: string }; body?: string }) => {
      calls.push({ path, method: init.method || 'GET', authorization: init.headers.authorization, ...(init.body ? { body: JSON.parse(init.body) } : {}) });
      const answer = answers[(init.method || 'GET') + ' ' + path]; if (answer) return answer();
      if (path === '/v1/moi') return ok({ role: 'agent', firstName: 'Camille' });
      if (path === '/v1/apres-vente/journee') return ok(DAY);
      if (path === '/v1/annonces') return ok([]); if (path === '/v1/plan-du-jour') return ok({ items: [] }); return ok({});
    }, navigator: { serviceWorker: { register: async () => ({}) } }, history: { pushState: () => {}, replaceState: () => {} }, addEventListener: () => {}, setTimeout: () => 0,
  });
  runInContext(files[native ? 'app/app.js' : '/app/app.js']!, context); listeners.DOMContentLoaded!(); await idle();
  const scripts = () => els.apres!.all().filter((node) => node.tagName === 'script' && node.attributes.src === '/app/apres.js');
  const load = async () => { const script = scripts().at(-1); expect(script, 'module chargé au geste').toBeDefined(); const source = files[native ? 'app/apres.js' : '/app/apres.js']; expect(source).toBeTypeOf('string'); runInContext(source!, context); script!.listeners.load!({}); await idle(); };
  const click = async (node: FakeElement) => { node.listeners.click!({}); await idle(); };
  const open = () => click(els['apres-ouvrir']!);
  const body = () => els['apres-corps']!;
  const button = (label: string, at = 0) => { const node = body().all().filter((n) => n.tagName === 'button' && n.textContent === label)[at]; expect(node, label).toBeDefined(); return node!; };
  const field = () => { const node = body().all().find((n) => n.attributes.id === 'lien-avis'); expect(node).toBeDefined(); return node!; };
  const reads = () => calls.filter((c) => c.path === '/v1/apres-vente/dossiers');
  const posts = () => calls.filter((c) => c.method === 'POST');
  const loginOther = async () => { await click(els.sortir!); const key = 'autre-acces-apres-invente-' + 'm'.repeat(32); els.cle!.value = key; els['form-connexion']!.listeners.submit!({ preventDefault: () => {} }); await idle(); return key; };
  return { els, context, calls, answers, scripts, load, click, open, body, button, field, reads, posts, loginOther };
}
describe.each([false, true])('NAT07c · ventes conclues différées, natif=%s', (native) => {
  it('[R201, R16] garde appels, recommandations et tâches de journée sans module, puis charge au geste', async () => {
    const t = await run(native); expect(t.calls.map((c) => c.path)).toEqual(['/v1/moi', '/v1/plan-du-jour', '/v1/alertes-agent', '/v1/offres/a-tenir', '/v1/contacts-chauds', '/v1/annonces', '/v1/rendez-vous/jour', '/v1/apres-vente/journee', '/v1/usage/matin']);
    expect(t.els['apres-jour']!.textContent).toContain('Appeler pour remercier : Vendeur · Camille'); expect(t.els['apres-jour']!.textContent).toContain('Appeler Alex, recommandé par un client'); expect(t.els['apres-jour']!.textContent).toContain('Réglez le lien de votre fiche Google');
    await t.click(t.els['apres-jour']!.all().find((n) => n.tagName === 'button' && n.textContent === 'Appel fait')!); expect(t.posts()).toEqual([{ path: '/v1/apres-vente/appels/r1/fait', method: 'POST', authorization: 'Bearer ' + KEY }]); expect(t.scripts()).toHaveLength(0);
    await t.open(); expect(t.scripts()).toHaveLength(1); expect(t.reads()).toEqual([]); await t.load(); expect(t.body().textContent).toContain('Vendeur · Camille'); expect(AGENT_APP_SHELL).not.toContain('/app/apres.js'); expect(AGENT_APP_SHELL).toContain('/app/hors-ligne.js');
  });
  it('[R201] une panne ou un script incomplet reste visible et reprend au prochain geste', async () => {
    const t = await run(native); await t.open(); expect(t.scripts()).toHaveLength(1); t.scripts()[0]!.listeners.error!({}); await idle(); expect(t.els['apres-etat']!.textContent).toContain('Pas de réseau');
    await t.open(); t.scripts().at(-1)!.listeners.load!({}); await idle(); expect(t.els['apres-etat']!.textContent).toContain('Indisponible'); expect(t.reads()).toEqual([]); await t.open(); await t.load(); expect(t.body().textContent).toContain('Vendeur · Camille');
  });
  it('[R16] le dernier geste pendant le chargement ouvre une seule lecture', async () => {
    const t = await run(native); await t.open(); await t.open(); expect(t.scripts()).toHaveLength(1); await t.load(); expect(t.reads()).toHaveLength(1);
  });
  it('[R16] la dernière lecture gagne même si le dossier porte le même identifiant', async () => {
    const t = await run(native), held = hold(); let first = true;
    t.answers['GET /v1/apres-vente/dossiers'] = () => { if (first) { first = false; return held.promise; } return ok([{ ...FILES[0], reference: 'REF-NOUVELLE-INVENTEE' }]); };
    await t.open(); if (t.scripts().length) await t.load(); await t.open(); held.resolve(ok(FILES)); await idle(); expect(t.body().textContent).toContain('REF-NOUVELLE-INVENTEE'); expect(t.body().textContent).not.toContain('REF-INVENTEE-0');
  });
  it('[R16] le lien DS007 utilise le même module et une sortie en chargement ne lit rien', async () => {
    const t = await run(native, '#apres'); expect(t.scripts()).toHaveLength(1); await t.click(t.els.sortir!); await t.load(); expect(t.reads()).toEqual([]); expect(t.body().textContent).toBe(''); expect(t.els.apres!.hidden).toBe(true);
  });
  it('[R16] une réponse de lecture après sortie ne montre aucun ancien dossier', async () => {
    const t = await run(native), held = hold(); t.answers['GET /v1/apres-vente/dossiers'] = () => held.promise; await t.open(); await t.load(); await t.click(t.els.sortir!); held.resolve(ok(FILES)); await idle(); expect(t.body().textContent).toBe(''); expect(t.els.apres!.hidden).toBe(true);
  });
  it('[R16, R01] un double geste et le choix inverse n’envoient pas deux décisions', async () => {
    const t = await run(native), held = hold(); await t.open(); if (t.scripts().length) await t.load();
    const path = '/v1/apres-vente/dossiers/f1/clients/p1/remerciement'; t.answers['POST ' + path] = () => held.promise;
    await t.click(t.button('Envoyer ce message')); await t.click(t.button('Envoyer ce message')); await t.click(t.button('Ne pas l’envoyer'));
    const sent = t.posts(); held.resolve(ok({ status: 'sent' })); await idle(); expect(sent).toEqual([{ path, method: 'POST', authorization: 'Bearer ' + KEY, body: { decision: 'send' } }]);
  });
  it('[R16] garde le lien saisi pendant l’envoi et sur refus, puis permet une reprise', async () => {
    const t = await run(native), held = hold(); await t.open(); await t.load(); t.field().value = 'https://fiche.example.test/inventee'; t.answers['POST /v1/apres-vente/lien-avis'] = () => held.promise;
    const button = t.button('Enregistrer le lien'); await t.click(button); expect(button.disabled).toBe(true); expect(t.field().value).toBe('https://fiche.example.test/inventee'); held.resolve(Response.json({ ok: false, code: 'bad_link' }, { status: 400 })); await idle();
    expect(t.field().value).toBe('https://fiche.example.test/inventee'); expect(button.disabled).toBe(false); expect(t.els['apres-etat']!.textContent).toContain('Ce lien n’est pas celui');
  });
  it('[R16] un ancien bouton de dossier ne peut pas utiliser une nouvelle connexion', async () => {
    const t = await run(native); await t.open(); await t.load(); const old = t.button('Envoyer ce message'); const nextKey = await t.loginOther(); t.answers['GET /v1/apres-vente/dossiers'] = () => ok([FILES[1]]); await t.open(); const before = t.calls.length; await t.click(old); expect(t.calls).toHaveLength(before);
    await t.click(t.button('Envoyer ce message')); expect(t.posts().at(-1)).toMatchObject({ path: '/v1/apres-vente/dossiers/f_2/clients/p_2/remerciement', authorization: 'Bearer ' + nextKey });
  });
  it('[R16] une ancienne réponse d’écriture ne débloque pas le nouvel envoi après reconnexion', async () => {
    const t = await run(native), old = hold(), fresh = hold(); await t.open(); await t.load(); t.answers['POST /v1/apres-vente/dossiers/f1/clients/p1/remerciement'] = () => old.promise; await t.click(t.button('Envoyer ce message'));
    await t.loginOther(); t.answers['GET /v1/apres-vente/dossiers'] = () => ok([FILES[1]]); t.answers['POST /v1/apres-vente/dossiers/f_2/clients/p_2/remerciement'] = () => fresh.promise; await t.open(); const go = t.button('Envoyer ce message'); await t.click(go); old.resolve(ok({ status: 'sent' })); await idle(); expect(go.disabled).toBe(true); await t.click(go); expect(t.posts()).toHaveLength(2); fresh.resolve(ok({ status: 'sent' })); await idle(); expect(t.body().textContent).not.toContain('Camille');
  });
  it('[R16] une sortie après le rafraîchissement confirmé mais avant son retour ne réécrit aucun état', async () => {
    const t = await run(native); await t.open(); let completed!: () => void; const returned = new Promise<void>((yes) => { completed = yes; });
    // La vraie relecture reste exécutée ; sa promesse est retenue à la frontière du chargeur pour faire sortir l’agent.
    runInContext(AGENT_APP_FILES['/app/apres.js']!, t.context);
    const make = t.context.AIMMO_APRES as (tools: Record<string, any>) => unknown;
    t.context.AIMMO_APRES = (tools: Record<string, any>) => make({ ...tools, open: () => Promise.resolve(tools.open()).then(async (shown) => { await t.click(t.els.sortir!); return shown; }).finally(() => { completed(); }) });
    t.scripts().at(-1)!.listeners.load!({}); await idle(); await t.click(t.button('Envoyer ce message')); await returned; await idle();
    expect(t.body().textContent).toBe(''); expect(t.els.apres!.hidden).toBe(true); expect(t.els['apres-etat']!.textContent).toBe('');
  });
  it('[R07, R08] les statuts fixes et le champ du lien sont sans parenthèses, sans réécrire le message', async () => {
    const t = await run(native); t.answers['GET /v1/apres-vente/dossiers'] = () => ok([{ ...FILES[0], clients: [{ ...FILES[0]!.clients[0], thankYou: { ...FILES[0]!.clients[0]!.thankYou, decision: 'send', sendStatus: 'sent' } }] }]); await t.open(); if (t.scripts().length) await t.load(); const text = t.body().textContent;
    expect(text).toContain('message parti en mode essai'); expect(text).toContain('Demande d’avis : partie en mode essai'); expect(text).toContain('Nouvelles à 1 an : partie en mode essai'); expect(text).toContain('Message inventé à relire.'); expect(text).not.toMatch(/[()]/);
  });
  it('[R16] hors ligne ne montre pas un ancien dossier et garde un secours visible', async () => {
    const t = await run(native); t.answers['GET /v1/apres-vente/dossiers'] = () => Promise.reject(Error('réseau inventé indisponible')); await t.open(); await t.load(); expect(t.els['apres-etat']!.textContent).toContain('Pas de réseau'); expect(t.body().textContent).toBe('');
  });
});
