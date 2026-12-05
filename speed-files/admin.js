// Panneau d'administration des speeds (admins et propriétaire d'ORG-Central, connexion Discord).
const sb = speedClient(true);
const EVENT_KEY = 'speed-event';
const POLL_MS = 4000;
const STATUS = { draft: 'Brouillon', live: 'En cours', closed: 'Terminée', published: 'Classement publié' };
const TYPES = window.SPEED_TYPES;
const PLAYER_COLS = 'id,event_id,name,character,photo_v,code,status,created_at,team,immune,extra_votes,revealed,reveal_order,shuffle_order,last_seen';

let events = [];
let eventId = null;
let state = { players: [], trials: [], subs: [], chars: [] };
let timer = null;
let editingId = null;     // joueur en cours de modification
let pendingPhoto = null;  // photo de profil choisie, pas encore envoyée
let pendingChar = null;   // image de personnage choisie, pas encore envoyée
let pendingPhotoRaw = null, pendingCharRaw = null; // originaux, pour recadrer à nouveau

photoLoader = async id => (await must(sb.from('speed_players').select('photo').eq('id', id).single())).photo;
charLoader = async name => (await must(sb.from('speed_characters').select('photo').eq('name', name).single())).photo;

const ev = () => events.find(e => e.id === eventId) || {};
const alive = () => state.players.filter(p => p.status === 'alive');
const fNow = () => Math.max((ev().size || 16) - state.players.filter(p => p.status === 'eliminated').length, 0);
const charV = name => (state.chars.find(c => c.name === name) || {}).photo_v || 0;
const teamsOf = () => [...new Set(state.players.map(p => p.team).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
const allTeams = () => state.players.map(p => p.team);
const showErr = e => { $('#err').textContent = e ? e.message : ''; };

// Lance une action puis recharge l'écran.
async function act(fn, confirmMsg) {
  if (confirmMsg && !confirm(confirmMsg)) return false;
  try { await fn(); showErr(null); await load(); return true; }
  catch (e) { showErr(e); return false; }
}

// ---------- Accès ----------
function gate(msg, ...buttons) {
  $('#panel').hidden = true; $('#first').hidden = true; $('#gate').hidden = false; $('#hero-actions').hidden = true;
  $('#gate-msg').textContent = msg;
  $('#gate-actions').replaceChildren(...buttons);
}

async function boot() {
  let session = null;
  try { session = (await sb.auth.getSession()).data.session; } catch {}
  if (!session) {
    return gate('Connecte-toi avec ton compte Discord d’ORG-Central.',
      h('button', { class: 'accent', onclick: () => sb.auth.signInWithOAuth({ provider: 'discord', options: { redirectTo: location.origin + '/speed/admin' } }) }, 'Se connecter avec Discord'));
  }
  let staff = false;
  try { staff = (await must(sb.rpc('speed_is_staff'))) === true; } catch (e) {
    return gate('La base n’est pas prête : as-tu lancé les mises à jour SQL dans Supabase ? (' + e.message + ')');
  }
  if (!staff) return gate('Ton compte n’a pas accès aux speeds. Seuls les admins d’ORG-Central peuvent les gérer.', h('a', { class: 'btn', href: '/' }, 'Retour au wiki'));
  await loadEvents();
}

async function loadEvents() {
  events = await must(sb.from('speed_events').select('*').order('created_at', { ascending: false }));
  if (!events.length) {
    $('#gate').hidden = true; $('#panel').hidden = true; $('#first').hidden = false; $('#hero-actions').hidden = true;
    $('#first-title').focus();
    return;
  }
  const saved = store.get('localStorage', EVENT_KEY);
  eventId = events.some(e => e.id === saved) ? saved : events[0].id;
  $('#event-select').replaceChildren(...events.map(e => h('option', { value: e.id }, e.title)));
  $('#event-select').value = eventId;
  $('#gate').hidden = true; $('#first').hidden = true; $('#panel').hidden = false; $('#hero-actions').hidden = false;
  $('#hero-title').textContent = ev().title;
  $('#s-title').value = ev().title;
  $('#s-size').value = ev().size || 16;
  $('#s-reveal').checked = !!ev().cast_revealed;
  $('#s-start').value = toLocalInput(ev().starts_at);
  teamsInputFilled = false;
  if (typeof flowBuilt !== 'undefined') flowBuilt = false;
  fillTypes();
  await load();
  clearInterval(timer);
  timer = setInterval(() => load().catch(() => {}), POLL_MS);
}

async function createEvent(title) {
  const e = await must(sb.from('speed_events').insert({ title: title.trim().slice(0, 120) }).select().single());
  store.set('localStorage', EVENT_KEY, e.id);
  await loadEvents();
}
$('#first-form').addEventListener('submit', async e => {
  e.preventDefault();
  try { await createEvent($('#first-title').value); } catch (ex) { alert(ex.message); }
});
$('#event-new').addEventListener('click', async () => {
  const t = prompt('Nom de la nouvelle speed :');
  if (t && t.trim()) try { await createEvent(t); } catch (ex) { showErr(ex); }
});
$('#event-select').addEventListener('change', async e => {
  store.set('localStorage', EVENT_KEY, e.target.value);
  resetPlayerForm();
  await loadEvents();
});
$('#settings-form').addEventListener('submit', e => {
  e.preventDefault();
  const title = $('#s-title').value.trim();
  const size = Math.max(1, Math.min(200, parseInt($('#s-size').value, 10) || 16));
  const reveal = $('#s-reveal').checked;
  const startVal = $('#s-start').value;
  const starts_at = startVal ? new Date(startVal).toISOString() : null;
  if (reveal && !ev().cast_revealed && !confirm('Révéler le cast ? Tous les joueurs verront la liste des participants.')) return;
  act(async () => { await must(sb.from('speed_events').update({ title, size, cast_revealed: reveal, starts_at }).eq('id', eventId)); await loadEvents(); });
});
$('#s-start-clear').addEventListener('click', () => { $('#s-start').value = ''; });

// Date ISO -> valeur d'un champ datetime-local (heure locale).
function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso), pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

$('#event-reset').addEventListener('click', () => {
  act(async () => { await must(sb.rpc('speed_reset', { p_event: eventId })); flash('Partie réinitialisée ✓'); },
    `Réinitialiser « ${ev().title} » ? Les joueurs, épreuves et le programme sont gardés ; tout le reste (tours, éliminations, équipes, votes, réponses) est effacé.`);
});
$('#event-duplicate').addEventListener('click', async () => {
  const t = prompt('Nom de la copie de test :', ev().title + ' (test)');
  if (t === null) return;
  try {
    const id = await must(sb.rpc('speed_duplicate', { p_event: eventId, p_title: t }));
    store.set('localStorage', EVENT_KEY, id);
    await loadEvents();
    flash('Copie de test créée ✓ (nouveaux codes joueurs)');
  } catch (ex) { showErr(ex); }
});
$('#event-delete').addEventListener('click', async () => {
  if (!confirm(`Supprimer « ${ev().title} » avec tous ses joueurs, épreuves et réponses ? C’est définitif.`)) return;
  try { await must(sb.from('speed_events').delete().eq('id', eventId)); store.del('localStorage', EVENT_KEY); await loadEvents(); }
  catch (ex) { showErr(ex); }
});

// ---------- Données ----------
async function load() {
  const [players, trials, chars, library, usage] = await Promise.all([
    must(sb.from('speed_players').select(PLAYER_COLS).eq('event_id', eventId).order('created_at')),
    must(sb.from('speed_trials').select('*').eq('event_id', eventId).order('created_at')),
    must(sb.from('speed_characters').select('name,photo_v')),
    // Bibliothèque d'épreuves (commune à toutes les speeds) et où chacune est utilisée
    sb.from('speed_library').select('id,title,type,updated_at').order('created_at').then(r => r.error ? null : r.data),
    sb.from('speed_trials').select('id,event_id,library_id,status').then(r => r.error ? [] : r.data),
  ]);
  const started = trials.filter(t => t.status !== 'draft').map(t => t.id);
  const [subs, evRow] = await Promise.all([
    started.length ? must(sb.from('speed_submissions').select('*').in('trial_id', started)) : [],
    must(sb.from('speed_events').select('*').eq('id', eventId).single()),
  ]);
  const i = events.findIndex(e => e.id === eventId);
  if (i >= 0 && evRow) events[i] = evRow;
  // Bulletins du conseil en cours (sans les images, chargées à la demande)
  const votes = evRow && evRow.round > 0
    ? await must(sb.from('speed_votes').select('id,round,team,voter_id,target_id,kind,revealed_at,reveal_order,created_at').eq('event_id', eventId).eq('round', evRow.round).order('created_at'))
    : [];
  // Épreuves corrigées avec le dictionnaire (grille de mots) : on le charge avant de calculer les classements
  if (trials.some(t => t.status !== 'draft' && TYPES[t.type] && TYPES[t.type].needsDict) && !window.SPEED_DICT.set) {
    try { await window.SPEED_DICT.load(); } catch (e) { showErr(e); }
  }
  // Parties en cours des épreuves par tribus
  const stIds = trials.filter(t => t.status !== 'draft' && TYPES[t.type] && TYPES[t.type].team).map(t => t.id);
  const st = {};
  if (stIds.length) {
    const [tms, mbs, dns] = await Promise.all(['speed_st_team', 'speed_st_member', 'speed_st_done'].map(tb => sb.from(tb).select('*').in('trial_id', stIds).then(r => r.error ? [] : r.data)));
    for (const id of stIds) st[id] = { teams: tms.filter(x => x.trial_id === id), members: mbs.filter(x => x.trial_id === id), done: dns.filter(x => x.trial_id === id) };
  }
  const played = trials.filter(t => t.status !== 'draft').map(t => t.id);
  const away = played.length ? await sb.from('speed_away').select('*').in('trial_id', played).then(r => r.error ? [] : r.data) : [];
  const chIds = trials.filter(t => t.status !== 'draft' && t.type === 'chrono').map(t => t.id);
  const ch = chIds.length ? await sb.from('speed_ch').select('*').in('trial_id', chIds).then(r => r.error ? [] : r.data) : [];
  const clIds = trials.filter(t => t.status !== 'draft' && t.type === 'cluedo').map(t => t.id);
  const [cl, clAns] = clIds.length ? await Promise.all(['speed_cl', 'speed_cl_answer'].map(tb => sb.from(tb).select('*').in('trial_id', clIds).then(r => r.error ? [] : r.data))) : [[], []];
  state = { players, trials, subs, chars, votes, library, usage, st, away, ch, cl, clAns };
  // Classements publiés avant l'ajout du score et des erreurs : on les complète une fois.
  const old = trials.filter(t => t.status === 'published' && Array.isArray(t.results) && t.results.some(r => r.submitted && !('detail' in r)));
  if (old.length && !load.upgrading) {
    load.upgrading = true;
    try { await Promise.all(old.map(t => must(sb.from('speed_trials').update({ results: publicRows(ranking(t)) }).eq('id', t.id)))); }
    finally { load.upgrading = false; }
    return load();
  }
  // Épreuves enregistrées avec une ancienne version (sans les formes des mots, ex. Pédantix) : on les recalcule une fois.
  const stale = trials.filter(t => (t.status === 'draft' || t.status === 'live') && TYPES[t.type] && TYPES[t.type].needsUpgrade && TYPES[t.type].needsUpgrade(t.config || {}));
  if (stale.length && !load.upgrading) {
    load.upgrading = true;
    try {
      for (const t of stale) {
        const config = { ...(t.config || {}) };
        await TYPES[t.type].prepare(config);
        const public_config = { ...TYPES[t.type].publicConfig(config), rules: config.rules || '', video: config.video || '' };
        await must(sb.from('speed_trials').update({ config, public_config }).eq('id', t.id));
      }
    } catch (e) { showErr(e); }
    finally { load.upgrading = false; }
    return load();
  }
  // Vocabulaire des mots proches (Pédantix) : vérifié une fois
  if (load.vocab == null && trials.some(t => t.type === 'pedantix')) {
    const { data, error } = await sb.rpc('speed_vocab_count');
    load.vocab = error ? -1 : (data || 0);
  }
  state.vocab = load.vocab;
  render();
}

// Classement : réponses d'abord, puis meilleur score, puis plus rapide.
// Avec des équipes : un classement par équipe (place et nombre comptés dans l'équipe).
function ranking(t) {
  const type = TYPES[t.type];
  if (type && type.team) return teamRanking(t);
  if (t.type === 'chrono') return chronoRanking(t);
  if (t.type === 'cluedo') return cluedoRanking(t);
  const rows = (t.participants || []).map(pid => {
    const p = state.players.find(x => x.id === pid) || { id: pid, name: '(supprimé)', character: '', status: 'eliminated', photo_v: 0 };
    const s = state.subs.find(x => x.trial_id === t.id && x.player_id === pid);
    const r = s && type ? type.score(t.config, s.answer) : null;
    return { player: p, team: p.team || null, submitted: !!s, answer: s ? s.answer : null, score: r ? r.score : null, detail: r ? r.detail : null, mistakes: s && type && type.mistakes ? type.mistakes(t.config, s.answer) : null, timeMs: s ? s.time_ms + (type && type.penaltyMs ? type.penaltyMs(t.config, s.answer) : 0) : null };
  });
  rows.sort((a, b) => (a.team || '').localeCompare(b.team || '', 'fr') || (b.submitted - a.submitted) || ((b.score ?? 0) - (a.score ?? 0)) || ((a.timeMs ?? 0) - (b.timeMs ?? 0)));
  const count = {}, n = {};
  rows.forEach(r => { n[r.team] = (n[r.team] || 0) + 1; });
  rows.forEach(r => { count[r.team] = (count[r.team] || 0) + 1; r.rank = r.submitted ? count[r.team] : null; r.of = n[r.team]; });
  return rows;
}

// Épreuve par tribus (Le Stratège) : coffre ouvert d'abord (meilleur temps, bonus déduit), sinon le plus d'indices
function teamRanking(t) {
  const st = (state.st || {})[t.id] || { teams: [], members: [], done: [] };
  const bonus = (Number((t.config || {}).bonus_s) || 0) * 1000;
  const teams = st.teams.map(tm => {
    const clues = st.done.filter(d => d.team === tm.team).length;
    const ms = tm.opened_at ? Math.max(0, ts(tm.opened_at) - ts(tm.course_start) - (tm.bonus ? bonus : 0)) : null;
    return { ...tm, clues, ms };
  }).sort((a, b) => (a.ms == null) - (b.ms == null) || (a.ms ?? 0) - (b.ms ?? 0) || b.clues - a.clues);
  const rows = [];
  teams.forEach((tm, k) => {
    const rank = k === 0 || teams[k - 1].ms !== tm.ms || teams[k - 1].clues !== tm.clues ? k + 1 : rows[rows.length - 1].rank;
    for (const m of st.members.filter(x => x.team === tm.team)) {
      const p = state.players.find(x => x.id === m.player_id) || { id: m.player_id, name: '(supprimé)', character: '', status: 'eliminated', photo_v: 0 };
      rows.push({ player: p, team: tm.team || null, submitted: true, answer: null, rank, of: teams.length,
        score: tm.ms != null ? 1e9 - tm.ms : tm.clues, timeMs: tm.ms,
        detail: tm.ms != null ? `Coffre ouvert en ${formatTime(tm.ms)}${tm.bonus ? ' (bonus déduit)' : ''}` : `${tm.clues} indice${tm.clues > 1 ? 's' : ''}`, mistakes: null });
    }
  });
  return rows;
}

// Le maître du temps : le vainqueur, puis les éliminés du dernier au premier sorti
function chronoRanking(t) {
  const c = (state.ch || []).find(x => x.trial_id === t.id);
  const players = (t.participants || []).map(id => state.players.find(p => p.id === id)).filter(Boolean);
  if (!c) return players.map(p => ({ player: p, team: null, submitted: false, answer: null, rank: null, score: 0, detail: '', timeMs: null, mistakes: null }));
  const out = (c.out || []).slice().reverse();
  const rows = [];
  const push = (p, rank, detail) => rows.push({ player: p, team: null, submitted: true, answer: null, rank, of: players.length, score: players.length - rank, detail, timeMs: null, mistakes: null });
  if (c.winner) { const w = players.find(p => p.id === c.winner); if (w) push(w, 1, 'Vainqueur'); }
  else for (const id of c.alive || []) { const p = players.find(x => x.id === id); if (p) push(p, null, 'encore en jeu'); }
  out.forEach((o, i) => { const p = players.find(x => x.id === o.id); if (p) push(p, (c.winner ? 2 : (c.alive || []).length + 1) + i,
    o.reason === 'out' ? `Retiré(e), manche ${o.round}` : `A sauté à ${(o.ms / 1000).toFixed(1).replace('.', ',')} s (manche ${o.round})`); });
  return rows;
}

// Le Détective : 3/3 d'abord (immunisés), puis le nombre de bonnes cartes, puis la réponse la plus ancienne
function cluedoRanking(t) {
  const g = (state.cl || []).find(x => x.trial_id === t.id);
  const ids = g ? Object.keys(g.hands || {}) : (t.participants || []);
  const rows = ids.map(id => {
    const p = state.players.find(x => x.id === id) || { id, name: '(supprimé)', character: '', status: 'eliminated', photo_v: 0 };
    const a = (state.clAns || []).find(x => x.trial_id === t.id && x.player_id === id);
    const sol = g ? g.solution : null;
    const ok = a && sol ? ['s', 'w', 'r'].filter(k => a[k] === sol[k]) : [];
    const timeMs = a && g ? Math.max(0, ts(a.updated_at) - ts(g.started_at)) : null;
    return { player: p, team: null, submitted: !!a, answer: a ? { s: a.s, w: a.w, r: a.r } : null, score: ok.length, timeMs, mistakes: null,
      detail: !a ? 'pas de réponse' : ok.length === 3 ? '3/3 · immunisé' : `${ok.length}/3 (${[['s', 'coupable'], ['w', 'arme'], ['r', 'lieu']].map(([k, l]) => l + (ok.includes(k) ? ' ✓' : ' ✗')).join(', ')})` };
  });
  rows.sort((a, b) => (b.submitted - a.submitted) || (b.score - a.score) || ((a.timeMs ?? 0) - (b.timeMs ?? 0)));
  // Seuls les 3/3 sont 1ers (ex æquo) : ce sont eux que « Immuniser les gagnants » protège
  rows.forEach((r, i) => { r.rank = !r.submitted ? null : r.score === 3 ? 1 : Math.max(2, i + 1); r.of = rows.length; });
  return rows;
}

// ---------- Rendu ----------
let teamsInputFilled = false;
function render() {
  if (!teamsInputFilled && teamsOf().length) { $('#teams-names').value = teamsOf().join(', '); teamsInputFilled = true; }
  const f = fNow();
  const live = state.trials.find(t => t.status === 'live');
  $('#fcount').textContent = `F${f}`;
  $('#sum-label').textContent = (window.PHASES && PHASES[ev().phase] ? PHASES[ev().phase].label : '') + (live ? ` · épreuve en cours : ${live.title}` : '');
  $('#sum-sub').textContent = `${state.players.length} inscrit${state.players.length > 1 ? 's' : ''} sur ${ev().size || 16} places · ${alive().length} en vie`;
  const shownN = ev().cast_revealed ? state.players.length : state.players.filter(p => p.revealed).length;
  const allShown = state.players.length > 0 && shownN === state.players.length;
  $('#cast-badge').textContent = allShown ? 'Cast révélé' : shownN ? `Cast : ${shownN} / ${state.players.length} révélés` : 'Cast secret';
  $('#cast-badge').className = 'badge' + (allShown ? ' published' : '');
  $('#players-count').textContent = `Inscrits — ${state.players.length} / ${ev().size || 16}`;
  document.title = `F${f} · Admin speed`;
  if (typeof renderLibrary === 'function') renderLibrary();
  if (typeof renderProgramme === 'function') renderProgramme();
  if (typeof drAuto === 'function') drAuto();
  renderPlayers();
  if (window.renderFlow) renderFlow();
}

// ---------- Menus ----------
const TAB_KEY = 'speed-admin-tab';
function showTab(name) {
  document.querySelectorAll('.tabs [data-tab]').forEach(b => { b.classList.toggle('active', b.dataset.tab === name); b.setAttribute('aria-selected', b.dataset.tab === name); });
  document.querySelectorAll('.tab[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== name; });
  if (name !== 'test') { showTab.last = name; store.set('localStorage', TAB_KEY, name); }
  if (name === 'programme' && eventId && typeof renderProgramme === 'function') renderProgramme();
  if (name === 'epreuves' && eventId && typeof renderLibrary === 'function') renderLibrary();
  if (name === 'reglages' && typeof vocabStatus === 'function') vocabStatus();
}
document.querySelectorAll('.tabs [data-tab]').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
{ const saved = store.get('localStorage', TAB_KEY); showTab(saved === 'tester' ? 'epreuves' : ['joueurs', 'epreuves', 'programme', 'reglages', 'direct'].includes(saved) ? saved : 'joueurs'); }

const setStatus = (p, status) => () => must(sb.from('speed_players').update(status === 'eliminated' ? { status, immune: false, extra_votes: 0 } : { status }).eq('id', p.id));

const update = (p, values) => () => must(sb.from('speed_players').update(values).eq('id', p.id));

function renderPlayers() {
  const teams = teamsOf();
  const rows = state.players.map(p => {
    const out = p.status === 'eliminated';
    const teamSel = h('select', { 'aria-label': 'Équipe de ' + p.name, onchange: e => act(update(p, { team: e.target.value || null })) },
      h('option', { value: '' }, '—'),
      [...new Set([...teams, p.team].filter(Boolean))].map(tn => h('option', { value: tn, selected: tn === p.team }, tn)));
    return h('tr', { class: out ? 'out' : '' },
      h('td', { style: 'width:120px' }, h('div', { class: 'row' }, portrait(p, 'm'), p.character ? charPortrait(p.character, charV(p.character), 's', out) : null)),
      h('td', {}, h('div', {}, typeof isOnline === 'function' && isOnline(p) ? h('span', { class: 'online-dot on', title: 'Page ouverte' }) : null, h('strong', {}, p.name)), h('div', { class: 'tag' }, p.character || '—')),
      h('td', {}, out ? teamBadge(p.team, allTeams()) : teamSel),
      h('td', {}, out ? null : h('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap' },
        h('button', { class: 'small' + (p.immune ? ' on' : ''), title: 'Immunité pour le prochain conseil', onclick: () => act(update(p, { immune: !p.immune })) }, p.immune ? 'Immunisé ✓' : 'Immuniser'),
        h('span', { class: 'stepper', title: 'Votes en plus contre ce joueur au conseil' },
          h('button', { class: 'small', 'aria-label': 'Retirer un vote', disabled: p.extra_votes <= 0, onclick: () => act(update(p, { extra_votes: Math.max(0, p.extra_votes - 1) })) }, '−'),
          h('b', {}, String(p.extra_votes)),
          h('button', { class: 'small', 'aria-label': 'Ajouter un vote', onclick: () => act(update(p, { extra_votes: p.extra_votes + 1 })) }, '+'),
          h('span', { class: 'tag' }, 'vote' + (p.extra_votes > 1 ? 's' : ''))))),
      h('td', {}, h('span', { class: 'mono code' }, p.code)),
      h('td', { class: 'hide-sm' }, h('span', { class: 'badge' + (out ? ' out' : '') }, out ? 'Éliminé' : 'En vie')),
      h('td', { class: 'acts' },
        out
          ? h('button', { class: 'small', onclick: () => act(update(p, { status: 'alive' })) }, 'Repêcher')
          : h('button', { class: 'small danger', onclick: () => act(update(p, { status: 'eliminated', immune: false, extra_votes: 0 }), `Éliminer ${p.name} ?`) }, 'Éliminer'),
        h('button', { class: 'small', onclick: () => editPlayer(p) }, 'Modifier'),
      ),
    );
  });
  $('#players').replaceChildren(...(rows.length ? rows : [h('tr', {}, h('td', { colspan: '7', class: 'muted' }, 'Aucun joueur pour l’instant.'))]));

  // Résumé des équipes
  const alivePl = alive();
  const summary = teams.map(tn => {
    const n = alivePl.filter(p => p.team === tn).length;
    return h('span', { class: 'badge team', style: `--team:${teamColor(tn, allTeams())}` }, `${tn} · ${n}`);
  });
  const none = alivePl.filter(p => !p.team).length;
  if (teams.length && none) summary.push(h('span', { class: 'badge' }, `Sans équipe · ${none}`));
  $('#teams-summary').replaceChildren(...(summary.length ? summary : [h('span', { class: 'tag' }, 'Pas d’équipes (individuel)')]));
}

// Tirage au sort : joueurs en vie mélangés, répartis à parts égales.
$('#teams-form').addEventListener('submit', e => {
  e.preventDefault();
  const names = [...new Set($('#teams-names').value.split(',').map(s => s.trim().slice(0, 40)).filter(Boolean))];
  if (names.length < 2) return showErr(new Error('Indique au moins deux noms d’équipe.'));
  const pl = alive();
  if (!pl.length) return showErr(new Error('Aucun joueur en vie.'));
  act(async () => {
    const shuffled = [...pl];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    await Promise.all(shuffled.map((p, i) => must(sb.from('speed_players').update({ team: names[i % names.length] }).eq('id', p.id))));
    await Promise.all(state.players.filter(p => p.status === 'eliminated' && p.team).map(p => must(sb.from('speed_players').update({ team: null }).eq('id', p.id))));
    flash('Équipes tirées au sort ✓');
  }, `Tirer au sort ${pl.length} joueurs en ${names.length} équipes (${names.join(', ')}) ? Les équipes actuelles seront remplacées.`);
});
$('#teams-merge').addEventListener('click', () => {
  if (!teamsOf().length) return showErr(new Error('Il n’y a pas d’équipes à retirer.'));
  act(async () => { await must(sb.from('speed_players').update({ team: null }).eq('event_id', eventId)); flash('Merge : équipes retirées ✓'); },
    'Merge : retirer les équipes de tous les joueurs ? Les épreuves suivantes seront individuelles.');
});
$('#council-reset').addEventListener('click', () => {
  act(async () => { await must(sb.from('speed_players').update({ immune: false, extra_votes: 0 }).eq('event_id', eventId)); flash('Immunités et votes en plus remis à zéro ✓'); },
    'Retirer toutes les immunités et tous les votes en plus ?');
});

// Rattache une épreuve à un tour (et la retire des autres tours)
async function setTourTrial(n, trialId) {
  const rows = tours().map(t => ({ ...t, trial_id: t.trial_id === trialId ? null : (t.trial_id || null) }));
  const row = rows.find(t => t.n === n); if (row) row.trial_id = trialId;
  await must(sb.from('speed_events').update({ tours: rows }).eq('id', eventId));
  await loadEvents();
}

// opts.live : version « En direct » (sans Modifier / Tester / Supprimer / Remettre à zéro)
function trialCard(t, opts = {}) {
  const type = TYPES[t.type];
  const run = (action, results) => () => must(sb.rpc('speed_trial_action', { p_trial: t.id, p_action: action, p_results: results ?? null }));
  const rank = t.status === 'draft' ? null : ranking(t);
  const answered = rank ? rank.filter(r => r.submitted).length : 0;
  const buttons = [];
  if (t.status === 'draft') buttons.push(h('button', { class: 'accent', onclick: () => act(async () => { await run('launch')(); await must(sb.rpc('speed_set_phase', { p_event: eventId, p_phase: 'trial' })); }, `Lancer « ${t.title} » pour les ${alive().length} joueurs en vie ? Le déroulé passe sur « Épreuve ».`) }, 'Lancer l’épreuve'));
  if (t.status === 'live' && !opts.live) buttons.push(h('button', { class: 'primary', onclick: () => act(run('close'), 'Terminer l’épreuve ? Plus personne ne pourra répondre.') }, 'Terminer l’épreuve'));
  if (t.status === 'closed') buttons.push(h('button', { class: 'accent', onclick: () => act(run('publish', publicRows(rank))) }, 'Publier le classement'));
  if (t.status === 'published') buttons.push(h('button', { onclick: () => act(run('unpublish')) }, 'Masquer le classement'));

  if (t.status === 'draft' || t.status === 'live') { const vb = videoButton(t); if (vb) buttons.push(vb); }
  if (t.status === 'closed' || t.status === 'published') {
    const winners = winnersOf(rank);
    buttons.push(h('button', { class: 'on', disabled: !winners.length, onclick: () => act(async () => {
      await Promise.all(winners.map(p => must(sb.from('speed_players').update({ immune: true }).eq('id', p.id))));
      flash('Immunité donnée : ' + winners.map(p => p.name).join(', '));
    }, `Donner l’immunité à ${winners.map(p => p.name).join(', ')} ?`) }, `🛡 Immuniser les gagnants (${winners.map(p => p.name).join(', ') || '—'})`));
  }
  if (t.status !== 'draft' && !opts.live) buttons.push(h('button', { onclick: () => act(run('reset'), 'Remettre en brouillon ? Toutes les réponses seront effacées.') }, 'Remettre à zéro (rejouable)'));

  return h('section', { class: 'card' + (t.status === 'live' ? ' live' : '') },
    h('div', { class: 'card-head' },
      h('h3', {}, t.title),
      h('span', { class: `badge ${t.status}` }, STATUS[t.status] + (rank ? ` · ${answered}/${t.participants.length} réponses` : '')),
    ),
    h('p', { class: 'tag' }, type ? type.label : t.type),
    type && type.adminSummary && !opts.live ? type.adminSummary(t.config || {}) : null,
    t.type === 'pedantix' && state.vocab != null && state.vocab < 60000 ? h('p', { class: 'error' }, state.vocab < 0
      ? 'Mots proches désactivés : lance update-50 puis update-51 (fichiers SQL) dans Supabase.'
      : `Mots proches désactivés : vocabulaire non installé (${state.vocab} / 60 000). Va dans Réglages → « Installer le vocabulaire ».`) : null,
    rank ? rankingTable(rank, t, opts) : null,
    buttons.length ? h('div', { class: 'actions' }, buttons) : null,
  );
}

// Gagnants : le 1er de chaque équipe (ou le 1er tout court sans équipes), encore en vie.
function winnersOf(rank) {
  return (rank || []).filter(r => r.rank === 1).map(r => state.players.find(p => p.id === r.player.id)).filter(p => p && p.status === 'alive');
}

// Ce que les joueurs verront : place, score, temps. Les erreurs ne sont envoyées qu'au joueur concerné (voir speed_state).
const publicRows = rank => rank.map(r => ({ rank: r.rank, of: r.of, team: r.team, id: r.player.id, name: r.player.name, character: r.player.character, submitted: r.submitted, timeMs: r.timeMs, detail: r.detail, mistakes: r.mistakes }));

function answerText(t, answer) {
  const type = TYPES[t.type];
  if (answer == null) return '—';
  if (type && type.formatAnswer) return type.formatAnswer(t.config, answer);
  return typeof answer === 'string' ? answer : JSON.stringify(answer);
}

// opts.live : sans les boutons Immuniser / Éliminer par joueur (gérés à gauche et au conseil)
// Sorties de page pendant l'épreuve (onglet ou application quittés) : en rouge, avec le temps passé dehors
function awayCell(t, playerId) {
  const a = (state.away || []).find(x => x.trial_id === t.id && x.player_id === playerId);
  if (!a || !a.exits) return h('td', { class: 'r small muted' }, '—');
  return h('td', { class: 'r small away', title: `${a.exits} sortie(s) de la page, ${formatTime(Number(a.away_ms))} au total hors de l’épreuve` },
    `⚠ ${a.exits} · ${formatTime(Number(a.away_ms))}`);
}
function rankingTable(rank, t, opts = {}) {
  return h('table', { style: 'margin-top:12px' },
    h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, 'Joueur'), h('th', {}, 'Réponse'), h('th', {}, 'Résultat'), h('th', { class: 'r' }, 'Temps'), h('th', { class: 'r', title: 'Onglet ou application quittés pendant l’épreuve' }, 'Sorties'), h('th', {}))),
    h('tbody', {}, rank.flatMap((r, i) => {
      const p = state.players.find(x => x.id === r.player.id);
      const isAlive = p && p.status === 'alive';
      const head = r.team && (i === 0 || rank[i - 1].team !== r.team)
        ? [h('tr', { class: 'group' }, h('td', { colspan: '7' }, teamBadge(r.team, allTeams())))] : [];
      return [...head, h('tr', { class: isAlive ? '' : 'out' },
        h('td', { class: 'num' }, r.rank ?? '—'),
        h('td', {}, h('div', { class: 'who' }, portrait(r.player, 'xs'), h('div', {}, r.player.name, p && p.immune ? ' 🛡' : '', h('div', { class: 'tag' }, r.player.character || '')))),
        h('td', { class: 'small' }, r.submitted ? answerText(t, r.answer) : h('span', { class: 'muted' }, 'pas encore répondu')),
        h('td', { class: 'small ' + (r.score > 0 ? 'ok' : 'ko') }, r.detail ?? ''),
        h('td', { class: 'r small' }, formatTime(r.timeMs)),
        awayCell(t, r.player.id),
        h('td', { class: 'r' }, opts.live ? (p && p.immune ? '🛡' : '') : isAlive
          ? h('span', { class: 'row', style: 'justify-content:flex-end;gap:4px' },
              h('button', { class: 'small' + (p.immune ? ' on' : ''), onclick: () => act(update(p, { immune: !p.immune })) }, p.immune ? 'Immunisé ✓' : 'Immuniser'),
              h('button', { class: 'small danger', onclick: () => act(setStatus(p, 'eliminated'), `Éliminer ${p.name} ?`) }, 'Éliminer'))
          : (p ? h('span', { class: 'badge out' }, 'Éliminé') : null)),
      )];
    })),
  );
}

// ---------- Codes ----------
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sans 0/O/1/I
function randomCode() {
  const b = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(b, x => ALPHABET[x % ALPHABET.length]).join('');
}
// Réessaie avec un autre code si (rarement) il est déjà pris.
async function withNewCode(fn) {
  for (let i = 0; i < 5; i++) {
    try { return await fn(randomCode()); }
    catch (e) { if (!/duplicate|unique/i.test(e.message)) throw e; }
  }
  throw new Error('Impossible de générer un code unique, réessaie.');
}

// ---------- Formulaire joueur ----------
function setPreview(id, node) {
  node.id = id;
  $('#' + id).replaceWith(node);
}
// Aperçu de l'image du personnage tapé ou choisi dans la liste.
function updateCharPreview(auto) {
  const name = $('#p-char').value.trim();
  if (pendingChar) return;
  const v = charV(name);
  if (auto === true && name && !v && KNOWN.has(name)) searchAnilist(name);
  setPreview('c-preview', name && v ? charPortrait(name, v, 'm') : h('div', { class: 'portrait m' }, h('span', {}, name ? initials(name) : '?')));
  $('#c-note').textContent = !name ? 'Choisis un personnage.'
    : v ? 'Image déjà enregistrée. Cherche sur AniList ou importe un fichier pour la remplacer.'
    : 'Pas encore d’image : choisis-la sur AniList (une seule fois, elle sera réutilisée).';
}
// ---------- Images AniList ----------
const ANILIST_QUERY = `query ($search: String) { Page(perPage: 12) { characters(search: $search, sort: [SEARCH_MATCH, FAVOURITES_DESC]) {
  id name { full } image { large } media(perPage: 1, sort: POPULARITY_DESC) { nodes { title { romaji } } } } } }`;
let anilistSeq = 0;
async function searchAnilist(name) {
  const seq = ++anilistSeq;
  const box = $('#c-results');
  if (!name) { box.replaceChildren(); return; }
  box.replaceChildren(h('p', { class: 'msg' }, 'Recherche sur AniList…'));
  try {
    const r = await fetch('https://graphql.anilist.co', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: ANILIST_QUERY, variables: { search: name } }),
    });
    if (!r.ok) throw new Error('AniList ne répond pas (' + r.status + ')');
    const list = ((((await r.json()).data || {}).Page || {}).characters || [])
      .filter(c => c.image && /^https:\/\//.test(c.image.large || ''))
      .map(c => ({ name: c.name.full, img: c.image.large, media: ((c.media.nodes || [])[0] || {}).title?.romaji || '' }));
    // Les personnages de Danganronpa d'abord.
    list.sort((a, b) => (/dangan/i.test(b.media) - /dangan/i.test(a.media)));
    if (seq !== anilistSeq) return;
    box.replaceChildren(...(list.length ? list.slice(0, 8).map(c => h('button', {
      type: 'button', title: c.media,
      onclick: async () => {
        const f = await openCropper(c.img, { x: 50, y: 15, z: 1 });
        if (!f) return;
        await setCharPending(withFrame(c.img, f));
        box.replaceChildren();
      },
    }, h('img', { src: c.img, alt: '', loading: 'lazy' }), h('div', { class: 'an' }, c.name), h('div', { class: 'am' }, c.media))) : [h('p', { class: 'msg' }, 'Aucun personnage trouvé sur AniList.')]));
  } catch (e) {
    if (seq === anilistSeq) box.replaceChildren(h('p', { class: 'msg' }, 'Recherche AniList impossible : ' + e.message + '. Tu peux importer une image à la place.'));
  }
}
$('#c-search').addEventListener('click', () => searchAnilist($('#p-char').value.trim()));
const KNOWN = new Set([...document.querySelectorAll('#characters option')].map(o => o.value));

function resetPlayerForm() {
  editingId = null; pendingPhoto = null; pendingChar = null; pendingPhotoRaw = null; pendingCharRaw = null;
  $('#player-form').reset();
  $('#c-results').replaceChildren();
  setPreview('p-preview', h('div', { class: 'portrait m' }, h('span', {}, '?')));
  updateCharPreview();
  $('#player-form-title').textContent = 'Ajouter un joueur';
  $('#p-submit').textContent = 'Ajouter le joueur';
  $('#p-cancel').hidden = true;
  $('#p-newcode').hidden = true;
  $('#p-delete').hidden = true;
}
function editPlayer(p) {
  resetPlayerForm();
  editingId = p.id;
  $('#p-name').value = p.name;
  $('#p-char').value = p.character || '';
  setPreview('p-preview', portrait({ ...p, status: 'alive' }, 'm'));
  updateCharPreview();
  $('#player-form-title').textContent = 'Modifier ' + p.name;
  $('#p-submit').textContent = 'Enregistrer';
  $('#p-cancel').hidden = false;
  $('#p-newcode').hidden = false;
  $('#p-delete').hidden = false;
  $('#player-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
  $('#p-name').focus();
}
$('#p-cancel').addEventListener('click', resetPlayerForm);
$('#p-newcode').addEventListener('click', async () => {
  const p = state.players.find(x => x.id === editingId);
  if (!p) return;
  if (await act(() => withNewCode(code => must(sb.from('speed_players').update({ code }).eq('id', p.id))), `Générer un nouveau code pour ${p.name} ? L’ancien ne marchera plus.`)) flash('Nouveau code pour ' + p.name + ' ✓');
});
$('#p-delete').addEventListener('click', async () => {
  const p = state.players.find(x => x.id === editingId);
  if (!p) return;
  if (await act(() => must(sb.from('speed_players').delete().eq('id', p.id)), `Supprimer définitivement ${p.name} ?`)) resetPlayerForm();
});
$('#p-char').addEventListener('input', () => { pendingChar = null; pendingCharRaw = null; updateCharPreview(true); });
$('#p-photo').addEventListener('change', async e => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const raw = await loadFile(file);
    const f = await openCropper(raw, { x: 50, y: 50, z: 1 });
    e.target.value = '';
    if (!f) return;
    pendingPhotoRaw = raw;
    await setPhotoPending(await cropToDataUrl(raw, f));
  } catch (ex) { showErr(ex); }
});
$('#c-photo').addEventListener('change', async e => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const raw = await loadFile(file);
    const f = await openCropper(raw, { x: 50, y: 20, z: 1 });
    e.target.value = '';
    if (!f) return;
    pendingCharRaw = raw;
    await setCharPending(await cropToDataUrl(raw, f));
  } catch (ex) { showErr(ex); }
});
// Recadrer la photo de profil (nouvelle ou déjà enregistrée).
$('#p-recrop').addEventListener('click', async () => {
  try {
    const raw = pendingPhotoRaw || (editingId && (state.players.find(x => x.id === editingId) || {}).photo_v ? await photoLoader(editingId) : null);
    if (!raw) return showErr(new Error('Ajoute d’abord une photo de profil.'));
    const f = await openCropper(raw, { x: 50, y: 50, z: 1 });
    if (!f) return;
    pendingPhotoRaw = raw;
    await setPhotoPending(await cropToDataUrl(raw, f));
  } catch (ex) { showErr(ex); }
});
// Recadrer l'image du personnage (lien AniList : cadrage enregistré ; fichier : image recoupée).
$('#c-recrop').addEventListener('click', async () => {
  try {
    const name = $('#p-char').value.trim();
    const src = pendingCharRaw || pendingChar || (name && charV(name) ? await charLoader(name) : null);
    if (!src) return showErr(new Error('Choisis d’abord une image pour ce personnage.'));
    const isLink = /^https:/.test(src);
    const f = await openCropper(src, isLink ? (parseFrame(src) || { x: 50, y: 15, z: 1 }) : { x: 50, y: 50, z: 1 });
    if (!f) return;
    if (isLink) await setCharPending(withFrame(src, f));
    else { pendingCharRaw = src; await setCharPending(await cropToDataUrl(src, f)); }
  } catch (ex) { showErr(ex); }
});
// Une photo validée est enregistrée tout de suite si le joueur existe déjà.
async function setPhotoPending(src) {
  setPreview('p-preview', h('div', { class: 'portrait m' }, framedImg(src)));
  const p = editingId && state.players.find(x => x.id === editingId);
  if (!p) { pendingPhoto = src; return; }
  const ok = await act(() => must(sb.from('speed_players').update({ photo: src, photo_v: p.photo_v + 1 }).eq('id', p.id)));
  if (ok) { pendingPhoto = null; flash('Photo de profil enregistrée ✓'); }
  else pendingPhoto = src;
}
// Une image de personnage validée est enregistrée tout de suite (elle ne dépend pas du joueur).
async function setCharPending(src) {
  setPreview('c-preview', h('div', { class: 'portrait m char' }, framedImg(src)));
  const name = $('#p-char').value.trim().slice(0, 60);
  if (!name) { pendingChar = src; $('#c-note').textContent = 'Indique le nom du personnage : l’image sera enregistrée avec le joueur.'; return; }
  const ok = await act(() => must(sb.from('speed_characters').upsert({ name, photo: src, photo_v: charV(name) + 1, updated_at: new Date().toISOString() }, { onConflict: 'name' })));
  if (ok) { pendingChar = null; $('#c-note').textContent = `Image de ${name} enregistrée ✓ (réutilisée pour toutes les speeds).`; }
  else pendingChar = src;
}
// Petit message de confirmation.
function flash(msg) {
  const el = h('div', { class: 'flash', role: 'status' }, msg);
  document.body.append(el);
  setTimeout(() => el.remove(), 2600);
}

// ---------- Recadrage ----------
// Ouvre la fenêtre de recadrage. Renvoie { x, y, z } ou null si annulé.
function openCropper(src, start) {
  return new Promise(resolve => {
    const f = { ...(start || { x: 50, y: 50, z: 1 }) };
    const img = h('img', { src: String(src).replace(/#.*$/, ''), alt: '', draggable: 'false' });
    const frame = h('div', { class: 'crop-frame', title: 'Fais glisser pour placer l’image' }, img);
    const zoom = h('input', { type: 'range', min: '1', max: '3', step: '0.01', value: String(f.z), 'aria-label': 'Zoom' });
    const clamp = v => Math.max(0, Math.min(100, v));
    const draw = () => applyFrame(img, f);
    let drag = null;
    frame.addEventListener('pointerdown', e => { e.preventDefault(); drag = { x: e.clientX, y: e.clientY, fx: f.x, fy: f.y }; frame.setPointerCapture(e.pointerId); });
    frame.addEventListener('pointermove', e => {
      if (!drag) return;
      const k = 100 / frame.clientWidth / f.z * 1.6;
      f.x = clamp(drag.fx - (e.clientX - drag.x) * k);
      f.y = clamp(drag.fy - (e.clientY - drag.y) * k);
      draw();
    });
    const stop = () => { drag = null; };
    frame.addEventListener('pointerup', stop); frame.addEventListener('pointercancel', stop);
    frame.addEventListener('wheel', e => { e.preventDefault(); f.z = Math.max(1, Math.min(3, f.z - e.deltaY * 0.002)); zoom.value = String(f.z); draw(); }, { passive: false });
    zoom.addEventListener('input', () => { f.z = +zoom.value; draw(); });
    const onKey = e => { if (e.key === 'Escape') close(null); };
    const close = v => { overlay.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const overlay = h('div', { class: 'modal', onclick: e => { if (e.target === overlay) close(null); } },
      h('div', { class: 'modal-card', role: 'dialog', 'aria-label': 'Recadrer l’image' },
        h('h3', {}, 'Recadrer l’image'),
        h('p', { class: 'note' }, 'Fais glisser l’image pour la placer, puis règle le zoom.'),
        frame,
        h('label', {}, 'Zoom'), zoom,
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'accent', onclick: () => close({ ...f }) }, 'Valider'),
          h('button', { type: 'button', onclick: () => close(null) }, 'Annuler'),
          h('button', { type: 'button', class: 'link', onclick: () => { Object.assign(f, start || { x: 50, y: 50, z: 1 }); zoom.value = String(f.z); draw(); } }, 'Réinitialiser'),
        ),
      ),
    );
    document.addEventListener('keydown', onKey);
    document.body.append(overlay);
    draw();
  });
}

// Lit un fichier image (réduit à 1200 px max pour rester léger).
function loadFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 1200 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.9));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image illisible')); };
    img.src = url;
  });
}

// Découpe l'image selon le cadrage, en carré de 400 px (même rendu que l'aperçu).
function cropToDataUrl(src, f, size = 400) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size, size);
      const s0 = Math.max(size / img.width, size / img.height);
      const W = img.width * s0, H = img.height * s0;
      const ox = (size - W) * f.x / 100, oy = (size - H) * f.y / 100;
      const Ox = size * f.x / 100, Oy = size * f.y / 100;
      ctx.drawImage(img, Ox + (ox - Ox) * f.z, Oy + (oy - Oy) * f.z, W * f.z, H * f.z);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => reject(new Error('Image illisible'));
    img.src = src;
  });
}

$('#player-form').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('#p-name').value.trim();
  const character = $('#p-char').value.trim().slice(0, 60);
  if (!name) return;
  if (pendingChar && !character) return showErr(new Error('Indique le nom du personnage pour enregistrer son image.'));
  const body = { name: name.slice(0, 60), character };
  const ok = await act(async () => {
    if (pendingChar) {
      await must(sb.from('speed_characters').upsert({ name: character, photo: pendingChar, photo_v: charV(character) + 1, updated_at: new Date().toISOString() }, { onConflict: 'name' }));
    }
    if (editingId) {
      const p = state.players.find(x => x.id === editingId);
      if (pendingPhoto) Object.assign(body, { photo: pendingPhoto, photo_v: (p ? p.photo_v : 0) + 1 });
      await must(sb.from('speed_players').update(body).eq('id', editingId));
    } else {
      if (pendingPhoto) Object.assign(body, { photo: pendingPhoto, photo_v: 1 });
      await withNewCode(code => must(sb.from('speed_players').insert({ ...body, event_id: eventId, code })));
    }
  });
  if (ok) resetPlayerForm();
});
$('#copy-codes').addEventListener('click', async () => {
  const text = state.players.map(p => `${p.name}${p.character ? ` (${p.character})` : ''} : ${p.code}`).join('\n');
  try { await navigator.clipboard.writeText(text); $('#copy-codes').textContent = 'Codes copiés ✓'; }
  catch { prompt('Copie ce texte :', text); }
  setTimeout(() => { $('#copy-codes').textContent = 'Copier tous les codes'; }, 2000);
});

// ---------- Formulaire épreuve ----------
function fillTypes() {
  $('#t-type').replaceChildren(...Object.entries(TYPES).map(([key, t]) => h('option', { value: key }, t.label)));
  renderTypeFields();
}
function renderTypeFields(values) {
  const type = TYPES[$('#t-type').value];
  const v = values || {};
  const fields = [...(type ? type.fields : []), ...(window.SPEED_COMMON_FIELDS || [])];
  // Pour la speed Danganronpa, les réglages sont fixés : on les garde (valeurs par défaut) mais on ne les montre pas
  const hide = new Set((window.SPEED_FIXED || {})[$('#t-type').value] || []);
  $('#t-fields').replaceChildren(...fields.map(f => {
    const el = fieldEl(f, v);
    if (hide.has(f.key)) el.hidden = true;
    return el;
  }));
  if (type && type.adminForm) type.adminForm($('#t-fields'));
}
function fieldEl(f, v) {
  {
    const id = 'f-' + f.key;
    const val = v[f.key] !== undefined ? v[f.key] : f.value;
    if (f.kind === 'check') return h('label', { class: 'check' }, h('input', { type: 'checkbox', id, 'data-key': f.key, 'data-kind': f.kind, checked: !!val }), f.label);
    if (f.kind === 'hidden') return h('input', { type: 'hidden', id, 'data-key': f.key, 'data-kind': f.kind, value: typeof val === 'string' ? val : (val ? JSON.stringify(val) : '') });
    const input = f.kind === 'text' ? h('input', { type: 'text', id, 'data-key': f.key, 'data-kind': f.kind, value: val || '' })
      : f.kind === 'select' ? h('select', { id, 'data-key': f.key, 'data-kind': f.kind }, f.options.map(([o, l]) => h('option', { value: o, selected: o === val }, l)))
      : h('textarea', { id, 'data-key': f.key, 'data-kind': f.kind, rows: f.kind === 'lines' ? '10' : '3' }, Array.isArray(val) ? val.join('\n') : (val || ''));
    return h('div', {}, h('label', { for: id }, f.label), input);
  }
}
boot().catch(e => gate('Erreur : ' + e.message));
