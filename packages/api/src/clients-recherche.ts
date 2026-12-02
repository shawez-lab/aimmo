import type { Acces, Viewer } from '@aimmo/core';

export const CLIENT_SEARCH_BODY_BYTES = 2048;
interface Services { acces: Acces }
const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
/** Pas de lecture intégrale d’un corps annoncé ou diffusé au-delà de la borne. */
async function bodyOf(request: Request): Promise<unknown> {
  if ((request.headers.get('content-type') || '').split(';')[0]?.trim().toLowerCase() !== 'application/json') return null;
  const announced = request.headers.get('content-length');
  if (announced !== null && (!/^\d+$/.test(announced) || Number(announced) > CLIENT_SEARCH_BODY_BYTES)) return null;
  if (!request.body) return null;
  const reader = request.body.getReader(), chunks: Uint8Array[] = []; let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > CLIENT_SEARCH_BODY_BYTES) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch { return null; } finally { reader.releaseLock(); }
}
export function clientsSearchRoutes() {
  return [{ method: 'GET' as const, pattern: /^\/fiches\/recherche$/, name: 'fiches.recherche.methode_refusee',
    handle: async (): Promise<Response> => { const r = json(405, { ok: false, code: 'method_not_allowed' }); r.headers.set('allow', 'POST'); return r; } },
  { method: 'POST' as const, pattern: /^\/fiches\/recherche$/, name: 'fiches.recherche',
    handle: async (s: Services, viewer: Viewer, _params: string[], request: Request): Promise<Response> => {
      const access = await s.acces.canListPersons(viewer);
      if (!access.ok) return json(403, { ok: false, rule: access.rule, code: access.code });
      if (new URL(request.url).search) return json(400, { ok: false, code: 'query_not_allowed' });
      const result = await s.acces.searchPersons(viewer, await bodyOf(request));
      if (!result.ok && result.code === 'search_changed') return json(409, { ok: false, code: result.code });
      if (!result.ok) return result.rule === null ? json(400, { ok: false, code: result.code }) : json(403, { ok: false, rule: result.rule, code: result.code });
      return json(200, { ok: true, mode: 'essai', view: result.view, data: result.value });
    } }];
}
