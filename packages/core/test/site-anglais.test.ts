import { describe, expect, it } from 'vitest';
import { publicLanguageLinks, publicLanguagePath } from '../src/attirer/langues.ts';
import { renderSiteHome } from '../src/attirer/accueil-site.ts';
import { renderListingsPage } from '../src/attirer/liste-biens.ts';
import type { PublishedListing } from '../src/attirer/referencement.ts';
import { htmlProblems } from '../src/design/audit.ts';

const checkedAt = new Date('2027-07-06T08:05:00.000Z');
const listing: PublishedListing = {
  propertyId: 'bien-invente', agentId: 'agent-exemple', city: 'Dijon', state: 'en_vente',
  versionId: 'version-inventee', title: 'Appartement de démonstration', priceEur: 240_000,
  day: '2027-07-01', mentions: 'Honoraires à la charge du vendeur.', photo: null, propertyStatus: 'available',
};

describe('DS073a · accueil et liste en anglais', () => {
  it('sert des mots anglais écrits, avec les annonces françaises identifiées et les prix en euros', () => {
    const home = renderSiteHome({ kind: 'reseau', recruiting: true, agent: null, listings: [listing], checkedAt, language: 'en' });
    const list = renderListingsPage({ items: [listing], hasNext: true, communes: [{ slug: 'dijon', name: 'Dijon' }, { slug: 'beaune', name: 'Beaune' }], query: { commune: 'dijon', page: 1 }, checkedAt, language: 'en' });
    for (const html of [home, list]) {
      expect(html).toContain('<html lang="en">');
      expect(html).toContain('240,000');
      expect(html).toContain('lang="fr"');
      expect(html).toContain(listing.title);
      expect(html).toContain(listing.mentions);
      expect(html).not.toMatch(/\b(?:mandataire|gratuit)\b|\bAI\b/);
      expect(htmlProblems(html)).toEqual([]);
      for (const invalid of ['<html>', '<html lang="">', '<html lang="zz">', '<html xml:lang="en">']) expect(htmlProblems(html.replace('<html lang="en">', invalid))).toContain('langue de la page absente');
    }
    expect(home).toContain('Latest properties');
    expect(home).toContain('href="/en/biens"');
    expect(home).toContain('Pages in French');
    expect(home).not.toContain('Cherchez avec vos mots');
    expect(list).toContain('Properties for sale in Dijon');
    expect(list).toContain('href="/en/biens?commune=dijon&amp;page=2"');
    expect(list).toContain('Next page');
    expect(list).toContain('10:05');
  });

  it('ne prétend pas traduire une annonce et conserve son contenu échappé', () => {
    const html = renderSiteHome({ kind: 'agent', recruiting: false, agent: null, listings: [{ ...listing, title: '<script>inventé</script>', mentions: '<b>Texte publié</b>' }], checkedAt, language: 'en' });
    expect(html).toContain('&lt;script&gt;inventé&lt;/script&gt;');
    expect(html).not.toContain('<script>inventé');
    expect(html).toContain('Listings are shown in their original French');
  });

  it('pose les alternatives réciproques absolues et conserve les filtres sans accepter d’origine extérieure', () => {
    const common = { origin: 'https://reseau.example.test', path: '/biens' as const, query: '?commune=dijon&page=2' };
    const fr = publicLanguageLinks({ ...common, language: 'fr' });
    const en = publicLanguageLinks({ ...common, language: 'en' });
    for (const html of [fr, en]) {
      expect(html).toContain('hreflang="fr" href="https://reseau.example.test/biens?commune=dijon&amp;page=2"');
      expect(html).toContain('hreflang="en" href="https://reseau.example.test/en/biens?commune=dijon&amp;page=2"');
    }
    expect(en).toContain('rel="canonical" href="https://reseau.example.test/en/biens?commune=dijon&amp;page=2"');
    expect(publicLanguagePath('en', '/')).toBe('/en/');
    for (const path of ['//tiers.example.test', '/app/', '/en/en/', '/biens/bien-invente/fiche']) expect(() => publicLanguagePath('en', path)).toThrow();
    expect(() => publicLanguageLinks({ ...common, origin: 'https://identifiant@reseau.example.test', language: 'en' })).toThrow();
  });
});
