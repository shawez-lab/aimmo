import { describe, expect, it } from 'vitest';
import { inspectPublicImage, PUBLIC_IMAGE_MAX_BYTES } from '../src/studio/images-publiques.ts';
import { publicPhotoFixture, jpegWithPrivateBlock, jpegPrivateSegment, pngWithPrivateBlock, pngChunk, webpWithPrivateBlock } from './photos-publiques-jeu.ts';

describe('DS019b1 · structures publiques sans métadonnées privées', () => {
  it('[R46, R130] accepte les trois dessins sûrs sans modifier un octet, leurs couleurs ou leurs dimensions', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp'] as const) {
      const bytes = publicPhotoFixture(type), before = bytes.slice();
      expect(inspectPublicImage(type, bytes), type).toEqual({ width: 16, height: 12 }); expect(bytes).toEqual(before);
    }
    expect(inspectPublicImage('text/html', publicPhotoFixture())).toBeNull();
    expect(inspectPublicImage('image/png', publicPhotoFixture())).toBeNull();
  });

  it('[R46] JPEG : EXIF/GPS, IPTC, XMP, ICC, commentaire et APP inconnu refusés avant et après le scan', () => {
    for (const marker of [225, 226, 227, 237, 239, 254]) for (const after of [false, true]) expect(inspectPublicImage('image/jpeg', jpegWithPrivateBlock(marker, after)), `${marker}/${after}`).toBeNull();
    // APP0 n'est pas un passe-droit : seul le JFIF technique fermé et sans miniature est admis.
    expect(inspectPublicImage('image/jpeg', jpegWithPrivateBlock(224))).toBeNull();
    const thumbnail = publicPhotoFixture(); thumbnail[19] = 1; expect(inspectPublicImage('image/jpeg', thumbnail)).toBeNull();
  });

  it('[R46] JPEG : aucun second fichier, octet après la fin, segment tronqué ou longueur qui dissimule un bloc', () => {
    const file = publicPhotoFixture();
    for (const bad of [file.subarray(0, file.length - 1), Uint8Array.from([...file, 1]), Uint8Array.from([...file, ...jpegPrivateSegment(225)]), Uint8Array.from([255, 216, 255, 217]), Uint8Array.from([255, 216, 255, 192, 0, 11, 8, 0, 12, 0, 16, 1, 1, 17, 0, 255, 217])]) expect(inspectPublicImage('image/jpeg', bad)).toBeNull();
    const length = file.slice(); length[4] = 255; length[5] = 255; expect(inspectPublicImage('image/jpeg', length)).toBeNull();
  });

  it('[R46] PNG : texte, EXIF, ICC, heure, chunk inconnu et données après IEND refusés même avec CRC valide', () => {
    for (const type of ['eXIf', 'tEXt', 'zTXt', 'iTXt', 'iCCP', 'tIME', 'prIv']) for (const after of [false, true]) expect(inspectPublicImage('image/png', pngWithPrivateBlock(type, after)), type).toBeNull();
    const file = publicPhotoFixture('image/png'); expect(inspectPublicImage('image/png', Uint8Array.from([...file, 0]))).toBeNull();
    const badCrc = file.slice(); badCrc[29] = badCrc[29]! ^ 1; expect(inspectPublicImage('image/png', badCrc)).toBeNull();
    const cut = file.subarray(0, file.length - 1); expect(inspectPublicImage('image/png', cut)).toBeNull();
  });

  it('[R46, R130] PNG : le repère sRGB fermé est conservé, sans ajouter de profil ou changer les pixels', () => {
    const file = publicPhotoFixture('image/png'), tag = pngChunk('sRGB', Uint8Array.of(0));
    const bytes = Uint8Array.from([...file.subarray(0, 33), ...tag, ...file.subarray(33)]);
    expect(inspectPublicImage('image/png', bytes)).toEqual({ width: 16, height: 12 });
  });

  it('[R46] WebP : EXIF, XMP, ICC et tout chunk libre refusés, avant ou après le flux image', () => {
    for (const type of ['EXIF', 'XMP ', 'ICCP', 'ZZZZ']) for (const first of [false, true]) expect(inspectPublicImage('image/webp', webpWithPrivateBlock(type, first)), type).toBeNull();
    const file = publicPhotoFixture('image/webp');
    for (const flag of [0x20, 0x08, 0x04, 0x02, 0x80, 0x01]) { const bytes = file.slice(); bytes[20] = flag; expect(inspectPublicImage('image/webp', bytes), String(flag)).toBeNull(); }
    expect(inspectPublicImage('image/webp', Uint8Array.from([...file, 0]))).toBeNull();
    expect(inspectPublicImage('image/webp', file.subarray(0, file.length - 1))).toBeNull();
  });

  it('[R46, R201] fichiers vides, tronqués, trop lourds ou dimensions non admises ferment sans secours', () => {
    expect(inspectPublicImage('image/jpeg', new Uint8Array())).toBeNull();
    expect(inspectPublicImage('image/jpeg', new Uint8Array(PUBLIC_IMAGE_MAX_BYTES + 1))).toBeNull();
    expect(inspectPublicImage('image/jpeg', publicPhotoFixture(), { maxSide: 15 })).toBeNull();
    expect(inspectPublicImage('image/jpeg', publicPhotoFixture(), { maxSide: 16 })).toEqual({ width: 16, height: 12 });
  });

  it('[R46] chaque troncature et des octets arbitraires sont refusés sans exception ni lecture hors borne', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp'] as const) {
      const file = publicPhotoFixture(type);
      for (let length = 0; length < file.length; length++) expect(inspectPublicImage(type, file.subarray(0, length))).toBeNull();
      let seed = 17;
      for (let length = 0; length < 512; length++) {
        const bytes = Uint8Array.from({ length }, () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed & 255; });
        expect(inspectPublicImage(type, bytes)).toBeNull();
      }
    }
  });
});
