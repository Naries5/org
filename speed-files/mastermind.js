// Épreuve « Mastermind » : des tentatives déjà faites (avec leurs résultats) ; le joueur déduit le code et ne donne que la réponse finale.
// Le code secret reste sur le serveur (speed_mm_answer, update-56). Les grilles sont fabriquées côté admin.
(function () {
  // 10 couleurs, avec un numéro pour les daltoniens
  const COLORS = [
    ['#e53935', 'rouge'], ['#fb8c00', 'orange'], ['#fdd835', 'jaune'], ['#43a047', 'vert'], ['#00acc1', 'turquoise'],
    ['#1e3a8a', 'bleu'], ['#8e24aa', 'violet'], ['#f06292', 'rose'], ['#6d4c41', 'marron'], ['#f5f5f5', 'blanc'],
  ];
  const rnd = n => Math.floor(Math.random() * n);
  // Bien placées (b) et mal placées (w)
  function feedback(g, s) {
    let b = 0; const cg = Array(10).fill(0), cs = Array(10).fill(0);
    for (let i = 0; i < g.length; i++) { if (g[i] === s[i]) b++; else { cg[g[i]]++; cs[s[i]]++; } }
    let w = 0; for (let k = 0; k < 10; k++) w += Math.min(cg[k], cs[k]);
    return { b, w };
  }
  function allCodes(L, repeats) {
    const out = [], cur = [];
    const go = () => {
      if (cur.length === L) return out.push(cur.slice());
      for (let k = 0; k < 10; k++) if (repeats || !cur.includes(k)) { cur.push(k); go(); cur.pop(); }
    };
    go(); return out;
  }
  // Tentatives choisies pour réduire au mieux les possibilités, jusqu'à ce qu'il n'en reste qu'une : le code
  function generate(L, repeats) {
    const all = allCodes(L, repeats);
    const secret = all[rnd(all.length)];
    let cand = all, attempts = [];
    for (let step = 0; step < 14 && cand.length > 1; step++) {
      let best = null, bestScore = Infinity;
      const sample = cand.length > 2500 ? Array.from({ length: 2500 }, () => cand[rnd(cand.length)]) : cand;
      for (let k = 0; k < 40; k++) {
        const g = all[rnd(all.length)];
        if (g.join() === secret.join() || attempts.some(a => a.g.join() === g.join())) continue;
        const parts = {};
        for (const c of sample) { const f = feedback(g, c), key = f.b * 10 + f.w; parts[key] = (parts[key] || 0) + 1; }
        const worst = Math.max(...Object.values(parts));
        if (worst < bestScore) { bestScore = worst; best = g; }
      }
      if (!best) continue;
      const f = feedback(best, secret);
      attempts.push({ g: best, b: f.b, w: f.w });
      cand = cand.filter(c => { const x = feedback(best, c); return x.b === f.b && x.w === f.w; });
    }
    if (cand.length !== 1) return generate(L, repeats);
    return { secret, attempts };
  }

  const peg = (k, cls) => h('span', { class: 'mm-peg' + (cls ? ' ' + cls : '') + (k === 2 || k === 9 ? ' light' : ''), style: `background:${COLORS[k][0]}`, title: COLORS[k][1] }, h('i', {}, String(k + 1)));
  const fbEl = a => h('span', { class: 'mm-fb' },
    h('span', { class: 'mm-fbn' }, h('b', { class: 'mm-dot black' }), `${a.b} bien placée${a.b > 1 ? 's' : ''}`),
    h('span', { class: 'mm-fbn' }, h('b', { class: 'mm-dot white' }), `${a.w} mal placée${a.w > 1 ? 's' : ''}`));

  function render(root, cfg, submit, memo, ctx) {
    const L = cfg.length || 5, attempts = cfg.attempts || [];
    const test = !!(ctx && ctx.test);
    const answer = Array(L).fill(null);
    let slot = 0, lockUntil = 0, wrong = 0;
    const box = h('div', { class: 'mm' }); root.append(box);
    const board = h('div', { class: 'mm-board' }, attempts.map((a, i) => h('div', { class: 'mm-row' }, h('span', { class: 'mm-n' }, String(i + 1)), h('span', { class: 'mm-pegs' }, a.g.map(k => peg(k))), fbEl(a))));
    const slots = h('div', { class: 'mm-pegs mm-answer' });
    const pal = h('div', { class: 'mm-pal' });
    const msg = h('div', { class: 'wg-msg' }, ' ');
    const btn = h('button', { class: 'accent big', onclick: () => send() }, 'Valider ma réponse');
    const paint = () => {
      slots.replaceChildren(...answer.map((k, i) => h('button', { type: 'button', class: 'mm-slot' + (i === slot ? ' sel' : ''), onclick: () => { if (answer[i] != null) answer[i] = null; slot = i; paint(); } }, k == null ? '' : peg(k))));
      pal.replaceChildren(...COLORS.map((c, k) => h('button', { type: 'button', class: 'mm-pc', onclick: () => pick(k) }, peg(k), h('span', { class: 'small' }, c[1]))));
      const left = lockUntil - Date.now();
      btn.disabled = answer.some(x => x == null) || left > 0;
    };
    const pick = k => { answer[slot] = k; const next = answer.findIndex(x => x == null); slot = next < 0 ? slot : next; paint(); };
    const send = async () => {
      if (answer.some(x => x == null)) return;
      btn.disabled = true;
      try {
        let r;
        if (test) {
          const ok = answer.join() === (ctx.full.secret || []).join();
          if (!ok) { wrong++; lockUntil = Date.now() + (Number(cfg.lock_s) || 0) * 1000; }
          r = { ok, wrong };
          if (ok) return submit({ code: answer.slice(), wrong });
        } else {
          r = await ctx.rpc('speed_mm_answer', { p_guess: answer.slice() });
          if (r.lock_until) lockUntil = Date.parse(String(r.lock_until).replace(/(\.\d{3})\d+/, '$1').replace(' ', 'T')) - ((ctx.offset && ctx.offset()) || 0);
        }
        if (r.ok) { box.replaceChildren(h('div', { class: 'st-end' }, h('div', { class: 'st-big' }, '🎉 Bonne réponse !'), h('p', { class: 'muted' }, 'Ton temps est enregistré.'))); return; }
        wrong = r.wrong || wrong;
        msg.textContent = `Mauvaise réponse${lockUntil > Date.now() ? ` : attends ${Math.ceil((lockUntil - Date.now()) / 1000)} s` : ''}.`; msg.className = 'wg-msg ko';
      } catch (e) { msg.textContent = e.message; msg.className = 'wg-msg ko'; }
      paint();
    };
    let seen = false;
    const tick = setInterval(() => {
      if (box.isConnected) seen = true; else if (seen) return clearInterval(tick);
      const left = lockUntil - Date.now();
      if (left > 0) { msg.textContent = `Mauvaise réponse : attends ${Math.ceil(left / 1000)} s.`; msg.className = 'wg-msg ko'; }
      else if (msg.textContent.startsWith('Mauvaise réponse : attends')) { msg.textContent = 'Tu peux réessayer.'; msg.className = 'wg-msg'; }
      btn.disabled = answer.some(x => x == null) || left > 0;
    }, 300);
    box.append(
      h('p', { class: 'muted' }, `Le code a ${L} couleurs${cfg.repeats ? ' (une couleur peut revenir)' : ' toutes différentes'}, parmi 10. Voici des tentatives déjà faites et leurs résultats : déduis le code.`),
      board,
      h('div', { class: 'stage-label' }, 'Ta réponse'), slots, pal,
      h('div', { class: 'actions', style: 'justify-content:center' }, btn), msg,
      h('div', { class: 'actions', style: 'justify-content:center' }, h('button', { class: 'link', onclick: () => { if (confirm('Abandonner ? Tu seras classé(e) après ceux qui ont trouvé.')) submit({ code: null, wrong }); } }, 'Abandonner')));
    paint();
  }

  window.SPEED_TYPES.mastermind = {
    label: 'Mastermind (déduire le code à partir de tentatives déjà faites)',
    short: 'Mastermind',
    fields: [
      { key: 'length', label: 'Nombre de couleurs dans le code', kind: 'select', options: [['5', '5'], ['4', '4'], ['6', '6']] },
      { key: 'repeats', label: 'Une couleur peut revenir plusieurs fois dans le code', kind: 'check' },
      { key: 'lock_s', label: 'Attente après une mauvaise réponse', kind: 'select', options: [['30', '30 secondes'], ['15', '15 secondes'], ['60', '1 minute'], ['0', 'aucune']] },
      { key: 'gen', label: '', kind: 'hidden' },
    ],
    prepare(c) {
      let g = null; try { g = c.gen ? JSON.parse(c.gen) : null; } catch { g = null; }
      const L = Number(c.length) || 5, rep = !!c.repeats;
      if (!g || g.secret.length !== L || !!g.repeats !== rep) g = { ...generate(L, rep), repeats: rep };
      c.secret = g.secret; c.attempts = g.attempts; c.gen = JSON.stringify(g);
    },
    validate: c => (!c.secret ? 'Clique sur « Générer une grille ».' : null),
    publicConfig: c => ({ length: c.secret.length, repeats: !!c.repeats, attempts: c.attempts, lock_s: Number(c.lock_s) || 0 }),
    score(c, answer) {
      const ok = answer && Array.isArray(answer.code) && answer.code.join() === (c.secret || []).join();
      const w = (answer && answer.wrong) || 0;
      return { score: ok ? 1 : 0, detail: ok ? `Trouvé${w ? ` (${w} erreur${w > 1 ? 's' : ''})` : ' du premier coup'}` : 'Pas trouvé' };
    },
    formatAnswer: (c, a) => (a && Array.isArray(a.code) ? a.code.map(k => COLORS[k][1]).join(' · ') : 'abandon'),
    render,
    adminForm(root) {
      const hidden = root.querySelector('[data-key=gen]');
      const prev = h('div', { class: 'mm-admin' });
      const show = () => { let g = null; try { g = JSON.parse(hidden.value || 'null'); } catch { g = null; }
        prev.replaceChildren(g ? summary(g) : h('p', { class: 'note' }, 'Pas encore de grille : clique sur « Générer une grille ».')); };
      const btn = h('button', { type: 'button', class: 'accent', onclick: () => {
        const L = Number(root.querySelector('[data-key=length]').value) || 5, rep = root.querySelector('[data-key=repeats]').checked;
        btn.disabled = true; btn.textContent = 'Génération…';
        setTimeout(() => { try { hidden.value = JSON.stringify({ ...generate(L, rep), repeats: rep }); show(); } finally { btn.disabled = false; btn.textContent = '🎲 Générer une grille'; } }, 30);
      } }, '🎲 Générer une grille');
      root.append(h('div', { class: 'actions' }, btn), prev);
      show();
    },
    adminSummary: c => (c.secret ? summary({ secret: c.secret, attempts: c.attempts }) : null),
  };
  function summary(g) {
    return h('div', { class: 'mm-sum' },
      h('p', {}, h('b', {}, 'Code secret : '), h('span', { class: 'mm-pegs' }, g.secret.map(k => peg(k))), ` (${g.secret.map(k => COLORS[k][1]).join(', ')})`),
      h('p', { class: 'small muted' }, `${g.attempts.length} tentatives données ; avec elles, une seule réponse est possible.`),
      h('div', { class: 'mm-board small' }, g.attempts.map((a, i) => h('div', { class: 'mm-row' }, h('span', { class: 'mm-n' }, String(i + 1)), h('span', { class: 'mm-pegs' }, a.g.map(k => peg(k))), fbEl(a)))));
  }
  window.SPEED_MM = { feedback, allCodes, generate };
})();
