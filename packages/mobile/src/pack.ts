import { NATIVE_APP_JS } from '../../api/app/fichiers.ts';
import { API_ORIGIN, createNativeFiles } from './shell.ts';

export const NATIVE_SCRIPT_OPTIONS: { minify: true; target: string[] } = { minify: true, target: ['safari15', 'chrome100'] };
type Compiler = (source: string, options: typeof NATIVE_SCRIPT_OPTIONS) => { code: string };
/** Le corps commun avec ses seuls chemins de connexion natifs ; le catalogue web reçu n'est jamais modifié. */
export function packNativeFiles(catalogue: Readonly<Record<string, string>>, compile: Compiler, origin = API_ORIGIN): Record<string, string> {
  const files = createNativeFiles({ ...catalogue, '/app/app.js': NATIVE_APP_JS }, origin);
  files['app/app.js'] = compile(files['app/app.js']!, NATIVE_SCRIPT_OPTIONS).code;
  return files;
}
