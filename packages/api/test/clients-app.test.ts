import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { BUDGETS, budgetProblems, htmlProblems } from '../../core/src/design/audit.ts';
import { CLIENTS_SCRIPT } from '../app/clients.ts';
import { OREILLE_JS } from '../app/oreille.ts';
import { AGENT_APP_FILES, AGENT_APP_SHELL, handleAgentApp } from '../src/agent-app.ts';
import { type FakeElement, fakeDocument, pageIds } from './fake-dom.ts';

// DS003 · la liste des clients de l'agent. Tout est inventé : clé de test, prénoms, noms, dates.
const HTML = AGENT_APP_FILES['/app/']!;
const CSS = AGENT_APP_FILES['/app/app.css']!;
const JS = AGENT_APP_FILES['/app/app.js']!;
const KEY = 'k'.repeat(40);
const INJECTED = '<img src=x onerror="alert(1)">';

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
const settle = async () => {
  for (let i = 0; i < 40; i++) await new Promise((r) => setTimeout(r, 0));
};

async function run(answers: Record<string, Answer | null> = {}) {
  const states: { s: string; a: unknown; t: string }[] = [];
  let onPop: ((e: { state: unknown }) => void) | null = null;
  const { els, listeners, document } = fakeDocument(pageIds(HTML, false));
  const storage = new Map<string, string>([['aimmo.cle', KEY]]);
  const calls: string[] = [];
  const requests: { url: string; init?: RequestInit }[] = [];
  const table: Record<string, Answer | null> = { ...DAY, '/v1/fiches': ok(PEOPLE), ...answers };
  const context: Record<string, unknown> = {
    document,
    Date,
    localStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v), removeItem: (k: string) => storage.delete(k) },
    fetch: (url: string, init?: RequestInit) => {
      calls.push(url);
      requests.push({ url, ...(init ? { init } : {}) });
      if (url === '/v1/moi') return ok({ role: 'agent', firstName: 'Alex' })();
      const answer = table[url];
      return answer ? answer() : Promise.reject(new TypeError('hors ligne'));
    },
    history: { pushState: (state: { s: string; a: unknown; t: string }) => states.push(state), replaceState: (state: { s: string; a: unknown; t: string }) => states.push(state) },
    addEventListener: (type: string, f: (e: { state: unknown }) => void) => { if (type === 'popstate') onPop = f; },
    location: { origin: 'https://app.aimmo.test', pathname: '/app/', hash: '', replace: () => undefined },
    setTimeout: () => 0,
    navigator: { serviceWorker: { register: () => Promise.resolve({}) } },
  };
  runInNewContext(JS, context);
  listeners.DOMContentLoaded!();
  await settle();
  const scripts = () => els.clients!.all().filter((e) => e.tagName === 'script' && e.attributes.src === '/app/clients.js');
  /** Le script de l'écran arrive, une fois, comme dans le navigateur. */
  const load = async () => {
    const s = scripts();
    if (s.length === 1 && !context.loaded) {
      runInNewContext(CLIENTS_SCRIPT, context);
      context.loaded = true;
      s[0]!.listeners.load!({});
      await settle();
    }
  };
  /** Un geste ; le script de l'écran se charge à sa première demande. */
  const click = async (e: FakeElement) => {
    e.listeners.click!({});
    await settle();
    await load();
  };
  const body = () => els['clients-corps']!;
  const list = () => body().all().find((e) => e.attributes.id === 'clients-liste')!;
  const rows = () => list().children.filter((li) => li.children[0]?.className === 'secondaire rangee');
  const names = () => rows().map((li) => li.all().find((e) => e.tagName === 'strong')!.textContent);
  const count = () => body().all().find((e) => e.tagName === 'p')!.textContent;
  const type = async (text: string) => {
    const input = body().all().find((e) => e.tagName === 'input')!;
    input.value = text;
    input.listeners.input!({});
    await settle();
  };
  const phone = () => body().all().find((e) => e.attributes.id === 'clients-telephone')!;
  const typePhone = async (text: string) => {
    expect(phone(), 'Champ Téléphone complet absent').toBeDefined();
    phone().value = text; phone().listeners.input!({}); await settle();
  };
  const searchPhone = async () => {
    const form = body().all().find((e) => e.attributes.id === 'clients-telephone-form');
    expect(form, 'Formulaire de recherche explicite absent').toBeDefined();
    let prevented = false;
    form!.listeners.submit!({ preventDefault() { prevented = true; } }); await settle();
    return prevented;
  };
  const searches = () => requests.filter((r) => r.url === '/v1/fiches/recherche');
  const reads = () => calls.filter((c) => c === '/v1/fiches').length;
  const pop = async (state: unknown) => {
    onPop!({ state });
    await settle();
  };
  const title = (): string => (document as unknown as { title: string }).title;
  return { els, calls, requests, table, states, storage, click, load, body, list, rows, names, count, type, phone, typePhone, searchPhone, searches, reads, scripts, pop, title };
}

describe('DS003 · l’agent a la liste de ses clients, et y cherche par nom', () => {
  it('[R16] l’onglet « Clients » lit la liste des fiches de l’agent : le dernier échange d’abord, puis par nom ; chaque ligne ouvre la fiche', async () => {
    const a = await run();
    expect(a.reads()).toBe(0);
    await a.click(a.els['clients-ouvrir']!);
    expect(a.els.clients!.hidden).toBe(false);
    expect(a.reads()).toBe(1);
    expect(a.names()).toEqual(['Camille Fictive', 'Élodie Exemple', 'Sans nom', 'Aline Modèle', 'Bruno Inventé']);
    expect(a.rows().map((li) => li.all().find((e) => e.className === 'doux')!.textContent)).toEqual(['Dernier échange le 20/11/2026', 'Dernier échange le 02/11/2026', 'Dernier échange le 01/10/2026', 'Aucun échange noté', 'Aucun échange noté']);
    expect(a.count()).toBe('5 clients');
    expect(a.els['clients-etat']!.textContent).toBe('');
    // L'onglet est le repère, et le titre de la page ne dit aucun nom.
    expect(a.els['clients-ouvrir']!.attributes['aria-current']).toBe('page');
    expect(a.els['journee-ouvrir']!.attributes['aria-current']).toBeUndefined();
    // Une ligne ouvre la fiche de cette personne, et rien d'autre.
    await a.click(a.rows()[1]!.children[0]!);
    expect(a.els.fiche!.hidden).toBe(false);
    expect(a.calls).toContain('/v1/fiches/p-1/resume');
    expect(a.states.at(-1)).toEqual({ s: 'fiche', a: ['p-1'], t: 'clients' });
    // « Retour » de la fiche ramène à la liste, relue ; l'onglet reste « Clients ».
    await a.click(a.els.retour!);
    expect(a.els.clients!.hidden).toBe(false);
    expect(a.reads()).toBe(2);
    expect(a.names()).toHaveLength(5);
    expect(a.els['clients-ouvrir']!.attributes['aria-current']).toBe('page');
  });

  it('chercher par nom, sans accents ni capitales ; la recherche revient avec l’onglet, pas après la déconnexion', async () => {
    const a = await run();
    await a.click(a.els['clients-ouvrir']!);
    await a.type('elodie');
    expect(a.names()).toEqual(['Élodie Exemple']);
    expect(a.count()).toBe('1 sur 5');
    await a.type('MOD');
    expect(a.names()).toEqual(['Aline Modèle']);
    await a.type('zz');
    expect(a.names()).toEqual([]);
    expect(a.count()).toBe('Aucun client à ce nom.');
    // La recherche ne relit rien : elle cherche dans ce qui est déjà là.
    expect(a.reads()).toBe(1);
    await a.type('ine');
    expect(a.names()).toEqual(['Aline Modèle']);
    // Ouvrir une fiche puis revenir : la recherche est toujours là.
    await a.click(a.rows()[0]!.children[0]!);
    await a.click(a.els.retour!);
    expect(a.names()).toEqual(['Aline Modèle']);
    expect(a.body().all().find((e) => e.tagName === 'input')!.value).toBe('ine');
    // Se déconnecter efface tout : la liste, la recherche, et la clé.
    await a.click(a.els['outils-ouvrir']!);
    await a.click(a.els.sortir!);
    expect(a.body().children).toHaveLength(0);
    expect(a.storage.get('aimmo.cle')).toBeUndefined();
  });

  it('Jamais vu · chercher un nom comme on l’entend : mal écrit, entendu au téléphone ou dicté, il se trouve, après les noms exacts et dit comme tel', async () => {
    // Des noms inventés, courants, écrits comme l'état civil les écrit.
    const heard = [person(1, 'Philippe', 'Dupont', '2026-11-20T08:00:00.000Z'), person(2, 'Jacques', 'Lefebvre', '2026-11-19T08:00:00.000Z'), person(3, 'Wanda', 'Kowalski', '2026-11-18T08:00:00.000Z'), person(4, 'Laurent', 'Martin', '2026-11-17T08:00:00.000Z'), person(5, 'Maëlle', 'Quentin', null), person(6, 'Martine', 'Dupond', null)];
    const a = await run({ '/v1/fiches': ok(heard) });
    await a.click(a.els['clients-ouvrir']!);
    const notes = () => a.rows().map((li) => li.all().find((e) => e.className === 'doux')!.textContent);
    // Écrit comme on l'a entendu : aucun nom ne contient ces lettres, la recherche à l'oreille le trouve.
    for (const [typed, found] of [['filip', ['Philippe Dupont']], ['jack lefèvre', ['Jacques Lefebvre']], ['vanda kovalsqui', ['Wanda Kowalski']], ['lauran', ['Laurent Martin']], ['kantin', ['Maëlle Quentin']], ['FILIP DUPON', ['Philippe Dupont']]] as const) {
      await a.type(typed);
      expect(a.names(), typed).toEqual(found);
      expect(a.count(), typed).toBe('1 sur 6, dont 1 à l’oreille');
      expect(notes()[0], typed).toMatch(/^S’entend pareil\. /);
    }
    // Un nom exact passe d'abord, sans la mention ; celui qui s'entend pareil vient après, avec elle.
    await a.type('dupond');
    expect(a.names()).toEqual(['Martine Dupond', 'Philippe Dupont']);
    expect(a.count()).toBe('2 sur 6, dont 1 à l’oreille');
    expect(notes().map((n) => n.startsWith('S’entend pareil. '))).toEqual([false, true]);
    // La recherche exacte reste ce qu'elle était : elle ne perd rien, et ne dit rien de l'oreille quand elle suffit.
    await a.type('martin');
    expect(a.names()).toEqual(['Laurent Martin', 'Martine Dupond']);
    expect(a.count()).toBe('2 sur 6');
    // Moins de trois lettres : pas d'oreille, pour ne pas tout rapprocher.
    await a.type('fi');
    expect(a.names()).toEqual([]);
    expect(a.count()).toBe('Aucun client à ce nom.');
    // Rien ne part au serveur : tout se fait dans la liste déjà lue.
    expect(a.reads()).toBe(1);
    // Le champ dit ce qu'il sait faire.
    const label = a.body().all().find((e) => e.tagName === 'label')!;
    expect(label.textContent).toBe('Chercher par nom, même comme on l’entend');
    expect(label.attributes.for).toBe('clients-chercher');
  });

  it('Jamais vu · la clé « à l’oreille » : les écritures d’un même son se rejoignent, des noms différents restent différents', () => {
    const { sound, heardIn } = runInNewContext(`(function () {${OREILLE_JS}; return { sound: sound, heardIn: heardIn }; })()`) as { sound: (text: string) => string; heardIn: (key: string, typed: string) => boolean };
    const same: [string, string][] = [['Dupont', 'dupond'], ['Durand', 'durant'], ['Philippe', 'filip'], ['Kowalski', 'kovalsqui'], ['Wozniak', 'vozniak'], ['Laurent', 'lauran'], ['Jean', 'jan'], ['Martin', 'martain'], ['Lefebvre', 'lefèvre'], ['Jacques', 'jack'], ['Charles', 'charle'], ['Georges', 'jorje'], ['Quetigny', 'kétini'], ['Chenôve', 'chenove'], ['Thomas', 'toma'], ['Leroy', 'leroi'], ['Christian', 'kristian'], ['Gauthier', 'gotier'], ['Rousseau', 'rousso'], ['Schmitt', 'chmit'], ['Marchand', 'marchan'], ['Françoise', 'fransoise'], ['Exemple', 'exanple']];
    for (const [written, heard] of same) expect(sound(written), `${written} / ${heard}`).toBe(sound(heard));
    const apart: [string, string][] = [['Martin', 'marin'], ['Dupont', 'durand'], ['Petit', 'perrin'], ['Bruno', 'bruni'], ['Léa', 'lou'], ['Moreau', 'morel']];
    for (const [x, y] of apart) expect(sound(x), `${x} / ${y}`).not.toBe(sound(y));
    // Ce qui est tapé s'entend au début d'un mot : « lefev » dans « Jacques Lefebvre », pas au milieu d'un autre.
    const key = sound('Jacques Lefebvre');
    for (const typed of ['lefev', 'jack', 'jak lefèvre', 'Lefèvre']) expect(heardIn(key, typed), typed).toBe(true);
    for (const typed of ['febvre', 'le', 'ja', 'lefebvre 2', 'jacques@', '']) expect(heardIn(key, typed), typed).toBe(false);
    // Rien de vide ni d'étrange ne casse la clé ; un texte reçu reste un texte.
    expect(sound('')).toBe('');
    expect(sound(INJECTED)).toMatch(/^[a-z ]*$/);
    expect(OREILLE_JS).not.toMatch(/fetch|XMLHttpRequest|send\(|innerHTML/);
  });

  it('une longue liste : cinquante lignes, puis la suite par cinquante ; chercher repart du début', async () => {
    const many = Array.from({ length: 130 }, (_, i) => person(i + 1, `Prénom ${i + 1}`, 'Inventé', `2026-10-${String((i % 28) + 1).padStart(2, '0')}T08:00:00.000Z`));
    const a = await run({ '/v1/fiches': ok(many) });
    await a.click(a.els['clients-ouvrir']!);
    expect(a.rows()).toHaveLength(50);
    expect(a.count()).toBe('130 clients');
    const more = () => a.list().all().find((e) => e.tagName === 'button' && e.textContent.startsWith('Voir la suite'));
    expect(more()!.textContent).toBe('Voir la suite : 80 autres');
    expect(more()!.className).toBe('secondaire');
    await a.click(more()!);
    expect(a.rows()).toHaveLength(100);
    await a.click(more()!);
    expect(a.rows()).toHaveLength(130);
    expect(more()).toBeUndefined();
    await a.type('Prénom 1');
    expect(a.rows().length).toBeLessThanOrEqual(50);
    expect(a.count()).toBe('42 sur 130');
  });

  it('[R10] aucune fiche : dit simplement ; une lecture manquée n’est jamais « aucun client » : le bandeau, avec « Réessayer »', async () => {
    const none = await run({ '/v1/fiches': ok([]) });
    await none.click(none.els['clients-ouvrir']!);
    expect(none.count()).toBe('Aucun client pour le moment.');
    expect(none.rows()).toHaveLength(0);
    for (const [name, answer, text] of [['hors réseau', null, 'Pas de réseau.Réessayer'], ['panne', async () => new Response('{"ok":false}', { status: 500 }), 'Indisponible pour le moment.Réessayer'], ['réponse illisible', ok({ pas: 'une liste' }), 'Indisponible pour le moment.Réessayer']] as [string, Answer | null, string][]) {
      const a = await run({ '/v1/fiches': answer });
      await a.click(a.els['clients-ouvrir']!);
      expect(a.els['clients-etat']!.textContent, name).toBe(text);
      expect(a.els['clients-etat']!.children[0]!.className, name).toBe('alerte');
      expect(a.body().children, name).toHaveLength(0);
      // « Réessayer » relit la liste.
      a.table['/v1/fiches'] = ok(PEOPLE);
      await a.click(a.els['clients-etat']!.all().find((e) => e.tagName === 'button')!);
      expect(a.names(), name).toHaveLength(5);
      expect(a.els['clients-etat']!.textContent, name).toBe('');
    }
  });

  it('[R201] pendant que le script arrive, le dernier geste gagne : toucher « Clients » deux fois, ou partir et revenir, finit par montrer la liste', async () => {
    const a = await run();
    // Le script est demandé, mais n'est pas encore arrivé : l'essai ne le charge pas tout de suite.
    a.els['clients-ouvrir']!.listeners.click!({});
    await settle();
    expect(a.scripts()).toHaveLength(1);
    expect(a.els['clients-etat']!.textContent).toBe('Chargement…');
    // Un second appui, puis un détour par la journée et un retour : le script n'est demandé qu'une fois.
    a.els['clients-ouvrir']!.listeners.click!({});
    await settle();
    a.els['journee-ouvrir']!.listeners.click!({});
    await settle();
    a.els['clients-ouvrir']!.listeners.click!({});
    await settle();
    expect(a.scripts()).toHaveLength(1);
    expect(a.els.clients!.hidden).toBe(false);
    expect(a.els['clients-etat']!.textContent).toBe('Chargement…');
    expect(a.reads()).toBe(0);
    // Le script arrive : la liste se lit et se montre, une seule fois, pour l'écran ouvert.
    await a.load();
    expect(a.names()).toHaveLength(5);
    expect(a.els['clients-etat']!.textContent).toBe('');
    expect(a.scripts()).toHaveLength(1);
  });

  it('[R201] le script arrive après que l’agent est reparti : rien ne se dessine sur un écran quitté, et l’onglet rouvert se montre sans le redemander', async () => {
    const a = await run();
    a.els['clients-ouvrir']!.listeners.click!({});
    await settle();
    a.els['journee-ouvrir']!.listeners.click!({});
    await settle();
    expect(a.els.accueil!.hidden).toBe(false);
    // Le script arrive alors que la journée est à l'écran.
    await a.load();
    expect(a.els.accueil!.hidden).toBe(false);
    expect(a.body().children).toHaveLength(0);
    expect(a.reads()).toBe(0);
    await a.click(a.els['clients-ouvrir']!);
    expect(a.names()).toHaveLength(5);
    expect(a.scripts()).toHaveLength(1);
  });

  it('[R16] une clé refusée pendant la lecture ferme l’application ; quitter l’onglet efface la liste ; le Retour du navigateur la relit', async () => {
    const refused = await run({ '/v1/fiches': async () => Response.json({ ok: false, code: 'unauthorized' }, { status: 401 }) });
    await refused.click(refused.els['clients-ouvrir']!);
    expect(refused.els.connexion!.hidden).toBe(false);
    expect(refused.storage.get('aimmo.cle')).toBeUndefined();
    const a = await run();
    await a.click(a.els['clients-ouvrir']!);
    expect(a.names()).toHaveLength(5);
    await a.click(a.els['outils-ouvrir']!);
    expect(a.els.outils!.hidden).toBe(false);
    expect(a.body().children).toHaveLength(0);
    await a.pop({ s: 'clients', a: null, t: 'clients' });
    expect(a.els.clients!.hidden).toBe(false);
    expect(a.names()).toHaveLength(5);
    expect(a.reads()).toBe(2);
  });

  it('[R13] un nom hostile est posé en texte, jamais en HTML ; un identifiant qui n’en est pas un n’a pas de ligne', async () => {
    const a = await run({ '/v1/fiches': ok([person(1, INJECTED, INJECTED, null), { ...person(2, 'Faux', 'Identifiant', null), id: '../x' }, null, 'texte']) });
    await a.click(a.els['clients-ouvrir']!);
    expect(a.names()).toEqual([`${INJECTED} ${INJECTED}`]);
    expect(a.body().all().some((e) => e.tagName === 'img')).toBe(false);
    expect(CLIENTS_SCRIPT).not.toMatch(/innerHTML|insertAdjacentHTML|document\.write/);
    expect(a.count()).toBe('1 client');
  });

  it('[R201] servi à part, chargé au seul geste, une seule fois, jamais gardé ; les budgets tiennent ; la page reste accessible', async () => {
    expect(AGENT_APP_FILES['/app/clients.js']).toBe(CLIENTS_SCRIPT);
    expect(AGENT_APP_SHELL).not.toContain('/app/clients.js');
    const served = handleAgentApp(new Request('https://x.test/app/clients.js'))!;
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toContain('text/javascript');
    expect(budgetProblems({ html: '', js: CLIENTS_SCRIPT }, BUDGETS.page)).toEqual([]);
    expect(budgetProblems({ html: HTML, css: CSS, js: JS }, BUDGETS.application)).toEqual([]);
    expect(htmlProblems(HTML)).toEqual([]);
    // La coquille ne porte ni la liste ni la recherche : seulement l'onglet, l'écran vide et le chargeur.
    expect(JS).not.toContain('Chercher par nom');
    const a = await run();
    expect(a.scripts()).toHaveLength(0);
    await a.click(a.els['clients-ouvrir']!);
    await a.click(a.els['outils-ouvrir']!);
    await a.click(a.els['clients-ouvrir']!);
    expect(a.scripts()).toHaveLength(1);
    // Le nom reste local ; le téléphone n’emprunte que sa porte POST privée.
    expect(CLIENTS_SCRIPT.match(/'\/v1\/[^']*'/g)?.sort()).toEqual(["'/v1/fiches'", "'/v1/fiches/recherche'"]);
    // L'onglet est le deuxième, entre la journée et les outils, dans la même forme que les autres.
    expect([...HTML.matchAll(/<button id="([a-z]+)-ouvrir" type="button" class="discret"><svg viewBox="0 0 24 24" aria-hidden="true">/g)].map((m) => m[1])).toEqual(['journee', 'clients', 'outils', 'chiffres']);
  });
});

describe('DS003b1 · retrouver un client par téléphone complet au seul geste', () => {
  const PATH = '/v1/fiches/recherche';
  const PHONE = '06 00 00 00 01';
  const summary = (id = 'p-telephone', firstName = 'ClientTelephoneInvente') => ({ id, firstName, lastName: 'ExempleInventé', lastContactAt: '2026-11-02T09:00:00.000Z' });
  const page = (items: unknown[] = [summary()], more = false) => ok({ items, more });
  const opened = async (answer: Answer | null = page()) => {
    const a = await run({ [PATH]: answer }); await a.click(a.els['clients-ouvrir']!); return a;
  };

  it('[R16] [R13] le champ est identifié ; la frappe ne fait rien partir ; le formulaire POST reste dans son corps', async () => {
    const a = await opened(page([summary('p_telephone')]));
    expect(a.searches()).toHaveLength(0);
    await a.typePhone(PHONE);
    expect(a.phone().attributes).toMatchObject({ type: 'tel', inputmode: 'tel', autocomplete: 'off', maxlength: '40' });
    expect(a.body().all().find((e) => e.attributes.for === 'clients-telephone')?.textContent).toBe('Téléphone complet');
    expect(a.names()).toEqual([]); expect(a.searches()).toHaveLength(0);
    const button = a.body().all().find((e) => e.tagName === 'button' && e.textContent === 'Rechercher')!;
    let prevented = false; button.listeners.click!({ preventDefault() { prevented = true; } }); await settle(); expect(prevented).toBe(true);
    expect(a.searches()).toHaveLength(1);
    const request = a.searches()[0]!;
    expect(request.init?.method).toBe('POST'); expect(JSON.parse(request.init?.body as string)).toEqual({ phone: PHONE });
    expect(a.names()).toEqual(['ClientTelephoneInvente ExempleInventé']);
    expect(a.count()).toBe('1 client trouvé.');
    expect(a.rows()[0]!.textContent).toContain('Dernier échange le 02/11/2026');
    expect(JSON.stringify([a.calls, a.states, [...a.storage], a.title()])).not.toContain(PHONE);
    expect(CLIENTS_SCRIPT).not.toMatch(/localStorage|sessionStorage|console\.|history\.|location\.|XMLHttpRequest/);
    await a.click(a.rows()[0]!.children[0]!);
    expect(a.calls).toContain('/v1/fiches/p_telephone/resume');
    await a.click(a.els.retour!);
    expect(a.names()).toHaveLength(5); expect(a.phone().value).toBe(''); expect(a.searches()).toHaveLength(1);
  });

  it.each(['', '   ', '1'.repeat(41)])('[R13] une saisie vide ou trop longue ne part pas : %j', async (text) => {
    const a = await opened(); await a.typePhone(text); await a.searchPhone();
    expect(a.searches()).toHaveLength(0); expect(a.els['clients-etat']!.textContent).toBe('Saisissez un numéro de téléphone complet.');
  });

  it('[R16] modifier la saisie retire le résultat ; le nouveau geste gagne même si l’ancienne réponse arrive ensuite', async () => {
    let old!: (r: Response) => void;
    const a = await opened(() => new Promise<Response>((resolve) => { old = resolve; }));
    await a.typePhone(PHONE); await a.searchPhone(); await a.searchPhone();
    expect(a.searches()).toHaveLength(1);
    await a.typePhone('06 00 00 00 02');
    expect(a.names()).toEqual([]); expect(a.count()).toBe('');
    a.table[PATH] = page([summary('p-recent', 'NouveauResultatInvente')]); await a.searchPhone();
    expect(a.searches()).toHaveLength(2); expect(a.names()).toEqual(['NouveauResultatInvente ExempleInventé']);
    old(await page([summary('p-ancien', 'AncienResultatInvente')])()); await settle();
    expect(a.names()).toEqual(['NouveauResultatInvente ExempleInventé']); expect(a.searches()).toHaveLength(2);
    await a.typePhone('06 00 00 00 03');
    expect(a.names()).toEqual([]); expect(a.count()).toBe('');
  });

  it('[R16] revenir au nom annule le téléphone en attente et conserve la recherche locale et à l’oreille', async () => {
    let done!: (r: Response) => void;
    const a = await opened(() => new Promise<Response>((resolve) => { done = resolve; }));
    await a.typePhone(PHONE); await a.searchPhone(); await a.type('elodie');
    expect(a.names()).toEqual(['Élodie Exemple']); expect(a.phone().value).toBe(''); expect(a.count()).toBe('1 sur 5');
    done(await page()()); await settle(); expect(a.names()).toEqual(['Élodie Exemple']);
    expect(a.searches()).toHaveLength(1); expect(a.reads()).toBe(1);
    await a.typePhone(PHONE);
    expect(a.body().all().find((e) => e.attributes.id === 'clients-chercher')!.value).toBe('');
  });

  it.each(['sortie', 'retour', 'déconnexion'] as const)('[R16] une réponse de l’écran quitté ne revient pas après %s', async (gesture) => {
    let done!: (r: Response) => void;
    const a = await opened(() => new Promise<Response>((resolve) => { done = resolve; }));
    await a.typePhone(PHONE); await a.searchPhone(); await a.click(a.els['outils-ouvrir']!);
    expect(a.body().children).toHaveLength(0);
    if (gesture === 'retour') await a.click(a.els['clients-ouvrir']!);
    if (gesture === 'déconnexion') await a.click(a.els.sortir!);
    done(await page()()); await settle();
    if (gesture === 'retour') { expect(a.names()).toHaveLength(5); expect(a.phone().value).toBe(''); }
    else expect(a.body().children).toHaveLength(0);
    expect(a.body().textContent).not.toContain('ClientTelephoneInvente'); expect(a.searches()).toHaveLength(1);
  });

  it('[R16] une séance remplacée ignore la réponse même si l’écran Clients est rouvert', async () => {
    let done!: (r: Response) => void;
    const a = await opened(() => new Promise<Response>((resolve) => { done = resolve; }));
    await a.typePhone(PHONE); await a.searchPhone(); await a.click(a.els['outils-ouvrir']!); await a.click(a.els.sortir!);
    a.els.cle!.value = 'j'.repeat(40); a.els['form-connexion']!.listeners.submit!({ preventDefault() {} }); await settle();
    await a.click(a.els['clients-ouvrir']!);
    done(await page()()); await settle();
    expect(a.names()).toHaveLength(5); expect(a.body().textContent).not.toContain('ClientTelephoneInvente');
    expect(a.phone().value).toBe(''); expect(a.searches()).toHaveLength(1); expect(a.storage.get('aimmo.cle')).toBe('j'.repeat(40));
  });

  it.each(['vue', 'séance'] as const)('[R16] les anciens boutons et formulaire n’appellent rien avec la nouvelle %s', async (change) => {
    const a = await opened(), oldRow = a.rows()[0]!.children[0]!.listeners.click!;
    const oldButton = a.body().all().find((e) => e.tagName === 'button' && e.textContent === 'Rechercher')?.listeners.click;
    const oldSubmit = a.body().all().find((e) => e.attributes.id === 'clients-telephone-form')?.listeners.submit;
    expect(oldButton).toBeDefined(); expect(oldSubmit).toBeDefined();
    await a.click(a.els['outils-ouvrir']!);
    if (change === 'séance') {
      await a.click(a.els.sortir!); a.els.cle!.value = 'j'.repeat(40);
      a.els['form-connexion']!.listeners.submit!({ preventDefault() {} }); await settle();
    }
    await a.click(a.els['clients-ouvrir']!); await a.typePhone(PHONE);
    const before = a.calls.length;
    for (const handler of [oldButton!, oldSubmit!, oldRow]) handler({ preventDefault() {} });
    await settle(); expect(a.calls).toHaveLength(before); expect(a.searches()).toHaveLength(0);
    expect(a.els.clients!.hidden).toBe(false); expect(a.els['clients-etat']!.textContent).toBe('Recherche par téléphone. Appuyez sur Rechercher.');
  });

  it('[R16] un ancien bouton de suite ne redessine pas les noms sur les nouveaux résultats téléphone', async () => {
    const people = Array.from({ length: 60 }, (_, i) => person(i, 'NomInvente' + i, 'Exemple', null));
    const a = await run({ '/v1/fiches': ok(people), [PATH]: page() }); await a.click(a.els['clients-ouvrir']!);
    const oldMore = a.list().all().find((e) => e.tagName === 'button' && e.textContent.startsWith('Voir la suite'))!.listeners.click!;
    await a.click(a.els['outils-ouvrir']!); await a.click(a.els['clients-ouvrir']!); await a.typePhone(PHONE); await a.searchPhone();
    oldMore({}); await settle();
    expect(a.names()).toEqual(['ClientTelephoneInvente ExempleInventé']); expect(a.count()).toBe('1 client trouvé.'); expect(a.searches()).toHaveLength(1);
  });

  it('[R16] un 409 vide la liste et demande un nouveau geste ; rien ne repart automatiquement', async () => {
    const a = await opened(async () => Response.json({ ok: false, code: 'search_changed' }, { status: 409 }));
    await a.typePhone(PHONE); await a.searchPhone();
    expect(a.names()).toEqual([]); expect(a.count()).toBe('');
    expect(a.els['clients-etat']!.textContent).toBe('La liste a changé. Relancez la recherche.');
    await settle(); expect(a.searches()).toHaveLength(1);
    a.table[PATH] = page(); await a.searchPhone(); expect(a.searches()).toHaveLength(2); expect(a.names()).toHaveLength(1);
  });

  it.each([
    [400, 'Saisissez un numéro de téléphone complet.'],
    [403, 'Cette recherche n’est pas autorisée.'],
    [500, 'La recherche est indisponible. Réessayez.'],
  ] as const)('[R13] un refus %s dit son secours sans refléter le corps privé', async (status, message) => {
    const a = await opened(async () => Response.json({ ok: false, code: 'terme-invente ' + PHONE, reason: PHONE }, { status }));
    await a.typePhone(PHONE); await a.searchPhone();
    expect(a.names()).toEqual([]); expect(a.count()).toBe(''); expect(a.els['clients-etat']!.textContent).toBe(message);
    expect(a.body().textContent).not.toContain(PHONE); expect(a.searches()).toHaveLength(1);
  });

  it('[R13] réseau perdu ou clé refusée ne deviennent jamais un faux résultat vide', async () => {
    const a = await opened(null); await a.typePhone(PHONE); await a.searchPhone();
    expect(a.names()).toEqual([]); expect(a.count()).toBe(''); expect(a.els['clients-etat']!.textContent).toBe('Pas de réseau. Relancez la recherche.');
    const b = await opened(async () => Response.json({ ok: false, code: 'unauthorized' }, { status: 401 }));
    await b.typePhone(PHONE); await b.searchPhone();
    expect(b.els.connexion!.hidden).toBe(false); expect(b.body().children).toHaveLength(0); expect(b.storage.get('aimmo.cle')).toBeUndefined();
  });

  it('[R16] cinquante synthèses dans l’ordre serveur ; more invite à affiner sans total ni suite à télécharger', async () => {
    const items = Array.from({ length: 50 }, (_, i) => summary('p-phone-' + i, 'ClientInvente' + i));
    const a = await opened(page(items, true)); await a.typePhone(PHONE); await a.searchPhone();
    expect(a.names()).toEqual(items.map((p) => p.firstName + ' ' + p.lastName));
    expect(a.count()).toBe('50 clients affichés. Affinez la recherche.');
    expect(a.list().all().filter((e) => e.tagName === 'button')).toHaveLength(50); expect(a.searches()).toHaveLength(1);
    a.table[PATH] = page([], false); await a.searchPhone(); expect(a.count()).toBe('Aucun client avec ce numéro.');
  });

  it.each([
    { label: 'plus de cinquante lignes', data: { items: Array.from({ length: 51 }, () => summary()), more: true } },
    { label: 'more non booléen', data: { items: [summary()], more: 'oui' } }, { label: 'more absent', data: { items: [summary()] } },
    { label: 'liste absente', data: { items: null, more: false } }, { label: 'identifiant invalide', data: { items: [summary('../secret')], more: false } },
    { label: 'ligne nulle', data: { items: [null], more: false } },
  ])('[R13] une réponse mal formée ne montre aucune ancienne fiche : $label', async ({ data }) => {
    const a = await opened(ok(data)); await a.typePhone(PHONE); await a.searchPhone();
    expect(a.names()).toEqual([]); expect(a.count()).toBe(''); expect(a.els['clients-etat']!.textContent).toBe('La recherche est indisponible. Réessayez.');
  });

  it('[R13] les noms sont du texte ; seul le résumé utile est repris dans les lignes', async () => {
    const a = await opened(page([{ ...summary('p-hostile', INJECTED), phone: PHONE, address: 'Adresse privée inventée' }]));
    await a.typePhone(PHONE); await a.searchPhone();
    expect(a.names()).toEqual([INJECTED + ' ExempleInventé']); expect(a.body().all().some((e) => e.tagName === 'img')).toBe(false);
    expect(a.body().textContent).not.toContain(PHONE); expect(a.body().textContent).not.toContain('Adresse privée inventée');
  });
});
