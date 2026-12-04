// Page joueur : connexion par code, attente, épreuve, résultats.
const sb = speedClient(false);
const app = $('#app');
const KEY = 'speed-code';
const POLL_MS = 4000;
const BANNER = '/speed-files/img/banniere-1.jpg';
const LOGIN_BG = '/speed-files/img/banniere-2.jpg';
let code = store.get('localStorage', KEY);
let timer = null;
let trialKey = null;  // évite de redessiner une épreuve en cours (et d'effacer la saisie)
let view = null;      // éléments de la page une fois connecté

photoLoader = id => must(sb.rpc('speed_photo', { p_code: code, p_player: id }));
charLoader = name => must(sb.rpc('speed_character_photo', { p_code: code, p_name: name }));

const getState = c => must(sb.rpc('speed_state', { p_code: c }));
const ordinal = n => n === 1 ? '1re' : n + 'e';

function showLogin(message = '') {
  clearInterval(timer);
  view = null; trialKey = null;
  document.title = 'Speed · ORG-Central';
  const input = h('input', { type: 'text', maxlength: '10', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Code joueur', placeholder: 'CODE' });
  const err = h('p', { class: 'error' }, message);
  const btn = h('button', { type: 'submit', class: 'accent' }, 'Entrer');
  app.replaceChildren(h('div', { class: 'login-screen', style: `background-image:url(${LOGIN_BG})` },
    h('div', { class: 'login-card' },
      h('div', { class: 'kicker' }, 'ORG-Central · Speed'),
      h('h1', {}, 'Bienvenue'),
      h('p', { class: 'muted' }, 'Entre le code que l’organisateur t’a envoyé en message privé.'),
      h('form', {
        onsubmit: async e => {
          e.preventDefault();
          const c = input.value.trim().toUpperCase();
          if (!c) return input.focus();
          btn.disabled = true; err.textContent = '';
          try {
            const state = await getState(c);
            if (!state) throw new Error('Code inconnu. Vérifie-le et réessaie.');
            code = c; store.set('localStorage', KEY, c);
            render(state); poll();
          } catch (ex) { err.textContent = ex.message; btn.disabled = false; }
        },
      }, input, btn, err),
    ),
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
    title: h('h1', {}),
    status: h('section', { class: 'card status' }),
    me: h('section', { class: 'card me' }),
    trial: h('div', {}),
    results: h('div', {}),
    roster: h('section', { class: 'card' }),
  };
  app.replaceChildren(
    h('header', { class: 'hero', style: `background-image:url(${BANNER})` },
      h('div', { class: 'hero-inner' },
        h('div', {}, h('div', { class: 'kicker' }, 'ORG-Central · Speed'), view.title),
        h('div', { class: 'hero-actions' }, h('button', { class: 'small', onclick: logout }, 'Changer de code')),
      ),
    ),
    h('main', { class: 'page' }, view.status, view.me, view.trial, view.results, view.roster),
    h('footer', { class: 'foot' }, h('a', { href: '/' }, 'ORG-Central')),
  );
}

function render(s) {
  if (!view) buildView();
  document.title = `F${s.alive} · ${s.title}`;
  view.title.textContent = s.title;

  // Statut
  const out = s.me.status === 'eliminated';
  const t = s.trial;
  let label = 'Épreuve en attente', sub = 'Reste sur cette page : l’épreuve s’affichera ici dès son lancement.';
  if (out) { label = 'Tu as été éliminé(e)'; sub = 'Merci d’avoir joué ! Tu peux continuer à suivre la speed.'; }
  else if (t && !t.submitted) { label = 'Épreuve en cours'; sub = 'À toi de jouer !'; }
  else if (t && t.submitted) { label = 'Réponse envoyée'; sub = 'En attente des résultats.'; }
  view.status.className = 'card status' + (out ? ' out' : '');
  view.status.replaceChildren(
    h('div', { class: 'f' }, 'F' + s.alive),
    h('div', {}, h('div', { class: 'label' }, t && !t.submitted && !out ? h('span', { class: 'pulse' }) : null, label), h('div', { class: 'sub' }, sub)),
  );

  // Mon profil
  view.me.replaceChildren(
    portrait(s.me, 'l'),
    h('div', {},
      h('div', { class: 'who-label' }, 'Tu incarnes'),
      h('div', { class: 'char' },
        s.me.character ? charPortrait(s.me.character, s.me.character_v, 's') : null,
        h('div', {}, h('div', { class: 'char-name' }, s.me.character || '—'), h('div', { class: 'discord' }, s.me.name)),
      ),
    ),
  );

  // Épreuve : redessinée seulement si elle change.
  const key = out || !t ? 'none' : `${t.id}:${t.submitted}`;
  if (key !== trialKey) {
    trialKey = key;
    view.trial.replaceChildren();
    if (key !== 'none') renderTrial(t);
  }

  renderResults(s);
  renderRoster(s);
}

function renderTrial(t) {
  const box = h('section', { class: 'card live trial' }, h('div', { class: 'card-title' }, 'Épreuve'), h('h3', {}, t.title));
  view.trial.append(box);
  if (t.submitted) {
    box.className = 'card trial';
    box.append(h('div', { class: 'done' }, h('span', { class: 'tick' }, '✓'), 'Ta réponse est enregistrée. Les résultats seront annoncés par l’organisateur.'));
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

function renderResults(s) {
  const r = s.results;
  if (!r) { view.results.replaceChildren(); return; }
  const head = h('div', { class: 'card-title' }, h('span', {}, 'Résultats — ' + r.title));
  // Cast caché : seulement sa propre place.
  if (!s.revealed) {
    const mine = (r.rows || [])[0];
    view.results.replaceChildren(h('section', { class: 'card' }, head, mine
      ? h('div', { class: 'myrank' },
          mine.rank ? h('div', { class: 'big' }, String(mine.rank), h('sup', {}, mine.rank === 1 ? 're' : 'e')) : h('div', { class: 'big' }, '—'),
          h('div', {}, mine.rank ? `sur ${r.count} participant${r.count > 1 ? 's' : ''}` : 'Pas de réponse envoyée', mine.submitted ? h('div', { class: 'muted small' }, 'Temps : ' + formatTime(mine.timeMs)) : null))
      : h('p', { class: 'muted' }, 'Tu ne participais pas à cette épreuve.')));
    return;
  }
  const byId = new Map((s.roster || []).map(p => [p.id, p]));
  view.results.replaceChildren(h('section', { class: 'card' }, head,
    h('table', {}, h('tbody', {}, (r.rows || []).map(row => {
      const p = byId.get(row.id) || { id: row.id, name: row.name, character: row.character, status: 'eliminated' };
      return h('tr', { class: (p.status === 'eliminated' ? 'out ' : '') + (row.id === s.me.id ? 'mine' : '') },
        h('td', { class: 'num' }, row.rank ? ordinal(row.rank) : '—'),
        h('td', {}, h('div', { class: 'who' }, charPortrait(p.character, p.character_v, 'xs', p.status === 'eliminated'), p.character || p.name)),
        h('td', { class: 'r muted' }, row.submitted ? formatTime(row.timeMs) : 'pas de réponse'),
      );
    })))));
}

function renderRoster(s) {
  if (!s.revealed) {
    view.roster.replaceChildren(h('div', { class: 'hidden-cast' }, h('span', { class: 'q' }, '?'),
      h('div', {}, h('strong', { style: 'color:var(--ink)' }, 'Cast secret'), h('div', { class: 'small' }, `${s.size} participants. Le cast sera révélé plus tard.`))));
    return;
  }
  view.roster.replaceChildren(
    h('div', { class: 'card-title' }, h('span', {}, 'Participants'), h('span', {}, `F${s.alive}`)),
    h('div', { class: 'roster' }, s.roster.map(p => h('div', { class: 'cell' + (p.status === 'eliminated' ? ' out' : '') },
      p.character_v ? charPortrait(p.character, p.character_v, '', p.status === 'eliminated') : portrait(p),
      h('div', { class: 'n' }, p.character || p.name),
      h('div', { class: 'c' }, p.character ? p.name : ''),
    ))),
  );
}

if (code) refresh().then(() => { if (code) poll(); }).catch(() => showLogin('Connexion impossible, réessaie.'));
else showLogin();
