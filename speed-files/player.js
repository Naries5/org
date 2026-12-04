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
let last = null;      // dernier état reçu
let offset = 0;       // heure serveur - heure locale

photoLoader = id => must(sb.rpc('speed_photo', { p_code: code, p_player: id }));
charLoader = name => must(sb.rpc('speed_character_photo', { p_code: code, p_name: name }));

const getState = c => must(sb.rpc('speed_state', { p_code: c }));
const teamNames = s => s.roster ? s.roster.map(p => p.team) : [s.me.team];
const ordinal = n => n === 1 ? '1re' : n + 'e';

function showLogin(message = '') {
  clearTimeout(timer);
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

// Mise à jour régulière : plus rapide pendant le vote et le dépouillement.
function poll() {
  clearTimeout(timer);
  const fast = last && ['vote', 'reveal', 'result'].includes(last.phase);
  timer = setTimeout(() => refresh().catch(() => {}).finally(() => { if (code) poll(); }), fast ? 2000 : POLL_MS);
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
    countdown: h('section', { class: 'card countdown', hidden: true }),
    flow: h('div', {}),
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
    h('main', { class: 'page' }, view.status, view.countdown, view.flow, view.trial, view.me, view.results, view.roster),
    h('footer', { class: 'foot' }, h('a', { href: '/' }, 'ORG-Central')),
  );
}

function render(s) {
  if (!view) buildView();
  last = s;
  offset = Date.parse(s.now) - Date.now();
  document.title = `F${s.alive} · ${s.title}`;
  view.title.textContent = s.title;

  // Statut
  const out = s.me.status === 'eliminated';
  const t = s.trial;
  let label = 'Épreuve en attente', sub = 'Reste sur cette page : l’épreuve s’affichera ici dès son lancement.';
  const waiting = !s.started && !out;
  if (waiting) { label = 'La speed n’a pas encore commencé'; sub = s.starts_at ? 'Début ' + formatDate(s.starts_at) + '.' : 'La date sera annoncée par l’organisateur.'; }
  else if (out) { label = 'Tu as été éliminé(e)'; sub = 'Merci d’avoir joué ! Tu peux continuer à suivre la speed.'; }
  else if (t && !t.submitted) { label = 'Épreuve en cours'; sub = 'À toi de jouer !'; }
  else if (t && t.submitted) { label = 'Réponse envoyée'; sub = 'En attente des résultats.'; }
  else if (s.phase === 'immunity') { label = 'Annonce des immunisés'; sub = s.me.immune ? 'Tu es immunisé(e) pour ce conseil !' : 'Découvre qui est protégé ce tour-ci.'; }
  else if (s.phase === 'talk') { label = 'Temps de parole'; sub = 'Rendez-vous sur Discord pour discuter avant le conseil.'; }
  else if (s.phase === 'vote') { label = s.vote && s.vote.voted ? 'Vote enregistré' : 'Conseil : à toi de voter'; sub = s.vote && s.vote.voted ? 'Attends le dépouillement.' : 'Choisis un joueur, puis écris son nom sur ton bulletin.'; }
  else if (s.phase === 'reveal') { label = 'Dépouillement'; sub = 'Les bulletins sont révélés un par un.'; }
  else if (s.phase === 'result') { label = 'Résultat du conseil'; sub = ''; }
  view.status.className = 'card status' + (out ? ' out' : '');
  view.status.replaceChildren(
    h('div', { class: 'f' }, 'F' + s.alive),
    h('div', {}, h('div', { class: 'label' }, t && !t.submitted && !out ? h('span', { class: 'pulse' }) : null, label), h('div', { class: 'sub' }, sub)),
  );
  view.countdown.hidden = !(waiting && s.starts_at && Date.parse(s.starts_at) > Date.now() + offset);
  tick();
  renderFlow(s);

  // Mon profil
  view.me.replaceChildren(
    portrait(s.me, 'l'),
    h('div', {},
      h('div', { class: 'who-label' }, 'Tu incarnes'),
      h('div', { class: 'char' },
        s.me.character ? charPortrait(s.me.character, s.me.character_v, 's') : null,
        h('div', {}, h('div', { class: 'char-name' }, s.me.character || '—'), h('div', { class: 'discord' }, s.me.name)),
      ),
      out ? null : h('div', { class: 'tags' },
        teamBadge(s.me.team, teamNames(s)),
        s.me.immune ? h('span', { class: 'badge immune' }, '🛡 Immunisé au prochain conseil') : null,
        s.me.extra_votes > 0 ? h('span', { class: 'badge votes' }, `+${s.me.extra_votes} vote${s.me.extra_votes > 1 ? 's' : ''} contre toi au conseil`) : null),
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
          h('div', {}, mine.rank ? `sur ${mine.of || r.count}${mine.team ? ' dans ' + mine.team : ` participant${(mine.of || r.count) > 1 ? 's' : ''}`}` : 'Pas de réponse envoyée', mine.submitted ? h('div', { class: 'muted small' }, 'Temps : ' + formatTime(mine.timeMs)) : null))
      : h('p', { class: 'muted' }, 'Tu ne participais pas à cette épreuve.')));
    return;
  }
  const byId = new Map((s.roster || []).map(p => [p.id, p]));
  view.results.replaceChildren(h('section', { class: 'card' }, head,
    h('table', {}, h('tbody', {}, (r.rows || []).flatMap((row, i, all) => {
      const p = byId.get(row.id) || { id: row.id, name: row.name, character: row.character, status: 'eliminated' };
      const head = row.team && (i === 0 || all[i - 1].team !== row.team)
        ? [h('tr', { class: 'group' }, h('td', { colspan: '3' }, teamBadge(row.team, (r.rows || []).map(x => x.team))))] : [];
      return [...head, h('tr', { class: (p.status === 'eliminated' ? 'out ' : '') + (row.id === s.me.id ? 'mine' : '') },
        h('td', { class: 'num' }, row.rank ? ordinal(row.rank) : '—'),
        h('td', {}, h('div', { class: 'who' }, charPortrait(p.character, p.character_v, 'xs', p.status === 'eliminated'), p.character || p.name)),
        h('td', { class: 'r muted' }, row.submitted ? formatTime(row.timeMs) : 'pas de réponse'),
      )];
    })))));
}

function renderRoster(s) {
  if (!s.revealed) {
    view.roster.replaceChildren(h('div', { class: 'hidden-cast' }, h('span', { class: 'q' }, '?'),
      h('div', {}, h('strong', { style: 'color:var(--ink)' }, 'Cast secret'), h('div', { class: 'small' }, `${s.size} participants. Le cast sera révélé plus tard.`))));
    return;
  }
  const cell = p => h('div', { class: 'cell' + (p.status === 'eliminated' ? ' out' : '') },
    p.character_v ? charPortrait(p.character, p.character_v, '', p.status === 'eliminated') : portrait(p),
    h('div', { class: 'n' }, p.character || p.name, p.immune && p.status !== 'eliminated' ? ' 🛡' : ''),
    h('div', { class: 'c' }, p.character ? p.name : ''),
  );
  const names = teamNames(s);
  const teams = [...new Set(s.roster.filter(p => p.status !== 'eliminated').map(p => p.team).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  const groups = teams.length
    ? [...teams.map(tn => [teamBadge(tn, names), s.roster.filter(p => p.team === tn && p.status !== 'eliminated')]),
       [h('span', { class: 'badge out' }, 'Éliminés'), s.roster.filter(p => p.status === 'eliminated')]].filter(g => g[1].length)
    : [[null, s.roster]];
  view.roster.replaceChildren(
    h('div', { class: 'card-title' }, h('span', {}, 'Participants'), h('span', {}, `F${s.alive}`)),
    ...groups.flatMap(([title, list]) => [title ? h('div', { class: 'team-title' }, title) : null, h('div', { class: 'roster' }, list.map(cell))]),
  );
}

// Date en toutes lettres, à l'heure du joueur.
function formatDate(iso) {
  const d = new Date(iso);
  const day = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const time = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', ' h ');
  return `le ${day} à ${time}`;
}

// Décompte avant le début, mis à jour chaque seconde.
function tick() {
  if (!view || view.countdown.hidden || !last || !last.starts_at) return;
  let left = Math.max(0, Math.floor((Date.parse(last.starts_at) - (Date.now() + offset)) / 1000));
  if (left === 0) { view.countdown.hidden = true; refresh().catch(() => {}); return; }
  const parts = [[Math.floor(left / 86400), 'jours'], [Math.floor(left / 3600) % 24, 'heures'], [Math.floor(left / 60) % 60, 'minutes'], [left % 60, 'secondes']];
  view.countdown.replaceChildren(
    h('div', { class: 'card-title' }, 'Début de la speed dans'),
    h('div', { class: 'cd' }, parts.map(([n, u]) => h('div', { class: 'cd-box' }, h('b', {}, String(n).padStart(2, '0')), h('span', {}, u)))),
  );
}
setInterval(tick, 1000);

if (code) refresh().then(() => { if (code) poll(); }).catch(() => showLogin('Connexion impossible, réessaie.'));
else showLogin();
