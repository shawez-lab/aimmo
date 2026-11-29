import { afterAll, expect, it } from 'vitest';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import { coverPhoto, THUMBNAIL_MAX_BYTES, thumbnailKey, thumbnailJpeg } from '../src/vignettes.ts';
import { LOCAL_THUMBNAIL_JS } from '../app/vignette.ts';
import { publicPhotoFixture, jpegWithPrivateBlock } from '../../core/test/photos-publiques-jeu.ts';

// Dessin inventé ; dimensions de l'en-tête modifiées seulement pour les essais de limites, sans décodage serveur.
const jpeg = (width = 320, height = 240) => {
  const bytes = publicPhotoFixture();
  for (let i = 2; i < bytes.length;) {
    const marker = bytes[i + 1]!, length = (bytes[i + 2]! << 8) | bytes[i + 3]!;
    if (marker === 192) { bytes[i + 5] = height >> 8; bytes[i + 6] = height & 255; bytes[i + 7] = width >> 8; bytes[i + 8] = width & 255; break; }
    i += 2 + length;
  }
  return bytes;
};
const ref = 'biens/b1/00000001-0000-4000-8000-000000000000.jpg';
const media = (r = ref, overlay: unknown = null) => ({ kind: 'photo', ref: r, overlay });

it('[R46, R130] DS019a · couverture : la première photo réelle du bon bien, issue de la version publiée seulement', () => {
  expect(coverPhoto('b1', JSON.stringify({ state: 'en_vente', media: [media(ref, 'Aménagement virtuel'), media()] }))).toBe(ref);
  expect(coverPhoto('b1', JSON.stringify({ state: 'sous_offre', media: [media()] }))).toBe(ref);
  for (const value of [null, '{', '{}', JSON.stringify({ state: 'retiree', media: [media()] }), JSON.stringify({ state: 'vendu', media: [media()] }), JSON.stringify({ state: 'en_vente', media: [media('biens/b2/00000001-0000-4000-8000-000000000000.jpg')] }), JSON.stringify({ state: 'en_vente', media: [media('https://photo.example.test/a.jpg'), media(ref, 'Aménagement virtuel')] }), JSON.stringify({ state: 'en_vente', media: [{ kind: 'photo', ref }] })]) {
    expect(coverPhoto('b1', value), String(value)).toBeNull();
  }
  expect(thumbnailKey(ref)).toBe(`vignettes/${ref}`);
});

it('[R130, R201] DS019a · un dérivé JPEG borné, sans métadonnées privées ni modification du source', () => {
  expect(THUMBNAIL_MAX_BYTES).toBe(32768);
  expect(thumbnailJpeg(jpeg())).toBe(true);
  expect(thumbnailJpeg(jpeg(321))).toBe(false);
  expect(thumbnailJpeg(jpeg(0))).toBe(false);
  expect(thumbnailJpeg(jpeg(240, 321))).toBe(false);
  expect(thumbnailJpeg(new Uint8Array(32769))).toBe(false);
  expect(thumbnailJpeg(jpeg().subarray(0, 12))).toBe(false);
  const exif = Uint8Array.from([255, 216, 255, 225, 0, 4, 1, 2, ...jpeg().subarray(2)]);
  expect(thumbnailJpeg(exif)).toBe(false);
  const afterScan = jpegWithPrivateBlock(225, true);
  expect(thumbnailJpeg(afterScan)).toBe(false);
  expect(thumbnailJpeg(Uint8Array.from([...jpeg().subarray(0, -2), 255, 0, 7, 255, 217]))).toBe(true);
});

it('[R130, R201] DS019a · une image détaillée est réduite sur l’appareil jusqu’au budget, son fichier source reste intact', async () => {
  const sizes: [number, number][] = [];
  let closed = false, count = 0;
  const canvas = { width: 0, height: 0, getContext: () => ({ drawImage: () => sizes.push([canvas.width, canvas.height]) }), toBlob: (cb: (blob: { size: number; arrayBuffer(): Promise<ArrayBuffer> }) => void) => cb({ size: ++count < 3 ? 40000 : 12000, arrayBuffer: async () => jpeg().buffer }) };
  const source = { original: true };
  const result = await runInNewContext(`${LOCAL_THUMBNAIL_JS}\nsmallPhoto(source)`, { source, Blob, Uint8Array, el: () => canvas, createImageBitmap: async (file: unknown) => { expect(file).toBe(source); return { width: 1600, height: 1200, close: () => { closed = true; } }; } });
  expect(result.size).toBeLessThanOrEqual(32768);
  expect(sizes.every(([w, h]) => w <= 320 && h <= 320)).toBe(true);
  expect(sizes.at(-1)).toEqual([160, 120]);
  expect(closed).toBe(true);
  expect(source).toEqual({ original: true });
});

let browser: { newPage(): Promise<any>; close(): Promise<void> } | null = null;
try { browser = await createRequire(import.meta.url)('playwright').chromium.launch(); } catch { /* Même convention que les autres essais Chromium. */ }
afterAll(async () => { await browser?.close(); });
it.skipIf(browser === null)('[R130, R201] DS019a · Chromium produit réellement un JPEG léger sans métadonnées, admis par le contrôle du serveur', async () => {
  const page = await browser!.newPage();
  try {
    const made = await page.evaluate(async (source: string) => {
      const d = (globalThis as any).document, c = d.createElement('canvas'); c.width = 1600; c.height = 1200;
      const g = c.getContext('2d'); g.fillStyle = '#eee5d4'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#37545d'; g.fillRect(400, 200, 800, 500);
      const original = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
      const smallPhoto = new Function('el', source + '\nreturn smallPhoto;')((tag: string) => d.createElement(tag));
      const result = await smallPhoto(original);
      const image = await (globalThis as any).createImageBitmap(result);
      return { width: image.width, height: image.height, bytes: Array.from(new Uint8Array(await result.arrayBuffer())) };
    }, LOCAL_THUMBNAIL_JS);
    expect(made.width).toBe(320);
    expect(made.height).toBe(240);
    expect(made.bytes.length).toBeLessThanOrEqual(32768);
    expect(thumbnailJpeg(Uint8Array.from(made.bytes))).toBe(true);
  } finally { await page.close(); }
});
