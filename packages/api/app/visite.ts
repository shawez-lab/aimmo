/** NAT07b · les alertes et la journée restent immédiates ; la visite se charge au geste. */
export const VISITE_JS = `
  var visitId = null, visitRequest = 0;
  function wipeVisite() { visitId = null; visitRequest++; if (toolCache.visite) toolCache.visite.wipe(); }
  function openVisit(id) {
    if (!currentKey || !ID.test(id)) return Promise.resolve(false);
    visitId = id;
    var mine = session, requested = ++visitRequest;
    $('visite-titre').textContent = 'Visite'; $('visite-bien').textContent = '';
    show('visite', [id]);
    return withTool('visite', 'AIMMO_VISITE', 'visite-etat', 'visite', function (tool) {
      if (mine !== session || requested !== visitRequest || $('visite').hidden) return false;
      return tool.open(id);
    }, function () { return { $: $, el: el, clear: clear, send: send, button: button, field: field, checkbox: checkbox, quiet: quiet, section: section, date: date, hour: hour, dayLabel: dayLabel, down: down, refusalText: refusalText, openBien: openBien, show: show, session: function () { return session; }, propertyLine: function (p) { return names[p.id] ? placeLine(p.id, p.reference) : 'Réf. ' + p.reference + (p.city ? ' · ' + p.city : ''); } }; });
  }
`;

/** Transport et enfants liés à l’objet de lecture exact, sans clé ni rangement de réponse. */
export const VISITE_SCRIPT = `'use strict';
globalThis.AIMMO_VISITE = function (t) {
  var $ = t.$, el = t.el, clear = t.clear, field = t.field, checkbox = t.checkbox;
  var quiet = t.quiet, section = t.section, date = t.date, hour = t.hour, dayLabel = t.dayLabel;
  var down = t.down, refusalText = t.refusalText, openBien = t.openBien, show = t.show;
  var ID = /^[A-Za-z0-9_-]{1,64}$/;
  var currentVisit = null;
  function live(v) { return !!v && v === currentVisit && v.session === t.session() && !$('visite').hidden; }
  function sendFor(v, path, method, body, extra) {
    if (!live(v)) return Promise.resolve({ gone: true });
    return t.send(path, method, body, extra).then(function (res) { return live(v) ? res : { gone: true }; });
  }
  function send(path, method, body, extra) { return sendFor(currentVisit, path, method, body, extra); }
  function visitButton(v, text, action) {
    var b = t.button(text, function () { if (live(v) && !v.busy) return action(); });
    b.disabled = v.busy; v.buttons.push(b); return b;
  }
  function button(text, action) { return visitButton(currentVisit, text, action); }
  function busy(v, value) { v.busy = value; v.buttons.forEach(function (b) { b.disabled = value; }); }
  function openVisit(id) {
    if (!ID.test(id)) return Promise.resolve(false);
    var requested = currentVisit = { id: id, session: t.session(), busy: false, buttons: [] };
    clear($('visite-corps'));
    $('visite-titre').textContent = 'Visite';
    $('visite-bien').textContent = '';
    $('visite-etat').textContent = 'Chargement…';
    show('visite', [id]);
    return send('/v1/visites/' + encodeURIComponent(id), 'GET').then(function (res) {
      if (!live(requested) || res.gone) return false;
      if (res.offline) { $('visite-etat').textContent = 'Pas de réseau. Réessayez dans un moment.'; return false; }
      if (res.status === 403) { $('visite-etat').textContent = 'Cette visite n’est pas dans vos droits.'; return false; }
      // Une visite réservée en ligne n'a pas encore de dossier de visite : elle n'est rattachée à aucune recherche d'achat.
      if (res.status === 404) { $('visite-etat').textContent = 'Pas de dossier de visite pour ce rendez-vous : s’il a été réservé en ligne, il n’est pas encore rattaché à la recherche d’un acquéreur.'; return false; }
      if (!res.ok) { down($('visite-etat')); return false; }
      $('visite-etat').textContent = '';
      renderVisit(res.body.data);
      return true;
    });
  }
  // Un geste sur la visite : la réponse est dite, puis l'écran relu pour montrer l'état rangé.
  function act(path, body, fallback) {
    var requested = currentVisit;
    if (!live(requested) || requested.busy) return Promise.resolve(false);
    busy(requested, true);
    var id = requested.id;
    $('visite-etat').textContent = 'Envoi…';
    return send(path, 'POST', body).then(function (res) {
      if (!live(requested) || res.gone) return false;
      if (res.offline) { busy(requested, false); $('visite-etat').textContent = 'Réponse perdue : le geste a peut-être été enregistré. Relisez la visite avant de recommencer.'; return false; }
      if (!res.ok) { busy(requested, false); $('visite-etat').textContent = refusalText(res.body, fallback); return false; }
      return openVisit(id);
    });
  }
  function renderVisit(v) {
    var body = $('visite-corps');
    clear(body);
    var p = v.property || {};
    $('visite-bien').textContent = v.property && p.reference ? t.propertyLine(p) : '';
    if (!v.property) body.appendChild(el('p', 'Le bien n’est plus dans vos droits : ni sa référence ni ses acquéreurs ne sont montrés.', 'doux'));
    body.appendChild(el('p', dayLabel(v.start) + ', ' + hour(v.start) + ' à ' + hour(v.end) + (v.visitor && v.visitor.firstName ? ' · avec ' + v.visitor.firstName : ''), 'doux'));
    if (v.status !== 'booked' && v.status !== 'honored') body.appendChild(el('p', 'Cette visite n’est plus prévue.', 'alerte'));
    body.appendChild(safetyBlock(v));
    body.appendChild(reportBlock(v));
    // BR103 : dicter en sortant de la visite, le compte rendu et la suite validés d'un geste [R260, R261].
    if ((v.status === 'booked' || v.status === 'honored') && !(v.report && v.report.status === 'valide')) body.appendChild(lazyBlock('Dicter en sortant de la visite', '/app/dictee.js', 'AIMMO_DICTEE', v.appointmentId));
    body.appendChild(slipBlock(v.slip));
    if (typeof p.id === 'string' && ID.test(p.id)) {
      // DS022 · aller voir les acquéreurs du bien n'est pas un pas de la visite : le geste est filaire.
      body.appendChild(quiet(button('Acquéreurs pour ce bien', function () { openBien(p.id, p.reference || 'ce bien'); })));
    }
  }
  function safetyBlock(v) {
    var box = section('Visite sécurisée');
    var base = '/v1/visites/' + encodeURIComponent(v.appointmentId);
    if (v.safety === 'confirmee') { box.appendChild(el('p', 'Téléphone et identité du visiteur confirmés.', 'fait')); return box; }
    if (v.safety === 'code_envoye') {
      box.appendChild(el('p', 'Le visiteur a reçu un code par SMS. Saisissez-le avec son nom de famille, en face de lui.', 'doux'));
      var code = field(box, 'v-code', 'Code reçu par le visiteur');
      code.setAttribute('inputmode', 'numeric');
      code.setAttribute('autocomplete', 'one-time-code');
      code.setAttribute('maxlength', '6');
      var name = field(box, 'v-nom', 'Nom de famille du visiteur');
      name.setAttribute('autocomplete', 'off');
      box.appendChild(button('Confirmer la visite', function () {
        act(base + '/confirmation', { code: String(code.value).trim(), lastName: String(name.value).trim() }, 'La visite n’est pas confirmée.');
      }));
      box.appendChild(button('Envoyer un nouveau code', function () { act(base + '/code', { consentProof: CONSENT }, 'Le code n’est pas parti.'); }));
      return box;
    }
    box.appendChild(el('p', 'Avant d’ouvrir la porte, le visiteur confirme son téléphone et son identité.', 'doux'));
    var agreed = checkbox(box, 'v-accord', 'Le visiteur accepte de recevoir un code par SMS pour cette visite');
    box.appendChild(button('Envoyer le code au visiteur', function () {
      if (!agreed.checked) { $('visite-etat').textContent = 'Cochez d’abord l’accord du visiteur.'; return; }
      act(base + '/code', { consentProof: CONSENT }, 'Le code n’est pas parti.');
    }));
    return box;
  }
  var CONSENT = 'Accord du visiteur pour recevoir un code par SMS, recueilli par son agent dans l’application avant la visite.';
  var INTEREST = { aucun: 'aucun intérêt', faible: 'intérêt faible', moyen: 'intérêt moyen', fort: 'intérêt fort' };
  var DELIVERY = {
    sent: 'Envoyé au vendeur, sans le nom du visiteur.',
    waiting: 'Validé : il part au vendeur au prochain créneau d’envoi permis.',
    refused: 'Validé. Le vendeur n’a pas été prévenu : accord retiré ou contact exclu. Dites-le-lui.',
    failed: 'Validé ; l’envoi a échoué, il sera repris.',
  };
  function reportLines(box, r) {
    box.appendChild(el('p', r.opinion));
    if (r.strengths && r.strengths.length) box.appendChild(el('p', 'Points forts : ' + r.strengths.join(', ')));
    if (r.reservations && r.reservations.length) box.appendChild(el('p', 'Réserves : ' + r.reservations.join(', ')));
    box.appendChild(el('p', (INTEREST[r.interest] || 'intérêt non dit') + (r.readyToOffer ? ' · prêt à faire une offre' : ''), 'doux'));
  }
  function list(text) { return String(text).split(',').map(function (x) { return x.trim(); }).filter(function (x) { return x; }); }
  function reportForm(box, base, draft) {
    var opinion = field(box, 'v-avis', 'Avis du visiteur, en une ou deux phrases', 'textarea');
    opinion.setAttribute('maxlength', '300');
    var strengths = field(box, 'v-forts', 'Points forts, séparés par des virgules');
    var reservations = field(box, 'v-reserves', 'Réserves, séparées par des virgules');
    var interest = field(box, 'v-interet', 'Intérêt du visiteur', 'select');
    ['fort', 'moyen', 'faible', 'aucun'].forEach(function (k) {
      var o = el('option', INTEREST[k]);
      o.setAttribute('value', k);
      interest.appendChild(o);
    });
    var ready = checkbox(box, 'v-offre', 'Le visiteur a dit vouloir faire une offre');
    if (draft) {
      opinion.value = draft.opinion || '';
      strengths.value = (draft.strengths || []).join(', ');
      reservations.value = (draft.reservations || []).join(', ');
      interest.value = INTEREST[draft.interest] ? draft.interest : 'moyen';
      ready.checked = draft.readyToOffer === true;
    } else interest.value = 'moyen';
    box.appendChild(button('Valider et envoyer au vendeur', function () {
      var report = { opinion: String(opinion.value).trim(), strengths: list(strengths.value), reservations: list(reservations.value), interest: interest.value, readyToOffer: ready.checked === true };
      act(base + '/compte-rendu/validation', { report: report }, 'Le compte rendu n’est pas validé.');
    }));
  }
  function reportBlock(v) {
    var box = section('Compte rendu au vendeur');
    var base = '/v1/visites/' + encodeURIComponent(v.appointmentId);
    var r = v.report;
    if (r && r.status === 'valide') {
      if (r.report) reportLines(box, r.report);
      box.appendChild(el('p', DELIVERY[r.delivery] || 'Validé.', r.delivery === 'sent' ? 'fait' : 'doux'));
      return box;
    }
    if (r && r.report) {
      // Le compte rendu rédigé d'après la dictée : un seul geste pour l'envoyer ; corriger reste possible.
      box.appendChild(el('p', 'Rédigé d’après votre dictée. Relisez, puis validez.', 'doux'));
      reportLines(box, r.report);
      box.appendChild(button('Valider et envoyer au vendeur', function () { act(base + '/compte-rendu/validation', {}, 'Le compte rendu n’est pas validé.'); }));
      var fix = el('details');
      fix.appendChild(el('summary', 'Corriger avant d’envoyer'));
      reportForm(fix, base, r.report);
      box.appendChild(fix);
      return box;
    }
    if (r) {
      box.appendChild(el('p', 'Dictée gardée, compte rendu non rédigé : écrivez-le ici, sans le nom du visiteur.', 'doux'));
      reportForm(box, base, null);
    }
    var dictation = field(box, 'v-dictee', r ? 'Dicter de nouveau' : 'Ce que le visiteur a dit', 'textarea');
    dictation.setAttribute('maxlength', '5000');
    box.appendChild(el('p', 'Touchez le micro du clavier et parlez : une phrase ou 30 secondes suffisent.', 'doux'));
    box.appendChild(button('Envoyer la dictée', function () {
      var text = String(dictation.value).trim();
      if (!text) { $('visite-etat').textContent = 'Dictez d’abord ce que le visiteur a dit.'; return; }
      act(base + '/compte-rendu/dictee', { dictation: text }, 'La dictée n’est pas enregistrée.');
    }));
    return box;
  }
  function slipBlock(slip) {
    var box = section('Bon de visite');
    if (!slip) { box.appendChild(el('p', 'Le bon de visite n’est pas prêt.', 'alerte')); return box; }
    var state = slip.signed ? 'signé et rangé' : slip.status === 'complet' ? 'prêt à signer' : 'incomplet : complétez la fiche avant la visite';
    box.appendChild(el('p', 'Bon de visite ' + state + (slip.mode === 'essai' ? '. Modèle d’essai provisoire, en attente de validation juridique.' : '.'), slip.signed ? 'fait' : 'doux'));
    if (!slip.signed && slip.status === 'complet') box.appendChild(lazyBlock('Faire signer, sans papier', '/app/bon-visite.js', 'AIMMO_BON_VISITE', currentVisit.id));
    else if (slip.online && slip.online.status === 'signee') box.appendChild(lazyBlock('Montrer l’exemplaire signé', '/app/bon-visite.js', 'AIMMO_BON_VISITE', currentVisit.id));
    return box;
  }
  var factories = {};
  function lazyBlock(label, src, name, visit) {
    var owner = currentVisit, tool = null, loading = false;
    var box = el('section', null, 'bloc'), said = el('p', null, 'etat'), corps = el('div');
    said.setAttribute('role', 'status');
    function childButton(text, action) { return visitButton(owner, text, action); }
    function run() {
      if (!live(owner)) return false;
      if (!tool) tool = factories[src]({ el: el, clear: clear,
        send: function (path, method, body, extra) { return sendFor(owner, path, method, body, extra); },
        button: childButton, field: field, checkbox: checkbox, date: date, hour: hour,
        session: function () { return live(owner) ? owner.session : -1; } });
      return typeof tool === 'function' ? tool(visit, corps, said) : tool.open(visit, corps, said);
    }
    var open = childButton(label, function () {
      if (loading) return;
      if (factories[src]) return run();
      loading = true; open.disabled = true; said.textContent = 'Chargement…';
      var script = document.createElement('script'); script.setAttribute('src', src);
      script.addEventListener('load', function () {
        var make = globalThis[name];
        try { delete globalThis[name]; } catch (e) { /* rien */ }
        if (typeof make === 'function') factories[src] = make;
        loading = false;
        if (!live(owner)) return;
        open.disabled = false;
        if (!factories[src]) { said.textContent = 'Indisponible pour le moment. Réessayez dans un moment.'; return; }
        run();
      });
      script.addEventListener('error', function () { loading = false; if (live(owner)) { open.disabled = false; said.textContent = 'Pas de réseau. Réessayez dans un moment.'; } });
      $('fiche').appendChild(script);
    });
    open.className = 'secondaire'; box.appendChild(open); box.appendChild(said); box.appendChild(corps);
    return box;
  }
  return { open: openVisit, wipe: function () { currentVisit = null; } };
};
`;
