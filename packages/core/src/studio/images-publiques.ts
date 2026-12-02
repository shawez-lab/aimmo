/** DS019b1 · inspection de conteneur seulement : aucun décodage, retrait de bloc ou réencodage sur le serveur [R130]. */
export const PUBLIC_IMAGE_MAX_BYTES = 20 * 1024 * 1024;
export interface PublicImageSize { width: number; height: number }
interface Bounds { maxSide?: number; maxBytes?: number }
const ascii = (bytes: Uint8Array, offset: number, length: number): string => String.fromCharCode(...bytes.subarray(offset, offset + length));
const be16 = (b: Uint8Array, i: number): number => (b[i]! << 8) | b[i + 1]!;
const be32 = (b: Uint8Array, i: number): number => ((b[i]! * 0x1000000) + (b[i + 1]! << 16) + (b[i + 2]! << 8) + b[i + 3]!) >>> 0;
const le32 = (b: Uint8Array, i: number): number => ((b[i + 3]! * 0x1000000) + (b[i + 2]! << 16) + (b[i + 1]! << 8) + b[i]!) >>> 0;
const le24 = (b: Uint8Array, i: number): number => b[i]! + (b[i + 1]! << 8) + (b[i + 2]! << 16);

function jpeg(bytes: Uint8Array): PublicImageSize | null {
  if (bytes.length < 12 || bytes[0] !== 255 || bytes[1] !== 216) return null;
  let frame: PublicImageSize | null = null, components: number[] = [], scans = 0, quant = false, huffman = false, jfif = false;
  for (let i = 2; i < bytes.length;) {
    if (bytes[i++] !== 255) return null;
    while (bytes[i] === 255) i++;
    const marker = bytes[i++];
    if (marker === 217) return i === bytes.length && frame && scans > 0 && quant && huffman ? frame : null;
    if (marker === undefined || ![224, 192, 194, 196, 219, 221, 218].includes(marker) || i + 2 > bytes.length) return null;
    const length = be16(bytes, i), start = i + 2, end = i + length;
    if (length < 2 || end > bytes.length - 2) return null;
    if (marker === 224) {
      // JFIF fermé : pas de JFXX, miniature incorporée ou texte libre caché dans APP0.
      if (jfif || frame || scans || length !== 16 || ascii(bytes, start, 5) !== 'JFIF\0' || bytes[start + 5] !== 1 || bytes[start + 6]! > 2 || bytes[start + 7]! > 2 || !be16(bytes, start + 8) || !be16(bytes, start + 10) || bytes[start + 12] !== 0 || bytes[start + 13] !== 0) return null;
      jfif = true;
    } else if (marker === 192 || marker === 194) {
      const count = bytes[i + 7]!;
      if (frame || scans || length !== 8 + 3 * count || ![1, 3].includes(count) || bytes[i + 2] !== 8) return null;
      frame = { height: be16(bytes, i + 3), width: be16(bytes, i + 5) }; components = [];
      if (!frame.width || !frame.height) return null;
      for (let at = i + 8; at < end; at += 3) {
        const id = bytes[at]!, sampling = bytes[at + 1]!;
        if (components.includes(id) || (sampling >> 4) < 1 || (sampling >> 4) > 4 || (sampling & 15) < 1 || (sampling & 15) > 4 || bytes[at + 2]! > 3) return null;
        components.push(id);
      }
    } else if (marker === 219) {
      let at = start;
      while (at < end) { const spec = bytes[at++]!; if ((spec >> 4) > 1 || (spec & 15) > 3) return null; at += 64 * ((spec >> 4) + 1); }
      if (at !== end || at === start) return null; quant = true;
    } else if (marker === 196) {
      let at = start;
      while (at < end) {
        const spec = bytes[at++]!; if ((spec >> 4) > 1 || (spec & 15) > 3 || at + 16 > end) return null;
        let count = 0; for (let n = 0; n < 16; n++) count += bytes[at++]!;
        if (count > 256 || count === 0) return null; at += count;
      }
      if (at !== end || at === start) return null; huffman = true;
    } else if (marker === 221) {
      if (length !== 4) return null;
    } else {
      const count = bytes[start]!;
      if (!frame || !quant || !huffman || count < 1 || count > components.length || length !== 6 + 2 * count) return null;
      const seen = new Set<number>();
      for (let at = start + 1; at < start + 1 + 2 * count; at += 2) {
        const id = bytes[at]!, tables = bytes[at + 1]!;
        if (!components.includes(id) || seen.has(id) || (tables >> 4) > 3 || (tables & 15) > 3) return null; seen.add(id);
      }
      if (bytes[end - 3]! > bytes[end - 2]! || bytes[end - 2]! > 63 || (bytes[end - 1]! >> 4) > 13 || (bytes[end - 1]! & 15) > 13) return null;
      scans++;
    }
    i = end;
    if (marker === 218) {
      let encoded = false;
      while (i < bytes.length - 1) {
        if (bytes[i] !== 255) { encoded = true; i++; continue; }
        const at = i; while (bytes[i] === 255) i++;
        const next = bytes[i];
        if (next === 0 || (next !== undefined && next >= 208 && next <= 215)) { encoded = true; i++; continue; }
        i = at; break;
      }
      if (!encoded) return null;
    }
  }
  return null;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => { let v = n; for (let bit = 0; bit < 8; bit++) v = (v >>> 1) ^ ((v & 1) ? 0xedb88320 : 0); return v >>> 0; });
function crc(bytes: Uint8Array, start: number, end: number): number {
  let value = 0xffffffff; for (let i = start; i < end; i++) value = (value >>> 8) ^ CRC_TABLE[(value ^ bytes[i]!) & 255]!; return (value ^ 0xffffffff) >>> 0;
}
function png(bytes: Uint8Array): PublicImageSize | null {
  if (![137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte)) return null;
  let frame: PublicImageSize | null = null, depth = 0, color = 0, palette = 0, data = false, dataSize = 0;
  const seen = new Set<string>();
  for (let i = 8; i + 12 <= bytes.length;) {
    const length = be32(bytes, i), type = ascii(bytes, i + 4, 4), start = i + 8, end = start + length;
    if (end + 4 > bytes.length || !['IHDR', 'PLTE', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'cHRM', 'tRNS', 'pHYs'].includes(type) || crc(bytes, i + 4, end) !== be32(bytes, end)) return null;
    if (!frame && type !== 'IHDR') return null;
    if (type === 'IHDR') {
      if (frame || length !== 13) return null;
      frame = { width: be32(bytes, start), height: be32(bytes, start + 4) }; depth = bytes[start + 8]!; color = bytes[start + 9]!;
      const depths: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
      if (!frame.width || !frame.height || !depths[color]?.includes(depth) || bytes[start + 10] !== 0 || bytes[start + 11] !== 0 || bytes[start + 12]! > 1) return null;
    } else if (type === 'IDAT') {
      if (color === 3 && !palette) return null;
      data = true; dataSize += length;
    } else if (type === 'IEND') {
      return length === 0 && data && dataSize > 0 && end + 4 === bytes.length ? frame : null;
    } else {
      if (data || seen.has(type)) return null; seen.add(type);
      if (type === 'PLTE') { if ([0, 4].includes(color) || length < 3 || length > 768 || length % 3 || (color === 3 && length / 3 > 2 ** depth)) return null; palette = length / 3; }
      if (type === 'sRGB' && (length !== 1 || bytes[start]! > 3)) return null;
      if (type === 'gAMA' && (length !== 4 || be32(bytes, start) === 0)) return null;
      if (type === 'cHRM' && length !== 32) return null;
      if (type === 'pHYs' && (length !== 9 || bytes[start + 8]! > 1)) return null;
      if (type === 'tRNS' && !((color === 0 && length === 2) || (color === 2 && length === 6) || (color === 3 && length > 0 && length <= palette))) return null;
    }
    i = end + 4;
  }
  return null;
}

function webp(bytes: Uint8Array): PublicImageSize | null {
  if (bytes.length < 20 || ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WEBP' || le32(bytes, 4) !== bytes.length - 8) return null;
  let canvas: PublicImageSize | null = null, frame: PublicImageSize | null = null, alpha = false, alphaChunk = false;
  for (let i = 12; i + 8 <= bytes.length;) {
    const type = ascii(bytes, i, 4), length = le32(bytes, i + 4), start = i + 8, end = start + length, next = end + (length & 1);
    if (next > bytes.length || ((length & 1) && bytes[end] !== 0) || frame) return null;
    if (type === 'VP8X') {
      if (i !== 12 || canvas || length !== 10 || (bytes[start]! & ~0x10) !== 0 || bytes[start + 1] || bytes[start + 2] || bytes[start + 3]) return null;
      alpha = (bytes[start]! & 0x10) !== 0; canvas = { width: 1 + le24(bytes, start + 4), height: 1 + le24(bytes, start + 7) };
    } else if (type === 'ALPH') {
      const flags = bytes[start]!;
      if (!canvas || !alpha || alphaChunk || length < 2 || (flags & 0xc0) !== 0 || (flags & 3) > 1 || ((flags >> 4) & 3) > 1) return null;
      alphaChunk = true;
    } else if (type === 'VP8 ') {
      if (length < 11 || (bytes[start]! & 1) !== 0 || ascii(bytes, start + 3, 3) !== '\x9d\x01\x2a' || alpha !== alphaChunk) return null;
      frame = { width: (bytes[start + 6]! | (bytes[start + 7]! << 8)) & 0x3fff, height: (bytes[start + 8]! | (bytes[start + 9]! << 8)) & 0x3fff };
    } else if (type === 'VP8L') {
      if (length < 6 || bytes[start] !== 0x2f || alphaChunk) return null;
      const bits = le32(bytes, start + 1); if ((bits >>> 29) !== 0 || (canvas && alpha !== ((bits & 0x10000000) !== 0))) return null;
      frame = { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) };
    } else return null;
    if (frame && (!frame.width || !frame.height || (canvas && (canvas.width !== frame.width || canvas.height !== frame.height)) || next !== bytes.length)) return null;
    i = next;
  }
  return frame;
}

/** Liste fermée de structures sans texte libre, EXIF, IPTC, XMP ou profil opaque. Les octets ne changent jamais. */
export function inspectPublicImage(contentType: string, bytes: Uint8Array, bounds: Bounds = {}): PublicImageSize | null {
  if (bytes.length === 0 || bytes.length > (bounds.maxBytes ?? PUBLIC_IMAGE_MAX_BYTES)) return null;
  const size = contentType === 'image/jpeg' ? jpeg(bytes) : contentType === 'image/png' ? png(bytes) : contentType === 'image/webp' ? webp(bytes) : null;
  const maxSide = bounds.maxSide ?? 65_535;
  return size && size.width <= maxSide && size.height <= maxSide ? size : null;
}
