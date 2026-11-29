import { BUDGETS, gzipSize } from '../../core/src/design/audit.ts';

/** Catalogue web avant injection SDK : ce contrôle seul ne prouve pas le coût initial natif total. */
const SHELL = ['app/index.html', 'app/app.css', 'app/app.js', 'app/native.css', 'app/native.js'] as const;

export function checkNativeShellBudget(files: Readonly<Record<string, string>>): number {
  let bytes = 0;
  for (const path of SHELL) {
    const body = files[path];
    if (body === undefined) throw new Error(`Le fichier ${path} manque dans la coquille native.`);
    bytes += gzipSize(body);
  }
  if (bytes > BUDGETS.application.gzipBytes) throw new Error(`La coquille native pèse ${bytes} octets compressés, au-delà des 49 152 permis.`);
  return bytes;
}
