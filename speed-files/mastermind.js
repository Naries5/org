// Épreuve « Mastermind » : des tentatives déjà faites (avec leurs résultats) ; le joueur déduit le code et ne donne que la réponse finale.
// Le code secret reste sur le serveur (speed_mm_answer, update-56). Les grilles sont fabriquées côté admin.
(function () {
  // 10 couleurs, avec un numéro pour les daltoniens
  const COLORS = [
    ['#e53935', 'rouge'], ['#fb8c00', 'orange'], ['#fdd835', 'jaune'], ['#43a047', 'vert'], ['#00acc1', 'turquoise'],
    ['#1e3a8a', 'bleu'], ['#8e24aa', 'violet'], ['#f06292', 'rose'], ['#6d4c41', 'marron'], ['#f5f5f5', 'blanc'],
  ];
  const rnd = n => Math.floor(Math.random() * n);
  // Couleurs utilisées selon leur nombre (les plus faciles à distinguer d'abord)
  const PALETTES = { 4: [0, 2, 3, 5], 5: [0, 2, 3, 5, 6], 6: [0, 1, 2, 3, 5, 6], 8: [0, 1, 2, 3, 5, 6, 7, 9], 10: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] };
  // Bien placées (b) et mal placées (w) ; les codes utilisent les valeurs 0..C-1
  function feedback(g, s) {
    let b = 0; const cg = new Array(10).fill(0), cs = new Array(10).fill(0);
    for (let i = 0; i < g.length; i++) { if (g[i] === s[i]) b++; else { cg[g[i]]++; cs[s[i]]++; } }
    let w = 0; for (let k = 0; k < 10; k++) w += Math.min(cg[k], cs[k]);
    return { b, w };
  }
  const decode = (idx, L, C) => { const d = new Array(L); for (let i = L - 1; i >= 0; i--) { d[i] = idx % C; idx = Math.floor(idx / C); } return d; };
  function allCodes(L, C, repeats) {
    const out = [], cur = [];
    const go = () => {
      if (cur.length === L) return out.push(cur.slice());
      for (let k = 0; k < C; k++) if (repeats || !cur.includes(k)) { cur.push(k); go(); cur.pop(); }
    };
    go(); return out;
  }
  // Tentatives choisies pour réduire au mieux les possibilités, jusqu'à ce qu'il n'en reste qu'une : le code.
  // Grand nombre de codes (ex. 10 pions, 5 couleurs = 9,7 millions) : codes numérotés, filtrés en tableaux d'entiers.
  function generate(L, C, repeats) {
    const total = repeats ? Math.pow(C, L) : null;
    const big = repeats && total > 300000;
    const list = big ? null : allCodes(L, C, repeats);
    const randomCode = () => big ? decode(rnd(total), L, C) : list[rnd(list.length)];
    const secret = randomCode();
    let cand = null;   // big : Int32Array d'indices ; sinon tableau de codes
    const candCount = () => (cand ? cand.length : (big ? total : list.length));
    const candAt = i => (big ? decode(cand ? cand[i] : i, L, C) : (cand || list)[i]);
    const attempts = [];
    for (let step = 0; step < 30 && candCount() > 1; step++) {
      let best = null, bestScore = Infinity;
      const n = candCount(), sample = Array.from({ length: Math.min(n, 1500) }, () => candAt(rnd(n)));
      for (let k = 0; k < (step === 0 ? 1 : 40); k++) {
        const g = randomCode();
        if (g.join() === secret.join() || attempts.some(a => a.g.join() === g.join())) continue;
        const parts = {};
        for (const c of sample) { const f = feedback(g, c), key = f.b * 100 + f.w; parts[key] = (parts[key] || 0) + 1; }
        const worst = Math.max(...Object.values(parts));
        if (worst < bestScore) { bestScore = worst; best = g; }
      }
      if (!best) continue;
      const f = feedback(best, secret);
      attempts.push({ g: best, b: f.b, w: f.w });
      if (big) {
        // Filtre rapide, sans créer d'objets : millions de codes en ~1 seconde
        const gd = Uint8Array.from(best), d = new Uint8Array(L), cg = new Int32Array(C), cs = new Int32Array(C);
        const keep = new Int32Array(n); let m = 0;
        for (let i = 0; i < n; i++) {
          let idx = cand ? cand[i] : i; const orig = idx;
          for (let j = L - 1; j >= 0; j--) { d[j] = idx % C; idx = (idx - d[j]) / C; }
          let b = 0; cg.fill(0); cs.fill(0);
          for (let j = 0; j < L; j++) { if (d[j] === gd[j]) b++; else { cg[gd[j]]++; cs[d[j]]++; } }
          if (b !== f.b) continue;
          let w = 0; for (let k = 0; k < C; k++) w += cg[k] < cs[k] ? cg[k] : cs[k];
          if (w === f.w) keep[m++] = orig;
        }
        cand = keep.slice(0, m);
      } else cand = (cand || list).filter(c => { const x = feedback(best, c); return x.b === f.b && x.w === f.w; });
    }
    if (candCount() !== 1) return generate(L, C, repeats);
    return { secret, attempts };
  }
  // Difficulté : tentatives en plus du minimum, « parlantes » (proches du code : beaucoup de bien placées), mêlées aux autres
  const EXTRA = { facile: { n: 7, k: [2, 4] }, moyen: { n: 5, k: [3, 5] }, difficile: { n: 0, k: [0, 0] } };
  function withExtras(g, L, C, diff) {
    const e = EXTRA[diff] || EXTRA.moyen, out = g.attempts.slice();
    for (let tries = 0; out.length < g.attempts.length + e.n && tries < 500; tries++) {
      const k = e.k[0] + rnd(e.k[1] - e.k[0] + 1), x = g.secret.slice();
      const pos = []; while (pos.length < Math.min(k, L)) { const p = rnd(L); if (!pos.includes(p)) pos.push(p); }
      for (const p of pos) { let v; do { v = rnd(C); } while (v === g.secret[p]); x[p] = v; }
      if (out.some(a => a.g.join() === x.join())) continue;
      const f = feedback(x, g.secret);
      out.push({ g: x, b: f.b, w: f.w });
    }
    // Ordre mélangé pour que les tentatives « faciles » ne soient pas toutes à la fin
    for (let i = out.length - 1; i > 0; i--) { const j = rnd(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
    return { secret: g.secret, attempts: out };
  }

  let PAL = PALETTES[10];   // palette de l'épreuve affichée (valeur du code -> couleur)
  const peg = (v, cls) => { const k = PAL[v]; return h('span', { class: 'mm-peg' + (cls ? ' ' + cls : '') + (k === 2 || k === 9 ? ' light' : ''), style: `background:${COLORS[k][0]}`, title: COLORS[k][1] }, h('i', {}, String(v + 1))); };
  const usePal = n => { PAL = PALETTES[n] || PALETTES[10]; };
  const fbEl = a => h('span', { class: 'mm-fb' },
    h('span', { class: 'mm-fbn' }, h('b', { class: 'mm-dot black' }), `${a.b} bien placée${a.b > 1 ? 's' : ''}`),
    h('span', { class: 'mm-fbn' }, h('b', { class: 'mm-dot white' }), `${a.w} mal placée${a.w > 1 ? 's' : ''}`));

  function render(root, cfg, submit, memo, ctx) {
    const L = cfg.length || 10, attempts = cfg.attempts || [], C = cfg.colors || 10;
    usePal(C);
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
      pal.replaceChildren(...PAL.map((k, v) => h('button', { type: 'button', class: 'mm-pc', onclick: () => pick(v) }, peg(v), h('span', { class: 'small' }, COLORS[k][1]))));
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
      h('p', { class: 'muted' }, `Le code fait ${L} pions, avec ${C} couleurs possibles${cfg.repeats ? ' (une couleur peut revenir plusieurs fois)' : ' (toutes différentes)'}. Voici des tentatives déjà faites et leurs résultats : déduis le code exact, les ${L} pions parfaitement alignés.`),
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
      { key: 'difficulty', label: 'Difficulté', kind: 'select', options: [['moyen', 'Moyen : environ 10 à 20 min'], ['facile', 'Facile : environ 5 à 10 min'], ['difficile', 'Difficile : 30 min et plus']] },
      { key: 'length', label: 'Nombre de pions dans le code', kind: 'select', options: [['8', '8'], ['10', '10'], ['6', '6'], ['5', '5'], ['4', '4']] },
      { key: 'colors', label: 'Nombre de couleurs possibles', kind: 'select', options: [['5', '5'], ['4', '4'], ['6', '6'], ['8', '8'], ['10', '10']] },
      { key: 'repeats', label: 'Une couleur peut revenir plusieurs fois (toujours le cas s’il y a plus de pions que de couleurs)', kind: 'check', value: true },
      { key: 'lock_s', label: 'Attente après une mauvaise réponse', kind: 'select', options: [['30', '30 secondes'], ['15', '15 secondes'], ['60', '1 minute'], ['0', 'aucune']] },
      { key: 'gen', label: '', kind: 'hidden' },
    ],
    prepare(c) {
      let g = null; try { g = c.gen ? JSON.parse(c.gen) : null; } catch { g = null; }
      // Anciennes grilles (10 pions, sans difficulté) : passées à 8 pions, difficulté moyenne
      if (!c.difficulty) { c.difficulty = 'moyen'; if (!c.length || String(c.length) === '10') c.length = '8'; }
      const L = Number(c.length) || 8, C = Number(c.colors) || 5, rep = L > C || !!c.repeats, diff = c.difficulty;
      if (!g || g.secret.length !== L || g.colors !== C || !!g.repeats !== rep || g.diff !== diff) g = { ...withExtras(generate(L, C, rep), L, C, diff), colors: C, repeats: rep, diff };
      c.secret = g.secret; c.attempts = g.attempts; c.colors_n = C; c.repeats = rep; c.gen = JSON.stringify(g);
    },
    validate: c => (!c.secret ? 'Clique sur « Générer une grille ».' : null),
    // Grilles faites avant le choix du nombre de couleurs : refaites en 10 pions / 5 couleurs
    needsUpgrade: c => !!c.secret && (!c.colors_n || !c.difficulty),
    publicConfig: c => ({ length: c.secret.length, colors: c.colors_n || 10, repeats: !!c.repeats, attempts: c.attempts, lock_s: Number(c.lock_s) || 0 }),
    score(c, answer) {
      const ok = answer && Array.isArray(answer.code) && answer.code.join() === (c.secret || []).join();
      const w = (answer && answer.wrong) || 0;
      return { score: ok ? 1 : 0, detail: ok ? `Trouvé${w ? ` (${w} erreur${w > 1 ? 's' : ''})` : ' du premier coup'}` : 'Pas trouvé' };
    },
    formatAnswer: (c, a) => (a && Array.isArray(a.code) ? (usePal(c.colors_n || 10), a.code.map(v => COLORS[PAL[v]][1]).join(' · ')) : 'abandon'),
    render,
    adminForm(root) {
      const hidden = root.querySelector('[data-key=gen]');
      const prev = h('div', { class: 'mm-admin' });
      const show = () => { let g = null; try { g = JSON.parse(hidden.value || 'null'); } catch { g = null; }
        prev.replaceChildren(g ? summary(g) : h('p', { class: 'note' }, 'Pas encore de grille : clique sur « Générer une grille ».')); };
      const btn = h('button', { type: 'button', class: 'accent', onclick: () => {
        const L = Number(root.querySelector('[data-key=length]').value) || 8, C = Number(root.querySelector('[data-key=colors]').value) || 5;
        const rep = L > C || root.querySelector('[data-key=repeats]').checked, diff = root.querySelector('[data-key=difficulty]').value;
        btn.disabled = true; btn.textContent = 'Génération… (quelques secondes)';
        setTimeout(() => { try { hidden.value = JSON.stringify({ ...withExtras(generate(L, C, rep), L, C, diff), colors: C, repeats: rep, diff }); show(); } finally { btn.disabled = false; btn.textContent = '🎲 Générer une grille'; } }, 30);
      } }, '🎲 Générer une grille');
      root.append(h('div', { class: 'actions' }, btn), prev);
      show();
    },
    adminSummary: c => (c.secret ? summary({ secret: c.secret, attempts: c.attempts, colors: c.colors_n }) : null),
  };
  function summary(g) {
    usePal(g.colors || 10);
    return h('div', { class: 'mm-sum' },
      h('p', {}, h('b', {}, 'Code secret : '), h('span', { class: 'mm-pegs' }, g.secret.map(k => peg(k)))),
      h('p', { class: 'small muted' }, `${g.secret.length} pions, ${g.colors || 10} couleurs${g.diff ? ' · difficulté ' + g.diff : ''} · ${g.attempts.length} tentatives données ; avec elles, une seule réponse est possible.`),
      h('div', { class: 'mm-board small' }, g.attempts.map((a, i) => h('div', { class: 'mm-row' }, h('span', { class: 'mm-n' }, String(i + 1)), h('span', { class: 'mm-pegs' }, a.g.map(k => peg(k))), fbEl(a)))));
  }
  window.SPEED_MM = { feedback, allCodes, generate, withExtras };
})();
