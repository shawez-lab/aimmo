/** NAT07a · seul le chargeur appartient au démarrage ; les données passent par le transport de session existant. */
export const VENTE_JS = `
  var venteRequest = 0;
  function wipeVente() { venteRequest++; if (toolCache.vente) toolCache.vente.wipe(); }
  function openVente(propertyId, reference) {
    if (!currentKey || !ID.test(propertyId)) return Promise.resolve(false);
    if (toolCache.vente && toolCache.vente.busy()) return toolCache.vente.open(propertyId, reference);
    var requested = ++venteRequest, mine = session;
    $('vente-titre').textContent = 'Mettre en vente';
    show('vente', [propertyId, reference]);
    return withTool('vente', 'AIMMO_VENTE', 'vente-etat', 'vente', function (tool) {
      if (mine !== session || requested !== venteRequest || $('vente').hidden) return false;
      return tool.open(propertyId, reference);
    }, function () { return { $: $, el: el, clear: clear, send: send, button: button, field: field, checkbox: checkbox, quiet: quiet, section: section, date: date, hour: hour, down: down, lazyBlock: lazyBlock, show: show, states: LISTING_STATES, session: function () { return session; } }; });
  }
`;

/** L’écran conserve ses portes et ses endpoints ; aucune clé ni réponse n’est rangée par ce module. */
export const VENTE_SCRIPT = `'use strict';
globalThis.AIMMO_VENTE = function (t) {
  var $ = t.$, el = t.el, clear = t.clear, button = t.button, field = t.field, checkbox = t.checkbox;
  var quiet = t.quiet, section = t.section, date = t.date, hour = t.hour, down = t.down, lazyBlock = t.lazyBlock, show = t.show;
  var ID = /^[A-Za-z0-9_-]{1,64}$/, LISTING_STATES = t.states;
  var MENTIONS = { prix: 'Prix et honoraires', energie: 'Performance énergétique', copropriete: 'Copropriété', risques: 'Risques du terrain', intervenant: 'Statut de l’agent', carte: 'Carte professionnelle' };
  var MISSING_MENTION = {
    pas_de_mandat: 'aucun mandat signé', prix_inconnu: 'prix du mandat inconnu', honoraires_inconnus: 'honoraires inconnus', pas_de_diagnostic: 'absent', diagnostic_perime: 'périmé',
    copropriete_inconnue: 'copropriété non renseignée', risques_inconnus: 'état des risques absent', statut_intervenant_inconnu: 'statut et RSAC de l’agent non rangés', titulaire_inconnu: 'titulaire de la carte non réglé', carte_inconnue: 'numéro de carte du réseau non réglé', type_de_bien_non_pris_en_charge: 'type de bien pas encore pris en charge',
  };
  var FIELDS = {
    kind: 'type de bien', city: 'commune', postalCode: 'code postal', surfaceM2: 'surface', rooms: 'pièces', bedrooms: 'chambres', floor: 'étage', floorsTotal: 'étages de l’immeuble', buildYear: 'année de construction',
    heating: 'chauffage', outdoor: 'extérieur', landM2: 'terrain', parkingSpaces: 'stationnement', elevator: 'ascenseur', energyClass: 'classe énergie', climateClass: 'classe climat',
  };
  var SENTENCE_PROBLEMS = { nombre_sans_source: 'nombre absent de la fiche', fait_sans_source: 'fait absent de la fiche', adresse: 'situe le bien trop précisément', critere_discriminant: 'critère discriminant', mot_interdit: 'mot interdit' };
  var CHANNEL_NAMES = { site: 'site', reseaux: 'réseaux sociaux', google: 'fiche Google', portails: 'portails' };
  var PUSH = { publiee: 'publiée', en_attente: 'en attente', echec: 'en échec, reprise au passage suivant' };
  var LISTING_REFUSALS = {
    not_latest_draft: 'Une version plus récente existe : validez la dernière.',
    stale_sheet: 'La fiche du bien a changé depuis ce brouillon : rédigez de nouveau.',
    already_validated: 'Cette annonce est déjà validée.',
    mentions_incomplete: 'Il manque des mentions obligatoires : complétez la fiche du bien.',
    refused_text: 'Une phrase n’est pas reliée à la fiche : corrigez-la.',
    busy: 'Une rédaction est déjà en cours : patientez un instant.',
    bad_text: 'Le titre tient en 120 signes, le texte en 3 000.',
  };
  var currentVente = null;
  function same(v) { return !!v && v === currentVente && v.session === t.session(); }
  function live(v) { return same(v) && !$('vente').hidden; }
  function send(path, method, body, extra) {
    var v = currentVente;
    if (!live(v)) return Promise.resolve({ gone: true });
    return t.send(path, method, body, extra).then(function (res) { return same(v) ? res : { gone: true }; });
  }
  var venteSending = false;
  var VENTE_WAIT = 'Un envoi part : patientez un instant.';
  function price(n) { try { return Number(n).toLocaleString('fr-FR') + ' €'; } catch (e) { return String(n) + ' €'; } }
  function openVente(propertyId, reference) {
    if (!ID.test(propertyId)) return Promise.resolve(false);
    // Pendant l'envoi d'une correction, l'écran garde le formulaire : ni texte perdu, ni second envoi, ni validation croisée.
    if (venteSending) { show('vente', [currentVente.id, currentVente.reference]); $('vente-etat').textContent = VENTE_WAIT; return Promise.resolve(false); }
    var requested = currentVente = { id: propertyId, reference: reference, session: t.session() };
    clear($('vente-corps'));
    $('vente-titre').textContent = 'Mettre en vente';
    $('vente-etat').textContent = 'Chargement…';
    show('vente', [propertyId, reference]);
    var base = '/v1/annonces/' + encodeURIComponent(propertyId);
    return Promise.all([send(base + '/controle', 'GET'), send(base + '/brouillon', 'GET'), send(base + '/publication', 'GET')]).then(function (all) {
      if (!live(requested) || all[0].gone || all[1].gone || all[2].gone) return false;
      if (all[0].offline) { $('vente-etat').textContent = 'Pas de réseau. Réessayez dans un moment.'; return false; }
      if (all[0].status === 403 || all[0].status === 404) { $('vente-etat').textContent = 'Ce bien n’est pas dans vos droits.'; return false; }
      if (!all[0].ok) { down($('vente-etat')); return false; }
      $('vente-etat').textContent = '';
      // Seul « aucune annonce » est un état vide ; une lecture en échec est dite comme telle, sans geste proposé.
      var draft = all[1].ok ? all[1].body.data : all[1].status === 404 && all[1].body && all[1].body.code === 'no_draft' ? null : undefined;
      var status = all[2].ok ? all[2].body.data : undefined;
      if (!draft || !draft.validated) { renderVente(propertyId, all[0].body.data, draft, status); return true; }
      // Validée sur une version de fiche qui n'est plus la dernière, l'annonce ne peut plus partir [R47] : l'écran le dit.
      return send(base + '/fiche', 'GET').then(function (sheet) {
        if (!live(requested) || sheet.gone) return false;
        var version = sheet.ok ? sheet.body.data.version : sheet.status === 404 && sheet.body && sheet.body.code === 'no_sheet' ? null : undefined;
        var at = draft.sheetVersion === undefined ? null : draft.sheetVersion;
        draft.stale = version !== undefined && version !== at;
        renderVente(propertyId, all[0].body.data, draft, status);
        return true;
      });
    });
  }
  function venteAct(path, fallback) {
    if (venteSending) { $('vente-etat').textContent = VENTE_WAIT; return Promise.resolve(false); }
    var v = currentVente;
    if (!live(v)) return Promise.resolve(false);
    $('vente-etat').textContent = 'Envoi…';
    return send(path, 'POST').then(function (res) {
      if (!live(v) || res.gone) return false;
      if (res.offline) { $('vente-etat').textContent = 'Pas de réseau : rien n’est fait.'; return false; }
      if (!res.ok) { $('vente-etat').textContent = (res.body && LISTING_REFUSALS[res.body.code]) || fallback; return false; }
      return openVente(v.id, v.reference);
    });
  }
  /* X19 · La fiche du bien, chargée au premier geste [R201]. */
  var ficheBien = null, makeFicheBien = null;
  function readyFiche() {
    if (!ficheBien && makeFicheBien) {
      var made = makeFicheBien({
        el: el, clear: clear, send: function (path, method, body, extra) { return ficheBien === made ? send(path, method, body, extra) : Promise.resolve({ gone: true }); },
        button: button, field: field, checkbox: checkbox,
        current: function () { return ficheBien === made && live(currentVente) ? currentVente : null; },
        sending: function (v) { if (ficheBien !== made) return false; if (v !== undefined) venteSending = v; return venteSending; },
        saved: function (v, version) {
          if (ficheBien !== made || !live(v)) return true;
          return openVente(v.id, v.reference).then(function (shown) { if (shown) $('vente-etat').textContent = 'Fiche rangée, version ' + version + '. S’il y a une annonce, rédigez-la de nouveau ou corrigez-la, puis validez-la.'; return shown; });
        },
      });
      ficheBien = made;
    }
    return ficheBien;
  }
  function venteFiche(box, base, validated) {
    var zone = el('div');
    var loading = false;
    function start(o) {
      loading = true;
      return ficheBien.open(zone, o).then(function (shown) { loading = false; open.hidden = !!shown; return shown; });
    }
    var open = quiet(button('Remplir la fiche du bien', function () {
      if (loading) return;
      var o = { base: base, validated: validated };
      if (readyFiche()) return start(o);
      loading = true;
      clear(zone);
      zone.appendChild(el('p', 'Chargement…', 'doux'));
      var mine = currentVente;
      var s = document.createElement('script');
      s.setAttribute('src', '/app/fiche-bien.js');
      s.addEventListener('load', function () {
        var make = globalThis.AIMMO_FICHE_BIEN;
        try { delete globalThis.AIMMO_FICHE_BIEN; } catch (e) { /* rien */ }
        loading = false;
        if (typeof make === 'function') makeFicheBien = make;
        if (!live(mine)) return;
        if (typeof make !== 'function') { clear(zone); zone.appendChild(el('p', 'La fiche n’a pas pu se charger. Réessayez dans un moment.', 'alerte')); return; }
        if (!readyFiche()) { clear(zone); zone.appendChild(el('p', 'La fiche n’a pas pu se charger. Réessayez dans un moment.', 'alerte')); return; }
        if (live(mine)) start(o);
      });
      s.addEventListener('error', function () { loading = false; if (!live(mine)) return; clear(zone); zone.appendChild(el('p', 'Pas de réseau. Réessayez dans un moment.', 'alerte')); });
      zone.appendChild(s);
    }));
    box.appendChild(open);
    box.appendChild(zone);
  }
  /* BR51 · L'armoire des clés du bien, chargée au premier geste [R201, R271]. */
  var armoire = null, makeArmoire = null;
  function readyArmoire() {
    if (!armoire && makeArmoire) {
      var made = makeArmoire({ el: el, clear: clear,
        send: function (path, method, body, extra) { return armoire === made ? send(path, method, body, extra) : Promise.resolve({ gone: true }); },
        button: button, field: field, date: date, hour: hour });
      armoire = made;
    }
    return armoire;
  }
  function venteArmoire(body, propertyId) {
    var box = section('Armoire des clés');
    var zone = el('div');
    var mine = currentVente, loading = false;
    var open = quiet(button('Ouvrir l’armoire', function () {
      if (!live(mine)) return;
      if (readyArmoire()) { open.hidden = true; return armoire.open(zone, propertyId); }
      if (loading) return;
      loading = true;
      clear(zone);
      zone.appendChild(el('p', 'Chargement…', 'doux'));
      var s = document.createElement('script');
      s.setAttribute('src', '/app/armoire.js');
      s.addEventListener('load', function () {
        loading = false;
        var make = globalThis.AIMMO_ARMOIRE;
        try { delete globalThis.AIMMO_ARMOIRE; } catch (e) { /* rien */ }
        if (typeof make === 'function') makeArmoire = make;
        if (!live(mine)) return;
        readyArmoire();
        if (!armoire) { clear(zone); zone.appendChild(el('p', 'L’armoire n’a pas pu se charger. Réessayez dans un moment.', 'alerte')); return; }
        open.hidden = true;
        armoire.open(zone, propertyId);
      });
      s.addEventListener('error', function () { loading = false; if (!live(mine)) return; clear(zone); zone.appendChild(el('p', 'Pas de réseau. Réessayez dans un moment.', 'alerte')); });
      zone.appendChild(s);
    }));
    box.appendChild(open);
    box.appendChild(zone);
    body.appendChild(box);
  }
  /* X18 · Le texte de l'agent passe le même contrôle que celui de l'IA [R47] : refusé, il reste à l'écran avec ses phrases en cause. */
  function venteCorrection(box, base, draft) {
    var zone = el('div');
    var open = quiet(button('Corriger le texte', function () {
      clear(zone);
      open.hidden = true;
      var title = field(zone, 'vente-correction-titre', 'Titre');
      title.setAttribute('maxlength', '120');
      title.value = draft.title || '';
      var text = field(zone, 'vente-correction-texte', 'Texte de l’annonce', 'textarea');
      text.setAttribute('maxlength', '3000');
      text.value = draft.body || (draft.sentences || []).map(function (s) { return s.text; }).join(' ');
      if (draft.validated && !draft.stale) zone.appendChild(el('p', 'Annonce validée. Une correction reste en préparation : l’annonce en ligne y reste jusqu’à ce que l’agent du bien valide la nouvelle.', 'retard'));
      var said = el('ul', null, 'liste');
      var state = el('p', null, 'doux');
      state.setAttribute('role', 'status');
      var go = quiet(button('Enregistrer la correction', function () {
        if (venteSending || !live(currentVente)) return;
        clear(said);
        if (!title.value.trim() || !text.value.trim()) { state.textContent = 'Le titre et le texte sont à remplir.'; return; }
        var mine = currentVente;
        venteSending = true;
        go.disabled = true;
        state.textContent = 'Envoi…';
        return send(base + '/correction', 'POST', { title: title.value, body: text.value }).then(function (res) {
          if (!same(mine)) return false;
          venteSending = false;
          if (!live(mine) || res.gone) return false;
          go.disabled = false;
          // Coupée ou en panne, la réponse ne dit pas si le texte a été rangé : seul un refus du code le dit.
          if (res.offline || res.status >= 500 || !res.body) { state.textContent = 'Réponse perdue : la correction a peut-être été rangée. Rouvrez l’annonce pour le voir, votre texte reste ici.'; return false; }
          if (res.status === 403) { state.textContent = 'Ce bien n’est pas dans vos droits.'; return false; }
          if (!res.ok) {
            state.textContent = (res.body && LISTING_REFUSALS[res.body.code]) || 'La correction n’a pas pu être rangée.';
            ((res.body && res.body.sentences) || []).forEach(function (bad) {
              var li = el('li', bad.text);
              (bad.problems || []).forEach(function (pb) { li.appendChild(el('p', 'À corriger : ' + (SENTENCE_PROBLEMS[pb.code] || 'phrase refusée') + ' (« ' + pb.value + ' »)', 'retard')); });
              said.appendChild(li);
            });
            return false;
          }
          if (!live(mine)) return true;
          return openVente(mine.id, mine.reference).then(function (shown) { if (shown) $('vente-etat').textContent = 'Correction rangée : l’agent du bien la relit, puis la valide.'; return shown; });
        });
      }));
      zone.appendChild(go);
      zone.appendChild(state);
      zone.appendChild(said);
    }));
    box.appendChild(open);
    box.appendChild(zone);
  }
  function renderVente(propertyId, checklist, draft, status) {
    var body = $('vente-corps');
    clear(body);
    var check = section('Mentions obligatoires');
    check.appendChild(el('p', checklist.complete ? 'Toutes les mentions sont là.' + (checklist.publishedPriceEur ? ' Prix publié partout : ' + price(checklist.publishedPriceEur) + '.' : '') : 'Il manque des mentions : l’annonce ne peut pas partir.', checklist.complete ? 'fait' : 'alerte'));
    var ul = el('ul', null, 'liste');
    (checklist.items || []).forEach(function (m) {
      var name = MENTIONS[m.id] || 'Autre mention';
      ul.appendChild(el('li', m.status === 'presente' ? name + ' : présente' : m.status === 'sans_objet' ? name + ' : sans objet' : name + ' : manque, ' + (MISSING_MENTION[m.reason] || 'à compléter'), m.status === 'manquante' ? 'retard' : null));
    });
    check.appendChild(ul);
    var base = '/v1/annonces/' + encodeURIComponent(propertyId);
    venteFiche(check, base, !!(draft && draft.validated && !draft.stale));
    body.appendChild(check);
    var text = section('L’annonce, phrase par phrase');
    if (draft === undefined) {
      text.appendChild(el('p', 'L’annonce n’a pas pu être lue. Réessayez dans un moment.', 'alerte'));
      body.appendChild(text);
    } else if (!draft) {
      text.appendChild(el('p', 'Aucune annonce rédigée pour ce bien.', 'doux'));
      text.appendChild(button('Rédiger l’annonce', function () { venteAct(base + '/brouillon', 'L’annonce n’a pas pu être rédigée.'); }));
      body.appendChild(text);
    } else {
      text.appendChild(el('h4', draft.title));
      var ol = el('ol', null, 'liste');
      // DS040 · l'annonce se lit d'un trait : chaque phrase, et sous elle seulement ce qui est à corriger. Les champs de la
      // fiche d'où viennent ses nombres et ses faits se lisent au geste, dans un volet, dans l'ordre des phrases.
      var proofs = el('ul');
      (draft.sentences || []).forEach(function (sentence) {
        var li = el('li', sentence.text);
        (sentence.sources || []).forEach(function (src) { proofs.appendChild(el('li', src.value + ' : ' + (FIELDS[src.field] || 'champ de la fiche') + ', lu dans la fiche du bien')); });
        (sentence.problems || []).forEach(function (pb) { li.appendChild(el('p', 'À corriger : ' + (SENTENCE_PROBLEMS[pb.code] || 'phrase refusée') + ' (« ' + pb.value + ' »)', 'retard')); });
        ol.appendChild(li);
      });
      text.appendChild(ol);
      if (proofs.firstChild) {
        var from = text.appendChild(el('details'));
        from.appendChild(el('summary', 'D’où vient chaque nombre'));
        from.appendChild(proofs);
      }
      if (draft.stale) text.appendChild(el('p', 'La fiche du bien a changé depuis la validation de ce texte : l’annonce ne peut plus partir. Rédigez-la de nouveau ou corrigez-la, puis validez-la.', 'alerte'));
      else if (draft.validated) text.appendChild(el('p', 'Annonce validée le ' + date(draft.validated.at) + '.', 'fait'));
      else if (ID.test(draft.id)) text.appendChild(button('Valider l’annonce', function () { venteAct('/v1/annonces/brouillons/' + encodeURIComponent(draft.id) + '/validation', 'L’annonce n’est pas validée.'); }));
      // Le pas à faire reste plein : rédiger sans brouillon, valider un brouillon, rédiger de nouveau quand la fiche a changé.
      var again = text.appendChild(button('Rédiger de nouveau', function () { venteAct(base + '/brouillon', 'L’annonce n’a pas pu être rédigée.'); }));
      if (!draft.stale) quiet(again);
      venteCorrection(text, base, draft);
      body.appendChild(text);
    }
    var pub = section('Publication');
    if (status === undefined) pub.appendChild(el('p', 'L’état de la publication n’a pas pu être lu. Réessayez dans un moment.', 'alerte'));
    else if (!status) pub.appendChild(el('p', 'Pas encore publiée : elle part d’elle-même au passage suivant, une fois l’annonce validée et le délai de rétractation fini.', 'doux'));
    else {
      pub.appendChild(el('p', 'Version ' + status.version + ', ' + (LISTING_STATES[status.state] || 'publiée') + (status.priceEur ? ', au prix de ' + price(status.priceEur) : '') + '.'));
      var ch = el('ul', null, 'liste');
      Object.keys(CHANNEL_NAMES).forEach(function (c) { if (status.channels && status.channels[c]) ch.appendChild(el('li', CHANNEL_NAMES[c] + ' : ' + (PUSH[status.channels[c]] || 'inconnu'))); });
      pub.appendChild(ch);
    }
    body.appendChild(pub);
    venteArmoire(body, propertyId);
    body.appendChild(lazyBlock('Remises du moment', '/app/remises.js', 'AIMMO_REMISES', propertyId));
    body.appendChild(lazyBlock('Panneaux du bien', '/app/panneaux.js', 'AIMMO_PANNEAUX', propertyId));
  }
  return { open: openVente, busy: function () { return venteSending; }, wipe: function () { currentVente = null; venteSending = false; ficheBien = armoire = null; } };
};
`;
