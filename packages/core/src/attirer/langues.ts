/** DS073a · deux versions explicites, sans redirection déduite de la langue du navigateur. */
import { escapeHtml } from '../documents/modeles.ts';
import { currencyChoice, withCurrency, type DisplayCurrency } from './devises-affichage.ts';

export type PublicLanguage = 'fr' | 'en';
export type BilingualPath = '/' | '/biens' | `/biens/${string}` | `/agents/${string}`;
export const publicText = (language: PublicLanguage, french: string, english: string): string => language === 'en' ? english : french;

/** Seulement les pages effectivement traduites. Aucun préfixe ne promet une page absente. */
export function publicLanguagePath(language: PublicLanguage, path: string): string {
  if (path !== '/' && path !== '/biens' && !/^\/(?:biens|agents)\/[A-Za-z0-9_-]{1,64}$/.test(path)) throw new Error('Page bilingue inconnue.');
  return language === 'en' ? `/en${path}` : path;
}

function safeQuery(query: string): string {
  const params = new URLSearchParams(query);
  const keys = [...params.keys()];
  if (new Set(keys).size !== keys.length || keys.some((key) => !['commune', 'page', 'devise'].includes(key)) || currencyChoice(params) === null) throw new Error('Filtre inconnu.');
  const commune = params.get('commune'), page = params.get('page');
  if (commune !== null && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(commune)) throw new Error('Commune inconnue.');
  if (page !== null && !/^[1-9]\d{0,3}$/.test(page)) throw new Error('Page inconnue.');
  params.delete('devise');
  const search = params.toString();
  return search ? `?${search}` : '';
}

/** Les URLs viennent du site en service, jamais d'un en-tête Host choisi sans vérification. */
export function publicLanguageLinks(input: { origin: string; path: BilingualPath; query?: string; language: PublicLanguage }): string {
  const origin = new URL(input.origin);
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw new Error('Origine de site invalide.');
  const query = input.path === '/biens' ? safeQuery(input.query ?? '') : '';
  const href = (language: PublicLanguage): string => escapeHtml(`${origin.origin}${publicLanguagePath(language, input.path)}${query}`);
  return `<link rel="canonical" href="${href(input.language)}"><link rel="alternate" hreflang="fr" href="${href('fr')}"><link rel="alternate" hreflang="en" href="${href('en')}"><link rel="alternate" hreflang="x-default" href="${href('fr')}">`;
}

export function publicLanguageSwitch(language: PublicLanguage, path: BilingualPath, query = '', currency: DisplayCurrency = 'EUR'): string {
  const search = path === '/biens' ? safeQuery(query) : '';
  const link = (value: PublicLanguage, label: string): string => `<a class="lien" href="${escapeHtml(withCurrency(publicLanguagePath(value, path) + search, currency))}" lang="${value}" hreflang="${value}"${language === value ? ' aria-current="page"' : ''}>${label}</a>`;
  return `<nav aria-label="${publicText(language, 'Langue du site', 'Website language')}">${link('fr', 'Français')} · ${link('en', 'English')}</nav>`;
}

export const originalFrenchNotice = (language: PublicLanguage): string => language === 'en' ? '<p class="doux">Listings are shown in their original French. Prices are in euros. Your agent immobilier can help you with the details.</p>' : '';
