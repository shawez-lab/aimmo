import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { Acces, FicheClient, FicheUnique, RendezVous, SqlJournalStore, Visites, applyMigrations, fromSyncSqlite, horsLigne, type SqlDatabase, type Viewer } from '@aimmo/core';
import { BUDGETS, budgetProblems } from '../../core/src/design/audit.ts';
import { NATIVE_APP_JS } from '../app/fichiers.ts';
import { HORS_LIGNE_DB, HORS_LIGNE_SCRIPT, PRIVE } from '../app/hors-ligne.ts';
import { AGENT_APP_FILES, AGENT_APP_SHELL } from '../src/agent-app.ts';
import { BATCH_LIMIT, MAX_SAISIES_BODY_BYTES, horsLigneRoutes } from '../src/hors-ligne.ts';
import { handleRequest, sha256Hex, type ApiConfig } from '../src/index.ts';
import { visitImagesOf, type Env } from '../src/worker.ts';
import { encodeJpeg } from '../../core/test/jpeg-essai.ts';
import { loadMigrations } from '../../core/test/migrations.ts';
import { describeWithSqlite, openMemoryDatabase } from '../../core/test/sqlite.ts';
import { FakeElement, fakeDocument, pageIds } from './fake-dom.ts';

// AU018 · Tout est inventé : réseau, agents, vendeuse, acquéreuse, bien, clé, images.
const KEY = 'k'.repeat(40);
const KEY_B = 'b'.repeat(40);
const HTML = AGENT_APP_FILES['/app/']!;
const APP = AGENT_APP_FILES['/app/app.js']!;
const OFFLINE = AGENT_APP_FILES['/app/hors-ligne.js']!;
// Lundi 7 décembre 2026, 9 h à Paris.
const MONDAY_9H = Date.parse('2026-12-07T08:00:00.000Z');
const HOUR = 3_600_000;
const MIN = 60_000;
const WEEK = { weekly: [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, from: '09:00', to: '19:00' })) };

type Luma = horsLigne.Luma;
const W = 64;
const scene = (f: (v: number) => number = (v) => v): Luma => {
  const luma = new Uint8Array(W * W);
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      const v = 128 + 70 * Math.sign(Math.sin(x * 0.7) * Math.sin(y * 0.7)) + (x - 32) * 1.5;
      luma[y * W + x] = Math.max(0, Math.min(255, Math.round(f(v))));
    }
  return { width: W, height: W, luma };
};
const blur = (img: Luma): Luma => {
  const out = new Uint8Array(W * W);
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      let s = 0;
      let n = 0;
      for (let dy = -4; dy <= 4; dy++)
        for (let dx = -4; dx <= 4; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= W) continue;
          s += img.luma[yy * W + xx]!;
          n++;
        }
      out[y * W + x] = Math.round(s / n);
    }
  return { width: W, height: W, luma: out };
};
const dark = scene((v) => v * 0.25);
const bright = scene((v) => v * 2.2);

/**
 * Un IndexedDB inventé, gardé hors de l'application : il survit quand on la ferme et la rouvre. Comme le vrai, ses
 * transactions d'écriture passent l'une après l'autre, même venues de deux onglets ; une requête répond plus tard, et la
 * transaction ne finit qu'une fois ses requêtes servies, celles faites dans une réponse comprises.
 */
const locks = new WeakMap<Map<string, unknown>, Promise<void>>();
function fakeIndexedDb(data: Map<string, unknown>, beforeRead?: (key: string) => void) {
  const db = {
    createObjectStore: () => ({}),
    transaction: () => {
      const t: Record<string, any> = {};
      const waiting: (() => void)[] = [];
      let active = false;
      let pending = 0;
      let release: () => void = () => undefined;
      const finish = () => {
        if (pending === 0) setTimeout(() => (t.oncomplete?.(), release()), 0);
      };
      const request = (run: () => unknown) => {
        const r: Record<string, any> = {};
        pending++;
        const go = () => {
          r.result = run();
          setTimeout(() => {
            r.onsuccess?.();
            pending--;
            finish();
          }, 0);
        };
        if (active) go();
        else waiting.push(go);
        return r;
      };
      t.objectStore = () => ({
        get: (k: string) => request(() => { beforeRead?.(k); return data.has(k) ? structuredClone(data.get(k)) : undefined; }),
        put: (v: unknown, k: string) => request(() => void data.set(k, structuredClone(v))),
        delete: (k: string) => request(() => void data.delete(k)),
      });
      const before = locks.get(data) ?? Promise.resolve();
      locks.set(
        data,
        before.then(
          () =>
            new Promise<void>((done) => {
              release = done;
              setTimeout(() => {
                active = true;
                waiting.splice(0).forEach((go) => go());
                finish();
              }, 0);
            }),
        ),
      );
      return t;
    },
  };
  return {
    open: () => {
      const req: Record<string, any> = { result: db };
      setTimeout(() => {
        req.onupgradeneeded?.();
        req.onsuccess?.();
      }, 0);
      return req;
    },
  };
}

/**
 * L'appareil photo inventé : un « fichier » porte son image (et sa taille, 1 280 points sur 960 par défaut) ; la toile
 * la rend en couleurs, point pour point, et en fait un JPEG inventé qui garde son image.
 */
type Shot = { luma: Luma; width?: number; height?: number };
const camera = {
  createImageBitmap: async (file: Shot) => ({ width: file.width ?? 1280, height: file.height ?? 960, src: file.luma, close: () => undefined }),
  OffscreenCanvas: class {
    px: Uint8ClampedArray;
    constructor(
      public width: number,
      public height: number,
    ) {
      this.px = new Uint8ClampedArray(width * height * 4);
    }
    getContext() {
      const c = this;
      let src: Luma | null = null;
      return {
        drawImage: (b: { src: Luma }) => void (src = b.src),
        getImageData: (_x: number, _y: number, w: number, h: number) => {
          const data = new Uint8ClampedArray(w * h * 4);
          const l = src!.luma;
          const cols = Array.from({ length: w }, (_, x) => Math.floor((x * src!.width) / w));
          for (let y = 0, k = 0; y < h; y++) {
            const row = Math.floor((y * src!.height) / h) * src!.width;
            for (let x = 0; x < w; x++, k += 4) {
              const v = l[row + cols[x]!]!;
              data[k] = v;
              data[k + 1] = v;
              data[k + 2] = v;
              data[k + 3] = 255;
            }
          }
          return { data };
        },
        putImageData: (img: { data: Uint8ClampedArray }) => void c.px.set(img.data),
      };
    }
    async convertToBlob(o: { type: string }) {
      const gray = new Uint8Array(this.width * this.height);
      for (let i = 0; i < gray.length; i++) gray[i] = this.px[4 * i]!;
      const bytes = encodeJpeg({ width: this.width, height: this.height, luma: gray });
      return { type: o.type, size: bytes.length, width: this.width, height: this.height, luma: { width: this.width, height: this.height, luma: gray }, arrayBuffer: async () => bytes.slice().buffer };
    }
  },
};

/**
 * La caméra inventée du téléphone : elle sait (ou non) régler sa lumière ; chaque prise rend la scène plus sombre ou
 * plus claire selon la lumière réglée. Elle note les lumières demandées et si elle a été fermée.
 */
type FakeCam = ReturnType<typeof fakeCam>;
function fakeCam(caps: { min: number; max: number } | null) {
  const asked: number[] = [];
  let ev = 0;
  let stopped = 0;
  const light: Record<number, number> = { [-2]: 0.25, 0: 1, 2: 2.2 };
  const track = {
    getCapabilities: () => (caps ? { exposureCompensation: { ...caps, step: 1 } } : {}),
    getSettings: () => ({ exposureCompensation: ev }),
    applyConstraints: async (c: { advanced: { exposureCompensation: number }[] }) => void asked.push((ev = c.advanced[0]!.exposureCompensation)),
    stop: () => void (stopped += 1),
  };
  const stream = { getVideoTracks: () => [track], getTracks: () => [track] };
  return {
    asked,
    stopped: () => stopped,
    mediaDevices: { getUserMedia: async () => stream },
    ImageCapture: class {
      async takePhoto() {
        const f = light[ev] ?? 1;
        return { luma: scene((v) => v * f), width: 1280, height: 960 };
      }
    },
  };
}

const packOf = (idb: Map<string, unknown>): horsLigne.OfflinePack | null => {
  const k = [...idb.keys()].find((x) => x.startsWith(`${HORS_LIGNE_DB.paquet}:`));
  return k ? (idb.get(k) as horsLigne.OfflinePack) : null;
};
const settle = async () => {
  for (let i = 0; i < 40; i++) await new Promise((r) => setTimeout(r, 0));
};

/**
 * `app` : les appels passent par l'adaptateur réel (`handleRequest`), le rangement tiré de `MEDIA` comme dans le Worker
 * (AU103b) ; sinon, les routes sont appelées directement avec le rangement inventé.
 */
async function setup(opts: { app?: Pick<Env, 'MEDIA'> } = {}) {
  const db: SqlDatabase = fromSyncSqlite(openMemoryDatabase());
  await applyMigrations(db, loadMigrations());
  let clock = MONDAY_9H;
  const now = (): Date => new Date(clock);
  const journal = new SqlJournalStore(db);
  const store = new FicheClient(db, { now });
  const fiche = new FicheUnique(db, store, { now });
  const acces = new Acces(db, store, fiche, journal, { now });
  const rdv = new RendezVous(db, journal, { now });
  const visites = new Visites(db, journal, acces, { diffusion: { canDiffuse: async () => ({ allowed: true, reason: 'allowed' }) }, rendezVous: rdv, now });
  const network = await store.createNetwork('Réseau test');
  const alex = await store.createAgent({ networkId: network.id, firstName: 'Alex', lastName: 'Agent' });
  const sam = await store.createAgent({ networkId: network.id, firstName: 'Sam', lastName: 'Bienveillant' });
  const agent: Viewer = { role: 'agent', userId: alex.id, networkId: network.id };
  const bea = await store.createAgent({ networkId: network.id, firstName: 'Béa', lastName: 'Agente' });
  const agentB: Viewer = { role: 'agent', userId: bea.id, networkId: network.id };
  const direction: Viewer = { role: 'direction', userId: 'd1', networkId: network.id };
  await rdv.setAvailability(agent, WEEK);
  await visites.createSlipTemplate(direction, 'Bon de visite : {{visiteur.nom}} visite {{bien.reference}} le {{visite.date}}.');
  const seller = await store.createPerson({ networkId: network.id, agentId: sam.id, firstName: 'Victorine', lastName: 'Vendeuse' });
  await store.addIdentifier({ networkId: network.id, personId: seller.id, kind: 'email', value: 'victorine.vendeuse@example.test' });
  const property = await store.createProperty({ networkId: network.id, agentId: sam.id, reference: 'B1', kind: 'land', city: 'Talant', priceEur: 90_000, surfaceM2: 800, rooms: 0, status: 'available' });
  const buyer = await store.createPerson({ networkId: network.id, agentId: alex.id, firstName: 'Inès', lastName: 'Durandal' });
  await store.addIdentifier({ networkId: network.id, personId: buyer.id, kind: 'phone', value: '06 12 34 56 78' });
  const project = await store.createProject({ networkId: network.id, agentId: alex.id, personId: buyer.id, kind: 'buy' });
  const r = await visites.schedule(agent, { propertyId: property.id, projectId: project.id, start: new Date(MONDAY_9H + 24 * HOUR + 90 * MIN) });
  if (!r.ok) throw new Error(r.code);
  const visitId = r.visit.appointment.id;
  const visitStart = Date.parse(r.visit.appointment.start_at);
  // Le rangement des images entières, inventé : ce qui y est rangé, sous sa clé.
  const media = new Map<string, { bytes: Uint8Array; type: string }>();
  const s: { db: SqlDatabase; journal: SqlJournalStore; now: () => Date; images: horsLigne.VisitImageStore | null } = {
    db,
    journal,
    now,
    images: { put: async (key: string, bytes: Uint8Array, type: string) => void media.set(key, { bytes: bytes.slice(), type }) },
  };
  const keys = new Map<string, string>([agent, agentB, direction].map((v, i) => [v.userId, `test-cle-au103b-${i}-aaaaaaaaaaaaaaaaaaaaaaaaaaaa`]));
  const roles = [agent, agentB, direction];
  const config: ApiConfig | null = opts.app
    ? {
        db,
        apiKeys: JSON.stringify(await Promise.all(roles.map(async (v) => ({ sha256: await sha256Hex(keys.get(v.userId)!), networkId: v.networkId, role: v.role, userId: v.userId })))),
        mode: 'essai',
        now,
        horsLigne: { images: visitImagesOf(opts.app) },
      }
    : null;
  /** Les réponses des dépôts d'images, dans l'ordre. */
  const deposits: { status: number; code: unknown }[] = [];
  const call = async (viewer: Viewer, method: 'GET' | 'POST', url: string, body?: string | Uint8Array, headers: Record<string, string> = {}) => {
    if (config) {
      const init: RequestInit = { method, headers: { 'content-type': 'application/json', ...headers, authorization: `Bearer ${keys.get(viewer.userId)}` } };
      if (body !== undefined) init.body = body;
      const r = await handleRequest(new Request(`https://api.example.test${url}`, init), config);
      if (url.startsWith('/v1/hors-ligne/photos/')) deposits.push({ status: r.status, code: ((await r.clone().json()) as { code?: unknown }).code });
      return r;
    }
    const path = new URL(url, 'https://api.example.test').pathname.replace(/^\/v1/, '');
    const route = horsLigneRoutes().find((x) => x.method === method && x.pattern.test(path));
    if (!route) throw new Error(`route absente : ${method} ${path}`);
    const params = (route.pattern.exec(path) ?? []).slice(1);
    const init: RequestInit = { method, headers: { 'content-type': 'application/json', ...headers } };
    if (body !== undefined) init.body = body;
    return route.handle(s, viewer, params, new Request(`https://api.example.test${url}`, init));
  };
  const count = async (t: string) => (await db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`))!.n;
  return { db, journal, media, deposits, services: s, agent, agentB, direction, visitId, visitStart, call, count, setClock: (t: number) => (clock = t), clock: () => clock };
}
type World = Awaited<ReturnType<typeof setup>>;

/**
 * Le téléphone : l'application et la visite sans réseau, chargées comme la page les charge. `network` décide si le
 * réseau répond ; `loseAnswer` fait perdre la réponse d'un envoi après que le serveur l'a reçu.
 */
async function phone(w: World, idb: Map<string, unknown>, net: { network: boolean; firstUuid?: string; camera?: FakeCam; loseAnswer?: boolean; hold?: Promise<void>; decode?: Promise<void>; dropPack?: boolean; refuseMe?: boolean; holdDay?: Promise<void>; native?: boolean; pauseInitialRender?: number; paused?: () => void; holdEncrypt?: Promise<void>; encryptStarted?: () => void; holdDecrypt?: Promise<void>; decryptStarted?: () => void; privateDraw?: (value: string) => void }, who: { key: string; viewer?: Viewer } = { key: KEY }) {
  const viewer = who.viewer ?? w.agent;
  const { els, listeners, document } = fakeDocument(pageIds(HTML));
  const winListeners: Record<string, () => void> = {};
  const calls: string[] = [];
  const bodies: unknown[] = [];
  const later: { f: () => unknown; done: boolean }[] = [];
  /** Les attentes longues échues : chacune une fois, sans celles qu'elles posent elles-mêmes. */
  const fire = async () => {
    for (const t of later.filter((x) => !x.done)) {
      t.done = true;
      await t.f();
    }
  };
  let uuids = 0;
  const NowDate = class extends Date {
    constructor(...a: unknown[]) {
      if (a.length) super(...(a as [string]));
      else super(w.clock());
    }
    static override now() {
      return w.clock();
    }
  };
  // Les calculs de chiffrement et d'empreinte sont réels et prennent leur temps : l'attente des tests les attend.
  let inflight = 0;
  const subtle = new Proxy(crypto.subtle, {
    get: (t, k) => {
      const f = (t as unknown as Record<string | symbol, unknown>)[k];
      return typeof f === 'function' ? (...a: unknown[]) => {
        const run = () => (inflight++, (f.apply(t, a) as Promise<unknown>).finally(() => inflight--));
        if (k === 'encrypt' && net.holdEncrypt) { net.encryptStarted?.(); return net.holdEncrypt.then(run); }
        if (k === 'decrypt' && net.holdDecrypt) { net.decryptStarted?.(); return net.holdDecrypt.then(run); }
        return run();
      } : f;
    },
  });
  const stub = (data: unknown) => Response.json({ ok: true, mode: 'essai', data });
  let renderReads = 0;
  const ctx: Record<string, unknown> = {
    document,
    Intl,
    Date: NowDate,
    JSON,
    Uint8Array,
    btoa,
    indexedDB: fakeIndexedDb(idb, (key) => {
      if (key.startsWith(HORS_LIGNE_DB.paquet + ':')) {
        renderReads++;
        if (net.pauseInitialRender && renderReads >= 2 && renderReads <= net.pauseInitialRender + 1) {
          net.paused?.(); (ctx.AIMMO_NATIVE_PAUSE as () => void)();
        }
      }
    }),
    ...camera,
    createImageBitmap: async (file: Shot) => (net.decode && (await net.decode), camera.createImageBitmap(file)),
    TextEncoder,
    TextDecoder,
    atob,
    crypto: { subtle, getRandomValues: (a: Uint8Array) => crypto.getRandomValues(a), randomUUID: () => {
      uuids++;
      return uuids === 1 && net.firstUuid ? net.firstUuid : `7d1c2b3a-2222-4a2b-8c3d-${String(Math.floor(Math.random() * 1e6)).padStart(6, '0')}${String(uuids).padStart(6, '0')}`;
    } },
    // Les attentes longues sont gardées, pas lancées : le test les déclenche quand il avance l'horloge.
    setTimeout: (f: () => void, ms: number) => (ms === 0 ? setTimeout(f, 0) : (later.push({ f, done: false }), later.length)),
    clearTimeout: (id: number) => void (later[id - 1] && (later[id - 1]!.done = true)),
    localStorage: { getItem: () => who.key, setItem: () => undefined, removeItem: () => undefined },
    addEventListener: (n: string, f: () => void) => (winListeners[n] = f),
    navigator: { serviceWorker: { register: () => Promise.resolve({}) }, ...(net.camera ? { mediaDevices: net.camera.mediaDevices } : {}) },
    ...(net.camera ? { ImageCapture: net.camera.ImageCapture } : {}),
    fetch: async (url: string, init: { method?: string; body?: string | Uint8Array; headers?: Record<string, string> } = {}) => {
      const method = (init.method ?? 'GET') as 'GET' | 'POST';
      // Seuls les appels qui atteignent le réseau sont comptés.
      if (!net.network) throw new TypeError('hors ligne');
      calls.push(`${method} ${url}`);
      bodies.push(init.body);
      expect(init.headers?.authorization).toBe(`Bearer ${who.key}`);
      if (url.startsWith('/v1/hors-ligne/')) {
        if (net.dropPack) throw new TypeError('hors ligne');
        if (method === 'POST' && net.hold) await net.hold;
        // Le serveur au travail compte comme un calcul en cours : l'attente des tests attend sa réponse.
        inflight++;
        const r = await w.call(viewer, method, url, init.body, init.headers?.['content-type'] ? { 'content-type': init.headers['content-type'] } : {}).finally(() => inflight--);
        if (net.loseAnswer && method === 'POST') throw new TypeError('réponse perdue');
        return r;
      }
      if (url === '/v1/plan-du-jour' && net.holdDay) await net.holdDay;
      if (url === '/v1/moi') return net.refuseMe ? Response.json({ ok: false }, { status: 401 }) : stub({ role: 'agent', firstName: 'Alex' });
      if (url === '/v1/rendez-vous/jour') return stub({ day: '2026-12-08', appointments: [] });
      if (url === '/v1/contacts-chauds') return stub({ contacts: [] });
      return stub(null);
    },
  };
  if (net.native) {
    ctx.AIMMO_NATIVE_AUTH = { get: (slot: string) => slot === 'primary' ? who.key : null, forget: async () => {}, set: async () => {}, replace: async () => {} };
    ctx.AIMMO_NATIVE_READY = Promise.resolve();
    ctx.Event = Event;
    ctx.dispatchEvent = (event: Event) => { winListeners[event.type]?.(); return true; };
    ctx.localStorage = { getItem: (name: string) => name === 'aimmo.cle' ? who.key : null, setItem: () => {}, removeItem: () => {} };
  }
  if (net.privateDraw) {
    const create = document.createElement;
    document.createElement = (tag: string) => {
      const element = create(tag), append = element.appendChild.bind(element);
      element.appendChild = (child: FakeElement) => { if (element.className === 'prive-detail') net.privateDraw!(child.textContent); return append(child); };
      return element;
    };
  }
  runInNewContext(net.native ? NATIVE_APP_JS : APP, ctx);
  // La page ne charge pas la visite sans réseau : l'application la demande quand elle sert, et l'appareil la sert.
  const loads: string[] = [];
  const settle = async () => {
    // Quarante tours, puis de nouveau quarante tant qu'un calcul réel était en cours pendant les précédents.
    for (let round = 0, again = true; again && round < 200; round++) {
      again = false;
      for (let i = 0; i < 40; i++) {
        if (inflight > 0) again = true;
        await new Promise((r) => setTimeout(r, inflight > 0 ? 2 : 0));
        for (const e of els['hors-ligne']!.all()) {
          if (e.tagName !== 'script' || e.attributes['data-lu']) continue;
          e.setAttribute('data-lu', '1');
          loads.push(e.attributes.src!);
          if (!ctx.AimmoHorsLigne) runInNewContext(OFFLINE, ctx);
          e.listeners.load!({});
        }
      }
    }
  };
  listeners.DOMContentLoaded!();
  await settle();
  const root = () => els['hors-ligne']!;
  const find = (tag: string, text?: string | RegExp) =>
    root().all().find((e) => e.tagName === tag && (text === undefined || (typeof text === 'string' ? e.textContent === text : text.test(e.textContent))));
  const click = async (b: FakeElement | undefined) => {
    if (!b) throw new Error('bouton absent');
    b.listeners.click!({});
    await settle();
  };
  const H = (ctx.AimmoHorsLigne ?? { pending: async () => [], refused: async () => [] }) as { pending: (o?: string) => Promise<unknown[]>; refused: () => Promise<unknown[]> };
  return { els, ctx, calls, bodies, later, fire, tick: settle, focus: async () => (winListeners.focus?.(), await settle()), loads, root, find, click, H, online: async () => (winListeners.online?.(), await settle()) };
}

describeWithSqlite('AU018 · la visite sans réseau, de la préparation à l’envoi', () => {
  it('[R276] [R277] [R278] préparée avec du réseau, la visite s’ouvre en mode avion ; notes et photos survivent à la fermeture et partent une seule fois', async () => {
    const w = await setup();
    const idb = new Map<string, unknown>();
    // Mardi, 8 h : l'agent ouvre l'application avec du réseau. Le paquet du jour se prépare seul.
    w.setClock(w.visitStart - 2 * HOUR);
    const online = await phone(w, idb, { network: true });
    expect(online.els.accueil!.hidden).toBe(false);
    expect(online.calls).toContain('GET /v1/hors-ligne/paquet');
    expect(online.loads).toEqual(['/app/hors-ligne.js']);
    expect(online.els.accueil!.all().some((e) => e.textContent === 'Mes visites sans réseau')).toBe(true);
    const pack = packOf(idb)!;
    expect(pack.appointments.map((a) => a.appointmentId)).toEqual([w.visitId]);
    // Rien d'un client sur le téléphone [R278].
    expect(JSON.stringify([...idb.values()])).not.toMatch(/Inès|Durandal|Victorine|Vendeuse|06 12|example\.test/);

    // Dans le terrain, sans réseau : l'application se rouvre sur la visite préparée, pas sur « Pas de réseau ».
    w.setClock(w.visitStart + 10 * MIN);
    const field = await phone(w, idb, { network: false });
    expect(field.els.connexion!.hidden).toBe(true);
    expect(field.els.erreur!.hidden).toBe(true);
    expect(field.root().hidden).toBe(false);
    expect(field.find('h3', /^Visite/)!.textContent).toMatch(/^Visite à 10:30 · B1, Talant$/);
    expect(field.find('p', /^Avant de repartir, il manque : Vue d’ensemble, Accès, Limites/)).toBeDefined();
    // Une note.
    field.find('textarea')!.value = '  Terrain en pente douce, accès par le chemin communal.  ';
    await field.click(field.find('button', 'Garder la note'));
    // Une photo floue est refusée sur place, avec la consigne ; rien n'est gardé.
    const inputs = () => field.root().all().filter((e) => e.tagName === 'input' && e.attributes.type === 'file');
    const shoot = async (one: Luma, two: Luma) => {
      const [a, b] = inputs();
      (a as unknown as { files: unknown[] }).files = [{ luma: one }];
      a!.listeners.change!({});
      (b as unknown as { files: unknown[] }).files = [{ luma: two }];
      b!.listeners.change!({});
      await settle();
    };
    expect(inputs()[0]!.attributes).toMatchObject({ accept: 'image/*', capture: 'environment' });
    await shoot(blur(dark), blur(bright));
    expect(field.find('p', /^Photo refusée\. Floue/)).toBeDefined();
    // Une seule lumière : pas une photo HDR.
    await shoot(scene(), scene());
    expect(field.find('p', /^Photo refusée\. Une seule lumière/)).toBeDefined();
    expect(await field.H.pending()).toHaveLength(1);
    // Deux prises de lumières différentes : la photo de la vue d'ensemble est gardée.
    await shoot(dark, bright);
    // L'accès dit sans objet.
    await field.click(field.root().all().filter((e) => e.tagName === 'button' && e.textContent === 'Accès refusé')[0]);
    expect(field.find('strong', 'Vue d’ensemble : faite')).toBeDefined();
    expect(field.find('strong', 'Accès : sans objet')).toBeDefined();
    expect(field.find('p', 'Avant de repartir, il manque : Limites.')).toBeDefined();
    expect(field.find('p', /^3 saisies attendent le réseau/)).toBeDefined();
    expect(await w.count('offline_ops')).toBe(0);

    // L'application est fermée puis rouverte, toujours sans réseau : rien n'est perdu.
    const again = await phone(w, idb, { network: false });
    expect(await again.H.pending()).toHaveLength(3);
    expect(again.find('strong', 'Vue d’ensemble : faite')).toBeDefined();

    // Le réseau revient, mais la réponse du premier envoi se perd : le serveur a tout reçu, le téléphone garde tout.
    w.setClock(w.visitStart + 40 * MIN);
    const lost = { network: true, loseAnswer: true };
    const back = await phone(w, idb, lost);
    expect(await back.H.pending()).toHaveLength(3);
    expect(await w.count('offline_ops')).toBe(3);
    // Le renvoi : reconnu, sans aucun doublon, et la boîte se vide.
    lost.loseAnswer = false;
    // Une note en cours d'écriture quand le réseau revient : l'envoi ne l'efface pas.
    await back.click(back.els.accueil!.all().find((e) => e.textContent === 'Mes visites sans réseau'));
    expect(back.root().hidden).toBe(false);
    back.find('textarea')!.value = 'Note pas encore gardée';
    await back.online();
    expect(back.find('textarea')!.value).toBe('Note pas encore gardée');
    expect(await back.H.pending()).toEqual([]);
    expect(await back.H.refused()).toEqual([]);
    expect(await w.count('offline_ops')).toBe(3);
    expect(await w.count('visit_field_notes')).toBe(1);
    expect(await w.count('visit_photos')).toBe(1);
    expect(await w.count('visit_shot_skips')).toBe(1);
    expect((await w.db.first<{ body: string }>('SELECT body FROM visit_field_notes'))!.body).toBe('Terrain en pente douce, accès par le chemin communal.');
    expect(back.find('p', /^Tout est envoyé/)).toBeDefined();
    // Reçues, la photo et la pièce sans objet restent faites sur le téléphone, même rouvert sans réseau.
    expect(back.find('strong', 'Vue d’ensemble : faite')).toBeDefined();
    const after = await phone(w, idb, { network: false });
    expect(after.find('strong', 'Vue d’ensemble : faite')).toBeDefined();
    expect(after.find('strong', 'Accès : sans objet')).toBeDefined();
    // Le serveur dit la même chose que le téléphone avant de repartir.
    const dep = await w.call(w.agent, 'GET', `/v1/hors-ligne/depart/${w.visitId}`);
    expect(((await dep.json()) as { data: { check: { canLeave: boolean; missing: string[] } } }).data.check).toMatchObject({ canLeave: false, missing: ['limites'] });
  });

  it('[R16] [R276] deux agents sur le même téléphone ne se mélangent pas ; une autre clé sans réseau ne voit rien ; après la sortie, rien ne part', async () => {
    const w = await setup();
    const idb = new Map<string, unknown>();
    w.setClock(w.visitStart - 2 * HOUR);
    await phone(w, idb, { network: true });
    // Alex, sans réseau, garde une note, puis se déconnecte ; le réseau revient sur la même page.
    w.setClock(w.visitStart + 10 * MIN);
    const net = { network: false };
    const a = await phone(w, idb, net);
    a.find('textarea')!.value = 'Note d’Alex.';
    await a.click(a.find('button', 'Garder la note'));
    expect(await a.H.pending()).toHaveLength(1);
    a.els.sortir!.listeners.click!({});
    await settle();
    net.network = true;
    await a.online();
    expect(a.calls.filter((c) => c.startsWith('POST'))).toEqual([]);
    // Une autre clé tapée sans réseau n'ouvre pas la journée d'Alex.
    const stranger = await phone(w, idb, { network: false }, { key: KEY_B, viewer: w.agentB });
    expect(stranger.root().hidden).toBe(true);
    expect(stranger.els.erreur!.textContent).toMatch(/Pas de réseau/);
    // Béa se connecte avec du réseau sur le même téléphone : la note d'Alex ne part pas sous sa clé, et reste à Alex.
    const b = await phone(w, idb, { network: true }, { key: KEY_B, viewer: w.agentB });
    expect(b.calls).toContain('GET /v1/hors-ligne/paquet');
    expect(b.calls.filter((c) => c.startsWith('POST'))).toEqual([]);
    expect(await w.count('offline_ops')).toBe(0);
    // Alex revient avec du réseau : sa note part, une fois.
    const back = await phone(w, idb, { network: true });
    expect(await back.H.pending()).toEqual([]);
    expect(await w.count('visit_field_notes')).toBe(1);
    expect(await w.count('offline_ops')).toBe(1);
    // Ni la clé ni son empreinte en clair d'un agent : seules des empreintes servent de noms.
    expect(JSON.stringify([...idb.entries()])).not.toContain(KEY);
  });

  it('[R276] deux onglets ouverts sur la même boîte n’effacent jamais la saisie de l’autre', async () => {
    const w = await setup();
    const idb = new Map<string, unknown>();
    w.setClock(w.visitStart - 2 * HOUR);
    await phone(w, idb, { network: true });
    w.setClock(w.visitStart + 10 * MIN);
    const one = await phone(w, idb, { network: false });
    const two = await phone(w, idb, { network: false });
    one.find('textarea')!.value = 'Note du premier onglet.';
    two.find('textarea')!.value = 'Note du second onglet.';
    // Les deux gestes en même temps, sans attendre l'un l'autre.
    one.find('button', 'Garder la note')!.listeners.click!({});
    two.find('button', 'Garder la note')!.listeners.click!({});
    await settle();
    expect(((await one.H.pending()) as { payload: { text: string } }[]).map((o) => o.payload.text).sort()).toEqual(['Note du premier onglet.', 'Note du second onglet.']);
    expect(((await two.H.pending()) as { seq: number }[]).map((o) => o.seq).sort()).toEqual([1, 2]);
  });

  it('[R16] une sortie en plein envoi arrête les lots suivants : rien ne part plus avec la clé oubliée', async () => {
    const w = await setup();
    const idb = new Map<string, unknown>();
    w.setClock(w.visitStart - 2 * HOUR);
    await phone(w, idb, { network: true });
    w.setClock(w.visitStart + 10 * MIN);
    let open: () => void = () => undefined;
    const net: { network: boolean; hold?: Promise<void> } = { network: false };
    const t = await phone(w, idb, net);
    for (let i = 1; i <= BATCH_LIMIT + 1; i++) {
      t.find('textarea')!.value = `Note ${i}.`;
      await t.click(t.find('button', 'Garder la note'));
    }
    expect(await t.H.pending()).toHaveLength(BATCH_LIMIT + 1);
    net.network = true;
    net.hold = new Promise<void>((r) => (open = r));
    await t.online();
    t.els.sortir!.listeners.click!({});
    open();
    await settle();
    expect(t.calls.filter((c) => c.startsWith('POST'))).toHaveLength(1);
    expect(await w.count('visit_field_notes')).toBe(BATCH_LIMIT);
    // La dernière note reste dans la boîte d'Alex, pour son prochain retour.
    const again = await phone(w, idb, { network: false });
    expect(await again.H.pending()).toHaveLength(1);
  });

  it('[R16] [R276] une photo encore en contrôle quand l’agent se déconnecte va dans sa boîte à lui', async () => {
    const w = await setup();
    const idb = new Map<string, unknown>();
    w.setClock(w.visitStart - 2 * HOUR);
    await phone(w, idb, { network: true });
    w.setClock(w.visitStart + 10 * MIN);
    let open: () => void = () => undefined;
    const net: { network: boolean; decode?: Promise<void> } = { network: false, decode: new Promise<void>((r) => (open = r)) };
    const t = await phone(w, idb, net);
    const [a, b] = t.root().all().filter((e) => e.tagName === 'input' && e.attributes.type === 'file');
    (a as unknown as { files: unknown[] }).files = [{ luma: dark }];
    a!.listeners.change!({});
    (b as unknown as { files: unknown[] }).files = [{ luma: bright }];
    b!.listeners.change!({});
    await settle();
    t.els.sortir!.listeners.click!({});
    await settle();
    // Béa se connecte avec du réseau sur le même téléphone pendant que la photo d'Alex est contrôlée.
    await phone(w, idb, { network: true }, { key: KEY_B, viewer: w.agentB });
    open();
    await settle();
    const alex = await phone(w, idb, { network: false });
    expect(((await alex.H.pending()) as { kind: string }[]).map((o) => o.kind)).toEqual(['visite.photo']);
    expect(await w.count('offline_ops')).toBe(0);
  });

  it('[R276] la journée s’ouvre mais le paquet ne vient pas : la boîte déjà gardée part quand même au retour du réseau', async () => {
    const w = await setup();
    const idb = new Map<string, unknown>();
    w.setClock(w.visitStart - 2 * HOUR);
    await phone(w, idb, { network: true });
    w.setClock(w.visitStart + 10 * MIN);
    const field = await phone(w, idb, { network: false });
    field.find('textarea')!.value = 'Note gardée.';
    await field.click(field.find('button', 'Garder la note'));
    // La journée répond, puis le réseau tombe juste avant le paquet.
    const net = { network: true, dropPack: true };
    const t = await phone(w, idb, net);
    expect(t.els.accueil!.hidden).toBe(false);
    expect(await w.count('visit_field_notes')).toBe(0);
    net.dropPack = false;
    await t.online();
    expect(await w.count('visit_field_notes')).toBe(1);
    expect(await t.H.pending()).toEqual([]);
  });

  it('[R276] une note gardée avec du réseau part aussitôt, sans attendre un autre retour du réseau', async () => {
    const w = await setup();
    const idb = new Map<string, unknown>();
    w.setClock(w.visitStart - 2 * HOUR);
    const t = await phone(w, idb, { network: true });
    await t.click(t.els.accueil!.all().find((e) => e.textContent === 'Mes visites sans réseau'));
    w.setClock(w.visitStart + 10 * MIN);
    t.find('textarea')!.value = 'Note gardée avec du réseau.';
    await t.click(t.find('button', 'Garder la note'));
    expect(await w.count('visit_field_notes')).toBe(1);
    expect(await t.H.pending()).toEqual([]);
    expect(t.find('p', /^Tout est envoyé/)).toBeDefined();
  });

  it('[R16] l’écran demandé par un agent qui se déconnecte aussitôt n’est jamais dessiné', async () => {
    const w = await setup();
    const idb = new Map<string, unknown>();
    w.setClock(w.visitStart - 2 * HOUR);
    const t = await phone(w, idb, { network: true });
    const open = t.els.accueil!.all().find((e) => e.textContent === 'Mes visites sans réseau')!;
    // Le geste, puis la sortie avant que les lectures répondent.
    open.listeners.click!({});
    t.els.sortir!.listeners.click!({});
    await settle();
    expect(t.root().hidden).toBe(true);
    expect(t.root().all().some((e) => e.tagName === 'h3')).toBe(false);
    expect(t.els.connexion!.hidden).toBe(false);
  });

  it('[R278] passé minuit, le paquet est effacé du téléphone : sans réseau, l’application dit « Pas de réseau »', async () => {
    const w = await setup();
    const idb = new Map<string, unknown>();
    w.setClock(w.visitStart - 2 * HOUR);
    await phone(w, idb, { network: true });
    expect(packOf(idb)).not.toBeNull();
    w.setClock(w.visitStart + 24 * HOUR);
    const next = await phone(w, idb, { network: false });
    expect(packOf(idb)).toBeNull();
    expect(next.root().hidden).toBe(true);
    expect(next.els.erreur!.textContent).toMatch(/Pas de réseau/);
  });

  it('[R276] une saisie gardée la veille part seule au retour du réseau, même quand le paquet a expiré', async () => {
    const w = await setup();
    const idb = new Map<string, unknown>();
    w.setClock(w.visitStart - 2 * HOUR);
    await phone(w, idb, { network: true });
    w.setClock(w.visitStart + 10 * MIN);
    const field = await phone(w, idb, { network: false });
    field.find('textarea')!.value = 'Note de la veille.';
    await field.click(field.find('button', 'Garder la note'));
    // Le lendemain matin, rouverte sans réseau : le paquet est effacé, l'écran dit « Pas de réseau ».
    w.setClock(w.visitStart + 22 * HOUR);
    const net = { network: false };
    const next = await phone(w, idb, net);
    expect(packOf(idb)).toBeNull();
    expect(next.els.erreur!.textContent).toMatch(/Pas de réseau/);
    // Le réseau revient : la note part, une fois.
    net.network = true;
    await next.online();
    expect(await w.count('visit_field_notes')).toBe(1);
    expect(next.calls.filter((c) => c.startsWith('POST'))).toHaveLength(1);
  });

  it('[R16] seul l’agent prépare et envoie : un autre rôle est refusé avant la lecture du corps, et le refus est au journal', async () => {
    const w = await setup();
    w.setClock(w.visitStart - HOUR);
    for (const [method, url] of [['GET', '/v1/hors-ligne/paquet'], ['POST', '/v1/hors-ligne/saisies'], ['GET', `/v1/hors-ligne/depart/${w.visitId}`]] as const) {
      const r = await w.call({ ...w.direction, role: 'compliance' } as Viewer, method, url, method === 'POST' ? '{pas du json' : undefined);
      expect(r.status, url).toBe(403);
      expect(await r.json()).toMatchObject({ ok: false, rule: 'R16', code: 'role' });
    }
    const refus = (await w.journal.all()).filter((e) => e.type === 'acces.refuse');
    expect(refus.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(refus)).not.toMatch(/pas du json/);
  });

  it('[R278] [R276] le paquet ne dit rien d’un client ; un envoi trop lourd, mal formé ou d’un champ inconnu est refusé sans rien écrire', async () => {
    const w = await setup();
    w.setClock(w.visitStart - HOUR);
    const p = await w.call(w.agent, 'GET', '/v1/hors-ligne/paquet');
    expect(p.status).toBe(200);
    const text = await p.text();
    expect(text).not.toMatch(/Inès|Durandal|Victorine|Vendeuse|06 12|example\.test/);
    expect(JSON.parse(text).data.batchLimit).toBe(BATCH_LIMIT);
    expect((await w.call(w.agent, 'GET', '/v1/hors-ligne/paquet?jour=demain')).status).toBe(400);
    const heavy = JSON.stringify({ deviceId: 'appareil-1', ops: [], pad: 'x'.repeat(MAX_SAISIES_BODY_BYTES) });
    expect((await w.call(w.agent, 'POST', '/v1/hors-ligne/saisies', heavy)).status).toBe(413);
    expect((await w.call(w.agent, 'POST', '/v1/hors-ligne/saisies', '{pas du json')).status).toBe(400);
    // Sans longueur annoncée, un flux trop long est coupé à la limite, pas lu en entier.
    let pulled = 0;
    const chunk = new TextEncoder().encode('x'.repeat(64 * 1024));
    const stream = new ReadableStream<Uint8Array>({ pull: (c) => (pulled++, pulled > 200 ? c.close() : c.enqueue(chunk)) });
    const route = horsLigneRoutes().find((r) => r.name === 'hors_ligne.saisies')!;
    const streamed = await route.handle({ db: w.db, journal: w.journal, now: () => new Date(w.clock()) }, w.agent, [], new Request('https://api.example.test/v1/hors-ligne/saisies', { method: 'POST', headers: { 'content-type': 'application/json' }, body: stream, duplex: 'half' } as RequestInit));
    expect(streamed.status).toBe(413);
    expect(pulled).toBeLessThan(40);
    expect(await (await w.call(w.agent, 'POST', '/v1/hors-ligne/saisies', JSON.stringify({ deviceId: 'appareil-1', ops: [], autre: 1 }))).json()).toMatchObject({ code: 'unexpected_field' });
    expect((await w.call(w.agent, 'POST', '/v1/hors-ligne/saisies', JSON.stringify({ deviceId: 'x', ops: [] }))).status).toBe(400);
    expect(await w.count('offline_ops')).toBe(0);
  });
});

/** Attendre, en temps réel, que la clé tirée du code soit prête : PBKDF2 prend du temps. */
const until = async (ok: () => unknown, what: string) => {
  for (let i = 0; i < 600; i++) {
    if (ok()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`jamais vu : ${what}`);
};
const privOf = (idb: Map<string, unknown>) => [...idb.keys()].find((k) => k.startsWith(`${HORS_LIGNE_DB.prive}:`));

/** QA03 · les champs gardés prouvent la confidentialité ; un fragment numérique dans un UUID ne dit rien d'un client. */
async function expectPrivateCache(idb: Map<string, unknown>, w: World, deviceId: string): Promise<void> {
  const ownerKey = `cle:${await sha256Hex(KEY)}`;
  const owner = idb.get(ownerKey);
  expect(owner).toMatch(/^[0-9a-f]{32}$/);
  const endAt = (await w.db.first<{ end_at: string }>('SELECT end_at FROM appointments WHERE id = ?', [w.visitId]))!.end_at;
  const wipeAt = new Date(Date.parse(endAt) + 2 * HOUR).toISOString();
  const privateKey = `${HORS_LIGNE_DB.prive}:${String(owner)}`;
  const record = idb.get(privateKey) as { salt: string; items: { id: string; wipeAt: string; iv: string; data: string }[]; tries: number };
  // Contrat fermé du cache à cet instant : ni champ privé supplémentaire, ni enregistrement à côté du chiffré.
  expect(idb).toEqual(new Map<string, unknown>([
    [ownerKey, owner],
    [`${HORS_LIGNE_DB.paquet}:${String(owner)}`, {
      day: '2026-12-08', validUntil: '2026-12-08T23:00:00.000Z', appointments: [{
        appointmentId: w.visitId, kind: 'visite', start: new Date(w.visitStart).toISOString(), end: endAt,
        property: { reference: 'B1', kind: 'land', city: 'Talant', postalCode: null, surfaceM2: 800, rooms: 0 },
        shots: horsLigne.shotPlan('land', 0), accepted: [], skipped: [],
      }],
    }],
    [`${HORS_LIGNE_DB.boite}:${String(owner)}`, { deviceId, nextSeq: 1, pending: [], refused: [], uploads: [] }],
    [privateKey, { salt: expect.any(String), items: [{ id: w.visitId, wipeAt, iv: expect.any(String), data: expect.any(String) }], tries: 0 }],
  ]));
  const base64 = (value: string, length?: number): Uint8Array<ArrayBuffer> => {
    const bytes = Uint8Array.from(Buffer.from(value, 'base64'));
    expect(Buffer.from(bytes).toString('base64')).toBe(value);
    if (length !== undefined) expect(bytes.length).toBe(length);
    return bytes;
  };
  const salt = base64(record.salt, 16), item = record.items[0]!;
  const iv = base64(item.iv, 12), data = base64(item.data);
  expect(data.length).toBeGreaterThan(16);
  expect(PRIVE.iterations).toBeGreaterThanOrEqual(310_000);
  const keyFor = async (code: string) => {
    const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: PRIVE.iterations, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  };
  // Les octets ne sont pas un JSON ou un simple base64 de texte : le vrai AES-GCM exige le bon code.
  await expect(crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await keyFor('000000'), data)).rejects.toThrow();
  const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await keyFor('482913'), data);
  expect(JSON.parse(new TextDecoder().decode(clear))).toEqual({
    appointmentId: w.visitId, wipeAt,
    address: { street: '12 rue des Vignes', postalCode: '21240', city: 'Talant' },
    contact: { name: 'Inès Durandal', phone: '+33612345678' },
  });
}

describeWithSqlite('AU104 · le mode privé de la visite, sur le téléphone', () => {
  const designate = async (w: World) => {
    const p = (await w.db.first<{ id: string; network_id: string }>("SELECT id, network_id FROM properties WHERE reference = 'B1'"))!;
    await w.db.run(
      'INSERT INTO property_designations (id, network_id, property_id, version, street, postal_code, city, parcels, set_by, set_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?)',
      ['des-test-1', p.network_id, p.id, '12 rue des Vignes', '21240', 'Talant', '[{"prefix":null,"section":"AB","number":"12"}]', 'agent:test', new Date(MONDAY_9H).toISOString()],
    );
  };
  const end = async (w: World) => Date.parse((await w.db.first<{ end_at: string }>('SELECT end_at FROM appointments WHERE id = ?', [w.visitId]))!.end_at);
  type Phone = Awaited<ReturnType<typeof phone>>;
  const openDay = async (p: Phone) => p.click(p.els.accueil!.all().find((e) => e.textContent === 'Mes visites sans réseau'));
  const typeCode = (p: Phone, label: RegExp, code: string) => {
    const f = p.root().all().find((e) => e.tagName === 'input' && label.test(e.attributes['aria-label'] ?? ''));
    if (!f) throw new Error(`champ du code absent : ${JSON.stringify(p.root().all().filter((e) => e.tagName === 'input').map((e) => e.attributes))}`);
    expect(f.attributes).toMatchObject({ type: 'password', inputmode: 'numeric', autocomplete: 'off' });
    f.value = code;
  };
  const address = (p: Phone) => p.root().all().find((e) => e.tagName === 'p' && e.textContent === '12 rue des Vignes, 21240 Talant');
  const callLink = (p: Phone) => p.root().all().find((e) => e.tagName === 'a' && /^Appeler /.test(e.textContent));
  const KEEP = /^Choisissez un code/;
  const OPEN = /^Code des adresses/;

  it.each([1, 2])('[R676] [R278] %s pauses pendant le premier dessin hors ligne reprennent un écran fermé, sans rester sur attente', async (pauses) => {
    const w = await setup(); await designate(w); w.setClock(w.visitStart - 2 * HOUR);
    const idb = new Map<string, unknown>(), home = await phone(w, idb, { network: true, native: true });
    await openDay(home); typeCode(home, KEEP, '482913'); await home.click(home.find('button', 'Garder pour aujourd’hui')); await until(() => address(home), 'archive initiale');
    (home.ctx.AIMMO_NATIVE_PAUSE as () => void)(); await home.tick();
    const archive = structuredClone(idb.get(privOf(idb)!)); let locked = 0;
    const field = await phone(w, idb, { network: false, native: true, pauseInitialRender: pauses, paused: () => { locked++; } });
    expect(locked).toBe(pauses);
    expect(field.els.attente!.hidden).toBe(true); expect(field.root().hidden).toBe(false);
    expect(field.find('h3', /^Visite/)).toBeDefined(); expect(field.find('button', 'Ouvrir')).toBeDefined();
    expect(address(field)).toBeUndefined(); expect(callLink(field)).toBeUndefined(); expect(idb.get(privOf(idb)!)).toEqual(archive);
    await field.focus(); expect(field.root().hidden).toBe(false); expect(address(field)).toBeUndefined();
  });

  it('[R676] pause native pendant une préparation privée : aucune ouverture ou nouvelle archive après la réponse', async () => {
    const w = await setup(); await designate(w); w.setClock(w.visitStart - 2 * HOUR);
    const idb = new Map<string, unknown>(); let release!: () => void;
    const wait = new Promise<void>((resolve) => { release = resolve; });
    const net = { network: true, native: true, hold: wait };
    const p = await phone(w, idb, net); await openDay(p);
    typeCode(p, KEEP, '482913'); await p.click(p.find('button', 'Garder pour aujourd’hui'));
    expect(p.calls).toContain('POST /v1/hors-ligne/prive');
    (p.ctx.AIMMO_NATIVE_PAUSE as () => void)();
    release(); await p.tick();
    expect(address(p)).toBeUndefined(); expect(callLink(p)).toBeUndefined(); expect(privOf(idb)).toBeUndefined();
  });

  it('[R676] pause native pendant le chiffrement : aucune écriture tardive ne remplace l’archive déjà gardée', async () => {
    const w = await setup(); await designate(w); w.setClock(w.visitStart - 2 * HOUR);
    const idb = new Map<string, unknown>(); let release!: () => void, started = 0;
    const wait = new Promise<void>((resolve) => { release = resolve; });
    const net: { network: boolean; native: boolean; holdEncrypt?: Promise<void>; encryptStarted?: () => void } = { network: true, native: true };
    const p = await phone(w, idb, net); await openDay(p);
    typeCode(p, KEEP, '482913'); await p.click(p.find('button', 'Garder pour aujourd’hui')); await until(() => address(p), 'archive initiale');
    const key = privOf(idb)!, original = structuredClone(idb.get(key));
    (p.ctx.AIMMO_NATIVE_PAUSE as () => void)(); await p.tick();
    net.holdEncrypt = wait; net.encryptStarted = () => { started++; };
    // Le vrai helper peut préparer à nouveau le paquet même si l'interface propose déjà Ouvrir.
    const owner = idb.get('cle:' + await sha256Hex(KEY)) as string;
    const helper = p.ctx.AimmoHorsLigne as { prive: { garder(key: string, owner: string, code: string): Promise<unknown> } };
    const saving = helper.prive.garder(KEY, owner, '391826').then(() => 'ouverte', () => 'annulée');
    await expect.poll(() => started).toBeGreaterThan(0);
    (p.ctx.AIMMO_NATIVE_PAUSE as () => void)(); release();
    expect(await saving).toBe('annulée'); await p.tick();
    expect(idb.get(key)).toEqual(original); expect(address(p)).toBeUndefined(); expect(callLink(p)).toBeUndefined();
    typeCode(p, OPEN, '482913'); await p.click(p.find('button', 'Ouvrir')); await until(() => address(p), 'ancien code encore valable');
  });

  it.each(['482913', '000000'])('[R676] pause native pendant le déchiffrement avec %s : archive conservée, nouveau geste obligatoire', async (code) => {
    const w = await setup(); await designate(w); w.setClock(w.visitStart - 2 * HOUR);
    const idb = new Map<string, unknown>(), home = await phone(w, idb, { network: true, native: true });
    await openDay(home); typeCode(home, KEEP, '482913'); await home.click(home.find('button', 'Garder pour aujourd’hui'));
    await until(() => address(home), 'archive prête'); (home.ctx.AIMMO_NATIVE_PAUSE as () => void)(); await home.tick();
    const storedKey = privOf(idb)!, record = idb.get(storedKey) as { tries: number }; record.tries = 2;
    const original = structuredClone(record); let release!: () => void, started = 0;
    const wait = new Promise<void>((resolve) => { release = resolve; });
    const net = { network: false, native: true, holdDecrypt: wait, decryptStarted: () => { started++; } };
    const field = await phone(w, idb, net); typeCode(field, OPEN, code); await field.click(field.find('button', 'Ouvrir'));
    await expect.poll(() => started).toBeGreaterThan(0);
    field.find('textarea')!.value = 'Note inventée encore en cours';
    (field.ctx.AIMMO_NATIVE_PAUSE as () => void)(); release(); await field.tick();
    expect(address(field)).toBeUndefined(); expect(callLink(field)).toBeUndefined();
    expect(field.find('textarea')!.value).toBe('Note inventée encore en cours'); expect(idb.get(storedKey)).toEqual(original);
    typeCode(field, OPEN, '482913'); await field.click(field.find('button', 'Ouvrir'));
    await until(() => address(field), 'nouveau geste de déverrouillage');
  });

  it.each(['partiel', 'complet'])('[R676] une lecture et un dessin privés %s engagés avant pause ne rendent ni ne redessinent le contact ensuite', async (drawing) => {
    const w = await setup(); await designate(w); w.setClock(w.visitStart - 2 * HOUR);
    const idb = new Map<string, unknown>(), draws: string[] = [];
    const p = await phone(w, idb, { network: true, native: true, privateDraw: (text) => { draws.push(text); } });
    await openDay(p); typeCode(p, KEEP, '482913'); await p.click(p.find('button', 'Garder pour aujourd’hui')); await until(() => address(p), 'adresse ouverte');
    const owner = idb.get('cle:' + await sha256Hex(KEY)) as string;
    const helper = p.ctx.AimmoHorsLigne as { prive: { visites(owner: string): Promise<unknown> } };
    const reading = helper.prive.visites(owner);
    p.find('textarea')!.value = 'Note inventée conservée pendant la pause';
    if (drawing === 'complet') p.els.accueil!.all().find((e) => e.textContent === 'Mes visites sans réseau')!.listeners.click!({});
    else (p.ctx.dispatchEvent as (event: Event) => void)(new Event('focus'));
    draws.length = 0; (p.ctx.AIMMO_NATIVE_PAUSE as () => void)();
    expect(address(p)).toBeUndefined(); expect(callLink(p)).toBeUndefined();
    expect(await reading).toBeNull(); await p.tick();
    expect(draws).toEqual([]); expect(address(p)).toBeUndefined(); expect(callLink(p)).toBeUndefined(); expect(privOf(idb)).toBeDefined();
    expect(p.find('textarea')!.value).toBe('Note inventée conservée pendant la pause');
  });

  it('[R676] gardés sous un code, l’adresse et le numéro s’ouvrent en zone blanche ; chiffrés sur le téléphone, refermés seuls, effacés après la visite', async () => {
    const w = await setup();
    await designate(w);
    const idb = new Map<string, unknown>();
    w.setClock(w.visitStart - 2 * HOUR);
    const deviceId = '7d1c2b3a-2222-4a2b-8c3d-061256000001';
    const home = await phone(w, idb, { network: true, firstUuid: deviceId });
    await openDay(home);
    // Le constat d'avant : sans le mode privé, ni l'entrée ni le contact.
    expect(address(home)).toBeUndefined();
    expect(callLink(home)).toBeUndefined();
    // Un code trop court est refusé sur place, sans rien demander au serveur.
    typeCode(home, KEEP, '1234');
    await home.click(home.find('button', 'Garder pour aujourd’hui'));
    expect(home.find('p', 'Un code de 6 à 12 chiffres.')).toBeDefined();
    expect(home.calls).not.toContain('POST /v1/hors-ligne/prive');
    typeCode(home, KEEP, '482913');
    await home.click(home.find('button', 'Garder pour aujourd’hui'));
    await until(() => address(home), 'adresse');
    expect(home.find('p', '1 visite gardée, ouvertes.')).toBeDefined();
    expect(callLink(home)!.textContent).toBe('Appeler Inès Durandal · +33612345678');
    expect(callLink(home)!.attributes.href).toBe('tel:+33612345678');
    // Le code ne part jamais : la demande n'a aucun corps. Sur le téléphone, rien en clair.
    const i = home.calls.indexOf('POST /v1/hors-ligne/prive');
    expect(i).toBeGreaterThanOrEqual(0);
    expect(home.bodies[i]).toBeUndefined();
    // Cet UUID reproduit exactement le faux refus de l'ancien contrôle de toute la chaîne JSON.
    expect(JSON.stringify([...idb.entries()])).toContain('0612');
    await expectPrivateCache(idb, w, deviceId);
    // Le contrôle doit encore refuser une vraie fuite, à côté du chiffré, dans son enveloppe ou dans une visite.
    for (const leak of ['adresse', 'telephone', 'code', 'texte'] as const) {
      const damaged = structuredClone(idb);
      const privateKey = privOf(damaged)!;
      const envelope = damaged.get(privateKey) as { items: Record<string, unknown>[] } & Record<string, unknown>;
      if (leak === 'adresse') damaged.set('adresse', '12 rue des Vignes');
      if (leak === 'telephone') envelope.items[0]!.phone = '+33612345678';
      if (leak === 'code') envelope.code = '482913';
      if (leak === 'texte') envelope.items[0]!.data = Buffer.from('12 rue des Vignes, Inès Durandal, +33612345678').toString('base64');
      await expect(expectPrivateCache(damaged, w, deviceId)).rejects.toThrow();
    }
    expect(privOf(idb)).toBeDefined();
    await home.click(home.find('button', 'Verrouiller'));
    expect(address(home)).toBeUndefined();

    // Dans la cour, sans réseau : fermé ; un code faux compte, le bon ouvre.
    w.setClock(w.visitStart - 5 * MIN);
    const field = await phone(w, idb, { network: false });
    expect(address(field)).toBeUndefined();
    typeCode(field, OPEN, '000000');
    await field.click(field.find('button', 'Ouvrir'));
    await until(() => field.find('p', /^Code faux/), 'code faux');
    expect(field.find('p', 'Code faux. Encore 4 essais avant l’effacement.')).toBeDefined();
    typeCode(field, OPEN, '482913');
    await field.click(field.find('button', 'Ouvrir'));
    await until(() => address(field), 'adresse sans réseau');
    expect(callLink(field)).toBeDefined();
    // Cinq minutes sans geste, personne ne touche l'écran : refermé, et l'adresse quitte l'écran d'elle-même.
    // Une note en cours d'écriture : le verrouillage seul ne l'efface pas.
    field.find('textarea')!.value = 'Note pas encore gardée';
    w.setClock(w.clock() + 6 * MIN);
    expect(field.later.length).toBeGreaterThan(0);
    await field.fire();
    await settle();
    expect(field.find('textarea')!.value).toBe('Note pas encore gardée');
    expect(address(field)).toBeUndefined();
    expect(callLink(field)).toBeUndefined();
    expect(field.find('button', 'Ouvrir')).toBeDefined();

    // Deux heures après la fin de la visite : effacé du téléphone dès l'ouverture, sans même le code.
    w.setClock((await end(w)) + 2 * HOUR + MIN);
    const late = await phone(w, idb, { network: false });
    expect(late.root().hidden).toBe(false);
    expect(late.find('button', 'Ouvrir')).toBeUndefined();
    expect(late.find('button', 'Garder pour aujourd’hui')).toBeDefined();
    expect(privOf(idb)).toBeUndefined();
  });

  it('[R676] cinq codes faux, la sortie, une visite annulée, une clé refusée (à l’entrée ou à la préparation) ou minuit effacent le mode privé du téléphone', async () => {
    const w = await setup();
    await designate(w);
    const idb = new Map<string, unknown>();
    w.setClock(w.visitStart - 2 * HOUR);
    const keep = async () => {
      const p = await phone(w, idb, { network: true });
      await openDay(p);
      typeCode(p, KEEP, '482913');
      await p.click(p.find('button', 'Garder pour aujourd’hui'));
      await until(() => privOf(idb) && address(p), 'gardé').catch((e) => {
        throw new Error(`${String(e)} ${p.root().all().filter((x) => x.tagName === 'section').map((x) => x.textContent).join('|')} ${p.calls.join(',')}`);
      });
      return p;
    };
    // Cinq codes faux.
    await keep();
    const thief = await phone(w, idb, { network: false });
    for (let n = 1; n <= 5; n++) {
      typeCode(thief, OPEN, `11111${n}`);
      await thief.click(thief.find('button', 'Ouvrir'));
      const said = n < 4 ? `Code faux. Encore ${5 - n} essais avant l’effacement.` : n === 4 ? 'Code faux. Dernier essai avant l’effacement.' : 'Cinq codes faux : adresses et numéros sont effacés du téléphone.';
      await until(() => thief.find('p', said), `essai ${n}`);
    }
    expect(privOf(idb)).toBeUndefined();
    // La sortie.
    const out = await keep();
    out.els.sortir!.listeners.click!({});
    await until(() => !privOf(idb), 'effacé à la sortie');
    // La sortie pendant que la journée s'ouvre encore, avant que la visite sans réseau ne soit chargée.
    await keep();
    let open: () => void = () => undefined;
    const slow = await phone(w, idb, { network: true, holdDay: new Promise<void>((r) => (open = r)) });
    expect(slow.loads).toEqual([]);
    slow.els.sortir!.listeners.click!({});
    open();
    await slow.tick();
    await until(() => !privOf(idb), 'effacé à la sortie pendant l’ouverture');
    expect(slow.loads).toEqual(['/app/hors-ligne.js']);
    // La visite annulée : la préparation suivante, avec du réseau, efface tout.
    await keep();
    await w.db.run("UPDATE appointments SET status = 'cancelled' WHERE id = ?", [w.visitId]);
    await phone(w, idb, { network: true });
    await until(() => !privOf(idb), 'effacé après annulation');
    await w.db.run("UPDATE appointments SET status = 'booked' WHERE id = ?", [w.visitId]);
    // La clé refusée par le serveur (appareil retiré, agent parti) : effacé à la préparation suivante.
    await keep();
    await phone(w, idb, { network: true }, { key: KEY, viewer: { ...w.agent, role: 'compliance' } as Viewer });
    await until(() => !privOf(idb), 'effacé avec la clé refusée');
    // La clé refusée dès l'entrée, avant même la journée : effacé aussi.
    await keep();
    await phone(w, idb, { network: true, refuseMe: true });
    await until(() => !privOf(idb), 'effacé avec la clé refusée à l’entrée');
    // Minuit : même sans ouvrir, la lecture efface ce qui a passé sa fin.
    await keep();
    w.setClock(Date.parse('2026-12-08T23:00:00.000Z'));
    await phone(w, idb, { network: false });
    await until(() => !privOf(idb), 'effacé à minuit');
  });

  it('[R676] verrouillé, une visite passée s’efface seule du téléphone, et les autres restent', async () => {
    const w = await setup();
    await designate(w);
    // Une seconde visite le même jour, deux heures plus tard.
    await w.db.run(
      `INSERT INTO appointments (id, network_id, agent_id, person_id, property_id, kind, start_at, end_at, status, token_hash, source, created_at, updated_at)
       SELECT 'visite-test-2', network_id, agent_id, person_id, property_id, kind, ?, ?, status, 'jeton-test-2', source, created_at, updated_at FROM appointments WHERE id = ?`,
      [new Date(w.visitStart + 3 * HOUR).toISOString(), new Date(w.visitStart + 4 * HOUR).toISOString(), w.visitId],
    );
    const idb = new Map<string, unknown>();
    w.setClock(w.visitStart - 2 * HOUR);
    const home = await phone(w, idb, { network: true });
    await openDay(home);
    typeCode(home, KEEP, '482913');
    await home.click(home.find('button', 'Garder pour aujourd’hui'));
    await until(() => home.find('p', '2 visites gardées, ouvertes.'), 'deux visites');
    await home.click(home.find('button', 'Verrouiller'));
    const items = () => ((idb.get(privOf(idb)!) as { items: { id: string }[] } | undefined)?.items ?? []).map((i) => i.id);
    expect(items()).toEqual([w.visitId, 'visite-test-2']);
    // Deux heures après la fin de la première, l'application restée ouverte et verrouillée, sans un geste : elle a quitté
    // le téléphone à son heure, la seconde reste.
    w.setClock((await end(w)) + 2 * HOUR + MIN);
    expect(items()).toHaveLength(2);
    await home.fire();
    await until(() => items().length === 1, 'première effacée');
    expect(items()).toEqual(['visite-test-2']);
    const field = await phone(w, idb, { network: false });
    typeCode(field, OPEN, '482913');
    await field.click(field.find('button', 'Ouvrir'));
    await until(() => address(field), 'seconde ouverte');
    expect(field.root().all().filter((e) => e.tagName === 'p' && e.textContent === '12 rue des Vignes, 21240 Talant')).toHaveLength(1);
  });

  it('[R676] un effacement à l’heure ne repousse pas le verrouillage : seule une main sur l’écran le fait', async () => {
    const w = await setup();
    await designate(w);
    await w.db.run(
      `INSERT INTO appointments (id, network_id, agent_id, person_id, property_id, kind, start_at, end_at, status, token_hash, source, created_at, updated_at)
       SELECT 'visite-test-2', network_id, agent_id, person_id, property_id, kind, ?, ?, status, 'jeton-test-2', source, created_at, updated_at FROM appointments WHERE id = ?`,
      [new Date(w.visitStart + 3 * HOUR).toISOString(), new Date(w.visitStart + 4 * HOUR).toISOString(), w.visitId],
    );
    const idb = new Map<string, unknown>();
    // Ouvert quatre minutes avant que la première visite ne s'efface.
    const wipe1 = (await end(w)) + 2 * HOUR;
    w.setClock(wipe1 - 4 * MIN);
    const p = await phone(w, idb, { network: true });
    await openDay(p);
    typeCode(p, KEEP, '482913');
    await p.click(p.find('button', 'Garder pour aujourd’hui'));
    await until(() => p.find('p', '1 visite gardée, ouvertes.') || p.find('p', '2 visites gardées, ouvertes.'), 'gardé');
    const opened = w.clock();
    const run = async () => {
      await p.fire();
      await settle();
    };
    // La première s'efface à son heure, sans geste.
    w.setClock(wipe1 + 10_000);
    await run();
    expect(p.root().all().filter((e) => e.tagName === 'p' && e.textContent === '12 rue des Vignes, 21240 Talant')).toHaveLength(1);
    // Cinq minutes après l'ouverture : refermé, l'effacement n'a rien repoussé.
    w.setClock(opened + 5 * MIN + 2_000);
    await run();
    expect(address(p)).toBeUndefined();
    // Un geste repousse, lui : ouvert de nouveau, touché à quatre minutes, encore ouvert à six.
    typeCode(p, OPEN, '482913');
    await p.click(p.find('button', 'Ouvrir'));
    await until(() => address(p), 'rouvert');
    const again = w.clock();
    w.setClock(again + 4 * MIN);
    p.root().listeners.pointerdown!({});
    w.setClock(again + 6 * MIN);
    await run();
    expect(address(p)).toBeDefined();
    w.setClock(again + 9 * MIN + 2_000);
    await run();
    expect(address(p)).toBeUndefined();
  });

  it('[R676] une sortie pendant que le mode privé se prépare : rien n’est écrit ensuite, rien ne reste ouvert', async () => {
    const w = await setup();
    await designate(w);
    const idb = new Map<string, unknown>();
    w.setClock(w.visitStart - 2 * HOUR);
    let release: () => void = () => undefined;
    const net: { network: boolean; hold?: Promise<void> } = { network: true };
    const p = await phone(w, idb, net);
    await openDay(p);
    net.hold = new Promise<void>((r) => (release = r));
    typeCode(p, KEEP, '482913');
    p.find('button', 'Garder pour aujourd’hui')!.listeners.click!({});
    await settle();
    p.els.sortir!.listeners.click!({});
    await settle();
    release();
    await new Promise((r) => setTimeout(r, 1500));
    await settle();
    expect(privOf(idb)).toBeUndefined();
    expect(JSON.stringify([...idb.values()])).not.toMatch(/items/);
  });

  it('[R676] ouvert dans deux onglets, la sortie de l’un efface aussi ce que montre l’autre', async () => {
    const w = await setup();
    await designate(w);
    const idb = new Map<string, unknown>();
    w.setClock(w.visitStart - 2 * HOUR);
    const a = await phone(w, idb, { network: true });
    await openDay(a);
    typeCode(a, KEEP, '482913');
    await a.click(a.find('button', 'Garder pour aujourd’hui'));
    await until(() => address(a), 'ouvert dans le premier onglet');
    const b = await phone(w, idb, { network: true });
    await openDay(b);
    typeCode(b, OPEN, '482913');
    await b.click(b.find('button', 'Ouvrir'));
    await until(() => address(b), 'ouvert dans le second onglet');
    b.els.sortir!.listeners.click!({});
    await until(() => !privOf(idb), 'effacé par la sortie');
    // Le premier onglet, revenu au premier plan : plus d'adresse, plus de clé.
    await a.focus();
    expect(address(a)).toBeUndefined();
    expect(callLink(a)).toBeUndefined();
  });

  it('[R676] [R16] seul l’agent obtient le mode privé ; un autre rôle est refusé et le refus est au journal', async () => {
    const w = await setup();
    w.setClock(w.visitStart - HOUR);
    const r = await w.call({ ...w.direction, role: 'compliance' } as Viewer, 'POST', '/v1/hors-ligne/prive');
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ ok: false, rule: 'R16', code: 'role' });
    const ok = await w.call(w.agent, 'POST', '/v1/hors-ligne/prive');
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('no-store');
    const body = (await ok.json()) as { data: { pack: { visits: { contact: { phone: string } }[] } } };
    expect(body.data.pack.visits[0]?.contact.phone).toBe('+33612345678');
    expect(JSON.stringify(body)).not.toContain('example.test');
  });
});

describe('AU018 · la visite sans réseau dans la coquille', () => {
  it('[R276] sans IndexedDB, rien n’est dit gardé : la saisie est refusée avec un message clair', async () => {
    const shown: string[] = [];
    const ctx: Record<string, unknown> = { JSON, Uint8Array, btoa, crypto: { randomUUID: () => 'appareil-0001', subtle: crypto.subtle }, TextEncoder };
    runInNewContext(HORS_LIGNE_SCRIPT, ctx);
    const H = ctx.AimmoHorsLigne as { add: (o: string, k: string, a: string, p: unknown) => Promise<unknown> };
    await H.add('a'.repeat(32), 'visite.note', 'rdv-00000001', { text: 'Note' }).then(
      () => shown.push('gardée'),
      (e: Error) => shown.push(e.message),
    );
    expect(shown).toEqual([expect.stringMatching(/^Cet appareil ne peut rien garder sans réseau/)]);
  });

    it('[R277] le téléphone juge la photo exactement comme le serveur', () => {
    const ctx: Record<string, unknown> = { btoa, Uint8Array, JSON };
    runInNewContext(HORS_LIGNE_SCRIPT, ctx);
    const photo = (ctx.AimmoHorsLigne as { photo: { hdr: (l: Luma[]) => any; judge: (l: Luma) => any; encode: (l: Luma) => unknown } }).photo;
    for (const list of [[dark, bright], [blur(dark), blur(bright)], [scene(), scene()], [dark], [scene((v) => v * 0.3), scene((v) => v * 0.6)]]) {
      const server = horsLigne.hdrPhoto(list);
      const local = photo.hdr(list);
      expect(local.ok, String(list.length)).toBe(server.ok);
      if (server.ok) expect(local.verdict.figures).toEqual(server.verdict.figures);
      else expect(local.code).toBe(server.code === 'photo_refusee' ? server.verdict!.problems[0] : server.code);
    }
    for (const img of [dark, bright, scene(), blur(scene())]) expect(photo.judge(img)).toEqual(horsLigne.judgePhoto(img));
    expect(photo.encode(dark)).toEqual(horsLigne.encodeLuma(dark));
  });

  it('la visite sans réseau est gardée avec la coquille, servie sans rien d’extérieur ; le budget de l’application tient', () => {
    expect(AGENT_APP_SHELL).toContain('/app/hors-ligne.js');
    // Pas chargée avec la page : elle n'entre pas dans le premier chargement de l'application [R201].
    expect(HTML).not.toContain('hors-ligne.js');
    expect(OFFLINE).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|localStorage|https?:\/\//);
    expect(OFFLINE).not.toMatch(/caches\./);
    expect(budgetProblems({ html: '', js: OFFLINE }, BUDGETS.page)).toEqual([]);
    expect(budgetProblems({ html: HTML, css: AGENT_APP_FILES['/app/app.css']!, js: APP }, BUDGETS.application)).toEqual([]);
  });
});

describeWithSqlite('AU103 · la photo entière, de la caméra au rangement', () => {
  const field = async (w: World, idb: Map<string, unknown>, net: Parameters<typeof phone>[2]) => {
    w.setClock(w.visitStart - 2 * HOUR);
    await phone(w, idb, { network: true });
    w.setClock(w.visitStart + 10 * MIN);
    return phone(w, idb, net);
  };
  const shoot = async (t: Awaited<ReturnType<typeof phone>>, one: Shot, two: Shot) => {
    const [a, b] = t.root().all().filter((e) => e.tagName === 'input' && e.attributes.type === 'file');
    (a as unknown as { files: unknown[] }).files = [one];
    a!.listeners.change!({});
    (b as unknown as { files: unknown[] }).files = [two];
    b!.listeners.change!({});
    await t.tick();
  };
  const images = (idb: Map<string, unknown>) => [...idb.keys()].filter((k) => k.startsWith('image:'));

  it('[R677] la caméra prend elle-même trois lumières sans que l’agent bouge ; l’image entière fondue est gardée, puis rangée au retour du réseau', async () => {
    const w = await setup();
    const idb = new Map<string, unknown>();
    const cam = fakeCam({ min: -2, max: 2 });
    const net = { network: false, camera: cam };
    const t = await field(w, idb, net);
    await t.click(t.find('button', 'Photo en trois lumières'));
    expect(t.root().all().some((e) => e.tagName === 'video')).toBe(true);
    expect(t.find('p', 'Cadrez la pièce, puis déclenchez.')).toBeDefined();
    await t.click(t.find('button', 'Déclencher, sans bouger'));
    // Sombre, moyenne, claire : la caméra a réglé sa lumière trois fois, puis s'est fermée.
    expect(cam.asked).toEqual([-2, 0, 2]);
    expect(cam.stopped()).toBeGreaterThan(0);
    expect(t.find('strong', 'Vue d’ensemble : faite')).toBeDefined();
    const [op] = (await t.H.pending()) as { payload: { exposures: unknown[]; image: { width: number; height: number; bytes: number; sha256: string } } }[];
    expect(op!.payload.exposures).toHaveLength(3);
    // L'image entière, à la taille de la prise, et non la version réduite de 128 points.
    expect(op!.payload.image).toMatchObject({ width: 1280, height: 960 });
    expect(images(idb)).toHaveLength(1);
    // Sans réseau, rien n'est rangé ; le réseau revient : la saisie puis l'image partent.
    net.network = true;
    await t.online();
    expect(t.calls.filter((c) => c.startsWith('POST /v1/hors-ligne/photos/'))).toHaveLength(1);
    expect(await w.db.first('SELECT exposures, image_width, image_height FROM visit_photos')).toEqual({ exposures: 3, image_width: 1280, image_height: 960 });
    expect(w.media.size).toBe(1);
    const [stored] = [...w.media.values()];
    expect(stored!.type).toBe('image/jpeg');
    expect(stored!.bytes.length).toBe(op!.payload.image.bytes);
    expect(horsLigne.jpegSize(stored!.bytes)).toEqual({ width: 1280, height: 960 });
    expect(await horsLigne.sha256Hex(stored!.bytes)).toBe(op!.payload.image.sha256);
    // Rangée : elle s'efface du téléphone, et l'écran dit que tout est envoyé.
    expect(images(idb)).toEqual([]);
    expect(await (t.ctx.AimmoHorsLigne as { uploads: () => Promise<unknown[]> }).uploads()).toEqual([]);
    expect(t.find('p', /^Tout est envoyé/)).toBeDefined();
  });

  it('[R677] une caméra qui ne règle pas sa lumière est refermée ; l’agent fait deux prises, fondues de même en image entière', async () => {
    const w = await setup();
    const idb = new Map<string, unknown>();
    const cam = fakeCam(null);
    const t = await field(w, idb, { network: false, camera: cam });
    await t.click(t.find('button', 'Photo en trois lumières'));
    expect(t.find('p', /^Cette caméra ne règle pas sa lumière/)).toBeDefined();
    expect(cam.stopped()).toBe(1);
    expect(t.root().all().some((e) => e.tagName === 'video')).toBe(false);
    await shoot(t, { luma: dark, width: 1600, height: 1200 }, { luma: bright, width: 1600, height: 1200 });
    const [op] = (await t.H.pending()) as { payload: { exposures: unknown[]; image: { width: number; height: number } } }[];
    expect(op!.payload.exposures).toHaveLength(2);
    expect(op!.payload.image).toMatchObject({ width: 1600, height: 1200 });
  });

  it('[R677] une image trop petite pour une annonce, ou un JPEG relu sombre, est refusée sur place ; rien n’est gardé', async () => {
    const w = await setup();
    const idb = new Map<string, unknown>();
    const t = await field(w, idb, { network: false });
    // Sans caméra réglable, pas de bouton des trois lumières.
    expect(t.find('button', 'Photo en trois lumières')).toBeUndefined();
    await shoot(t, { luma: dark, width: 800, height: 800 }, { luma: bright, width: 800, height: 800 });
    expect(t.find('p', /^Photo refusée\. Image trop petite/)).toBeDefined();
    expect(await t.H.pending()).toEqual([]);
    expect(images(idb)).toEqual([]);
    // Le JPEG produit est relu : une toile qui rend une image sombre la fait refuser, même de bonnes prises.
    const Real = t.ctx.OffscreenCanvas as typeof camera.OffscreenCanvas;
    t.ctx.OffscreenCanvas = class extends Real {
      override async convertToBlob(o: { type: string }) {
        const b = await super.convertToBlob(o);
        for (let i = 0; i < b.luma.luma.length; i++) b.luma.luma[i] = Math.round(b.luma.luma[i]! * 0.2);
        return b;
      }
    };
    await shoot(t, { luma: dark }, { luma: bright });
    expect(t.find('p', /^Photo refusée\. Trop sombre/)).toBeDefined();
    expect(await t.H.pending()).toEqual([]);
    expect(images(idb)).toEqual([]);
  });

  it('[R677] deux photos faites des mêmes prises partagent leur image : elle reste jusqu’à ce que les deux soient rangées', async () => {
    const w = await setup();
    const idb = new Map<string, unknown>();
    const net = { network: false };
    const t = await field(w, idb, net);
    await shoot(t, { luma: dark }, { luma: bright });
    await shoot(t, { luma: dark }, { luma: bright });
    const ops = (await t.H.pending()) as { payload: { shot: string; image: { sha256: string } } }[];
    expect(ops.map((o) => o.payload.shot)).toEqual(['vue-ensemble', 'acces']);
    expect(ops[0]!.payload.image.sha256).toBe(ops[1]!.payload.image.sha256);
    expect(images(idb)).toHaveLength(1);
    net.network = true;
    await t.online();
    for (let i = 0; i < 5 && (await w.count('visit_photo_files')) < 2; i++) await t.tick();
    expect(t.calls.filter((c) => c.startsWith('POST /v1/hors-ligne/photos/'))).toHaveLength(2);
    expect(await w.count('visit_photo_files')).toBe(2);
    expect(images(idb)).toEqual([]);
  });

  it('[R677] le rangement fermé : l’image reste sur le téléphone, l’écran le dit, et elle part dès qu’il rouvre', async () => {
    const w = await setup();
    const idb = new Map<string, unknown>();
    const net = { network: false };
    const t = await field(w, idb, net);
    await shoot(t, { luma: dark }, { luma: bright });
    w.services.images = null;
    net.network = true;
    await t.online();
    expect(await w.count('visit_photos')).toBe(1);
    expect(await w.count('visit_photo_files')).toBe(0);
    expect(images(idb)).toHaveLength(1);
    expect(t.find('p', /^1 image entière attend d’être rangée/)).toBeDefined();
    // Fermée puis rouverte, l'application garde l'image et la liste des images à envoyer.
    const again = await phone(w, idb, net);
    expect(await (again.ctx.AimmoHorsLigne as { uploads: () => Promise<unknown[]> }).uploads()).toHaveLength(1);
    w.services.images = { put: async (key, bytes, type) => void w.media.set(key, { bytes: bytes.slice(), type }) };
    await again.online();
    expect(await w.count('visit_photo_files')).toBe(1);
    expect(images(idb)).toEqual([]);
    expect(await (again.ctx.AimmoHorsLigne as { uploads: () => Promise<unknown[]> }).uploads()).toEqual([]);
  });

  it('[R677] AU103b · par l’adaptateur réel de l’application, l’image annoncée est rangée dans `MEDIA` sous `visites/`', async () => {
    const kept = new Map<string, { bytes: Uint8Array; type: string | undefined }>();
    const MEDIA = {
      get: async () => null,
      put: async (key: string, value: Uint8Array, options?: { httpMetadata?: { contentType?: string } }) => void kept.set(key, { bytes: value.slice(), type: options?.httpMetadata?.contentType }),
    } as unknown as NonNullable<Env['MEDIA']>;
    const w = await setup({ app: { MEDIA } });
    const idb = new Map<string, unknown>();
    const net = { network: false };
    const t = await field(w, idb, net);
    await shoot(t, { luma: dark }, { luma: bright });
    const [op] = (await t.H.pending()) as { payload: { image: { bytes: number; sha256: string } } }[];
    net.network = true;
    await t.online();
    expect(w.deposits).toEqual([{ status: 200, code: undefined }]);
    expect(w.media.size).toBe(0);
    const [[key, stored]] = [...kept.entries()] as [[string, { bytes: Uint8Array; type: string | undefined }]];
    expect(kept.size).toBe(1);
    expect(key).toMatch(new RegExp(`^visites/${w.agent.networkId}/${w.visitId}/[0-9a-f]+\\.jpg$`));
    expect(stored.type).toBe('image/jpeg');
    expect(stored.bytes.length).toBe(op!.payload.image.bytes);
    expect(await horsLigne.sha256Hex(stored.bytes)).toBe(op!.payload.image.sha256);
    expect(await w.db.first('SELECT media_key FROM visit_photo_files')).toEqual({ media_key: key });
    expect(images(idb)).toEqual([]);
  });

  it('[R677] AU103b · sans `MEDIA`, l’adaptateur réel répond 503 sans rien écrire ; l’image reste sur le téléphone', async () => {
    for (const env of [{}, { MEDIA: { get: async () => null } as unknown as NonNullable<Env['MEDIA']> }]) {
      const w = await setup({ app: env });
      const idb = new Map<string, unknown>();
      const net = { network: false };
      const t = await field(w, idb, net);
      await shoot(t, { luma: dark }, { luma: bright });
      net.network = true;
      await t.online();
      expect(w.deposits.length).toBeGreaterThan(0);
      expect(w.deposits.every((d) => d.status === 503 && d.code === 'depot_indisponible')).toBe(true);
      expect(await w.count('visit_photos')).toBe(1);
      expect(await w.count('visit_photo_files')).toBe(0);
      expect(images(idb)).toHaveLength(1);
      expect(t.find('p', /^1 image entière attend d’être rangée/)).toBeDefined();
    }
  });

  it('[R677] [R16] le dépôt : un autre rôle est refusé avant la lecture du fichier ; un autre type ou un fichier trop lourd ne sont pas lus', async () => {
    const w = await setup();
    const path = '/v1/hors-ligne/photos/device-test-1/op-photo-01';
    const jpeg = { 'content-type': 'image/jpeg' };
    const r1 = await w.call(w.direction, 'POST', path, new Uint8Array([1]), jpeg);
    expect(r1.status).toBe(403);
    expect(await r1.json()).toMatchObject({ rule: 'R16' });
    expect((await w.call(w.agent, 'POST', path, '{}')).status).toBe(415);
    expect((await w.call(w.agent, 'POST', path, new Uint8Array([1]), { ...jpeg, 'content-length': String(horsLigne.IMAGE_MAX_BYTES + 1) })).status).toBe(413);
    const r4 = await w.call(w.agent, 'POST', path, new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), jpeg);
    expect(r4.status).toBe(404);
    expect(await r4.json()).toMatchObject({ code: 'photo_inconnue' });
  });
});
