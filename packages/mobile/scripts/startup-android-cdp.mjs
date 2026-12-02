import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeStartupReport } from './startup-report.mjs';

const PAGE = 'https://localhost/app/';
const bad = (reason = 'contrat incohérent') => { const error = new Error('Capture CDP Android : ' + reason + '.'); error.name = 'StartupCaptureError'; throw error; };
const validSource = (source) => typeof source === 'string' && Buffer.byteLength(source) <= 2_000_000;
const isSdk = (source) => validSource(source) && /^var nativeBridge = \(/m.test(source) && source.includes('window.Capacitor.PluginHeaders = ');

/** URL issue seulement du DevTools de la socket transférée, jamais d’une origine fournie par la page. */
export function checkedTarget(values, port) {
  if (!Array.isArray(values) || values.length > 32 || !Number.isInteger(port) || port < 1 || port > 65535) bad();
  const pages = values.filter((value) => value?.type === 'page');
  if (pages.length !== 1 || pages[0].url !== PAGE) bad();
  const url = new URL(pages[0].webSocketDebuggerUrl);
  if (url.protocol !== 'ws:' || !['localhost', '127.0.0.1'].includes(url.hostname) || url.username || url.password || url.search || url.hash || !/^\/devtools\/page\/[A-Za-z0-9_-]{1,128}$/.test(url.pathname)) bad();
  return 'ws://127.0.0.1:' + port + url.pathname;
}

/** Debugger.enable réémet les scripts déjà parsés par la WebView vivante ; aucun JSInjector n’est recréé. */
export async function collectSdkInjection(client) {
  const scripts = new Map();
  client.onParsed((script) => {
    if (scripts.size >= 256 || typeof script?.scriptId !== 'string' || !/^\d{1,16}$/.test(script.scriptId)) bad();
    scripts.set(script.scriptId, script.url);
  });
  await client.send('Debugger.enable', { maxScriptsCacheSize: 8_000_000 });
  const state = await client.send('Runtime.evaluate', { expression: "({ href: location.href, ready: !!globalThis.AIMMO_NATIVE_AUTH && !!globalThis.AIMMO_NATIVE_READY && !!document.getElementById('connexion') && getComputedStyle(document.getElementById('connexion')).display !== 'none' && !document.getElementById('native-liaison') })", returnByValue: true });
  if (state?.result?.value?.href !== PAGE || state.result.value.ready !== true) bad();
  const found = [];
  for (const [scriptId, url] of scripts) {
    if (url !== '' && url !== PAGE) continue;
    const response = await client.send('Debugger.getScriptSource', { scriptId });
    if (!validSource(response?.scriptSource)) bad();
    if (isSdk(response.scriptSource)) found.push({ source: response.scriptSource, scriptId, capture: 'cdp' });
  }
  if (found.length !== 1) bad('sources SDK trouvées ' + found.length + ', scripts observés ' + scripts.size);
  return found[0];
}

export function mergeAndroidInjection(input, script) {
  if (input?.platform !== 'android' || input.sdkVersion !== '8.6.3' || !Array.isArray(input.injected) || !Array.isArray(input.served) || script?.capture !== 'cdp' || !/^\d{1,16}$/.test(script.scriptId) || !isSdk(script.source)) bad();
  const matches = [...script.source.matchAll(/window\.Capacitor\.PluginHeaders = (\[[^\n]*\]);/g)];
  if (matches.length !== 1) bad();
  const headers = JSON.parse(matches[0][1]);
  if (!Array.isArray(headers) || !Array.isArray(input.pluginNames) || JSON.stringify(headers.map((h) => h.name).sort()) !== JSON.stringify([...input.pluginNames].sort())) bad();
  const html = input.served.find((file) => file.path === '/app/')?.source;
  if (typeof html !== 'string') bad();
  if (html.includes(script.source)) {
    if (input.injected.filter((item) => item.kind === 'html-inline' && item.source === script.source).length !== 1) bad();
    return input;
  }
  if (input.injected.some((item) => item.kind !== 'html-inline' || isSdk(item.source))) bad();
  return { ...input, injected: [...input.injected, { kind: 'android-document-start', ...script }] };
}

class CdpClient {
  constructor(socket) {
    this.socket = socket; this.serial = 0; this.pending = new Map(); this.parsed = () => {};
    socket.addEventListener('message', (event) => {
      try {
        if (typeof event.data !== 'string' || Buffer.byteLength(event.data) > 2_100_000) bad();
        const value = JSON.parse(event.data);
        if (value.method === 'Debugger.scriptParsed') this.parsed(value.params);
        const pending = this.pending.get(value.id);
        if (pending) { this.pending.delete(value.id); clearTimeout(pending.timer); value.error ? pending.reject(new Error('Commande CDP refusée.')) : pending.resolve(value.result); }
      } catch { this.abort(); }
    });
    socket.addEventListener('close', () => this.abort()); socket.addEventListener('error', () => this.abort());
  }
  onParsed(fn) { this.parsed = fn; }
  abort() { for (const item of this.pending.values()) { clearTimeout(item.timer); item.reject(new Error('Capture CDP interrompue.')); } this.pending.clear(); this.socket.close(); }
  send(method, params = {}) {
    return new Promise((resolve_, reject) => {
      const id = ++this.serial;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('Commande CDP hors délai.')); }, 5000);
      this.pending.set(id, { resolve: resolve_, reject, timer }); this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
}

export async function captureFromSocket(endpoint) {
  const socket = new WebSocket(endpoint);
  let client;
  let captureTimeout;
  try {
    await new Promise((resolve_, reject) => {
      const timeout = setTimeout(() => reject(new Error('Connexion CDP hors délai.')), 5000);
      socket.addEventListener('open', () => { clearTimeout(timeout); resolve_(); }, { once: true });
      socket.addEventListener('error', () => { clearTimeout(timeout); reject(new Error('Connexion CDP refusée.')); }, { once: true });
    });
    client = new CdpClient(socket);
    return await Promise.race([collectSdkInjection(client), new Promise((_, reject) => { captureTimeout = setTimeout(() => reject(new Error('Relevé CDP hors délai.')), 20000); })]);
  } finally { clearTimeout(captureTimeout); if (client) client.abort(); else socket.close(); }
}

async function main() {
  if (process.argv.length !== 2 || !process.env.ANDROID_HOME) bad();
  const adb = resolve(process.env.ANDROID_HOME, 'platform-tools/adb');
  const run = (args, input) => execFileSync(adb, args, { input, timeout: 5000, maxBuffer: 12_000_000, stdio: ['pipe', 'pipe', 'pipe'] }).toString('utf8');
  const read = (name) => run(['exec-out', 'run-as', 'fr.aimmo.agent', 'cat', 'files/' + name]);
  let request, port;
  const cleanup = () => {
    if (Number.isInteger(port) && port > 0) { try { run(['forward', '--remove', 'tcp:' + port]); } catch {} port = undefined; }
    try { run(['shell', 'run-as', 'fr.aimmo.agent', 'rm', '-f', 'files/startup-source-android.json', 'files/startup-cdp-request.json']); } catch {}
  };
  const terminate = () => { cleanup(); process.exit(1); };
  process.once('SIGTERM', terminate); process.once('SIGINT', terminate);
  try {
    const limit = Date.now() + 180_000;
    while (!request && Date.now() < limit) {
      try { request = JSON.parse(read('startup-cdp-request.json')); } catch { await new Promise((resolve_) => setTimeout(resolve_, 500)); }
    }
    if (!request || !Number.isInteger(request.pid) || request.pid <= 0 || !/^[0-9a-f-]{36}$/.test(request.nonce) || request.url !== PAGE) bad();
    port = Number(run(['forward', 'tcp:0', 'localabstract:webview_devtools_remote_' + request.pid]).trim());
    if (!Number.isInteger(port) || port < 1 || port > 65535) bad();
    const response = await fetch('http://127.0.0.1:' + port + '/json/list', { redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!response.ok) bad();
    const text = await response.text(); if (text.length > 128_000) bad();
    const endpoint = checkedTarget(JSON.parse(text), port);
    const script = await captureFromSocket(endpoint);
    const report = makeStartupReport(mergeAndroidInjection(JSON.parse(read('startup-source-android.json')), script));
    mkdirSync('build', { recursive: true }); writeFileSync('build/startup-android-report.json', JSON.stringify(report, null, 2) + '\n');
    run(['shell', '-T', 'run-as', 'fr.aimmo.agent', 'tee', 'files/startup-cdp-ack.json'], JSON.stringify({ nonce: request.nonce, ok: true }));
    console.log(JSON.stringify({ platform: report.platform, nativeTotalGzipBytes: report.nativeTotalGzipBytes, withinBudget: report.withinBudget }));
  } finally {
    process.removeListener('SIGTERM', terminate); process.removeListener('SIGINT', terminate); cleanup();
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main().catch((error) => { console.error(error.name === 'StartupCaptureError' ? error.message : 'Relevé Android CDP incomplet ; aucune source reconstruite.'); process.exitCode = 1; });
