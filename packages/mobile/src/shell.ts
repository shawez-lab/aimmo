/** NAT01 · seuls du code et des fichiers publics sont embarqués, jamais une réponse de l’API ni un accès. */
export const nativeConfig = {
  appId: 'fr.aimmo.agent',
  appName: 'AIMMO',
  webDir: 'dist',
  loggingBehavior: 'none',
  zoomEnabled: true,
  server: { hostname: 'localhost', androidScheme: 'https', cleartext: false, appStartPath: '/app/' },
  android: { allowMixedContent: false, webContentsDebuggingEnabled: false },
  ios: { contentInset: 'never', webContentsDebuggingEnabled: false },
  plugins: { SystemBars: { insetsHandling: 'native', initialViewportFitValueHint: 'cover', style: 'DEFAULT', hidden: false } },
} as const;

export const API_ORIGIN = 'https://aimmo-api.shawez.workers.dev';

function checkedOrigin(origin: string): URL {
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('Une origine HTTPS sans chemin ni accès est requise.');
  return url;
}

export const NATIVE_MEDIA_PATH = /^\/medias\/biens\/[A-Za-z0-9_-]{1,64}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$/;
export const isNativeMedia = (url: URL): boolean => NATIVE_MEDIA_PATH.test(url.pathname) && (url.search === '' || url.search === '?vignette=1');

/** Le transport natif contourne seulement CORS pour l'API, jamais ses droits ni ses contrôles. */
export function requestTarget(input: string, origin: string, local: string, method = 'GET'): string {
  const api = checkedOrigin(origin);
  const url = new URL(input, local);
  if (url.username || url.password || url.hash || (!url.pathname.startsWith('/v1/') && !(isNativeMedia(url) && ['GET', 'HEAD'].includes(method.toUpperCase())))) throw new Error('Adresse refusée par l’application.');
  const localUrl = new URL(local);
  if (url.origin !== api.origin && (url.protocol !== localUrl.protocol || url.host !== localUrl.host)) throw new Error('Adresse extérieure refusée par l’application.');
  return new URL(url.pathname + url.search, api.origin).href;
}

export const NATIVE_CSS =
  // Le haut et le bas sont déjà traités dans APP_CSS ; ne pas doubler leurs marges.
  'body{padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px)}' +
  '#onglets{padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px)}' +
  '#note{left:max(var(--e-4),env(safe-area-inset-left,0px));right:max(var(--e-4),env(safe-area-inset-right,0px))}';

/** Construit une coquille signée avec l'application ; aucun accès au réseau lors de sa préparation. */
export function createNativeFiles(catalogue: Readonly<Record<string, string>>, origin = API_ORIGIN): Record<string, string> {
  const api = checkedOrigin(origin);
  const files: Record<string, string> = {};
  for (const [path, body] of Object.entries(catalogue)) {
    if (!path.startsWith('/app/') || path.includes('..')) throw new Error('Fichier hors de la coquille.');
    if (path === '/app/sw.js') continue;
    const html = path === '/app/' || path === '/app/reseau';
    let content = body;
    if (path === '/app/app.js') {
      const marker = "if ('serviceWorker' in navigator)";
      if (body.split(marker).length !== 2) throw new Error('Le démarrage hors réseau doit être revérifié.');
      content = body.replace(marker, `if (globalThis.AIMMO_NATIVE_SHELL) {} else ${marker}`).replaceAll("'/app/reseau'", "'/app/reseau.html'");
    }
    if (html) {
      const csp = `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: ${api.origin}; connect-src 'self' ${api.origin}; manifest-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'`;
      content = body.replace('width=device-width, initial-scale=1', 'width=device-width, initial-scale=1, viewport-fit=cover')
        .replace('</head>', `<meta http-equiv="Content-Security-Policy" content="${csp}"><link rel="stylesheet" href="/app/native.css"><script src="/app/native.js"></script></head>`);
    }
    files[path === '/app/' ? 'app/index.html' : path === '/app/reseau' ? 'app/reseau.html' : path.slice(1)] = content;
  }
  // Les serveurs locaux natifs replient les routes sans extension sur index.html.
  // La direction garde donc une vraie page .html, et la racine porte la coquille de l'agent.
  if (!files['app/index.html'] || !files['app/reseau.html']) throw new Error('La coquille de l’agent ou de la direction manque.');
  files['index.html'] = files['app/index.html'];
  files['app/native.css'] = NATIVE_CSS;
  return files;
}
