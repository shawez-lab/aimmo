import { constants, createHash, createPublicKey, generateKeyPairSync, privateDecrypt, publicEncrypt, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as access from '../outils/creer-acces.ts';

vi.mock('node:crypto', async (original) => {
  const crypto = await original<typeof import('node:crypto')>();
  return { ...crypto, randomBytes: vi.fn(crypto.randomBytes), publicEncrypt: vi.fn(crypto.publicEncrypt) };
});

// Clés inventées, créées seulement en mémoire au runtime ; aucune fixture privée exportée dans Git ou les fichiers.
const keys = generateKeyPairSync('rsa', { modulusLength: 3072 });
const other = generateKeyPairSync('rsa', { modulusLength: 3072 });
const small = generateKeyPairSync('rsa', { modulusLength: 2048 });
const ec = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const der = keys.publicKey.export({ type: 'spki', format: 'der' });
const encoded = der.toString('base64');
const privateDer = keys.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');
const at = new Date('2026-12-02T18:00:00.000Z');
const env = { ACCES_REMISE: 'chiffre', ACCES_PRENOM: 'Camille', ACCES_NOM: 'Exemple', ACCES_RESEAU: 'reseau-invente', ACCES_AGENT: 'agent-invente', ACCES_CLE_PUBLIQUE_SPKI: encoded };
const fingerprint = createHash('sha256').update(der).digest('hex');
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

function fixture() {
  const files: string[] = [], outputs: string[] = [], artifacts: string[] = [];
  const runner = {
    now: vi.fn(() => at), repository: vi.fn(() => ({ full_name: 'invented/public', private: false })),
    d1: vi.fn((file: string) => { files.push(readFileSync(file, 'utf8')); return { ok: true }; }),
    artifact: vi.fn((value: unknown) => { artifacts.push(JSON.stringify(value)); return { ok: true }; }),
    send: vi.fn(async () => ({ ok: false, detail: '' })), summary: vi.fn(() => ({ ok: false })),
    log: (line: string) => outputs.push(line),
  };
  return { runner, files, outputs, artifacts };
}
function label(value: Record<string, unknown>) {
  return Buffer.from(JSON.stringify(['AIMMO-ACC01', 1, 'RSA-OAEP-SHA256', value.recipientKeySha256, value.origin, value.createdAt, value.expiresAt]), 'utf8');
}
function decrypt(value: Record<string, unknown>, key = keys.privateKey) {
  return privateDecrypt({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256', oaepLabel: label(value) }, Buffer.from(String(value.ciphertextHex), 'hex')).toString('utf8');
}
async function sealed() {
  const t = fixture(), printed: string[] = [];
  const spies = [
    vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => void printed.push(values.join(' '))),
    vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => void printed.push(values.join(' '))),
    vi.spyOn(process.stdout, 'write').mockImplementation((value: string | Uint8Array) => (printed.push(String(value)), true)),
    vi.spyOn(process.stderr, 'write').mockImplementation((value: string | Uint8Array) => (printed.push(String(value)), true)),
  ];
  try { expect(await access.createAccess(env, t.runner)).toBe(true); } finally { for (const spy of spies) spy.mockRestore(); }
  return { ...t, printed, value: JSON.parse(t.artifacts[0]!) as Record<string, unknown> };
}

describe('ACC01 · seule une invitation chiffrée sort du workflow', () => {
  it('[R13, R200] un dépôt public reçoit un ciphertext OAEP SHA256 natif, après D1, sans autre remise', async () => {
    const t = await sealed(), value = t.value;
    expect(t.runner.repository.mock.calls.length).toBe(0);
    expect(t.runner.d1.mock.calls.length).toBe(1); expect(t.runner.artifact.mock.calls.length).toBe(1);
    expect(t.runner.send.mock.calls.length).toBe(0); expect(t.runner.summary.mock.calls.length).toBe(0);
    expect(t.runner.d1.mock.invocationCallOrder[0]!).toBeLessThan(t.runner.artifact.mock.invocationCallOrder[0]!);
    expect(Object.keys(value).sort()).toEqual(['algorithm', 'ciphertextHex', 'createdAt', 'expiresAt', 'origin', 'recipientKeySha256', 'version']);
    expect(value).toMatchObject({ version: 1, algorithm: 'RSA-OAEP-SHA256', recipientKeySha256: fingerprint, origin: 'https://aimmo-api.shawez.workers.dev', createdAt: at.toISOString(), expiresAt: '2026-12-03T18:00:00.000Z' });
    expect(String(value.ciphertextHex)).toMatch(/^[a-f0-9]{768}$/);
    const clear = decrypt(value), url = new URL(clear), token = /^#invitation=([A-Za-z0-9_-]{43})$/.exec(url.hash)?.[1];
    expect(Boolean(token)).toBe(true); expect(url.origin + url.pathname).toBe(access.DEFAULT_APP_URL);
    expect(url.search).toBe(''); expect(Buffer.byteLength(clear)).toBeLessThanOrEqual(192);
    expect(t.files[0]!.includes(sha(token!))).toBe(true);
    expect(t.files[0]!.includes(String(value.expiresAt))).toBe(true);
    for (const output of [...t.artifacts, ...t.outputs, ...t.files, ...t.printed]) {
      expect(output.includes(clear)).toBe(false); expect(output.includes(token!)).toBe(false);
      expect(output.includes(privateDer)).toBe(false); expect(output.includes('PRIVATE KEY')).toBe(false);
    }
    expect(t.artifacts[0]!.includes('Camille')).toBe(false); expect(t.artifacts[0]!.includes('Exemple')).toBe(false);
  });

  const wrongExponent = createPublicKey({ format: 'jwk', key: { ...keys.publicKey.export({ format: 'jwk' }), e: 'Aw' } }).export({ format: 'der', type: 'spki' }).toString('base64');
  const oversized = createPublicKey({ format: 'jwk', key: { kty: 'RSA', n: Buffer.alloc(1025, 255).toString('base64url'), e: 'AQAB' } }).export({ format: 'der', type: 'spki' }).toString('base64');
  const badKeys: [string, string | undefined][] = [
    ['absente', undefined], ['vide', ''], ['espace', encoded + ' '], ['alphabet', encoded + '-'],
    ['trop longue', 'A'.repeat(2736)], ['octets ajoutés', Buffer.concat([der, Buffer.from([0])]).toString('base64')],
    ['clé privée PKCS8', privateDer], ['PEM privé', keys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()],
    ['PKCS1 public', keys.publicKey.export({ type: 'pkcs1', format: 'der' }).toString('base64')],
    ['EC', ec.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')],
    ['RSA trop courte', small.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')],
    ['RSA trop grande', oversized], ['exposant différent', wrongExponent],
  ];
  it.each(badKeys)('[R13] entrée %s refusée avant jeton et SQL, sans valeur en sortie', async (_name, value) => {
    const t = fixture(); vi.mocked(randomBytes).mockClear();
    expect(await access.createAccess({ ...env, ACCES_CLE_PUBLIQUE_SPKI: value }, t.runner)).toBe(false);
    expect(vi.mocked(randomBytes).mock.calls.length).toBe(0); expect(t.runner.now.mock.calls.length).toBe(0);
    expect(t.runner.d1.mock.calls.length).toBe(0); expect(t.runner.artifact.mock.calls.length).toBe(0);
    expect(t.runner.send.mock.calls.length).toBe(0); expect(t.runner.summary.mock.calls.length).toBe(0);
    if (value) expect(t.outputs.join('\n').includes(value)).toBe(false);
  });
  it.each(['https://evil.example.test/app/', access.DEFAULT_APP_URL + '?x=1', access.DEFAULT_APP_URL + '#x', 'https://aimmo-api.shawez.workers.dev/other/', 'https://aimmo-api.shawez.workers.dev:443/app/', 'https://AIMMO-api.shawez.workers.dev/app/', 'https://aimmo-api.shawez.workers.dev/x/../app/'])('[R13] mauvaise origine ou forme URL ferme avant jeton et SQL', async (app) => {
    const t = fixture(); vi.mocked(randomBytes).mockClear();
    expect(await access.createAccess({ ...env, ACCES_APP: app }, t.runner)).toBe(false);
    expect(vi.mocked(randomBytes).mock.calls.length).toBe(0); expect(t.runner.d1.mock.calls.length).toBe(0);
  });
  it('[R13] sans destination chiffrée, aucun jeton ni SQL', async () => {
    const t = fixture(), { artifact: _omit, ...withoutArtifact } = t.runner; vi.mocked(randomBytes).mockClear();
    expect(await access.createAccess(env, withoutArtifact)).toBe(false);
    expect(vi.mocked(randomBytes).mock.calls.length).toBe(0); expect(t.runner.d1.mock.calls.length).toBe(0);
  });
  it('[R13] refus D1 ou refus d’artefact ne déclenchent jamais mail ou Summary', async () => {
    const t = fixture(); t.runner.d1.mockReturnValue({ ok: false });
    expect(await access.createAccess(env, t.runner)).toBe(false); expect(t.runner.artifact.mock.calls.length).toBe(0);
    t.runner.d1.mockReturnValue({ ok: true }); t.runner.artifact.mockReturnValue({ ok: false });
    expect(await access.createAccess(env, t.runner)).toBe(false);
    expect(t.runner.send.mock.calls.length).toBe(0); expect(t.runner.summary.mock.calls.length).toBe(0);
    t.runner.artifact.mockImplementation(() => { throw new Error('détail confidentiel inventé'); });
    expect(await access.createAccess(env, t.runner)).toBe(false);
    expect(t.outputs.join('\n').includes('détail confidentiel inventé')).toBe(false);
  });
  it.each([new Date(NaN), new Date('9999-12-31T12:00:00.000Z')])('[R13] horloge non recevable ferme avant jeton et SQL', async (date) => {
    const t = fixture(); t.runner.now.mockReturnValue(date); vi.mocked(randomBytes).mockClear();
    expect(await access.createAccess(env, t.runner)).toBe(false);
    expect(vi.mocked(randomBytes).mock.calls.length).toBe(0); expect(t.runner.d1.mock.calls.length).toBe(0);
  });
  it('[R13] un refus du chiffreur natif ne produit aucun SQL ni remise et ne divulgue pas son erreur', async () => {
    const t = fixture(); vi.mocked(publicEncrypt).mockImplementationOnce(() => { throw new Error('détail cryptographique inventé'); });
    expect(await access.createAccess(env, t.runner)).toBe(false);
    expect(t.runner.d1.mock.calls.length).toBe(0); expect(t.runner.artifact.mock.calls.length).toBe(0);
    expect(t.runner.send.mock.calls.length).toBe(0); expect(t.runner.summary.mock.calls.length).toBe(0);
    expect(t.outputs.join('\n').includes('détail cryptographique inventé')).toBe(false);
  });
  it('[R13] une exception D1 ferme la remise chiffrée sans exposer son détail', async () => {
    const t = fixture(); t.runner.d1.mockImplementation(() => { throw new Error('détail D1 inventé'); });
    expect(await access.createAccess(env, t.runner)).toBe(false);
    expect(t.runner.artifact.mock.calls.length).toBe(0); expect(t.runner.send.mock.calls.length).toBe(0);
    expect(t.outputs.join('\n').includes('détail D1 inventé')).toBe(false);
  });
  it('[R13] OAEP refuse autre clé ou métadonnées altérées et randomise le ciphertext', async () => {
    const a = await sealed(), b = await sealed();
    expect(a.value.ciphertextHex === b.value.ciphertextHex).toBe(false);
    for (const value of [{ ...a.value, origin: 'https://evil.example.test' }, { ...a.value, expiresAt: '2026-12-04T18:00:00.000Z' }, { ...a.value, ciphertextHex: '00'.repeat(384) }]) {
      let failed = false; try { decrypt(value); } catch { failed = true; } expect(failed).toBe(true);
    }
    let failed = false; try { decrypt(a.value, other.privateKey); } catch { failed = true; } expect(failed).toBe(true);
  });
  it('[R13] seul le fichier JSON canonique borné est écrit, sans écrasement', async () => {
    const t = await sealed(), path = join(mkdtempSync(join(tmpdir(), 'aimmo-cipher-')), 'only', 'invitation-chiffree.json');
    const writer = (access as unknown as { writeEncryptedArtifact(value: unknown, path: string): { ok: boolean } }).writeEncryptedArtifact;
    expect(typeof writer).toBe('function'); expect(writer(t.value, path)).toEqual({ ok: true });
    const bytes = readFileSync(path); expect(bytes.byteLength).toBeLessThanOrEqual(4096);
    expect(readdirSync(join(path, '..'))).toEqual(['invitation-chiffree.json']);
    expect(statSync(path).mode & 0o777).toBe(0o600); expect(writer(t.value, path)).toEqual({ ok: false });
    expect(writer({ ...t.value, privateKey: privateDer }, path + '.bad')).toEqual({ ok: false });
    for (const change of [
      { version: 2 }, { algorithm: 'RSA-SHA1' }, { origin: 'https://evil.example.test' },
      { recipientKeySha256: 'A'.repeat(64) }, { createdAt: '2026-12-02' },
      { expiresAt: '2026-12-04T18:00:00.000Z' }, { ciphertextHex: 'abc' },
      { ciphertextHex: 'ab'.repeat(1025) }, { ciphertextHex: String(t.value.ciphertextHex).toUpperCase() },
    ]) expect(writer({ ...t.value, ...change }, path + '.bad')).toEqual({ ok: false });
    expect(readdirSync(join(path, '..'))).toEqual(['invitation-chiffree.json']);
  });
  it('[R13] le préflight réel est sans effet et le workflow ne publie qu’un chemin exact après succès', () => {
    const preflight = (access as unknown as { preflightAccess(env: Record<string, string | undefined>): boolean }).preflightAccess;
    expect(typeof preflight).toBe('function'); vi.mocked(randomBytes).mockClear();
    expect(preflight(env)).toBe(true); expect(preflight({ ...env, ACCES_CLE_PUBLIQUE_SPKI: privateDer })).toBe(false);
    expect(vi.mocked(randomBytes).mock.calls.length).toBe(0);
    const yml = readFileSync(new URL('../../../.github/workflows/creer-acces.yml', import.meta.url), 'utf8');
    expect(yml.indexOf('Préflight de la remise')).toBeGreaterThan(-1);
    expect(yml.indexOf('Préflight de la remise')).toBeLessThan(yml.indexOf('Base D1 et migrations'));
    expect(yml).toContain('creer-acces.ts --preflight');
    const upload = yml.slice(yml.indexOf('- name: Artefact de remise chiffrée'));
    expect(upload).toContain("if: success() && inputs.remise == 'chiffre'");
    expect(upload).toContain('path: ${{ runner.temp }}/aimmo-invitation/invitation-chiffree.json');
    expect(upload).toContain('if-no-files-found: error'); expect(upload).toContain('include-hidden-files: false');
    expect(upload).toContain('retention-days: 1'); expect(upload).toContain('overwrite: false');
    expect(upload.includes('always()')).toBe(false); expect(upload.includes('*')).toBe(false);
    expect(yml.includes('${{ inputs.cle_publique_spki }}')).toBe(false);
  });
  it('[R13] la vraie CLI Node22 valide le SPKI public sans secret ni outil réseau', () => {
    const root = mkdtempSync(join(tmpdir(), 'aimmo-preflight-')), bin = join(root, 'bin'), event = join(root, 'event.json');
    mkdirSync(bin);
    // Sentinelles locales : même un mauvais branchement ne peut exécuter Wrangler ou GitHub.
    for (const command of ['npx', 'gh']) writeFileSync(join(bin, command), '#!/bin/sh\necho unexpected_effect >&2\nexit 77\n', { mode: 0o700 });
    writeFileSync(event, JSON.stringify({ inputs: { prenom: env.ACCES_PRENOM, nom: env.ACCES_NOM, cle_publique_spki: encoded } }), { mode: 0o600 });
    const result = spawnSync(process.execPath, ['--experimental-strip-types', fileURLToPath(new URL('../outils/creer-acces.ts', import.meta.url)), '--preflight'], {
      encoding: 'utf8', timeout: 15_000,
      env: { PATH: bin, GITHUB_EVENT_PATH: event, ACCES_REMISE: 'chiffre', ACCES_RESEAU: env.ACCES_RESEAU, ACCES_AGENT: env.ACCES_AGENT },
    });
    expect(result.status).toBe(0); expect(result.stdout.trim()).toBe('Préflight de remise terminé.');
    const output = result.stdout + result.stderr;
    expect(output.includes('unexpected_effect')).toBe(false); expect(output.includes(encoded)).toBe(false);
    expect(output.includes(env.ACCES_PRENOM)).toBe(false); expect(output.includes('invitation=')).toBe(false);
    expect(readdirSync(root).sort()).toEqual(['bin', 'event.json']);
  });
  it('[R13] la vraie CLI capture le stderr D1 chiffré sans réseau ni artefact de secours', () => {
    const root = mkdtempSync(join(tmpdir(), 'aimmo-transport-')), bin = join(root, 'bin'), event = join(root, 'event.json'), marker = join(root, 'called');
    mkdirSync(bin);
    writeFileSync(join(bin, 'npx'), '#!/bin/sh\n: > "$ACC01_TEST_MARKER"\necho transport_failure_invente >&2\nexit 77\n', { mode: 0o700 });
    writeFileSync(join(bin, 'gh'), '#!/bin/sh\nexit 78\n', { mode: 0o700 });
    writeFileSync(event, JSON.stringify({ inputs: { prenom: env.ACCES_PRENOM, nom: env.ACCES_NOM, cle_publique_spki: encoded } }), { mode: 0o600 });
    const result = spawnSync(process.execPath, ['--experimental-strip-types', fileURLToPath(new URL('../outils/creer-acces.ts', import.meta.url))], {
      encoding: 'utf8', timeout: 15_000,
      env: { PATH: bin, GITHUB_EVENT_PATH: event, ACCES_REMISE: 'chiffre', ACCES_RESEAU: env.ACCES_RESEAU, ACCES_AGENT: env.ACCES_AGENT, ACCES_ARTEFACT_PATH: join(root, 'artifact.json'), ACC01_TEST_MARKER: marker },
    });
    expect(result.status).toBe(1); expect(existsSync(marker)).toBe(true);
    expect((result.stdout + result.stderr).includes('transport_failure_invente')).toBe(false);
    expect((result.stdout + result.stderr).includes('invitation=')).toBe(false);
    expect(existsSync(join(root, 'artifact.json'))).toBe(false);
  });
});
