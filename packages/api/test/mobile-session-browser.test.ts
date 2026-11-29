import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { buildSync, transformSync } from 'esbuild';
import { describe, expect, it } from 'vitest';
import { FicheClient, RendezVous, SqlJournalStore, applyMigrations, fromSyncSqlite } from '@aimmo/core';
import { loadMigrations } from '../../core/test/migrations.ts';
import { openMemoryDatabase } from '../../core/test/sqlite.ts';
import { AGENT_APP_FILES } from '../src/agent-app.ts';
import { handleRequest, sha256Hex, type ApiConfig } from '../src/index.ts';
import { API_ORIGIN } from '../../mobile/src/shell.ts';
import { packNativeFiles, NATIVE_SCRIPT_OPTIONS } from '../../mobile/src/pack.ts';
import type { SessionValues } from '../../mobile/src/session.ts';

const KEY = 'connexion-mobile-inventee-' + 'a'.repeat(32);
const LOCAL = 'https://localhost';
let chromium: any = null;
try { chromium = createRequire(import.meta.url)('playwright').chromium; } catch { /* Ces parcours se disent sautés sans Chromium. */ }
const defer = <T>() => { let resolve!: (value: T) => void; let reject!: (reason: Error) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };

async function app(initial: SessionValues, options: { slow?: Promise<unknown>; refuseWrite?: boolean; launchUrl?: string; slowWrite?: Promise<void>; field?: boolean; invitation?: string; brokenBootstrap?: boolean; missingBootstrap?: boolean; webPlatform?: boolean; legacy?: string; identity?: boolean } = {}) {
  const raw = openMemoryDatabase();
  const db = fromSyncSqlite(raw);
  await applyMigrations(db, loadMigrations());
  const preparing = new Date('2026-12-07T08:00:00.000Z'), fieldTime = new Date('2026-12-08T09:40:00.000Z');
  const store = new FicheClient(db, { now: () => options.field ? preparing : new Date() });
  const network = await store.createNetwork('Réseau mobile inventé');
  const agent = await store.createAgent({ networkId: network.id, firstName: 'Alex', lastName: 'Exemple' });
  let appointmentId: string | null = null;
  if (options.field) {
    const rdv = new RendezVous(db, new SqlJournalStore(db), { now: () => preparing });
    const viewer = { role: 'agent' as const, userId: agent.id, networkId: network.id };
    await rdv.setAvailability(viewer, { weekly: [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, from: '09:00', to: '19:00' })) });
    const person = await store.createPerson({ networkId: network.id, agentId: agent.id, firstName: 'Camille', lastName: 'Exemple' });
    const property = await store.createProperty({ networkId: network.id, agentId: agent.id, reference: 'NAT-ESSAI', kind: 'land', city: 'Ville inventée', priceEur: 100_000, surfaceM2: 800, rooms: 0, status: 'available' });
    const booked = await rdv.book({ networkId: network.id, agentId: agent.id, personId: person.id, propertyId: property.id, kind: 'estimation', start: new Date('2026-12-08T09:30:00.000Z'), source: 'agent' });
    if (!booked.ok) throw new Error(booked.code);
    appointmentId = booked.appointment.id;
  }
  const config: ApiConfig = { db, ...(options.field ? { now: () => fieldTime } : {}), mode: 'essai', apiKeys: JSON.stringify([{ sha256: await sha256Hex(KEY), role: 'agent', userId: agent.id, networkId: network.id }]) };
  if (options.invitation) {
    const at = config.now?.() || new Date();
    await db.run('INSERT INTO access_invitations (id, network_id, token_sha256, grants, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)', ['invitation-mobile-inventee', network.id, await sha256Hex(options.invitation), JSON.stringify([{ role: 'agent', userId: agent.id }, { role: 'direction', userId: agent.id }]), new Date(at.getTime() + 86_400_000).toISOString(), at.toISOString()]);
  }
  const browser = await chromium.launch();
  const context = await browser.newContext();
  let saved = { ...initial };
  const calls: Array<{ path: string; authorization: string | undefined }> = [];
  const writes: SessionValues[] = [];
  const files = packNativeFiles(AGENT_APP_FILES, transformSync);
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  for (const [entry, path] of [['bootstrap', 'app/native.js']]) {
    files[path!] = buildSync({ entryPoints: [root + 'packages/mobile/web/' + entry + '.js'], bundle: true, platform: 'browser', ...NATIVE_SCRIPT_OPTIONS, write: false }).outputFiles[0]!.text;
  }
  if (options.identity) await context.addInitScript((identity: unknown) => (globalThis as any).localStorage.setItem('aimmo.appareil', JSON.stringify(identity)), { networkId: network.id, userId: agent.id, role: 'agent' });
  if (options.brokenBootstrap) files['app/native.js'] = 'globalThis.AIMMO_NATIVE_SHELL=true;';
  if (options.missingBootstrap) delete files['app/native.js'];
  if (options.legacy) await context.addInitScript((key: string) => (globalThis as any).localStorage.setItem('aimmo.cle', key), options.legacy);
  await context.exposeFunction('__readNative', async () => options.slow ? options.slow : ({ initialized: true, ...saved, launchId: 'lancement-browser-invente' }));
  await context.exposeFunction('__launchNative', async () => options.launchUrl ? { url: options.launchUrl } : undefined);
  await context.exposeFunction('__writeNative', async (values: SessionValues) => {
    writes.push({ ...values });
    if (options.slowWrite) await options.slowWrite;
    if (options.refuseWrite) throw new Error('Rangement inventé indisponible');
    saved = { ...values };
  });
  let disconnected = false, loseAnswer = false;
  await context.exposeFunction('__requestNative', async (input: { url: string; method: string; headers: Record<string, string>; data?: string }) => {
    const url = new URL(input.url);
    if (url.origin !== API_ORIGIN) throw new Error('Origine refusée par la fixture');
    calls.push({ path: url.pathname, authorization: input.headers.authorization });
    if (disconnected) throw new Error('Mode avion inventé');
    const response = await handleRequest(new Request(input.url, { method: input.method, headers: input.headers, ...(input.data ? { body: input.data } : {}) }), config);
    if (loseAnswer && url.pathname === '/v1/hors-ligne/saisies') throw new Error('Accusé inventé perdu après réception');
    return { status: response.status, headers: Object.fromEntries(response.headers), data: /json/i.test(response.headers.get('content-type') || '') ? await response.json() : Buffer.from(await response.arrayBuffer()).toString('base64') };
  });
  // La vraie couche JS Capacitor reste exécutée ; seuls les appels aux OS sont remplacés par cette frontière inventée.
  await context.addInitScript((webPlatform: boolean) => {
    const g = globalThis as any, listeners = new Map<string, Array<(event: unknown) => unknown>>();
    if (!webPlatform) g.androidBridge = {};
    g.Capacitor = {
      PluginHeaders: [
        { name: 'AimmoSession', methods: [{ name: 'read', rtype: 'promise' }, { name: 'write', rtype: 'promise' }] },
        { name: 'App', methods: [{ name: 'getLaunchUrl', rtype: 'promise' }, { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'promise' }] },
        { name: 'Network', methods: [{ name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'promise' }] },
        { name: 'SystemBars', methods: [{ name: 'setStyle', rtype: 'promise' }] },
        { name: 'CapacitorHttp', methods: [{ name: 'request', rtype: 'promise' }] },
      ],
      nativePromise: async (plugin: string, method: string, input: unknown) => {
        if (plugin === 'AimmoSession') return method === 'read' ? g.__readNative() : g.__writeNative(input);
        if (plugin === 'App' && method === 'getLaunchUrl') return g.__launchNative();
        if (plugin === 'CapacitorHttp') return g.__requestNative(input);
        return {};
      },
      nativeCallback: (plugin: string, method: string, input: { eventName: string }, callback: (event: unknown) => unknown) => {
        const key = plugin + ':' + input.eventName;
        listeners.set(key, [...(listeners.get(key) || []), callback]);
        return Promise.resolve(key);
      },
    };
    g.__emitNative = async (plugin: string, event: string, data: unknown) => Promise.all((listeners.get(plugin + ':' + event) || []).map((callback) => callback(data)));
  }, !!options.webPlatform);
  await context.route('**/*', async (route: any) => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== LOCAL) throw new Error('Une requête extérieure a quitté le test');
    if (url.pathname.startsWith('/v1/')) {
      const headers = request.headers();
      calls.push({ path: url.pathname, authorization: headers.authorization });
      const response = await handleRequest(new Request(API_ORIGIN + url.pathname + url.search, { method: request.method(), headers, ...(request.postDataBuffer() ? { body: request.postDataBuffer() } : {}) }), config);
      return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
    }
    const path = url.pathname === '/app/' ? 'app/index.html' : url.pathname.slice(1);
    const body = files[path];
    if (body === undefined) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: 200, contentType: path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : path.endsWith('.svg') ? 'image/svg+xml' : 'text/html', body });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  if (options.field) await page.clock.setFixedTime(fieldTime);
  return { page, context, calls, writes, db, store, agent, network, appointmentId, loseAnswer: (value: boolean) => { loseAnswer = value; }, offline: (value: boolean) => { disconnected = value; }, saved: () => ({ ...saved }), config,
    close: async () => { await browser.close(); raw.close(); } };
}

describe.skipIf(chromium === null)('NAT02 · vraie coquille Chromium avec API et données inventées', () => {
  it('[R16] une lecture lente retient le boot puis ouvre la bonne adresse DS007 à froid', async () => {
    const read = defer<unknown>();
    const t = await app({ primary: KEY, management: null }, { slow: read.promise, launchUrl: API_ORIGIN + '/app/#clients' });
    try {
      await t.page.goto(LOCAL + '/app/');
      expect(await t.page.locator('#connexion').isVisible()).toBe(false);
      expect(t.calls).toEqual([]);
      read.resolve({ initialized: true, primary: KEY, management: null, launchId: 'lancement-browser-invente' });
      await t.page.locator('#clients').waitFor({ state: 'visible' });
      expect(t.calls.some((call) => call.path === '/v1/moi' && call.authorization === 'Bearer ' + KEY)).toBe(true);
      expect(await t.page.evaluate(() => (globalThis as any).localStorage.getItem('aimmo.cle'))).toBeNull();
    } finally { await t.close(); }
  });

  it('[R16] une écriture refusée ne connecte pas et n’écrit jamais la clé dans localStorage', async () => {
    const t = await app({ primary: null, management: null }, { refuseWrite: true });
    try {
      await t.page.goto(LOCAL + '/app/');
      await t.page.locator('#connexion').waitFor({ state: 'visible' });
      await t.page.locator('#connexion summary').click();
      await t.page.locator('#cle').fill(KEY);
      await t.page.locator('#form-connexion button[type=submit]').click();
      await t.page.waitForFunction(() => ((globalThis as any).document.getElementById('erreur')?.textContent ?? '').includes('ne peut pas garder'));
      expect(t.calls).toEqual([]);
      expect(t.writes).toEqual([{ primary: KEY, management: null }]);
      expect(await t.page.evaluate(() => (globalThis as any).localStorage.getItem('aimmo.cle'))).toBeNull();
      expect(await t.page.locator('#accueil').isVisible()).toBe(false);
    } finally { await t.close(); }
  });

  it('[R16] la relance retrouve la connexion native, et une révocation au retour actif la ferme durablement', async () => {
    const t = await app({ primary: KEY, management: null });
    try {
      await t.page.goto(LOCAL + '/app/');
      await t.page.locator('#accueil').waitFor({ state: 'visible' });
      await t.page.reload();
      await t.page.locator('#accueil').waitFor({ state: 'visible' });
      expect(await t.page.evaluate(() => (globalThis as any).localStorage.getItem('aimmo.cle'))).toBeNull();
      t.config.apiKeys = JSON.stringify(JSON.parse(t.config.apiKeys!).map((entry: Record<string, unknown>) => ({ ...entry, sha256: '0'.repeat(64) })));
      await t.page.evaluate(() => (globalThis as any).__emitNative('App', 'appStateChange', { isActive: true }));
      await t.page.locator('#connexion').waitFor({ state: 'visible' });
      expect(t.saved()).toEqual({ primary: null, management: null });
      await t.page.reload();
      await t.page.locator('#connexion').waitFor({ state: 'visible' });
      expect(await t.page.locator('#accueil').isVisible()).toBe(false);
    } finally { await t.close(); }
  });
  it('[R13] le lien chaud DS007 reste local, les liens extérieurs sont refusés et une notification suit son écran existant', async () => {
    const t = await app({ primary: KEY, management: null });
    try {
      await t.page.goto(LOCAL + '/app/');
      await t.page.locator('#accueil').waitFor({ state: 'visible' });
      await t.page.evaluate((url: string) => (globalThis as any).__emitNative('App', 'appUrlOpen', { url }), API_ORIGIN + '/app/#clients');
      await t.page.locator('#clients').waitFor({ state: 'visible' });
      await t.page.getByText('Aucun client pour le moment.', { exact: true }).waitFor({ state: 'visible' });
      expect(t.page.url()).toBe(LOCAL + '/app/#clients');
      await t.page.evaluate((url: string) => (globalThis as any).__emitNative('App', 'appUrlOpen', { url }), API_ORIGIN + '/app/#clients');
      expect(t.page.url()).toBe(LOCAL + '/app/#clients');
      await t.page.evaluate(() => (globalThis as any).__emitNative('App', 'appUrlOpen', { url: 'https://autre.example.test/app/#mes-biens' }));
      expect(t.page.url()).toBe(LOCAL + '/app/#clients');
      await t.page.locator('#native-liaison').waitFor({ state: 'visible' });
      await t.page.evaluate((url: string) => (globalThis as any).__emitNative('App', 'appUrlOpen', { url }), API_ORIGIN + '/notifications/envoi-invente');
      await t.page.locator('#outils').waitFor({ state: 'visible' });
      await t.page.getByText('Cette notification n’est plus parmi les vôtres.', { exact: true }).waitFor({ state: 'visible' });
      expect(t.page.url().startsWith(LOCAL + '/app/')).toBe(true);
      expect(await t.page.evaluate(() => (globalThis as any).sessionStorage.getItem('aimmo.native.liens'))).not.toContain('envoi-invente');
    } finally { await t.close(); }
  });

  it('[R16] une déconnexion pendant le rangement attend son effacement et ne reconnecte pas après sa réponse tardive', async () => {
    const write = defer<void>();
    const t = await app({ primary: null, management: null }, { slowWrite: write.promise });
    try {
      await t.page.goto(LOCAL + '/app/');
      await t.page.locator('#connexion').waitFor({ state: 'visible' });
      await t.page.locator('#connexion summary').click();
      await t.page.locator('#cle').fill(KEY);
      await t.page.locator('#form-connexion button[type=submit]').click();
      await expect.poll(() => t.writes.length).toBe(1);
      // Le geste est déclenché même si le bouton de l’en-tête est masqué sur Connexion.
      await t.page.evaluate(() => (globalThis as any).document.getElementById('sortir').click());
      expect(await t.page.locator('#attente').isVisible()).toBe(true);
      write.resolve();
      await t.page.locator('#connexion').waitFor({ state: 'visible' });
      expect(t.saved()).toEqual({ primary: null, management: null });
      expect(t.calls).toEqual([]);
      await t.page.reload();
      await t.page.locator('#connexion').waitFor({ state: 'visible' });
      expect(t.calls).toEqual([]);
    } finally { await t.close(); }
  });

  it('[R276] une note gardée dans le vrai IndexedDB survit à la relance, son accusé perdu ne la double pas et les droits du rendez-vous sont relus', async () => {
    const t = await app({ primary: KEY, management: null }, { field: true });
    const pending = () => t.page.evaluate(() => (globalThis as any).AimmoHorsLigne.pending());
    const count = async (table: 'offline_ops' | 'visit_field_notes') => (await t.db.first<{ n: number }>('SELECT COUNT(*) AS n FROM ' + table))!.n;
    try {
      await t.page.goto(LOCAL + '/app/');
      await t.page.getByRole('button', { name: 'Mes visites sans réseau' }).waitFor({ state: 'visible' });
      t.offline(true);
      await t.page.reload();
      await t.page.locator('#hors-ligne textarea').waitFor({ state: 'visible' });
      await t.page.locator('#hors-ligne textarea').fill('Terrain observé pendant l’essai inventé.');
      await t.page.getByRole('button', { name: 'Garder la note', exact: true }).click();
      await expect.poll(async () => (await pending()).length).toBe(1);
      await t.page.reload();
      await t.page.locator('#hors-ligne textarea').waitFor({ state: 'visible' });
      expect(await pending()).toHaveLength(1);
      t.offline(false); t.loseAnswer(true);
      await t.page.evaluate(() => (globalThis as any).__emitNative('Network', 'networkStatusChange', { connected: true }));
      await expect.poll(() => count('offline_ops')).toBe(1);
      expect(await pending()).toHaveLength(1);
      t.loseAnswer(false);
      await t.page.evaluate(() => Promise.all([(globalThis as any).__emitNative('Network', 'networkStatusChange', { connected: true }), (globalThis as any).__emitNative('App', 'appStateChange', { isActive: true })]));
      await expect.poll(async () => (await pending()).length).toBe(0);
      expect(await count('offline_ops')).toBe(1);
      expect(await count('visit_field_notes')).toBe(1);
      t.offline(true);
      await t.page.locator('#hors-ligne textarea').fill('Deuxième note inventée, désormais hors de ses droits.');
      await t.page.getByRole('button', { name: 'Garder la note', exact: true }).click();
      await expect.poll(async () => (await pending()).length).toBe(1);
      const other = await t.store.createAgent({ networkId: t.network.id, firstName: 'Sam', lastName: 'Exemple' });
      await t.db.run('UPDATE appointments SET agent_id = ? WHERE id = ?', [other.id, t.appointmentId!]);
      t.offline(false);
      await t.page.evaluate(() => (globalThis as any).__emitNative('Network', 'networkStatusChange', { connected: true }));
      await expect.poll(async () => (await pending()).length).toBe(0);
      expect(await count('visit_field_notes')).toBe(1);
      expect(await t.page.evaluate(() => (globalThis as any).AimmoHorsLigne.refused())).toMatchObject([{ code: 'pas_son_rendez_vous', rule: 'R16' }]);
    } finally { await t.close(); }
  });

  it('[R13] un bootstrap absent, une plateforme web ou un pont incomplet ferment le paquet natif sans lire ni écrire une clé web', async () => {
    for (const failure of [{ missingBootstrap: true }, { webPlatform: true }, { brokenBootstrap: true }]) {
      const t = await app({ primary: KEY, management: null }, { ...failure, legacy: KEY });
      await t.context.addInitScript(() => {
        const g = globalThis as any, get = Storage.prototype.getItem;
        g.__legacyKeyReads = 0;
        Storage.prototype.getItem = function (name: string) { if (name === 'aimmo.cle' || name === 'aimmo.cle.direction') g.__legacyKeyReads++; return get.call(this, name); };
      });
      try {
        await t.page.goto(LOCAL + '/app/');
        await t.page.getByText('La connexion sécurisée est indisponible. Fermez AIMMO puis rouvrez l’application.', { exact: true }).waitFor({ state: 'visible' });
        expect(t.calls).toEqual([]);
        await t.page.locator('#connexion summary').click();
        const replacement = 'autre-acces-invente-' + 'b'.repeat(32);
        await t.page.locator('#cle').fill(replacement);
        await t.page.locator('#form-connexion button[type=submit]').click();
        await t.page.getByText('Cet appareil ne peut pas garder la clé.', { exact: true }).waitFor({ state: 'visible' });
        expect(await t.page.evaluate(() => (globalThis as any).__legacyKeyReads)).toBe(0);
        expect(await t.page.evaluate(() => (globalThis as any).localStorage.getItem('aimmo.cle'))).toBe(KEY);
        expect(t.calls).toEqual([]);
        expect(t.writes).toEqual([]);
      } finally { await t.close(); }
    }
  });

  it('[R13] [R16] ouvrir une invitation ne consomme rien ; le geste range les deux accès atomiquement et le froid ne la rouvre pas à la relance', async () => {
    const token = 'lien-invente-' + 'x'.repeat(30);
    const t = await app({ primary: null, management: null }, { invitation: token, launchUrl: API_ORIGIN + '/app/#invitation=' + token });
    try {
      await t.page.goto(LOCAL + '/app/');
      await t.page.locator('#invitation').waitFor({ state: 'visible' });
      expect(t.page.url()).toBe(LOCAL + '/app/');
      expect(t.calls).toEqual([]);
      expect((await t.db.first<{ used_at: string | null }>('SELECT used_at FROM access_invitations'))!.used_at).toBeNull();
      await t.page.locator('#entrer-invitation').dblclick();
      await t.page.locator('#accueil').waitFor({ state: 'visible' });
      expect(t.writes).toHaveLength(1);
      expect(t.saved().primary).toEqual(expect.any(String));
      expect(t.saved().management).toEqual(expect.any(String));
      expect(t.saved().management).not.toBe(t.saved().primary);
      expect(await t.page.evaluate(() => (globalThis as any).localStorage.getItem('aimmo.cle'))).toBeNull();
      expect(await t.page.evaluate(() => (globalThis as any).localStorage.getItem('aimmo.cle.direction'))).toBeNull();
      await t.page.reload();
      await t.page.locator('#accueil').waitFor({ state: 'visible' });
      expect(t.calls.filter((call) => call.path === '/v1/acces/invitation')).toHaveLength(1);
      expect(await t.page.locator('#invitation').isVisible()).toBe(false);
      await t.page.locator('#vers-reseau').click();
      await t.page.locator('#reseau').waitFor({ state: 'visible' });
      expect(t.page.url()).toBe(LOCAL + '/app/reseau.html');
      await t.page.reload();
      await t.page.locator('#reseau').waitFor({ state: 'visible' });
      await t.page.locator('#vers-journee').click();
      await t.page.locator('#accueil').waitFor({ state: 'visible' });
      expect(t.page.url()).toBe(LOCAL + '/app/');
    } finally { await t.close(); }
  });

  it('[R676] le passage natif en arrière-plan retire le mode privé visible sans effacer une note en cours', async () => {
    const t = await app({ primary: KEY, management: null }, { field: true });
    try {
      await t.page.goto(LOCAL + '/app/');
      await t.page.getByRole('button', { name: 'Mes visites sans réseau' }).click();
      await t.page.getByRole('textbox', { name: /Choisissez un code/ }).fill('123456');
      await t.page.getByRole('button', { name: 'Garder pour aujourd’hui', exact: true }).click();
      const contact = t.page.getByText('Aucun numéro pour Camille Exemple.', { exact: true });
      await contact.waitFor({ state: 'visible' });
      await t.page.locator('#hors-ligne textarea').fill('Note inventée encore en cours.');
      await t.page.evaluate(() => (globalThis as any).__emitNative('App', 'appStateChange', { isActive: false }));
      await contact.waitFor({ state: 'hidden' });
      expect(await t.page.locator('#hors-ligne textarea').inputValue()).toBe('Note inventée encore en cours.');
      await t.page.evaluate(() => (globalThis as any).__emitNative('App', 'appStateChange', { isActive: true }));
      expect(await contact.isVisible()).toBe(false);
      expect(await t.page.locator('#hors-ligne textarea').inputValue()).toBe('Note inventée encore en cours.');
    } finally { await t.close(); }
  });

  it('[R16] une révocation masque immédiatement l’écran même si l’effacement protégé est lent', async () => {
    const write = defer<void>();
    const t = await app({ primary: KEY, management: null }, { slowWrite: write.promise });
    let returning: Promise<unknown> | null = null;
    try {
      await t.page.goto(LOCAL + '/app/');
      await t.page.locator('#accueil').waitFor({ state: 'visible' });
      await t.page.getByRole('button', { name: 'Mes visites sans réseau' }).waitFor({ state: 'visible' });
      t.config.apiKeys = JSON.stringify(JSON.parse(t.config.apiKeys!).map((entry: Record<string, unknown>) => ({ ...entry, sha256: '0'.repeat(64) })));
      returning = t.page.evaluate(() => (globalThis as any).__emitNative('App', 'appStateChange', { isActive: true }));
      await expect.poll(() => t.writes.length).toBe(1);
      expect(await t.page.locator('#accueil').isVisible()).toBe(false);
      expect(await t.page.locator('#attente').isVisible()).toBe(true);
      write.resolve(); await returning;
      await t.page.locator('#connexion').waitFor({ state: 'visible' });
      expect(t.saved()).toEqual({ primary: null, management: null });
    } finally { write.resolve(); if (returning) await returning.catch(() => {}); await t.close(); }
  });

  it('[R13] une invitation froide déjà traitée ne revient pas après plus de seize liens chauds puis un rechargement', async () => {
    const token = 'lien-invente-' + 'x'.repeat(30);
    const t = await app({ primary: null, management: null }, { invitation: token, launchUrl: API_ORIGIN + '/app/#invitation=' + token });
    try {
      await t.page.goto(LOCAL + '/app/');
      await t.page.locator('#invitation').waitFor({ state: 'visible' });
      await t.page.locator('#entrer-invitation').click();
      await t.page.locator('#accueil').waitFor({ state: 'visible' });
      // Même origine normalisée, adresses reçues distinctes, en alternant deux écrans DS007.
      const urls = Array.from({ length: 18 }, (_, index) => 'https://' + 'aimmo-api.shawez.workers.dev'.split('').map((letter, bit) => index >> bit % 5 & 1 ? letter.toUpperCase() : letter).join('') + '/app/#' + (index % 2 ? 'outils' : 'clients'));
      await t.page.evaluate(async (links: string[]) => { for (const url of links) await (globalThis as any).__emitNative('App', 'appUrlOpen', { url }); }, urls);
      await t.page.locator('#outils').waitFor({ state: 'visible' });
      expect(await t.page.evaluate(() => JSON.parse((globalThis as any).sessionStorage.getItem('aimmo.native.liens')).length)).toBeLessThanOrEqual(16);
      await t.page.reload();
      await t.page.locator('#outils').waitFor({ state: 'visible' });
      expect(await t.page.locator('#invitation').isVisible()).toBe(false);
      expect(t.calls.filter((call) => call.path === '/v1/acces/invitation')).toHaveLength(1);
    } finally { await t.close(); }
  });

  it('[R16] le navigateur embarqué ne propose aucune clé d’appareil WebAuthn tant que le pont natif du bon RP n’est pas disponible', async () => {
    const disconnected = await app({ primary: null, management: null }, { identity: true });
    try {
      await disconnected.page.goto(LOCAL + '/app/');
      await disconnected.page.locator('#connexion').waitFor({ state: 'visible' });
      expect(await disconnected.page.locator('#entrer-appareil').isVisible()).toBe(false);
      await disconnected.page.locator('#connexion-cle-appareil').waitFor({ state: 'visible' });
      expect(disconnected.calls).toEqual([]);
    } finally { await disconnected.close(); }
    const connected = await app({ primary: KEY, management: null });
    try {
      connected.config.apiKeys = JSON.stringify(JSON.parse(connected.config.apiKeys!).map((entry: Record<string, unknown>) => ({ ...entry, expiresOn: '2099-12-31' })));
      connected.config.cles = { rpId: 'aimmo-api.shawez.workers.dev', origins: [API_ORIGIN] };
      await connected.page.goto(LOCAL + '/app/');
      await connected.page.locator('#accueil').waitFor({ state: 'visible' });
      await connected.page.locator('#outils-ouvrir').click();
      await connected.page.locator('#cles-accueil-voir').click();
      await connected.page.locator('#cles-accueil-corps summary').filter({ hasText: 'Ranger la clé de cet appareil' }).click();
      await connected.page.locator('#cles-accueil-corps').getByText('La clé d’accès de cet appareil n’est pas disponible dans cette version de l’application. Ouvrez AIMMO dans votre navigateur pour cette étape.', { exact: true }).waitFor({ state: 'visible' });
      expect(await connected.page.getByRole('button', { name: 'Ranger la clé de cet appareil', exact: true }).count()).toBe(0);
      expect(connected.calls.some((call) => /\/cles\/(?:enregistrement|preuve|connexion)\//.test(call.path))).toBe(false);
    } finally { await connected.close(); }
  });

});
