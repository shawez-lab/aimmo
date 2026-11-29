import { THUMBNAIL_MAX_BYTES, THUMBNAIL_MAX_SIDE } from '../src/vignettes.ts';

/** DS019a · redimensionnement sur l'appareil seulement, depuis le fichier exact qui vient d'être rangé. */
export const LOCAL_THUMBNAIL_JS = `
  // Certains navigateurs joignent un profil ICC au JPEG du canvas. Les métadonnées sont retirées sur
  // l'appareil du dérivé uniquement ; ni le fichier publié ni son original ne sont réécrits.
  function bareSmall(blob) {
    return blob.arrayBuffer().then(function (buffer) {
      var bytes = new Uint8Array(buffer), parts = [], i = 2;
      if (bytes[0] !== 255 || bytes[1] !== 216) throw new Error('vignette_invalide');
      parts.push(bytes.slice(0, 2));
      while (i < bytes.length) {
        var start = i;
        if (bytes[i++] !== 255) throw new Error('vignette_invalide');
        while (bytes[i] === 255) i++;
        var marker = bytes[i++];
        if (marker === 218 || marker === 217) { parts.push(bytes.slice(start)); break; }
        var length = (bytes[i] << 8) | bytes[i + 1];
        if (length < 2 || i + length > bytes.length) throw new Error('vignette_invalide');
        i += length;
        if (!((marker >= 225 && marker <= 239) || marker === 254)) parts.push(bytes.slice(start, i));
      }
      return new Blob(parts, { type: 'image/jpeg' });
    });
  }
  function smallPhoto(file) {
    return createImageBitmap(file).then(function (bitmap) {
      return new Promise(function (resolve, reject) {
        var canvas = el('canvas'), g = canvas.getContext('2d');
        function done(blob) { if (bitmap.close) bitmap.close(); if (blob) bareSmall(blob).then(resolve, reject); else reject(new Error('vignette_indisponible')); }
        if (!g || !bitmap.width || !bitmap.height) { done(null); return; }
        function encode(side, quality) {
          var scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
          canvas.width = Math.max(1, Math.round(bitmap.width * scale));
          canvas.height = Math.max(1, Math.round(bitmap.height * scale));
          g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(function (blob) {
            if (!blob) { done(null); return; }
            if (blob.size <= ${THUMBNAIL_MAX_BYTES}) { done(blob); return; }
            if (quality > .4) encode(side, .4);
            else if (side > 80) encode(Math.floor(side / 2), .75);
            else done(null);
          }, 'image/jpeg', quality);
        }
        encode(${THUMBNAIL_MAX_SIDE}, .8);
      });
    });
  }
`;
