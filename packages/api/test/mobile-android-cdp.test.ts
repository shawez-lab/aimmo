import { expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { collectSdkInjection, mergeAndroidInjection, checkedTarget } from '../../mobile/scripts/startup-android-cdp.mjs';

const headers = [{ name: 'AimmoSession' }, { name: 'SystemBars' }];
const sdk = '/* SDK inventé */\nvar nativeBridge = (function () {})();\nwindow.Capacitor.PluginHeaders = ' + JSON.stringify(headers) + ';';
function fixture(inline = false) {
  return { platform: 'android', sdkVersion: '8.6.3', injected: inline ? [{ kind: 'html-inline', source: sdk }] : [],
    served: [{ path: '/app/', source: inline ? '<head><script>' + sdk + '</script></head>' : '<head></head>' }], pluginNames: headers.map((h) => h.name) };
}
function client(sources: Array<{ id: string; url: string; source: string }>, fail = false) {
  let parsed: ((value: any) => void) | undefined;
  const commands: string[] = [];
  return { commands, onParsed(fn: (value: any) => void) { parsed = fn; }, async send(method: string, params?: any): Promise<any> {
    commands.push(method);
    if (fail) throw new Error('SDK observé indisponible');
    if (method === 'Debugger.enable') { for (const s of sources) parsed?.({ scriptId: s.id, url: s.url }); return {}; }
    if (method === 'Runtime.evaluate') return { result: { value: { href: 'https://localhost/app/', ready: true } } };
    if (method === 'Debugger.getScriptSource') return { scriptSource: sources.find((s) => s.id === params.scriptId)?.source };
    return {};
  } };
}

it('[R201] observe la source déjà exécutée sur la même page via Debugger, sans recréer un injecteur SDK', async () => {
  const c = client([{ id: '3', url: '', source: 'true' }, { id: '4', url: '', source: sdk }, { id: '5', url: 'https://localhost/app/app.js', source: 'code de page inventé' }]);
  expect(await collectSdkInjection(c)).toEqual({ source: sdk, scriptId: '4', capture: 'cdp' });
  expect(c.commands).toContain('Debugger.enable'); expect(c.commands).toContain('Debugger.getScriptSource');
  const joined = mergeAndroidInjection(fixture(), { source: sdk, scriptId: '4', capture: 'cdp' });
  expect(joined.injected).toEqual([{ kind: 'android-document-start', source: sdk, scriptId: '4', capture: 'cdp' }]);
  expect(mergeAndroidInjection(fixture(true), { source: sdk, scriptId: '4', capture: 'cdp' }).injected).toEqual([{ kind: 'html-inline', source: sdk }]);
});

it('[R201] une source absente, ambiguë, une autre page ou un refus CDP n’inventent aucune mesure', async () => {
  await expect(collectSdkInjection(client([]))).rejects.toThrow();
  await expect(collectSdkInjection(client([{ id: '1', url: '', source: sdk }, { id: '2', url: '', source: sdk }]))).rejects.toThrow();
  await expect(collectSdkInjection(client([{ id: '1', url: 'https://ailleurs.invalid/', source: sdk }]))).rejects.toThrow();
  await expect(collectSdkInjection(client([], true))).rejects.toThrow();
  expect(() => mergeAndroidInjection({ ...fixture(), pluginNames: ['AutrePlugin'] }, { source: sdk, scriptId: '4', capture: 'cdp' })).toThrow();
  expect(() => mergeAndroidInjection(fixture(), { source: sdk, scriptId: '4', capture: 'reconstruit' })).toThrow();
});

it('[R16] la seule cible DevTools est la page locale et la socket transférée du processus inventorié', () => {
  const list = [{ id: 'page-1', type: 'page', url: 'https://localhost/app/', webSocketDebuggerUrl: 'ws://localhost:9222/devtools/page/page-1' }];
  expect(checkedTarget(list, 32101)).toBe('ws://127.0.0.1:32101/devtools/page/page-1');
  for (const entry of [[], [...list, ...list], [{ ...list[0], url: 'https://ailleurs.invalid/app/' }], [{ ...list[0], webSocketDebuggerUrl: 'ws://ailleurs.invalid/devtools/page/page-1' }], [{ ...list[0], webSocketDebuggerUrl: 'ws://localhost:9222/devtools/page/page-1?url=ailleurs' }]]) {
    expect(() => checkedTarget(entry, 32101)).toThrow();
  }
});

for (const mode of ['document-start', 'html-fallback', 'sdk-absent']) it('[R201] vrai CLI hôte avec doubles ADB/CDP explicites : ' + mode, () => {
  const dir = mkdtempSync(join(tmpdir(), 'aimmo-cdp-fixture-'));
  try {
    const android = join(dir, 'SDK inventé avec espaces'); mkdirSync(join(android, 'platform-tools'), { recursive: true });
    const nonce = randomUUID();
    const paths = ['/app/', '/app/app.css', '/app/app.js', '/app/native.css', '/app/native.js'];
    const catalogue = paths.map((path) => ({ path, source: path === '/app/' ? '<head></head>' : '/* module inventé ' + path + ' */' }));
    const served = catalogue.map((entry) => ({ ...entry, source: entry.path === '/app/' && mode === 'html-fallback' ? '<head><script>' + sdk + '</script></head>' : entry.source }));
    const raw = { ...fixture(mode === 'html-fallback'), format: 1, scenario: 'connexion-sans-acces', catalogue, served, requested: paths };
    writeFileSync(join(dir, 'raw-fixture.json'), JSON.stringify(raw));
    writeFileSync(join(android, 'platform-tools/adb'), '#!' + process.execPath + '\n' + `
      const fs = require('node:fs'); const path = require('node:path');
      const args = process.argv.slice(2); fs.appendFileSync('commands.jsonl', JSON.stringify(args)+'\\n');
      if (args[0] === 'exec-out') process.stdout.write(args.at(-1).endsWith('request.json') ? JSON.stringify({pid:1234,nonce:${JSON.stringify(nonce)},url:'https://localhost/app/'}) : fs.readFileSync('raw-fixture.json'));
      else if (args[0] === 'forward' && args[1] === 'tcp:0') process.stdout.write('32101');
      else if (args.includes('tee')) fs.writeFileSync('received-ack.json', fs.readFileSync(0));
    `, { mode: 0o755 });
    writeFileSync(join(dir, 'fake-cdp.mjs'), `
      const sdk = ${JSON.stringify(mode === 'sdk-absent' ? '/* SDK absent */' : sdk)};
      globalThis.fetch = async () => ({ok:true,text:async()=>JSON.stringify([{type:'page',url:'https://localhost/app/',webSocketDebuggerUrl:'ws://localhost:9222/devtools/page/fixture'}])});
      globalThis.WebSocket = class extends EventTarget {
        constructor(url) {super();if(url!=='ws://127.0.0.1:32101/devtools/page/fixture')throw new Error('cible inventée refusée');queueMicrotask(()=>this.dispatchEvent(new Event('open')));}
        send(text) {const m=JSON.parse(text);let result={};
          if(m.method==='Debugger.enable') this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({method:'Debugger.scriptParsed',params:{scriptId:'4',url:''}})}));
          if(m.method==='Runtime.evaluate')result={result:{value:{href:'https://localhost/app/',ready:true}}};
          if(m.method==='Debugger.getScriptSource')result={scriptSource:sdk};
          queueMicrotask(()=>this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({id:m.id,result})})));
        }
        close(){if(!this.closed){this.closed=true;this.dispatchEvent(new Event('close'));}}
      };
    `);
    const script = fileURLToPath(new URL('../../mobile/scripts/startup-android-cdp.mjs', import.meta.url));
    const result = spawnSync(process.execPath, ['--import', join(dir, 'fake-cdp.mjs'), script], { cwd: dir, env: { ...process.env, ANDROID_HOME: android }, encoding: 'utf8', timeout: 20000 });
    const commands = readFileSync(join(dir, 'commands.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    expect(commands).toContainEqual(['forward', 'tcp:0', 'localabstract:webview_devtools_remote_1234']);
    expect(commands).toContainEqual(['forward', '--remove', 'tcp:32101']);
    expect(commands.some((args) => args.includes('rm') && args.includes('files/startup-source-android.json'))).toBe(true);
    if (mode === 'sdk-absent') {
      expect(result.status).toBe(1); expect(result.stderr).toContain('sources SDK trouvées 0');
      expect(result.stderr).not.toContain('/* SDK absent */');
      expect(() => readFileSync(join(dir, 'build/startup-android-report.json'))).toThrow();
    } else {
      expect(result.status, result.stderr).toBe(0);
      const reportText = readFileSync(join(dir, 'build/startup-android-report.json'), 'utf8');
      const report = JSON.parse(reportText);
      expect(report.injected.alreadyInHtml).toBe(mode === 'html-fallback');
      expect(report.injected.standaloneGzipBytes > 0).toBe(mode === 'document-start');
      expect(reportText).not.toContain(sdk); expect(reportText).not.toContain('source"');
      expect(JSON.parse(readFileSync(join(dir, 'received-ack.json'), 'utf8'))).toEqual({ nonce, ok: true });
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
