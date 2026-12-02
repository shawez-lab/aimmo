import { describe, expect, it } from 'vitest';
import { API_ORIGIN } from '../../mobile/src/shell.ts';
import { nativeLink } from '../../mobile/src/links.ts';

describe('NAT02 · liens natifs limités aux écrans de l’application', () => {
  it.each(['bien-invente/REF-ESSAI', 'bien_invente/REF_INVENTEE'])('[R16] ouvre le texte anglais DS007 avec ses deux identifiants : %s', (ids) => {
    expect(nativeLink(`${API_ORIGIN}/app/#anglais/${ids}`)).toEqual({ path: '/app/', hash: `#anglais/${ids}`, kind: 'screen' });
  });
  it('[R16] ouvre les adresses DS007, l’invitation et l’envoi sur les fichiers locaux, jamais sur la page distante', () => {
    expect(nativeLink(`${API_ORIGIN}/app/#fiche/client-invente`)).toEqual({ path: '/app/', hash: '#fiche/client-invente', kind: 'screen' });
    expect(nativeLink(`${API_ORIGIN}/app/#offres/bien-invente/REF-ESSAI`)).toEqual({ path: '/app/', hash: '#offres/bien-invente/REF-ESSAI', kind: 'screen' });
    expect(nativeLink(`${API_ORIGIN}/app/#clients`)).toEqual({ path: '/app/', hash: '#clients', kind: 'screen' });
    expect(nativeLink(`${API_ORIGIN}/app/reseau`)).toEqual({ path: '/app/reseau.html', hash: '', kind: 'home' });
    const token = 'a'.repeat(43);
    expect(nativeLink(`${API_ORIGIN}/app/#invitation=${token}`)).toEqual({ path: '/app/', hash: `#invitation=${token}`, kind: 'invitation' });
    expect(nativeLink(`${API_ORIGIN}/notifications/envoi-invente`)).toEqual({ path: '/app/', hash: '#envoi=envoi-invente', kind: 'notification' });
    expect(nativeLink(`${API_ORIGIN}/app/#envoi=envoi-invente`)).toEqual({ path: '/app/', hash: '#envoi=envoi-invente', kind: 'notification' });
  });

  it('[R13] refuse origine extérieure, accès dans l’adresse, recherche et fragments non reconnus', () => {
    const bad = [
      'http://aimmo-api.shawez.workers.dev/app/#clients',
      'https://aimmo-api.\nshawez.workers.dev/app/#clients',
      'https://aimmo-api.\tshawez.workers.dev/app/#clients',
      'https://tiers.example.test/app/#clients',
      `${API_ORIGIN}.tiers.example.test/app/#clients`,
      'https://identifiant-invente@aimmo-api.shawez.workers.dev/app/#clients',
      'https://aimmo-api.shawez.workers.dev:444/app/#clients',
      `${API_ORIGIN}/app/?adresse=donnee-inventee#clients`,
      `${API_ORIGIN}/v1/moi`, `${API_ORIGIN}/app/../v1/moi`,
      `${API_ORIGIN}/app/#fiche/client-invente/en-trop`,
      `${API_ORIGIN}/app/#fiche/nom%20invente`,
      `${API_ORIGIN}/app/#outil-inconnu`,
      `${API_ORIGIN}/app/#invitation=incomplete`,
      `${API_ORIGIN}/notifications/envoi-invente#clients`,
      `${API_ORIGIN}/app/reseau#fiche/client-invente`,
      `${API_ORIGIN}/app/#clients/`,
      `${API_ORIGIN}/app/#anglais/bien-invente`,
      `${API_ORIGIN}/app/#anglais/bien-invente/REF-ESSAI/en-trop`,
      `${API_ORIGIN}/app/#anglais/bien-invente/REF%2FESSAI`,
      `${API_ORIGIN}/app/?client=donnee-inventee#anglais/bien-invente/REF-ESSAI`,
    ];
    for (const link of bad) expect(nativeLink(link), link).toBeNull();
  });
});
