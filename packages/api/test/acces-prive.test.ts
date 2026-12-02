import { afterAll, describe, expect, it } from 'vitest';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Duplex } from 'node:stream';
import { createNativeChannel } from '../outils/ouvrir-acces-chiffre.ts';

const required = process.env.ACC02_REQUIRE_NATIVE === 'true';
if (required && process.platform !== 'darwin') throw new Error('ACC02 exige sa preuve native macOS.');
const native = process.platform === 'darwin' ? describe : describe.skip;
const root = mkdtempSync(join(tmpdir(), 'aimmo-native-proof-'));
const binary = join(root, 'acces-prive');
const source = fileURLToPath(new URL('../outils/acces-prive.swift', import.meta.url));
const session = 'a'.repeat(32);
const pair = generateKeyPairSync('rsa', { modulusLength: 3072 });
const pkcs8 = pair.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');
const spki = pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const fingerprint = createHash('sha256').update(Buffer.from(spki, 'base64')).digest('hex');
const fixture = { version: 1, type: 'fixture', pkcs8, spki, fingerprint };
const link = 'https://aimmo-api.shawez.workers.dev/app/#invitation=' + 'x'.repeat(43);
let compiled = false;
const children: ChildProcess[] = [];

function compile() {
  if (compiled) return;
  const result = spawnSync('/usr/bin/swiftc', ['-O', '-framework', 'AppKit', '-framework', 'CoreImage', '-framework', 'Vision', '-framework', 'Security', '-framework', 'CryptoKit', '-framework', 'LocalAuthentication', source, '-o', binary], { encoding: 'utf8', timeout: 120_000 });
  if (result.status !== 0 || !existsSync(binary)) throw new Error('Compilation de la preuve native refusée.');
  compiled = true;
}
function proof(mode: string, ...args: string[]) {
  compile();
  const result = spawnSync(binary, [mode, ...args], { timeout: 20_000,
    stdio: ['ignore', 'pipe', 'pipe', 'pipe'], maxBuffer: 16_384, env: { PATH: '/usr/bin:/bin' } });
  expect(result.status).toBe(0);
  const output = String(result.stdout || '') + String(result.stderr || '');
  expect(Buffer.byteLength(output)).toBeLessThanOrEqual(8192);
  expect([pkcs8, spki, link, 'invitation=', Buffer.from('invented private bytes').toString('base64'), Buffer.from('invented public bytes').toString('base64')].some((value) => output.includes(value))).toBe(false);
  const bytes = Buffer.from(result.output[3] || []);
  expect(bytes.length).toBeGreaterThan(4);
  const length = bytes.readUInt32BE(0);
  expect(length).toBeGreaterThan(0); expect(length).toBeLessThanOrEqual(4096);
  expect(bytes.length).toBe(length + 4);
  let value: Record<string, unknown>;
  try { value = JSON.parse(bytes.subarray(4).toString('utf8')) as Record<string, unknown>; }
  catch { throw new Error('Preuve native refusée.'); }
  expect(Object.values(value).every((item) => item === true)).toBe(true);
  return value;
}
function frame(value: unknown) {
  const bytes = Buffer.from(JSON.stringify(value));
  const header = Buffer.alloc(4); header.writeUInt32BE(bytes.length);
  return Buffer.concat([header, bytes]);
}
function open(operation = 'receive') {
  return { version: 1, type: 'open', operation, session, manualControlReturned: true, privateContextEstablished: true, deliveryProven: true,
    ...(operation === 'receive' ? { fingerprint, expiresAt: new Date(Date.now() + 60_000).toISOString() } : {}) };
}
function connect(mode = '--proof-fd') {
  compile();
  const child = spawn(binary, [mode], { stdio: ['ignore', 'pipe', 'pipe', 'pipe'], env: { PATH: '/usr/bin:/bin' } }); children.push(child);
  const channel = child.stdio[3] as Duplex;
  const output: Buffer[] = [], errors: Buffer[] = [];
  child.stdout!.on('data', (b: Buffer) => output.push(b)); child.stderr!.on('data', (b: Buffer) => errors.push(b));
  let pending = Buffer.alloc(0);
  const messages: unknown[] = [];
  const waiting: Array<(value: any) => void> = [];
  channel.on('data', (b: Buffer) => {
    pending = Buffer.concat([pending, b]);
    while (pending.length >= 4 && pending.length >= 4 + pending.readUInt32BE(0)) {
      const length = pending.readUInt32BE(0); const body = pending.subarray(4, 4 + length); pending = pending.subarray(4 + length);
      const value = JSON.parse(body.toString('utf8')); const next = waiting.shift(); if (next) next(value); else messages.push(value);
    }
  });
  channel.on('error', () => undefined);
  const done = new Promise<number | null>((resolve) => child.once('close', resolve));
  return {
    child, channel, done,
    send(value: unknown) { channel.write(frame(value)); },
    next(): Promise<any> { if (messages.length) return Promise.resolve(messages.shift()); return new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('Réponse native absente.')), 8000); waiting.push((value) => { clearTimeout(timer); resolve(value); }); }); },
    clean() { const text = Buffer.concat([...output, ...errors]).toString('utf8'); expect(text.includes(pkcs8) || text.includes(link) || text.includes('invitation=')).toBe(false); },
  };
}

afterAll(() => { for (const child of children) if (child.exitCode === null) child.kill('SIGKILL'); rmSync(root, { recursive: true, force: true }); });

native('ACC02 · coffre double et remise native privée sans fenêtre', () => {
  it('[R13] compile et exécute CoreImage et Vision en mémoire, avec seules preuves booléennes', () => {
    const result = proof('--proof');
    expect(Object.keys(result).sort()).toEqual(['framesClosed', 'lifecycleClosed', 'noWindow', 'qrRoundTrip', 'realVaultUntouched', 'vaultDouble']);
  }, 120_000);

  for (const scenario of ['idle-60', 'shown-60', 'expires-pending', 'expires-shown', 'clock-jump', 'clock-jump-shown',
    'locked-pending', 'locked-shown', 'sleep-pending', 'sleep-shown', 'inactive-pending', 'inactive-shown',
    'session-inactive-pending', 'session-inactive-shown', 'window-closed-pending', 'window-closed-shown',
    'controller-lost-pending', 'controller-lost-shown', 'cancel-pending', 'cancel-shown', 'terminate-pending', 'terminate-shown']) {
    it('[R13] le contrôleur commun ferme '+scenario+' et refuse toutes les réponses tardives sans fenêtre ni coffre', () => {
      const result = proof('--proof-lifecycle', scenario);
      expect(Object.keys(result).sort()).toEqual(['checksPassed', 'noWindow', 'realVaultUntouched']);
    }, 120_000);
  }

  it('[R13] le vrai fd3 reçoit une clé inventée puis montre et ferme seulement la même session', async () => {
    const p = connect(); p.send(fixture); p.send(open());
    const key = await p.next(); expect(key.type === 'key' && key.session === session && key.pkcs8 === pkcs8).toBe(true);
    p.send({ version: 1, type: 'display', session, url: link });
    expect(await p.next()).toEqual({ version: 1, type: 'shown', session });
    expect(await p.next()).toEqual({ version: 1, type: 'closed', session });
    expect(await p.done).toBe(0); p.clean();
  });

  it('[R13] le codec et canal du récepteur Node dialoguent avec le vrai host Swift sans fenêtre', async () => {
    compile();
    const channel = createNativeChannel(binary, { mode: '--proof-fd', timeoutMs: 8000 });
    try {
      await channel.send(fixture); await channel.send(open());
      const key = await channel.read() as Record<string, unknown>;
      expect(key.type === 'key' && key.session === session && key.pkcs8 === pkcs8).toBe(true);
      await channel.send({ version: 1, type: 'display', session, url: link });
      const shown = await channel.read() as Record<string, unknown>, closed = await channel.read() as Record<string, unknown>;
      expect(shown.type === 'shown' && shown.session === session && closed.type === 'closed' && closed.session === session).toBe(true);
    } finally { await channel.close(); }
  });

  it('[R13] initialise seulement un coffre double absent, sans remplacement', async () => {
    const p = connect(); p.send(open('initialize'));
    expect(await p.next()).toEqual({ version: 1, type: 'absent', session });
    p.send({ version: 1, type: 'store', session, pkcs8, spki, fingerprint });
    expect(await p.next()).toEqual({ version: 1, type: 'stored', session });
    expect(await p.done).toBe(0); p.clean();
  });

  it('[R13] un item existant refuse toute nouvelle initialisation', async () => {
    const p = connect(); p.send(fixture); p.send(open('initialize'));
    expect(await p.next()).toEqual({ version: 1, type: 'error', session, code: 'exists' });
    expect(await p.done).not.toBe(0); p.clean();
  });

  for (const field of ['manualControlReturned', 'privateContextEstablished', 'deliveryProven']) {
    for (const value of [false, undefined, 1, 'true']) it('[R13] ferme le contexte '+field+' ambigu avant coffre ou UI réels', async () => {
      const p = connect('--session'); const message = { ...open(), [field]: value }; p.send(message);
      expect(await p.next()).toEqual({ version: 1, type: 'error', session, code: 'refused' });
      expect(await p.done).not.toBe(0); p.clean();
    });
  }

  it('[R13] le préambule de preuve est refusé en mode réel avant tout effet', async () => {
    const p = connect('--session'); p.send(fixture);
    expect(await p.done).not.toBe(0); p.clean();
  });

  for (const change of [{ session: 'b'.repeat(32) }, { url: 'https://evil.example.test/app/#invitation=' + 'x'.repeat(43) }, { extra: 'unexpected' }]) {
    it('[R13] une réponse tardive, un autre lien ou un champ inconnu ne montre rien', async () => {
      const p = connect(); p.send(fixture); p.send(open()); await p.next();
      p.send({ version: 1, type: 'display', session, url: link, ...change });
      const message = await p.next(); expect(message.type === 'error' && message.code === 'protocol').toBe(true);
      expect(await p.done).not.toBe(0); p.clean();
    });
  }

  it('[R13] une empreinte de stockage incorrecte ferme sans écrire un item', async () => {
    const p = connect(); p.send(open('initialize')); await p.next();
    p.send({ version: 1, type: 'store', session, pkcs8, spki, fingerprint: '0'.repeat(64) });
    const result = await p.next(); expect(result.type === 'error' && result.code === 'protocol').toBe(true);
    expect(await p.done).not.toBe(0); p.clean();
  });

  it('[R13] une frame hors borne ferme avant un corps ou une clé', async () => {
    const p = connect(); const header = Buffer.alloc(4); header.writeUInt32BE(16_385); p.channel.write(header);
    expect(await p.done).not.toBe(0); p.clean();
  });

  it('[R13] un contrôleur parti pendant une frame ne laisse aucun affichage', async () => {
    const p = connect(); p.channel.end(Buffer.from([0, 0]));
    expect(await p.done).not.toBe(0); p.clean();
  });

  it('[R13] une frame muette expire sans coffre ni fenêtre', async () => {
    const p = connect(); expect(await p.done).not.toBe(0); p.clean();
  }, 10_000);

  it('[R13] le workflow impose la preuve macOS sans secret ni upload', () => {
    const yml = readFileSync(new URL('../../../.github/workflows/acces-local.yml', import.meta.url), 'utf8');
    expect(yml).toContain('runs-on: macos-latest'); expect(yml).toContain('node-version-file: .nvmrc');
    expect(yml).toContain('ACC02_REQUIRE_NATIVE:'); expect(yml).toContain('packages/api/test/acces-prive.test.ts');
    expect(yml).not.toMatch(/secrets\.|upload-artifact|workflow_dispatch|gh api/);
  });
});
