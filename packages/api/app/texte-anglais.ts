import { TRANSLATION_LIMITS } from '../../core/src/annonces/traductions.ts';

/** DS073b1 · écrire et relire l'anglais du bien par HX05, sans publication ni service extérieur. */
export const TEXTE_ANGLAIS_HTML = `<section id="anglais" hidden>
<button id="anglais-retour" type="button" class="retour">Retour</button>
<h2 id="anglais-titre">Texte anglais</h2>
<p id="anglais-bien" class="doux"></p>
<p id="anglais-etat" class="etat" role="status"></p>
<div id="anglais-corps"></div>
</section>`;

export const TEXTE_ANGLAIS_JS = `
  function wipeEnglish() {
    if (toolCache['texte-anglais']) toolCache['texte-anglais'].wipe();
    clear($('anglais-corps')); $('anglais-etat').textContent = '';
  }
  function openEnglish(id, reference) {
    if (!currentKey || !ID.test(id)) return Promise.resolve(false);
    show('anglais', [id, reference]);
    return withTool('texte-anglais', 'AIMMO_TEXTE_ANGLAIS', 'anglais-etat', 'anglais', function (c) { return c.open(id); }, function () { return { $: $, el: el, clear: clear, send: send, button: button, field: field, checkbox: checkbox, session: function () { return session; } }; });
  }
`;

export const TEXTE_ANGLAIS_SCRIPT = `'use strict';
globalThis.AIMMO_TEXTE_ANGLAIS = function (t) {
  var $ = t.$, el = t.el, clear = t.clear, field = t.field;
  var current = null, seq = 0, busy = null, controls = [];
  function body() { return $('anglais-corps'); }
  function state(s) { $('anglais-etat').textContent = s; }
  function button(text, action) { var b = t.button(text, action); controls.push(b); return b; }
  function path() { return '/v1/annonces/' + encodeURIComponent(current) + '/anglais'; }
  function why(res) {
    var codes = {
      stale_listing: 'Le français a changé. Relisez la situation avant de corriger l’anglais.',
      stale_languages: 'Vos langues ont changé depuis cette lecture. Relisez la situation avant de les enregistrer.',
      langue_non_parlee: 'L’anglais doit être déclaré par l’agent du bien ou relu par un agent désigné.',
      refused_text: 'Le texte ne passe pas le contrôle. Gardez les nombres, leurs unités et leur ordre, sans nom de client ni adresse.',
      already_validated: 'Ce texte est déjà validé. Relisez la situation.',
      not_latest: 'Un texte anglais plus récent existe. Relisez la situation.',
      no_listing: 'Validez d’abord le texte français de l’annonce.',
    };
    return res.offline ? 'Pas de réseau. Réessayez dans un moment.' : res.status === 403 ? 'Cette action n’est pas dans vos droits.' : codes[res.body && res.body.code] || 'Rien n’est enregistré. Réessayez dans un moment.';
  }
  function gesture(action) {
    return function () {
      if (busy) return Promise.resolve(false);
      var me = busy = {}, session = t.session();
      return Promise.resolve(action()).then(function (r) { if (busy === me) busy = null; return r; }, function () { if (busy === me) { busy = null; if (session === t.session()) state('Rien n’est enregistré. Réessayez dans un moment.'); } return false; });
    };
  }
  function post(url, input) {
    var mine = seq, session = t.session(), held = controls.slice();
    function release() { held.forEach(function (c) { c.disabled = false; }); }
    held.forEach(function (c) { c.disabled = true; });
    return t.send(url, 'POST', input).then(function (res) {
      release();
      if (res.gone || mine !== seq || session !== t.session()) return false;
      if (!res.ok) { state(why(res)); return false; }
      return load('Enregistré.');
    }, function () { release(); if (mine === seq && session === t.session()) state('Pas de réseau. Réessayez dans un moment.'); return false; });
  }
  function check(box, id, label, value) { var c = t.checkbox(box, id, label); controls.push(c); c.checked = !!value; return c; }
  function source(box, label, text, language) {
    box.appendChild(el('h3', label));
    var p = box.appendChild(el('p', text, 'texte'));
    p.setAttribute('lang', language);
  }
  function draw(data) {
    var box = body(); clear(box); controls = [];
    var refresh = box.appendChild(button('Relire la situation', gesture(function () { return load(); }))); refresh.className = 'discret';
    box.appendChild(el('p', 'Ce texte se relit avant publication. Le prix et les informations obligatoires restent ceux de l’annonce française.', 'doux'));
    var spoken = Array.isArray(data.languages) ? data.languages : [];
    var declaration = box.appendChild(el('details'));
    declaration.appendChild(el('summary', spoken.indexOf('en') !== -1 ? 'Anglais déclaré' : 'Déclarer ma pratique de l’anglais'));
    if (spoken.indexOf('en') === -1) declaration.setAttribute('open', '');
    var english = check(declaration, 'anglais-parle', 'Je parle anglais et peux relire ce texte', spoken.indexOf('en') !== -1);
    var declare = declaration.appendChild(button('Enregistrer ma langue', gesture(function () {
      var langs = spoken.filter(function (l) { return l !== 'en'; });
      if (english.checked) langs.push('en');
      return post('/v1/annonces/langues', { languages: langs, expectedSeq: data.languageSeq });
    }))); declare.className = 'secondaire';
    if (!data.source) { box.appendChild(el('p', 'Validez d’abord le texte français de l’annonce.')); return; }
    source(box, 'Titre français validé', data.source.title, 'fr');
    source(box, 'Texte français validé', data.source.body, 'fr');
    if (data.publication) {
      source(box, 'Informations obligatoires publiées en français', data.publication.mentions || 'Non communiquées', 'fr');
      if (data.publication.priceEur !== null) box.appendChild(el('p', 'Prix publié : ' + String(data.publication.priceEur).replace(/\\B(?=(\\d{3})+(?!\\d))/g, ' ') + ' €', 'doux'));
      box.appendChild(el('p', data.publication.currentEnglish ? 'Le texte anglais est relu pour la dernière version publiée.' : 'Aucun texte anglais relu ne correspond à la dernière version publiée.', 'doux'));
    } else box.appendChild(el('p', 'L’annonce française n’est pas encore publiée.', 'doux'));
    var tr = data.translation;
    if (data.canWrite) {
      box.appendChild(el('p', 'Gardez les nombres, leurs unités et leur ordre. Aucune adresse ni nom de client.'));
      var title = field(box, 'anglais-en-titre', 'Titre anglais'), text = field(box, 'anglais-texte', 'Texte anglais', 'textarea');
      controls.push(title, text);
      title.setAttribute('lang', 'en'); text.setAttribute('lang', 'en');
      title.setAttribute('maxlength', '${TRANSLATION_LIMITS.title}'); text.setAttribute('maxlength', '${TRANSLATION_LIMITS.body}');
      title.value = tr ? tr.title : ''; text.value = tr ? tr.body : '';
      var save = box.appendChild(button('Enregistrer le texte anglais', gesture(function () { return post(path(), { sourceId: data.source.id, title: title.value, body: text.value }); })));
      if (tr && !tr.validated && tr.draftId === data.source.id && data.canValidate) save.className = 'secondaire';
    } else if (tr) { source(box, 'Titre anglais à relire', tr.title, 'en'); source(box, 'Texte anglais à relire', tr.body, 'en'); }
    if (!tr) return;
    if (tr.draftId !== data.source.id) { box.appendChild(el('p', 'Ce texte anglais vient d’un français précédent. Corrigez-le sur le français affiché avant de le relire.')); return; }
    if (tr.validated) { box.appendChild(el('p', 'Texte relu le ' + new Date(tr.validated.at).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' }) + '.', 'doux')); return; }
    if (!data.canValidate) { box.appendChild(el('p', 'Seul l’agent immobilier habilité valide ce texte.')); return; }
    var read = check(box, 'anglais-relu', 'J’ai relu le titre et le texte anglais face au français affiché', false);
    box.appendChild(button('Valider le texte relu', gesture(function () {
      if (data.canWrite && (title.value !== tr.title || text.value !== tr.body)) { state('Enregistrez vos modifications avant de valider le texte relu.'); return false; }
      if (english.checked !== (spoken.indexOf('en') !== -1)) { state('Enregistrez votre déclaration de langue avant de valider le texte relu.'); return false; }
      if (!read.checked) { state('Relisez le titre et le texte, puis cochez votre relecture.'); return false; }
      return post('/v1/annonces/traductions/' + encodeURIComponent(tr.id) + '/validation');
    })));
  }
  function load(said) {
    var mine = ++seq, session = t.session(); clear(body()); controls = []; state('Chargement…');
    return t.send(path(), 'GET').then(function (res) {
      if (res.gone || mine !== seq || session !== t.session()) return false;
      if (!res.ok || !res.body || !res.body.data) { state(why(res)); body().appendChild(button('Relire la situation', gesture(function () { return load(); }))); return false; }
      state(said || ''); draw(res.body.data); return true;
    });
  }
  function wipe() { seq += 1; busy = null; current = null; controls = []; clear(body()); state(''); }
  function open(id) { wipe(); if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return Promise.resolve(false); current = id; return load(); }
  return { open: open, wipe: wipe };
};`;
