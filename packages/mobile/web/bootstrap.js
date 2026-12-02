import { Capacitor, CapacitorHttp, SystemBars, SystemBarsStyle, registerPlugin } from '@capacitor/core';
import { nativeLink } from '../src/links.ts';
import { createNativeSession } from '../src/session.ts';
import { installLifecycle } from '../src/lifecycle.ts';
import { API_ORIGIN } from '../src/shell.ts';
import { nativeFetch } from '../src/transport.ts';

if (Capacitor.isNativePlatform()) {
  globalThis.AIMMO_NATIVE_SHELL = true;
  Object.defineProperty(globalThis, 'AIMMO_MEDIA_ORIGIN', { value: API_ORIGIN, writable: false, configurable: false });
  globalThis.fetch = nativeFetch(CapacitorHttp, globalThis.fetch.bind(globalThis), location.href, API_ORIGIN);
  // Les implémentations natives sont liées par cap sync ; leurs replis navigateur ne sont pas embarqués.
  const App = registerPlugin('App'), Network = registerPlugin('Network');
  const storage = registerPlugin('AimmoSession');
  const auth = createNativeSession({ read: () => storage.read(), write: (values) => storage.write(values) }, { getItem: (key) => localStorage.getItem(key), removeItem: (key) => localStorage.removeItem(key) });
  Object.defineProperty(globalThis, 'AIMMO_NATIVE_AUTH', { value: auth });
  const warnLink = () => {
    const show = () => {
      let p = document.getElementById('native-liaison');
      if (!p) { p = document.createElement('p'); p.id = 'native-liaison'; p.className = 'alerte'; p.setAttribute('role', 'status'); document.body.prepend(p); }
      p.textContent = 'Le lien ou la reprise du téléphone est indisponible. Vous pouvez ouvrir AIMMO depuis son écran d’accueil.';
    };
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show, { once: true });
  };
  const markers = new Set();
  let coldMarker = '';
  try { for (const marker of JSON.parse(sessionStorage.getItem('aimmo.native.liens') || '[]')) if (typeof marker === 'string') markers.add(marker); coldMarker = sessionStorage.getItem('aimmo.native.froid') || ''; } catch { warnLink(); }
  const lifecycle = installLifecycle(App, Network, {
    ready: auth.ready,
    launchId: () => auth.launchId(),
    seen: (marker) => marker === coldMarker || markers.has(marker),
    mark: (marker, cold) => {
      try {
        if (cold) { coldMarker = marker; sessionStorage.setItem('aimmo.native.froid', marker); }
        else { markers.add(marker); while (markers.size > 16) markers.delete(markers.values().next().value); sessionStorage.setItem('aimmo.native.liens', JSON.stringify(Array.from(markers))); }
      } catch { warnLink(); }
    },
    fingerprint: async (url) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url))), (byte) => byte.toString(16).padStart(2, '0')).join(''),
    route: (link, cold) => {
      if (location.pathname !== link.path) { globalThis.AIMMO_NATIVE_NAVIGATING = true; location.replace(link.path + link.hash); }
      // Le script différé relit cette adresse au démarrage, après AIMMO_NATIVE_READY.
      // Attendre son crochet ici créerait une attente circulaire et perdrait le lien déjà marqué.
      else if (cold || (!globalThis.AIMMO_NATIVE_OPEN && link.kind !== 'invitation')) history.replaceState(null, '', link.path + link.hash);
      else if (link.kind === 'invitation') { globalThis.AIMMO_NATIVE_NAVIGATING = true; history.replaceState(null, '', link.path + link.hash); location.reload(); }
      else if (!globalThis.AIMMO_NATIVE_OPEN?.(link.hash)) warnLink();
    },
    resume: () => globalThis.AIMMO_NATIVE_RESUME ? globalThis.AIMMO_NATIVE_RESUME() : Promise.resolve(false),
    pause: () => globalThis.AIMMO_NATIVE_PAUSE?.(),
    online: () => dispatchEvent(new Event('online')),
    warn: warnLink,
  }, async () => nativeLink).catch(warnLink);
  Object.defineProperty(globalThis, 'AIMMO_NATIVE_READY', { value: Promise.all([auth.ready, lifecycle]) });
  const theme = matchMedia('(prefers-color-scheme: dark)');
  const warn = () => {
    const show = () => {
      const p = document.createElement('p');
      p.className = 'alerte';
      p.setAttribute('role', 'status');
      p.textContent = 'L’affichage du téléphone ne s’est pas ajusté. Vous pouvez continuer à utiliser AIMMO.';
      document.body.prepend(p);
    };
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show, { once: true });
  };
  // SystemBars désigne le thème du fond : DARK produit des glyphes clairs, LIGHT des glyphes sombres.
  const update = () => SystemBars.setStyle({ style: theme.matches ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(warn);
  theme.addEventListener('change', update);
  update();
}
