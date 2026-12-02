(async function () {
  'use strict';
  if (!globalThis.AIMMO_NATIVE_AUTH || !globalThis.AIMMO_NATIVE_READY) throw new Error('pont_absent');
  await Promise.race([globalThis.AIMMO_NATIVE_READY, new Promise((_, reject) => setTimeout(() => reject(new Error('pont_absent')), 15000))]);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const paths = new Set(['/app/', '/app/app.css', '/app/app.js', '/app/native.css', '/app/native.js']);
  const requested = ['/app/'];
  for (const entry of performance.getEntriesByType('resource')) {
    const url = new URL(entry.name, location.href);
    if ((url.pathname.startsWith('/v1/') || url.pathname.startsWith('/medias/')) && ['fetch', 'xmlhttprequest', 'img'].includes(entry.initiatorType)) continue;
    if (url.protocol !== location.protocol || url.host !== location.host || !url.pathname.startsWith('/app/') || url.search || url.hash) throw new Error('code_hors_mesure');
    requested.push(url.pathname); paths.add(url.pathname);
  }
  for (const element of document.querySelectorAll('script[src],link[rel="stylesheet"]')) {
    const url = new URL(element.getAttribute(element.tagName === 'SCRIPT' ? 'src' : 'href'), location.href);
    if (url.protocol !== location.protocol || url.host !== location.host || !url.pathname.startsWith('/app/') || url.search || url.hash) throw new Error('code_exterieur');
    requested.push(url.pathname); paths.add(url.pathname);
  }
  const served = [];
  const localFetch = (globalThis.CapacitorWebFetch || globalThis.fetch).bind(globalThis);
  for (const path of paths) {
    if (!/^\/app\/[A-Za-z0-9_./-]*$/.test(path) || path.includes('..')) throw new Error('chemin_refuse');
    const response = await localFetch(path, { cache: 'no-store', credentials: 'omit', redirect: 'error' });
    if (!response.ok) throw new Error('code_absent');
    served.push({ path, source: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await response.arrayBuffer()) });
  }
  const html = served.find((file) => file.path === '/app/').source;
  const injected = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (!/\bsrc\s*=/i.test(match[1]) && match[2].trim()) injected.push({ kind: 'html-inline', source: match[2] });
  }
  const headers = globalThis.Capacitor?.PluginHeaders;
  // DOCUMENT_START_SCRIPT ne figure pas dans le HTML. Le relevé reste partiel jusqu’à sa capture CDP séparée.
  if (!Array.isArray(headers) || headers.length === 0) throw new Error('sdk_absent');
  globalThis.__aimmoStartupSources = JSON.stringify({ format: 1, platform: 'android', sdkVersion: '8.6.3', scenario: 'connexion-sans-acces', served, injected, requested, pluginNames: headers.map((header) => header.name) });
})().catch(function () { globalThis.__aimmoStartupSources = 'mesure_indisponible'; });
