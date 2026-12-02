import { createContext, runInContext } from 'node:vm';
import { transformSync } from 'esbuild';
import { afterEach, describe, expect, it } from 'vitest';
import { AGENT_APP_FILES, AGENT_APP_SHELL } from '../src/agent-app.ts';
import { packNativeFiles } from '../../mobile/src/pack.ts';
import { createNativeSession } from '../../mobile/src/session.ts';
import { FakeElement, fakeDocument, pageIds } from './fake-dom.ts';
const KEY = 'acces-visite-invente-' + 'k'.repeat(32);
const VISIT = { appointmentId: 'v1', start: '2027-03-03T13:00:00.000Z', end: '2027-03-03T14:00:00.000Z', status: 'booked', property: { id: 'b1', reference: 'REF-INVENTEE', city: 'Villebrune' }, visitor: { firstName: 'Camille' }, safety: 'a_confirmer', report: null, slip: { status: 'complet', mode: 'essai', signed: false } };
const DAY = ['v1', 'v2'].map((id) => ({ id, kind: 'visite', start: VISIT.start, end: VISIT.end, status: 'booked', brief: { items: [{ section: 'documents', label: 'À emporter', value: 'Dossier inventé préparé' }] } }));
const ok = (data: unknown) => Response.json({ ok: true, data });
const idle = async () => { for (let i = 0; i < 8; i++) await new Promise((yes) => setTimeout(yes, 0)); };
const hold = () => { let resolve!: (value: Response) => void; const promise = new Promise<Response>((yes) => { resolve = yes; }); return { promise, resolve }; };
const served = FakeElement.served;
afterEach(() => { FakeElement.served = served; });
async function run(native: boolean, hash = '') {
  FakeElement.served = { ...served }; delete FakeElement.served['/app/visite.js'];
  const files = native ? packNativeFiles(AGENT_APP_FILES, (source, options) => transformSync(source, options)) : AGENT_APP_FILES;
  const { els, listeners, document } = fakeDocument(pageIds(files[native ? 'app/index.html' : '/app/']!));
  const memory = new Map(native ? [] : [['aimmo.cle', KEY]]);
  let saved: { primary: string | null; management: string | null } = { primary: KEY, management: null };
  const auth = createNativeSession({ read: async () => ({ initialized: true, ...saved, launchId: 'lancement-visite-invente' }), write: async (next) => { saved = { ...next }; } });
  const calls: { path: string; method: string; authorization: string; body?: unknown }[] = [];
  const answers: Record<string, () => Response | Promise<Response>> = {
    'GET /v1/visites/v_1': () => ok({ ...VISIT, appointmentId: 'v_1' }), 'GET /v1/visites/v1': () => ok(VISIT), 'GET /v1/visites/v2': () => ok({ ...VISIT, appointmentId: 'v2', visitor: { firstName: 'Alex' } }),
  };
  const context = createContext({ document, crypto, location: { hash, origin: 'https://app.example.test', pathname: '/app/', replace: () => {} },
    localStorage: { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => { memory.set(key, value); }, removeItem: (key: string) => { memory.delete(key); } },
    AIMMO_NATIVE_SHELL: native, AIMMO_NATIVE_AUTH: auth, AIMMO_NATIVE_READY: auth.ready,
    fetch: async (path: string, init: { method?: string; headers: { authorization: string }; body?: string }) => {
      calls.push({ path, method: init.method || 'GET', authorization: init.headers.authorization, ...(init.body ? { body: JSON.parse(init.body) } : {}) });
      const answer = answers[(init.method || 'GET') + ' ' + path]; if (answer) return answer();
      if (path === '/v1/moi') return ok({ role: 'agent', firstName: 'Camille' });
      if (path === '/v1/rendez-vous/jour') return ok({ appointments: DAY });
      if (path === '/v1/annonces') return ok([]); if (path === '/v1/plan-du-jour') return ok({ items: [] });
      return ok({});
    }, navigator: { serviceWorker: { register: async () => ({}) } }, history: { pushState: () => {}, replaceState: () => {} }, addEventListener: () => {}, setTimeout: () => 0,
  });
  runInContext(files[native ? 'app/app.js' : '/app/app.js']!, context); listeners.DOMContentLoaded!(); await idle();
  const scripts = () => els.visite!.all().filter((node) => node.tagName === 'script' && node.attributes.src === '/app/visite.js');
  const load = async () => { const script = scripts().at(-1); expect(script, 'module chargé au geste').toBeDefined(); const source = files[native ? 'app/visite.js' : '/app/visite.js']; expect(source).toBeTypeOf('string'); runInContext(source!, context); script!.listeners.load!({}); await idle(); };
  const click = async (node: FakeElement) => { node.listeners.click!({}); await idle(); };
  const open = async (at = 0) => { const button = els.rdv!.all().filter((n) => n.tagName === 'button' && n.textContent === 'Ouvrir la visite')[at]; expect(button).toBeDefined(); await click(button!); };
  const body = () => els['visite-corps']!;
  const button = (label: string) => { const node = body().all().find((n) => n.tagName === 'button' && n.textContent === label); expect(node, label).toBeDefined(); return node!; };
  const field = (id: string) => { const node = body().all().find((n) => n.attributes.id === id); expect(node, id).toBeDefined(); return node!; };
  const reads = () => calls.filter((call) => /^\/v1\/visites\/v[12]$/.test(call.path));
  return { els, context, calls, answers, memory, scripts, load, click, open, body, button, field, reads };
}
describe.each([false, true])('NAT07b · visite différée, natif=%s', (native) => {
  it('[R201, R16, R55] garde la journée et ses briefs, alerte immédiatement sans charger la visite, puis ouvre au geste', async () => {
    const t = await run(native);
    expect(t.calls.map((c) => c.path)).toEqual(['/v1/moi', '/v1/plan-du-jour', '/v1/alertes-agent', '/v1/offres/a-tenir', '/v1/contacts-chauds', '/v1/annonces', '/v1/rendez-vous/jour', '/v1/apres-vente/journee', '/v1/usage/matin']);
    expect(t.els.rdv!.textContent).toContain('Dossier inventé préparé'); expect(t.scripts()).toHaveLength(0);
    await t.open(); expect(t.els.visite!.hidden).toBe(false); await t.click(t.els.alerte!); expect(t.calls.at(-1)).toMatchObject({ method: 'POST', path: expect.stringMatching(/^\/v1\/visites\/alertes\/al-/) }); expect(t.scripts()).toHaveLength(1);
    expect(t.reads()).toEqual([]); await t.load();
    expect(t.body().textContent).toContain('avec Camille'); expect(t.calls.every((c) => c.authorization === 'Bearer ' + KEY)).toBe(true);
    expect(AGENT_APP_SHELL).toContain('/app/hors-ligne.js'); expect(AGENT_APP_SHELL).not.toContain('/app/visite.js');
  });
  it('[R07, R08] le rendu du refus de livraison et du bon provisoire reste sans parenthèses', async () => {
    const t = await run(native);
    t.answers['GET /v1/visites/v1'] = () => ok({ ...VISIT, report: { status: 'valide', delivery: 'refused', report: { opinion: 'Avis inventé.', interest: 'moyen', strengths: [], reservations: [], readyToOffer: false } } });
    await t.open(); await t.load(); const text = t.body().textContent;
    expect(text).toContain('Validé. Le vendeur n’a pas été prévenu : accord retiré ou contact exclu. Dites-le-lui.');
    expect(text).toContain('Bon de visite prêt à signer. Modèle d’essai provisoire, en attente de validation juridique.');
    expect(text).not.toMatch(/[()]/);
  });
  it('[R201] reprend un script en panne puis incomplet, sans lecture anticipée', async () => {
    const t = await run(native); await t.open(); expect(t.scripts()).toHaveLength(1); t.scripts()[0]!.listeners.error!({}); await idle(); expect(t.els['visite-etat']!.textContent).toContain('Pas de réseau');
    await t.open(); t.scripts().at(-1)!.listeners.load!({}); await idle(); expect(t.els['visite-etat']!.textContent).toContain('Indisponible'); expect(t.reads()).toEqual([]);
    await t.open(); await t.load(); expect(t.body().textContent).toContain('avec Camille');
  });
  it('[R16] seule la dernière visite demandée pendant le chargement est lue', async () => {
    const t = await run(native); await t.open(); await t.open(1); expect(t.scripts()).toHaveLength(1); await t.load();
    expect(t.reads().map((c) => c.path)).toEqual(['/v1/visites/v2']); expect(t.body().textContent).toContain('avec Alex');
  });
  it.each([false, true])('[R16] une ancienne lecture ne remplace pas la nouvelle, même identifiant=%s', async (sameId) => {
    const t = await run(native), held = hold(); let first = true;
    t.answers['GET /v1/visites/v1'] = () => { if (first) { first = false; return held.promise; } return ok({ ...VISIT, visitor: { firstName: 'Nouvelle lecture' } }); };
    await t.open(); if (t.scripts().length) await t.load(); await t.open(sameId ? 0 : 1);
    held.resolve(ok(VISIT)); await idle(); expect(t.body().textContent).toContain(sameId ? 'avec Nouvelle lecture' : 'avec Alex'); expect(t.body().textContent).not.toContain('avec Camille');
  });
  it('[R16] le lien DS007 utilise le même module et une sortie pendant son chargement interdit toute lecture', async () => {
    const t = await run(native, '#visite/v1'); expect(t.scripts()).toHaveLength(1); await t.click(t.els.sortir!); await t.load();
    expect(t.reads()).toEqual([]); expect(t.body().textContent).toBe(''); expect(t.els.visite!.hidden).toBe(true);
  });
  it('[R16] le lien profond conserve les identifiants avec underscore admis par le socle', async () => {
    const t = await run(native, '#visite/v_1'); await t.load();
    expect(t.calls.some((c) => c.path === '/v1/visites/v_1')).toBe(true); expect(t.body().textContent).toContain('avec Camille');
  });
  it('[R201] un enfant indisponible ou incomplet peut reprendre sans perdre la visite', async () => {
    const t = await run(native); await t.open(); await t.load();
    const label = 'Dicter en sortant de la visite';
    const scripts = () => Object.values(t.els).flatMap((root) => root.all()).filter((n) => n.tagName === 'script' && n.attributes.src === '/app/dictee.js');
    await t.click(t.button(label)); scripts().at(-1)!.listeners.error!({}); await idle(); expect(t.body().textContent).toContain('Pas de réseau');
    await t.click(t.button(label)); scripts().at(-1)!.listeners.load!({}); await idle(); expect(t.body().textContent).toContain('Indisponible');
    await t.click(t.button(label)); runInContext(AGENT_APP_FILES['/app/dictee.js']!, t.context); scripts().at(-1)!.listeners.load!({}); await idle();
    expect(t.body().textContent).toContain('Lire la dictée'); expect(t.calls.some((c) => c.path.startsWith('/v1/dictee/'))).toBe(false);
  });
  it('[R16] une lecture répondue après sortie ne réaffiche rien', async () => {
    const t = await run(native), held = hold(); t.answers['GET /v1/visites/v1'] = () => held.promise; await t.open(); await t.load(); await t.click(t.els.sortir!); held.resolve(ok(VISIT)); await idle();
    expect(t.body().textContent).toBe(''); expect(t.els.visite!.hidden).toBe(true);
  });
  it('[R16, R52] garde la dictée pendant envoi puis sur refus serveur ; aucun autre endpoint ni validation croisée', async () => {
    const t = await run(native), held = hold(); await t.open(); await t.load(); t.field('v-dictee').value = 'Une pièce lumineuse inventée.';
    t.answers['POST /v1/visites/v1/compte-rendu/dictee'] = () => held.promise; await t.click(t.button('Envoyer la dictée'));
    expect(t.field('v-dictee').value).toBe('Une pièce lumineuse inventée.'); held.resolve(Response.json({ ok: false, code: 'role' }, { status: 403 })); await idle();
    expect(t.field('v-dictee').value).toBe('Une pièce lumineuse inventée.'); expect(t.calls.filter((c) => c.method === 'POST')).toEqual([{ path: '/v1/visites/v1/compte-rendu/dictee', method: 'POST', authorization: 'Bearer ' + KEY, body: { dictation: 'Une pièce lumineuse inventée.' } }]);
  });
  it.each([false, true])('[R05, R16, R52] une écriture en attente ferme le double geste et une autre écriture ; panne réseau=%s', async (offline) => {
    const t = await run(native), held = hold(); await t.open(); await t.load();
    const send = t.button('Envoyer la dictée'), code = t.button('Envoyer le code au visiteur');
    t.field('v-dictee').value = 'Une pièce lumineuse inventée.'; t.field('v-accord').checked = true;
    t.answers['POST /v1/visites/v1/compte-rendu/dictee'] = () => offline ? held.promise.then(() => Promise.reject(new TypeError('réseau inventé coupé'))) : held.promise;
    await t.click(send); await t.click(send); await t.click(code);
    expect(t.calls.filter((c) => c.method === 'POST')).toEqual([{ path: '/v1/visites/v1/compte-rendu/dictee', method: 'POST', authorization: 'Bearer ' + KEY, body: { dictation: 'Une pièce lumineuse inventée.' } }]);
    expect(send).toHaveProperty('disabled', true); expect(code).toHaveProperty('disabled', true);
    expect(t.field('v-dictee').value).toBe('Une pièce lumineuse inventée.'); expect(t.els['visite-etat']!.textContent).toBe('Envoi…');
    held.resolve(offline ? ok({}) : Response.json({ ok: false, code: 'role' }, { status: 403 })); await idle();
    expect(t.reads()).toHaveLength(1); expect(t.field('v-dictee').value).toBe('Une pièce lumineuse inventée.');
    expect(send).toHaveProperty('disabled', false); expect(code).toHaveProperty('disabled', false);
    expect(t.els['visite-etat']!.textContent).toBe(offline ? 'Réponse perdue : le geste a peut-être été enregistré. Relisez la visite avant de recommencer.' : 'La dictée n’est pas enregistrée.');
    t.answers['POST /v1/visites/v1/compte-rendu/dictee'] = () => ok({}); await t.click(send);
    expect(t.calls.filter((c) => c.method === 'POST')).toHaveLength(2); expect(t.reads()).toHaveLength(2);
  });
  it('[R16, R52] un accusé perdu après réception serveur dit l’incertitude et ne réessaie aucun POST seul', async () => {
    const t = await run(native), stored: unknown[] = []; await t.open(); await t.load();
    t.field('v-dictee').value = 'La lumière inventée a plu.';
    t.answers['POST /v1/visites/v1/compte-rendu/dictee'] = () => {
      stored.push(t.calls.at(-1)!.body);
      t.answers['GET /v1/visites/v1'] = () => ok({ ...VISIT, report: { status: 'brouillon', report: { opinion: 'La lumière inventée a plu.', strengths: [], reservations: [], interest: 'moyen', readyToOffer: false } } });
      return Promise.reject(new TypeError('Accusé inventé perdu après rangement serveur'));
    };
    const submit = t.button('Envoyer la dictée'); await t.click(submit); await idle();
    expect(stored).toEqual([{ dictation: 'La lumière inventée a plu.' }]); expect(t.reads()).toHaveLength(1);
    expect(t.els['visite-etat']!.textContent).toBe('Réponse perdue : le geste a peut-être été enregistré. Relisez la visite avant de recommencer.');
    expect(t.field('v-dictee').value).toBe('La lumière inventée a plu.'); expect(submit).toHaveProperty('disabled', false);
    expect(t.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    await t.open(); expect(t.body().textContent).toContain('La lumière inventée a plu.'); expect(t.body().textContent).toContain('Relisez, puis validez.');
    expect(t.reads()).toHaveLength(2); expect(stored).toHaveLength(1); expect(t.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });
  it('[R16] une ancienne réponse ne libère pas l’écriture en attente de la nouvelle visite', async () => {
    const t = await run(native), old = hold(), fresh = hold(); await t.open(); await t.load();
    t.field('v-dictee').value = 'Ancien avis inventé.'; t.answers['POST /v1/visites/v1/compte-rendu/dictee'] = () => old.promise;
    await t.click(t.button('Envoyer la dictée')); await t.open(1);
    t.field('v-dictee').value = 'Nouvel avis inventé.'; t.answers['POST /v1/visites/v2/compte-rendu/dictee'] = () => fresh.promise;
    const next = t.button('Envoyer la dictée'); await t.click(next); old.resolve(ok({})); await idle(); await t.click(next);
    expect(t.calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual(['/v1/visites/v1/compte-rendu/dictee', '/v1/visites/v2/compte-rendu/dictee']);
    expect(next).toHaveProperty('disabled', true); expect(t.field('v-dictee').value).toBe('Nouvel avis inventé.'); expect(t.els['visite-etat']!.textContent).toBe('Envoi…');
    fresh.resolve(Response.json({ ok: false, code: 'role' }, { status: 403 })); await idle(); expect(next).toHaveProperty('disabled', false);
  });
  it('[R16] la sortie pendant une écriture empêche sa réponse de rouvrir l’écran ou de relire la visite', async () => {
    const t = await run(native), held = hold(); await t.open(); await t.load(); t.field('v-dictee').value = 'Une pièce inventée.'; t.answers['POST /v1/visites/v1/compte-rendu/dictee'] = () => held.promise;
    await t.click(t.button('Envoyer la dictée')); const before = t.reads().length; await t.click(t.els.sortir!); held.resolve(ok({})); await idle();
    expect(t.reads()).toHaveLength(before); expect(t.body().textContent).toBe(''); expect(t.els.visite!.hidden).toBe(true);
  });
  it('[R16, R52] une ancienne écriture ne relit ni ne remplace une autre visite demandée entre-temps', async () => {
    const t = await run(native), held = hold(); await t.open(); await t.load(); t.field('v-dictee').value = 'Avis inventé.';
    t.answers['POST /v1/visites/v1/compte-rendu/dictee'] = () => held.promise; await t.click(t.button('Envoyer la dictée')); await t.open(1);
    held.resolve(ok({})); await idle(); expect(t.body().textContent).toContain('avec Alex'); expect(t.body().textContent).not.toContain('avec Camille');
    expect(t.reads().map((c) => c.path)).toEqual(['/v1/visites/v1', '/v1/visites/v2']);
  });
  it.each([['dictee', 'AIMMO_DICTEE', 'Dicter en sortant de la visite', false], ['dictee', 'AIMMO_DICTEE', 'Dicter en sortant de la visite', true], ['bon-visite', 'AIMMO_BON_VISITE', 'Faire signer, sans papier', false], ['bon-visite', 'AIMMO_BON_VISITE', 'Faire signer, sans papier', true]] as const)('[R16] enfant %s/%s, %s, reconnexion=%s : ancien transport fermé', async (src, name, label, reconnect) => {
    const t = await run(native), children: Record<string, any>[] = []; await t.open(); await t.load(); await t.click(t.button(label!));
    runInContext(AGENT_APP_FILES['/app/' + src + '.js']!, t.context); const make = t.context[name!] as (tools: Record<string, any>) => unknown;
    t.context[name!] = (tools: Record<string, any>) => { children.push(tools); return make(tools); };
    const script = [...Object.values(t.els)].flatMap((root) => root.all()).find((n) => n.tagName === 'script' && n.attributes.src === '/app/' + src + '.js'); expect(script).toBeDefined(); script!.listeners.load!({}); await idle(); expect(children).toHaveLength(1);
    const nextKey = reconnect ? 'autre-acces-visite-invente-' + 'm'.repeat(32) : KEY;
    if (reconnect) { await t.click(t.els.sortir!); t.els.cle!.value = nextKey; t.els['form-connexion']!.listeners.submit!({ preventDefault: () => {} }); await idle(); }
    await t.open(1); await t.click(t.button(label!));
    expect(children).toHaveLength(2); const before = t.calls.length; expect(await children[0]!.send('/v1/visites/v1', 'GET')).toEqual({ gone: true }); expect(t.calls).toHaveLength(before);
    expect(await children[1]!.send('/v1/visites/v2', 'GET')).toMatchObject({ ok: true }); expect(t.calls.at(-1)).toMatchObject({ path: '/v1/visites/v2', authorization: 'Bearer ' + nextKey });
  });
  it('[R16] hors réseau le module local est disponible mais ne présente aucune visite non lue', async () => {
    const t = await run(native); t.answers['GET /v1/visites/v1'] = () => Promise.reject(Error('réseau inventé indisponible')); await t.open(); await t.load();
    expect(t.els['visite-etat']!.textContent).toContain('Pas de réseau'); expect(t.body().textContent).toBe('');
  });
});
