// Page joueur : déroulé (immunités, temps de parole, vote avec bulletin écrit à la main, dépouillement, résultat).
const ballotImgs = new Map();
const seenBallots = new Set();
let firstReveal = true;
const ballotImg = id => {
  if (!ballotImgs.has(id)) ballotImgs.set(id, sb.rpc('speed_ballot', { p_code: code, p_vote: id }).then(r => r.data || null));
  return ballotImgs.get(id);
};
const cardPic = (p, cls = '', out = false) => p.character_v ? charPortrait(p.character, p.character_v, cls, out) : portrait(p, cls);

function renderFlow(s) {
  const box = view.flow;
  const out = s.me.status === 'eliminated';
  const ph = s.started ? s.phase : 'pregame';
  if (ph === 'immunity') return box.replaceChildren(immunityCard(s));
  if (ph === 'talk') return box.replaceChildren(talkCard(s));
  if (ph === 'vote') return box.replaceChildren(out || !s.vote ? h('section', { class: 'card' }, h('p', { class: 'muted' }, 'Le conseil est en train de voter.')) : voteCard(s));
  if (ph === 'reveal' || ph === 'result') {
    const parts = [];
    if (ph === 'result') parts.push(resultCard(s));
    if (s.reveal) parts.push(revealCard(s));
    return box.replaceChildren(...parts);
  }
  firstReveal = true;
  box.replaceChildren();
}

function immunityCard(s) {
  const list = s.immune_list || [];
  return h('section', { class: 'card' },
    h('div', { class: 'card-title' }, 'Immunisés pour ce conseil'),
    list.length ? h('div', { class: 'roster' }, list.map(p => h('div', { class: 'cell' }, cardPic(p),
      h('div', { class: 'n' }, '🛡 ', p.character || p.name), h('div', { class: 'c' }, p.team || (p.character ? p.name : '')))))
      : h('p', { class: 'muted' }, 'Personne n’est immunisé.'));
}

function talkCard(s) {
  const ends = s.ends_at;
  return h('section', { class: 'card', style: 'text-align:center' },
    h('div', { class: 'card-title', style: 'justify-content:center' }, 'Temps de parole'),
    h('div', { class: 'big-timer', 'data-ends': ends || '' }, ends ? formatLeft(Date.parse(ends) - (Date.now() + offset)) : '—'),
    h('p', { class: 'muted' }, 'Discute sur Discord. Le vote s’ouvrira ici à la fin.'));
}
setInterval(() => document.querySelectorAll('.big-timer[data-ends]').forEach(el => {
  if (el.dataset.ends) el.textContent = formatLeft(Date.parse(el.dataset.ends) - (Date.now() + offset));
}), 1000);

function voteCard(s) {
  const v = s.vote;
  if (v.voted) {
    return h('section', { class: 'card' }, h('div', { class: 'card-title' }, `Conseil n°${s.round}`),
      h('div', { class: 'voted-card' }, v.target ? cardPic(v.target, 'm') : null,
        h('div', {}, h('strong', {}, 'Ton bulletin est dans l’urne.'), v.target ? h('div', { class: 'muted' }, 'Tu as voté contre ' + (v.target.character || v.target.name) + '.') : null)));
  }
  return h('section', { class: 'card live' },
    h('div', { class: 'card-title' }, `Conseil n°${s.round}`, h('span', {}, s.me.team || '')),
    h('p', { style: 'margin-bottom:14px' }, 'Contre qui votes-tu ? Clique sur un joueur.'),
    v.candidates.length
      ? h('div', { class: 'candidates' }, v.candidates.map(p => h('button', { type: 'button', onclick: () => openBallot(s, p) },
          cardPic(p), h('div', { class: 'n' }, p.character || p.name), h('div', { class: 'c' }, p.character ? p.name : ''))))
      : h('p', { class: 'muted' }, 'Aucun joueur ne peut recevoir de vote.'));
}

// Bulletin : le joueur écrit à la souris ou au doigt le nom de la personne choisie.
function openBallot(s, target) {
  const W = 800, H = 400;
  const canvas = h('canvas', { width: String(W), height: String(H), 'aria-label': 'Zone d’écriture du bulletin' });
  const ctx = canvas.getContext('2d');
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 7; ctx.strokeStyle = '#1b1830';
  const ph = h('div', { class: 'ph' }, `Écris ici le nom de ${target.character || target.name}`);
  const err = h('p', { class: 'error' });
  let ink = 0, last = null;
  const pos = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
  canvas.addEventListener('pointerdown', e => { e.preventDefault(); canvas.setPointerCapture(e.pointerId); last = pos(e); ph.hidden = true; ctx.beginPath(); ctx.arc(last[0], last[1], 3.5, 0, Math.PI * 2); ctx.fillStyle = '#1b1830'; ctx.fill(); });
  canvas.addEventListener('pointermove', e => {
    if (!last) return;
    const p = pos(e);
    ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(p[0], p[1]); ctx.stroke();
    ink += Math.hypot(p[0] - last[0], p[1] - last[1]); last = p;
  });
  const up = () => { last = null; };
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
      h('div', { class: 'sheet-head' }, cardPic(target, 's'),
        h('div', {}, h('div', { class: 't' }, `Bulletin de vote · Conseil n°${s.round}`), h('div', { class: 'who' }, 'Contre ' + (target.character || target.name)))),
      h('p', { class: 'muted small', style: 'margin-bottom:10px' }, 'Écris son nom à la souris ou avec ton doigt. Ton bulletin restera anonyme.'),
      h('div', { class: 'pad' }, h('div', { class: 'guide' }), ph, canvas),
      err,
      h('div', { class: 'actions' }, send, h('button', { type: 'button', onclick: clear }, 'Effacer'), h('button', { type: 'button', class: 'link', onclick: close }, 'Changer de joueur'))));
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);
}

function revealCard(s) {
  const r = s.reveal;
  const list = [...r.ballots].sort((a, b) => b.order - a.order); // le dernier révélé en haut
  const counts = new Map();
  r.ballots.forEach(b => counts.set(b.target.id, { p: b.target, n: ((counts.get(b.target.id) || {}).n || 0) + 1 }));
  const tallyEl = h('div', { class: 'tally' }, [...counts.values()].sort((a, b) => b.n - a.n).map(({ p, n }) => h('span', { class: 'badge votes' }, `${p.character || p.name} : ${n}`)));
  const cards = list.map(b => {
    const isNew = !firstReveal && !seenBallots.has(b.id);
    seenBallots.add(b.id);
    const img = h('div', { class: 'ballot-img' }, b.kind === 'extra' ? h('span', { class: 'extra-stamp' }, 'Vote supplémentaire') : h('span', { class: 'muted small' }, '…'));
    if (b.kind !== 'extra') ballotImg(b.id).then(src => { if (src) img.replaceChildren(h('img', { src, alt: 'Bulletin contre ' + (b.target.character || b.target.name) })); });
    return h('div', { class: 'ballot' + (isNew ? ' new' : '') },
      h('div', { class: 'ballot-head' }, h('b', {}, '#' + b.order), h('span', {}, b.target.character || b.target.name)), img);
  });
  firstReveal = false;
  return h('section', { class: 'card' },
    h('div', { class: 'card-title' }, h('span', {}, `Dépouillement · Conseil n°${s.round}`), h('span', {}, `${r.ballots.length} / ${r.total}`)),
    r.ballots.length ? tallyEl : h('p', { class: 'muted' }, 'Les bulletins vont être révélés…'),
    h('div', { class: 'reveal-list' }, cards));
}

function resultCard(s) {
  const list = s.eliminated_now || [];
  return h('section', { class: 'card live' },
    h('div', { class: 'card-title' }, 'Résultat du conseil'),
    list.length ? h('div', { class: 'roster' }, list.map(p => h('div', { class: 'cell out' }, cardPic(p, '', true),
      h('div', { class: 'n' }, p.character || p.name), h('div', { class: 'c' }, 'éliminé(e)'))))
      : h('p', { class: 'muted' }, 'Personne n’a été éliminé.'));
}
