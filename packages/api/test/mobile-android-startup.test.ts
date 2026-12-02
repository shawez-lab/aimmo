import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

const source = readFileSync(new URL('../../mobile/android/app/src/androidTest/assets/startup-collect.js', import.meta.url), 'utf8');
const required = ['/app/', '/app/app.css', '/app/app.js', '/app/native.css', '/app/native.js'];
type Entry = string | { name: string; initiatorType: string };
async function collect(entries: Entry[], sdk = true, cssBytes?: Uint8Array) {
  const fetched: string[] = [];
  const context: any = {
    location: { href: 'https://localhost/app/', host: 'localhost', protocol: 'https:' }, URL, TextDecoder, Promise, setTimeout: () => 0, requestAnimationFrame: (callback: () => void) => callback(), AIMMO_NATIVE_AUTH: {}, AIMMO_NATIVE_READY: Promise.resolve(),
    performance: { getEntriesByType: () => entries.map((entry) => typeof entry === 'string' ? { name: entry, initiatorType: 'fetch' } : entry) },
    document: { querySelectorAll: () => [] },
    Capacitor: { PluginHeaders: [{ name: 'AimmoSession' }, { name: 'SystemBars' }] },
    fetch: async (path: string) => { fetched.push(path); return { ok: true, arrayBuffer: async () => path === '/app/app.css' && cssBytes ? cssBytes.buffer : new TextEncoder().encode(path === '/app/' ? '<head>' + (sdk ? '<script>var nativeBridge = {}; /* plugins inventés */</script>' : '') + '</head>' : 'code inventé ' + path).buffer }; },
  };
  await runInNewContext(source, context);
  return { fetched, value: context.__aimmoStartupSources as string };
}
it('[R201] le vrai collecteur Android relève le HTML injecté et toutes les ressources observées', async () => {
  const result = await collect(['https://localhost/app/extra.js']);
  const report = JSON.parse(result.value);
  expect(result.fetched).toEqual([...required, '/app/extra.js']);
  expect(report.served.map((file: { path: string }) => file.path)).toEqual(result.fetched);
  expect(report.injected).toEqual([{ kind: 'html-inline', source: 'var nativeBridge = {}; /* plugins inventés */' }]);
  expect(report.pluginNames).toEqual(['AimmoSession', 'SystemBars']);
});
it('[R13] le collecteur ne lit aucune réponse API ou média et ferme toute ressource extérieure ou ambiguë', async () => {
  const ignored = await collect(['https://api.example.test/v1/moi', 'https://localhost/medias/invente.jpg']);
  expect(ignored.fetched).toEqual(required);
  for (const entry of ['https://elsewhere.example.test/app/code.js', 'https://localhost/app/extra.js?v=2']) {
    const result = await collect([entry]); expect(result.value).toBe('mesure_indisponible'); expect(result.fetched).toEqual([]);
  }
});
it('[R201] le chemin document-start conserve le relevé de page pour la capture CDP séparée du vrai SDK', async () => {
  const result = await collect([], false);
  expect(JSON.parse(result.value).injected).toEqual([]);
  expect(JSON.parse(result.value).pluginNames).toEqual(['AimmoSession', 'SystemBars']);
});

it('[R201] mesure les octets UTF-8 sans supprimer un BOM et refuse une réponse mal encodée', async () => {
  const bom = await collect([], true, new Uint8Array([0xef, 0xbb, 0xbf, 0x61]));
  expect(JSON.parse(bom.value).served.find((file: { path: string }) => file.path === '/app/app.css').source).toBe('\uFEFFa');
  expect((await collect([], true, new Uint8Array([0xff, 0x61]))).value).toBe('mesure_indisponible');
});
it('[R201] un script caché sous un chemin de données ne disparaît pas du relevé', async () => {
  const result = await collect([{ name: 'https://ailleurs.invalid/v1/code.js', initiatorType: 'script' }]);
  expect(result.value).toBe('mesure_indisponible'); expect(result.fetched).toEqual([]);
});

it('[R201] un import CSS sous une route de données est refusé sans lire son corps', async () => {
  const result = await collect([{ name: 'https://api.example.test/v1/import.css', initiatorType: 'css' }]);
  expect(result.value).toBe('mesure_indisponible'); expect(result.fetched).toEqual([]);
});
