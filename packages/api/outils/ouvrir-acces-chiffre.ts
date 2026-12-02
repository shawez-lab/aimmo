/** ACC02 · Local receiver. No invitation creation, SQL, mail, automatic URL opening or retries. */
import { constants, createHash, createPrivateKey, createPublicKey, generateKeyPairSync, privateDecrypt, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readFileSync, lstatSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isAbsolute } from 'node:path';
import type { Duplex } from 'node:stream';
import { ENCRYPTED_APP_URL, INVITATION_TTL_MS, invitationOaepLabel, prepareEncryptedRecipient, serializeEncryptedInvitation, type EncryptedInvitation, type EncryptedRecipient } from './acces-chiffre.ts';

const REPOSITORY = 'shawez-lab/aimmo';
const API = 'repos/' + REPOSITORY;
const WORKFLOW = '.github/workflows/creer-acces.yml';
const ORIGIN = 'https://aimmo-api.shawez.workers.dev';
const MAX_ZIP = 65536, MAX_FRAME = 16384;
const ERROR_CODES = new Set(['refused', 'exists', 'unavailable', 'protocol', 'timeout', 'cancelled']);
const refused = (): never => { throw new Error('access_reception_refused'); };
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return refused();
  return value as Record<string, unknown>;
};
function exact(value: Record<string, unknown>, fields: readonly string[]): void {
  if (Object.keys(value).length !== fields.length || fields.some(key => !Object.hasOwn(value, key))) refused();
}
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
const sha256 = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex');

export interface AccessReceipt {
  version: 1; repository: string; repositoryId: number; workflowId: number; workflowPath: string;
  workflowBlobSha: string; headSha: string; actorId: number; runId: number; attempt: number; artifactId: number;
  recipientSpki: string; recipientKeySha256: string; origin: string;
}
export interface PrivateContext { manualControlReturned: boolean; privateContextEstablished: boolean; deliveryProven: boolean; signal?: AbortSignal }
export interface PrivatePort { send(value: Record<string, unknown>): Promise<void>; read(): Promise<unknown>; close(): Promise<void> }
type Reader = (path: string, format: 'json' | 'zip') => Promise<unknown>;
interface CommonDependencies { channel: () => Promise<PrivatePort>; session?: () => string; log: (value: string) => void }
export interface ReceptionDependencies extends CommonDependencies { read: Reader; now?: () => Date }
export interface InitializationDependencies extends CommonDependencies { generate?: () => { pkcs8: Buffer; spki: string; fingerprint: string } }
interface Verified { receipt: AccessReceipt; recipient: EncryptedRecipient; envelope: EncryptedInvitation }

function validateReceipt(input: unknown): { receipt: AccessReceipt; recipient: EncryptedRecipient } {
  const value = object(input);
  exact(value, ['version', 'repository', 'repositoryId', 'workflowId', 'workflowPath', 'workflowBlobSha', 'headSha', 'actorId', 'runId', 'attempt', 'artifactId', 'recipientSpki', 'recipientKeySha256', 'origin']);
  if (value.version !== 1 || value.repository !== REPOSITORY || value.workflowPath !== WORKFLOW || value.origin !== ORIGIN
      || !['repositoryId', 'workflowId', 'actorId', 'runId', 'attempt', 'artifactId'].every(key => positive(value[key]))
      || typeof value.workflowBlobSha !== 'string' || !/^[0-9a-f]{40}$/.test(value.workflowBlobSha)
      || typeof value.headSha !== 'string' || !/^[0-9a-f]{40}$/.test(value.headSha)) return refused();
  const recipient = prepareEncryptedRecipient(value.recipientSpki, ENCRYPTED_APP_URL);
  if (value.recipientKeySha256 !== recipient.fingerprint) return refused();
  return { receipt: value as unknown as AccessReceipt, recipient };
}
function assertRun(input: unknown, receipt: AccessReceipt): void {
  const value = object(input), repository = object(value.repository), head = object(value.head_repository);
  if (value.id !== receipt.runId || value.workflow_id !== receipt.workflowId || value.event !== 'workflow_dispatch'
      || value.head_branch !== 'main' || value.head_sha !== receipt.headSha || value.run_attempt !== receipt.attempt
      || value.status !== 'completed' || value.conclusion !== 'success'
      || ![WORKFLOW, WORKFLOW + '@main', WORKFLOW + '@refs/heads/main'].includes(String(value.path))
      || repository.id !== receipt.repositoryId || repository.full_name !== REPOSITORY
      || head.id !== receipt.repositoryId || head.full_name !== REPOSITORY
      || object(value.actor).id !== receipt.actorId || object(value.triggering_actor).id !== receipt.actorId) refused();
}
function artifactIdentity(input: unknown, receipt: AccessReceipt, now: Date): string {
  const value = object(input), run = object(value.workflow_run), expires = Date.parse(String(value.expires_at));
  if (value.id !== receipt.artifactId || value.name !== `invitation-chiffree-${receipt.runId}-${receipt.attempt}`
      || value.expired !== false || !positive(value.size_in_bytes) || value.size_in_bytes > MAX_ZIP
      || typeof value.digest !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(value.digest)
      || !Number.isFinite(expires) || !Number.isFinite(now.getTime()) || expires <= now.getTime()
      || run.id !== receipt.runId || run.repository_id !== receipt.repositoryId || run.head_repository_id !== receipt.repositoryId
      || run.head_branch !== 'main' || run.head_sha !== receipt.headSha) return refused();
  return JSON.stringify([value.id, value.name, value.expired, value.size_in_bytes, value.digest, value.expires_at,
    run.id, run.repository_id, run.head_repository_id, run.head_branch, run.head_sha]);
}
function alive(context: PrivateContext): void {
  if (context.manualControlReturned !== true || context.privateContextEstablished !== true || context.deliveryProven !== true || context.signal?.aborted) refused();
}
function timeValid(value: EncryptedInvitation, now: Date): void {
  const created = Date.parse(value.createdAt), expires = Date.parse(value.expiresAt), current = now.getTime();
  if (!Number.isFinite(current) || expires - created !== INVITATION_TTL_MS || current < created || current >= expires) refused();
}
function validLink(value: unknown): value is string {
  return typeof value === 'string' && /^https:\/\/aimmo-api\.shawez\.workers\.dev\/app\/#invitation=[A-Za-z0-9_-]{43}$/.test(value) && Buffer.byteLength(value) <= 192;
}

export async function verifyInvitation(input: unknown, read: Reader, now: () => Date = () => new Date()): Promise<Verified> {
  try {
    const { receipt, recipient } = validateReceipt(input);
    const repository = object(await read(API, 'json'));
    if (repository.id !== receipt.repositoryId || repository.full_name !== REPOSITORY) return refused();
    const workflow = object(await read(`${API}/actions/workflows/${receipt.workflowId}`, 'json'));
    if (workflow.id !== receipt.workflowId || workflow.path !== WORKFLOW || workflow.state !== 'active') return refused();
    if (object(await read(`${API}/git/commits/${receipt.headSha}`, 'json')).sha !== receipt.headSha) return refused();
    const code = object(await read(`${API}/contents/${WORKFLOW}?ref=${receipt.headSha}`, 'json'));
    if (code.type !== 'file' || code.path !== WORKFLOW || code.sha !== receipt.workflowBlobSha) return refused();
    const runPath = `${API}/actions/runs/${receipt.runId}`, attemptPath = runPath + `/attempts/${receipt.attempt}`;
    assertRun(await read(runPath, 'json'), receipt); assertRun(await read(attemptPath, 'json'), receipt);
    const artifactPath = `${API}/actions/artifacts/${receipt.artifactId}`;
    const artifact = object(await read(artifactPath, 'json')), identity = artifactIdentity(artifact, receipt, now());
    const zip = await read(artifactPath + '/zip', 'zip');
    if (!Buffer.isBuffer(zip) || zip.length === 0 || zip.length > MAX_ZIP || zip.length !== artifact.size_in_bytes
        || 'sha256:' + sha256(zip) !== artifact.digest) return refused();
    const bytes = await extractInvitationZip(zip), text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const envelope = JSON.parse(text) as EncryptedInvitation;
    if (serializeEncryptedInvitation(envelope) !== text || envelope.recipientKeySha256 !== recipient.fingerprint
        || envelope.ciphertextHex.length !== recipient.bytes * 2) return refused();
    timeValid(envelope, now());
    assertRun(await read(runPath, 'json'), receipt); assertRun(await read(attemptPath, 'json'), receipt);
    if (artifactIdentity(await read(artifactPath, 'json'), receipt, now()) !== identity) return refused();
    return { receipt, recipient, envelope };
  } catch { return refused(); }
}

export interface RunLimits { maxBytes: number; timeoutMs: number; input?: Buffer; env?: NodeJS.ProcessEnv }
export type BoundedRunner = (command: string, args: string[], limits: RunLimits) => Promise<Buffer>;
/** Captures and bounds both streams; no arbitrary child diagnostic is ever forwarded. */
export const runBounded: BoundedRunner = (command, args, limits) => new Promise((resolve, reject) => {
  const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], env: limits.env ?? process.env, shell: false });
  const chunks: Buffer[] = []; let size = 0, errors = 0, failed = false;
  const fail = () => { failed = true; child.kill('SIGKILL'); };
  const timer = setTimeout(fail, limits.timeoutMs);
  child.stdout.on('data', (part: Buffer) => { size += part.length; if (size > limits.maxBytes) fail(); else chunks.push(part); });
  child.stderr.on('data', (part: Buffer) => { errors += part.length; if (errors > 4096) fail(); });
  child.on('error', () => { failed = true; });
  child.stdin.on('error', () => { failed = true; });
  child.on('close', code => { clearTimeout(timer); if (failed || code !== 0) reject(new Error('access_reception_refused')); else resolve(Buffer.concat(chunks)); });
  child.stdin.end(limits.input);
});

export function createGhReader(binary: string, run: BoundedRunner = runBounded): Reader {
  return async (path, format) => {
    try {
      const suffix = path.startsWith(API) ? path.slice(API.length) : 'invalid';
      if (!/^(?:|\/actions\/workflows\/[1-9][0-9]*|\/actions\/runs\/[1-9][0-9]*(?:\/attempts\/[1-9][0-9]*)?|\/actions\/artifacts\/[1-9][0-9]*(?:\/zip)?|\/git\/commits\/[0-9a-f]{40}|\/contents\/\.github\/workflows\/creer-acces\.yml\?ref=[0-9a-f]{40})$/.test(suffix)
          || (format === 'zip') !== path.endsWith('/zip')) return refused();
      const bytes = await run(binary, ['api', '--method', 'GET', path], { maxBytes: format === 'zip' ? MAX_ZIP : 262144, timeoutMs: 30000 });
      return format === 'zip' ? bytes : JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch { return refused(); }
  };
}
export async function extractInvitationZip(bytes: Buffer): Promise<Buffer> {
  try {
    if (bytes.length === 0 || bytes.length > MAX_ZIP) return refused();
    const script = fileURLToPath(new URL('./extraire-acces-chiffre.py', import.meta.url));
    return await runBounded('/usr/bin/python3', [script], { input: bytes, maxBytes: 4096, timeoutMs: 5000,
      env: { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C' } });
  } catch { return refused(); }
}

function base64(input: unknown, maxBytes: number): Buffer {
  if (typeof input !== 'string' || input.length === 0 || input.length > Math.ceil(maxBytes / 3) * 4
      || input.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(input)) return refused();
  const value = Buffer.from(input, 'base64');
  if (value.length > maxBytes || value.toString('base64') !== input) return refused();
  return value;
}
function typedFrame(input: unknown): Record<string, unknown> {
  const value = object(input);
  if (value.version !== 1 || typeof value.type !== 'string') return refused();
  if (value.type !== 'fixture' && (typeof value.session !== 'string' || !/^[0-9a-f]{32}$/.test(value.session))) return refused();
  const common = ['version', 'type', 'session'];
  switch (value.type) {
    case 'open': {
      const fields = [...common, 'operation', 'manualControlReturned', 'privateContextEstablished', 'deliveryProven'];
      if (value.operation === 'receive') fields.push('fingerprint', 'expiresAt');
      else if (value.operation !== 'initialize') return refused();
      exact(value, fields);
      if (value.manualControlReturned !== true || value.privateContextEstablished !== true || value.deliveryProven !== true) return refused();
      if (value.operation === 'receive' && (typeof value.fingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(value.fingerprint)
          || typeof value.expiresAt !== 'string' || value.expiresAt.length !== 24 || new Date(value.expiresAt).toISOString() !== value.expiresAt)) return refused();
      break;
    }
    case 'fixture': case 'store': {
      exact(value, value.type === 'fixture' ? ['version', 'type', 'pkcs8', 'spki', 'fingerprint'] : [...common, 'pkcs8', 'spki', 'fingerprint']);
      const key = base64(value.pkcs8, 8192); key.fill(0);
      if (prepareEncryptedRecipient(value.spki, ENCRYPTED_APP_URL).fingerprint !== value.fingerprint) return refused();
      break;
    }
    case 'key': { exact(value, [...common, 'pkcs8']); const key = base64(value.pkcs8, 8192); key.fill(0); break; }
    case 'display': exact(value, [...common, 'url']); if (!validLink(value.url)) return refused(); break;
    case 'error': exact(value, [...common, 'code']); if (typeof value.code !== 'string' || !ERROR_CODES.has(value.code)) return refused(); break;
    case 'absent': case 'stored': case 'shown': case 'closed': exact(value, common); break;
    default: return refused();
  }
  return value;
}
export function encodePrivateFrame(value: unknown): Buffer {
  try {
    const body = Buffer.from(JSON.stringify(typedFrame(value)), 'utf8');
    if (body.length === 0 || body.length > MAX_FRAME) return refused();
    const header = Buffer.alloc(4); header.writeUInt32BE(body.length);
    return Buffer.concat([header, body]);
  } catch { return refused(); }
}
export function decodePrivateFrame(bytes: Buffer): Record<string, unknown> {
  try {
    if (bytes.length < 4) return refused();
    const size = bytes.readUInt32BE(0);
    if (size === 0 || size > MAX_FRAME || bytes.length !== size + 4) return refused();
    return typedFrame(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(4))));
  } catch { return refused(); }
}

export function createNativeChannel(binary: string, options: { mode?: '--session' | '--proof-fd'; timeoutMs?: number } = {}): PrivatePort {
  if (!isAbsolute(binary)) return refused();
  const mode = options.mode ?? '--session', timeout = options.timeoutMs ?? 65000;
  if (!['--session', '--proof-fd'].includes(mode) || !Number.isInteger(timeout) || timeout < 1 || timeout > 65000) return refused();
  const child = spawn(binary, [mode], { shell: false, stdio: ['ignore', 'ignore', 'ignore', 'pipe'],
    env: { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C', ...(process.env.HOME ? { HOME: process.env.HOME } : {}) } });
  const stream = child.stdio[3] as Duplex;
  let pending = Buffer.alloc(0), closed = false, closeRequested = false, poisoned = false;
  const queue: Record<string, unknown>[] = [];
  let waiter: { resolve: (value: unknown) => void; reject: () => void } | undefined;
  const finish = () => { closed = true; waiter?.reject(); waiter = undefined; };
  const poison = () => { poisoned = true; pending.fill(0); pending = Buffer.alloc(0); queue.length = 0; finish(); };
  const closePromise = new Promise<void>(resolve => {
    child.once('close', code => { if (!closeRequested && (code !== 0 || pending.length)) poison(); else finish(); resolve(); });
  });
  child.on('error', poison); stream.on('error', poison);
  stream.on('end', () => { if (pending.length) poison(); else finish(); });
  stream.on('data', (chunk: Buffer) => {
    try {
      if (poisoned || pending.length + chunk.length > MAX_FRAME * 2 + 8) return poison();
      pending = Buffer.concat([pending, chunk]);
      while (pending.length >= 4) {
        const size = pending.readUInt32BE(0);
        if (size === 0 || size > MAX_FRAME) return poison();
        if (pending.length < size + 4) break;
        const consumed = pending.subarray(0, size + 4), value = decodePrivateFrame(consumed);
        pending = pending.subarray(size + 4); consumed.fill(0);
        if (waiter) { const current = waiter; waiter = undefined; current.resolve(value); }
        else { if (queue.length >= 4) return poison(); queue.push(value); }
      }
    } catch { poison(); }
  });
  return {
    async send(value) {
      if (closed || closeRequested || (mode === '--session' && value.type === 'fixture')) return refused();
      const frame = encodePrivateFrame(value);
      await new Promise<void>((resolve, reject) => stream.write(frame, error => { frame.fill(0); if (error) reject(new Error('access_reception_refused')); else resolve(); }));
    },
    async read() {
      if (poisoned) return refused();
      if (queue.length) return queue.shift();
      if (closed || closeRequested || waiter) return refused();
      const value = await new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => { waiter = undefined; reject(new Error('access_reception_refused')); }, timeout);
        waiter = { resolve: value => { clearTimeout(timer); resolve(value); }, reject: () => { clearTimeout(timer); reject(new Error('access_reception_refused')); } };
      });
      if (poisoned) return refused();
      return value;
    },
    async close() {
      if (closeRequested) return closePromise;
      closeRequested = true; finish(); pending.fill(0); pending = Buffer.alloc(0); queue.length = 0;
      stream.destroy(); child.kill('SIGTERM');
      const timer = setTimeout(() => child.kill('SIGKILL'), 2000);
      await closePromise; clearTimeout(timer);
    },
  };
}

function sessionId(deps: CommonDependencies): string {
  const session = deps.session?.() ?? randomBytes(16).toString('hex');
  if (!/^[0-9a-f]{32}$/.test(session)) return refused();
  return session;
}
function answer(input: unknown, session: string, type: string): Record<string, unknown> {
  const value = typedFrame(input);
  if (value.session !== session || value.type !== type) return refused();
  return value;
}
function openFrame(session: string, operation: 'receive' | 'initialize', context: PrivateContext): Record<string, unknown> {
  return { version: 1, type: 'open', operation, session, manualControlReturned: context.manualControlReturned,
    privateContextEstablished: context.privateContextEstablished, deliveryProven: context.deliveryProven };
}
function decrypt(verified: Verified, pkcs8: Buffer, now: Date): string {
  let clear: Buffer | undefined, canonical: Buffer | undefined;
  try {
    timeValid(verified.envelope, now);
    const key = createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' });
    canonical = key.export({ type: 'pkcs8', format: 'der' });
    if (!canonical.equals(pkcs8) || key.asymmetricKeyType !== 'rsa') return refused();
    const publicKey = createPublicKey(key).export({ type: 'spki', format: 'der' });
    if (sha256(publicKey) !== verified.recipient.fingerprint) return refused();
    clear = privateDecrypt({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256',
      oaepLabel: invitationOaepLabel(verified.envelope) }, Buffer.from(verified.envelope.ciphertextHex, 'hex'));
    if (clear.length > 192) return refused();
    const text = new TextDecoder('utf-8', { fatal: true }).decode(clear);
    if (!validLink(text)) return refused();
    return text;
  } catch { return refused(); }
  finally { pkcs8.fill(0); canonical?.fill(0); clear?.fill(0); }
}

/** All network calls finish before channel creation. Late/aborted private replies cannot draw. */
export async function receiveEncryptedInvitation(input: unknown, deps: ReceptionDependencies, context: PrivateContext): Promise<boolean> {
  let port: PrivatePort | undefined, closing: Promise<void> | undefined, closeFailed = false;
  const close = () => closing ??= (async () => { if (port) { try { await port.close(); } catch { closeFailed = true; } } })();
  const abort = () => { void close(); };
  try {
    alive(context);
    const now = deps.now ?? (() => new Date()), verified = await verifyInvitation(input, deps.read, now);
    alive(context); timeValid(verified.envelope, now());
    const session = sessionId(deps);
    port = await deps.channel();
    context.signal?.addEventListener('abort', abort, { once: true });
    alive(context);
    await port.send({ ...openFrame(session, 'receive', context), fingerprint: verified.recipient.fingerprint, expiresAt: verified.envelope.expiresAt });
    const message = answer(await port.read(), session, 'key');
    alive(context); timeValid(verified.envelope, now());
    const link = decrypt(verified, base64(message.pkcs8, 8192), now());
    alive(context); timeValid(verified.envelope, now());
    await port.send({ version: 1, type: 'display', session, url: link });
    answer(await port.read(), session, 'shown'); alive(context);
    answer(await port.read(), session, 'closed'); alive(context);
    return true; // Presentation closed; this does not assert activation or consumption.
  } catch { deps.log('Accès indisponible.'); return false; }
  finally {
    context.signal?.removeEventListener('abort', abort); await close();
    if (closeFailed) { deps.log('Accès indisponible.'); return false; }
  }
}

function generatedRecipient(): { pkcs8: Buffer; spki: string; fingerprint: string } {
  const pair = generateKeyPairSync('rsa', { modulusLength: 3072, publicExponent: 65537 });
  const publicKey = pair.publicKey.export({ type: 'spki', format: 'der' });
  return { pkcs8: pair.privateKey.export({ type: 'pkcs8', format: 'der' }), spki: publicKey.toString('base64'), fingerprint: sha256(publicKey) };
}
/** Already authorized operation, distinct from receiving; never overwrite or automatically initialize. */
export async function initializeEncryptedRecipient(deps: InitializationDependencies, context: PrivateContext): Promise<{ spki: string; recipientKeySha256: string } | null> {
  let port: PrivatePort | undefined, material: ReturnType<typeof generatedRecipient> | undefined, canonical: Buffer | undefined, closing: Promise<void> | undefined, closeFailed = false;
  const close = () => closing ??= (async () => { if (port) { try { await port.close(); } catch { closeFailed = true; } } })();
  const abort = () => { void close(); };
  try {
    alive(context); const session = sessionId(deps);
    port = await deps.channel(); context.signal?.addEventListener('abort', abort, { once: true }); alive(context);
    await port.send(openFrame(session, 'initialize', context));
    answer(await port.read(), session, 'absent'); alive(context); // Existing item refuses BEFORE generation.
    material = (deps.generate ?? generatedRecipient)();
    const recipient = prepareEncryptedRecipient(material.spki, ENCRYPTED_APP_URL);
    if (material.fingerprint !== recipient.fingerprint || !Buffer.isBuffer(material.pkcs8) || material.pkcs8.length > 8192) return refused();
    const key = createPrivateKey({ key: material.pkcs8, format: 'der', type: 'pkcs8' });
    canonical = key.export({ type: 'pkcs8', format: 'der' });
    if (!canonical.equals(material.pkcs8) || sha256(createPublicKey(key).export({ type: 'spki', format: 'der' })) !== material.fingerprint) return refused();
    alive(context);
    await port.send({ version: 1, type: 'store', session, pkcs8: material.pkcs8.toString('base64'), spki: material.spki, fingerprint: material.fingerprint });
    answer(await port.read(), session, 'stored'); alive(context);
    return { spki: material.spki, recipientKeySha256: material.fingerprint };
  } catch { deps.log('Accès indisponible.'); return null; }
  finally {
    material?.pkcs8.fill(0); canonical?.fill(0); context.signal?.removeEventListener('abort', abort); await close();
    if (closeFailed) { deps.log('Accès indisponible.'); return null; }
  }
}

export function checkedExecutable(path: string, expected: string): string {
  try {
    if (!isAbsolute(path) || !/^[0-9a-f]{64}$/.test(expected)) return refused();
    const info = lstatSync(path), uid = process.getuid?.();
    if (!info.isFile() || info.isSymbolicLink() || !(info.mode & 0o111) || info.size > 128 * 1024 * 1024
        || uid === undefined || ![0, uid].includes(info.uid) || sha256(readFileSync(path)) !== expected) return refused();
    return path;
  } catch { return refused(); }
}

async function main(): Promise<number> {
  try {
    const args = process.argv.slice(2), operation = args[0];
    const flags = new Set(['--controle-manuel-rendu', '--contexte-prive', '--remise-eprouvee']);
    const options = new Map<string, string>();
    for (let i = 1; i < args.length; i++) {
      const key = args[i]!;
      if (flags.has(key)) { if (options.has(key)) return refused(); options.set(key, 'true'); }
      else if (['--helper', '--sha-helper', '--intention', '--gh', '--sha-gh'].includes(key) && args[i + 1] && !args[i + 1]!.startsWith('--')) {
        if (options.has(key)) return refused(); options.set(key, args[++i]!);
      } else return refused();
    }
    const context: PrivateContext = { manualControlReturned: options.has('--controle-manuel-rendu'), privateContextEstablished: options.has('--contexte-prive'), deliveryProven: options.has('--remise-eprouvee') };
    alive(context); // Operational facts, not a new request for authorization.
    if (!['--recevoir', '--initialiser'].includes(operation ?? '')) return refused();
    const binary = options.get('--helper'), hash = options.get('--sha-helper');
    if (!binary || !isAbsolute(binary) || !hash || !/^[0-9a-f]{64}$/.test(hash)) return refused();
    checkedExecutable(binary, hash);
    const controller = new AbortController(); context.signal = controller.signal;
    const stop = () => controller.abort(); process.once('SIGINT', stop); process.once('SIGTERM', stop);
    try {
      const common = { channel: async () => createNativeChannel(binary), log: () => {} };
      if (operation === '--initialiser') {
        if (['--intention', '--gh', '--sha-gh'].some(key => options.has(key))) return refused();
        const recipient = await initializeEncryptedRecipient(common, context);
        if (!recipient) return refused();
        process.stdout.write(JSON.stringify(recipient) + '\n'); // Public SPKI and fingerprint only.
      } else {
        const intentPath = options.get('--intention'), gh = options.get('--gh'), ghHash = options.get('--sha-gh');
        if (!intentPath || !gh || !ghHash || !isAbsolute(intentPath)) return refused();
        checkedExecutable(gh, ghHash);
        const info = lstatSync(intentPath);
        if (!info.isFile() || info.isSymbolicLink() || info.size > 16384) return refused();
        const intent = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(intentPath)));
        if (!await receiveEncryptedInvitation(intent, { ...common, read: createGhReader(gh) }, context)) return refused();
        process.stdout.write('Affichage terminé.\n');
      }
      return 0;
    } finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); }
  } catch { process.stderr.write('Accès indisponible.\n'); return 1; }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === fileURLToPath(new URL(process.argv[1], 'file://' + process.cwd() + '/'))) {
  process.exitCode = await main();
}
