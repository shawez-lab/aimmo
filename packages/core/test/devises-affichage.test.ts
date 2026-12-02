import { describe, expect, it } from 'vitest';
import { currencyChoice, currencyControl, currencyPrice, withCurrency, type CurrencyView } from '../src/attirer/devises-affichage.ts';
import { ECB_RATE_SOURCE } from '../src/attirer/devises.ts';
import { publicLanguageSwitch, publicLanguageLinks } from '../src/attirer/langues.ts';

const gbp: CurrencyView = { code: 'GBP', state: { status: 'fresh', date: '2027-07-06', checkedAt: '2027-07-06T17:00:00.000Z', source: ECB_RATE_SOURCE, refresh: 'ok', rates: { GBP: '0.75000', USD: '1.25000' } } };
describe('DS073c2 · devises indicatives dans le site', () => {
  it('[R10] choix explicite et borné, sans répétition ou valeur étrangère', () => {
    expect(currencyChoice(new URLSearchParams())).toBe('EUR');
    for (const code of ['EUR', 'GBP', 'USD']) expect(currencyChoice(new URLSearchParams({ devise: code }))).toBe(code);
    for (const query of ['devise=', 'devise=eur', 'devise=JPY', 'devise=GBP&devise=USD', 'devise=%3Cscript%3E']) expect(currencyChoice(new URLSearchParams(query))).toBeNull();
  });

  it('[R10, R44] montant indicatif exact depuis le prix EUR publié, sans float ni modification du prix', () => {
    const input = { publishedPrice: 240000 }; const before = JSON.stringify(input);
    const price = (amount: number, view = gbp) => currencyPrice(amount, view, 'en').replaceAll('\u00a0', ' ');
    expect(price(input.publishedPrice)).toContain('GBP 180,000');
    expect(price(input.publishedPrice, { ...gbp, code: 'USD' })).toContain('USD 300,000');
    expect(price(2)).toContain('GBP 2');
    expect(price(999999999)).toContain('GBP 749,999,999');
    expect(JSON.stringify(input)).toBe(before); expect(currencyPrice(240000, { code: 'EUR', state: null }, 'en')).toBe('');
    expect(currencyPrice(240000, gbp, 'fr')).toContain('À titre indicatif');
    expect(currencyPrice(240000, gbp, 'en')).toContain('Indicative');
  });

  it('[R10] aucun taux absent ou trop ancien utilisable, raison, date et source demeurent visibles', () => {
    for (const status of ['unavailable', 'stale'] as const) {
      const view: CurrencyView = { ...gbp, state: { ...gbp.state!, status, rates: null } };
      expect(currencyPrice(240000, view, 'en')).toBe('');
      const html = currencyControl(view, 'en', '/en/biens');
      expect(html).toContain(status === 'stale' ? 'too old' : 'unavailable'); expect(html).toContain('6 July 2027'); expect(html).toContain(ECB_RATE_SOURCE.url);
      expect(html).not.toContain('180,000'); expect(html).not.toContain('1 EUR =');
    }
  });

  it('[R10, R201] contrôle de devise sans script, envoi, présélection déduite ou ressource extérieure', () => {
    const html = currencyControl(gbp, 'en', '/en/biens', { commune: 'villebrune', page: 2 });
    expect(html).toContain('method="get"'); expect(html).toContain('action="/en/biens"'); expect(html).toContain('name="devise"');
    expect(html).toContain('<option value="GBP" selected>GBP</option>'); expect(html).toContain('class="secondaire"');
    expect(html).toContain('name="commune" value="villebrune"'); expect(html).toContain('name="page" value="2"');
    expect(html).toContain('1 EUR = 0.75000 GBP'); expect(html).toContain('6 July 2027');
    expect(html).not.toMatch(/<script|<iframe|<img|fetch\(|localStorage|onsubmit=/);
  });

  it('[R153] navigation conserve le choix et les filtres ; les métadonnées ne créent pas de pages de devise', () => {
    expect(withCurrency('/en/biens?commune=villebrune&page=2', 'GBP')).toBe('/en/biens?commune=villebrune&page=2&devise=GBP');
    expect(withCurrency('/en/biens?devise=GBP', 'EUR')).toBe('/en/biens');
    expect(publicLanguageSwitch('en', '/biens', 'commune=villebrune&page=2', 'USD')).toContain('/biens?commune=villebrune&amp;page=2&amp;devise=USD');
    const tags = publicLanguageLinks({ origin: 'https://site.example.test', path: '/biens', language: 'en', query: 'commune=villebrune&page=2&devise=GBP' });
    expect(tags).not.toContain('devise'); expect(tags).toContain('/en/biens?commune=villebrune&amp;page=2');
  });
});
