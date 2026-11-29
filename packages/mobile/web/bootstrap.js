import { Capacitor, CapacitorHttp, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { API_ORIGIN } from '../src/shell.ts';
import { nativeFetch } from '../src/transport.ts';

if (Capacitor.isNativePlatform()) {
  globalThis.AIMMO_NATIVE_SHELL = true;
  Object.defineProperty(globalThis, 'AIMMO_MEDIA_ORIGIN', { value: API_ORIGIN, writable: false, configurable: false });
  globalThis.fetch = nativeFetch(CapacitorHttp, globalThis.fetch.bind(globalThis), location.href, API_ORIGIN);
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
