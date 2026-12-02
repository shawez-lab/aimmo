/** NAT07c · la journée reste immédiate ; les dossiers et leurs formulaires arrivent au geste. */
export const APRES_JS = `
  var apresRequest = 0;
  function wipeApres() { apresRequest++; if (toolCache.apres) toolCache.apres.wipe(); clear($('apres-corps')); $('apres-etat').textContent = ''; }
  function openApres() {
    if (!currentKey) return Promise.resolve(false);
    session += 1; wipeApres();
    var mine = session, requested = apresRequest;
    show('apres');
    return withTool('apres', 'AIMMO_APRES', 'apres-etat', 'apres', function (tool) {
      if (mine !== session || requested !== apresRequest || $('apres').hidden) return false;
      return tool.open();
    }, function () { return { $: $, el: el, clear: clear, send: send, button: button, field: field, section: section, date: date, dayLabel: dayLabel, down: down, refusalText: refusalText, sideName: sideName, show: show, open: openApres, session: function () { return session; } }; });
  }
`;

/** Une lecture précise possède ses boutons et son envoi ; aucune ancienne vue ne prête sa connexion. */
export const APRES_SCRIPT = `'use strict';
globalThis.AIMMO_APRES = function (t) {
  var $ = t.$, el = t.el, clear = t.clear, field = t.field, section = t.section;
  var date = t.date, dayLabel = t.dayLabel, down = t.down, refusalText = t.refusalText, sideName = t.sideName;
  var ID = /^[A-Za-z0-9_-]{1,64}$/, currentApres = null;
  function live(owner) { return !!owner && owner === currentApres && owner.session === t.session() && !$('apres').hidden; }
  function sendFor(owner, path, method, body) {
    if (!live(owner)) return Promise.resolve({ gone: true });
    return t.send(path, method, body).then(function (res) { return live(owner) ? res : { gone: true }; });
  }
  function button(label, action) {
    var owner = currentApres;
    var b = t.button(label, function () { if (live(owner) && !owner.busy) return action(); });
    owner.buttons.push(b); return b;
  }
  function busy(owner, value) { owner.busy = value; owner.buttons.forEach(function (b) { b.disabled = value; }); }
  function openApres() {
    var owner = currentApres = { session: t.session(), busy: false, buttons: [] };
    clear($('apres-corps')); $('apres-etat').textContent = 'Chargement…';
    return sendFor(owner, '/v1/apres-vente/dossiers', 'GET').then(function (res) {
      if (!live(owner) || res.gone) return false;
      if (!res.ok) { down($('apres-etat'), res.offline); return false; }
      renderApres(Array.isArray(res.body.data) ? res.body.data : []); return true;
    });
  }
  function apresAct(path, body, fallback) {
    var owner = currentApres;
    if (!live(owner) || owner.busy) return Promise.resolve(false);
    busy(owner, true); $('apres-etat').textContent = 'Envoi…';
    return sendFor(owner, path, 'POST', body).then(function (res) {
      if (!live(owner) || res.gone) return false;
      busy(owner, false);
      if (!res.ok) { $('apres-etat').textContent = res.offline ? 'La réponse n’est pas arrivée : rien n’est sûr. Relisez avant de recommencer.' : refusalText(res.body, fallback); return false; }
      var refreshing = t.open(), expected = currentApres;
      return refreshing.then(function (shown) { if (!shown || !live(expected)) return false; $('apres-etat').textContent = 'Enregistré.'; return true; });
    });
  }
  var REVIEW = { sent: 'partie en mode essai', waiting: 'attend le prochain créneau permis', refused: 'bloquée par le contrôle des envois', failed: 'en échec, sera retentée', closed: 'non partie dans le délai' };
  var THANKS = { sent: 'message parti en mode essai', waiting: 'message validé, attend le prochain créneau permis', sending: 'message en cours d’envoi', refused: 'message bloqué par le contrôle des envois', failed: 'message en échec, sera retenté', closed: 'message non parti dans le délai' };
  var REMINDER = { sent: 'partie en mode essai', waiting: 'attend le prochain créneau permis', refused: 'bloquée par le contrôle des envois', failed: 'en échec, sera retentée', closed: 'non partie' };
  function reviewLinkBlock(body) {
    var box = section('Le lien de ma fiche Google');
    box.appendChild(el('p', 'Les demandes d’avis portent ce lien. AIMMO ne publie jamais d’avis à la place d’un client.', 'doux'));
    var f = field(box, 'lien-avis', 'Adresse de votre fiche Google commençant par https://');
    f.setAttribute('type', 'url');
    f.setAttribute('inputmode', 'url');
    f.setAttribute('autocomplete', 'off');
    box.appendChild(button('Enregistrer le lien', function () {
      var url = String(f.value || '').trim();
      if (!url) { $('apres-etat').textContent = 'Saisissez d’abord l’adresse.'; return; }
      apresAct('/v1/apres-vente/lien-avis', { url: url }, 'Ce lien n’est pas celui d’une fiche Google.');
    }));
    body.appendChild(box);
  }
  function clientBlock(file, c) {
    var box = el('div', null, 'client');
    box.appendChild(el('h4', sideName(c.side, c.firstName)));
    var base = '/v1/apres-vente/dossiers/' + encodeURIComponent(file.fileId) + '/clients/' + encodeURIComponent(c.personId);
    var ids = ID.test(file.fileId) && ID.test(c.personId);
    var t = c.thankYou;
    if (t) {
      box.appendChild(el('p', t.calledAt ? 'Appelé pour le remercier le ' + date(t.calledAt) + '.' : 'À appeler pour le remercier.', t.calledAt ? 'fait' : null));
      if (!t.calledAt && ids) box.appendChild(button('Appel fait', function () { apresAct(base + '/appele', undefined, 'L’appel n’est pas marqué.'); }));
      box.appendChild(el('p', 'Message préparé, à valider ou non :', 'doux'));
      box.appendChild(el('p', t.draft, 'brouillon'));
      if (t.decision === null && ids) {
        box.appendChild(button('Envoyer ce message', function () { apresAct(base + '/remerciement', { decision: 'send' }, 'Le message n’est pas validé.'); }));
        box.appendChild(button('Ne pas l’envoyer', function () { apresAct(base + '/remerciement', { decision: 'decline' }, 'Le choix n’est pas enregistré.'); }));
      } else if (t.decision === 'decline') {
        box.appendChild(el('p', 'Vous avez choisi de ne pas l’envoyer.', 'doux'));
      } else if (t.decision === 'send') {
        box.appendChild(el('p', THANKS[t.sendStatus] || 'message validé', 'doux'));
      }
    }
    box.appendChild(el('p', 'Demande d’avis : ' + (c.review ? (REVIEW[c.review.status] || 'état inconnu') : 'pas encore préparée')));
    (c.reminders || []).forEach(function (r) { box.appendChild(el('p', 'Nouvelles à ' + r.year + ' an' + (r.year > 1 ? 's' : '') + ' : ' + (REMINDER[r.status] || 'état inconnu'), 'doux')); });
    if (c.satisfaction) {
      var n = el('p', null);
      n.appendChild(el('span', c.satisfaction.score + ' sur 5', 'note'));
      box.appendChild(el('p', 'Sa note, reçue le ' + date(c.satisfaction.answeredAt) + ' :', 'doux'));
      box.appendChild(n);
      if (c.satisfaction.comment) box.appendChild(el('p', c.satisfaction.comment, 'brouillon'));
    }
    return box;
  }
  function renderApres(files) {
    var body = $('apres-corps');
    clear(body);
    $('apres-etat').textContent = files.length ? '' : 'Aucune vente conclue pour le moment.';
    files.forEach(function (f) {
      var box = el('section', null, 'vente');
      box.appendChild(el('h3', 'Bien ' + (f.reference || 'sans référence') + (f.city ? ', ' + f.city : '')));
      if (f.closedOn) box.appendChild(el('p', 'Acte signé le ' + dayLabel(f.closedOn + 'T12:00:00Z'), 'doux'));
      (f.clients || []).forEach(function (c) { box.appendChild(clientBlock(f, c)); });
      body.appendChild(box);
    });
    reviewLinkBlock(body);
  }
  return { open: openApres, wipe: function () { currentApres = null; } };
};
`;
