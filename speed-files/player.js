// Page joueur : connexion par code, attente, épreuve, résultats.
const sb = speedClient(false);
const app = $('#app');
const KEY = 'speed-code';
const POLL_MS = 4000;
let code = store.get('localStorage', KEY);
let timer = null;
let trialKey = null;  // évite de redessiner une épreuve en cours (et d'effacer la saisie)
let view = null;      // éléments de la page une fois connecté

photoLoader = id => must(sb.rpc('speed_photo', { p_code: code, p_player: id }));

const getState = c => must(sb.rpc('speed_state', { p_code: c }));

function showLogin(message = '') {
  clearInterval(timer);
  view = null; trialKey = null;
  const input = h('input', { type: 'text', maxlength: '10', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Code joueur', placeholder: 'CODE' });
  const err = h('p', { class: 'error' }, message);
  const btn = h('button', { type: 'submit', class: 'primary' }, 'Entrer');
  app.replaceChildren(h('div', { class: 'login' },
    h('h1', {}, 'Speed'),
    h('p', { class: 'muted' }, 'Entre le code que l’organisateur t’a envoyé.'),
    h('form', {
      onsubmit: async e => {
        e.preventDefault();
        const c = input.value.trim().toUpperCase();
        if (!c) return input.focus();
        btn.disabled = true; err.textContent = '';
        try {
          const state = await getState(c);
          if (!state) throw new Error('Code inconnu.');
          code = c; store.set('localStorage', KEY, c);
          render(state); poll();
        } catch (ex) { err.textContent = ex.message; btn.disabled = false; }
      },
    }, input, btn, err),
  ));
  input.focus();
}

function logout() {
  if (!confirm('Te déconnecter de ce profil ?')) return;
  store.del('localStorage', KEY); code = null; showLogin();
}

function poll() {
  clearInterval(timer);
  timer = setInterval(() => refresh().catch(() => {}), POLL_MS);
}

async function refresh() {
  const state = await getState(code);
  if (!state) { store.del('localStorage', KEY); code = null; showLogin('Ce code n’est plus valide.'); return; }
  render(state);
}

function buildView() {
  view = {
    event: h('span', { class: 'event' }),
    status: h('section', { class: 'status' }),
    me: h('section', { class: 'me' }),
    trial: h('section', {}),
    results: h('section', {}),
    roster: h('section', {}),
  };
  app.replaceChildren(
    h('header', { class: 'top' }, view.event, h('button', { class: 'link small', onclick: logout }, 'Changer de code')),
    view.status, view.me, view.trial, view.results, view.roster,
  );
}

function render(s) {
  if (!view) buildView();
  document.title = s.title;
  view.event.textContent = s.title;

  const out = s.me.status === 'eliminated';
  const t = s.trial;
  let label = 'Épreuve en attente';
  if (out) label = 'Tu as été éliminé(e)';
  else if (t && !t.submitted) label = 'Épreuve en cours';
  else if (t && t.submitted) label = 'Réponse envoyée — en attente des résultats';
  view.status.className = 'status' + (out ? ' out' : '') + (t && !t.submitted && !out ? ' live' : '');
  view.status.replaceChildren(h('div', { class: 'f' }, 'F' + s.alive), h('div', { class: 'label' }, label));

  view.me.replaceChildren(
    portrait(s.me, 'l'),
    h('div', {}, h('div', { class: 'name' }, s.me.character || s.me.name), h('div', { class: 'muted' }, s.me.character ? s.me.name : '')),
  );

  // Épreuve : redessinée seulement si elle change.
  const key = out || !t ? 'none' : `${t.id}:${t.submitted}`;
  if (key !== trialKey) {
    trialKey = key;
    view.trial.replaceChildren();
    if (key !== 'none') renderTrial(t);
  }

  renderResults(s.results, s.roster);

  view.roster.replaceChildren(
    h('h2', {}, `Participants — ${s.alive} / ${s.total}`),
    h('div', { class: 'roster' }, s.roster.map(p => h('div', { class: 'cell' + (p.status === 'eliminated' ? ' out' : '') },
      portrait(p),
      h('div', { class: 'n' }, p.character || p.name),
      h('div', { class: 'c' }, p.character ? p.name : ''),
    ))),
  );
}

function renderTrial(t) {
  const box = h('div', { class: 'trial' }, h('h3', {}, t.title));
  view.trial.append(box);
  if (t.submitted) {
    box.append(h('p', { class: 'done' }, 'Ta réponse est enregistrée. Les résultats seront annoncés par l’organisateur.'));
    return;
  }
  const type = window.SPEED_TYPES[t.type];
  if (!type) { box.append(h('p', { class: 'error' }, 'Type d’épreuve inconnu. Recharge la page.')); return; }
  const err = h('p', { class: 'error' });
  const body = h('div', {});
  box.append(body, err);
  type.render(body, t.config || {}, async answer => {
    err.textContent = '';
    try {
      await must(sb.rpc('speed_submit', { p_code: code, p_trial: t.id, p_answer: answer }));
      await refresh();
    } catch (e) { err.textContent = e.message; throw e; }
  });
}

function renderResults(r, roster) {
  if (!r) { view.results.replaceChildren(); return; }
  const byId = new Map(roster.map(p => [p.id, p]));
  view.results.replaceChildren(
    h('h2', {}, `Résultats — ${r.title}`),
    h('table', {}, h('tbody', {}, (r.rows || []).map(row => {
      const p = byId.get(row.id) || { id: row.id, name: row.name, character: row.character, status: 'eliminated' };
      return h('tr', { class: p.status === 'eliminated' ? 'out' : '' },
        h('td', { class: 'num' }, row.rank ?? '—'),
        h('td', {}, h('div', { class: 'who' }, portrait(p, 's'), p.character || p.name)),
        h('td', { class: 'r muted' }, row.submitted ? formatTime(row.timeMs) : 'pas de réponse'),
      );
    }))),
  );
}

if (code) refresh().then(() => { if (code) poll(); }).catch(() => showLogin('Connexion impossible, réessaie.'));
else showLogin();
