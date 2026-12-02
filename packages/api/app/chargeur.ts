/**
 * BR69 · Le chargeur commun des blocs de la fiche servis à part [R201]. Un bloc dit son bouton, son script, le nom que ce
 * script pose (retiré aussitôt lu) et, s'il le faut, la classe de son état ; l'outil fait est une fonction, ou a `open`.
 * Rien n'est lu avant le geste. Le script est chargé une fois pour toute la session : les fiches suivantes reprennent
 * l'outil déjà fait. Passent par lui : « Appels reçus » (BR61), « Notes vocales » (BR62), « Réclamations » (BR69),
 * « Dates connues » (G15), « Recommandation d’un proche » (X22), « Remises du moment » (BR73) et « Panneaux du bien » (BR104), pour que l'application tienne son budget.
 */
export const CHARGEUR_JS = `
  var lazyTools = {}, lazyMakers = {};
  function lazyBlock(label, src, name, personId, cls, lease) {
    var box = el('section', null, 'bloc'), said = el('p', null, 'etat' + (cls ? ' ' + cls : '')), corps = el('div');
    var owned = null;
    function live() { return !lease || lease.live(); }
    function tools() {
      var context = { el: el, clear: clear, send: send, button: button, field: field, checkbox: checkbox, projects: PROJECTS, date: date, hour: hour, session: function () { return session; } };
      return lease ? lease.tools(context) : context;
    }
    function run() { if (!live()) return; var x = lease ? owned : lazyTools[src]; return typeof x === 'function' ? x(personId, corps, said) : x.open(personId, corps, said); }
    said.setAttribute('role', 'status');
    var b = button(label, function () {
      if (!live()) return;
      if (lease && lazyMakers[src] && !owned) owned = lazyMakers[src](tools());
      if (lease ? owned : lazyTools[src]) return run();
      var mine = session, s = document.createElement('script');
      b.disabled = true;
      said.textContent = 'Chargement…';
      s.setAttribute('src', src);
      s.addEventListener('load', function () {
        var make = globalThis[name];
        try { delete globalThis[name]; } catch (e) { /* rien */ }
        if (lease && !live()) return;
        b.disabled = false;
        if (mine !== session) return;
        if (typeof make !== 'function') { said.textContent = 'Indisponible pour le moment. Réessayez dans un moment.'; return; }
        if (lease) { lazyMakers[src] = make; owned = make(tools()); } else lazyTools[src] = make(tools());
        run();
      });
      s.addEventListener('error', function () { if (lease && !live()) return; b.disabled = false; if (mine === session) said.textContent = 'Pas de réseau. Réessayez dans un moment.'; });
      $('fiche').appendChild(s);
    });
    b.className = 'secondaire';
    box.appendChild(b);
    box.appendChild(said);
    box.appendChild(corps);
    return box;
  }
`;
