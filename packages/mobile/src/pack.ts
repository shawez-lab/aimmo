import { NATIVE_KEY_NOTICE } from '../../api/app/cles.ts';
import { NATIVE_APP_JS } from '../../api/app/fichiers.ts';
import { API_ORIGIN, createNativeFiles } from './shell.ts';

export const NATIVE_SCRIPT_OPTIONS: { minify: true; target: string[] } = { minify: true, target: ['safari15', 'chrome100'] };
type Compiler = (source: string, options: typeof NATIVE_SCRIPT_OPTIONS) => { code: string };
/** Le corps commun avec ses seuls chemins de connexion natifs ; le catalogue web reçu n'est jamais modifié. */
export function packNativeFiles(catalogue: Readonly<Record<string, string>>, compile: Compiler, origin = API_ORIGIN): Record<string, string> {
  const native: Record<string, string> = { ...catalogue, '/app/app.js': NATIVE_APP_JS };
  const anchor = '<button id="entrer-appareil" type="button" hidden>Entrer avec la clé de cet appareil</button>\n';
  const notice = '<p id="connexion-cle-appareil" class="doux" hidden>' + NATIVE_KEY_NOTICE + '</p>\n';
  for (const path of ['/app/', '/app/reseau']) {
    const html = native[path];
    if (typeof html !== 'string' || html.split(anchor).length !== 2 || html.includes('id="connexion-cle-appareil"')) {
      throw new Error('La notice de connexion native doit être revérifiée.');
    }
    native[path] = html.replace(anchor, anchor + notice);
  }
  const files = createNativeFiles(native, origin);
  files['app/app.js'] = compile(files['app/app.js']!, NATIVE_SCRIPT_OPTIONS).code;
  return files;
}
