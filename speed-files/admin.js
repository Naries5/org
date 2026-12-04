// Panneau d'administration des speeds (admins et propriétaire d'ORG-Central, connexion Discord).
const sb = speedClient(true);
const EVENT_KEY = 'speed-event';
const POLL_MS = 4000;
const STATUS = { draft: 'Brouillon', live: 'En cours', closed: 'Terminée', published: 'Classement publié' };
const TYPES = window.SPEED_TYPES;
const PLAYER_COLS = 'id,event_id,name,character,photo_v,code,status,created_at';

let events = [];
let eventId = null;
let state = { players: [], trials: [], subs: [] };
let timer = null;
let editingId = null;     // joueur en cours de modification
let pendingPhoto = null;  // photo choisie, pas encore envoyée

photoLoader = async id => (await must(sb.from('speed_players').select('photo').eq('id', id).single())).photo;

const alive = () => state.players.filter(p => p.status === 'alive');
const showErr = e => { $('#err').textContent = e ? e.message : ''; };

// Lance une action puis recharge l'écran.
async function act(fn, confirmMsg) {
  if (confirmMsg && !confirm(confirmMsg)) return false;
  try { await fn(); showErr(null); await load(); return true; }
  catch (e) { showErr(e); return false; }
}

// ---------- Accès ----------
function gate(msg, ...buttons) {
  $('#panel').hidden = true; $('#first').hidden = true; $('#gate').hidden = false;
  $('#gate-msg').textContent = msg;
  $('#gate-actions').replaceChildren(...buttons);
}

async function boot() {
  let session = null;
  try { session = (await sb.auth.getSession()).data.session; } catch {}
  if (!session) {
    return gate('Connecte-toi avec ton compte Discord d’ORG-Central.',
      h('button', { class: 'primary', onclick: () => sb.auth.signInWithOAuth({ provider: 'discord', options: { redirectTo: location.origin + '/speed/admin' } }) }, 'Se connecter avec Discord'));
  }
  let staff = false;
  try { staff = (await must(sb.rpc('speed_is_staff'))) === true; } catch (e) {
    return gate('La base n’est pas prête : as-tu lancé update-35-speed.sql dans Supabase ? (' + e.message + ')');
  }
  if (!staff) return gate('Ton compte n’a pas accès aux speeds. Seuls les admins d’ORG-Central peuvent les gérer.', h('a', { href: '/' }, 'Retour au wiki'));
  await loadEvents();
}

async function loadEvents() {
  events = await must(sb.from('speed_events').select('*').order('created_at', { ascending: false }));
  if (!events.length) {
    $('#gate').hidden = true; $('#panel').hidden = true; $('#first').hidden = false;
    $('#first-title').focus();
    return;
  }
  const saved = store.get('localStorage', EVENT_KEY);
  eventId = events.some(e => e.id === saved) ? saved : events[0].id;
  $('#event-select').replaceChildren(...events.map(e => h('option', { value: e.id }, e.title)));
  $('#event-select').value = eventId;
  $('#gate').hidden = true; $('#first').hidden = true; $('#panel').hidden = false;
  $('#s-title').value = events.find(e => e.id === eventId).title;
  fillTypes();
  await load();
  clearInterval(timer);
  timer = setInterval(() => load().catch(() => {}), POLL_MS);
}

async function createEvent(title) {
  const ev = await must(sb.from('speed_events').insert({ title: title.trim().slice(0, 120) }).select().single());
  store.set('localStorage', EVENT_KEY, ev.id);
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
  if (title) act(async () => { await must(sb.from('speed_events').update({ title }).eq('id', eventId)); await loadEvents(); });
});
$('#event-delete').addEventListener('click', async () => {
  const ev = events.find(x => x.id === eventId);
  if (!confirm(`Supprimer « ${ev.title} » avec tous ses joueurs, épreuves et réponses ? C’est définitif.`)) return;
  try { await must(sb.from('speed_events').delete().eq('id', eventId)); store.del('localStorage', EVENT_KEY); await loadEvents(); }
  catch (ex) { showErr(ex); }
});

// ---------- Données ----------
async function load() {
  const [players, trials] = await Promise.all([
    must(sb.from('speed_players').select(PLAYER_COLS).eq('event_id', eventId).order('created_at')),
    must(sb.from('speed_trials').select('*').eq('event_id', eventId).order('created_at')),
  ]);
  const started = trials.filter(t => t.status !== 'draft').map(t => t.id);
  const subs = started.length ? await must(sb.from('speed_submissions').select('*').in('trial_id', started)) : [];
  state = { players, trials, subs };
  render();
}

// Classement : réponses d'abord, puis meilleur score, puis plus rapide.
function ranking(t) {
  const type = TYPES[t.type];
  const rows = (t.participants || []).map(pid => {
    const p = state.players.find(x => x.id === pid) || { id: pid, name: '(supprimé)', character: '', status: 'eliminated', photo_v: 0 };
    const s = state.subs.find(x => x.trial_id === t.id && x.player_id === pid);
    const r = s && type ? type.score(t.config, s.answer) : null;
    return { player: p, submitted: !!s, answer: s ? s.answer : null, score: r ? r.score : null, detail: r ? r.detail : null, timeMs: s ? s.time_ms : null };
  });
  rows.sort((a, b) => (b.submitted - a.submitted) || ((b.score ?? 0) - (a.score ?? 0)) || ((a.timeMs ?? 0) - (b.timeMs ?? 0)));
  rows.forEach((r, i) => { r.rank = r.submitted ? i + 1 : null; });
  return rows;
}

// ---------- Rendu ----------
function render() {
  $('#fcount').textContent = `F${alive().length}`;
  document.title = `F${alive().length} — Admin speed`;
  renderTrials();
  renderPlayers();
}

const setStatus = (p, status) => () => must(sb.from('speed_players').update({ status }).eq('id', p.id));

function renderPlayers() {
  const rows = state.players.map(p => {
    const out = p.status === 'eliminated';
    return h('tr', { class: out ? 'out' : '' },
      h('td', { style: 'width:52px' }, portrait(p, 'm')),
      h('td', {}, h('div', {}, h('strong', {}, p.name)), h('div', { class: 'tag' }, p.character || '—')),
      h('td', {}, h('span', { class: 'mono code' }, p.code)),
      h('td', { class: 'hide-sm' }, h('span', { class: 'badge' + (out ? ' out' : '') }, out ? 'Éliminé' : 'En vie')),
      h('td', { class: 'acts' },
        out
          ? h('button', { class: 'small', onclick: () => act(setStatus(p, 'alive')) }, 'Repêcher')
          : h('button', { class: 'small danger', onclick: () => act(setStatus(p, 'eliminated'), `Éliminer ${p.name} ?`) }, 'Éliminer'),
        h('button', { class: 'small', onclick: () => editPlayer(p) }, 'Modifier'),
        h('button', { class: 'small', onclick: () => act(() => withNewCode(code => must(sb.from('speed_players').update({ code }).eq('id', p.id))), `Générer un nouveau code pour ${p.name} ? L’ancien ne marchera plus.`) }, 'Nouveau code'),
        h('button', { class: 'small', onclick: () => act(() => must(sb.from('speed_players').delete().eq('id', p.id)), `Supprimer définitivement ${p.name} ?`) }, 'Supprimer'),
      ),
    );
  });
  $('#players').replaceChildren(...(rows.length ? rows : [h('tr', {}, h('td', { colspan: '5', class: 'muted' }, 'Aucun joueur pour l’instant.'))]));
}

function renderTrials() {
  const list = [...state.trials].reverse();
  $('#trials').replaceChildren(...(list.length ? list.map(trialCard) : [h('p', { class: 'muted', style: 'margin-bottom:14px' }, 'Aucune épreuve.')]));
}

function trialCard(t) {
  const type = TYPES[t.type];
  const run = (action, results) => () => must(sb.rpc('speed_trial_action', { p_trial: t.id, p_action: action, p_results: results ?? null }));
  const rank = t.status === 'draft' ? null : ranking(t);
  const answered = rank ? rank.filter(r => r.submitted).length : 0;
  const buttons = [];
  if (t.status === 'draft') buttons.push(h('button', { class: 'primary', onclick: () => act(run('launch'), `Lancer « ${t.title} » pour les ${alive().length} joueurs en vie ?`) }, 'Lancer l’épreuve'));
  if (t.status === 'live') buttons.push(h('button', { class: 'primary', onclick: () => act(run('close'), 'Terminer l’épreuve ? Plus personne ne pourra répondre.') }, 'Terminer l’épreuve'));
  if (t.status === 'closed') buttons.push(h('button', { class: 'primary', onclick: () => act(run('publish', publicRows(rank))) }, 'Publier le classement'));
  if (t.status === 'published') buttons.push(h('button', { onclick: () => act(run('unpublish')) }, 'Masquer le classement'));
  if (t.status !== 'draft') buttons.push(h('button', { onclick: () => act(run('reset'), 'Remettre en brouillon ? Toutes les réponses seront effacées.') }, 'Remettre à zéro'));
  buttons.push(h('button', { class: 'danger', onclick: () => act(() => must(sb.from('speed_trials').delete().eq('id', t.id)), `Supprimer « ${t.title} » et ses réponses ?`) }, 'Supprimer'));

  return h('div', { class: 'card' + (t.status === 'live' ? ' live' : '') },
    h('div', { class: 'card-head' },
      h('h3', {}, t.title),
      h('span', { class: `badge ${t.status}` }, STATUS[t.status] + (rank ? ` · ${answered}/${t.participants.length} réponses` : '')),
    ),
    h('p', { class: 'tag' }, type ? type.label : t.type),
    rank ? rankingTable(rank) : null,
    h('div', { class: 'actions' }, buttons),
  );
}

// Ce que les joueurs verront (sans les réponses ni la correction détaillée).
const publicRows = rank => rank.map(r => ({ rank: r.rank, id: r.player.id, name: r.player.name, character: r.player.character, submitted: r.submitted, timeMs: r.timeMs }));

function rankingTable(rank) {
  return h('table', { style: 'margin-top:12px' },
    h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, 'Joueur'), h('th', {}, 'Réponse'), h('th', {}, 'Résultat'), h('th', { class: 'r' }, 'Temps'), h('th', {}))),
    h('tbody', {}, rank.map(r => {
      const p = state.players.find(x => x.id === r.player.id);
      const isAlive = p && p.status === 'alive';
      return h('tr', { class: isAlive ? '' : 'out' },
        h('td', { class: 'num' }, r.rank ?? '—'),
        h('td', {}, h('div', { class: 'who' }, portrait(r.player, 's'), r.player.name)),
        h('td', { class: 'small' }, r.submitted ? (typeof r.answer === 'string' ? r.answer : JSON.stringify(r.answer)) : h('span', { class: 'muted' }, 'pas encore répondu')),
        h('td', { class: 'small ' + (r.score > 0 ? 'ok' : 'ko') }, r.detail ?? ''),
        h('td', { class: 'r small' }, formatTime(r.timeMs)),
        h('td', { class: 'r' }, isAlive
          ? h('button', { class: 'small danger', onclick: () => act(setStatus(p, 'eliminated'), `Éliminer ${p.name} ?`) }, 'Éliminer')
          : (p ? h('span', { class: 'badge out' }, 'Éliminé') : null)),
      );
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
function resetPlayerForm() {
  editingId = null; pendingPhoto = null;
  $('#player-form').reset();
  $('#p-preview').replaceChildren(h('span', {}, '?'));
  $('#p-submit').textContent = 'Ajouter le joueur';
  $('#p-cancel').hidden = true;
}
function editPlayer(p) {
  editingId = p.id; pendingPhoto = null;
  $('#p-name').value = p.name;
  $('#p-char').value = p.character || '';
  $('#p-photo').value = '';
  $('#p-preview').replaceWith(Object.assign(portrait({ ...p, status: 'alive' }, 'm'), { id: 'p-preview' }));
  $('#p-submit').textContent = 'Enregistrer';
  $('#p-cancel').hidden = false;
  $('#player-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
  $('#p-name').focus();
}
$('#p-cancel').addEventListener('click', resetPlayerForm);
$('#p-photo').addEventListener('change', async e => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    pendingPhoto = await resizeImage(file);
    $('#p-preview').replaceChildren(h('img', { src: pendingPhoto, alt: '' }));
  } catch (ex) { showErr(ex); }
});
$('#player-form').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('#p-name').value.trim();
  if (!name) return;
  const body = { name: name.slice(0, 60), character: $('#p-char').value.trim().slice(0, 60) };
  const ok = await act(async () => {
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
function renderTypeFields() {
  const type = TYPES[$('#t-type').value];
  $('#t-fields').replaceChildren(...(type ? type.fields : []).map(f => {
    const id = 'f-' + f.key;
    const input = f.kind === 'text'
      ? h('input', { type: 'text', id, 'data-key': f.key, 'data-kind': f.kind })
      : h('textarea', { id, 'data-key': f.key, 'data-kind': f.kind });
    return h('div', {}, h('label', { for: id }, f.label), input);
  }));
}
$('#t-type').addEventListener('change', renderTypeFields);
$('#trial-form').addEventListener('submit', async e => {
  e.preventDefault();
  const key = $('#t-type').value;
  const type = TYPES[key];
  const config = {};
  for (const el of $('#t-fields').querySelectorAll('[data-key]')) {
    config[el.dataset.key] = el.dataset.kind === 'lines'
      ? el.value.split('\n').map(s => s.trim()).filter(Boolean)
      : el.value.trim();
  }
  const msg = type.validate ? type.validate(config) : null;
  if (msg) return showErr(new Error(msg));
  const ok = await act(() => must(sb.from('speed_trials').insert({
    event_id: eventId, title: $('#t-title').value.trim().slice(0, 120), type: key, config, public_config: type.publicConfig(config),
  })));
  if (ok) { $('#trial-form').reset(); renderTypeFields(); $('#trial-new').open = false; }
});

boot().catch(e => gate('Erreur : ' + e.message));
