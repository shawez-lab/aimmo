import { expect, it, vi } from 'vitest';
import { publicImageBytes } from '../src/images-publiques.ts';
import { publicPhotoFixture, jpegWithPrivateBlock, pngWithPrivateBlock, webpWithPrivateBlock } from '../../core/test/photos-publiques-jeu.ts';

it('[R46, R130] DS019b1 · le lecteur garde les octets sûrs et refuse les métadonnées des trois formats', async () => {
  for (const type of ['image/jpeg', 'image/png', 'image/webp'] as const) {
    const bytes = publicPhotoFixture(type); expect(await publicImageBytes(bytes.buffer, type)).toEqual(bytes);
  }
  for (const [type, bytes] of [['image/jpeg', jpegWithPrivateBlock()], ['image/png', pngWithPrivateBlock()], ['image/webp', webpWithPrivateBlock()]] as const) expect(await publicImageBytes(bytes.buffer, type)).toBeNull();
  expect(await publicImageBytes('une fausse photo inventee', 'image/jpeg')).toBeNull();
});

it('[R46, R201] DS019b1 · corps trop lourd interrompu sans lecture de secours, même sans taille annoncée', async () => {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new Uint8Array(51)); c.enqueue(new Uint8Array(50)); }, cancel() { cancelled = true; } });
  expect(await publicImageBytes(body, 'image/jpeg', { maxBytes: 100 })).toBeNull(); expect(cancelled).toBe(true);
});

it('[R46, R201] DS019b1 · une annulation non confirmée par le stockage ne retient pas la réponse', async () => {
  vi.useFakeTimers();
  try {
    const body = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new Uint8Array(101)); }, cancel() { return new Promise<void>(() => undefined); } });
    const result = Promise.race([publicImageBytes(body, 'image/jpeg', { maxBytes: 100 }), new Promise<string>((resolve) => setTimeout(() => resolve('bloquee'), 6_000))]);
    await vi.advanceTimersByTimeAsync(6_000); expect(await result).toBeNull();
  } finally { vi.useRealTimers(); }
});

it('[R46] DS019b1 · une panne remonte au journal de la route, un corps bloqué est interrompu', async () => {
  const broken = new ReadableStream<Uint8Array>({ start(controller) { controller.error(new Error('panne inventee')); } });
  await expect(publicImageBytes(broken, 'image/jpeg')).rejects.toThrow('panne inventee');
  vi.useFakeTimers();
  try {
    let cancelled = false; const body = new ReadableStream<Uint8Array>({ cancel() { cancelled = true; } });
    const result = publicImageBytes(body, 'image/jpeg'); await vi.advanceTimersByTimeAsync(5_000);
    expect(await result).toBeNull(); expect(cancelled).toBe(true);
  } finally { vi.useRealTimers(); }
});
