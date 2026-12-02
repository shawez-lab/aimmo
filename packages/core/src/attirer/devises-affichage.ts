import { escapeHtml } from '../documents/modeles.ts';
import { ECB_RATE_SOURCE, type EuroRateState } from './devises.ts';
import type { PublicLanguage } from './langues.ts';

export type DisplayCurrency = 'EUR' | 'GBP' | 'USD';
export interface CurrencyView { code: DisplayCurrency; state: EuroRateState | null }
export const currencyChoice = (params: URLSearchParams): DisplayCurrency | null => {
  const values = params.getAll('devise');
  return values.length === 0 ? 'EUR' : values.length === 1 && ['EUR', 'GBP', 'USD'].includes(values[0]!) ? values[0] as DisplayCurrency : null;
};
export function withCurrency(path: string, code: DisplayCurrency = 'EUR'): string {
  const url = new URL(path, 'https://navigation.example.test');
  if (!path.startsWith('/') || url.origin !== 'https://navigation.example.test') throw new Error('public_path_expected');
  if (code === 'EUR') url.searchParams.delete('devise'); else url.searchParams.set('devise', code);
  return url.pathname + url.search + url.hash;
}

export const CURRENCY_CSS = '.devises{margin:var(--e-4) 0;overflow-wrap:anywhere}.devises form{display:flex;flex-wrap:wrap;align-items:end;gap:var(--e-2)}.devises label{display:block;max-width:100%;min-width:0;font-size:var(--t-s)}.devises select{display:block;width:100%;min-height:44px;max-width:100%;padding:var(--e-2) var(--e-3);font:inherit;color:var(--encre);background:var(--surface);border:1px solid var(--doux);border-radius:var(--r-m)}.devises button{max-width:100%;min-height:44px;margin:0;padding:var(--e-2) var(--e-4);font:inherit;overflow-wrap:anywhere;border:1px solid var(--accent);border-radius:var(--r-m);background:transparent;color:var(--accent)}.devises .source,.conversion{font-size:var(--t-s);color:var(--doux)}.conversion{display:block;overflow-wrap:anywhere;margin-top:var(--e-1)}';
const text = (language: PublicLanguage, fr: string, en: string): string => language === 'en' ? en : fr;
const dated = (date: string, language: PublicLanguage): string => new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${date}T12:00:00Z`));

/** Prix indicatif seulement ; le montant de référence en EUR reste rendu par son lecteur d'origine. */
export function currencyPrice(priceEur: number, view: CurrencyView | undefined, language: PublicLanguage): string {
  if (!view || view.code === 'EUR' || view.state?.status !== 'fresh' || !view.state.rates) return '';
  const rate = view.state.rates[view.code];
  if (!Number.isSafeInteger(priceEur) || priceEur <= 0 || !/^(?:0|[1-9]\d{0,5})(?:\.\d{1,8})?$/.test(rate) || !/[1-9]/.test(rate)) return `<small class="conversion">${text(language, 'Conversion indisponible pour ce prix.', 'Conversion unavailable for this price.')}</small>`;
  const [whole, fraction = ''] = rate.split('.'), denominator = 10n ** BigInt(fraction.length);
  const numerator = BigInt(whole! + fraction);
  const rounded = (BigInt(priceEur) * numerator * 2n + denominator) / (2n * denominator);
  const amount = new Intl.NumberFormat(language === 'en' ? 'en-GB' : 'fr-FR', { style: 'currency', currency: view.code, currencyDisplay: 'code', maximumFractionDigits: 0 }).format(rounded);
  return `<small class="conversion">${text(language, 'À titre indicatif', 'Indicative')}&nbsp;: ${escapeHtml(amount)}</small>`;
}

export function currencyControl(view: CurrencyView | undefined, language: PublicLanguage, path: string, filters?: { commune: string | null; page: number }): string {
  const code = view?.code ?? 'EUR', state = view?.state;
  const options = (['EUR', 'GBP', 'USD'] as const).map((value) => `<option value="${value}"${code === value ? ' selected' : ''}>${value}</option>`).join('');
  const hidden = `${filters?.commune ? `<input type="hidden" name="commune" value="${escapeHtml(filters.commune)}">` : ''}${filters && filters.page > 1 ? `<input type="hidden" name="page" value="${filters.page}">` : ''}`;
  let note = text(language, 'Le prix en euros reste la référence.', 'The price in euros remains the reference.');
  if (code !== 'EUR') {
    const message = state?.status === 'fresh' ? text(language, 'Conversion à titre indicatif.', 'Indicative conversion.') : state?.status === 'stale' ? text(language, 'Source de conversion trop ancienne.', 'The conversion source is too old.') : text(language, 'Conversion indicative indisponible.', 'Indicative conversion unavailable.');
    const source = `<a class="lien" href="${ECB_RATE_SOURCE.url}" rel="noreferrer">${text(language, 'Banque centrale européenne', 'European Central Bank')}</a>`;
    const date = state?.date ? ` · ${text(language, 'Taux du', 'Rates dated')} ${escapeHtml(dated(state.date, language))}` : '';
    const rate = state?.status === 'fresh' && state.rates ? ` · 1 EUR = ${escapeHtml(state.rates[code])} ${code}` : '';
    const failure = state?.refresh === 'failed' ? ` ${text(language, 'Actualisation indisponible.', 'Refresh unavailable.')}` : '';
    note = `${message} ${note} ${text(language, 'Source', 'Source')} : ${source}${date}${rate}.${failure}`;
  }
  return `<div class="devises"><form method="get" action="${escapeHtml(path)}">${hidden}<label for="devise">${text(language, 'Devise indicative', 'Indicative currency')}<select id="devise" name="devise">${options}</select></label><button type="submit" class="secondaire">${text(language, 'Appliquer', 'Apply')}</button></form><p class="source">${note}</p></div>`;
}
