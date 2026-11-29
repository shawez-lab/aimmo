import { describe, expect, it } from 'vitest';
import { fromSyncSqlite } from '@aimmo/core';
import { openMemoryDatabase } from '../../core/test/sqlite.ts';
import { handleRequest } from '../src/index.ts';
import { mobileAssociations, type MobileAssociationSettings } from '../src/mobile-associations.ts';
import { API_ORIGIN } from '../../mobile/src/shell.ts';
const APPLE = '/.well-known/apple-app-site-association', ANDROID = '/.well-known/assetlinks.json';
// Identifiants publics de signature inventés, jamais utilisables pour signer une application.
const settings: MobileAssociationSettings = { appleTeamId: 'TEST000000', androidFingerprints: ['AA:'.repeat(31) + 'AA'] };
const request = (path: string, method = 'GET') => new Request(API_ORIGIN + path, { method });

describe('NAT02 · preuve publique d’association fermée avant H80', () => {
  it('[R13] ne publie aucun identifiant sans réglage complet propre à chaque plateforme', async () => {
    for (const path of [APPLE, ANDROID]) {
      for (const invalid of [{}, { appleTeamId: 'mauvais', androidFingerprints: ['mauvais'] }, { appleTeamId: 'TEST000000<script>', androidFingerprints: [] }]) {
        const response = mobileAssociations(request(path), invalid)!;
        expect(response.status).toBe(404);
        expect(await response.text()).not.toContain('fr.aimmo.agent');
      }
    }
  });
  it('publie uniquement les identifiants validés et les chemins de l’application, sans redirection ni accès', async () => {
    const apple = mobileAssociations(request(APPLE), settings)!;
    expect(apple.status).toBe(200);
    expect(apple.headers.get('content-type')).toContain('application/json');
    expect(apple.headers.get('location')).toBeNull();
    expect(await apple.json()).toEqual({ applinks: { details: [{ appIDs: ['TEST000000.fr.aimmo.agent'], components: [{ '/': '/app' }, { '/': '/app/*' }, { '/': '/notifications/*' }] }] } });
    const android = mobileAssociations(request(ANDROID), settings)!;
    expect(await android.json()).toEqual([{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'fr.aimmo.agent', sha256_cert_fingerprints: settings.androidFingerprints } }]);
    expect(await mobileAssociations(request(APPLE, 'HEAD'), settings)!.text()).toBe('');
    expect(mobileAssociations(request(ANDROID, 'POST'), settings)!.status).toBe(405);
  });
  it('[R13] ne répond pas à une autre origine, un paramètre, ni un autre chemin', () => {
    expect(mobileAssociations(new Request('https://autre.example.test' + APPLE), settings)!.status).toBe(404);
    expect(mobileAssociations(request(APPLE + '?copie=1'), settings)!.status).toBe(404);
    expect(mobileAssociations(request('/.well-known/autre'), settings)).toBeNull();
  });
  it('les deux routes sont branchées à l’API sans session ni lecture de fiche', async () => {
    const raw = openMemoryDatabase();
    try {
      // Aucune table métier n’est créée : la preuve publique n’a aucune raison de lire une fiche.
      const config = { db: fromSyncSqlite(raw), mode: 'essai', apiKeys: undefined, mobileAssociations: settings };
      for (const path of [APPLE, ANDROID]) {
        expect((await handleRequest(request(path), config)).status).toBe(200);
        expect((await handleRequest(request(path), { ...config, mobileAssociations: {} })).status).toBe(404);
      }
    } finally { raw.close(); }
  });

});
