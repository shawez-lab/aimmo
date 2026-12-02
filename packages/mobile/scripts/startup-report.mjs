import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const STARTUP_GZIP_BUDGET = 49_152;
const REQUIRED = ['/app/', '/app/app.css', '/app/app.js', '/app/native.css', '/app/native.js'];
const bad = (reason) => { throw new Error('Mesure native invalide : ' + reason); };
const isCodePath = (path) => typeof path === 'string' && /^\/app\/(?:[A-Za-z0-9_-]+\/?)*(?:\.[A-Za-z0-9]+)?$/.test(path) && !path.includes('..');
const size = (source) => ({ bytes: Buffer.byteLength(source), gzipBytes: gzipSync(Buffer.from(source), { level: 9 }).length, sha256: createHash('sha256').update(source).digest('hex') });
function assets(values) {
  if (!Array.isArray(values) || values.length < REQUIRED.length || values.length > 128) bad('ressources de code manquantes');
  const paths = new Set();
  const files = values.map((value) => {
    if (!value || !isCodePath(value.path) || typeof value.source !== 'string' || value.source.length > 2_000_000 || paths.has(value.path)) bad('ressource de code mal formée');
    paths.add(value.path);
    return { path: value.path, ...size(value.source) };
  });
  for (const path of REQUIRED) if (!paths.has(path)) bad('ressource initiale manquante');
  return { files: files.sort((a, b) => a.path.localeCompare(b.path, 'en')), gzipBytes: files.reduce((n, f) => n + f.gzipBytes, 0) };
}

/** Octets de code seulement. Les injections document-start Android et WKUserScript iOS restent séparées du HTML. */
export function makeStartupReport(input) {
  if (!input || input.format !== 1 || !['android', 'ios'].includes(input.platform) || input.scenario !== 'connexion-sans-acces') bad('scénario non établi');
  if (typeof input.sdkVersion !== 'string' || !/^\d+\.\d+\.\d+$/.test(input.sdkVersion)) bad('version SDK absente');
  const webCatalogue = assets(input.catalogue), nativeServed = assets(input.served);
  if (!Array.isArray(input.requested) || input.requested.length > 256) bad('ressources observées absentes');
  const observed = new Set(input.requested);
  for (const path of observed) if (!isCodePath(path) || !nativeServed.files.some((file) => file.path === path)) bad('ressource observée non mesurée');
  if (!Array.isArray(input.injected) || input.injected.length === 0 || input.injected.length > 128) bad('socle injecté absent');
  const html = input.served.find((file) => file.path === '/app/').source;
  const injectionSources = new Set();
  const injectedFiles = input.injected.map((item, index) => {
    const kinds = input.platform === 'android' ? ['html-inline', 'android-document-start'] : ['wkUserScript'];
    if (!item || typeof item.source !== 'string' || item.source.trim() === '' || item.source.length > 2_000_000 || !kinds.includes(item.kind)) bad('script injecté mal formé');
    if (injectionSources.has(item.source)) bad('injection déjà comptée');
    injectionSources.add(item.source);
    if (item.kind === 'html-inline' && !html.includes(item.source)) bad('injection non retrouvée dans le HTML servi');
    if (item.kind === 'android-document-start') {
      if (item.capture !== 'cdp' || typeof item.scriptId !== 'string' || !/^\d{1,16}$/.test(item.scriptId)) bad('capture document-start absente');
      if (html.includes(item.source)) bad('injection déjà comptée dans le HTML');
    }
    return { index, kind: item.kind, ...size(item.source) };
  });
  if (!Array.isArray(input.pluginNames) || input.pluginNames.length === 0 || input.pluginNames.length > 128 || input.pluginNames.some((name) => typeof name !== 'string' || !/^[A-Za-z0-9_]{1,80}$/.test(name))) bad('plugins non établis');
  const standaloneGzipBytes = injectedFiles.filter((file) => file.kind !== 'html-inline').reduce((n, f) => n + f.gzipBytes, 0);
  const nativeTotalGzipBytes = nativeServed.gzipBytes + standaloneGzipBytes;
  return {
    format: 1, platform: input.platform, scenario: input.scenario, sdkVersion: input.sdkVersion, gzipLevel: 9,
    measurement: 'code observé, gzip niveau 9 par réponse ou injection séparée ; pas un décompte de transfert réseau',
    webCatalogue, nativeServed,
    injected: { files: injectedFiles, alreadyInHtml: injectedFiles.every((file) => file.kind === 'html-inline'), standaloneGzipBytes },
    observedRequests: input.requested.length, observedCodePaths: [...observed].sort(), pluginNames: [...new Set(input.pluginNames)].sort(),
    nativeTotalGzipBytes, budgetGzipBytes: STARTUP_GZIP_BUDGET, withinBudget: nativeTotalGzipBytes <= STARTUP_GZIP_BUDGET,
  };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [source, target] = process.argv.slice(2);
  if (!source || !target) throw new Error('Indiquer le relevé SDK et le chemin du rapport.');
  const report = makeStartupReport(JSON.parse(readFileSync(source, 'utf8')));
  mkdirSync(dirname(resolve(target)), { recursive: true });
  writeFileSync(target, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ platform: report.platform, scenario: report.scenario, catalogueGzip: report.webCatalogue.gzipBytes, nativeTotalGzip: report.nativeTotalGzipBytes, budgetGzip: report.budgetGzipBytes, withinBudget: report.withinBudget }));
}
