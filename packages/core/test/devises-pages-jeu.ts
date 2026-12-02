import { renderSiteHome } from '../src/attirer/accueil-site.ts';
import { renderListingsPage } from '../src/attirer/liste-biens.ts';
import { renderAgentPage, type AgentPageInput } from '../src/attirer/page-agent.ts';
import { renderListingPage, type PageInput } from '../src/annonces/page-bien.ts';
import { ECB_RATE_SOURCE } from '../src/attirer/devises.ts';
import type { CurrencyView } from '../src/attirer/devises-affichage.ts';
import type { PublishedListing } from '../src/attirer/referencement.ts';
import type { PublicLanguage } from '../src/attirer/langues.ts';

// Biens, personnes, dates et taux inventés. Aucune lecture extérieure.
export const CURRENCY_AT = new Date('2027-07-06T17:00:00Z');
export const CURRENCY_GBP: CurrencyView = { code: 'GBP', state: { status: 'fresh', date: '2027-07-06', checkedAt: CURRENCY_AT.toISOString(), source: ECB_RATE_SOURCE, refresh: 'ok', rates: { GBP: '0.75000', USD: '1.25000' } } };
export const CURRENCY_HOME: PageInput = { propertyId: 'bien-invente', payload: { reference: 'REF-INVENTEE', version: 2, state: 'en_vente', title: 'Appartement de 62 m²', body: 'Un séjour lumineux.', priceEur: 240000, mentions: 'Prix 240 000 € honoraires inclus.\nClasse énergie C, classe climat A.', media: [], surfaces: [{ kind: 'habitable', m2: 62, source: null }] }, agent: { firstName: 'Camille', lastName: 'Exemple', phone: '+33 3 00 00 00 00', email: 'camille@example.test' }, photos: [] };
export const CURRENCY_LISTING: PublishedListing = { propertyId: 'bien-invente', agentId: 'agent-invente', city: 'Villebrune', state: 'en_vente', versionId: 'version-inventee', title: CURRENCY_HOME.payload.title!, priceEur: 240000, day: '2027-07-01', mentions: CURRENCY_HOME.payload.mentions!, photo: null, propertyStatus: 'available' };
export const CURRENCY_AGENT: AgentPageInput = { agentId: 'agent-invente', firstName: 'Camille', lastName: 'Exemple', zone: 'Villebrune et alentours', phone: '+33 3 00 00 00 00', email: 'camille@example.test', mentions: { rsacNumber: '123 456 789', rsacRegistry: 'Villebrune', cardHolder: 'Société Exemple', cardNumber: 'CPI 0000' }, reviewsUrl: null, listings: [{ ...CURRENCY_LISTING, publishedAt: '2027-07-01T10:00:00.000Z' }] };
export function currencyPageFixtures(language: PublicLanguage, currency?: CurrencyView, photo = false): Record<string, string> {
  const media = { ref: 'biens/bien-invente/00000001-0000-4000-8000-000000000000.jpg', kind: 'photo' as const, overlay: null, caption: 'Séjour lumineux' };
  const items = [{ ...CURRENCY_LISTING, ...(photo ? { photo: media } : {}) }];
  const context = currency ? { currency } : {};
  return {
    accueil: renderSiteHome({ kind: 'reseau', recruiting: false, agent: null, listings: items, checkedAt: CURRENCY_AT, language, ...context }),
    liste: renderListingsPage({ items, hasNext: true, communes: [{ slug: 'villebrune', name: 'Villebrune' }, { slug: 'autreville', name: 'Autreville' }], query: { commune: 'villebrune', page: 2 }, checkedAt: CURRENCY_AT, language, ...context }),
    bien: renderListingPage({ ...CURRENCY_HOME, language, ...(photo ? { payload: { ...CURRENCY_HOME.payload, media: [media] }, photos: [media] } : {}), english: { title: 'Apartment of 62 m²', body: 'A bright living room.', validatedAt: '2027-07-02T10:00:00Z' }, ...context }),
    agent: renderAgentPage(CURRENCY_AGENT, { at: CURRENCY_AT, more: true, language, ...context }),
  };
}
