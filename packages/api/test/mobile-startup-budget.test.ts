import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { BUDGETS, gzipSize } from '../../core/src/design/audit.ts';
import { makeStartupReport, STARTUP_GZIP_BUDGET } from '../../mobile/scripts/startup-report.mjs';

const paths = ['/app/', '/app/app.css', '/app/app.js', '/app/native.css', '/app/native.js'];
function fixture(platform: 'android' | 'ios') {
  const injected = [{ source: '/* SDK runtime inventé */ var nativeBridge = {};', kind: platform === 'ios' ? 'wkUserScript' : 'html-inline' }, { source: '/* SDK plugins inventés */', kind: platform === 'ios' ? 'wkUserScript' : 'html-inline' }];
  const catalogue = paths.map((path) => ({ path, source: path === '/app/' ? '<head></head><body>Connexion</body>' : '/* fixture ' + path + ' */' }));
  const served = catalogue.map((entry) => ({ ...entry, source: platform === 'android' && entry.path === '/app/' ? entry.source.replace('<head>', '<head>' + injected.map((s) => '<script>' + s.source + '</script>').join('')) : entry.source }));
  return { format: 1, platform, scenario: 'connexion-sans-acces', catalogue, served, injected, requested: [...paths], pluginNames: ['SystemBars', 'AimmoSession'], sdkVersion: '8.6.3' };
}
const gzip = (s: string) => gzipSync(Buffer.from(s), { level: 9 }).length;

it('[R201] verrouille le même plafond et compte les scripts Android déjà injectés dans le HTML une seule fois', () => {
  const source = fixture('android'), report = makeStartupReport(source);
  expect(STARTUP_GZIP_BUDGET).toBe(49_152); expect(STARTUP_GZIP_BUDGET).toBe(BUDGETS.application.gzipBytes);
  expect(report.webCatalogue.gzipBytes).toBe(source.catalogue.reduce((n, f) => n + gzip(f.source), 0));
  expect(report.nativeServed.gzipBytes).toBe(source.served.reduce((n, f) => n + gzip(f.source), 0));
  expect(report.injected.standaloneGzipBytes).toBe(0);
  expect(report.nativeTotalGzipBytes).toBe(report.nativeServed.gzipBytes);
  expect(report.injected.files).toHaveLength(2); expect(report.withinBudget).toBe(true);
});

it('[R201] compte tous les WKUserScript iOS, dont les plugins, en plus de la coquille servie', () => {
  const source = fixture('ios'), report = makeStartupReport(source);
  expect(report.injected.standaloneGzipBytes).toBe(source.injected.reduce((n, f) => n + gzip(f.source), 0));
  expect(report.nativeTotalGzipBytes).toBe(report.nativeServed.gzipBytes + report.injected.standaloneGzipBytes);
  expect(report.pluginNames).toEqual(['AimmoSession', 'SystemBars']);
  expect(report.injected.files[0]!.sha256).toBe(createHash('sha256').update(source.injected[0]!.source).digest('hex'));
});

it('[R201] ajoute l’injection Android document-start observée hors du HTML, sans la compter deux fois', () => {
  const source: any = fixture('android');
  source.served = source.catalogue.map((file: { path: string; source: string }) => ({ ...file }));
  source.injected = [{ kind: 'android-document-start', source: 'var nativeBridge = {}; /* SDK inventé */', scriptId: '17', capture: 'cdp' }];
  const report = makeStartupReport(source);
  expect(report.injected.alreadyInHtml).toBe(false);
  expect(report.injected.standaloneGzipBytes).toBe(gzip(source.injected[0].source));
  expect(report.nativeTotalGzipBytes).toBe(report.nativeServed.gzipBytes + gzip(source.injected[0].source));
  expect(report.injected.files[0]!.kind).toBe('android-document-start');
  source.served[0].source += '<script>' + source.injected[0].source + '</script>';
  expect(() => makeStartupReport(source)).toThrow('déjà');
});

it('[R201] refuse une prétendue injection document-start sans référence de capture réelle', () => {
  const source: any = fixture('android');
  source.injected = [{ kind: 'android-document-start', source: 'var nativeBridge = {};' }];
  expect(() => makeStartupReport(source)).toThrow();
});

it('[R201] toute ressource initiale observée doit être mesurée ; aucune omission ne fait dire un poids inférieur', () => {
  const source = fixture('ios'); source.requested.push('/app/autre-module.js');
  expect(() => makeStartupReport(source)).toThrow('observée');
  source.served.push({ path: '/app/autre-module.js', source: '/* autre module inventé */' });
  expect(makeStartupReport(source).nativeServed.files).toHaveLength(6);
  const missing = fixture('android'); missing.served.pop(); expect(() => makeStartupReport(missing)).toThrow();
  expect(() => makeStartupReport({ ...fixture('ios'), injected: [] })).toThrow('injecté');
});

it('[R13] un total trop lourd reste refusé, sans exporter les corps ni accepter une réponse de données', () => {
  const source = fixture('ios');
  const publicCode = Array.from({ length: 3000 }, (_, i) => createHash('sha256').update('fixture-code-' + i).digest('hex')).join('');
  source.injected.push({ kind: 'wkUserScript', source: publicCode });
  const report = makeStartupReport(source);
  expect(report.nativeTotalGzipBytes).toBeGreaterThan(49_152); expect(report.withinBudget).toBe(false);
  expect(JSON.stringify(report)).not.toContain(publicCode.slice(0, 100));
  source.served.push({ path: '/v1/moi', source: 'ne doit pas entrer dans la mesure de code' });
  expect(() => makeStartupReport(source)).toThrow('code');
});

it('[R201] le relevé natif applique exactement la compression niveau 9 du contrat existant', () => {
  const source = fixture('ios');
  const code = Array.from({ length: 6000 }, (_, i) => "var partie" + (i % 40) + " = 'module public inventé " + i + " et son texte commun';\n").join('');
  expect(gzipSync(Buffer.from(code), { level: 6 }).length).not.toBe(gzipSize(code));
  source.catalogue.find((file) => file.path === '/app/app.js')!.source = code;
  source.served.find((file) => file.path === '/app/app.js')!.source = code;
  const report = makeStartupReport(source);
  expect(report.gzipLevel).toBe(9);
  expect(report.webCatalogue.files.find((file) => file.path === '/app/app.js')!.gzipBytes).toBe(gzipSize(code));
  expect(report.nativeServed.files.find((file) => file.path === '/app/app.js')!.gzipBytes).toBe(gzipSize(code));
  expect(report.webCatalogue.gzipBytes).toBe(source.catalogue.reduce((sum, file) => sum + gzipSize(file.source), 0));
});
