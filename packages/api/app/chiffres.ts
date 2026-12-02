/** NAT07d · le premier tableau de bord ne charge ni ne lit les chiffres. */
export const CHIFFRES_JS = `
  var chiffresRange = 'mois', chiffresRequest = 0;
  function wipeChiffres() {
    chiffresRequest++;
    if (toolCache.chiffres) toolCache.chiffres.wipe();
    clear($('chiffres-corps')); $('chiffres-etat').textContent = ''; wipeFinances();
  }
  function openChiffres(range) {
    if (!currentKey) return Promise.resolve(false);
    chiffresRange = range || chiffresRange;
    session += 1; wipeChiffres();
    var mine = session, requested = chiffresRequest, chosen = chiffresRange;
    show('chiffres');
    ['mois', 'precedent', 'annee'].forEach(function (r) { $('chiffres-' + r).setAttribute('aria-pressed', r === chosen ? 'true' : 'false'); });
    return withTool('chiffres', 'AIMMO_CHIFFRES', 'chiffres-etat', 'chiffres', function (tool) {
      if (mine !== session || requested !== chiffresRequest || $('chiffres').hidden) return false;
      return tool.open(chosen);
    }, function () { return { $: $, el: el, clear: clear, send: send, button: button, date: date, down: down, euros: euros, plural: plural, periodOf: periodOf, lazyBlock: lazyBlock, openFiche: openFiche, session: function () { return session; } }; });
  }
`;

export const CHIFFRES_SCRIPT = `'use strict';
globalThis.AIMMO_CHIFFRES = function (t) {
  var $ = t.$, el = t.el, clear = t.clear, date = t.date, euros = t.euros, plural = t.plural;
  var ID = /^[A-Za-z0-9_-]{1,64}$/, current = null;
  function live(owner) { return !!owner && owner === current && owner.session === t.session() && !$('chiffres').hidden; }
  function sendFor(owner, path, method, body) {
    if (!live(owner)) return Promise.resolve({ gone: true });
    return t.send(path, method, body).then(function (res) { return live(owner) ? res : { gone: true }; });
  }
  function lineButton(owner, id) { return t.button('Voir la fiche', function () { if (live(owner)) return t.openFiche(id); }); }
  function reportLease(owner) {
    return { live: function () { return live(owner); }, tools: function (base) {
      return Object.assign({}, base, { send: function (path, method, body) { return sendFor(owner, path, method, body); },
        button: function (label, action) { return t.button(label, function () { if (live(owner)) return action(); }); },
        session: function () { return live(owner) ? owner.session : -1; } });
    } };
  }
  function lazyBlock(label, src, name, id, cls, lease) { return t.lazyBlock(label, src, name, id, cls, lease); }
  var APPOINTMENT_KINDS = { estimation: 'Rendez-vous d’estimation', visite: 'Visite', signature: 'Signature', appel: 'Appel' };
  var FEE_STATUS = { prevue: 'prévue, compromis signé', due: 'due, acte signé', facturee: 'facturée, en attente du versement' };
  function figure(body, label, value, lines, line) {
    var d = el('details', null, 'chiffre');
    var s = el('summary');
    s.appendChild(el('span', label));
    s.appendChild(el('span', value, 'valeur'));
    d.appendChild(s);
    var list = el('ul');
    (lines || []).forEach(function (l) { list.appendChild(line(l)); });
    if (!list.firstChild) d.appendChild(el('p', 'Aucune ligne sur la période.', 'doux'));
    else d.appendChild(list);
    body.appendChild(d);
  }
  function renderChiffres(data, owner) {
    var body = $('chiffres-corps');
    clear(body);
    var c = data.contacts || { value: 0, lines: [] };
    figure(body, plural(c.value, 'Contact reçu', 'Contacts reçus'), c.value, c.lines, function (l) {
      var li = el('li', 'Reçu le ' + date(l.at));
      if (ID.test(l.personId)) li.appendChild(lineButton(owner, l.personId));
      return li;
    });
    var a = data.appointments || { value: 0, lines: [] };
    figure(body, plural(a.value, 'Rendez-vous tenu', 'Rendez-vous tenus'), a.value, a.lines, function (l) { return el('li', (APPOINTMENT_KINDS[l.kind] || 'Rendez-vous') + ', le ' + date(l.at)); });
    var m = data.mandates || { value: 0, lines: [] };
    figure(body, plural(m.value, 'Mandat signé', 'Mandats signés'), m.value, m.lines, function (l) { return el('li', 'Signé le ' + date(l.at)); });
    var v = data.sales || { value: 0, lines: [] };
    figure(body, plural(v.value, 'Vente', 'Ventes'), v.value, v.lines, function (l) { return el('li', 'Acte signé le ' + date(l.signedOn + 'T12:00:00Z')); });
    var f = data.upcomingFees || { value: 0, lines: [] };
    figure(body, 'Honoraires à venir', euros(f.value), f.lines, function (l) { return el('li', euros(l.amountCents) + ' · ' + (FEE_STATUS[l.status] || 'en cours')); });
    body.appendChild(el('p', 'Les honoraires à venir sont vos parts pas encore versées, quelle que soit la période. Ces chiffres sont calculés depuis vos dossiers, jamais saisis ni estimés.', 'doux'));
    body.appendChild(lazyBlock('Mes rapports sur mesure', '/app/rapports-agent.js', 'AIMMO_RAPPORTS_AGENT', '', null, reportLease(owner)));
  }
  function open(range) {
    var owner = current = { session: t.session() };
    if (!live(owner)) return Promise.resolve(false);
    var p = t.periodOf(range);
    $('chiffres-etat').textContent = 'Chargement…';
    return sendFor(owner, '/v1/pilotage/mes-chiffres?du=' + p.from + '&au=' + p.to, 'GET').then(function (res) {
      if (!live(owner) || res.gone) return false;
      if (!res.ok) { t.down($('chiffres-etat'), res.offline, function () { return live(owner); }); return false; }
      $('chiffres-etat').textContent = 'Du ' + date(p.from + 'T12:00:00Z') + ' au ' + date(p.to + 'T12:00:00Z') + '.';
      renderChiffres(res.body.data || {}, owner);
      return true;
    });
  }
  return { open: open, wipe: function () { current = null; } };
};
`;
