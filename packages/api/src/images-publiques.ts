import { inspectPublicImage, PUBLIC_IMAGE_MAX_BYTES } from '../../core/src/studio/images-publiques.ts';

/** Lire et vérifier avant de rendre les mêmes octets ; jamais de transformation ni de fichier de secours [R46, R130]. */
export async function publicImageBytes(body: ReadableStream | ArrayBuffer | string, contentType: string, bounds: { maxBytes?: number; maxSide?: number } = {}): Promise<Uint8Array<ArrayBuffer> | null> {
  const max = Math.min(bounds.maxBytes ?? PUBLIC_IMAGE_MAX_BYTES, PUBLIC_IMAGE_MAX_BYTES);
  const reader = new Response(body).body!.getReader(), chunks: Uint8Array[] = [];
  let size = 0, expired = false;
  const timeout = setTimeout(() => { expired = true; void reader.cancel().catch(() => undefined); }, 5_000);
  try {
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > max) { void reader.cancel().catch(() => undefined); return null; }
      chunks.push(value);
    }
    if (expired) return null;
    const bytes = new Uint8Array(size); let at = 0;
    for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.byteLength; }
    return inspectPublicImage(contentType, bytes, bounds) ? bytes : null;
  } finally { clearTimeout(timeout); reader.releaseLock(); }
}
