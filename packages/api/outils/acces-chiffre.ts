/** ACC01 · Node uniquement. Pas de clé privée, de déchiffreur ou de remise locale dans ce lot. */
import { constants, createHash, createPublicKey, publicEncrypt, type KeyObject } from 'node:crypto';

export const ENCRYPTED_APP_URL = 'https://aimmo-api.shawez.workers.dev/app/';
export const INVITATION_TTL_MS = 24 * 60 * 60 * 1000;
export const ENVELOPE_MAX_BYTES = 4096;
const ORIGIN = new URL(ENCRYPTED_APP_URL).origin;
const ALGORITHM = 'RSA-OAEP-SHA256';
const FIELDS = ['version', 'algorithm', 'recipientKeySha256', 'origin', 'createdAt', 'expiresAt', 'ciphertextHex'];
const refused = (): never => { throw new Error('encrypted_delivery_refused'); };

export interface EncryptedRecipient { key: KeyObject; fingerprint: string; bytes: number }
export interface EncryptedInvitation {
  version: 1;
  algorithm: 'RSA-OAEP-SHA256';
  recipientKeySha256: string;
  origin: string;
  createdAt: string;
  expiresAt: string;
  ciphertextHex: string;
}

/** Les deux échéances sont validées avant tout jeton, puis réutilisées pour le même TTL SQL. */
export function encryptedInvitationDates(now: Date): { createdAt: string; expiresAt: string } {
  try {
    const createdAt = now.toISOString(), expiresAt = new Date(now.getTime() + INVITATION_TTL_MS).toISOString();
    if (createdAt.length !== 24 || expiresAt.length !== 24) return refused();
    return { createdAt, expiresAt };
  } catch { return refused(); }
}

/** Une entrée privée ne peut jamais être convertie silencieusement en clé publique. */
export function prepareEncryptedRecipient(input: unknown, appUrl: string): EncryptedRecipient {
  try {
    if (appUrl !== ENCRYPTED_APP_URL) return refused();
    if (typeof input !== 'string' || input.length === 0 || input.length > 2732 || input.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(input)) return refused();
    const bytes = Buffer.from(input, 'base64');
    if (bytes.length > 2048 || bytes.toString('base64') !== input) return refused();
    const key = createPublicKey({ key: bytes, format: 'der', type: 'spki' });
    if (key.type !== 'public' || key.asymmetricKeyType !== 'rsa') return refused();
    const bits = key.asymmetricKeyDetails?.modulusLength;
    if (!Number.isInteger(bits) || bits! < 3072 || bits! > 8192 || key.asymmetricKeyDetails?.publicExponent !== 65537n) return refused();
    const canonical = key.export({ type: 'spki', format: 'der' });
    if (!canonical.equals(bytes)) return refused();
    const size = Math.ceil(bits! / 8);
    const length = Buffer.byteLength(ENCRYPTED_APP_URL + '#invitation=' + 'A'.repeat(43));
    if (length > 192 || length > size - 2 * 32 - 2) return refused();
    return { key, fingerprint: createHash('sha256').update(canonical).digest('hex'), bytes: size };
  } catch { return refused(); }
}

/** Convention applicative versionnée pour le label OAEP ; aucune primitive cryptographique maison. */
export function invitationOaepLabel(value: Pick<EncryptedInvitation, 'recipientKeySha256' | 'origin' | 'createdAt' | 'expiresAt'>): Buffer {
  return Buffer.from(JSON.stringify(['AIMMO-ACC01', 1, ALGORITHM, value.recipientKeySha256, value.origin, value.createdAt, value.expiresAt]), 'utf8');
}

/** Validation du seul format public. Elle ne prouve ni la provenance ni la validité temporelle à la réception. */
export function serializeEncryptedInvitation(input: unknown): string {
  try {
    if (input === null || typeof input !== 'object' || Object.getPrototypeOf(input) !== Object.prototype) return refused();
    const value = input as Record<string, unknown>;
    if (Object.keys(value).length !== FIELDS.length || FIELDS.some((field) => !Object.hasOwn(value, field))) return refused();
    if (value.version !== 1 || value.algorithm !== ALGORITHM || value.origin !== ORIGIN) return refused();
    if (typeof value.recipientKeySha256 !== 'string' || !/^[0-9a-f]{64}$/.test(value.recipientKeySha256)) return refused();
    if (typeof value.createdAt !== 'string' || value.createdAt.length !== 24 || typeof value.expiresAt !== 'string' || value.expiresAt.length !== 24) return refused();
    const created = new Date(value.createdAt), expires = new Date(value.expiresAt);
    if (created.toISOString() !== value.createdAt || expires.toISOString() !== value.expiresAt || expires.getTime() - created.getTime() !== INVITATION_TTL_MS) return refused();
    if (typeof value.ciphertextHex !== 'string' || value.ciphertextHex.length < 768 || value.ciphertextHex.length > 2048 || value.ciphertextHex.length % 2 !== 0 || !/^[0-9a-f]+$/.test(value.ciphertextHex)) return refused();
    const ordered = Object.fromEntries(FIELDS.map((field) => [field, value[field]]));
    const json = JSON.stringify(ordered) + '\n';
    if (Buffer.byteLength(json) > ENVELOPE_MAX_BYTES) return refused();
    return json;
  } catch { return refused(); }
}

export function encryptInvitation(recipient: EncryptedRecipient, link: string, now: Date): EncryptedInvitation {
  try {
    const url = new URL(link);
    if (url.origin + url.pathname !== ENCRYPTED_APP_URL || url.search || url.username || url.password || !/^#invitation=[A-Za-z0-9_-]{43}$/.test(url.hash) || url.href !== link || Buffer.byteLength(link) > 192) return refused();
    const metadata = { recipientKeySha256: recipient.fingerprint, origin: ORIGIN, ...encryptedInvitationDates(now) };
    const ciphertext = publicEncrypt({ key: recipient.key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256', oaepLabel: invitationOaepLabel(metadata) }, Buffer.from(link, 'utf8'));
    if (ciphertext.length !== recipient.bytes) return refused();
    const envelope: EncryptedInvitation = { version: 1, algorithm: ALGORITHM, ...metadata, ciphertextHex: ciphertext.toString('hex') };
    serializeEncryptedInvitation(envelope);
    return envelope;
  } catch { return refused(); }
}
