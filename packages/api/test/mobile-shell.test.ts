import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { buildSync, transformSync } from 'esbuild';
import { describe, expect, it } from 'vitest';
import { AGENT_APP_FILES } from '../src/agent-app.ts';
import { createNativeFiles, nativeConfig, requestTarget } from '../../mobile/src/shell.ts';
import { nativeFetch, type NativeHttp } from '../../mobile/src/transport.ts';
import { packNativeFiles, NATIVE_SCRIPT_OPTIONS } from '../../mobile/src/pack.ts';
import { checkNativeShellBudget } from '../../mobile/src/budget.ts';

const ORIGIN = 'https://api.aimmo.example.test';
let chromium: any = null;
try { chromium = createRequire(import.meta.url)('playwright').chromium; } catch { /* Le test navigateur se dit sauté ailleurs. */ }

describe('NAT01 · l’application embarquée', () => {
  it('[R13] déclare la caméra déjà utilisée par le Studio, sans demander le micro ni la position', () => {
    const ios = readFileSync(new URL('../../mobile/ios/App/App/Info.plist', import.meta.url), 'utf8');
    const android = readFileSync(new URL('../../mobile/android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
    expect(ios).toMatch(/<key>NSCameraUsageDescription<\/key>\s*<string>[^<]{20,}<\/string>/);
    expect(ios).not.toMatch(/NSMicrophoneUsageDescription|NSLocationWhenInUseUsageDescription|NSLocationAlwaysUsageDescription/);
    expect([...android.matchAll(/<uses-permission\s+android:name="([^"]+)"/g)].map((m) => m[1]).sort()).toEqual(['android.permission.CAMERA', 'android.permission.INTERNET']);
    for (const feature of ['android.hardware.camera', 'android.hardware.camera.autofocus']) expect(android).toContain(`android:name="${feature}" android:required="false"`);
  });
  it('[R278] embarque le catalogue de l’application et ouvre la même coquille, sans réseau', () => {
    const files = createNativeFiles(AGENT_APP_FILES, ORIGIN);
    expect(files['index.html']).toBe(files['app/index.html']);
    expect(files['app/index.html']).toContain('id="connexion"');
    expect(files['app/index.html']).toContain('/app/native.js');
    expect(files['app/hors-ligne.js']).toBe(AGENT_APP_FILES['/app/hors-ligne.js']);
    for (const [path, body] of Object.entries(AGENT_APP_FILES)) {
      if (path.endsWith('.js') && !path.endsWith('/sw.js') && !path.endsWith('/app.js')) expect(files[path.slice(1)], path).toBe(body);
    }
    expect(files['app/index.html']).toContain('viewport-fit=cover');
    const css = files['app/app.css']! + files['app/native.css'];
    for (const side of ['top', 'bottom', 'left', 'right']) expect(css).toContain(`safe-area-inset-${side}`);
    expect(files['app/app.js']).toContain('if (globalThis.AIMMO_NATIVE_SHELL) {} else');
    expect(files['app/app.js']).toContain("var RESEAU_PATH = '/app/reseau.html'");
    expect(files['app/reseau.html']).toContain('id="reseau-corps"');
  });

  it('[R13] conserve le corps et les droits dans le transport natif, sans suivre une redirection', async () => {
    const calls: Parameters<NativeHttp['request']>[0][] = [];
    const http: NativeHttp = { request: async (options) => {
      calls.push(options);
      return { status: 200, headers: { 'content-type': 'application/json' }, data: { data: { id: 'fiction-1' } } };
    } };
    const bridge = nativeFetch(http, fetch, 'capacitor://localhost/app/', ORIGIN);
    const response = await bridge('/v1/essai', { method: 'POST', headers: { authorization: 'Bearer essai-invente', 'content-type': 'application/json' }, body: '{"note":"Essai inventé"}' });
    expect(await response.json()).toEqual({ data: { id: 'fiction-1' } });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ url: `${ORIGIN}/v1/essai`, method: 'POST', disableRedirects: true, headers: { authorization: 'Bearer essai-invente' } });
    expect(calls[0]!.dataType).toBeUndefined();
    expect(calls[0]!.data).toBe('{"note":"Essai inventé"}');
    expect(calls[0]).toMatchObject({ connectTimeout: 30_000, readTimeout: 30_000 });
    // Contrats des deux SDK 8.6.3 : Android teste application/json avant file,
    // iOS teste file avant sa conversion UTF-8. Le texte doit atteindre le serveur tel quel des deux côtés.
    const androidBody = Buffer.from(calls[0]!.data!);
    const iosBody = calls[0]!.dataType === 'file' ? Buffer.from(calls[0]!.data!, 'base64') : Buffer.from(calls[0]!.data!);
    expect(androidBody.toString()).toBe('{"note":"Essai inventé"}');
    expect(iosBody).toEqual(androidBody);
    const redirect = nativeFetch({ request: async () => ({ status: 302, headers: { location: 'https://tiers.example.test/' }, data: '' }) }, fetch, 'capacitor://localhost/app/', ORIGIN);
    await expect(redirect('/v1/essai')).rejects.toThrow('changé d’adresse');
    await expect(bridge('https://tiers.example.test/v1/essai')).rejects.toThrow('extérieure');
    expect(calls).toHaveLength(1);
  });

  it('[R276] transporte les octets d’une pièce et sa réponse sans altération et ne cache aucune réponse', async () => {
    const content = Uint8Array.from([0, 128, 255, 12]);
    const bridge = nativeFetch({ request: async (options) => {
      expect(Buffer.from(options.data!, 'base64')).toEqual(Buffer.from(content));
      expect(options.headers['content-type']).toBe('application/octet-stream');
      expect(options.dataType).toBe('file');
      return { status: 200, headers: { 'content-type': 'application/octet-stream' }, data: Buffer.from(content).toString('base64') };
    } }, fetch, 'capacitor://localhost/app/', ORIGIN);
    const response = await bridge('/v1/piece', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: content });
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(content);
  });

  it('[R276] donne un type de contenu aux octets sans type, exigé par le transport Android', async () => {
    const bridge = nativeFetch({ request: async (options) => {
      expect(options.headers['content-type']).toBe('application/octet-stream');
      expect(options.dataType).toBe('file');
      expect(Buffer.from(options.data!, 'base64')).toEqual(Buffer.from([1, 2, 3]));
      return { status: 204, headers: {}, data: '' };
    } }, fetch, 'capacitor://localhost/app/', ORIGIN);
    expect((await bridge('/v1/piece', { method: 'POST', body: new Uint8Array([1, 2, 3]) })).status).toBe(204);
  });

  it('[R13] rend visibles une panne native, une réponse invalide et une annulation avant envoi', async () => {
    let count = 0;
    const bridge = nativeFetch({ request: async () => { count++; throw new Error('Panne d’essai'); } }, fetch, 'capacitor://localhost/app/', ORIGIN);
    await expect(bridge('/v1/essai')).rejects.toThrow('Panne d’essai');
    const cancelled = AbortSignal.abort();
    await expect(bridge('/v1/essai', { signal: cancelled })).rejects.toMatchObject({ name: 'AbortError' });
    expect(count).toBe(1);
  });

  it('[R201] adapte les barres système aux deux thèmes et montre un secours en cas de panne native', async () => {
    const js = buildSync({ entryPoints: [fileURLToPath(new URL('../../mobile/web/bootstrap.js', import.meta.url))], bundle: true, platform: 'browser', format: 'cjs', external: ['@capacitor/core'], write: false }).outputFiles[0]!.text;
    const styles: string[] = [];
    const messages: any[] = [];
    let changed: (() => void) | null = null;
    let failed = false;
    const theme = { matches: false, addEventListener: (_: string, listener: () => void) => { changed = listener; } };
    const context: Record<string, any> = {
      localStorage: { getItem: () => null, removeItem: () => {} }, sessionStorage: { getItem: () => null, setItem: () => {} },
      fetch: async () => new Response(''), location: { href: 'capacitor://localhost/app/' }, matchMedia: () => theme,
      document: { body: { prepend: (p: any) => messages.push(p) }, createElement: () => ({ setAttribute: () => {} }) },
      require: () => ({
        registerPlugin: (name: string) => name === 'AimmoSession' ? { read: async () => ({ initialized: true, primary: null, management: null, launchId: 'lancement-invente-theme' }), write: async () => {} } : { addListener: async () => ({ remove: async () => {} }), getLaunchUrl: async () => undefined },
        Capacitor: { isNativePlatform: () => true }, CapacitorHttp: { request: async () => ({ status: 200, headers: {}, data: '' }) },
        SystemBarsStyle: { Light: 'LIGHT', Dark: 'DARK' },
        SystemBars: { setStyle: async ({ style }: { style: string }) => { if (failed) throw new Error('Panne d’essai'); styles.push(style); } },
      }),
    };
    runInNewContext(js, context);
    await Promise.resolve();
    expect(styles).toEqual(['LIGHT']);
    expect(context.AIMMO_NATIVE_SHELL).toBe(true);
    expect(context.AIMMO_MEDIA_ORIGIN).toBe('https://aimmo-api.shawez.workers.dev');
    expect(Object.getOwnPropertyDescriptor(context, 'AIMMO_MEDIA_ORIGIN')).toMatchObject({ writable: false, configurable: false });
    theme.matches = true;
    (changed as unknown as () => void)();
    await Promise.resolve();
    expect(styles).toEqual(['LIGHT', 'DARK']);
    failed = true;
    (changed as unknown as () => void)();
    await Promise.resolve();
    await Promise.resolve();
    expect(messages[0]?.textContent).toContain('Vous pouvez continuer à utiliser AIMMO');
  });

  it('[R16] lit seulement les médias publics canoniques, par fetch anonyme et jamais par CapacitorHttp', async () => {
    const path = '/medias/biens/bien-invente/0b6f1d2e-1111-4a2b-8c3d-000000000001.jpg?vignette=1';
    let nativeCalls = 0;
    const webCalls: Array<{ url: string; init?: RequestInit }> = [];
    const bridge = nativeFetch({ request: async () => { nativeCalls++; throw new Error('Ne doit pas servir un média'); } }, async (input, init) => {
      webCalls.push({ url: String(input), ...(init ? { init } : {}) });
      return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/jpeg' } });
    }, 'capacitor://localhost/app/', ORIGIN);
    expect((await bridge(path, { headers: { authorization: 'Bearer essai-invente', cookie: 'session=essai-invente' } })).ok).toBe(true);
    expect(webCalls[0]?.url).toBe(`${ORIGIN}${path}`);
    expect(webCalls[0]?.init).toMatchObject({ method: 'GET', headers: { accept: 'image/*' }, credentials: 'omit', redirect: 'error', mode: 'cors' });
    expect(webCalls[0]?.init?.headers).not.toHaveProperty('authorization');
    expect(webCalls[0]?.init?.headers).not.toHaveProperty('cookie');
    for (const bad of ['/medias/biens/autre/image.jpg', `${path}&source=tiers`, `https://tiers.example.test${path}`]) await expect(bridge(bad)).rejects.toThrow();
    await expect(bridge(path, { method: 'POST', body: 'essai' })).rejects.toThrow();
    expect(nativeCalls).toBe(0);
    expect(webCalls).toHaveLength(1);
    const redirect = nativeFetch({ request: async () => { throw new Error('Pas natif'); } }, async () => new Response(null, { status: 302 }), 'capacitor://localhost/app/', ORIGIN);
    await expect(redirect(path)).rejects.toThrow('changé d’adresse');
  });

  it('[R16] garde le pont natif sur des fichiers embarqués et interdit les domaines de navigation', () => {
    expect(nativeConfig.server).not.toHaveProperty('url');
    expect(nativeConfig.server).not.toHaveProperty('allowNavigation');
    expect(nativeConfig.server?.cleartext).toBe(false);
    expect(nativeConfig.loggingBehavior).toBe('none');
    expect(nativeConfig.android?.allowMixedContent).toBe(false);
    expect(nativeConfig.zoomEnabled).toBe(true);
  });

  it('[R201] impose le budget des octets natifs livrés, parseur froid, pont et styles compris', () => {
    const files = packNativeFiles(AGENT_APP_FILES, transformSync, ORIGIN);
    files['app/native.js'] = buildSync({ entryPoints: [fileURLToPath(new URL('../../mobile/web/bootstrap.js', import.meta.url))], bundle: true, platform: 'browser', ...NATIVE_SCRIPT_OPTIONS, write: false }).outputFiles[0]!.text;
    expect(checkNativeShellBudget(files)).toBeLessThanOrEqual(49_152);
    const large = Array.from({ length: 20_000 }, (_, i) => `${i.toString(36)}:${Math.imul(i, 2654435761).toString(36)};`).join('');
    expect(() => checkNativeShellBudget({ ...files, 'app/native.js': large })).toThrow('49 152');
    expect(() => checkNativeShellBudget({})).toThrow('manque');
  });

  it('[R13] ne transmet les appels que vers l’API choisie, jamais vers un tiers ni vers une adresse avec identifiants', () => {
    expect(requestTarget('/v1/moi', ORIGIN, 'capacitor://localhost/app/')).toBe(`${ORIGIN}/v1/moi`);
    expect(requestTarget(`${ORIGIN}/v1/moi`, ORIGIN, 'https://localhost/app/')).toBe(`${ORIGIN}/v1/moi`);
    for (const path of ['https://tiers.example.test/v1/moi', '//tiers.example.test/v1/moi', 'javascript:alert(1)', 'https://identifiant-invente@api.aimmo.example.test/v1/moi', '/v1/../app/icon.svg', '/v1/moi#fragment']) {
      expect(() => requestTarget(path, ORIGIN, 'capacitor://localhost/app/'), path).toThrow();
    }
    expect(() => createNativeFiles(AGENT_APP_FILES, 'http://api.aimmo.example.test')).toThrow();
    expect(() => createNativeFiles(AGENT_APP_FILES, `${ORIGIN}/other`)).toThrow();
  });

  it.skipIf(!chromium)('[R278] ouvre réellement la coquille embarquée dans Chromium, hors réseau et sans accès', async () => {
    const browser = await chromium.launch();
    const files = packNativeFiles(AGENT_APP_FILES, transformSync, ORIGIN);
    const js = buildSync({ entryPoints: [fileURLToPath(new URL('../../mobile/web/bootstrap.js', import.meta.url))], bundle: true, platform: 'browser', ...NATIVE_SCRIPT_OPTIONS, write: false }).outputFiles[0]!.text;
    files['app/native.js'] = js;
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      let external = 0;
      await page.addInitScript(() => { (globalThis as any).AIMMO_NATIVE_SHELL = true; });
      await page.route('**/*', async (route: any) => {
        const url = new URL(route.request().url());
        if (url.origin !== 'https://native.example.test') { external++; return route.abort(); }
        const path = url.pathname === '/app/' ? 'app/index.html' : url.pathname.slice(1);
        const body = files[path];
        if (body === undefined) return route.fulfill({ status: 404, body: '' });
        const type = path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : path.endsWith('.svg') ? 'image/svg+xml' : 'text/html';
        return route.fulfill({ status: 200, contentType: type, body });
      });
      await page.goto('https://native.example.test/app/');
      await page.locator('#connexion').waitFor({ state: 'visible' });
      expect(await page.title()).toContain('AIMMO');
      expect(await page.locator('#note').isVisible()).toBe(false);
      expect(await page.evaluate(() => (globalThis as any).document.documentElement.scrollWidth <= 390)).toBe(true);
      expect(external).toBe(0);
      await page.goto('https://native.example.test/app/reseau.html');
      await page.locator('#connexion').waitFor({ state: 'visible' });
      expect(await page.locator('#reseau-corps').count()).toBe(1);
      expect(external).toBe(0);
    } finally { await browser.close(); }
  });
});
