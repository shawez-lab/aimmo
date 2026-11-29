/** DS019a · une photo publiée du même bien, toujours par le dérivé léger du Worker. */
export const PHOTO_BIEN_JS = String.raw`
  function mediaUrl(ref) {
    var origin = '';
    if (globalThis.AIMMO_NATIVE_SHELL) {
      origin = globalThis.AIMMO_MEDIA_ORIGIN;
      if (typeof origin !== 'string') return null;
      try { var u = new URL(origin); if (u.protocol !== 'https:' || u.origin !== origin || u.username || u.password) return null; }
      catch (e) { return null; }
    }
    return origin + '/medias/' + ref;
  }
  function placePhoto(parent, id, ref, large) {
    var box = parent.appendChild(el('span', null, large ? 'photo-bien grande' : 'photo-bien'));
    var note = box.appendChild(el('span', large ? 'Aucune photo publiée.' : 'Sans photo'));
    var match = typeof ref === 'string' && /^biens\/([A-Za-z0-9_-]{1,64})\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$/.exec(ref);
    if (!match || match[1] !== id) return;
    var url = mediaUrl(ref);
    if (url === null) { note.textContent = 'Photo indisponible'; return; }
    note.hidden = true;
    var image = box.appendChild(el('img'));
    image.setAttribute('alt', large ? 'Photo de ce bien' : '');
    image.setAttribute('width', large ? '320' : '64');
    image.setAttribute('height', large ? '240' : '48');
    image.setAttribute('loading', 'lazy');
    image.setAttribute('decoding', 'async');
    image.setAttribute('referrerpolicy', 'no-referrer');
    image.setAttribute('crossorigin', 'anonymous');
    image.addEventListener('error', function () { image.hidden = true; note.hidden = false; note.textContent = large ? 'Photo indisponible. Préparez la vignette dans le Studio ou réessayez.' : 'Indisponible'; });
    image.setAttribute('src', url + '?vignette=1');
  }
`;
