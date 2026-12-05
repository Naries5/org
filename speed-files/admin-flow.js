// Panneau admin « Déroulé » : phase affichée aux joueurs, temps de parole, suivi des votes, dépouillement.
const FLOW_HINTS = {
  cast: 'Clique sur les joueurs un par un pour les révéler : chaque joueur révélé apparaît sur l’écran de tout le monde.',
  shuffle: 'Lance le mélange : les équipes sont tirées au sort et apparaissent joueur par joueur chez tout le monde, avec une petite animation.',
  ftc: 'Les joueurs voient « FTC » : la finale se passe sur Discord.',
  pregame: 'Le décompte, puis « La speed va commencer incessamment sous peu » quand il arrive à 0.',
  trial: 'Chaque joueur démarre l’épreuve quand il veut (son chrono part à son clic). Quand tout le monde a fini, termine l’épreuve : le classement est publié.',
  immunity: 'Les joueurs voient qui est immunisé. Donne les immunités dans le menu Joueurs.',
  talk: 'Les joueurs voient un compte à rebours : temps de parole sur Discord.',
  vote: 'Chaque joueur en vie choisit un joueur de son conseil et écrit son nom sur le bulletin.',
  reveal: 'Le vote est fermé. Clique sur les bulletins pour les révéler un par un : les joueurs les voient apparaître. Marque ensuite qui est éliminé.',
  result: 'Les joueurs voient qui a été éliminé à ce conseil.',
};
const ballotCache = new Map();
const loadBallot = id => {
  if (!ballotCache.has(id)) ballotCache.set(id, sb.from('speed_votes').select('ballot').eq('id', id).single().then(r => (r.data || {}).ballot || null));
  return ballotCache.get(id);
};
const playerById = id => state.players.find(p => p.id === id) || { id, name: '?', character: '', status: 'eliminated', photo_v: 0 };
const setPhase = (phase, minutes, data) => () => must(sb.rpc('speed_set_phase', { p_event: eventId, p_phase: phase, p_minutes: minutes ?? null, p_data: data ?? null }));
// Équipes qui vont au conseil (choisies avant d'ouvrir le vote) ; vide = toutes.
let councilPick = null;
let flowBuilt = false;

// Conseils : une équipe = un conseil (un seul après le merge).
function councilTeams() {
  const only = (ev().phase_data || {}).councils;
  const teams = new Set(only && ['vote', 'reveal', 'result'].includes(ev().phase) ? only : alive().map(p => p.team || null));
  state.votes.forEach(v => teams.add(v.team || null));
  return [...teams].sort((a, b) => (a || '').localeCompare(b || '', 'fr'));
}
const councilTitle = team => team ? teamBadge(team, allTeams()) : h('strong', {}, 'Conseil');

const tours = () => (ev().tours && ev().tours.length ? ev().tours : DEFAULT_TOURS);
const tourOf = n => tours().find(t => t.n === n);

function buildFlow() {
  buildPreview();
  flowBuilt = true;
}

function stepClick(ph) {
  const msg = ph === 'vote' && ev().phase !== 'vote' ? `Ouvrir le conseil n°${(ev().round || 0) + 1} ? Les joueurs pourront voter.`
    : ph === 'reveal' ? 'Fermer le vote et passer au dépouillement ?'
    : ph === 'result' ? (((ev().phase_data || {}).eliminated || []).length ? 'Annoncer le résultat ? Les joueurs marqués seront éliminés.' : 'Annoncer le résultat sans élimination ?')
    : ph === 'talk' ? `Lancer ${$('#talk-min').value} minutes de temps de parole ?` : null;
  const teams = teamsOf();
  const data = ph === 'vote' && teams.length && councilPick && councilPick.length && councilPick.length < teams.length ? { councils: councilPick } : null;
  act(setPhase(ph, ph === 'talk' ? parseInt($('#talk-min').value, 10) || 10 : null, data), msg && data ? msg.replace(' ?', ` (${data.councils.join(', ')} uniquement) ?`) : msg);
}

// Épreuve prévue pour le tour en cours (Programme).
const plannedTrial = () => { const t = tourOf(ev().tour || 0); return t && t.trial_id ? state.trials.find(x => x.id === t.trial_id) : null; };
async function launchTrial(t) {
  await act(async () => {
    await must(sb.rpc('speed_trial_action', { p_trial: t.id, p_action: 'launch', p_results: null }));
    await setPhase('trial')();
  }, `Lancer l’épreuve « ${t.title} » pour les ${alive().length} joueurs en vie ?`);
}
// Terminer l'épreuve et publier le classement d'un coup.
async function endTrial(t) {
  await act(async () => {
    await must(sb.rpc('speed_trial_action', { p_trial: t.id, p_action: 'close', p_results: null }));
    await load();
    const fresh = state.trials.find(x => x.id === t.id) || t;
    await must(sb.rpc('speed_trial_action', { p_trial: t.id, p_action: 'publish', p_results: publicRows(ranking(fresh)) }));
    flash('Épreuve terminée, classement publié ✓');
  }, `Terminer « ${t.title} » et publier le classement ? Plus personne ne pourra répondre.`);
}

// Commencer un tour : remet immunités et votes en plus à zéro, retire les équipes au merge, puis première étape du tour.
async function startTour(n) {
  const t = tourOf(n), prev = tourOf(n - 1);
  const merge = t && prev && t.block === 'Merge' && prev.block !== 'Merge';
  const label = t ? `le tour ${n} (${t.label}${t.theme ? ' · ' + t.theme : ''})` : `le tour ${n}`;
  await act(async () => {
    if (!(ev().tours && ev().tours.length)) await must(sb.from('speed_events').update({ tours: DEFAULT_TOURS }).eq('id', eventId)); // programme par défaut enregistré au premier tour
    await must(sb.from('speed_players').update(merge ? { immune: false, extra_votes: 0, team: null } : { immune: false, extra_votes: 0 }).eq('event_id', eventId));
    await must(sb.from('speed_events').update({ tour: n, phase_data: {} }).eq('id', eventId));
    await setPhase(tourSteps(tours(), n)[0])();
    flash(`Tour ${n} commencé`);
  }, `Commencer ${label} ?` + (merge ? ' C’est le merge : les équipes seront retirées.' : ''));
}

// Texte du gros bouton « Étape suivante ».
const NEXT_LABEL = {
  cast: 'Commencer le cast reveal', shuffle: 'Passer au mélange des équipes', trial: 'Passer à l’épreuve',
  immunity: 'Annoncer les immunisés', talk: 'Lancer le temps de parole', vote: 'Ouvrir le conseil (vote)',
  reveal: 'Fermer le vote et dépouiller', result: 'Annoncer le résultat', ftc: 'Passer à la FTC',
};
function nextAction() {
  const n = ev().tour || 0;
  if (!n) return { label: 'Commencer le tour 1', sub: tourOf(1) ? `${tourOf(1).label} · ${tourOf(1).theme}` : '', run: () => startTour(1) };
  const phase = ev().phase;
  const live = state.trials.find(t => t.status === 'live');
  if (live) return { label: 'Terminer l’épreuve et publier le classement', sub: live.title, run: () => endTrial(live) };
  const steps = tourSteps(tours(), n);
  const i = steps.indexOf(phase);
  if (i >= 0 && i < steps.length - 1) {
    const ph = steps[i + 1];
    if (ph === 'trial') {
      const pt = plannedTrial();
      if (pt && pt.status === 'draft') return { label: `Lancer l’épreuve : ${pt.title}`, sub: 'Épreuve prévue pour ce tour', run: () => launchTrial(pt) };
      return { label: NEXT_LABEL.trial, sub: pt ? 'L’épreuve prévue a déjà été jouée' : 'Aucune épreuve prévue pour ce tour (menu Programme)', run: () => stepClick('trial') };
    }
    return { label: NEXT_LABEL[ph], sub: 'Étape suivante', run: () => stepClick(ph), ph };
  }
  const next = tourOf(n + 1);
  if (next) return { label: `Commencer le tour ${n + 1}`, sub: `${next.label} · ${next.theme}`, run: () => startTour(n + 1) };
  return null;
}

function renderFlow() {
  if (!flowBuilt) buildFlow();
  const phase = ev().phase || 'pregame';
  const n = ev().tour || 0;
  const t = tourOf(n);
  // Frise des tours
  $('#tour-strip').replaceChildren(...tours().map(x => h('span', {
    class: 'tour-chip' + (x.n < n ? ' done' : x.n === n ? ' current' : ''), title: `${x.label} · ${x.theme}`,
  }, h('b', {}, String(x.n)), x.label)));
  // Maintenant + étape suivante
  $('#now-label').replaceChildren(...[
    n ? h('span', { class: 'tag', style: 'display:block;margin-bottom:2px' }, `Tour ${n}` + (t ? ` · ${t.label} · ${t.theme}` : '') + (ev().round && ['vote', 'reveal', 'result'].includes(phase) ? ` · conseil n°${ev().round}` : '')) : null,
    PHASES[phase].label].filter(Boolean));
  $('#flow-hint').textContent = FLOW_HINTS[phase];
  const na = nextAction();
  const teams = teamsOf();
  if (!councilPick || councilPick.some(x => !teams.includes(x))) councilPick = [...teams];
  $('#next-zone').replaceChildren(...[
    na ? h('button', { class: 'accent next-btn', onclick: na.run }, h('span', {}, na.label + ' →'), na.sub ? h('small', {}, na.sub) : null) : h('p', { class: 'muted' }, 'Fin du programme.'),
    na && na.ph === 'vote' && teams.length > 1 ? h('div', { class: 'council-pick' }, h('span', { class: 'tag' }, 'Équipes au conseil :'),
      teams.map(tn => h('label', { class: 'check', style: 'margin:0' }, h('input', { type: 'checkbox', checked: councilPick.includes(tn),
        onchange: e => { councilPick = e.target.checked ? [...new Set([...councilPick, tn])] : councilPick.filter(x => x !== tn); } }), teamBadge(tn, allTeams())))) : null].filter(Boolean));
  const steps = tourSteps(tours(), n);
  if (!steps.includes(phase)) steps.unshift(phase);
  $('#steps-row').replaceChildren(...steps.map((ph, i) => h('button', { type: 'button', class: ph === phase ? 'current' : '', onclick: () => stepClick(ph) },
    h('span', { class: 'step-n' }, String(i + 1)), PHASES[ph].label)));
  const talkNext = steps[steps.indexOf(phase) + 1] === 'talk' || phase === 'talk';
  $('#talk-row').hidden = !talkNext;
  renderOnline();
  // Ne pas redessiner pendant une saisie dans le panneau (sinon le texte tapé serait perdu).
  const focused = document.activeElement;
  if (focused && $('#flow-panel').contains(focused) && focused.matches('input, textarea, select')) return;
  const views = { pregame: flowPregame, cast: flowCast, shuffle: flowShuffle, trial: flowTrial, immunity: flowImmunity, talk: flowTalk, vote: flowVote, reveal: flowReveal, result: flowResult, ftc: () => h('section', { class: 'card' }, h('p', {}, 'FTC en cours sur Discord.')) };
  $('#flow-panel').replaceChildren(...[].concat((views[phase] || flowPregame)() || []));
}

// Aperçu de l'écran d'un joueur (page joueur en lecture seule dans un cadre réduit).
function buildPreview() {
  const sel = $('#preview-player');
  sel.onchange = () => { store.set('localStorage', 'speed-preview', sel.value); setPreviewSrc(); };
  const frame = $('#preview-frame');
  const fit = () => { $('#preview').style.transform = `scale(${frame.clientWidth / 1280})`; };
  new ResizeObserver(fit).observe(frame);
  fit();
}
function setPreviewSrc() {
  const p = state.players.find(x => x.id === $('#preview-player').value);
  const src = p ? '/speed?apercu=' + encodeURIComponent(p.code) : 'about:blank';
  if ($('#preview').getAttribute('src') !== src) $('#preview').setAttribute('src', src);
}
function renderPreviewSelect() {
  const sel = $('#preview-player');
  const want = sel.value || store.get('localStorage', 'speed-preview');
  const ids = state.players.map(p => p.id).join(',');
  if (sel.dataset.ids !== ids) {
    sel.dataset.ids = ids;
    sel.replaceChildren(...state.players.map(p => h('option', { value: p.id }, p.name + (p.status === 'eliminated' ? ' (éliminé)' : ''))));
  }
  if (want && state.players.some(p => p.id === want)) sel.value = want;
  setPreviewSrc();
}

// Joueurs connectés : page ouverte il y a moins de 15 secondes.
const isOnline = p => p.last_seen && Date.now() - ts(p.last_seen) < 15000;
function renderOnline() {
  renderPreviewSelect();
  const list = state.players.filter(p => p.status === 'alive');
  const on = list.filter(isOnline);
  $('#online-count').textContent = `${on.length} / ${list.length} connectés`;
  const teams = teamsOf();
  const row = p => h('div', { class: 'side-row' + (isOnline(p) ? ' on' : '') + (p.status === 'eliminated' ? ' out' : '') },
    h('span', { class: 'online-dot', title: isOnline(p) ? 'Page ouverte' : 'Pas connecté' }),
    portrait(p, 'xs'),
    h('div', { class: 'side-name' }, h('strong', {}, p.name), h('span', { class: 'tag' }, p.character || '')),
    p.status === 'alive' ? h('button', { class: 'shield' + (p.immune ? ' on' : ''), title: p.immune ? 'Immunisé (cliquer pour retirer)' : 'Donner l’immunité',
      onclick: () => act(() => must(sb.from('speed_players').update({ immune: !p.immune }).eq('id', p.id))) }, '🛡') : h('span', { class: 'tag' }, 'éliminé'),
    p.extra_votes > 0 ? h('span', { class: 'badge votes' }, '+' + p.extra_votes) : null);
  const groups = teams.length
    ? [...teams.map(tn => [teamBadge(tn, allTeams()), state.players.filter(p => p.team === tn && p.status === 'alive')]),
       [h('span', { class: 'badge' }, 'Sans équipe'), state.players.filter(p => !p.team && p.status === 'alive')],
       [h('span', { class: 'badge out' }, 'Éliminés'), state.players.filter(p => p.status === 'eliminated')]]
    : [[null, state.players.filter(p => p.status === 'alive')], [h('span', { class: 'badge out' }, 'Éliminés'), state.players.filter(p => p.status === 'eliminated')]];
  $('#side-players').replaceChildren(...groups.filter(g => g[1].length).flatMap(([title, ps]) => [title ? h('div', { class: 'side-group' }, title, h('span', { class: 'tag' }, String(ps.length))) : null, ...ps.map(row)]).filter(Boolean));
}

// Cast reveal : un clic = un joueur montré à tout le monde.
function flowCast() {
  const hidden = state.players.filter(p => !p.revealed);
  const shown = state.players.filter(p => p.revealed).sort((a, b) => a.reveal_order - b.reveal_order);
  const reveal = p => act(() => must(sb.from('speed_players').update({ revealed: true, reveal_order: Math.max(0, ...shown.map(x => x.reveal_order || 0)) + 1 }).eq('id', p.id)));
  return h('section', { class: 'card' },
    h('div', { class: 'card-title' }, h('span', {}, `À révéler (${hidden.length})`),
      hidden.length ? h('button', { class: 'small', onclick: () => reveal(hidden[crypto.getRandomValues(new Uint32Array(1))[0] % hidden.length]) }, 'Révéler un joueur au hasard') : null),
    hidden.length ? h('div', { class: 'pick-grid' }, hidden.map(p => h('button', { type: 'button', class: 'pick', onclick: () => reveal(p) },
      portrait(p, 'm'), h('strong', {}, p.name), h('span', { class: 'tag' }, p.character || ''), h('span', { class: 'ballot-cta' }, 'Révéler'))))
      : h('p', { class: 'ok' }, 'Tout le cast est révélé ✓'),
    h('div', { class: 'card-title', style: 'margin-top:20px' }, `Révélés (${shown.length})`),
    shown.length ? h('div', { class: 'pick-grid' }, shown.map(p => h('div', { class: 'pick done' },
      h('b', { class: 'tag' }, '#' + p.reveal_order), portrait(p, 'm'), h('strong', {}, p.name),
      h('button', { class: 'link small', onclick: () => act(() => must(sb.from('speed_players').update({ revealed: false, reveal_order: null }).eq('id', p.id))) }, 'cacher'))))
      : h('p', { class: 'muted' }, 'Personne pour l’instant.'));
}

// Mélange des équipes : tirage au sort, animé chez les joueurs.
let shuffleNames = null;
function flowShuffle() {
  const names = h('input', { type: 'text', value: shuffleNames ?? (teamsOf().join(', ') || 'Équipe 1, Équipe 2'), 'aria-label': 'Noms des équipes', oninput: e => { shuffleNames = e.target.value; } });
  const ordered = alive().filter(p => p.shuffle_order != null).sort((a, b) => a.shuffle_order - b.shuffle_order);
  const run = () => {
    const list = [...new Set(names.value.split(',').map(x => x.trim().slice(0, 40)).filter(Boolean))];
    if (list.length < 2) return showErr(new Error('Indique au moins deux noms d’équipe.'));
    const pl = alive();
    act(async () => {
      const mixed = [...pl];
      for (let i = mixed.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [mixed[i], mixed[j]] = [mixed[j], mixed[i]]; }
      await Promise.all(mixed.map((p, i) => must(sb.from('speed_players').update({ team: list[i % list.length], shuffle_order: i + 1 }).eq('id', p.id))));
      await setPhase('shuffle')();
      flash('Mélange lancé ✓');
    }, `Lancer le mélange de ${pl.length} joueurs en ${list.length} équipes (${list.join(', ')}) ? Les joueurs verront l’animation.`);
  };
  return h('section', { class: 'card' },
    h('label', {}, 'Noms des équipes, séparés par des virgules'),
    h('div', { class: 'row' }, names, h('button', { class: 'accent', onclick: run }, ordered.length ? 'Relancer le mélange' : 'Lancer le mélange')),
    ordered.length ? h('div', { style: 'margin-top:16px' }, teamsOf().map(tn => h('div', { style: 'margin-bottom:10px' },
      teamBadge(tn, allTeams()), ' ', ordered.filter(p => p.team === tn).map(p => p.name).join(', ')))) : null);
}

// Programme des tours (prérempli avec le déroulé de la saison).
function flowPregame() {
  return h('section', { class: 'card' }, h('p', {}, ev().starts_at ? 'Début prévu ' + new Date(ev().starts_at).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) + '.' : 'Pas de date de début (menu Réglages).'));
}

function flowTrial() {
  // Épreuves lancées pendant ce tour-ci seulement
  const active = state.trials.filter(t => t.status !== 'draft' && t.tour === (ev().tour || 0));
  const drafts = state.trials.filter(t => t.status === 'draft');
  const live = state.trials.find(t => t.status === 'live');
  const current = live || active[active.length - 1];
  const out = [];
  const pt = plannedTrial();
  // Avant le lancement : carte vidéo de l'épreuve prévue (une fois lancée, le bouton est sur la carte de l'épreuve)
  const vt = live ? null : (pt && pt.status === 'draft' ? pt : null) || drafts[0];
  if (vt) out.push(videoCard(vt));
  if (current && TYPES[current.type] && TYPES[current.type].team && current.status === 'live') out.push(stCard(current));
  if (current && current.type === 'chrono' && current.status === 'live') out.push(chCard(current));
  if (current && current.type === 'cluedo' && current.status === 'live') out.push(clCard(current));
  if (current) out.push(trialCard(current, { live: true }));
  // Choix manuel d'une épreuve seulement si aucune n'est prévue pour ce tour dans le Programme
  if (!live && drafts.length && !(pt && pt.status === 'draft') && !current) {
    const sel = h('select', {}, drafts.map(t => h('option', { value: t.id, selected: pt && pt.id === t.id }, t.title + (pt && pt.id === t.id ? ' (prévue pour ce tour)' : ''))));
    out.push(h('section', { class: 'card' }, h('div', { class: 'card-title' }, 'Lancer une épreuve'),
      h('div', { class: 'row' }, sel, h('button', { class: 'accent', onclick: () => {
        launchTrial(drafts.find(x => x.id === sel.value));
      } }, 'Lancer'))));
  }
  if (!current && !drafts.length) out.push(h('section', { class: 'card' }, h('p', { class: 'muted' }, 'Aucune épreuve préparée.'), h('div', { class: 'actions' }, h('button', { onclick: () => showTab('programme') }, 'Ouvrir le Programme'))));
  return out;
}

// Vidéo d'explication : l'organisateur décide quand elle apparaît chez les joueurs.
const videoShown = t => ev().phase === 'trial' && ((ev().phase_data || {}).video) === t.id;
// Bouton « Afficher la vidéo » : passe le déroulé sur « Épreuve » si besoin (c'est là que les joueurs la voient).
function videoButton(t) {
  if (!(t.public_config && t.public_config.video)) return null;
  const shown = videoShown(t);
  return h('button', { class: shown ? '' : 'accent', onclick: () => act(async () => {
    if (!shown && ev().phase !== 'trial') await setPhase('trial')();
    await must(sb.rpc('speed_show_video', { p_event: eventId, p_trial: shown ? null : t.id }));
    flash(shown ? 'Vidéo masquée.' : 'Vidéo affichée chez les joueurs.');
  }, !shown && ev().phase !== 'trial' ? 'Les joueurs passent sur l’écran « Épreuve » pour voir la vidéo. Continuer ?' : null) }, shown ? 'Masquer la vidéo' : '▶ Afficher la vidéo');
}
function videoCard(t) {
  const url = t.public_config && t.public_config.video;
  return h('section', { class: 'card' },
    h('div', { class: 'card-title' }, 'Vidéo d’explication — ' + t.title),
    h('p', { class: 'note' }, !url ? 'Pas de vidéo pour cette épreuve. Ajoute un lien dans Épreuves → Modifier.'
      : videoShown(t) ? 'Les joueurs voient la vidéo (avant et après le lancement, jusqu’à ce qu’ils débutent l’épreuve).' : 'Les joueurs ne voient pas encore la vidéo.'),
    url ? h('div', { class: 'actions' }, videoButton(t)) : null);
}

// Le Stratège en direct : où en est chaque tribu
const ST_PHASE = { camp: 'Camp de base', repartition: 'Répartition des postes', course: 'Course', open: 'Coffre ouvert', time: 'Temps écoulé' };
function stCard(t) {
  const st = (state.st || {})[t.id] || { teams: [], members: [], done: [] };
  const S = (window.SPEED_STRATEGE || {}).STATIONS || [];
  const name = id => (state.players.find(p => p.id === id) || {}).name || '?';
  if (!st.teams.length) return h('section', { class: 'card' }, h('div', { class: 'card-title' }, 'Le Stratège'),
    h('p', { class: 'muted' }, 'Les tribus apparaissent dès que les joueurs ouvrent l’épreuve (« Débuter l’épreuve »).'));
  return h('section', { class: 'card' }, h('div', { class: 'card-title' }, 'Le Stratège · les tribus'),
    h('div', { class: 'st-admin-teams' }, st.teams.map(tm => {
      const mem = st.members.filter(m => m.team === tm.team), done = st.done.filter(d => d.team === tm.team);
      const course = tm.course_start ? Math.max(0, Date.now() - ts(tm.course_start)) : 0;
      return h('div', { class: 'st-admin-team' },
        h('div', { class: 'row', style: 'justify-content:space-between' }, teamBadge(tm.team || null, allTeams()) || h('strong', {}, 'Tribu'), h('span', { class: 'pill' + (tm.phase === 'open' ? ' ok' : tm.phase === 'course' ? ' live' : '') }, ST_PHASE[tm.phase] || tm.phase)),
        h('p', { class: 'small' }, `Indices : ${done.length} / 5 · Essais au coffre : ${tm.attempts}` + (tm.bonus ? ' · bonus aléatoire' : '') +
          (tm.phase === 'course' && course ? ` · ${formatLeft(course)} de course` : '') + (tm.opened_at ? ` · ouvert en ${formatTime(ts(tm.opened_at) - ts(tm.course_start))}` : '')),
        h('table', { class: 'small' }, h('tbody', {}, mem.map(m => {
          const d = done.find(x => x.station === m.station);
          const st0 = S.find(x => x.key === m.station);
          return h('tr', {}, h('td', {}, name(m.player_id)),
            h('td', {}, tm.phase === 'camp' ? (m.ready ? '✓ prêt' : 'pas prêt') : tm.phase === 'repartition' ? (m.pick === 'random' ? '🎲 aléatoire' : m.pick ? (S.find(x => x.key === m.pick) || {}).name : '—') : st0 ? `${st0.icon} ${st0.name}` : 'renfort'),
            h('td', { class: 'r' }, d ? '✓ fini' + (d.player_id !== m.player_id ? ' (par ' + name(d.player_id) + ')' : '') : ''));
        }))),
        ['camp', 'repartition'].includes(tm.phase) ? h('div', { class: 'actions' }, h('button', { class: 'small', onclick: () => act(() => must(sb.rpc('speed_st_force', { p_trial: t.id, p_team: tm.team })),
          tm.phase === 'camp' ? 'Lancer la répartition sans attendre que tout le monde soit prêt ?' : 'Terminer la répartition maintenant (les autres seront placés au hasard) ?') },
          tm.phase === 'camp' ? 'Passer à la répartition' : 'Terminer la répartition')) : null);
    })));
}

// Le maître du temps en direct : lancer la partie, voir le chrono caché, passer ou retirer un joueur
function chCard(t) {
  const c = (state.ch || []).find(x => x.trial_id === t.id);
  const name = id => (state.players.find(p => p.id === id) || {}).name || '?';
  const go = (action, msg) => act(() => must(sb.rpc('speed_ch_admin', { p_trial: t.id, p_action: action })), msg);
  if (!c) return h('section', { class: 'card' }, h('div', { class: 'card-title' }, 'Le maître du temps'),
    h('p', { class: 'muted' }, 'Quand les joueurs sont prêts (ils ont ouvert l’épreuve), lance la partie : l’ordre est tiré au hasard.'),
    h('div', { class: 'actions' }, h('button', { class: 'accent', onclick: () => go('start') }, '▶ Commencer la partie')));
  const cur = (c.order || [])[c.turn];
  const timer = h('strong', { class: 'ch-admin-timer' });
  const paint = () => {
    const run = c.phase === 'running' && c.started_at ? Date.now() - ts(c.started_at) : 0;
    timer.textContent = ((c.total_ms + Math.max(0, run)) / 1000).toFixed(1).replace('.', ',') + ' s';
  };
  paint();
  if (c.phase === 'running') { const iv = setInterval(() => { if (!timer.isConnected) return clearInterval(iv); paint(); }, 100); }
  return h('section', { class: 'card' }, h('div', { class: 'card-title' }, `Le maître du temps · manche ${c.round}`),
    c.phase === 'done' ? h('p', {}, `🏆 Vainqueur : ${name(c.winner)}`) : [
      h('p', {}, 'Chrono caché (toi seul le vois) : ', timer, c.phase === 'running' ? ` · ${name(cur)} l’a lancé` : ` · au tour de ${name(cur)}`),
      h('div', { class: 'ch-order' }, (c.order || []).map(id => h('span', { class: 'ch-p' + (id === cur ? ' cur' : '') }, name(id)))),
      h('div', { class: 'actions' },
        h('button', { onclick: () => go('skip', `Passer le tour de ${name(cur)} ?`) }, `Passer le tour de ${name(cur)}`),
        h('button', { class: 'danger', onclick: () => go('out', `Retirer ${name(cur)} de l’épreuve ?`) }, `Retirer ${name(cur)}`))],
    (c.out || []).length ? h('p', { class: 'small muted' }, 'Éliminés : ' + c.out.map(o => `${name(o.id)}${o.ms ? ' (' + (o.ms / 1000).toFixed(1).replace('.', ',') + ' s)' : ''}`).join(', ')) : null);
}

// Le Détective en direct : distribuer les cartes, voir la solution, les mains et les réponses
function clCard(t) {
  const g = (state.cl || []).find(x => x.trial_id === t.id);
  const name = id => (state.players.find(p => p.id === id) || {}).name || '?';
  const go = (action, msg) => act(() => must(sb.rpc('speed_cl_admin', { p_trial: t.id, p_action: action })), msg);
  if (!g) return h('section', { class: 'card' }, h('div', { class: 'card-title' }, 'Le Détective'),
    h('p', { class: 'muted' }, `Quand les joueurs ont ouvert l’épreuve, distribue les cartes : le meurtre est tiré au hasard et l’enquête dure ${Number((t.config || {}).minutes) || 10} minutes.`),
    h('div', { class: 'actions' }, h('button', { class: 'accent', onclick: () => go('start') }, '🃏 Distribuer les cartes')));
  const ends = ts(g.ends_at), sol = g.solution || {};
  const left = h('strong', {});
  const paint = () => { const l = ends - Date.now(); left.textContent = l > 0 ? formatLeft(l) : 'temps écoulé'; };
  paint(); { const iv = setInterval(() => { if (!left.isConnected) return clearInterval(iv); paint(); }, 1000); }
  const ans = (state.clAns || []).filter(a => a.trial_id === t.id);
  return h('section', { class: 'card' }, h('div', { class: 'card-title' }, 'Le Détective · enquête'),
    h('p', {}, 'Temps restant : ', left, ` · ${ans.length} / ${Object.keys(g.hands || {}).length} réponses`),
    h('p', {}, h('strong', {}, 'Solution (toi seul la vois) : '), `${sol.s} · ${sol.w} · ${sol.r}`),
    h('table', { class: 'small' }, h('thead', {}, h('tr', {}, h('th', {}, 'Joueur'), h('th', {}, 'Ses cartes'), h('th', {}, 'Sa réponse'))),
      h('tbody', {}, Object.entries(g.hands || {}).map(([id, c]) => {
        const a = ans.find(x => x.player_id === id);
        const n = a ? ['s', 'w', 'r'].filter(k => a[k] === sol[k]).length : 0;
        return h('tr', {}, h('td', {}, name(id)), h('td', {}, `${c.s} · ${c.w} · ${c.r}`), h('td', {}, a ? `${a.s} · ${a.w} · ${a.r} (${n}/3)` : '—'));
      }))),
    ends > Date.now() ? h('div', { class: 'actions' }, h('button', { onclick: () => go('stop', 'Arrêter l’enquête maintenant ? Les réponses ne pourront plus changer.') }, 'Arrêter l’enquête')) : null);
}

function flowImmunity() {
  const imm = alive().filter(p => p.immune);
  return h('section', { class: 'card' },
    h('div', { class: 'card-title' }, `Immunisés (${imm.length})`),
    imm.length ? h('div', { class: 'roster' }, imm.map(p => h('div', { class: 'cell' }, p.character && charV(p.character) ? charPortrait(p.character, charV(p.character)) : portrait(p), h('div', { class: 'n' }, p.character || p.name), h('div', { class: 'c' }, teamBadge(p.team, allTeams()) || p.name))))
      : h('p', { class: 'muted' }, 'Personne n’est immunisé pour l’instant.'),
    h('div', { class: 'actions' }, h('button', { onclick: () => showTab('joueurs') }, 'Gérer les immunités')));
}

function flowTalk() {
  const ends = ev().phase_data && ev().phase_data.ends_at;
  const box = h('div', { class: 'big-timer', 'data-ends': ends || '' }, ends ? formatLeft(ts(ends) - Date.now()) : '—');
  return h('section', { class: 'card', style: 'text-align:center' }, h('div', { class: 'card-title', style: 'justify-content:center' }, 'Temps de parole restant'), box,
    h('p', { class: 'note' }, 'Pour rallonger, change la durée puis reclique sur « Temps de parole ».'));
}
setInterval(() => document.querySelectorAll('.big-timer[data-ends]').forEach(el => {
  if (el.dataset.ends) el.textContent = formatLeft(ts(el.dataset.ends) - Date.now());
}), 1000);

function flowVote() {
  return councilTeams().map(team => {
    const members = alive().filter(p => (p.team || null) === team);
    const votes = state.votes.filter(v => v.kind === 'vote' && (v.team || null) === team);
    const voted = new Map(votes.filter(v => v.voter_id).map(v => [v.voter_id, v]));
    const mine = votes.filter(v => !v.voter_id).length;
    return h('section', { class: 'card urn' },
      h('div', { class: 'card-title' }, h('span', { class: 'row', style: 'gap:8px' }, 'Urne', councilTitle(team)), h('span', {}, `${voted.size} / ${members.length} ont voté` + (mine ? ` · ${mine} bulletin${mine > 1 ? 's' : ''} de toi` : ''))),
      h('table', {}, h('tbody', {}, members.map(p => {
        const v = voted.get(p.id);
        return h('tr', {},
          h('td', {}, h('div', { class: 'who' }, portrait(p, 'xs'), h('div', {}, p.name, h('div', { class: 'tag' }, p.character)))),
          h('td', { class: 'r' }, v ? h('span', { class: 'ok' }, '✓ a voté', h('span', { class: 'tag' }, ' → ' + playerById(v.target_id).name)) : h('span', { class: 'muted' }, 'en attente…')));
      }))),
      h('div', { class: 'actions' }, h('button', { onclick: () => adminBallot(team) }, '✎ Glisser mon bulletin dans cette urne')));
  });
}

// Bulletin de l'organisateur : comme un joueur (choix + nom écrit à la main), anonyme pour les joueurs.
function adminBallot(team) {
  const cands = alive().filter(p => (p.team || null) === team && !p.immune);
  if (!cands.length) return showErr(new Error('Personne ne peut recevoir de vote dans cette urne.'));
  const W = 800, H = 400;
  const canvas = h('canvas', { width: String(W), height: String(H) });
  const ctx = canvas.getContext('2d');
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 7; ctx.strokeStyle = '#1b1830'; ctx.fillStyle = '#1b1830';
  let ink = 0, lastPt = null, target = null;
  const pos = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
  canvas.addEventListener('pointerdown', e => { e.preventDefault(); canvas.setPointerCapture(e.pointerId); lastPt = pos(e); ctx.beginPath(); ctx.arc(lastPt[0], lastPt[1], 3.5, 0, Math.PI * 2); ctx.fill(); });
  canvas.addEventListener('pointermove', e => { if (!lastPt) return; const p = pos(e); ctx.beginPath(); ctx.moveTo(lastPt[0], lastPt[1]); ctx.lineTo(p[0], p[1]); ctx.stroke(); ink += Math.hypot(p[0] - lastPt[0], p[1] - lastPt[1]); lastPt = p; });
  const up = () => { lastPt = null; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  const err = h('p', { class: 'error' });
  const pick = h('div', { class: 'pick-grid' }, cands.map(p => h('button', { type: 'button', class: 'pick', onclick: e => {
    target = p; pick.querySelectorAll('.pick').forEach(b => b.classList.toggle('sel', b === e.currentTarget));
  } }, portrait(p, 'm'), h('strong', {}, p.name))));
  const close = () => overlay.remove();
  const send = h('button', { class: 'accent', onclick: async () => {
    err.textContent = '';
    if (!target) return (err.textContent = 'Choisis le joueur visé.');
    if (ink < 120) return (err.textContent = 'Écris le nom sur le bulletin.');
    const out = document.createElement('canvas'); out.width = W; out.height = H;
    const o = out.getContext('2d'); o.fillStyle = '#fff'; o.fillRect(0, 0, W, H); o.drawImage(canvas, 0, 0);
    send.disabled = true;
    const ok = await act(() => must(sb.from('speed_votes').insert({ event_id: eventId, round: ev().round, team, target_id: target.id, ballot: out.toDataURL('image/png'), kind: 'vote' })));
    if (ok) { close(); flash('Ton bulletin est dans l’urne ✓'); } else send.disabled = false;
  } }, 'Déposer dans l’urne');
  const overlay = h('div', { class: 'modal', onclick: e => { if (e.target === overlay) close(); } },
    h('div', { class: 'sheet', style: 'max-width:640px' },
      h('div', { class: 'sheet-head' }, h('div', {}, h('div', { class: 't' }, `Ton bulletin · Urne ${team || ''} · Conseil n°${ev().round}`), h('div', { class: 'who' }, 'Les joueurs ne sauront pas qu’il vient de toi'))),
      h('p', { class: 'small muted', style: 'margin-bottom:8px' }, '1. Contre qui ?'), pick,
      h('p', { class: 'small muted', style: 'margin:14px 0 8px' }, '2. Écris son nom'),
      h('div', { class: 'pad' }, h('div', { class: 'guide' }), canvas), err,
      h('div', { class: 'actions' }, send, h('button', { onclick: () => { ctx.clearRect(0, 0, W, H); ink = 0; } }, 'Effacer'), h('button', { class: 'link', onclick: close }, 'Annuler'))));
  document.body.append(overlay);
}

function tally(list) {
  const m = new Map();
  list.forEach(v => m.set(v.target_id, (m.get(v.target_id) || 0) + 1));
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

function flowReveal() {
  return councilTeams().map(team => {
    const all = state.votes.filter(v => (v.team || null) === team);
    if (!all.length) return h('section', { class: 'card' }, h('div', { class: 'card-title' }, councilTitle(team)), h('p', { class: 'muted' }, 'Aucun bulletin dans ce conseil.'));
    const shown = all.filter(v => v.revealed_at).sort((a, b) => a.reveal_order - b.reveal_order);
    const hidden = all.filter(v => !v.revealed_at);
    const eliminatedNow = (ev().phase_data && ev().phase_data.eliminated) || [];
    return h('section', { class: 'card urn' },
      h('div', { class: 'card-title' }, h('span', { class: 'row', style: 'gap:8px' }, 'Urne', councilTitle(team)), h('span', {}, `${shown.length} / ${all.length} bulletins révélés`)),
      h('div', { class: 'tally' }, tally(shown).map(([id, n]) => h('span', { class: 'badge votes' }, `${playerById(id).character || playerById(id).name} : ${n}`))),
      h('div', { class: 'ballots' },
        shown.map(v => ballotCard(v, true)),
        hidden.map(v => ballotCard(v, false))),
      h('div', { class: 'actions' }, h('button', { class: 'small', onclick: () => adminBallot(team) }, '✎ Glisser mon bulletin dans cette urne')),
      h('div', { class: 'card-title', style: 'margin-top:18px' }, 'Élimination'),
      h('div', { class: 'actions', style: 'margin-top:0' }, tally(all).map(([id, n]) => {
        const p = playerById(id);
        const done = eliminatedNow.includes(id);
        return h('button', { class: 'small ' + (done ? 'on' : 'danger'), disabled: p.status !== 'alive',
          title: done ? 'Cliquer pour annuler' : '', onclick: () => eliminateNow(p) },
          done ? `${p.name} sera éliminé(e) ✓ (annuler)` : `Éliminer ${p.name} (${n} vote${n > 1 ? 's' : ''})`);
      })),
      h('p', { class: 'note' }, 'L’élimination n’est visible et appliquée qu’au passage à « Résultat ».'),
    );
  });
}

function ballotCard(v, shown) {
  const target = playerById(v.target_id);
  const voter = v.voter_id ? playerById(v.voter_id) : null;
  if (!shown) {
    return h('button', { type: 'button', class: 'ballot back', title: 'Révéler ce bulletin', onclick: () => act(() => must(sb.rpc('speed_reveal', { p_vote: v.id, p_show: true }))) },
      h('span', { class: 'ballot-mark' }, v.kind === 'extra' ? 'Vote en plus' : 'Bulletin'),
      h('span', { class: 'tag' }, '→ ' + (target.character || target.name)),
      voter ? h('span', { class: 'tag' }, 'de ' + voter.name) : v.kind === 'vote' ? h('span', { class: 'tag' }, 'ton bulletin') : null,
      h('span', { class: 'ballot-cta' }, 'Révéler'));
  }
  const img = h('div', { class: 'ballot-img' }, v.kind === 'extra' ? h('span', { class: 'extra-stamp' }, 'Vote supplémentaire') : h('span', { class: 'muted small' }, '…'));
  if (v.kind !== 'extra') loadBallot(v.id).then(src => { if (src) img.replaceChildren(h('img', { src, alt: 'Bulletin : ' + target.name })); });
  return h('div', { class: 'ballot' },
    h('div', { class: 'ballot-head' }, h('b', {}, '#' + v.reveal_order), h('span', {}, target.character || target.name),
      h('button', { class: 'link small', title: 'Recacher ce bulletin', onclick: () => act(() => must(sb.rpc('speed_reveal', { p_vote: v.id, p_show: false }))) }, 'cacher')),
    img,
    voter ? h('div', { class: 'tag' }, 'de ' + voter.name) : v.kind === 'vote' ? h('div', { class: 'tag' }, 'ton bulletin') : null);
}

// Marque (ou démarque) un joueur à éliminer : appliqué seulement au passage à « Résultat ».
async function eliminateNow(p) {
  const data = { ...(ev().phase_data || {}) };
  const marked = (data.eliminated || []).includes(p.id);
  data.eliminated = marked ? data.eliminated.filter(id => id !== p.id) : [...(data.eliminated || []), p.id];
  await act(() => must(sb.from('speed_events').update({ phase_data: data }).eq('id', eventId)));
}

function flowResult() {
  const ids = (ev().phase_data && ev().phase_data.eliminated) || [];
  return h('section', { class: 'card' },
    h('div', { class: 'card-title' }, 'Éliminé(s) à ce conseil'),
    ids.length ? h('div', { class: 'roster' }, ids.map(id => { const p = playerById(id); return h('div', { class: 'cell out' }, p.character && charV(p.character) ? charPortrait(p.character, charV(p.character), '', true) : portrait(p), h('div', { class: 'n' }, p.character || p.name), h('div', { class: 'c' }, p.name)); }))
      : h('p', { class: 'muted' }, 'Personne n’a été éliminé : marque l’éliminé à l’étape « Dépouillement », puis reviens ici.'),
    h('div', { class: 'actions' },
      h('button', { class: 'accent', onclick: () => act(async () => {
        await must(sb.from('speed_players').update({ immune: false, extra_votes: 0 }).eq('event_id', eventId));
        await setPhase('trial')();
      }, 'Passer au tour suivant ? Les immunités et votes en plus sont remis à zéro, et le déroulé revient sur « Épreuve ».') }, 'Tour suivant')));
}
