/** DS019a · des références de photos réelles, et des dérivés légers préparés sur l'appareil [R130]. */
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
  if (bytes.length < 12 || bytes.length > THUMBNAIL_MAX_BYTES || bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) return false;
  let sized = false;
  for (let i = 2; i < bytes.length;) {
    if (bytes[i++] !== 255) return false;
    while (bytes[i] === 255) i++;
    const marker = bytes[i++];
    if (marker === undefined) return false;
    if (marker === 217) return sized && i === bytes.length;
    // Le canvas de l'appareil ne garde aucune EXIF, IPTC, XMP, commentaire ni autre métadonnée privée.
    if ((marker >= 225 && marker <= 239) || marker === 254) return false;
    const length = (bytes[i]! << 8) | bytes[i + 1]!;
    if (length < 2 || i + length > bytes.length - 2) return false;
    if (marker === 192 || marker === 194) {
      if (length < 8) return false;
      const height = (bytes[i + 3]! << 8) | bytes[i + 4]!;
      const width = (bytes[i + 5]! << 8) | bytes[i + 6]!;
      if (sized || width < 1 || height < 1 || width > THUMBNAIL_MAX_SIDE || height > THUMBNAIL_MAX_SIDE) return false;
      sized = true;
    }
    i += length;
    if (marker === 218) {
      // Dans le flux compressé, FF00 est un octet échappé et FFD0–FFD7 un repère de reprise. Les autres
      // marqueurs reprennent les segments : les métadonnées ajoutées après le premier scan sont refusées aussi.
      while (i < bytes.length - 1) {
        if (bytes[i++] !== 255) continue;
        while (bytes[i] === 255) i++;
        const next = bytes[i];
        if (next === 0 || (next !== undefined && next >= 208 && next <= 215)) { i++; continue; }
        i--;
        break;
      }
    }
  }
  return false;
}

/** Une lecture bornée aussi à la sortie du stockage : jamais un original lourd en secours. */
export async function thumbnailBytes(body: ReadableStream | ArrayBuffer | string): Promise<Uint8Array | null> {
  const reader = new Response(body).body!.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > THUMBNAIL_MAX_BYTES) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.byteLength; }
  return thumbnailJpeg(bytes) ? bytes : null;
}
