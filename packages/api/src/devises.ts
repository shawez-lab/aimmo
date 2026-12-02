import { missingEuroRates, type EuroReferenceRates } from '../../core/src/attirer/devises.ts';
import type { CurrencyView, DisplayCurrency } from '../../core/src/attirer/devises-affichage.ts';

export async function publicCurrencyView(code: DisplayCurrency, source: EuroReferenceRates | undefined, at: Date): Promise<CurrencyView> {
  if (code === 'EUR') return { code, state: null };
  let state = missingEuroRates();
  if (source) {
    try { state = await source.read(at); } catch { state = { ...state, refresh: 'failed' }; }
  }
  return { code, state };
}

/** Source publique seulement : aucun paramètre, aucun dossier, aucun en-tête du demandeur transmis. */
export async function handleCurrencyRates(request: Request, source: EuroReferenceRates | undefined, at: Date): Promise<Response> {
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
  const answer = (status: number, value: unknown, extra: Record<string, string> = {}): Response => new Response(request.method === 'HEAD' ? null : JSON.stringify(value), { status, headers: { ...headers, ...extra } });
  if (request.method !== 'GET' && request.method !== 'HEAD') return answer(405, { error: 'Méthode non admise.' }, { allow: 'GET, HEAD' });
  if (new URL(request.url).search) return answer(400, { error: 'Cette source ne prend aucun paramètre.' });
  let state = missingEuroRates();
  if (source) {
    try { state = await source.read(at); }
    catch { state = { ...state, refresh: 'failed' }; }
  }
  const message = state.status === 'fresh'
    ? 'Taux indicatifs de la Banque centrale européenne. Le prix en euros reste la référence.'
    : state.status === 'stale' ? 'Source de conversion trop ancienne. Le prix en euros reste la référence.' : 'Conversion indicative indisponible. Le prix en euros reste la référence.';
  return answer(200, { ...state, message });
}
