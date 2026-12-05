// Page joueur : un écran par étape du déroulé (d'après les maquettes de Naries).
const sb = speedClient(false);
const app = $('#app');
const KEY = 'speed-code';
const POLL_MS = 4000;
const BG = '/speed-files/img/banniere-1.jpg';
const WELCOME = 'Merci de ton inscription ! Ici, tu as toutes les infos concernant la speed. Si besoin, n’hésite pas à nous contacter dans ton salon Discord d’inscription !';

// Aperçu admin : /speed?apercu=CODE affiche l'écran du joueur sans le marquer connecté ni retenir le code.
const APERCU = new URLSearchParams(location.search).get('apercu');
let code = APERCU || store.get('localStorage', KEY);
let timer = null;
let last = null;       // dernier état reçu
let offset = 0;        // heure serveur - heure locale
let view = null;       // éléments de la page une fois connecté
let screenKey = null;  // l'écran n'est redessiné que si son contenu change (la saisie en cours est gardée)
let rosterOpen = false;
let pickedBallot = null; // bulletin choisi dans les miniatures du dépouillement

photoLoader = id => must(sb.rpc('speed_photo', { p_code: code, p_player: id }));
charLoader = name => must(sb.rpc('speed_character_photo', { p_code: code, p_name: name }));
const ballotImgs = new Map();
const ballotImg = id => {
  if (!ballotImgs.has(id)) ballotImgs.set(id, sb.rpc('speed_ballot', { p_code: code, p_vote: id }).then(r => r.data || null));
  return ballotImgs.get(id);
};
const getState = c => must(sb.rpc('speed_state', { p_code: c, p_touch: !APERCU }));
const ordinal = n => n === 1 ? '1re' : n + 'e';
const teamNames = s => s.roster ? s.roster.map(p => p.team) : [s.me.team];
const nameOf = p => p.name; // le pseudo d'abord ; le personnage est secondaire
// Image d'un joueur : son personnage s'il en a une, sinon sa photo.
const pic = (p, cls = '', out = false) => p.character && p.character_v ? charPortrait(p.character, p.character_v, cls, out) : portrait({ ...p, status: out ? 'eliminated' : p.status }, cls);

// ---------- Connexion ----------
function showLogin(message = '') {
  clearTimeout(timer);
  view = null; screenKey = null;
  document.title = 'Speed · ORG-Central';
  const input = h('input', { type: 'text', maxlength: '10', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Code joueur', placeholder: 'CODE' });
  const err = h('p', { class: 'error' }, message);
  const btn = h('button', { type: 'submit', class: 'accent' }, 'Entrer');
  app.replaceChildren(h('div', { class: 'login-screen' },  // fond neutre : il ne dépend pas du thème de la speed
    h('div', { class: 'login-card' },
      h('p', { class: 'login-text' }, 'Pour te connecter, écris ici ton code de joueur. Naries, ce beau gosse, a dû te l’envoyer !'),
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
  if (!confirm('Te déconnecter ?')) return;
  store.del('localStorage', KEY); code = null; showLogin();
}

// Mise à jour régulière : plus rapide pendant le vote et le dépouillement.
function poll() {
  clearTimeout(timer);
  const fast = last && ['cast', 'shuffle', 'vote', 'reveal', 'result'].includes(last.phase);
  timer = setTimeout(() => refresh().catch(() => {}).finally(() => { if (code) poll(); }), fast ? 2000 : POLL_MS);
}

async function refresh() {
  const state = await getState(code);
  if (!state) { store.del('localStorage', KEY); code = null; showLogin('Ce code n’est plus valide.'); return; }
  render(state);
}

// ---------- Mise en page ----------
function buildView() {
  if (APERCU) document.body.classList.add('apercu');
  view = {
    me: h('div', { class: 'me-chip' }),
    title: h('h1', { class: 'stage-title' }),
    sub: h('p', { class: 'stage-sub' }),
    notice: h('p', { class: 'stage-notice', hidden: true }),
    body: h('div', { class: 'stage-body' }),
    roster: h('div', {}),
  };
  view.hero = h('section', { class: 'dr-hero', style: `background-image:url(${BG})` },
    h('header', { class: 'topbar' }, view.me, h('button', { class: 'link', onclick: logout }, 'Se déconnecter')),
    h('div', { class: 'hero-title' }, view.title, view.sub));
  app.replaceChildren(
    view.hero,
    h('main', { class: 'stage' }, view.notice, view.body),
    h('footer', { class: 'stage-foot' }, view.roster),
  );
}

function render(s) {
  if (!view) buildView();
  // L'écart d'horloge n'est recalculé que quand un nouvel état arrive du serveur (pas à chaque redessin).
  if (s !== last) { const o = ts(s.now) - Date.now(); if (Number.isFinite(o)) offset = o; }
  last = s;
  const scr = screenOf(s);
  document.title = scr.title.replace(' - ', ' · ') + ' · Speed';
  // Titre façon Danganronpa : « F16 » dans un bloc rose, puis le nom de l'étape.
  const m = /^(F\d+) - (.+)$/.exec(scr.title);
  view.title.replaceChildren(...(m ? [h('span', { class: 'tf' }, m[1]), ' - ', h('span', { class: 'tt' }, m[2])] : [h('span', { class: 'tt' }, scr.title)]));
  app.dataset.screen = scr.screen || '';

  view.sub.textContent = scr.sub || '';
  view.sub.hidden = !scr.sub;
  const out = s.me.status === 'eliminated';
  view.notice.hidden = !out;
  view.notice.textContent = out ? 'Tu as été éliminé(e). Tu peux continuer à suivre la speed.' : '';
  if (scr.key !== screenKey) {
    screenKey = scr.key;
    shufShown = null;
    view.body.replaceChildren(...[].concat(scr.build()).filter(Boolean));
  }
  renderMe(s);
  renderRoster(s);
}

// Petit rappel en haut à gauche : personnage, équipe, immunité, votes en plus.
function renderMe(s) {
  const m = s.me;
  if (!s.started) { view.me.replaceChildren(); return; }
  const out = m.status === 'eliminated';
  view.me.replaceChildren(...[
    pic(m, 'xs', out),
    h('span', { class: 'me-name' }, nameOf(m)),
    out ? h('span', { class: 'badge out' }, 'Éliminé(e)') : null,
    out ? null : teamBadge(m.team, teamNames(s)),
    !out && m.immune ? h('span', { class: 'badge immune' }, '🛡 Immunisé(e)') : null,
    !out && m.extra_votes > 0 ? h('span', { class: 'badge votes' }, `+${m.extra_votes} vote${m.extra_votes > 1 ? 's' : ''}`) : null,
  ].filter(Boolean));
}

// Une tuile carrée de joueur (vote, immunités, résultat).
function tile(p, opts = {}) {
  const out = !!opts.out;
  const inner = [pic(p, '', out), h('div', { class: 'tile-n' }, p.name), p.character ? h('div', { class: 'tile-c' }, p.character) : null];
  return opts.onclick
    ? h('button', { type: 'button', class: 'tile', onclick: opts.onclick, 'aria-label': 'Voter contre ' + nameOf(p) }, inner)
    : h('div', { class: 'tile' + (out ? ' out' : '') + (opts.big ? ' big' : '') }, inner);
}

// ---------- Écrans ----------
function screenOf(s) {
  const t = s.trial;
  let ph = s.started ? s.phase : 'pregame';
  if (ph === 'pregame' && s.started) ph = 'trial';
  if (t && ph !== 'trial') ph = 'trial'; // une épreuve lancée passe toujours devant
  const F = 'F' + s.alive;
  switch (ph) {
    case 'cast': return castScreen(s, F);
    case 'shuffle': return shuffleScreen(s, F);
    case 'ftc': return {
      key: 'ftc:' + s.alive, screen: 'ftc', title: `${F} - FTC`, sub: 'La finale se joue sur Discord !',
      build: () => tilesOrEmpty((s.roster || []).filter(p => p.status === 'alive'), ''),
    };
    case 'pregame': return {
      key: `pre:${s.starts_at}:${s.starts_at && ts(s.starts_at) <= Date.now() + offset}:${s.me.character}:${s.me.character_v}:${s.me.photo_v}`,
      screen: 'pregame', title: s.title, sub: 'La speed n’a pas encore commencé.', build: () => pregameScreen(s),
    };
    case 'immunity': return {
      key: 'imm:' + (s.immune_list || []).map(p => p.id + p.character_v).join(','),
      screen: 'immunity', title: `${F} - Immunités`, sub: s.me.immune ? 'Tu es immunisé(e) pour ce conseil !' : (s.immune_list || []).length ? 'Ces joueurs ne peuvent pas être éliminés à ce conseil.' : '',
      build: () => tilesOrEmpty(s.immune_list, 'Les immunités vont être annoncées…'),
    };
    case 'talk': return {
      key: 'talk:' + s.ends_at,
      screen: 'talk', title: `${F} - Temps de parole`, sub: 'Rendez-vous sur Discord pour discuter avant le conseil !',
      build: () => h('div', { class: 'big-timer huge', 'data-ends': s.ends_at || '' }, s.ends_at ? formatLeft(ts(s.ends_at) - (Date.now() + offset)) : '—'),
    };
    case 'vote': return voteScreen(s, F);
    case 'reveal': return revealScreen(s, F);
    case 'result': return resultScreen(s);
    default: return trialScreen(s, F);
  }
}

function pregameScreen(s) {
  const showCd = s.starts_at && ts(s.starts_at) > Date.now() + offset;
  const passed = s.starts_at && !showCd;
  return [
    showCd ? h('div', { class: 'cd-big', 'data-starts': s.starts_at })
      : h('div', { class: 'stage-soon' }, passed ? 'La speed va commencer incessamment sous peu !' : 'Bientôt'),
    passed ? null : h('p', { class: 'muted' }, s.starts_at ? 'Début ' + formatDate(s.starts_at) + '.' : 'La date sera annoncée par l’organisateur.'),
    h('p', { class: 'stage-text' }, WELCOME),
    h('div', { class: 'stage-label' }, 'Ton personnage'),
    tile(s.me, { big: true }),
  ];
}

function trialScreen(s, F) {
  const t = s.trial, r = s.results;
  const vid = s.video && s.video.url ? s.video : null;
  const key = `trial:${t ? t.id + ':' + t.submitted + ':' + !!t.my_start : ''}:${r ? r.id + ':' + (r.rows || []).length : ''}:${s.revealed}:${s.me.status}:${vid ? vid.trial_id + vid.url : ''}`;
  return { key, screen: 'trial', title: `${F} - Épreuve`, sub: '', build: () => {
    const panel = h('section', { class: 'panel' });
    if (t && !t.submitted && s.me.status !== 'eliminated' && !t.my_start) {
      panel.append(trialIntro(t, vid && vid.trial_id === t.id ? vid.url : null));
    } else if (t && !t.submitted && s.me.status !== 'eliminated') {
      const type = window.SPEED_TYPES[t.type];
      const err = h('p', { class: 'error' });
      const body = h('div', {});
      panel.append(h('h2', { class: 'panel-title' }, t.title), body, err);
      const memoKey = `speed-memo-${t.id}-${code}`;
      const memo = { get: () => { try { return JSON.parse(store.get('localStorage', memoKey)); } catch { return null; } }, set: v => store.set('localStorage', memoKey, JSON.stringify(v)) };
      const go = () => type.render(body, t.config || {}, async answer => {
        err.textContent = '';
        try { await must(sb.rpc('speed_submit', { p_code: code, p_trial: t.id, p_answer: answer })); store.del('localStorage', memoKey); await refresh(); }
        catch (e) { err.textContent = e.message; throw e; }
      }, memo, { startedAt: ts(t.my_start) - offset, guess: words => must(sb.rpc('speed_pedantix', { p_code: code, p_trial: t.id, p_words: words })),
        rpc: (fn, args) => must(sb.rpc(fn, { p_code: code, p_trial: t.id, ...args })), offset: () => offset, trial: t.id + ':' + code });
      if (!type) err.textContent = 'Type d’épreuve inconnu. Recharge la page.';
      else if (type.needsDict && !window.SPEED_DICT.set) {
        body.append(h('p', { class: 'muted', style: 'text-align:center' }, 'Chargement du dictionnaire…'));
        window.SPEED_DICT.load().then(() => { body.replaceChildren(); go(); }).catch(e => { err.textContent = e.message + ' Recharge la page.'; });
      } else go();
    } else if (t) {
      panel.append(h('h2', { class: 'panel-title' }, t.title), h('div', { class: 'done', style: 'justify-content:center' }, h('span', { class: 'tick' }, '✓'),
        s.me.status === 'eliminated' ? 'Les joueurs en vie passent l’épreuve.' : 'Ta réponse est enregistrée. Les résultats seront annoncés par l’organisateur.'));
    } else if (vid) {
      // Vidéo d'explication affichée par l'organisateur avant le lancement
      panel.append(h('div', { class: 'intro' }, h('h2', { class: 'panel-title' }, vid.title), videoEmbed(vid.url),
        vid.rules ? h('p', { class: 'intro-rules' }, vid.rules) : null,
        h('p', { class: 'muted small', style: 'text-align:center' }, 'L’épreuve va bientôt commencer. Reste sur cette page !')));
    } else if (r) {
      panel.append(resultsBlock(s));
    } else {
      panel.classList.add('empty');
      panel.append(h('p', { class: 'muted' }, 'L’épreuve va bientôt commencer. Reste sur cette page !'));
    }
    return panel;
  } };
}

// Écran d'accueil de l'épreuve : règles, vidéo d'explication, puis « Débuter l'épreuve » (le chrono part à ce clic).
function trialIntro(t, video) {
  const c = t.config || {};
  const type = window.SPEED_TYPES[t.type];
  const needsDict = !!(type && type.needsDict);
  if (needsDict) window.SPEED_DICT.load().catch(() => {});  // préchargé pendant la lecture des règles
  const err = h('p', { class: 'error' });
  const btn = h('button', { class: 'accent start-btn', onclick: async () => {
    if (!(type && (type.team || type.live)) && !confirm('Prêt(e) ? Le chrono démarre dès maintenant.')) return;
    btn.disabled = true; err.textContent = '';
    try {
      if (needsDict) { btn.textContent = 'Chargement…'; await window.SPEED_DICT.load(); }
      await must(sb.rpc('speed_trial_start', { p_code: code, p_trial: t.id })); await refresh();
    }
    catch (e) { err.textContent = e.message; btn.disabled = false; btn.textContent = 'Débuter l’épreuve'; }
  } }, 'Débuter l’épreuve');
  return h('div', { class: 'intro' },
    h('h2', { class: 'panel-title' }, t.title),
    video ? videoEmbed(video) : null,
    c.rules ? h('p', { class: 'intro-rules' }, c.rules) : null,
    h('p', { class: 'muted small', style: 'text-align:center' }, type && type.intro ? type.intro : type && type.team ? 'Tu vas rejoindre le camp de base de ta tribu.' : c.minutes ? `Tu as ${c.minutes} minutes à partir de ton clic. Le meilleur score gagne.` : 'Le chrono démarre quand tu cliques. En cas d’égalité, le plus rapide gagne.'),
    h('div', { style: 'text-align:center' }, btn), err);
}

// Lien YouTube -> lecteur intégré ; fichier vidéo -> lecteur du navigateur.
function videoEmbed(url) {
  const yt = /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/.exec(url);
  if (yt) return h('div', { class: 'video' }, h('iframe', { src: `https://www.youtube-nocookie.com/embed/${yt[1]}`, title: 'Vidéo d’explication', allow: 'accelerometer; autoplay; encrypted-media; picture-in-picture', allowfullscreen: true }));
  if (/^https:\/\//.test(url)) return h('div', { class: 'video' }, h('video', { src: url, controls: true, playsinline: true }));
  return null;
}

function resultsBlock(s) {
  const r = s.results;
  const head = h('h2', { class: 'panel-title' }, 'Résultats — ' + r.title);
  if (!s.revealed) {
    const mine = (r.rows || [])[0];
    return h('div', {}, head, mine
      ? h('div', { class: 'myrank', style: 'justify-content:center' },
          h('div', { class: 'big' }, mine.rank ? [String(mine.rank), h('sup', {}, mine.rank === 1 ? 're' : 'e')] : '—'),
          h('div', { style: 'text-align:left' }, mine.rank ? `sur ${mine.of || r.count}${mine.team ? ' dans ' + mine.team : ''}` : 'Pas de réponse envoyée',
            mine.submitted ? h('div', { class: 'muted small' }, [scoreText(mine), 'Temps : ' + formatTime(mine.timeMs)].filter(Boolean).join(' · ')) : null))
      : h('p', { class: 'muted' }, 'Tu ne participais pas à cette épreuve.'), mistakesBlock(mine));
  }
  const byId = new Map((s.roster || []).map(p => [p.id, p]));
  return h('div', {}, head, h('table', {}, h('tbody', {}, (r.rows || []).flatMap((row, i, all) => {
    const p = byId.get(row.id) || { id: row.id, name: row.name, character: row.character, status: 'eliminated' };
    const groupHead = row.team && (i === 0 || all[i - 1].team !== row.team)
      ? [h('tr', { class: 'group' }, h('td', { colspan: '3' }, teamBadge(row.team, all.map(x => x.team))))] : [];
    return [...groupHead, h('tr', { class: (p.status === 'eliminated' ? 'out ' : '') + (row.id === s.me.id ? 'mine' : '') },
      h('td', { class: 'num' }, row.rank ? ordinal(row.rank) : '—'),
      h('td', {}, h('div', { class: 'who' }, pic(p, 'xs', p.status === 'eliminated'), nameOf(p))),
      h('td', { class: 'r' }, row.submitted ? [h('b', {}, row.detail || ''), h('span', { class: 'muted' }, (row.detail ? ' · ' : '') + formatTime(row.timeMs))] : h('span', { class: 'muted' }, 'pas de réponse')))];
  }))), mistakesBlock((r.rows || []).find(x => x.id === s.me.id)));
}

// « 12 / 15 » -> « 12 / 15 bonnes réponses »
function scoreText(row) {
  if (!row || !row.detail) return '';
  return /^\d+ \/ \d+$/.test(row.detail) ? row.detail + ' bonnes réponses' : row.detail;
}

// Erreurs du joueur (envoyées seulement à lui)
function mistakesBlock(row) {
  if (!row || !row.submitted || !Array.isArray(row.mistakes)) return null;
  const head = h('div', { class: 'stage-label' }, `Ton score : ${scoreText(row)}`);
  if (row.mistakes.length && row.mistakes[0].missed) return h('div', { class: 'mistakes' }, head,
    h('p', { class: 'muted small' }, 'Les plus longs mots que tu aurais pu trouver :'),
    h('div', { class: 'wg-list' }, row.mistakes.map(m => h('span', { class: 'wg-word' }, m.missed, h('sup', {}, '+' + m.points)))));
  if (!row.mistakes.length) return h('div', { class: 'mistakes' }, head, h('p', { class: 'muted' }, 'Aucune erreur, sans-faute !'));
  return h('div', { class: 'mistakes' }, head,
    h('p', { class: 'muted small' }, row.mistakes.length === 1 ? 'Ton erreur :' : `Tes ${row.mistakes.length} erreurs :`),
    h('ul', {}, row.mistakes.map(m => h('li', {},
      h('span', { class: 'm-pair' }, `${m.a} / ${m.b}`),
      h('span', { class: 'm-ko' }, m.picked ? '✗ ' + m.picked : '✗ pas de réponse'),
      h('span', { class: 'm-ok' }, '✓ ' + m.good)))));
}

function tilesOrEmpty(list, empty) {
  return list && list.length ? h('div', { class: 'tiles' }, list.map(p => tile(p))) : h('p', { class: 'muted' }, empty);
}

function voteScreen(s, F) {
  const v = s.vote;
  if (v && v.out_of_council) return { key: `vote:${s.round}:hors`, screen: 'vote', title: `${F} - Conseil`, sub: 'Ton équipe n’est pas au conseil ce tour-ci.', build: () => [] };
  const out = s.me.status === 'eliminated' || !v;
  const key = `vote:${s.round}:${out}:${v ? v.voted + ':' + v.candidates.map(p => p.id).join(',') : ''}`;
  if (out) return { key, screen: 'vote', title: `${F} - Conseil`, sub: 'Le conseil est en train de voter…', build: () => [] };
  if (v.voted) return { key, screen: 'vote', title: `${F} - Conseil`, sub: 'Ton bulletin est dans l’urne.', build: () => [
    v.target ? h('div', { class: 'stage-label' }, 'Tu as voté contre') : null, v.target ? tile(v.target, { big: true }) : null,
    h('p', { class: 'muted' }, 'Attends le dépouillement.')] };
  return { key, screen: 'vote', title: `${F} - Conseil`, sub: 'Choisis le joueur que tu souhaites éliminer !',
    build: () => v.candidates.length
      ? h('div', { class: 'tiles' }, v.candidates.map(p => tile(p, { onclick: () => openBallot(s, p) })))
      : h('p', { class: 'muted' }, 'Aucun joueur ne peut recevoir de vote.') };
}

function revealScreen(s, F) {
  const r = s.reveal || { ballots: [], total: 0 };
  const key = `rev:${s.round}:${r.ballots.length}:${r.total}:${pickedBallot}`;
  return { key, screen: 'reveal', title: `${F} - Conseil`, sub: 'Dépouillement', build: () => revealBody(r) };
}

function revealBody(r) {
  const list = [...r.ballots].sort((a, b) => a.order - b.order);
  const counts = new Map();
  list.forEach(b => counts.set(b.target.id, { p: b.target, n: ((counts.get(b.target.id) || {}).n || 0) + 1 }));
  const latest = list[list.length - 1];
  const current = list.find(b => b.id === pickedBallot) || latest;
  const big = h('div', { class: 'ballot-big' + (current && current === latest ? ' new' : '') });
  if (!current) big.append(h('span', { class: 'muted' }, 'Les bulletins vont être révélés…'));
  else if (current.kind === 'extra') big.append(h('span', { class: 'extra-stamp big' }, 'Vote supplémentaire'));
  else { big.append(h('span', { class: 'muted small' }, '…')); ballotImg(current.id).then(src => { if (src) big.replaceChildren(h('img', { src, alt: 'Bulletin contre ' + nameOf(current.target) })); }); }
  return h('div', { class: 'reveal-stage' },
    h('aside', { class: 'tally-col' }, h('div', { class: 'tally-title' }, 'Total :'),
      counts.size ? [...counts.values()].sort((a, b) => b.n - a.n).map(({ p, n }) => h('div', { class: 'tally-row' }, h('span', {}, nameOf(p)), h('b', {}, String(n))))
        : h('div', { class: 'muted small' }, '—')),
    h('div', { class: 'reveal-center' },
      big,
      current ? h('div', { class: 'ballot-for' }, 'Vote contre ' + nameOf(current.target)) : null,
      h('div', { class: 'vote-count' }, `Vote ${current ? current.order : 0} / ${r.total}`),
      list.length > 1 ? h('div', { class: 'thumbs' }, list.map(b => h('button', {
        type: 'button', class: 'thumb' + (b === current ? ' on' : ''), title: 'Bulletin ' + b.order + ' : ' + nameOf(b.target),
        onclick: () => { pickedBallot = b === latest ? null : b.id; screenKey = null; render(last); },
      }, String(b.order)))) : null),
  );
}

// Cast reveal : les joueurs apparaissent un par un, le dernier révélé en grand.
function castScreen(s, F) {
  const c = s.cast || { total: 0, shown: [] };
  const latest = c.shown[c.shown.length - 1];
  return { key: 'cast:' + c.shown.map(p => p.id + p.character_v + p.photo_v).join(','), screen: 'cast', title: `${F} - Cast reveal`,
    sub: c.shown.length < c.total ? `${c.shown.length} / ${c.total} joueurs révélés` : 'Tout le cast est révélé !',
    build: () => [
      latest ? h('div', { class: 'cast-new pop' }, h('div', { class: 'label' }, 'Nouveau joueur'), tile(latest, { big: true })) : h('p', { class: 'stage-text' }, 'Les joueurs vont être révélés un par un…'),
      h('div', { class: 'tiles' }, [
        ...c.shown.slice(0, -1).map(p => h('div', { class: 'slot' }, tile(p))),
        ...Array.from({ length: Math.max(0, c.total - c.shown.length) }, () => h('div', { class: 'slot' }, h('div', { class: 'q' }, '?'))),
      ]),
    ] };
}

// Mélange des équipes : tirage au sort animé joueur par joueur, au même rythme pour tout le monde.
// Pour chaque joueur : les visages défilent (roulette), puis s'arrêtent sur le joueur tiré, qui rejoint son équipe.
const SHUFFLE_DELAY = 1200, SHUFFLE_STEP = 3000, SHUFFLE_ROLL = 1800;
function shuffleClock(s) {
  const sh = s.shuffle || {};
  const n = (sh.order || []).length;
  const t = Date.now() + offset - ts(sh.at) - SHUFFLE_DELAY;
  if (!sh.at || !(t >= 0)) return { n, idx: 0, rolling: false, placed: 0, started: false, t: 0 };
  const idx = Math.floor(t / SHUFFLE_STEP), within = t % SHUFFLE_STEP;
  if (idx >= n) return { n, idx: n, rolling: false, placed: n, started: true, t };
  const rolling = within < SHUFFLE_ROLL;
  return { n, idx, rolling, placed: idx + (rolling ? 0 : 1), started: true, t, within };
}
function shuffleScreen(s, F) {
  const sh = s.shuffle || { order: [], teams: [] };
  const c = shuffleClock(s);
  const done = c.n > 0 && c.placed >= c.n;
  return { key: `shuf:${sh.at}:${c.placed}`, screen: 'shuffle', title: `${F} - Mélange des équipes`,
    sub: done ? 'Les équipes sont formées !' : c.started ? `Tirage ${Math.min(c.idx + 1, c.n)} / ${c.n}` : 'Le tirage au sort va commencer…',
    build: () => {
      const placed = sh.order.slice(0, c.placed);
      const teams = [...sh.teams].sort((a, b) => a.localeCompare(b, 'fr'));
      view.shufCenter = done ? null : h('div', { class: 'shuffle-now' });
      return [
        view.shufCenter,
        h('div', { class: 'teams-cols' }, teams.map(tn => {
          const members = placed.filter(p => p.team === tn);
          return h('section', { class: 'team-col' },
            h('h3', {}, teamBadge(tn, sh.teams), h('span', { class: 'muted small' }, String(members.length))),
            h('div', { class: 'tiles' }, members.map((p, i) => h('div', { class: p === placed[placed.length - 1] && !done ? 'pop' : '' }, tile(p)))));
        })),
      ];
    } };
}
// Partie animée (centre de l'écran), mise à jour 10 fois par seconde.
let shufShown = null;
function animShuffle() {
  if (!last || last.phase !== 'shuffle' || !view || !view.shufCenter) return;
  const sh = last.shuffle || { order: [] };
  const c = shuffleClock(last);
  if (!c.started || c.idx >= c.n) { if (shufShown !== 'wait') { shufShown = 'wait'; view.shufCenter.replaceChildren(h('div', { class: 'roll-card' }, h('div', { class: 'portrait big-q' }, h('span', {}, '?')))); } return; }
  if (c.rolling) {
    // Visages qui défilent, de plus en plus lentement
    const pool = sh.order.slice(c.idx);
    const speed = 70 + Math.pow(c.within / SHUFFLE_ROLL, 2) * 260;
    const p = pool[Math.floor(c.within / speed) % pool.length];
    const key = 'r' + c.idx + p.id;
    if (shufShown === key) return;
    shufShown = key;
    view.shufCenter.replaceChildren(h('div', { class: 'roll-card rolling' }, tile(p, { big: true })), h('div', { class: 'arrow' }, 'Tirage au sort…'));
  } else {
    const p = sh.order[c.idx];
    const key = 'w' + c.idx;
    if (shufShown === key) return;
    shufShown = key;
    view.shufCenter.replaceChildren(h('div', { class: 'roll-card picked' }, tile(p, { big: true })), h('div', { class: 'arrow pop' }, 'rejoint ', teamBadge(p.team, sh.teams)));
  }
}
setInterval(animShuffle, 100);

function resultScreen(s) {
  const list = s.eliminated_now || [];
  const F = 'F' + (s.alive + list.length);
  return { key: 'res:' + list.map(p => p.id).join(','), screen: 'result', title: `${F} - Conseil`, sub: 'Résultat',
    build: () => list.length
      ? [h('div', { class: 'tiles' }, list.map(p => tile(p, { out: true, big: true }))),
         h('p', { class: 'stage-text' }, list.map(nameOf).join(' et ') + (list.length > 1 ? ' ont été éliminés.' : ' a été éliminé(e).'))]
      : h('p', { class: 'stage-text' }, 'Personne n’a été éliminé à ce conseil.') };
}

// ---------- Bulletin : écrire le nom à la souris ou au doigt ----------
function openBallot(s, target) {
  const W = 800, H = 400;
  const canvas = h('canvas', { width: String(W), height: String(H), 'aria-label': 'Zone d’écriture du bulletin' });
  const ctx = canvas.getContext('2d');
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 7; ctx.strokeStyle = '#1b1830'; ctx.fillStyle = '#1b1830';
  const ph = h('div', { class: 'ph' }, `Écris ici le nom de ${nameOf(target)}`);
  const err = h('p', { class: 'error' });
  let ink = 0, lastPt = null;
  const pos = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
  canvas.addEventListener('pointerdown', e => { e.preventDefault(); canvas.setPointerCapture(e.pointerId); lastPt = pos(e); ph.hidden = true; ctx.beginPath(); ctx.arc(lastPt[0], lastPt[1], 3.5, 0, Math.PI * 2); ctx.fill(); });
  canvas.addEventListener('pointermove', e => {
    if (!lastPt) return;
    const p = pos(e);
    ctx.beginPath(); ctx.moveTo(lastPt[0], lastPt[1]); ctx.lineTo(p[0], p[1]); ctx.stroke();
    ink += Math.hypot(p[0] - lastPt[0], p[1] - lastPt[1]); lastPt = p;
  });
  const up = () => { lastPt = null; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  const clear = () => { ctx.clearRect(0, 0, W, H); ink = 0; ph.hidden = false; };
  const send = h('button', { type: 'button', class: 'accent', onclick: async () => {
    err.textContent = '';
    if (ink < 120) { err.textContent = 'Écris le nom en entier sur le bulletin.'; return; }
    const outC = document.createElement('canvas'); outC.width = W; outC.height = H;
    const o = outC.getContext('2d'); o.fillStyle = '#fff'; o.fillRect(0, 0, W, H); o.drawImage(canvas, 0, 0);
    send.disabled = true;
    try {
      await must(sb.rpc('speed_vote', { p_code: code, p_target: target.id, p_ballot: outC.toDataURL('image/png') }));
      close(); await refresh();
    } catch (ex) { err.textContent = ex.message; send.disabled = false; }
  } }, 'Déposer mon bulletin');
  const onKey = e => { if (e.key === 'Escape') close(); };
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); };
  const overlay = h('div', { class: 'modal', onclick: e => { if (e.target === overlay) close(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-label': 'Bulletin de vote' },
      h('div', { class: 'sheet-head' }, pic(target, 's'),
        h('div', {}, h('div', { class: 't' }, `Bulletin de vote · Conseil n°${s.round}`), h('div', { class: 'who' }, 'Contre ' + nameOf(target)))),
      h('p', { class: 'muted small', style: 'margin-bottom:10px' }, 'Écris son nom à la souris ou avec ton doigt. Ton bulletin restera anonyme.'),
      h('div', { class: 'pad' }, h('div', { class: 'guide' }), ph, canvas),
      err,
      h('div', { class: 'actions' }, send, h('button', { type: 'button', onclick: clear }, 'Effacer'), h('button', { type: 'button', class: 'link', onclick: close }, 'Changer de joueur'))));
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);
}

// ---------- Participants (une fois le cast révélé) ----------
function renderRoster(s) {
  if (!s.roster || !s.roster.length || !s.started) { view.roster.replaceChildren(); return; }
  const toggle = h('button', { class: 'link', onclick: () => { rosterOpen = !rosterOpen; renderRoster(last); } }, rosterOpen ? 'Masquer les participants' : `Voir les participants (${s.roster.length})`);
  if (!rosterOpen) { view.roster.replaceChildren(toggle); return; }
  const names = teamNames(s);
  const teams = [...new Set(s.roster.filter(p => p.status !== 'eliminated').map(p => p.team).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  const groups = teams.length
    ? [...teams.map(tn => [teamBadge(tn, names), s.roster.filter(p => p.team === tn && p.status !== 'eliminated')]),
       [h('span', { class: 'badge out' }, 'Éliminés'), s.roster.filter(p => p.status === 'eliminated')]].filter(g => g[1].length)
    : [[null, s.roster]];
  view.roster.replaceChildren(toggle, h('section', { class: 'roster-box' },
    ...groups.flatMap(([title, list]) => [title ? h('div', { class: 'team-title' }, title) : null,
      h('div', { class: 'tiles small' }, list.map(p => tile(p, { out: p.status === 'eliminated' })))]).filter(Boolean)));
}

// ---------- Horloges ----------
function formatDate(iso) {
  const d = new Date(iso);
  const day = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const time = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', ' h ');
  return `le ${day} à ${time}`;
}
function tick() {
  const now = Date.now() + offset;
  // Mélange : redessine quand un joueur de plus est placé (seulement si l'écran affiché est bien le mélange).
  if (last && view && screenKey && screenKey.startsWith('shuf:') && !screenKey.endsWith(':' + shuffleClock(last).placed)) { shufShown = null; render(last); return; }
  document.querySelectorAll('.big-timer[data-ends]').forEach(el => { if (el.dataset.ends) el.textContent = formatLeft(ts(el.dataset.ends) - now); });
  document.querySelectorAll('.cd-big[data-starts]').forEach(el => {
    const left = Math.max(0, Math.floor((ts(el.dataset.starts) - now) / 1000));
    if (left === 0) { el.removeAttribute('data-starts'); screenKey = null; if (last) render(last); return; }
    const parts = [[Math.floor(left / 86400), 'jours'], [Math.floor(left / 3600) % 24, 'heures'], [Math.floor(left / 60) % 60, 'minutes'], [left % 60, 'secondes']];
    el.replaceChildren(...parts.map(([n, u]) => h('div', { class: 'cd-unit' }, h('b', {}, String(n).padStart(2, '0')), h('span', {}, u))));
  });
}
setInterval(tick, 250);

if (code) refresh().then(() => { if (code) poll(); }).catch(() => showLogin('Connexion impossible, réessaie.'));
else showLogin();

// ---------- Anti-triche pendant une épreuve ----------
// Une épreuve est « en cours » pour ce joueur s'il a cliqué sur « Débuter » et n'a pas encore répondu.
const AWAY_KEY = 'speed-away';
const inTrial = () => !APERCU && last && last.trial && last.trial.my_start && !last.trial.submitted ? last.trial.id : null;
// 1. Sorties de page (autre onglet, autre application) : comptées et chronométrées, envoyées au retour
function awayStart() {
  const id = inTrial(); if (!id || store.get('localStorage', AWAY_KEY)) return;
  store.set('localStorage', AWAY_KEY, JSON.stringify({ id, at: Date.now() }));
}
function awayEnd() {
  let a = null; try { a = JSON.parse(store.get('localStorage', AWAY_KEY) || 'null'); } catch { a = null; }
  if (!a) return;
  const ms = Date.now() - a.at;
  if (ms < 800 || !code) return store.del('localStorage', AWAY_KEY);   // un clignement (notification, clic hors fenêtre) ne compte pas
  if (awayEnd.busy) return;
  awayEnd.busy = true;
  // La sortie n'est effacée qu'une fois bien enregistrée (sinon elle repart au prochain retour)
  sb.rpc('speed_away', { p_code: code, p_trial: a.id, p_ms: Math.round(ms) })
    .then(r => { if (!r.error) store.del('localStorage', AWAY_KEY); }, () => {})
    .finally(() => { awayEnd.busy = false; });
}
document.addEventListener('visibilitychange', () => (document.hidden ? awayStart() : awayEnd()));
window.addEventListener('blur', awayStart);
window.addEventListener('focus', awayEnd);
window.addEventListener('pagehide', awayStart);
setTimeout(awayEnd, 1500);   // retour après un rechargement ou une fermeture de la page
// 2. Copier, couper et clic droit bloqués pendant une épreuve (la saisie reste possible)
for (const ev of ['copy', 'cut', 'contextmenu', 'dragstart']) {
  document.addEventListener(ev, e => {
    if (!inTrial()) return;
    if (ev !== 'contextmenu' && e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    e.preventDefault();
  });
}
setInterval(() => document.body.classList.toggle('no-select', !!inTrial()), 500);
