// Panneau admin « Déroulé » : phase affichée aux joueurs, temps de parole, suivi des votes, dépouillement.
const FLOW_HINTS = {
  pregame: 'Les joueurs voient « La speed n’a pas encore commencé » (avec le décompte si une date est fixée).',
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

function buildFlow() {
  const minutes = h('input', { type: 'number', id: 'talk-min', min: '1', max: '120', value: '10', style: 'width:70px;padding:5px 8px', 'aria-label': 'Durée du temps de parole en minutes' });
  $('#flow-steps').replaceChildren(
    h('div', { class: 'steps-row' }, PHASE_ORDER.map((ph, i) => h('button', {
      type: 'button', 'data-phase': ph,
      onclick: () => {
        const msg = ph === 'vote' && ev().phase !== 'vote' ? `Ouvrir le conseil n°${(ev().round || 0) + 1} ? Les joueurs pourront voter.`
          : ph === 'reveal' ? 'Fermer le vote et passer au dépouillement ?'
          : ph === 'result' ? (((ev().phase_data || {}).eliminated || []).length ? 'Annoncer le résultat ? Les joueurs marqués seront éliminés.' : 'Annoncer le résultat sans élimination ?')
          : ph === 'talk' ? `Lancer ${minutes.value} minutes de temps de parole ?` : null;
        act(setPhase(ph, ph === 'talk' ? parseInt(minutes.value, 10) || 10 : null), msg);
      },
    }, h('span', { class: 'step-n' }, String(i + 1)), PHASES[ph].label))),
    h('label', { class: 'row small', style: 'margin:12px 0 0;color:var(--muted);gap:6px' }, 'Durée du temps de parole :', minutes, 'min'),
  );
  flowBuilt = true;
}

function renderFlow() {
  if (!flowBuilt) buildFlow();
  const phase = ev().phase || 'pregame';
  document.querySelectorAll('#flow-steps [data-phase]').forEach(b => b.classList.toggle('current', b.dataset.phase === phase));
  $('#flow-hint').textContent = FLOW_HINTS[phase];
  $('#flow-round').textContent = ev().round ? `Conseil n°${ev().round}` : '';
  const panel = $('#flow-panel');
  const views = { pregame: flowPregame, trial: flowTrial, immunity: flowImmunity, talk: flowTalk, vote: flowVote, reveal: flowReveal, result: flowResult };
  panel.replaceChildren(...[].concat(views[phase]() || []));
}

function flowPregame() {
  return h('section', { class: 'card' }, h('p', {}, ev().starts_at ? 'Début prévu ' + new Date(ev().starts_at).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) + '.' : 'Pas de date de début (menu Réglages).'));
}

function flowTrial() {
  const live = state.trials.find(t => t.status === 'live');
  const last = [...state.trials].reverse().find(t => t.status !== 'draft');
  const t = live || last;
  if (!t) return h('section', { class: 'card' }, h('p', { class: 'muted' }, 'Aucune épreuve lancée.'), h('div', { class: 'actions' }, h('button', { onclick: () => showTab('epreuves') }, 'Aller aux épreuves')));
  const n = state.subs.filter(s => s.trial_id === t.id).length;
  return h('section', { class: 'card' + (live ? ' live' : '') },
    h('div', { class: 'card-head' }, h('h3', {}, t.title), h('span', { class: `badge ${t.status}` }, STATUS[t.status] + ` · ${n}/${t.participants.length} réponses`)),
    h('div', { class: 'actions' }, h('button', { onclick: () => showTab('epreuves') }, 'Gérer l’épreuve')));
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
