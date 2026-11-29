/** DS019a · des références de photos réelles, et des dérivés légers préparés sur l'appareil [R130]. */
import { inspectPublicImage } from '../../core/src/studio/images-publiques.ts';
import { publicImageBytes } from './images-publiques.ts';
export const PHOTO_REF = /^biens\/([A-Za-z0-9_-]{1,64})\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|jpeg|png|webp)$/;
export const THUMBNAIL_MAX_BYTES = 32_768;
export const THUMBNAIL_MAX_SIDE = 320;
export const thumbnailKey = (ref: string): string => `vignettes/${ref}`;

/** Le ref ne vient jamais d'une URL libre ni d'une fiche privée : uniquement de la dernière annonce publiée. */
export function coverPhoto(propertyId: string, payload: string | null): string | null {
  if (payload === null) return null;
  let value: unknown;
  try { value = JSON.parse(payload); } catch { return null; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const p = value as { state?: unknown; media?: unknown };
  if ((p.state !== 'en_vente' && p.state !== 'sous_offre') || !Array.isArray(p.media)) return null;
  for (const candidate of p.media) {
    if (!candidate || typeof candidate !== 'object') continue;
    const m = candidate as { kind?: unknown; ref?: unknown; overlay?: unknown };
    if (m.kind === 'photo' && m.overlay === null && typeof m.ref === 'string' && PHOTO_REF.exec(m.ref)?.[1] === propertyId) return m.ref;
  }
  return null;
}

/** Quelques en-têtes seulement : aucune image n'est décodée ou transformée sur le serveur [R130]. */
export function thumbnailJpeg(bytes: Uint8Array): boolean {
  return inspectPublicImage('image/jpeg', bytes, { maxBytes: THUMBNAIL_MAX_BYTES, maxSide: THUMBNAIL_MAX_SIDE }) !== null;
}

/** Une lecture bornée aussi à la sortie du stockage : jamais un original lourd en secours. */
export async function thumbnailBytes(body: ReadableStream | ArrayBuffer | string): Promise<Uint8Array<ArrayBuffer> | null> {
  return publicImageBytes(body, 'image/jpeg', { maxBytes: THUMBNAIL_MAX_BYTES, maxSide: THUMBNAIL_MAX_SIDE });
}
