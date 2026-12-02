import { OREILLE_JS } from './oreille.ts';

/**
 * L'écran « Clients » de l'application de l'agent (DS003), en morceaux posés dans `fichiers.ts` : son onglet, sa
 * section de page, son chargeur, et son script servi à part (`/app/clients.js`), chargé à la première ouverture pour
 * tenir le budget de l'application [R201].
 *
 * La liste est celle de `GET /v1/fiches` : pour un agent, ses clients seulement, chaque lecture écrite au journal
 * [R16]. Il cherche le nom dans cette liste et le téléphone complet par un POST explicite, sans annuaire de numéros.
 * Il ne garde rien sur l'appareil ; les résultats et le téléphone s'effacent à la sortie et avec la session.
 * Tout texte reçu est posé avec `textContent`.
 */

/** L'onglet, entre la journée et les outils. */
export const CLIENTS_TAB_HTML = `<button id="clients-ouvrir" type="button" class="discret"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.200-5.500 6.500-5.500s5.900 1.900 6.500 5.500M16 4.800a3.500 3.500 0 0 1 0 6.400M18.500 14.900c1.700.9 2.700 2.600 3 5.100"/></svg>Clients</button>
`;

export const CLIENTS_HTML = `<section id="clients" hidden>
<h2 id="clients-titre">Mes clients</h2>
<p id="clients-etat" class="etat" role="status"></p>
<div id="clients-corps"></div>
</section>
`;

/** Le chargeur posé dans le script de l'application : l'écran est servi à part, chargé une fois, jamais gardé. */
export const CLIENTS_JS = `
  /* ---------- DS003 · « Clients » : la liste des clients de l'agent, chargée au premier geste [R16, R201]. ---------- */
  function wipeClients(all) {
    if (toolCache.clients) toolCache.clients.wipe(all);
    clear($('clients-corps'));
    $('clients-etat').textContent = '';
  }
  function openClients() {
    if (!currentKey) return Promise.resolve(false);
    show('clients');
    return withTool('clients', 'AIMMO_CLIENTS', 'clients-etat', 'clients', function (c) { return c.open(); }, function () { return { $: $, el: el, clear: clear, send: send, button: button, down: down, date: date, openFiche: openFiche, session: function () { return session; } }; });
  }
`;

/** Le script différé : noms locaux, téléphone par la porte POST privée [R16, R13]. */
export const CLIENTS_SCRIPT = `'use strict';
globalThis.AIMMO_CLIENTS = function (t) {
  var $ = t.$, el = t.el, clear = t.clear;
  var ID = /^[A-Za-z0-9-]{1,64}$/, SEARCH_ID = /^[A-Za-z0-9_-]{1,64}$/, STEP = 50;
  var all = [], keys = [], shown = STEP, query = '', list = null, count = null;
  var view = 0, generation = 0, busy = false, phoneInput = null, searchButton = null;
  /* Chercher sans tenir compte des accents ni des capitales : « elodie » trouve « Élodie ». */
  function plain(s) { return String(s || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase(); }
  function nameOf(p) { return ((p.first_name || '') + ' ' + (p.last_name || '')).trim() || 'Sans nom'; }
${OREILLE_JS}
  function row(p, heard) {
    var here = view, turn = generation, mine = t.session();
    var b = list.appendChild(el('li')).appendChild(t.button('', function () {
      if (!live(here, mine) || turn !== generation) return;
      wipe();
      return t.openFiche(p.id);
    }));
    b.className = 'secondaire rangee';
    var text = b.appendChild(el('span'));
    text.appendChild(el('strong', nameOf(p)));
    var day = p.last_contact_at ? t.date(p.last_contact_at) : '';
    text.appendChild(el('span', (heard ? 'S’entend pareil. ' : '') + (day ? 'Dernier échange le ' + day : 'Aucun échange noté'), 'doux'));
  }
  function draw() {
    var q = plain(query).trim();
    var exact = q ? all.filter(function (p) { return plain(nameOf(p)).indexOf(q) !== -1; }) : all;
    /* « À l'oreille » : un nom entendu ou dicté se trouve même mal écrit. Après les noms exacts, et dit comme tel. */
    var heard = q ? all.filter(function (p, i) { return exact.indexOf(p) < 0 && heardIn(keys[i], query.trim()); }) : [];
    var found = exact.concat(heard);
    clear(list);
    found.slice(0, shown).forEach(function (p, i) { row(p, i >= exact.length); });
    if (found.length > shown) {
      var rest = found.length - shown, here = view, turn = generation, mine = t.session();
      var more = list.appendChild(el('li')).appendChild(t.button('Voir la suite : ' + rest + (rest > 1 ? ' autres' : ' autre'), function () {
        if (!live(here, mine) || turn !== generation) return;
        shown += STEP; draw();
      }));
      more.className = 'secondaire';
    }
    count.textContent = !all.length ? 'Aucun client pour le moment.' : !found.length ? 'Aucun client à ce nom.' : q ? found.length + ' sur ' + all.length + (heard.length ? ', dont ' + heard.length + ' à l’oreille' : '') : all.length + (all.length > 1 ? ' clients' : ' client');
  }
  function live(here, mine) { return here === view && mine === t.session() && list && count && phoneInput; }
  function invalidate() {
    generation += 1; busy = false;
    if (searchButton) searchButton.removeAttribute('disabled');
  }
  function summaryPage(data) {
    return data && Array.isArray(data.items) && data.items.length <= STEP && typeof data.more === 'boolean' && data.items.every(function (p) {
      return p && typeof p.id === 'string' && SEARCH_ID.test(p.id) && ['firstName', 'lastName', 'lastContactAt'].every(function (key) { return p[key] === null || typeof p[key] === 'string'; });
    });
  }
  function searchPhone(here, mine) {
    // Un ancien bouton ne peut utiliser ni la nouvelle vue, ni la nouvelle connexion.
    if (!live(here, mine) || busy) return false;
    invalidate();
    var turn = generation, state = $('clients-etat');
    clear(list); count.textContent = '';
    if (!phoneInput.value.trim() || phoneInput.value.length > 40) { state.textContent = 'Saisissez un numéro de téléphone complet.'; return false; }
    busy = true; searchButton.setAttribute('disabled', '');
    state.textContent = 'Recherche par téléphone…';
    function done(res) {
      if (!live(here, mine) || turn !== generation || res.gone) return false;
      busy = false; searchButton.removeAttribute('disabled');
      if (res.status === 409) { state.textContent = 'La liste a changé. Relancez la recherche.'; return false; }
      if (res.offline) { state.textContent = 'Pas de réseau. Relancez la recherche.'; return false; }
      if (res.status === 400) { state.textContent = 'Saisissez un numéro de téléphone complet.'; return false; }
      if (res.status === 403) { state.textContent = 'Cette recherche n’est pas autorisée.'; return false; }
      var data = res.body && res.body.data;
      if (!res.ok || !summaryPage(data)) { state.textContent = 'La recherche est indisponible. Réessayez.'; return false; }
      data.items.forEach(function (p) { row({ id: p.id, first_name: p.firstName, last_name: p.lastName, last_contact_at: p.lastContactAt }, false); });
      var n = data.items.length;
      count.textContent = data.more ? n + ' clients affichés. Affinez la recherche.' : n ? n + (n > 1 ? ' clients trouvés.' : ' client trouvé.') : 'Aucun client avec ce numéro.';
      state.textContent = 'Résultats par téléphone.';
      return true;
    }
    return t.send('/v1/fiches/recherche', 'POST', { phone: phoneInput.value }).then(done, function () { return done({ offline: true }); });
  }
  function build(here, mine) {
    var body = $('clients-corps');
    clear(body);
    var label = body.appendChild(el('label', 'Chercher par nom, même comme on l’entend'));
    label.setAttribute('for', 'clients-chercher');
    var input = body.appendChild(el('input'));
    input.setAttribute('id', 'clients-chercher');
    input.setAttribute('type', 'search');
    input.setAttribute('autocomplete', 'off');
    input.value = query;
    input.addEventListener('input', function () {
      if (!live(here, mine)) return;
      invalidate(); phoneInput.value = ''; query = input.value; shown = STEP; draw();
      $('clients-etat').textContent = 'Recherche par nom.';
    });
    var form = body.appendChild(el('form'));
    form.setAttribute('id', 'clients-telephone-form');
    var phoneLabel = form.appendChild(el('label', 'Téléphone complet'));
    phoneLabel.setAttribute('for', 'clients-telephone');
    phoneInput = form.appendChild(el('input'));
    phoneInput.setAttribute('id', 'clients-telephone'); phoneInput.setAttribute('type', 'tel');
    phoneInput.setAttribute('inputmode', 'tel'); phoneInput.setAttribute('autocomplete', 'off'); phoneInput.setAttribute('maxlength', '40');
    phoneInput.addEventListener('input', function () {
      if (!live(here, mine)) return;
      invalidate(); input.value = query = ''; clear(list); count.textContent = '';
      $('clients-etat').textContent = phoneInput.value ? 'Recherche par téléphone. Appuyez sur Rechercher.' : 'Recherche par nom.';
      if (!phoneInput.value) { shown = STEP; draw(); }
    });
    function submit(event) {
      if (event.preventDefault) event.preventDefault();
      if (!live(here, mine)) return;
      input.value = query = '';
      return searchPhone(here, mine);
    }
    form.addEventListener('submit', submit);
    searchButton = form.appendChild(t.button('Rechercher', submit)); searchButton.setAttribute('type', 'submit');
    count = body.appendChild(el('p', '', 'doux'));
    count.setAttribute('role', 'status');
    list = body.appendChild(el('ul', null, 'liste'));
    list.setAttribute('id', 'clients-liste');
  }
  function open() {
    wipe();
    var mine = t.session(), turn = generation, here = view;
    $('clients-etat').textContent = 'Chargement…';
    return t.send('/v1/fiches', 'GET').then(function (res) {
      if (res.gone || mine !== t.session() || here !== view || turn !== generation) return false;
      if (!res.ok || !Array.isArray(res.body.data)) { clear($('clients-corps')); t.down($('clients-etat'), res.offline); return false; }
      $('clients-etat').textContent = '';
      /* Le dernier échange d'abord ; sans échange, par nom. */
      all = res.body.data.filter(function (p) { return p && typeof p.id === 'string' && ID.test(p.id); }).sort(function (a, b) {
        var x = a.last_contact_at || '', y = b.last_contact_at || '';
        return x === y ? nameOf(a).localeCompare(nameOf(b), 'fr') : x < y ? 1 : -1;
      });
      keys = all.map(function (p) { return sound(nameOf(p)); });
      shown = STEP;
      build(here, mine);
      draw();
      return true;
    });
  }
  /* Seul le nom revient avec l'onglet ; un téléphone et ses résultats demandent toujours un nouveau geste. */
  function wipe(everything) {
    view += 1; invalidate();
    if (phoneInput) phoneInput.value = '';
    all = []; keys = []; list = count = phoneInput = searchButton = null;
    clear($('clients-corps')); $('clients-etat').textContent = '';
    if (everything) query = '';
  }
  return { open: open, wipe: wipe };
};
`;
