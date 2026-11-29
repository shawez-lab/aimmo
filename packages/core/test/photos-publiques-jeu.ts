// Dessins inventés au canvas sRGB. ICC générique retiré dans la fabrication du jeu, sans changer le flux image.
// Aucune photo réelle, aucune métadonnée personnelle, aucun appel extérieur.
const PIXELS = {
  "image/jpeg": "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAAMABADASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAABgcI/8QAIxAAAQMDBAMBAQAAAAAAAAAAAQIDBAUREgYHEyEAIkEUCP/EABUBAQEAAAAAAAAAAAAAAAAAAAQF/8QAIREAAQIGAgMAAAAAAAAAAAAAAQIDAAQRITGBEjJBkbH/2gAMAwEAAhEDEQA/AKhuJv3uzQv62ibY0rVfBpp2u0SGqD+GMq7MhEYup5FNlz2Li+8ri/RFh5rJqvUN+aaYxWYLkwKUgx0SEFwKTfIYg3uLG4+WPg2r7CbTV3Xre51V0pz6lalRpiZ37pKbPRwgNK40uBv1DaOsbG3YNz4ki6J0xCratRRqZhUVOOOl7mcPuu+RxKse8j8++SJpzmGwykW7Vt6pncLlmygrLyiam3n7jUf/2Q==",
  "image/png": "iVBORw0KGgoAAAANSUhEUgAAABAAAAAMCAYAAABr5z2BAAAAV0lEQVR4AeSQsQlAIQxED7f5o3yHsbB0AEsLh9FFBCewdQWtYhEshDSCgVfleCSneitDgoJwlkAbD86JewlOwrvMK4KaAzjUx0UdpOjAoTO/34JDO/ELEwAA//+gdqx3AAAABklEQVQDAMsSWHlTN2uzAAAAAElFTkSuQmCC",
  "image/webp": "UklGRtwAAABXRUJQVlA4WAoAAAAAAAAADwAACwAAVlA4IL4AAABwBACdASoQAAwAAIAOJZACdEyV5IB0Bnqi/+VvpVwU/qP3M9IyZlZoOILRsAD+/vWfy9P+WL6ZB/3FbHSE/a/+RHQ9T+Tb/iY//P4SC+qOyXzBmZLA1s8th+b0Vb4UItve3/OsF4ReKXf0kH/8yD0r5vKwe5g20+aaTht+iy3yoAF/MXf165JFrznaduFBXP6i8JY3041Ydp/NeP77ym37MqLNnLzsVOeJSDhzPdds9/gzszoUv5OCf272aAAA",
  "corrected": "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAAMABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAABgj/xAAkEAABAwMEAgMBAAAAAAAAAAABAgMEBRESBgcTIQAiCBRBUf/EABUBAQEAAAAAAAAAAAAAAAAAAAAE/8QAHxEAAQIGAwAAAAAAAAAAAAAAAQIDAAQRITGBQZGx/9oADAMBAAIRAxEAPwCg9wt991qH8sIu2lL1VwabcrlFhqhfRjKuy+iMXU8imy57FxfeVxfoiw8q1quUV+aaazWITksKUgsJkILgUm+QxBvcWN/5Y+DqtsRtTXNdo3LqmlefUjcmNMTN+9JTZ5gIDSuNLgb9Q2jrGxt2Dc+JI2jNNQ6yrUEam4VBTjjpe5nD7LvkcSrHvI/n75JMrKggMgWzW3VM7hLNlBWXlE1Nufcaj//Z"
} as const;
export function publicPhotoFixture(type: keyof typeof PIXELS = 'image/jpeg'): Uint8Array<ArrayBuffer> { return Uint8Array.from(Buffer.from(PIXELS[type], 'base64')); }

const join = (...parts: Uint8Array[]): Uint8Array<ArrayBuffer> => { const result = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let offset = 0; for (const part of parts) { result.set(part, offset); offset += part.length; } return result; };
export function jpegPrivateSegment(marker: number, content = 'Client Invente | voie imaginaire | GPS invente'): Uint8Array<ArrayBuffer> {
  const value = new TextEncoder().encode(content), length = value.length + 2;
  return join(Uint8Array.from([255, marker, length >> 8, length & 255]), value);
}
export function jpegWithPrivateBlock(marker = 225, afterScan = false): Uint8Array<ArrayBuffer> {
  const file = publicPhotoFixture(), at = afterScan ? file.length - 2 : 2;
  return join(file.subarray(0, at), jpegPrivateSegment(marker), file.subarray(at));
}
function crc(bytes: Uint8Array): number {
  let value = 0xffffffff;
  for (const byte of bytes) { value ^= byte; for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0); }
  return (value ^ 0xffffffff) >>> 0;
}
export function pngChunk(type: string, content: Uint8Array): Uint8Array<ArrayBuffer> {
  const name = new TextEncoder().encode(type), body = join(name, content), length = new Uint8Array(4), checksum = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, content.length); new DataView(checksum.buffer).setUint32(0, crc(body)); return join(length, body, checksum);
}
export function pngWithPrivateBlock(type = 'eXIf', afterData = false): Uint8Array<ArrayBuffer> {
  const file = publicPhotoFixture('image/png'), at = afterData ? file.length - 12 : 33;
  return join(file.subarray(0, at), pngChunk(type, new TextEncoder().encode('Identite inventee | GPS invente')), file.subarray(at));
}
export function webpWithPrivateBlock(type = 'EXIF', first = false): Uint8Array<ArrayBuffer> {
  const file = publicPhotoFixture('image/webp'), content = new TextEncoder().encode('Client invente | adresse imaginaire'), length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, content.length, true);
  const chunk = join(new TextEncoder().encode(type), length, content, content.length % 2 ? new Uint8Array(1) : new Uint8Array());
  const at = first ? 30 : file.length, result = join(file.subarray(0, at), chunk, file.subarray(at)); new DataView(result.buffer).setUint32(4, result.length - 8, true); return result;
}
