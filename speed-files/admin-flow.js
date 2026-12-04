// Panneau admin « Déroulé » : phase affichée aux joueurs, temps de parole, suivi des votes, dépouillement.
const FLOW_HINTS = {
  cast: 'Clique sur les joueurs un par un pour les révéler : chaque joueur révélé apparaît sur l’écran de tout le monde.',
  shuffle: 'Lance le mélange : les équipes sont tirées au sort et apparaissent joueur par joueur chez tout le monde, avec une petite animation.',
  ftc: 'Les joueurs voient « FTC » : la finale se passe sur Discord.',
  pregame: 'Le décompte, puis « La speed va commencer incessamment sous peu » quand il arrive à 0.',
  trial: 'Les joueurs voient l’épreuve en cours, puis le classement quand tu le publies (menu Épreuves).',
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
const setPhase = (phase, minutes) => () => must(sb.rpc('speed_set_phase', { p_event: eventId, p_phase: phase, p_minutes: minutes ?? null }));
let flowBuilt = false;

// Conseils : une équipe = un conseil (un seul après le merge).
function councilTeams() {
  const teams = new Set(alive().map(p => p.team || null));
  state.votes.forEach(v => teams.add(v.team || null));
  return [...teams].sort((a, b) => (a || '').localeCompare(b || '', 'fr'));
}
const councilTitle = team => team ? teamBadge(team, allTeams()) : h('strong', {}, 'Conseil');

const tours = () => (ev().tours && ev().tours.length ? ev().tours : DEFAULT_TOURS);
const tourOf = n => tours().find(t => t.n === n);

function buildFlow() {
  buildProgramme();
  buildPreview();
  flowBuilt = true;
}

function stepClick(ph) {
  const msg = ph === 'vote' && ev().phase !== 'vote' ? `Ouvrir le conseil n°${(ev().round || 0) + 1} ? Les joueurs pourront voter.`
    : ph === 'reveal' ? 'Fermer le vote et passer au dépouillement ?'
    : ph === 'result' ? (((ev().phase_data || {}).eliminated || []).length ? 'Annoncer le résultat ? Les joueurs marqués seront éliminés.' : 'Annoncer le résultat sans élimination ?')
    : ph === 'talk' ? `Lancer ${$('#talk-min').value} minutes de temps de parole ?` : null;
  act(setPhase(ph, ph === 'talk' ? parseInt($('#talk-min').value, 10) || 10 : null), msg);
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
  const steps = tourSteps(tours(), n);
  const i = steps.indexOf(ev().phase);
  if (i >= 0 && i < steps.length - 1) { const ph = steps[i + 1]; return { label: NEXT_LABEL[ph], sub: 'Étape suivante', run: () => stepClick(ph) }; }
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
  $('#next-zone').replaceChildren(na ? h('button', { class: 'accent next-btn', onclick: na.run }, h('span', {}, na.label + ' →'), na.sub ? h('small', {}, na.sub) : null) : h('p', { class: 'muted' }, 'Fin du programme.'));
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
const isOnline = p => p.last_seen && Date.now() - Date.parse(p.last_seen) < 15000;
function renderOnline() {
  renderPreviewSelect();
  const list = state.players.filter(p => p.status === 'alive');
  const on = list.filter(isOnline);
  $('#online-count').textContent = `${on.length} / ${list.length}`;
  $('#online-list').replaceChildren(...list.map(p => h('div', { class: 'online-row' + (isOnline(p) ? ' on' : '') },
    h('span', { class: 'online-dot' }), h('span', {}, p.name), p.team ? teamBadge(p.team, allTeams()) : null)));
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
function buildProgramme() {
  const box = $('#prog-rows');
  const rows = tours().map(t => ({ ...t }));
  const draw = () => box.replaceChildren(h('table', { class: 'prog' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Tour'), h('th', {}, 'Bloc'), h('th', {}, 'Épreuve (F)'), h('th', {}, 'Thème'), h('th', {}, 'Description de l’épreuve'), h('th', {}))),
    h('tbody', {}, rows.map((t, i) => h('tr', {},
      h('td', { class: 'num' }, String(i + 1)),
      h('td', {}, h('select', { onchange: e => { t.block = e.target.value; } }, ['V1', 'V2', 'Merge', 'FTC'].map(b => h('option', { value: b, selected: t.block === b }, b)))),
      h('td', {}, h('input', { type: 'text', value: t.label || '', oninput: e => { t.label = e.target.value; } })),
      h('td', {}, h('input', { type: 'text', value: t.theme || '', oninput: e => { t.theme = e.target.value; } })),
      h('td', {}, h('textarea', { rows: '2', oninput: e => { t.trial = e.target.value; } }, t.trial || '')),
      h('td', {}, h('button', { class: 'link small', title: 'Retirer ce tour', onclick: () => { rows.splice(i, 1); draw(); } }, '✕')))))),
    h('div', { class: 'actions' },
      h('button', { onclick: () => { rows.push({ block: (rows[rows.length - 1] || {}).block || 'Merge', label: '', theme: '', trial: '' }); draw(); } }, '+ Ajouter un tour'),
      h('button', { class: 'primary', onclick: () => act(async () => {
        await must(sb.from('speed_events').update({ tours: rows.map((t, i) => ({ n: i + 1, block: t.block, label: t.label.trim(), theme: t.theme.trim(), trial: (t.trial || '').trim() })) }).eq('id', eventId));
        flash('Programme enregistré ✓');
      }) }, 'Enregistrer le programme')));
  draw();
}

function flowPregame() {
  return h('section', { class: 'card' }, h('p', {}, ev().starts_at ? 'Début prévu ' + new Date(ev().starts_at).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) + '.' : 'Pas de date de début (menu Réglages).'));
}

function flowTrial() {
  const active = state.trials.filter(t => t.status !== 'draft');
  const drafts = state.trials.filter(t => t.status === 'draft');
  const live = state.trials.find(t => t.status === 'live');
  const current = live || active[active.length - 1];
  const out = [];
  if (current) out.push(trialCard(current));
  if (!live && drafts.length) {
    const sel = h('select', {}, drafts.map(t => h('option', { value: t.id }, t.title)));
    out.push(h('section', { class: 'card' }, h('div', { class: 'card-title' }, 'Lancer une épreuve'),
      h('div', { class: 'row' }, sel, h('button', { class: 'accent', onclick: () => {
        const t = drafts.find(x => x.id === sel.value);
        act(async () => { await must(sb.rpc('speed_trial_action', { p_trial: t.id, p_action: 'launch', p_results: null })); await setPhase('trial')(); },
          `Lancer « ${t.title} » pour les ${alive().length} joueurs en vie ?`);
      } }, 'Lancer'))));
  }
  if (!current && !drafts.length) out.push(h('section', { class: 'card' }, h('p', { class: 'muted' }, 'Aucune épreuve préparée.'), h('div', { class: 'actions' }, h('button', { onclick: () => showTab('epreuves') }, 'Créer une épreuve'))));
  return out;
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
  const box = h('div', { class: 'big-timer', 'data-ends': ends || '' }, ends ? formatLeft(Date.parse(ends) - Date.now()) : '—');
  return h('section', { class: 'card', style: 'text-align:center' }, h('div', { class: 'card-title', style: 'justify-content:center' }, 'Temps de parole restant'), box,
    h('p', { class: 'note' }, 'Pour rallonger, change la durée puis reclique sur « Temps de parole ».'));
}
setInterval(() => document.querySelectorAll('.big-timer[data-ends]').forEach(el => {
  if (el.dataset.ends) el.textContent = formatLeft(Date.parse(el.dataset.ends) - Date.now());
}), 1000);

function flowVote() {
  return councilTeams().map(team => {
    const members = alive().filter(p => (p.team || null) === team);
    const votes = state.votes.filter(v => v.kind === 'vote' && (v.team || null) === team);
    const voted = new Map(votes.map(v => [v.voter_id, v]));
    return h('section', { class: 'card' },
      h('div', { class: 'card-title' }, councilTitle(team), h('span', {}, `${voted.size} / ${members.length} ont voté`)),
      h('table', {}, h('tbody', {}, members.map(p => {
        const v = voted.get(p.id);
        return h('tr', {},
          h('td', {}, h('div', { class: 'who' }, portrait(p, 'xs'), h('div', {}, p.name, h('div', { class: 'tag' }, p.character)))),
          h('td', { class: 'r' }, v ? h('span', { class: 'ok' }, '✓ a voté', h('span', { class: 'tag' }, ' → ' + playerById(v.target_id).name)) : h('span', { class: 'muted' }, 'en attente…')));
      }))));
  });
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
    return h('section', { class: 'card' },
      h('div', { class: 'card-title' }, councilTitle(team), h('span', {}, `${shown.length} / ${all.length} bulletins révélés`)),
      h('div', { class: 'tally' }, tally(shown).map(([id, n]) => h('span', { class: 'badge votes' }, `${playerById(id).character || playerById(id).name} : ${n}`))),
      h('div', { class: 'ballots' },
        shown.map(v => ballotCard(v, true)),
        hidden.map(v => ballotCard(v, false))),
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
      voter ? h('span', { class: 'tag' }, 'de ' + voter.name) : null,
      h('span', { class: 'ballot-cta' }, 'Révéler'));
  }
  const img = h('div', { class: 'ballot-img' }, v.kind === 'extra' ? h('span', { class: 'extra-stamp' }, 'Vote supplémentaire') : h('span', { class: 'muted small' }, '…'));
  if (v.kind !== 'extra') loadBallot(v.id).then(src => { if (src) img.replaceChildren(h('img', { src, alt: 'Bulletin : ' + target.name })); });
  return h('div', { class: 'ballot' },
    h('div', { class: 'ballot-head' }, h('b', {}, '#' + v.reveal_order), h('span', {}, target.character || target.name),
      h('button', { class: 'link small', title: 'Recacher ce bulletin', onclick: () => act(() => must(sb.rpc('speed_reveal', { p_vote: v.id, p_show: false }))) }, 'cacher')),
    img,
    voter ? h('div', { class: 'tag' }, 'de ' + voter.name) : null);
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
