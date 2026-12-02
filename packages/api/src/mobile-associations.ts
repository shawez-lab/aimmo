export interface MobileAssociationSettings { appleTeamId?: string | undefined; androidFingerprints?: readonly string[] | undefined }
const ORIGIN = 'https://aimmo-api.shawez.workers.dev';
const APPLE = '/.well-known/apple-app-site-association', ANDROID = '/.well-known/assetlinks.json';

/** H80 absent ou mal formé : aucune identité de signature inventée n'est publiée. Ces identifiants sont publics. */
export function mobileAssociations(request: Request, settings: MobileAssociationSettings = {}): Response | null {
  const url = new URL(request.url);
  if (url.pathname !== APPLE && url.pathname !== ANDROID) return null;
  const headers = { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' };
  const result = (status: number, body: unknown) => new Response(request.method === 'HEAD' ? null : JSON.stringify(body), { status, headers });
  if (url.origin !== ORIGIN || url.search || url.username || url.password) return result(404, { error: 'association_indisponible' });
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers: { ...headers, allow: 'GET, HEAD' } });
  let body: unknown;
  if (url.pathname === APPLE) {
    if (!settings.appleTeamId || !/^[A-Z0-9]{10}$/.test(settings.appleTeamId)) return result(404, { error: 'association_indisponible' });
    body = { applinks: { details: [{ appIDs: [settings.appleTeamId + '.fr.aimmo.agent'], components: [{ '/': '/app' }, { '/': '/app/*' }, { '/': '/notifications/*' }] }] } };
  } else {
    const fingerprints = settings.androidFingerprints;
    if (!fingerprints?.length || fingerprints.length > 8 || !fingerprints.every((value) => /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(value))) return result(404, { error: 'association_indisponible' });
    body = [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'fr.aimmo.agent', sha256_cert_fingerprints: [...new Set(fingerprints)] } }];
  }
  return new Response(request.method === 'HEAD' ? null : JSON.stringify(body), { status: 200, headers: { ...headers, 'cache-control': 'public, max-age=300' } });
}
